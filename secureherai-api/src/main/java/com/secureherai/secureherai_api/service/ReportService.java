package com.secureherai.secureherai_api.service;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.secureherai.secureherai_api.dto.report.ReportRequest;
import com.secureherai.secureherai_api.dto.report.ReportResponse;
import com.secureherai.secureherai_api.entity.AlertResponder;
import com.secureherai.secureherai_api.entity.IncidentReport;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.entity.ReportEvidence;
import com.secureherai.secureherai_api.enums.AlertStatus;
import com.secureherai.secureherai_api.repository.AlertResponderRepository;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.IncidentReportRepository;
import com.secureherai.secureherai_api.repository.UserRepository;
import com.secureherai.secureherai_api.repository.ReportEvidenceRepository;
import java.time.LocalDateTime;

@Service
@Transactional
public class ReportService {

    @Autowired
    private ReportCollaborationService collaboration;

    @org.springframework.beans.factory.annotation.Autowired
    private StoredMediaService storedMedia;

    private static final Logger logger = LoggerFactory.getLogger(ReportService.class);

    @Autowired
    private IncidentReportRepository reportRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private ReportEvidenceRepository evidenceRepository;

    @Autowired
    private AlertResponderRepository alertResponderRepository;

    @Autowired
    private AlertRepository alertRepository;

    private boolean assigned(UUID alertId, UUID userId) {
        return alertId != null && alertResponderRepository.findByAlertIdAndResponderId(alertId, userId)
                .map(entry -> switch (entry.getStatus()) {
                    case ACCEPTED, EN_ROUTE, ARRIVED, RESOLVED -> true;
                    default -> false;
                }).orElse(false);
    }

    public ReportResponse.ReportDetailsResponse getReportByAlertId(UUID alertId, UUID requestingUserId, String userRole) {
        return reportRepository.findByAlertId(alertId)
                .map(report -> getReportDetails(report.getId(), requestingUserId, userRole))
                .orElseGet(() -> new ReportResponse.ReportDetailsResponse(false, null, "No report found for this alert"));
    }

    /**
     * Submit a new incident report
     */
    public ReportResponse.GenericResponse submitReport(UUID userId, ReportRequest.SubmitReport request) {
        try {
            Optional<User> userOpt = userRepository.lockById(userId);
            if (userOpt.isEmpty()) {
                logger.warn("User not found: {}", userId);
                return new ReportResponse.GenericResponse(false, null, "User not found");
            }

            logger.debug("User found: {}", userOpt.get().getFullName());

            UUID owner = userId;
            if (request.getAlertId() != null) {
                var alert = alertRepository.lockById(request.getAlertId());
                if (alert.isEmpty()) return new ReportResponse.GenericResponse(false, null, "Alert is unavailable for this report.");
                owner = alert.get().getUserId();
                if (!owner.equals(userId) && (userOpt.get().getRole() != User.Role.RESPONDER
                        || !userOpt.get().isEnabled() || !assigned(request.getAlertId(), userId))) {
                    return new ReportResponse.GenericResponse(false, null, "Alert is unavailable for this report.");
                }
                Optional<IncidentReport> existingReport = reportRepository.findByAlertId(request.getAlertId());
                if (existingReport.isPresent()) {
                    logger.warn("Report already exists for alert: {}", request.getAlertId());
                    return new ReportResponse.GenericResponse(false, null,
                            "An incident report already exists for this alert");
                }
            }

            if (request.getAlertId() == null && reportRepository
                    .countByUserIdAndAlertIdIsNullAndGeneratedFalseAndCreatedAtAfter(userId, LocalDateTime.now().minusDays(7)) >= 3) {
                return new ReportResponse.GenericResponse(false, null, "You can create three standalone reports in seven days.");
            }
            List<String> files = request.getEvidence() == null ? List.of() : request.getEvidence().stream().distinct().toList();
            if (files.size() > StoredMediaService.MAX_CASE_FILES)
                return new ReportResponse.GenericResponse(false, null, "A report can have up to two attachments.");
            for (String url : files) {
                if (url == null || !storedMedia.canAttach(userId, url) || determineFileTypeFromUrl(url) == null)
                    return new ReportResponse.GenericResponse(false, null, "Choose a valid attachment up to 5 MB.");
            }

            // Check for potential duplicate reports (same user, time, location, type within
            // 15 minutes)
            // Only check location-based duplicates if location is provided
            if (request.getLocation() != null) {
                java.time.LocalDateTime reportTime = request.getIncidentTime();
                java.time.LocalDateTime startTime = reportTime.minusMinutes(15);
                java.time.LocalDateTime endTime = reportTime.plusMinutes(15);

                List<IncidentReport> recentReports = reportRepository.findByUserIdAndIncidentTimeBetween(owner,
                        startTime, endTime);
                for (IncidentReport existing : recentReports) {
                    // Check if it's very similar (same type and close location)
                    if (existing.getIncidentType().equals(request.getIncidentType())
                            && existing.getLatitude() != null && existing.getLongitude() != null) {
                        // Calculate distance between coordinates (simple approximation)
                        double latDiff = Math.abs(existing.getLatitude().doubleValue()
                                - request.getLocation().getLatitude().doubleValue());
                        double lonDiff = Math.abs(existing.getLongitude().doubleValue()
                                - request.getLocation().getLongitude().doubleValue());

                        // If within ~50 meters (approximately 0.0005 degrees) and exactly same type
                        if (latDiff < 0.0005 && lonDiff < 0.0005 &&
                                existing.getDescription().toLowerCase().contains(request.getDescription().toLowerCase()
                                        .substring(0, Math.min(20, request.getDescription().length())))) {
                            logger.warn("Potential duplicate report detected for user: {} at similar time and location",
                                    userId);
                            return new ReportResponse.GenericResponse(false, null,
                                    "A very similar report already exists. If this is a different incident, please wait 15 minutes or provide more details.");
                        }
                    }
                }
            }

            logger.debug("Creating new incident report...");

            // Create new incident report with or without location
            IncidentReport report;
            if (request.getLocation() != null) {
                report = new IncidentReport(
                        owner,
                        request.getIncidentType(),
                        request.getDescription(),
                        request.getLocation().getLatitude(),
                        request.getLocation().getLongitude(),
                        request.getIncidentTime(),
                        owner.equals(userId) ? request.getVisibility() : "private",
                        owner.equals(userId) && Boolean.TRUE.equals(request.getAnonymous()));
            } else {
                report = new IncidentReport(
                        owner,
                        request.getIncidentType(),
                        request.getDescription(),
                        request.getIncidentTime(),
                        owner.equals(userId) ? request.getVisibility() : "private",
                        owner.equals(userId) && Boolean.TRUE.equals(request.getAnonymous()));
            }

            logger.debug("Report created, setting optional fields...");

            // Set optional fields
            if (request.getAddress() != null) {
                report.setAddress(request.getAddress());
            }

            if (request.getAlertId() != null) {
                report.setAlertId(request.getAlertId());
            }

            if (request.getInvolvedParties() != null) {
                report.setInvolvedParties(request.getInvolvedParties());
            }

            logger.debug("Saving report to database...");

            // Save the report
            IncidentReport savedReport = reportRepository.save(report);

            logger.info("Report saved successfully with ID: {}", savedReport.getId());

            if (!files.isEmpty()) {
                var attachments = new ArrayList<ReportEvidence>();
                for (String url : files) {
                    var attachment = new ReportEvidence(savedReport.getId(), url, determineFileTypeFromUrl(url), null);
                    attachment.setUploaderId(userId);
                    attachments.add(attachment);
                }
                evidenceRepository.saveAll(attachments);
            }

            String successMessage = "Incident report submitted successfully";
            if (!files.isEmpty()) successMessage += " with " + files.size() + " evidence file(s)";

            return new ReportResponse.GenericResponse(
                    true,
                    successMessage,
                    null,
                    savedReport.getId());

        } catch (Exception e) {
            throw new IllegalStateException("An error occurred while submitting the report", e);
        }
    }

