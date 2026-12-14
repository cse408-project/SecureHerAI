package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.Responder;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.repository.NotificationJobRepository;
import com.secureherai.secureherai_api.repository.ResponderRepository;
import com.secureherai.secureherai_api.repository.UserRepository;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class ResponderApplicationService {
    public record Request(@NotNull Responder.ResponderType responderType, @NotBlank @Size(max = 80) String badgeNumber,
                          @NotBlank @Size(max = 120) String branchName, @NotBlank @Size(max = 255) String address) {}
    public enum Decision { APPROVED, DECLINED, CHANGES_NEEDED }
    public record Review(@NotNull Decision decision, @Size(max = 300) String note,
                         UUID documentVersion, Boolean detailsConfirmed, String reviewedName) {}
    public record Application(UUID userId, Responder.ResponderType responderType, String badgeNumber, String branchName,
                              String address, String status, OffsetDateTime submittedAt, String reviewNote) {}
    public record ReviewItem(String fullName, String email, Application application, UUID documentVersion) {}
    public record ActiveResponder(UUID userId, String fullName, Responder.ResponderType responderType,
                                  String badgeNumber, String branchName, int accessVersion) {}
    public record Revocation(@NotNull @PositiveOrZero Integer accessVersion, @NotBlank @Size(max = 300) String reason) {}

    private static final RowMapper<Application> APPLICATION = (row, index) -> new Application(row.getObject("user_id", UUID.class),
            Responder.ResponderType.valueOf(row.getString("responder_type")), row.getString("badge_number"),
            row.getString("branch_name"), row.getString("address"), row.getString("status"),
            row.getObject("submitted_at", OffsetDateTime.class), row.getString("review_note"));

    private final JdbcTemplate db;
    private final UserRepository users;
    private final ResponderRepository responders;
    private final ResponderDocumentService documents;
    private final NotificationJobRepository jobs;
    private final NotificationService notifications;

    public Optional<Application> find(UUID userId) {
        return db.query("select * from responder_applications where user_id = ?", APPLICATION, userId).stream().findFirst();
    }

    @Transactional
    public Application submit(UUID userId, Request request) {
        requireApplicant(userId);
        if (documents.find(userId).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Upload a current credential before applying.");
        }
        String badge = request.badgeNumber().strip().toUpperCase(Locale.ROOT);
        if (badge.length() > 80) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Badge or staff ID is too long.");
        int written = db.update("""
                insert into responder_applications (user_id, responder_type, badge_number, branch_name, address, status)
                values (?, ?, ?, ?, ?, 'PENDING')
                on conflict (user_id) do update set responder_type = excluded.responder_type,
                    badge_number = excluded.badge_number, branch_name = excluded.branch_name, address = excluded.address,
                    status = 'PENDING', submitted_at = current_timestamp, reviewed_at = null, reviewed_by = null, review_note = null
                where responder_applications.status in ('DECLINED', 'REVOKED')
                   or (responder_applications.status = 'CHANGES_NEEDED' and exists (
                       select 1 from responder_documents d where d.user_id = excluded.user_id
                       and d.uploaded_at > responder_applications.reviewed_at and d.expires_at > now()))
                """, userId, request.responderType().name(), badge,
                request.branchName().strip(), request.address().strip());
        if (written == 0) {
            if (find(userId).filter(value -> "CHANGES_NEEDED".equals(value.status())).isPresent()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Upload a new supporting document before resubmitting.");
            }
            throw new ResponseStatusException(HttpStatus.CONFLICT, "You already have an application under review.");
        }
        return find(userId).orElseThrow();
    }

    public List<ReviewItem> pending() {
        return db.query("""
                select a.*, u.full_name, u.email, d.media_id from responder_applications a join users u on u.id = a.user_id
                left join responder_documents d on d.user_id = a.user_id and d.expires_at > now()
                where a.status = 'PENDING' and u.is_enabled and u.role = 'USER'
                order by a.submitted_at, a.user_id limit 50
                """, (row, index) -> new ReviewItem(row.getString("full_name"), row.getString("email"),
                APPLICATION.mapRow(row, index), row.getObject("media_id", UUID.class)));
    }

    public List<ActiveResponder> active() {
        return db.query("""
                select u.id, u.full_name, r.responder_type, r.badge_number, r.branch_name, u.access_version
                from responders r join users u on u.id = r.user_id
                where u.role = 'RESPONDER'
                order by u.full_name, u.id
                """, (row, index) -> new ActiveResponder(row.getObject("id", UUID.class), row.getString("full_name"),
                Responder.ResponderType.valueOf(row.getString("responder_type")), row.getString("badge_number"),
                row.getString("branch_name"), row.getInt("access_version")));
    }

    @Transactional
    public void revoke(UUID reviewerId, UUID userId, Revocation revocation) {
        User responder = users.lockById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Responder is unavailable."));
        if (responder.getRole() != User.Role.RESPONDER || responder.getAccessVersion() != revocation.accessVersion()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Responder access has changed. Refresh the list.");
        }

        // Share alert locks with the response and notification paths before changing assignments.
        var affected = db.queryForList("""
                select a.id from alerts a where a.status in ('WAITING','ACTIVE')
                  and exists (select 1 from alert_responders ar where ar.alert_id = a.id and ar.responder_id = ?
                              and ar.status in ('PENDING','FORWARDED','ACCEPTED','EN_ROUTE','ARRIVED'))
                order by a.id for update of a
                """, UUID.class, userId);
        db.update("""
                update alert_responders set status = 'CANCELED'
                where responder_id = ? and status in ('PENDING','FORWARDED','ACCEPTED','EN_ROUTE','ARRIVED')
                """, userId);
        db.update("delete from alert_location where user_id = ?", userId);
        db.update("""
                update responders set status = 'OFF_DUTY', is_active = false, last_status_update = localtimestamp
                where user_id = ?
                """, userId);
        responder.setRole(User.Role.USER);
        responder.advanceAccessVersion();
        notifications.accountUpdate(userId, "responder", "Responder access revoked", "Sign in again to review your status.");
        db.update("""
                update responder_applications set status = 'REVOKED', reviewed_at = current_timestamp,
                    reviewed_by = ?, review_note = ? where user_id = ? and status = 'APPROVED'
                """, reviewerId, revocation.reason().strip(), userId);
        documents.audit(userId, reviewerId, documents.find(userId).map(ResponderDocumentService.Document::id).orElse(null), "REVOKED");

        for (UUID alert : affected) {
            int waiting = db.update("""
                    update alerts set status = 'WAITING' where id = ? and status in ('ACTIVE','WAITING')
                      and not exists (select 1 from alert_responders where alert_id = alerts.id
                                      and status in ('ACCEPTED','EN_ROUTE','ARRIVED'))
                    """, alert);
            if (waiting != 0) jobs.queueReplacementResponders(alert);
            UUID owner = db.queryForObject("select user_id from alerts where id = ?", UUID.class, alert);
            notifications.refreshInboxAfterCommit(owner);
        }
    }

    @Transactional
    public Application review(UUID reviewerId, UUID userId, Review review) {
        if (reviewerId.equals(userId)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Another administrator must review your application.");
        User applicant = requireApplicant(userId);
        Application application = find(userId).filter(value -> "PENDING".equals(value.status()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "This application is no longer pending."));
        if (review.decision() == Decision.CHANGES_NEEDED && (review.note() == null || review.note().isBlank())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Explain what the applicant needs to replace.");
        }
        documents.recordDecision(userId, reviewerId, review.documentVersion(), review.decision(),
                Boolean.TRUE.equals(review.detailsConfirmed()));
        if (review.decision() == Decision.APPROVED) {
            if (review.documentVersion() == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A current credential is required.");
            }
            if (!applicant.getFullName().equals(review.reviewedName()) || !Boolean.TRUE.equals(db.queryForObject("""
                    select exists(select 1 from responder_document_audit where user_id=? and actor_id=? and media_id=?
                        and action='FIELDS_CHECKED' and happened_at>=?)
                    """, Boolean.class,userId,reviewerId,review.documentVersion(),application.submittedAt()))) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Review the current credential and applicant details first.");
            }
            db.update("update responder_applications set verified_name=? where user_id=?", applicant.getFullName(), userId);
            if (responders.existsByBadgeNumberIgnoreCaseAndUserIdNot(application.badgeNumber(), userId)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This badge is assigned to another responder.");
            }
            var responder = responders.findByUserId(userId).orElseGet(() -> new Responder(applicant,
                    application.responderType(), application.badgeNumber(), application.branchName(), application.address()));
            responder.setResponderType(application.responderType());
            responder.setBadgeNumber(application.badgeNumber());
            responder.setBranchName(application.branchName());
            responder.setAddress(application.address());
            responder.setStatus(Responder.Status.OFF_DUTY);
            responder.setIsActive(true);
            try {
                responders.saveAndFlush(responder);
            } catch (DataIntegrityViolationException cause) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "The responder record could not be approved. Check the badge assignment.");
            }
            applicant.setRole(User.Role.RESPONDER);
            applicant.advanceAccessVersion();
        }
        db.update("""
                update responder_applications set status = ?, reviewed_at = current_timestamp, reviewed_by = ?, review_note = ? where user_id = ?
                """, review.decision().name(), reviewerId, review.note() == null ? null : review.note().strip(), userId);
        notifications.accountUpdate(userId, "responder", "Responder application updated", switch (review.decision()) {
            case APPROVED -> "Approved. Sign in again to set your availability.";
            case CHANGES_NEEDED -> "A reviewer requested changes. Open your application for details.";
            case DECLINED -> "Your application was declined. Open it to see the review.";
        });
        return find(userId).orElseThrow();
    }

    private User requireApplicant(UUID userId) {
        var user = users.lockById(userId).filter(User::isEnabled)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Applicant is unavailable."));
        if (user.getRole() != User.Role.USER || !Boolean.TRUE.equals(user.getIsVerified())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Confirm your email before applying.");
        }
        return user;
    }
}
