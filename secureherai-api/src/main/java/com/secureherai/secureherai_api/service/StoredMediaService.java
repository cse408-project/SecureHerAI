package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.repository.AlertResponderRepository;
import lombok.extern.slf4j.Slf4j;
import org.apache.tika.Tika;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.checksums.RequestChecksumCalculation;
import software.amazon.awssdk.core.checksums.ResponseChecksumValidation;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.S3Exception;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

@Service
@Slf4j
public class StoredMediaService {
    public static final int EVIDENCE_LIMIT = 5 * 1024 * 1024;
    private static final Pattern REF = Pattern.compile("^/api/media/([0-9a-fA-F-]{36})(\\.[a-z0-9]{2,5})$");
    private static final Map<String, String> TYPES = Map.ofEntries(
            Map.entry("image/jpeg", "jpg"), Map.entry("image/png", "png"), Map.entry("image/webp", "webp"),
            Map.entry("image/gif", "gif"), Map.entry("video/mp4", "mp4"), Map.entry("video/webm", "webm"),
            Map.entry("audio/x-wav", "wav"), Map.entry("audio/wav", "wav"), Map.entry("audio/mpeg", "mp3"),
            Map.entry("audio/mp4", "m4a"), Map.entry("audio/x-m4a", "m4a"), Map.entry("audio/ogg", "ogg"),
            Map.entry("audio/webm", "webm"),
            Map.entry("application/pdf", "pdf"));

    public enum Scope { EVIDENCE, DOCUMENT }

    public record Media(UUID id, UUID owner, String type, String extension, String backend, Scope scope, Long sizeBytes) {
        public Media(UUID id, UUID owner, String type, String extension, String backend) {
            this(id, owner, type, extension, backend, Scope.EVIDENCE, null);
        }
        public String name() { return id + "." + extension; }
        String key() { return (scope == Scope.DOCUMENT ? "documents/" : "") + owner + "/" + name(); }
        public String reference() { return "/api/media/" + name(); }
    }

    private record PendingDeletion(UUID id, String key, String backend, Scope scope) {}

    private final JdbcTemplate db;
    private final AlertResponderRepository responders;
    private final Path directory;
    private final S3Client s3;
    private final String bucket;
    private final String documentBucket;
    private final String writeBackend;
    private final String legacyBackend;
    private final byte[] signingKey;
    private final Tika detector = new Tika();

    public StoredMediaService(JdbcTemplate db, AlertResponderRepository responders,
            @Value("${app.storage.directory}") String directory, @Value("${app.storage.s3-endpoint}") String endpoint,
            @Value("${app.storage.bucket}") String bucket, @Value("${app.storage.document-bucket}") String documentBucket,
            @Value("${app.storage.region}") String region,
            @Value("${app.storage.access-key}") String accessKey, @Value("${app.storage.secret-key}") String secretKey,
            @Value("${app.storage.legacy-backend}") String legacyBackend,
            @Value("${JWT_SECRET}") String signingKey) {
        this.db = db;
        this.responders = responders;
        this.directory = Path.of(directory).toAbsolutePath();
        this.bucket = bucket;
        this.documentBucket = documentBucket;
        this.signingKey = signingKey.getBytes(StandardCharsets.UTF_8);
        this.s3 = endpoint.isBlank() ? null : S3Client.builder().endpointOverride(URI.create(endpoint))
                .serviceConfiguration(S3Configuration.builder().pathStyleAccessEnabled(true).chunkedEncodingEnabled(false).build())
                .requestChecksumCalculation(RequestChecksumCalculation.WHEN_REQUIRED)
                .responseChecksumValidation(ResponseChecksumValidation.WHEN_REQUIRED)
                .region(Region.of(region)).credentialsProvider(
                        StaticCredentialsProvider.create(AwsBasicCredentials.create(accessKey, secretKey)))
                .overrideConfiguration(config -> config.apiCallTimeout(Duration.ofSeconds(25))).build();
        this.writeBackend = s3 == null ? "local" : "s3";
        this.legacyBackend = switch (legacyBackend) {
            case "local", "s3" -> legacyBackend;
            case "auto" -> writeBackend;
            default -> throw new IllegalArgumentException("MEDIA_LEGACY_BACKEND must be auto, local, or s3");
        };
    }

    public Media upload(UUID owner, MultipartFile upload) throws IOException {
        return upload(owner, upload, Scope.EVIDENCE);
    }