    /**
     * Get all reports for a user
     */
    public ReportResponse.UserReportsResponse getUserReports(UUID userId) {
        try {
            logger.debug("Retrieving reports for user: {}", userId);

            // Verify user exists
            Optional<User> userOpt = userRepository.findById(userId);
            if (userOpt.isEmpty()) {
                logger.warn("User not found when retrieving reports: {}", userId);
                return new ReportResponse.UserReportsResponse(false, null, "User not found");
            }

            List<IncidentReport> reports = authoredReports(userOpt.get());
            logger.debug("Found {} reports for user: {}", reports.size(), userId);

            List<ReportResponse.ReportSummary> reportSummaries = reports.stream()
                    .map(this::convertToReportSummary)
                    .collect(Collectors.toList());

            return new ReportResponse.UserReportsResponse(true, reportSummaries, null);

        } catch (Exception e) {
            logger.error("Error retrieving reports for user {}: {}", userId, e.getMessage(), e);
            return new ReportResponse.UserReportsResponse(false, null,
                    "An error occurred while retrieving reports: " + e.getMessage());
        }
    }

    public ReportResponse.UserReportsResponse getUserReportsByTime(UUID userId, LocalDateTime start,
            LocalDateTime end) {
        try {
            logger.debug("Retrieving reports for user: {}", userId);

            // Verify user exists
            Optional<User> userOpt = userRepository.findById(userId);
            if (userOpt.isEmpty()) {
                logger.warn("User not found when retrieving reports: {}", userId);
                return new ReportResponse.UserReportsResponse(false, null, "User not found");
            }

            List<IncidentReport> reports = authoredReports(userOpt.get());
            logger.debug("Found {} reports for user: {}", reports.size(), userId);

            List<ReportResponse.ReportSummary> reportSummaries = reports.stream()
                    .map(this::convertToReportSummary)
                    .collect(Collectors.toList());

            reportSummaries = reportSummaries.stream()
                    .filter(report -> !report.getCreatedAt().isBefore(start) && !report.getCreatedAt().isAfter(end))
                    .collect(Collectors.toList());

            return new ReportResponse.UserReportsResponse(true, reportSummaries, null);

        } catch (Exception e) {
            logger.error("Error retrieving reports for user {}: {}", userId, e.getMessage(), e);
            return new ReportResponse.UserReportsResponse(false, null,
                    "An error occurred while retrieving reports: " + e.getMessage());
        }
    }

