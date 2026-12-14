package com.secureherai.secureherai_api.service;

import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class EvidenceUploadService {
    public static final int CHUNK_SIZE = 1024 * 1024;
    public record Progress(int receivedBytes, int chunkSize, String reference) {}

    private record Upload(int size, int received, UUID mediaId) {}

    private final JdbcTemplate db;
    private final StoredMediaService media;

    @Transactional
    public Progress start(UUID owner, UUID id, int size) {
        if (size < 1 || size > StoredMediaService.EVIDENCE_LIMIT) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a file up to 25 MB.");
        }
        // Serialize reservations for an account without locking its user row during media operations.
        db.query("select pg_advisory_xact_lock(hashtextextended(?, 15))", (RowCallbackHandler) row -> {}, owner.toString());
        db.update("delete from evidence_uploads where owner = ? and id = ? and expires_at <= now()", owner, id);
        var existing = find(owner, id);
        if (existing != null) {
            if (existing.size != size) throw conflict("The file size changed. Select the file again.");
            return progress(existing);
        }
        Integer pending = db.queryForObject("""
                select count(*) from evidence_uploads where owner = ? and media_id is null and expires_at > now()
                """, Integer.class, owner);
        if (pending != null && pending >= 3) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Finish or remove a pending evidence upload first.");
        }
        db.update("""
                insert into evidence_uploads(owner, id, size_bytes, expires_at) values (?, ?, ?, now() + interval '2 hours')
                """, owner, id, size);
        return new Progress(0, CHUNK_SIZE, null);
    }

    @Transactional
    public Progress append(UUID owner, UUID id, int offset, byte[] bytes) {
        var upload = require(owner, id);
        if (offset < 0 || offset >= upload.size || offset % CHUNK_SIZE != 0 ||
                bytes.length != Math.min(CHUNK_SIZE, upload.size - offset)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid evidence chunk size or offset.");
        }
        if (upload.mediaId != null) return progress(upload);
        if (offset > upload.received) throw conflict("Resume from the last saved byte.");
        if (offset < upload.received) {
            Boolean same = db.queryForObject("""
                    select exists(select 1 from evidence_upload_chunks
                        where owner = ? and upload_id = ? and byte_offset = ? and contents = ?)
                    """, Boolean.class, owner, id, offset, bytes);
            if (!Boolean.TRUE.equals(same)) throw conflict("The file changed. Select the file again.");
            return progress(upload);
        }
        db.update("insert into evidence_upload_chunks(owner, upload_id, byte_offset, contents) values (?, ?, ?, ?)",
                owner, id, offset, bytes);
        int received = offset + bytes.length;
        db.update("update evidence_uploads set received_bytes = ?, expires_at = now() + interval '2 hours' where owner = ? and id = ?",
                received, owner, id);
        return new Progress(received, CHUNK_SIZE, null);
    }

    @Transactional(rollbackFor = IOException.class)
    public Progress finish(UUID owner, UUID id) throws IOException {
        if (db.queryForList("select id from users where id = ? for key share", UUID.class, owner).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        var upload = require(owner, id);
        if (upload.mediaId != null) return progress(upload);
        if (upload.received != upload.size) throw conflict("Upload the remaining bytes before saving.");
        byte[] contents = new byte[upload.size];
        db.query("select byte_offset, contents from evidence_upload_chunks where owner = ? and upload_id = ?",
                (RowCallbackHandler) row -> {
                    byte[] chunk = row.getBytes(2);
                    System.arraycopy(chunk, 0, contents, row.getInt(1), chunk.length);
                }, owner, id);
        var saved = media.storeEvidence(owner, contents);
        db.update("delete from evidence_upload_chunks where owner = ? and upload_id = ?", owner, id);
        db.update("update evidence_uploads set media_id = ?, expires_at = now() + interval '2 hours' where owner = ? and id = ?",
                saved.id(), owner, id);
        return new Progress(upload.size, CHUNK_SIZE, saved.reference());
    }

    public void discard(UUID owner, UUID id) {
        db.update("delete from evidence_uploads where owner = ? and id = ? and media_id is null", owner, id);
        db.queryForList("select media_id from evidence_uploads where owner = ? and id = ? and media_id is not null",
                UUID.class, owner, id).stream().findFirst()
                .flatMap(mediaId -> media.findById(mediaId, StoredMediaService.Scope.EVIDENCE, false))
                .ifPresent(media::deleteUnlinked);
    }

    @Scheduled(fixedDelay = 900000)
    @Transactional
    public void expire() {
        db.update("""
                delete from evidence_uploads u where (u.owner, u.id) in (
                    select owner, id from evidence_uploads where expires_at <= now()
                    order by expires_at limit 100 for update skip locked)
                """);
    }

    private Upload require(UUID owner, UUID id) {
        var upload = find(owner, id);
        if (upload == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "This evidence upload has expired or is unavailable.");
        return upload;
    }

    private Upload find(UUID owner, UUID id) {
        return db.query("""
                select size_bytes, received_bytes, media_id from evidence_uploads
                where owner = ? and id = ? and expires_at > now() for update
                """, (row, index) -> new Upload(row.getInt(1), row.getInt(2), row.getObject(3, UUID.class)), owner, id)
                .stream().findFirst().orElse(null);
    }

    private Progress progress(Upload upload) {
        // Read the completed media after taking the upload lock so a concurrent commit is visible.
        String reference = upload.mediaId == null ? null : media.findById(upload.mediaId, StoredMediaService.Scope.EVIDENCE, false)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND)).reference();
        return new Progress(upload.received, CHUNK_SIZE, reference);
    }

    private ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT, reason);
    }
}
