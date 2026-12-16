package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.repository.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import lombok.RequiredArgsConstructor;

import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class ResponderDocumentService {
    public record Document(UUID id, String type, OffsetDateTime uploadedAt, OffsetDateTime expiresAt) {}
    public record Content(UUID id, String type, byte[] bytes) {}
    private final JdbcTemplate db;
    private final UserRepository users;
    private final StoredMediaService media;
    private final NidScanner scanner;

    public Optional<Document> find(UUID user) {
        return db.query("""
                select d.media_id, m.content_type, d.uploaded_at, d.expires_at from responder_documents d
                join stored_media m on m.id = d.media_id
                where d.user_id = ? and d.expires_at > now()
                """, (row, i) -> new Document(row.getObject(1, UUID.class), row.getString(2),
                row.getObject(3, OffsetDateTime.class), row.getObject(4, OffsetDateTime.class)), user).stream().findFirst();
    }

    @Transactional(rollbackFor = IOException.class)
    public Document replace(UUID user, MultipartFile upload, boolean consent, boolean compareFields) throws IOException {
        requireApplicant(user);
        var next = media.uploadDocument(user, upload);
        var previous = removeReference(user);
        boolean cloud = consent && scanner.enabled();
        db.update("""
                insert into responder_documents(user_id, media_id, cloud_consent, field_comparison_consent)
                values (?, ?, ?, ?)
                """, user, next.id(), cloud, cloud && compareFields);
        if (previous != null) {
            audit(user, user, previous, "REPLACED");
            removeBytes(previous);
        }
        audit(user, user, next.id(), "UPLOADED");
        return find(user).orElseThrow();
    }

    @Transactional
    public void delete(UUID user) {
        requireApplicant(user);
        UUID old = removeReference(user);
        if (old != null) {
            audit(user, user, old, "REMOVED");
            removeBytes(old);
        }
    }

    @Transactional
    public Content read(UUID user, UUID actor, boolean reviewer) throws IOException {
        if (reviewer) {
            Boolean pending = db.queryForObject("""
                    select exists(select 1 from responder_applications where user_id = ? and status = 'PENDING')
                    """, Boolean.class, user);
            if (!Boolean.TRUE.equals(pending)) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        } else if (!user.equals(actor)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        var selected = find(user).flatMap(document -> media.findById(document.id(), StoredMediaService.Scope.DOCUMENT, true))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        var content = new Content(selected.id(), selected.type(), media.read(selected));
        if (reviewer) audit(user, actor, selected.id(), "REVIEWER_OPENED");
        return content;
    }

    public void recordDecision(UUID applicant, UUID reviewer, UUID version,
                               ResponderApplicationService.Decision decision, boolean detailsConfirmed) {
        UUID actual = find(applicant).map(Document::id).orElse(null);
        if (!java.util.Objects.equals(version, actual)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The supporting document changed. Reload and review the current copy.");
        }
        if (decision == ResponderApplicationService.Decision.APPROVED && !detailsConfirmed) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Confirm that the staff details match the document.");
        }
        audit(applicant, reviewer, actual, decision.name());
    }

    @Scheduled(fixedDelay = 300000)
    @Transactional
    public void expire() {
        var stale = db.query("""
                delete from responder_documents where expires_at <= now() returning media_id
                """, (row, index) -> row.getObject(1, UUID.class));
        stale.forEach(this::removeBytes);
        db.update("delete from responder_document_audit where happened_at < now() - interval '90 days'");
    }

    private void requireApplicant(UUID user) {
        users.lockById(user).filter(candidate -> (candidate.getRole() == User.Role.USER || candidate.getRole() == User.Role.RESPONDER)
                && candidate.isEnabled() && Boolean.TRUE.equals(candidate.getIsVerified()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN));
    }

    private UUID removeReference(UUID user) {
        return db.query("delete from responder_documents where user_id = ? returning media_id",
                (row, i) -> row.getObject(1, UUID.class), user).stream().findFirst().orElse(null);
    }

    private void removeBytes(UUID id) {
        db.update("delete from stored_media where id = ? and storage_scope = 'DOCUMENT'", id);
    }

    void audit(UUID user, UUID actor, UUID mediaId, String action) {
        db.update("insert into responder_document_audit(user_id, actor_id, media_id, action) values (?, ?, ?, ?)",
                user, actor, mediaId, action);
    }
}