    /**
     * Get detailed information for a specific report with access control
     * 
     * Permission Matrix:
     * - Report Owner: Full access, can view all evidence, can edit
     * - Accepted Responder (who accepted the alert linked to report): Full access,
     * can view all evidence, can edit
     * - Other Responders: Can view officials_only + public evidence, cannot edit
     * - Regular Users: Can view public evidence only, cannot edit
     * - Admin: Full access
     * 
     * Response includes:
     * - canEdit: boolean indicating if user can edit this report
     * - evidenceVisibility: what level of evidence the user can see
     */
    public ReportResponse.ReportDetailsResponse getReportDetails(UUID reportId, UUID userId, String userRole) {
        try {
            logger.debug("Retrieving report details for report: {} by user: {} with role: {}", reportId, userId,
                    userRole);

            // Find the report first
            Optional<IncidentReport> reportOpt = reportRepository.findById(reportId);
            if (reportOpt.isEmpty()) {
                logger.warn("Report not found - Report: {}", reportId);
                return new ReportResponse.ReportDetailsResponse(false, null, "Report not found");
            }

            IncidentReport report = reportOpt.get();

            // Determine access permissions
            boolean isOwner = report.getUserId().equals(userId);
            boolean isAdmin = "ADMIN".equals(userRole);
            boolean isResponder = "RESPONDER".equals(userRole);
            boolean isPublicReport = "public".equals(report.getVisibility());
            boolean isOfficialsOnly = "officials_only".equals(report.getVisibility());

            boolean isAcceptedResponder = isResponder && assigned(report.getAlertId(), userId);
            boolean canView = isAdmin || isOwner || isAcceptedResponder;
            if (!canView) {
                if (isResponder && (isPublicReport || isOfficialsOnly)) {
                    canView = true;
                } else if (!isResponder && isPublicReport) {
                    canView = true;
                }
            }

            if (!canView) {
                logger.warn("Access denied for report details - Report: {}, User: {}, Role: {}, Visibility: {}",
                        reportId, userId, userRole, report.getVisibility());
                return new ReportResponse.ReportDetailsResponse(false, null,
                        "Access denied. You don't have permission to view this report.");
            }

            boolean fullAccess = isOwner || isAcceptedResponder || isAdmin;
            boolean coauthor = !isOwner && collaboration.isCoauthor(report, userId, userRole);
            var reportDetails = convertToReportDetailsWithPermissions(report, userId, isOwner, isAcceptedResponder,
                    coauthor, fullAccess);
            return new ReportResponse.ReportDetailsResponse(true, reportDetails, null);

        } catch (Exception e) {
            logger.error("Error retrieving report details for report {}: {}", reportId, e.getMessage(), e);
            return new ReportResponse.ReportDetailsResponse(false, null,
                    "An error occurred while retrieving report details: " + e.getMessage());
        }
    }

    /**
     * Upload evidence for a report.
     * Allowed users: Report owner OR the responder who accepted the alert
     */
    public ReportResponse.GenericResponse uploadEvidence(UUID userId, ReportRequest.UploadEvidence request) {
        try {
            logger.debug("Uploading evidence for report: {} by user: {}", request.getReportId(), userId);

            // First, try to find the report
            Optional<IncidentReport> reportOpt = reportRepository.lockById(request.getReportId());
            if (reportOpt.isEmpty()) {
                logger.warn("Report not found for evidence upload - Report: {}", request.getReportId());
                return new ReportResponse.GenericResponse(false, null, "Report not found");
            }

            IncidentReport report = reportOpt.get();

            // Check if user is authorized to upload evidence
            // User must be either the report owner OR the accepted responder for the alert
            boolean isOwner = userId.equals(report.getUserId());
            boolean isAcceptedResponder = !isOwner && assigned(report.getAlertId(), userId)
                    && userRepository.findById(userId).filter(User::isEnabled)
                            .map(u -> u.getRole() == User.Role.RESPONDER).orElse(false);
            boolean coauthor = !isOwner && !isAcceptedResponder && isCurrentCoauthor(report, userId);
            if (!isOwner && !isAcceptedResponder && !coauthor) {
                logger.warn(
                        "Access denied for evidence upload - Report: {}, User: {} (not owner or accepted responder)",
                        request.getReportId(), userId);
                return new ReportResponse.GenericResponse(false, null,
                        "Access denied: You cannot attach evidence to this report");
            }

            var existing = evidenceRepository.findByReportIdOrderByUploadedAt(report.getId());
            var known = existing.stream().map(ReportEvidence::getFileUrl).collect(Collectors.toSet());
            if (report.getAlertId() != null) {
                for (var linked : storedMedia.linkedSosFiles(report.getId(), userId, isOwner || isAcceptedResponder, isAcceptedResponder))
                    known.add(linked.reference());
            }
            var additions = request.getEvidence().stream().distinct().filter(url -> !known.contains(url)).toList();
            if (additions.isEmpty()) return new ReportResponse.GenericResponse(true, "Evidence uploaded successfully", null);
            if (existing.size() + additions.size() > StoredMediaService.MAX_CASE_FILES)
                return new ReportResponse.GenericResponse(false, null, "A report can have up to two attachments.");
            List<ReportEvidence> evidenceList = new ArrayList<>();
            for (String url : additions) {
                if (url == null || !storedMedia.canAttach(userId, url))
                    return new ReportResponse.GenericResponse(false, null, "Choose a valid attachment up to 5 MB.");
                String fileType = determineFileTypeFromUrl(url);
                if (fileType == null) {
                    logger.warn("Unsupported file type for URL: {}", url);
                    return new ReportResponse.GenericResponse(false, null, "Unsupported file type for URL: " + url);
                }

                // 3. Create evidence entity
                ReportEvidence evidence = new ReportEvidence(
                        request.getReportId(),
                        url,
                        fileType,
                        request.getDescription());
                evidence.setUploaderId(userId);
                evidenceList.add(evidence);
            }

            // 4. Store URLs in database
            evidenceRepository.saveAll(evidenceList);

            logger.info("Evidence uploaded successfully for report: {}", request.getReportId());
            return new ReportResponse.GenericResponse(true, "Evidence uploaded successfully", null);

        } catch (Exception e) {
            throw new IllegalStateException("An error occurred while uploading evidence", e);
        }
    }