    public Media uploadDocument(UUID owner, MultipartFile upload) throws IOException {
        return upload(owner, upload, Scope.DOCUMENT);
    }

    private Media upload(UUID owner, MultipartFile upload, Scope scope) throws IOException {
        int limit = scope == Scope.DOCUMENT ? 8 * 1024 * 1024 : EVIDENCE_LIMIT;
        if (upload.isEmpty() || upload.getSize() > limit) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a file up to " + limit / (1024 * 1024) + " MB.");
        }
        return store(owner, upload.getBytes(), scope);
    }

    Media storeEvidence(UUID owner, byte[] contents) throws IOException {
        return store(owner, contents, Scope.EVIDENCE);
    }

    private Media store(UUID owner, byte[] contents, Scope scope) throws IOException {
        return store(owner, contents, scope, false);
    }

    Media storeTriggerAudio(UUID owner, byte[] contents) throws IOException {
        return store(owner, contents, Scope.EVIDENCE, true);
    }

    private Media store(UUID owner, byte[] contents, Scope scope, boolean audioOnly) throws IOException {
        if (scope == Scope.EVIDENCE && contents.length > EVIDENCE_LIMIT)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a file up to 5 MB.");
        String detected = WebmTracks.detect(contents);
        if (detected == null) detected = Mp4Tracks.detect(contents);
        if (detected == null) detected = detector.detect(contents);
        String type = "audio/vnd.wave".equals(detected) ? "audio/wav" : detected;
        String extension = TYPES.get(type);
        if (extension == null || (audioOnly && !type.startsWith("audio/")) || (scope == Scope.DOCUMENT && !java.util.Set.of("jpg", "png", "webp", "pdf").contains(extension))) {
            throw new ResponseStatusException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "Unsupported attachment type.");
        }
        var media = new Media(UUID.randomUUID(), owner, type, extension, writeBackend, scope, (long) contents.length);
        if (s3 == null) {
            Path file = directory.resolve(media.key());
            Files.createDirectories(file.getParent());
            Files.write(file, contents);
        } else {
            s3.putObject(request -> request.bucket(bucket(scope)).key(media.key()).contentType(type), RequestBody.fromBytes(contents));
        }
        try {
            db.update("""
                    insert into stored_media (id, owner, content_type, extension, storage_backend, storage_scope, size_bytes)
                    values (?, ?, ?, ?, ?, ?, ?)
                    """, media.id(), owner, type, extension, media.backend(), scope.name(), media.sizeBytes());
        } catch (RuntimeException e) {
            try {
                deleteBytes(media.key(), media.backend(), scope);
            } catch (IOException | SdkException cleanup) {
                e.addSuppressed(cleanup);
            }
            throw e;
        }
        if (org.springframework.transaction.support.TransactionSynchronizationManager.isSynchronizationActive()) {
            org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                    new org.springframework.transaction.support.TransactionSynchronization() {
                        @Override public void afterCompletion(int status) {
                            if (status == STATUS_COMMITTED) return;
                            try { deleteBytes(media.key(), media.backend(), scope); }
                            catch (IOException | RuntimeException failure) { log.warn("Could not clean up rolled-back media {}", media.id()); }
                        }
                    });
        }
        return media;
    }

    public Optional<Media> find(String reference) {
        return find(reference, false);
    }

    private Optional<Media> find(String reference, boolean forLinking) {
        var match = REF.matcher(reference);
        if (!match.matches()) return Optional.empty();
        UUID id;
        try { id = UUID.fromString(match.group(1)); }
        catch (IllegalArgumentException e) { return Optional.empty(); }
        return findById(id, Scope.EVIDENCE, forLinking).filter(media -> media.reference().equals(reference));
    }

    public Optional<Media> findById(UUID id, Scope scope, boolean forLinking) {
        String query = "select id, owner, content_type, extension, storage_backend, size_bytes from stored_media where id = ? and storage_scope = ?";
        if (forLinking) query += " for key share";
        return db.query(query,
                (row, i) -> new Media(row.getObject(1, UUID.class), row.getObject(2, UUID.class), row.getString(3),
                        row.getString(4), row.getString(5), scope, row.getObject(6, Long.class)), id, scope.name()).stream().findFirst();
    }

    public static final int MAX_CASE_FILES = 2;

    public boolean canAttach(UUID user, String reference) {
        return find(reference, true).filter(media -> media.owner().equals(user)
                && media.sizeBytes() != null && media.sizeBytes() <= EVIDENCE_LIMIT).isPresent();
    }

    public boolean ownedBy(UUID user, String reference) {
        return find(reference, true).filter(media -> media.owner().equals(user)).isPresent();
    }

    public record LinkedFile(String reference, boolean voice, boolean allowed, boolean mine) {}

    public java.util.List<LinkedFile> linkedSosFiles(UUID reportId, UUID viewer, boolean full, boolean assigned) {
        return db.query("""
                select m.id,m.extension,e.voice_trigger,e.public_allowed,m.owner=? from incident_reports r
                  join alerts a on a.id=r.alert_id and a.user_id=r.user_id
                  join sos_evidence e on e.alert_id=a.id
                  join stored_media m on m.id=e.media_id
                where r.id=? and ((? and (not ? or e.shared_with_responders))
                    or (r.visibility='public' and e.public_allowed))
                order by e.created_at
                """, (rs,i) -> new LinkedFile("/api/media/" + rs.getString(1) + "." + rs.getString(2),
                rs.getBoolean(3), rs.getBoolean(4), rs.getBoolean(5)), viewer, reportId, full, assigned);
    }

    public void resetSosPublication(UUID alertId, UUID owner) {
        db.update("""
                update sos_evidence e set public_allowed=false where alert_id=?
                and exists(select 1 from alerts a where a.id=e.alert_id and a.user_id=?)
                """,alertId,owner);
    }

    private record ReportAccess(String visibility, UUID owner, UUID alertId, boolean publicAllowed) {}
    public boolean mayRead(Media media, UUID user, String role) {
        if (media.owner().equals(user)) return true;
        if ("ADMIN".equals(role) && media.scope() == Scope.EVIDENCE && media.type().startsWith("image/")
                && Boolean.TRUE.equals(db.queryForObject("""
                    select exists(select 1 from users owner, users viewer
                        where owner.id=? and owner.profile_picture=? and viewer.id=?
                        and viewer.is_enabled and viewer.role='ADMIN')
                    """, Boolean.class, media.owner(), media.reference(), user))) return true;
        if ("RESPONDER".equals(role) && media.type().startsWith("image/") && Boolean.TRUE.equals(db.queryForObject("""
                select exists(select 1 from users owner join alerts a on a.user_id=owner.id
                    join alert_responders ar on ar.alert_id=a.id join responders r on r.user_id=ar.responder_id
                    join users viewer on viewer.id=r.user_id
                    where owner.id=? and owner.profile_picture=? and a.status='ACTIVE'
                    and ar.responder_id=? and ar.status in ('ACCEPTED','EN_ROUTE','ARRIVED')
                    and r.is_active and viewer.is_enabled and viewer.role='RESPONDER')
                """, Boolean.class, media.owner(), media.reference(), user))) return true;
        var reports = db.query("""
                select r.visibility, r.user_id, r.alert_id, e.public_allowed from report_evidence e
                join incident_reports r on r.id = e.report_id where e.file_url = ?
                """, (row, i) -> new ReportAccess(row.getString(1), row.getObject(2, UUID.class),
                row.getObject(3, UUID.class), row.getBoolean(4)), media.reference());
        for (ReportAccess report : reports) {
            if (user.equals(report.owner()) || "ADMIN".equals(role)) return true;
            if (report.publicAllowed() && "public".equals(report.visibility())) return true;
            if (!"RESPONDER".equals(role)) continue;
            if (report.alertId() != null && responders.findByAlertIdAndResponderId(report.alertId(), user)
                    .map(entry -> switch (entry.getStatus()) {
                        case ACCEPTED, EN_ROUTE, ARRIVED, RESOLVED -> true;
                        default -> false;
                    }).orElse(false)) return true;
        }
        return Boolean.TRUE.equals(db.queryForObject("""
                select exists(select 1 from sos_evidence e join alerts a on a.id=e.alert_id
                  where e.media_id=? and (a.user_id=? or ?
                    or (? and e.shared_with_responders and exists(select 1 from alert_responders ar
                        where ar.alert_id=a.id and ar.responder_id=? and ar.status in ('ACCEPTED','EN_ROUTE','ARRIVED','RESOLVED')))
                    or (e.public_allowed and exists(select 1 from incident_reports r
                        where r.alert_id=a.id and r.user_id=a.user_id and r.visibility='public'))))
                """, Boolean.class, media.id(), user, "ADMIN".equals(role), "RESPONDER".equals(role), user));
    }

    public String ticket(Media media, UUID viewer, String role, int accessVersion) {
        long expires = Instant.now().plusSeconds(300).getEpochSecond();
        String claims = expires + "." + viewer + "." + role + "." + accessVersion;
        return claims + "." + HexFormat.of().formatHex(signature(media, claims));
    }

    public boolean accepts(Media media, String ticket) {
        if (ticket == null || !ticket.matches("[0-9]{1,12}\\.[a-f0-9-]{36}\\.(USER|RESPONDER|ADMIN)\\.[0-9]{1,10}\\.[a-f0-9]{64}")) return false;
        var parts = ticket.split("\\.", 5);
        long expires = Long.parseLong(parts[0]);
        if (expires < Instant.now().getEpochSecond()) return false;
        try {
            String claims = ticket.substring(0, ticket.lastIndexOf('.'));
            if (!MessageDigest.isEqual(signature(media, claims), HexFormat.of().parseHex(parts[4]))) return false;
            UUID viewer = UUID.fromString(parts[1]);
            String role = parts[2];
            int accessVersion = Integer.parseInt(parts[3]);
            return Boolean.TRUE.equals(db.queryForObject("""
                    select exists(select 1 from users where id = ? and role = ? and access_version = ? and is_enabled)
                    """, Boolean.class, viewer, role, accessVersion)) && mayRead(media, viewer, role);
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private byte[] signature(Media media, String claims) {
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(signingKey, "HmacSHA256"));
            return mac.doFinal(("media:" + media.id() + ":" + claims).getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    public byte[] read(Media media) throws IOException {
        if ("seed".equals(media.backend())) {
            return db.queryForObject("select content from generated_image where media_id=?", byte[].class, media.id());
        }
        if (!useS3(media.backend())) return Files.readAllBytes(directory.resolve(media.key()));
        return s3.getObjectAsBytes(request -> request.bucket(bucket(media.scope())).key(media.key())).asByteArray();
    }

    public long length(Media media) throws IOException {
        if (media.sizeBytes() != null) return media.sizeBytes();
        try {
            if (useS3(media.backend())) {
                return s3.headObject(request -> request.bucket(bucket(media.scope())).key(media.key())).contentLength();
            }
            return Files.size(directory.resolve(media.key()));
        } catch (NoSuchFileException missing) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        } catch (S3Exception failure) {
            throw storageReadFailure(failure);
        }
    }

    public MediaStream open(Media media, long offset, long count, long total) throws IOException {
        if ("seed".equals(media.backend())) {
            var bytes = read(media);
            return new MediaStream(new java.io.ByteArrayInputStream(bytes, Math.toIntExact(offset), Math.toIntExact(count)), count);
        }
        try {
            if (!useS3(media.backend())) {
                var input = Files.newInputStream(directory.resolve(media.key()));
                try {
                    input.skipNBytes(offset);
                    return new MediaStream(input, count);
                } catch (IOException failure) {
                    try { input.close(); } catch (IOException closeFailure) { failure.addSuppressed(closeFailure); }
                    throw failure;
                }
            }
            var request = GetObjectRequest.builder().bucket(bucket(media.scope())).key(media.key());
            boolean partial = offset != 0 || count != total;
            String range = "bytes " + offset + "-" + (offset + count - 1);
            if (partial) request.range("bytes=" + offset + "-" + (offset + count - 1));
            var input = s3.getObject(request.build());
            if (!Long.valueOf(count).equals(input.response().contentLength()) ||
                    (partial && !((range + "/" + total).equals(input.response().contentRange())))) {
                input.abort();
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Private media storage returned an unexpected length or range.");
            }
            return new MediaStream(input, count);
        } catch (NoSuchFileException missing) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        } catch (S3Exception failure) {
            throw storageReadFailure(failure);
        }
    }

    private ResponseStatusException storageReadFailure(S3Exception failure) {
        return new ResponseStatusException(failure.statusCode() == 404 ? HttpStatus.NOT_FOUND : HttpStatus.BAD_GATEWAY,
                "The private attachment could not be read.");
    }

    public record MediaStream(InputStream input, long length) implements AutoCloseable {
        public void copyTo(OutputStream output) throws IOException {
            byte[] buffer = new byte[16384];
            long remaining = length;
            try {
                while (remaining > 0) {
                    int read = input.read(buffer, 0, (int) Math.min(remaining, buffer.length));
                    if (read < 0) throw new EOFException("The attachment ended before its declared length.");
                    output.write(buffer, 0, read);
                    remaining -= read;
                }
            } catch (IOException failure) {
                if (input instanceof ResponseInputStream<?> remote) remote.abort();
                throw failure;
            }
        }

        @Override public void close() throws IOException { input.close(); }
    }

    @Transactional
    public void deleteUnlinked(Media media) {
        db.queryForList("select id from stored_media where id = ? for update", UUID.class, media.id());
        boolean linked = Boolean.TRUE.equals(db.queryForObject(
                """
                select exists(select 1 from report_evidence where file_url = ?)
                    or exists(select 1 from sos_evidence where media_id = ?)
                """, Boolean.class, media.reference(), media.id()));
        if (linked) throw new ResponseStatusException(HttpStatus.CONFLICT, "Remove this file from its reports first.");
        db.update("delete from stored_media where id = ?", media.id());
    }

    @Scheduled(fixedDelay = 3000)
    @Transactional
    public void cleanDeletedMedia() {
        var pending = db.query("""
                select id, object_key, storage_backend, storage_scope from stored_media_deletions
                where next_attempt_at <= now() order by next_attempt_at
                limit 1 for update skip locked
                """, (row, index) -> new PendingDeletion(row.getObject(1, UUID.class), row.getString(2), row.getString(3),
                Scope.valueOf(row.getString(4))));
        if (pending.isEmpty()) return;
        var job = pending.getFirst();
        try {
            deleteBytes(job.key(), job.backend(), job.scope());
        } catch (IOException | SdkException | ResponseStatusException failure) {
            log.warn("Private media cleanup will retry for object {} ({})", job.id(), failure.getClass().getSimpleName());
            db.update("update stored_media_deletions set next_attempt_at = now() + interval '5 minutes' where id = ?", job.id());
            return;
        }
        db.update("delete from stored_media_deletions where id = ?", job.id());
    }

    private void deleteBytes(String key, String backend, Scope scope) throws IOException {
        if ("seed".equals(backend)) return;
        if (useS3(backend)) s3.deleteObject(request -> request.bucket(bucket(scope)).key(key));
        else Files.deleteIfExists(directory.resolve(key));
    }

    private String bucket(Scope scope) {
        return scope == Scope.DOCUMENT ? documentBucket : bucket;
    }

    @Scheduled(fixedDelay = 3600000)
    @Transactional
    public void expireUnusedUploads() {
        var expired = db.queryForList("""
                select m.id from stored_media m where m.storage_scope = 'EVIDENCE'
                    and m.created_at < now() - interval '2 days' and
                    not exists (select 1 from report_evidence e where e.file_url = '/api/media/' || m.id || '.' || m.extension)
                    and not exists (select 1 from sos_evidence e where e.media_id = m.id)
                    and not exists (select 1 from users u where u.profile_picture = '/api/media/' || m.id || '.' || m.extension)
                    and not exists (select 1 from favorite_places p where p.img_url = '/api/media/' || m.id || '.' || m.extension)
                    and not exists (select 1 from alerts a where a.audio_recording = '/api/media/' || m.id || '.' || m.extension)
                order by m.created_at limit 50 for update of m skip locked
                """, UUID.class);
        expired.forEach(this::removeUnusedEvidence);
    }

    void removeUnusedEvidence(UUID id) {
        db.update("""
                delete from stored_media m where m.id = ? and m.storage_scope = 'EVIDENCE'
                    and not exists (select 1 from report_evidence e where e.file_url = '/api/media/' || m.id || '.' || m.extension)
                    and not exists (select 1 from sos_evidence e where e.media_id = m.id)
                    and not exists (select 1 from users u where u.profile_picture = '/api/media/' || m.id || '.' || m.extension)
                    and not exists (select 1 from favorite_places p where p.img_url = '/api/media/' || m.id || '.' || m.extension)
                    and not exists (select 1 from alerts a where a.audio_recording = '/api/media/' || m.id || '.' || m.extension)
                """, id);
    }

    private boolean useS3(String backend) {
        if (!"s3".equals(backend == null ? legacyBackend : backend)) return false;
        if (s3 == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Private media storage is unavailable.");
        return true;
    }
}
