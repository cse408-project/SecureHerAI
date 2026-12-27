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
                          @NotBlank @Size(max = 120) String branchName, @NotBlank @Size(max = 255) String address,
                          @NotNull @jakarta.validation.constraints.Min(-90) @jakarta.validation.constraints.Max(90) Double workLatitude,
                          @NotNull @jakarta.validation.constraints.Min(-180) @jakarta.validation.constraints.Max(180) Double workLongitude,
                          OffsetDateTime editingSubmission) {}
    public enum Decision { APPROVED, DECLINED, CHANGES_NEEDED }
    public record Review(@NotNull Decision decision, @Size(max = 300) String note,
                         UUID documentVersion, Boolean detailsConfirmed, String reviewedName, @NotNull OffsetDateTime submittedAt) {}
    public record Application(UUID userId, Responder.ResponderType responderType, String badgeNumber, String branchName,
                              String address, Double workLatitude, Double workLongitude, String status, OffsetDateTime submittedAt, String reviewNote) {}
    public record ReviewItem(String fullName, String email, Application application, UUID documentVersion, boolean generated, boolean matched) {}
    public record ActiveResponder(UUID userId, String fullName, Responder.ResponderType responderType,
                                  String badgeNumber, String branchName, int accessVersion, boolean generated, String status, String address) {}
    public record Revocation(@NotNull @PositiveOrZero Integer accessVersion, @NotBlank @Size(max = 300) String reason) {}

    private static final RowMapper<Application> APPLICATION = (row, index) -> new Application(row.getObject("user_id", UUID.class),
            Responder.ResponderType.valueOf(row.getString("responder_type")), row.getString("badge_number"),
            row.getString("branch_name"), row.getString("address"), row.getObject("work_latitude", Double.class),
            row.getObject("work_longitude", Double.class), row.getString("status"),
            row.getObject("submitted_at", OffsetDateTime.class), row.getString("review_note"));

    private final JdbcTemplate db;
    private final UserRepository users;
    private final ResponderRepository responders;
    private final ResponderDocumentService documents;
    private final NotificationJobRepository jobs;
    private final NotificationService notifications;

    static Responder.ResponderType suggestedService(String occupation) {
        if (occupation == null) return null;
        return switch (occupation.strip().toLowerCase(Locale.ROOT)) {
            case "medical", "doctor", "physician", "nurse", "registered nurse", "paramedic",
                    "medical officer", "ডাক্তার", "চিকিৎসক", "নার্স", "প্যারামেডিক" -> Responder.ResponderType.MEDICAL;
            case "police", "police officer", "পুলিশ", "পুলিশ কর্মকর্তা" -> Responder.ResponderType.POLICE;
            case "fire", "fire service", "firefighter", "fire fighter", "ফায়ার সার্ভিস", "ফায়ার ফাইটার" -> Responder.ResponderType.FIRE;
            case "security", "security guard", "security officer", "নিরাপত্তা কর্মী", "নিরাপত্তা প্রহরী" -> Responder.ResponderType.SECURITY;
            default -> null;
        };
    }

    public record Coverage(long responders, long generated, int radiusKm, long sameService) {}

    public Optional<Coverage> coverage(UUID userId) {
        return db.query("""
            select u.occupation,r.responder_type,count(r.user_id) as total, count(*) filter (where r.generated) as examples
            from users u left join (
                select s.user_id,s.work_latitude,s.work_longitude,s.responder_type,p.generated
                from responders s join users p on p.id=s.user_id
                where p.role='RESPONDER' and p.is_enabled and (s.is_active or p.generated)
            ) r on r.work_latitude between u.work_latitude-0.046 and u.work_latitude+0.046
                and power(sin(radians(r.work_latitude-u.work_latitude)/2),2)
                  + cos(radians(u.work_latitude))*cos(radians(r.work_latitude))
                  * power(sin(radians(r.work_longitude-u.work_longitude)/2),2) <= power(sin(5.0/12742),2)
            where u.id=? and u.role='USER' and u.work_latitude is not null and u.occupation is not null
            group by u.id,r.responder_type
            """, rs -> {
                long total = 0, examples = 0, matching = 0;
                if (!rs.next()) return Optional.<Coverage>empty();
                var service = suggestedService(rs.getString("occupation"));
                if (service == null) return Optional.<Coverage>empty();
                do {
                    total += rs.getLong("total");
                    examples += rs.getLong("examples");
                    if (service.name().equals(rs.getString("responder_type"))) matching += rs.getLong("total");
                } while (rs.next());
                return Optional.of(new Coverage(total, examples, 5, matching));
            }, userId);
    }

    public Optional<Application> find(UUID userId) {
        return db.query("select * from responder_applications where user_id = ?", APPLICATION, userId).stream().findFirst();
    }

    @Transactional
    public Application submit(UUID userId, Request request) {
        return submitChecked(userId, request, null, null, false);
    }

    @Transactional
    public Application submitChecked(UUID userId, Request request, UUID version, String checkedName, boolean matched) {
        var applicant = requireApplicant(userId);
        if (version != null && (!applicant.getFullName().equals(checkedName)
                || documents.find(userId).filter(d -> version.equals(d.id())).isEmpty()))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Document or profile changed. Try again.");
        if (request.editingSubmission() != null && find(userId).filter(a -> "PENDING".equals(a.status())
                && a.submittedAt().isEqual(request.editingSubmission())).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Application changed. Refresh before editing.");
        }
        if (documents.find(userId).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Upload a current credential before applying.");
        }
        String badge = request.badgeNumber().strip().toUpperCase(Locale.ROOT);
        if (badge.length() > 80) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Badge or staff ID is too long.");
        int written = db.update("""
                insert into responder_applications (user_id, responder_type, badge_number, branch_name, address, work_latitude, work_longitude, status)
                values (?, ?, ?, ?, ?, ?, ?, 'PENDING')
                on conflict (user_id) do update set responder_type = excluded.responder_type,
                    badge_number = excluded.badge_number, branch_name = excluded.branch_name, address = excluded.address,
                    work_latitude = excluded.work_latitude, work_longitude = excluded.work_longitude,
                    status = 'PENDING', submitted_at = current_timestamp, reviewed_at = null, reviewed_by = null, review_note = null
                where responder_applications.status in ('DECLINED', 'REVOKED')
                   or (responder_applications.status='PENDING' and responder_applications.submitted_at=?)
                   or (responder_applications.status='APPROVED' and ?)
                   or (responder_applications.status = 'CHANGES_NEEDED' and exists (
                       select 1 from responder_documents d where d.user_id = excluded.user_id
                       and d.uploaded_at > responder_applications.reviewed_at and d.expires_at > now()))
                """, userId, request.responderType().name(), badge,
                request.branchName().strip(), request.address().strip(), request.workLatitude(), request.workLongitude(),
                request.editingSubmission(), applicant.getRole() == User.Role.RESPONDER);
        if (written == 0) {
            if (find(userId).filter(value -> "CHANGES_NEEDED".equals(value.status())).isPresent()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Upload a new supporting document before resubmitting.");
            }
            throw new ResponseStatusException(HttpStatus.CONFLICT, "You already have an application under review.");
        }
        if (matched && version != null) {
            db.update("update responder_applications set verified_name=? where user_id=?", checkedName,userId);
            documents.audit(userId,null,version,"AUTO_MATCHED");
        }
        return find(userId).orElseThrow();
    }

    public List<ReviewItem> pending(int page, UUID applicant) {
        return db.query("""
                select a.*, u.full_name, u.email, u.generated, d.media_id,
                    a.verified_name=u.full_name and exists(select 1 from responder_document_audit h
                        where h.user_id=a.user_id and h.media_id=d.media_id and h.action='AUTO_MATCHED'
                        and h.happened_at>=a.submitted_at) as matched
                from responder_applications a join users u on u.id = a.user_id
                left join responder_documents d on d.user_id = a.user_id and d.expires_at > now()
                where a.status = 'PENDING' and u.is_enabled and u.role in ('USER','RESPONDER')
                  and (?::uuid is null or a.user_id=?)
                order by u.generated, a.submitted_at, a.user_id limit 50 offset ?
                """, (row, index) -> new ReviewItem(row.getString("full_name"), row.getString("email"),
                APPLICATION.mapRow(row, index), row.getObject("media_id", UUID.class), row.getBoolean("generated"),
                row.getBoolean("matched")), applicant, applicant, Math.max(0L, page) * 50);
    }

    public record StaffPage(List<ActiveResponder> responders, boolean hasMore) {}

    public StaffPage active(int page, String query) {
        if (page < 0 || page > 10000 || query.length() > 120)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid responder search.");
        var results = staff(query.strip(), 13, page * 12);
        return new StaffPage(results.subList(0, Math.min(12, results.size())), results.size() > 12);
    }

    public List<ActiveResponder> active() {
        return staff("", null, 0);
    }

    private List<ActiveResponder> staff(String query, Integer limit, int offset) {
        return db.query("""
                select u.id, u.full_name, r.responder_type, r.badge_number, r.branch_name, u.access_version, u.generated,
                       r.status, r.address
                from responders r join users u on u.id = r.user_id
                where u.role = 'RESPONDER' and u.is_enabled and r.is_active
                  and strpos(lower(concat_ws(' ',u.full_name,r.branch_name,r.badge_number,r.responder_type,r.address)),lower(?))>0
                order by u.generated, u.full_name, u.id limit ? offset ?
                """, (row, index) -> new ActiveResponder(row.getObject("id", UUID.class), row.getString("full_name"),
                Responder.ResponderType.valueOf(row.getString("responder_type")), row.getString("badge_number"),
                row.getString("branch_name"), row.getInt("access_version"), row.getBoolean("generated"),
                row.getString("status"), row.getString("address")), query, limit, offset);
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
                    reviewed_by = ?, review_note = ? where user_id = ?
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
        if (!application.submittedAt().isEqual(review.submittedAt())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Application changed. Reload and review the new details.");
        }
        if (review.decision() == Decision.CHANGES_NEEDED && (review.note() == null || review.note().isBlank())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Explain what the applicant needs to replace.");
        }
        boolean updating = applicant.getRole() == User.Role.RESPONDER;
        boolean matched = review.decision() == Decision.APPROVED && Boolean.TRUE.equals(db.queryForObject("""
                select exists(select 1 from responder_applications a join responder_document_audit h on h.user_id=a.user_id
                where a.user_id=? and a.verified_name=? and h.media_id=? and h.action='AUTO_MATCHED'
                and h.happened_at>=a.submitted_at)
                """,Boolean.class,userId,applicant.getFullName(),review.documentVersion()));
        documents.recordDecision(userId, reviewerId, review.documentVersion(), review.decision(),
                matched || Boolean.TRUE.equals(review.detailsConfirmed()));
        if (review.decision() == Decision.APPROVED) {
            if (review.documentVersion() == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A current credential is required.");
            }
            if (!applicant.getFullName().equals(review.reviewedName()) || !matched && !Boolean.TRUE.equals(db.queryForObject("""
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
            responder.setWorkLatitude(application.workLatitude());
            responder.setWorkLongitude(application.workLongitude());
            responder.setVerifiedName(applicant.getFullName());
            if (!updating) responder.setStatus(Responder.Status.OFF_DUTY);
            responder.setIsActive(!applicant.isGenerated() || applicant.isAccountNonLocked());
            try {
                responders.saveAndFlush(responder);
            } catch (DataIntegrityViolationException cause) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "The responder record could not be approved. Check the badge assignment.");
            }
            if (!updating) {
                applicant.setRole(User.Role.RESPONDER);
                applicant.advanceAccessVersion();
            }
        }
        db.update("""
                update responder_applications set status = ?, reviewed_at = current_timestamp, reviewed_by = ?, review_note = ? where user_id = ?
                """, review.decision().name(), reviewerId, review.note() == null ? null : review.note().strip(), userId);
        notifications.accountUpdate(userId, "responder", "Responder application updated", switch (review.decision()) {
            case APPROVED -> updating ? "Your responder details have been updated." : "Approved. Sign in again to set your availability.";
            case CHANGES_NEEDED -> "A reviewer requested changes. Open your application for details.";
            case DECLINED -> "Your application was declined. Open it to see the review.";
        });
        return find(userId).orElseThrow();
    }

    private User requireApplicant(UUID userId) {
        var user = users.lockById(userId).filter(User::isEnabled)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Applicant is unavailable."));
        if (user.getRole() == User.Role.ADMIN || !Boolean.TRUE.equals(user.getIsVerified())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Confirm your email before applying.");
        }
        return user;
    }
}