    /**
     * Delete evidence from a report.
     * Allowed users: Report owner OR the responder who accepted the alert
     */
    public ReportResponse.GenericResponse deleteEvidence(UUID userId, ReportRequest.DeleteEvidence request) {
        try {
            logger.debug("Deleting evidence from report: {} by user: {}", request.getReportId(), userId);

            // First, try to find the report
            Optional<IncidentReport> reportOpt = reportRepository.lockById(request.getReportId());
            if (reportOpt.isEmpty()) {
                logger.warn("Report not found for evidence deletion - Report: {}", request.getReportId());
                return new ReportResponse.GenericResponse(false, null, "Report not found");
            }

            IncidentReport report = reportOpt.get();

            // Check if user is authorized to delete evidence
            // User must be either the report owner OR the accepted responder for the alert
            boolean isOwner = userId.equals(report.getUserId());
            boolean isAcceptedResponder = !isOwner && assigned(report.getAlertId(), userId)
                    && userRepository.findById(userId).filter(User::isEnabled)
                            .map(u -> u.getRole() == User.Role.RESPONDER).orElse(false);
            boolean coauthor = !isOwner && !isAcceptedResponder && isCurrentCoauthor(report, userId);
            if (!isOwner && !isAcceptedResponder && !coauthor) {
                logger.warn(
                        "Access denied for evidence deletion - Report: {}, User: {} (not owner or accepted responder)",
                        request.getReportId(), userId);
                return new ReportResponse.GenericResponse(false, null,
                        "Access denied: You cannot remove evidence from this report");
            }

            // Check if evidence exists
            Optional<ReportEvidence> evidenceOpt = evidenceRepository.findByReportIdAndFileUrl(request.getReportId(),
                    request.getEvidenceUrl());
            if (evidenceOpt.isEmpty()) {
                logger.warn("Evidence not found for deletion - Report: {}, URL: {}", request.getReportId(),
                        request.getEvidenceUrl());
                return new ReportResponse.GenericResponse(false, null, "Evidence not found");
            }

            if (!isOwner && !userId.equals(evidenceOpt.get().getUploaderId())) {
                return new ReportResponse.GenericResponse(false, null, "Only the uploader or report owner can remove this attachment");
            }

            // Delete evidence from database
            evidenceRepository.deleteByReportIdAndFileUrl(request.getReportId(), request.getEvidenceUrl());

            logger.info("Evidence deleted successfully from report: {} - URL: {}", request.getReportId(),
                    request.getEvidenceUrl());
            return new ReportResponse.GenericResponse(true, "Evidence deleted successfully", null);

        } catch (Exception e) {
            logger.error("Error deleting evidence from report {}: {}", request.getReportId(), e.getMessage(), e);
            return new ReportResponse.GenericResponse(false, null,
                    "An error occurred while deleting evidence: " + e.getMessage());
        }
    }

    /**
     * Update report (comprehensive update for all fields).
     * Permission rules:
     * - Report owner: Can edit all fields
     * - Accepted responder: Can edit all fields
     * - Other responders/admin: Can only update status
     */
    public ReportResponse.GenericResponse updateReport(UUID userId, String userRole,
            ReportRequest.UpdateReport request) {
        try {
            logger.debug("Updating report: {} by user: {} with role: {}", request.getReportId(), userId, userRole);

            // Verify report exists
            Optional<IncidentReport> reportOpt = reportRepository.lockById(request.getReportId());
            if (reportOpt.isEmpty()) {
                logger.warn("Report not found - Report: {}", request.getReportId());
                return new ReportResponse.GenericResponse(false, null, "Report not found");
            }

            IncidentReport report = reportOpt.get();

            // Check user's relationship to this report
            boolean isOwner = report.getUserId().equals(userId);
            boolean isResponder = "RESPONDER".equals(userRole) || "ADMIN".equals(userRole);
            boolean isAcceptedResponder = "RESPONDER".equals(userRole) && assigned(report.getAlertId(), userId);

            // Determine if user can edit full report (owner or accepted responder)
            boolean canEditFull = isOwner || isAcceptedResponder;
            boolean coauthor = !canEditFull && collaboration.isCoauthor(report, userId, userRole);
            if (!canEditFull && !coauthor && !("ADMIN".equals(userRole)
                    || (isResponder && ReportCollaborationService.communityVisible(report, userRole)))) {
                return new ReportResponse.GenericResponse(false, null, "Access denied");
            }
            if (request.getExpectedUpdatedAt() != null && !request.getExpectedUpdatedAt().equals(report.getUpdatedAt())) {
                return new ReportResponse.GenericResponse(false, null, "This report changed. Reopen it before editing again.");
            }
            if (coauthor) {
                if (request.getLocation() != null || request.getAddress() != null || request.getIncidentTime() != null
                        || request.getVisibility() != null || request.getAnonymous() != null || request.getStatus() != null
                        || request.getInvolvedParties() != null || request.getActionTaken() != null || request.getIncidentType() != null) {
                    return new ReportResponse.GenericResponse(false, null, "Co-authors can edit the incident description only");
                }
                updateNarrative(report, userId, request.getDescription());
                return new ReportResponse.GenericResponse(true, "Report updated successfully", null);
            }

            // Access control: Regular users can only modify their own reports
            // Responders can modify status of any report OR full edit if they accepted
            if (!isOwner && !isResponder) {
                logger.warn("Access denied for report update - Report: {}, User: {}, Role: {}", request.getReportId(),
                        userId, userRole);
                return new ReportResponse.GenericResponse(false, null, "Access denied");
            }

            // Check status update authorization
            if (request.getStatus() != null && !request.getStatus().trim().isEmpty()) {
                if (!isResponder && !request.getStatus().equals("submitted")) {
                    logger.warn("Only responders can change status to under_review or resolved - User: {}, Role: {}",
                            userId, userRole);
                    return new ReportResponse.GenericResponse(false, null,
                            "Only responders can change status to under_review or resolved");
                }
            }

            // For responders who are NOT the accepted responder, only allow status updates
            if (!canEditFull && isResponder) {
                if (request.getStatus() == null || request.getStatus().trim().isEmpty()) {
                    logger.warn("Non-accepted responders can only update status - User: {}, Report: {}", userId,
                            request.getReportId());
                    return new ReportResponse.GenericResponse(false, null,
                            "Only the report owner or accepted responder can fully edit this report. Other responders can only update status.");
                }
                // Only update status for non-accepted responders
                report.setStatus(request.getStatus().trim());
                reportRepository.save(report);
                logger.info("Report status updated by responder: {} to {}", userId, request.getStatus());
                return new ReportResponse.GenericResponse(true, "Report status updated successfully", null);
            }

            // Update fields if they are provided (for report owner or accepted responder)
            String newType = isOwner && request.getIncidentType() != null ? request.getIncidentType() : report.getIncidentType();
            var newTime = request.getIncidentTime() != null ? request.getIncidentTime() : report.getIncidentTime();
            if ((!newType.equals(report.getIncidentType()) || !newTime.equals(report.getIncidentTime()))
                    && reportRepository.existsByUserIdAndIncidentTimeAndIncidentType(report.getUserId(), newTime, newType)) {
                return new ReportResponse.GenericResponse(false, null, "Another report already uses this incident time and type");
            }
            report.setIncidentType(newType);
            updateNarrative(report, userId, request.getDescription());

            if (request.getLocation() != null) {
                if (request.getLocation().getLatitude() != null) {
                    report.setLatitude(request.getLocation().getLatitude());
                }
                if (request.getLocation().getLongitude() != null) {
                    report.setLongitude(request.getLocation().getLongitude());
                }
            }

            if (request.getAddress() != null) {
                report.setAddress(request.getAddress().trim());
            }

            if (request.getIncidentTime() != null) {
                report.setIncidentTime(request.getIncidentTime());
            }

            if (isOwner && request.getVisibility() != null && !request.getVisibility().trim().isEmpty()) {
                if ("public".equals(report.getVisibility()) && !"public".equals(request.getVisibility().trim())) {
                    var files = evidenceRepository.findByReportIdOrderByUploadedAt(report.getId());
                    files.forEach(file -> file.setPublicAllowed(false));
                    evidenceRepository.saveAll(files);
                    if (report.getAlertId() != null) storedMedia.resetSosPublication(report.getAlertId(),userId);
                }
                report.setVisibility(request.getVisibility().trim());
            }

            if (isOwner && request.getAnonymous() != null) {
                report.setAnonymous(request.getAnonymous());
            }

            if (request.getActionTaken() != null) {
                report.setActionTaken(request.getActionTaken().trim());
            }

            if (request.getInvolvedParties() != null) {
                report.setInvolvedParties(request.getInvolvedParties());
            }

            if (request.getStatus() != null && !request.getStatus().trim().isEmpty()) {
                report.setStatus(request.getStatus().trim());
            }

            reportRepository.save(report);

            logger.info("Report updated successfully: {}", request.getReportId());
            return new ReportResponse.GenericResponse(true, "Report updated successfully", null);

        } catch (Exception e) {
            logger.error("Error updating report {}: {}", request.getReportId(), e.getMessage(), e);
            return new ReportResponse.GenericResponse(false, null,
                    "An error occurred while updating the report: " + e.getMessage());
        }
    }

