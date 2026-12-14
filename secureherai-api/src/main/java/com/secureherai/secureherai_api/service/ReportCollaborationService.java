package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.dto.notification.NotificationCreateDto;
import com.secureherai.secureherai_api.entity.IncidentReport;
import com.secureherai.secureherai_api.entity.Notification;
import com.secureherai.secureherai_api.entity.ReportClaim;
import com.secureherai.secureherai_api.entity.ReportClaim.Status;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.repository.IncidentReportRepository;
import com.secureherai.secureherai_api.repository.ReportClaimRepository;
import com.secureherai.secureherai_api.repository.UserRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

@Service
@Transactional
public class ReportCollaborationService {
    private final IncidentReportRepository reports;
    private final ReportClaimRepository claims;
    private final UserRepository users;
    private final NotificationService notifications;
    private final JdbcTemplate db;

    public enum Action { APPROVE, DECLINE, WITHDRAW, REMOVE, LEAVE, MUTE, UNMUTE, FLAG,
        OFFER_TRANSFER, CANCEL_TRANSFER, ACCEPT_TRANSFER }
    public record ClaimView(UUID id, UUID reportId, String incidentType, String note, Status status, boolean muted,
                            boolean flagged, boolean transferOffered, Instant updatedAt) {}
    public record Details(boolean primary, boolean canClaim, boolean canTransfer, boolean attributed, ClaimView myClaim,
                          List<ClaimView> claims, List<String> attribution) {}
    public record Inbox(List<ClaimView> received, List<ClaimView> sent) {}

    public ReportCollaborationService(IncidentReportRepository reports, ReportClaimRepository claims, UserRepository users,
            NotificationService notifications, JdbcTemplate db) {
        this.reports = reports;
        this.claims = claims;
        this.users = users;
        this.notifications = notifications;
        this.db = db;
    }

    public static boolean communityVisible(IncidentReport report, String role) {
        return "public".equals(report.getVisibility()) || ("officials_only".equals(report.getVisibility())
                && ("RESPONDER".equals(role) || "ADMIN".equals(role)));
    }

    public boolean isCoauthor(IncidentReport report, UUID user, String role) {
        return communityVisible(report, role) && claims.existsByReportIdAndClaimantIdAndStatus(report.getId(), user, Status.APPROVED);
    }