    /**
     * Get reports for all authenticated users (with appropriate visibility
     * filtering)
     */
    public ReportResponse.UserReportsResponse getAllReports(String userRole) {
        try {
            logger.debug("Retrieving reports for user role: {}", userRole);
            var reportSummaries = visibleReports(userRole);
            reportSummaries.sort(REPORT_ORDER);
            return new ReportResponse.UserReportsResponse(true, reportSummaries, null);

        } catch (Exception e) {
            logger.error("Error retrieving reports for role {}: {}", userRole, e.getMessage(), e);
            return new ReportResponse.UserReportsResponse(false, null,
                    "An error occurred while retrieving reports: " + e.getMessage());
        }
    }

    private static final java.util.Comparator<ReportResponse.ReportSummary> REPORT_ORDER =
            java.util.Comparator.comparing(ReportResponse.ReportSummary::getCreatedAt).reversed()
                    .thenComparing(ReportResponse.ReportSummary::getReportId);

    private List<ReportResponse.ReportSummary> visibleReports(String role) {
        var reports = "ADMIN".equals(role) ? reportRepository.findAll()
                : "RESPONDER".equals(role) ? reportRepository.findPublicReports()
                : reportRepository.findByVisibility("public");
        var summaries = new ArrayList<ReportResponse.ReportSummary>();
        reports.forEach(row -> summaries.add(convertToReportSummary(row)));
        return summaries;
    }

    /**
     * Convert IncidentReport entity to ReportSummary DTO
     */
    private ReportResponse.ReportSummary convertToReportSummary(IncidentReport report) {
        String truncatedDescription = report.getDescription().length() > 100
                ? report.getDescription().substring(0, 100) + "..."
                : report.getDescription();

        ReportResponse.LocationInfo location = new ReportResponse.LocationInfo(
                publicCoordinate(report, report.getLatitude()),
                publicCoordinate(report, report.getLongitude()),
                !report.isGenerated() && "public".equals(report.getVisibility()) ? null : report.getAddress());

        var summary = new ReportResponse.ReportSummary(
                report.getId(),
                report.getIncidentType(),
                truncatedDescription,
                location,
                report.getIncidentTime(),
                report.getStatus(),
                report.getVisibility(),
                report.getAnonymous(),
                report.getCreatedAt());
        summary.setGenerated(report.isGenerated());
        return summary;
    }

    private java.math.BigDecimal publicCoordinate(IncidentReport report, java.math.BigDecimal coordinate) {
        return report.isGenerated() || coordinate == null || !"public".equals(report.getVisibility()) ? coordinate
                : coordinate.setScale(2, java.math.RoundingMode.HALF_UP);
    }

    @Transactional
    public void setEvidencePublic(UUID reportId, UUID actor, String reference, boolean allow) {
        reportRepository.lockById(reportId).orElseThrow(() ->
                new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.NOT_FOUND));
        var file = evidenceRepository.findByReportIdAndFileUrl(reportId,reference)
                .filter(item -> actor.equals(item.getUploaderId()) && storedMedia.ownedBy(actor, reference))
                .orElseThrow(() -> new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.NOT_FOUND));
        file.setPublicAllowed(allow);
        evidenceRepository.save(file);
    }

    private ReportResponse.ReportDetails convertToReportDetailsWithPermissions(
            IncidentReport report, UUID viewer, boolean owner, boolean acceptedResponder, boolean coauthor,
            boolean fullAccess) {
        ReportResponse.ReportDetails details = new ReportResponse.ReportDetails();

        details.setGenerated(report.isGenerated());
        details.setReportId(report.getId());
        details.setUserId(owner ? report.getUserId() : null);
        details.setAlertId(fullAccess ? report.getAlertId() : null);
        details.setIncidentType(report.getIncidentType());
        details.setDescription(report.getDescription());

        ReportResponse.LocationInfo location = new ReportResponse.LocationInfo(
                fullAccess ? report.getLatitude() : publicCoordinate(report, report.getLatitude()),
                fullAccess ? report.getLongitude() : publicCoordinate(report, report.getLongitude()),
                fullAccess || report.isGenerated() || !"public".equals(report.getVisibility()) ? report.getAddress() : null);
        details.setLocation(location);

        details.setAddress(location.getAddress());
        details.setIncidentTime(report.getIncidentTime());
        details.setStatus(report.getStatus());
        details.setVisibility(report.getVisibility());
        details.setAnonymous(report.getAnonymous());
        details.setActionTaken(report.getActionTaken());
        details.setInvolvedParties(fullAccess ? report.getInvolvedParties() : null);
        details.setCreatedAt(report.getCreatedAt());
        details.setUpdatedAt(report.getUpdatedAt());
        details.setCanEdit(owner || acceptedResponder || coauthor);
        details.setCanManageReport(owner);

        details.setNarrativeOnly(coauthor && !acceptedResponder);
        boolean published = "public".equals(report.getVisibility());
        var attachments = evidenceRepository.findByReportIdOrderByUploadedAt(report.getId());
        if (owner || acceptedResponder || coauthor) {
            int remaining = Math.max(0, StoredMediaService.MAX_CASE_FILES - attachments.size());
            details.setAttachmentSlots(remaining);
            details.setCanAddEvidence(remaining > 0);
        }
        var visible = new java.util.LinkedHashSet<String>();
        var publicFiles = new ArrayList<String>();
        for (var file : attachments) {
            boolean allowed = published && file.isPublicAllowed();
            if (fullAccess || viewer.equals(file.getUploaderId()) || allowed) visible.add(file.getFileUrl());
            if (allowed || (file.isPublicAllowed() && viewer.equals(file.getUploaderId()))) publicFiles.add(file.getFileUrl());
        }
        var publishable = new ArrayList<String>();
        var removable = new ArrayList<String>();
        for (var file : attachments) {
            if (viewer.equals(file.getUploaderId())) publishable.add(file.getFileUrl());
            if (owner || (acceptedResponder || coauthor) && viewer.equals(file.getUploaderId()))
                removable.add(file.getFileUrl());
        }
        if (report.getAlertId() != null) {
            var linked = storedMedia.linkedSosFiles(report.getId(), viewer, fullAccess, acceptedResponder && !owner);
            var sources = new ArrayList<String>();
            var voice = new ArrayList<String>();
            for (var item : linked) {
                if (!visible.add(item.reference())) continue;
                if (item.allowed() && (published || item.mine())) publicFiles.add(item.reference());
                if (item.voice()) voice.add(item.reference());
                if (fullAccess) sources.add(item.reference());
                if (fullAccess && item.mine()) {
                    publishable.add(item.reference());
                    removable.add(item.reference());
                }
            }
            details.setSosEvidence(sources);
            details.setVoiceEvidence(voice);
        }
        details.setEvidence(List.copyOf(visible));
        details.setPublicEvidence(publicFiles);
        details.setPublishableEvidence(publishable);
        details.setRemovableEvidence(removable);

        return details;
    }

    private List<IncidentReport> authoredReports(User user) {
        boolean official = user.getRole() == User.Role.ADMIN || user.getRole() == User.Role.RESPONDER;
        return reportRepository.findAuthoredReports(user.getId(), official, com.secureherai.secureherai_api.entity.ReportClaim.Status.APPROVED);
    }

    private boolean isCurrentCoauthor(IncidentReport report, UUID userId) {
        return userRepository.findById(userId).filter(User::isEnabled)
                .map(user -> collaboration.isCoauthor(report, userId, user.getRole().name())).orElse(false);
    }

    private void updateNarrative(IncidentReport report, UUID editor, String description) {
        if (description != null && !description.isBlank() && !description.strip().equals(report.getDescription())) {
            report.setDescription(description.strip());
            collaboration.recordNarrativeEdit(report.getId(), editor);
        }
    }

    /**
     * Search reports by query
     */
    public ReportResponse.UserReportsResponse searchReports(String query, UUID userId, String userRole, int page,
            int size) {
        try {
            logger.info("Searching reports for user: {}, query: '{}', role: {}", userId, query, userRole);

            List<IncidentReport> reports;

            // Handle special search queries
            if ("public-reports".equalsIgnoreCase(query)) {
                // For public reports, check if user has appropriate role
                if ("ADMIN".equals(userRole) || "RESPONDER".equals(userRole)) {
                    reports = reportRepository.findByVisibilityOrderByCreatedAtDesc("public");
                } else {
                    reports = new ArrayList<>();
                }
            } else if ("private-reports".equalsIgnoreCase(query)) {
                // Only show user's own private reports
                reports = reportRepository.findByUserIdAndVisibilityOrderByCreatedAtDesc(userId, "private");
            } else if (isValidIncidentType(query)) {
                // Search by incident type (only user's own reports)
                reports = reportRepository.findByUserIdAndIncidentTypeOrderByCreatedAtDesc(userId, query.toLowerCase());
            } else {
                // General text search in descriptions and addresses
                reports = reportRepository.findByUserIdAndSearchQuery(userId, query);
            }

            // Apply pagination manually (simple approach)
            int startIndex = page * size;
            int endIndex = Math.min(startIndex + size, reports.size());
            if (startIndex >= reports.size()) {
                reports = new ArrayList<>();
            } else {
                reports = reports.subList(startIndex, endIndex);
            }

            List<ReportResponse.ReportSummary> summaries = reports.stream()
                    .map(this::convertToReportSummary)
                    .collect(Collectors.toList());

            logger.info("Found {} reports for search query: '{}'", summaries.size(), query);
            return new ReportResponse.UserReportsResponse(true, summaries, null);

        } catch (Exception e) {
            logger.error("Error searching reports for user: {}, query: '{}'", userId, query, e);
            return new ReportResponse.UserReportsResponse(false, null, "Failed to search reports");
        }
    }

    /**
     * Filter reports by criteria
     */
    public ReportResponse.UserReportsResponse filterReports(String incidentType, String visibility, String status,
            UUID userId, String userRole, int page, int size) {
        try {
            logger.info("Filtering reports for user: {}, type: {}, visibility: {}, status: {}",
                    userId, incidentType, visibility, status);

            List<IncidentReport> reports;

            // Start with user's reports
            reports = reportRepository.findByUserIdOrderByCreatedAtDesc(userId);

            // Apply filters
            if (incidentType != null && !incidentType.isEmpty()) {
                reports = reports.stream()
                        .filter(r -> incidentType.equals(r.getIncidentType()))
                        .collect(Collectors.toList());
            }

            if (visibility != null && !visibility.isEmpty()) {
                reports = reports.stream()
                        .filter(r -> visibility.equals(r.getVisibility()))
                        .collect(Collectors.toList());
            }

            if (status != null && !status.isEmpty()) {
                reports = reports.stream()
                        .filter(r -> status.equals(r.getStatus()))
                        .collect(Collectors.toList());
            }

            // Apply pagination
            int startIndex = page * size;
            int endIndex = Math.min(startIndex + size, reports.size());
            if (startIndex >= reports.size()) {
                reports = new ArrayList<>();
            } else {
                reports = reports.subList(startIndex, endIndex);
            }

            List<ReportResponse.ReportSummary> summaries = reports.stream()
                    .map(this::convertToReportSummary)
                    .collect(Collectors.toList());

            logger.info("Found {} reports after filtering", summaries.size());
            return new ReportResponse.UserReportsResponse(true, summaries, null);

        } catch (Exception e) {
            logger.error("Error filtering reports for user: {}", userId, e);
            return new ReportResponse.UserReportsResponse(false, null, "Failed to filter reports");
        }
    }

    /**
     * Combined search and filter reports with advanced query support
     */
    public ReportResponse.UserReportsResponse searchAndFilterReports(
            String query, String incidentType, String visibility, String status,
            UUID userId, String userRole, int page, int size) {
        if (page < 0 || size < 1) return new ReportResponse.UserReportsResponse(false, null, "Invalid page or size");
        try {
            var reports = new java.util.LinkedHashMap<UUID, ReportResponse.ReportSummary>();
            boolean ownPrivate = "private-reports".equalsIgnoreCase(query);
            boolean onlyPublic = "public-reports".equalsIgnoreCase(query);
            if (!ownPrivate) {
                for (var row : visibleReports(userRole)) reports.put(row.getReportId(), row);
            }
            if (!onlyPublic && (ownPrivate || !"ADMIN".equals(userRole))) {
                for (var row : reportRepository.findByUserIdOrderByCreatedAtDesc(userId)) {
                    reports.put(row.getId(), convertToReportSummary(row));
                }
            }
            String term = query == null || ownPrivate || onlyPublic ? "" : query.trim().toLowerCase(java.util.Locale.ROOT);
            var summaries = reports.values().stream()
                    .filter(row -> !ownPrivate || "private".equals(row.getVisibility()))
                    .filter(row -> !onlyPublic || "public".equals(row.getVisibility()))
                    .filter(row -> visibility == null || visibility.equalsIgnoreCase(row.getVisibility()))
                    .filter(row -> incidentType == null || incidentType.equalsIgnoreCase(row.getIncidentType()))
                    .filter(row -> status == null || status.equalsIgnoreCase(row.getStatus()))
                    .filter(row -> term.isEmpty() || java.util.stream.Stream.of(row.getDescription(), row.getIncidentType(),
                            row.getLocation() == null ? null : row.getLocation().getAddress())
                            .anyMatch(value -> value != null && value.toLowerCase(java.util.Locale.ROOT).contains(term)))
                    .sorted(REPORT_ORDER).skip((long) page * size).limit(size).toList();
            return new ReportResponse.UserReportsResponse(true, summaries, null);
        } catch (Exception e) {
            logger.error("Error searching and filtering reports", e);
            return new ReportResponse.UserReportsResponse(false, null, "Failed to search and filter reports");
        }
    }

    /**
     * Delete a report
     */
    public ReportResponse.GenericResponse deleteReport(UUID reportId, UUID userId, String userRole) {
        try {
            logger.info("Attempting to delete report: {} by user: {} with role: {}", reportId, userId, userRole);

            Optional<IncidentReport> reportOpt = reportRepository.lockById(reportId);
            if (reportOpt.isEmpty()) {
                return new ReportResponse.GenericResponse(false, null, "Report not found");
            }

            IncidentReport report = reportOpt.get();

            // Check permissions: users can only delete their own reports, admins can delete
            // any
            if (!report.getUserId().equals(userId) && !"ADMIN".equals(userRole)) {
                return new ReportResponse.GenericResponse(false, null,
                        "You don't have permission to delete this report");
            }

            if (report.getAlertId() != null) storedMedia.resetSosPublication(report.getAlertId(), report.getUserId());
            reportRepository.delete(report);

            logger.info("Successfully deleted report: {}", reportId);
            return new ReportResponse.GenericResponse(true, "Report deleted successfully", null);

        } catch (Exception e) {
            logger.error("Error deleting report {}: {}", reportId, e.getMessage(), e);
            return new ReportResponse.GenericResponse(false, null, "Failed to delete report: " + e.getMessage());
        }
    }

    /**
     * Get report categories for filtering
     */
    public ReportResponse.CategoriesResponse getReportCategories() {
        try {
            ReportResponse.Categories categories = new ReportResponse.Categories();

            categories.setIncidentTypes(List.of("harassment", "theft", "assault", "accident", "emergency", "other"));
            categories.setVisibilityOptions(List.of("public", "officials_only", "private"));
            categories.setStatusOptions(List.of("submitted", "under_review", "resolved", "closed"));

            return new ReportResponse.CategoriesResponse(true, categories, null);

        } catch (Exception e) {
            logger.error("Error getting report categories", e);
            return new ReportResponse.CategoriesResponse(false, null, "Failed to get categories");
        }
    }

    /**
     * Get report statistics for user
     */
    public ReportResponse.StatsResponse getReportStats(UUID userId, String userRole) {
        try {
            logger.info("Getting report stats for user: {}, role: {}", userId, userRole);

            List<IncidentReport> userReports = reportRepository.findByUserIdOrderByCreatedAtDesc(userId);

            ReportResponse.ReportStats stats = new ReportResponse.ReportStats();
            stats.setTotalReports(userReports.size());

            // Count by type
            java.util.Map<String, Integer> reportsByType = new java.util.HashMap<>();
            reportsByType.put("harassment", 0);
            reportsByType.put("theft", 0);
            reportsByType.put("assault", 0);
            reportsByType.put("accident", 0);
            reportsByType.put("emergency", 0);
            reportsByType.put("other", 0);

            for (IncidentReport report : userReports) {
                String type = report.getIncidentType();
                reportsByType.put(type, reportsByType.getOrDefault(type, 0) + 1);
            }
            stats.setReportsByType(reportsByType);

            // Count by status
            java.util.Map<String, Integer> reportsByStatus = new java.util.HashMap<>();
            reportsByStatus.put("submitted", 0);
            reportsByStatus.put("under_review", 0);
            reportsByStatus.put("resolved", 0);
            reportsByStatus.put("closed", 0);

            for (IncidentReport report : userReports) {
                String status = report.getStatus();
                reportsByStatus.put(status, reportsByStatus.getOrDefault(status, 0) + 1);
            }
            stats.setReportsByStatus(reportsByStatus);

            // Count by visibility
            java.util.Map<String, Integer> reportsByVisibility = new java.util.HashMap<>();
            reportsByVisibility.put("public", 0);
            reportsByVisibility.put("officials_only", 0);
            reportsByVisibility.put("private", 0);

            for (IncidentReport report : userReports) {
                String visibility = report.getVisibility();
                reportsByVisibility.put(visibility, reportsByVisibility.getOrDefault(visibility, 0) + 1);
            }
            stats.setReportsByVisibility(reportsByVisibility);

            // Recent reports (last 30 days)
            java.time.LocalDateTime thirtyDaysAgo = java.time.LocalDateTime.now().minusDays(30);
            int recentReports = (int) userReports.stream()
                    .filter(r -> r.getCreatedAt().isAfter(thirtyDaysAgo))
                    .count();
            stats.setRecentReports(recentReports);

            return new ReportResponse.StatsResponse(true, stats, null);

        } catch (Exception e) {
            logger.error("Error getting report stats for user: {}", userId, e);
            return new ReportResponse.StatsResponse(false, null, "Failed to get report statistics");
        }
    }

    // Helper method to validate incident type
    private boolean isValidIncidentType(String incidentType) {
        return incidentType != null &&
                (incidentType.equalsIgnoreCase("harassment") ||
                        incidentType.equalsIgnoreCase("theft") ||
                        incidentType.equalsIgnoreCase("assault") ||
                        incidentType.equalsIgnoreCase("accident") ||
                        incidentType.equalsIgnoreCase("emergency") ||
                        incidentType.equalsIgnoreCase("other"));
    }

    private String determineFileTypeFromUrl(String url) {
        String lowerUrl = url.toLowerCase();

        // Image types
        if (lowerUrl.endsWith(".jpg") || lowerUrl.endsWith(".jpeg") ||
                lowerUrl.endsWith(".png") || lowerUrl.endsWith(".gif") ||
                lowerUrl.endsWith(".bmp") || lowerUrl.endsWith(".webp")) {
            return "image";
        }

        if (lowerUrl.endsWith(".webm")) {
            return storedMedia.find(url).map(media -> media.type().startsWith("audio/") ? "audio" : "video").orElse(null);
        }
        if (lowerUrl.endsWith(".mp4") || lowerUrl.endsWith(".avi") ||
                lowerUrl.endsWith(".mov") || lowerUrl.endsWith(".wmv") ||
                lowerUrl.endsWith(".flv")) {
            return "video";
        }

        // Audio types
        if (lowerUrl.endsWith(".mp3") || lowerUrl.endsWith(".wav") ||
                lowerUrl.endsWith(".flac") || lowerUrl.endsWith(".aac") ||
                lowerUrl.endsWith(".ogg") || lowerUrl.endsWith(".m4a")) {
            return "audio";
        }

        // Document types
        if (lowerUrl.endsWith(".pdf") || lowerUrl.endsWith(".doc") ||
                lowerUrl.endsWith(".docx") || lowerUrl.endsWith(".txt")) {
            return "document";
        }

        return null; // Unsupported file type
    }
}