    public Details details(UUID reportId, UUID viewer, String role) {
        var report = reports.findById(reportId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        boolean primary = report.getUserId().equals(viewer);
        boolean canView = communityVisible(report, role);
        boolean moderator = "ADMIN".equals(role) && !primary;
        if (!primary && !canView && !moderator) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return details(report, viewer, primary, canView, moderator);
    }

    public Inbox inbox(UUID viewer, String role) {
        List<ClaimView> received = claims.findForAuthor(viewer, Status.PENDING, PageRequest.of(0, 50)).stream()
                .map(claim -> view(claim, reports.findById(claim.getReportId()).orElse(null), true)).toList();
        List<ClaimView> sent = claims.findTop50ByClaimantIdOrderByUpdatedAtDesc(viewer).stream().map(claim -> {
            var report = reports.findById(claim.getReportId()).orElse(null);
            if (report == null || report.getUserId().equals(viewer)) return null;
            return view(claim, communityVisible(report, role) ? report : null, false);
        }).filter(Objects::nonNull).toList();
        return new Inbox(received, sent);
    }

    public Details submit(UUID reportId, UUID viewer, String role, String note, boolean attributed) {
        var report = lock(reportId);
        if (report.getUserId().equals(viewer)) throw new ResponseStatusException(HttpStatus.CONFLICT, "You already own this report.");
        if (!communityVisible(report, role)) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        var claim = claims.findByReportIdAndClaimantId(reportId, viewer).orElseGet(() -> newClaim(reportId, viewer));
        if (claim.getStatus() == Status.PENDING || claim.getStatus() == Status.APPROVED) return details(report, viewer, false, true, false);
        if (claim.isMuted()) throw new ResponseStatusException(HttpStatus.CONFLICT, "This report is not accepting another claim from you.");
        if (note.isBlank()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Explain your involvement in the report.");
        claim.setNote(note.strip());
        claim.setStatus(Status.PENDING);
        claim.setAttributed(attributed);
        claim.setUpdatedAt(Instant.now());
        claims.saveAndFlush(claim);
        record(reportId, viewer, claim.getId(), "CLAIMED");
        notify(report.getUserId(), reportId, "Report claim received", "A user requested co-authorship. Review their claim in My reports.");
        return details(report, viewer, false, true, false);
    }

    public void action(UUID reportId, UUID claimId, UUID viewer, String role, Action action) {
        var report = lock(reportId);
        var claim = claims.findByIdAndReportId(claimId, reportId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        boolean claimantAction = action == Action.WITHDRAW || action == Action.LEAVE || action == Action.ACCEPT_TRANSFER;
        UUID actor = claimantAction ? claim.getClaimantId() : report.getUserId();
        if (!actor.equals(viewer) || (claimantAction && report.getUserId().equals(viewer))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        switch (action) {
            case APPROVE -> {
                if (claim.getStatus() == Status.APPROVED) return;
                requireStatus(claim, Status.PENDING);
                var claimant = users.findById(claim.getClaimantId()).filter(User::isEnabled).orElseThrow(() ->
                        new ResponseStatusException(HttpStatus.CONFLICT, "The claimant is unavailable."));
                requireCommunity(report, claimant.getRole().name());
                claim.setStatus(Status.APPROVED);
                notify(claim.getClaimantId(), reportId, "Report claim approved", "You are now a co-author of a report.");
            }
            case DECLINE -> {
                if (claim.getStatus() == Status.DECLINED) return;
                requireStatus(claim, Status.PENDING);
                claim.setStatus(Status.DECLINED);
                notify(claim.getClaimantId(), reportId, "Report claim declined", "The primary author declined your claim.");
            }
            case WITHDRAW -> { requireStatus(claim, Status.PENDING); claim.setStatus(Status.WITHDRAWN); }
            case REMOVE -> {
                requireStatus(claim, Status.APPROVED);
                claim.setStatus(Status.REMOVED);
                notify(claim.getClaimantId(), reportId, "Report co-authorship removed", "The primary author removed your co-author access.");
            }
            case LEAVE -> { requireStatus(claim, Status.APPROVED); claim.setStatus(Status.LEFT); }
            case MUTE -> { if (claim.isMuted()) return; claim.setMuted(true); }
            case UNMUTE -> { if (!claim.isMuted()) return; claim.setMuted(false); }
            case FLAG -> {
                if (claim.isFlagged()) return;
                claim.setFlagged(true);
                for (var moderator : users.findByRole(User.Role.ADMIN)) {
                    if (moderator.isEnabled()) notify(moderator.getId(), reportId, "Report claim flagged",
                            "The primary author flagged a claim for moderator review.");
                }
            }
            case OFFER_TRANSFER -> {
                requireStatus(claim, Status.APPROVED);
                requireTransferable(report);
                if (viewer.equals(claim.getTransferFrom())) return;
                clearOffers(reportId);
                claim.setTransferFrom(viewer);
                notify(claim.getClaimantId(), reportId, "Report ownership offered", "Review the offer before taking primary control of this report.");
            }
            case CANCEL_TRANSFER -> { if (claim.getTransferFrom() == null) return; claim.setTransferFrom(null); }
            case ACCEPT_TRANSFER -> acceptTransfer(report, claim, role);
        }
        if (claim.getStatus() != Status.APPROVED) claim.setTransferFrom(null);
        claim.setUpdatedAt(Instant.now());
        record(reportId, viewer, claimId, action.name());
    }

    public void attribution(UUID reportId, UUID viewer, String role, boolean attributed) {
        var report = lock(reportId);
        if (report.getUserId().equals(viewer)) {
            report.setAuthorAttribution(attributed);
            record(reportId, viewer, null, "ATTRIBUTION_CHANGED");
            return;
        }
        requireCommunity(report, role);
        var claim = claims.findByReportIdAndClaimantId(reportId, viewer)
                .filter(item -> item.getStatus() == Status.APPROVED)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        claim.setAttributed(attributed);
        record(reportId, viewer, claim.getId(), "ATTRIBUTION_CHANGED");
    }

    public void recordNarrativeEdit(UUID reportId, UUID editor) {
        record(reportId, editor, null, "NARRATIVE_EDITED");
    }

    private Details details(IncidentReport report, UUID viewer, boolean primary, boolean canView, boolean moderator) {
        var rows = claims.findByReportIdOrderByUpdatedAtDesc(report.getId());
        var mine = rows.stream().filter(c -> c.getClaimantId().equals(viewer)).findFirst().orElse(null);
        var management = rows.stream().filter(c -> !c.getClaimantId().equals(viewer) && (primary || (moderator && c.isFlagged())))
                .map(c -> view(c, report, true)).toList();
        boolean attributed = primary ? report.isAuthorAttribution() : mine != null && mine.isAttributed();
        boolean canClaim = !primary && canView && (mine == null || (!mine.isMuted() && mine.getStatus() != Status.PENDING
                && mine.getStatus() != Status.APPROVED));
        var attribution = new ArrayList<String>();
        if ("public".equals(report.getVisibility()) && !Boolean.TRUE.equals(report.getAnonymous())) {
            var names = new HashSet<UUID>();
            if (report.isAuthorAttribution()) names.add(report.getUserId());
            rows.stream().filter(c -> c.getStatus() == Status.APPROVED && c.isAttributed()).map(ReportClaim::getClaimantId)
                    .forEach(names::add);
            users.findAllById(names).stream().filter(User::isEnabled).map(User::getFullName).filter(Objects::nonNull)
                    .sorted(String.CASE_INSENSITIVE_ORDER).forEach(attribution::add);
        }
        return new Details(primary, canClaim, primary && transferable(report), attributed,
                primary || mine == null ? null : view(mine, report, false), management, attribution);
    }

    private ClaimView view(ReportClaim claim, IncidentReport report, boolean management) {
        return new ClaimView(claim.getId(), claim.getReportId(), report == null ? null : report.getIncidentType(),
                claim.getNote(), claim.getStatus(), management && claim.isMuted(), management && claim.isFlagged(),
                report != null && report.getUserId().equals(claim.getTransferFrom()), claim.getUpdatedAt());
    }

    private void acceptTransfer(IncidentReport report, ReportClaim claim, String role) {
        requireStatus(claim, Status.APPROVED);
        requireTransferable(report);
        requireCommunity(report, role);
        UUID previous = report.getUserId();
        if (!previous.equals(claim.getTransferFrom())) throw new ResponseStatusException(HttpStatus.CONFLICT, "The offer is no longer active.");
        if (reports.existsByUserIdAndIncidentTimeAndIncidentType(claim.getClaimantId(), report.getIncidentTime(), report.getIncidentType())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "You already own a report for this incident time and type.");
        }
        var former = claims.findByReportIdAndClaimantId(report.getId(), previous).orElseGet(() -> newClaim(report.getId(), previous));
        former.setStatus(Status.APPROVED);
        former.setAttributed(report.isAuthorAttribution());
        former.setMuted(false);
        former.setTransferFrom(null);
        former.setUpdatedAt(Instant.now());
        claims.saveAndFlush(former);
        clearOffers(report.getId());
        report.setUserId(claim.getClaimantId());
        report.setAuthorAttribution(claim.isAttributed());
        claim.setStatus(Status.LEFT);
        notify(previous, report.getId(), "Report ownership transferred", "The co-author accepted your offer and is now the primary author.");
    }

    private void clearOffers(UUID reportId) {
        claims.findByReportIdOrderByUpdatedAtDesc(reportId).forEach(c -> c.setTransferFrom(null));
    }

    private boolean transferable(IncidentReport report) {
        return report.getAlertId() == null && !"private".equals(report.getVisibility());
    }

    private void requireTransferable(IncidentReport report) {
        if (!transferable(report)) throw new ResponseStatusException(HttpStatus.CONFLICT, "Only an unlinked community report can be transferred.");
    }

    private void requireCommunity(IncidentReport report, String role) {
        if (!communityVisible(report, role)) throw new ResponseStatusException(HttpStatus.CONFLICT, "The claimant must be able to view the community report.");
    }

    private void requireStatus(ReportClaim claim, Status status) {
        if (claim.getStatus() != status) throw new ResponseStatusException(HttpStatus.CONFLICT, "This claim has already changed.");
    }

    private ReportClaim newClaim(UUID report, UUID claimant) {
        var claim = new ReportClaim();
        claim.setReportId(report);
        claim.setClaimantId(claimant);
        return claim;
    }

    private IncidentReport lock(UUID reportId) {
        return reports.lockById(reportId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private void record(UUID report, UUID actor, UUID claim, String action) {
        db.update("insert into report_collaboration_events (report_id, actor_id, claim_id, action) values (?, ?, ?, ?)",
                report, actor, claim, action);
    }

    private void notify(UUID user, UUID report, String title, String message) {
        notifications.createNotification(new NotificationCreateDto(user, Notification.NotificationType.SYSTEM_NOTIFICATION,
                Notification.NotificationChannel.IN_APP, title, message, Map.of("reportId", report.toString()), 0));
    }
}
