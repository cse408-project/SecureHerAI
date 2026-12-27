package com.secureherai.secureherai_api.controller;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.entity.AlertResponder;
import com.secureherai.secureherai_api.entity.Responder;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.enums.AlertStatus;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.AlertResponderRepository;
import com.secureherai.secureherai_api.repository.ResponderRepository;
import com.secureherai.secureherai_api.service.JwtService;
import com.secureherai.secureherai_api.service.InvitationPreview;
import com.secureherai.secureherai_api.repository.UserRepository;

@RestController
@RequestMapping("/api/responder")
public class ResponderController {

    @Autowired
    private ResponderRepository responderRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private AlertRepository alertRepository;

    @Autowired
    private AlertResponderRepository alertResponderRepository;

    @Autowired
    private JwtService jwtService;

    @Autowired
    private com.secureherai.secureherai_api.service.SOSService sosService;

    @Autowired
    private com.secureherai.secureherai_api.service.NotificationService notificationService;

    private boolean hasCurrentResponderAccess(UUID userId, int version) {
        return userRepository.lockById(userId).filter(User::isEnabled)
                .filter(user -> user.getRole() == User.Role.RESPONDER && user.getAccessVersion() == version)
                .isPresent();
    }

    @GetMapping("/profile")
    public ResponseEntity<Object> getResponderProfile(@RequestHeader("Authorization") String authHeader) {
        try {
            // Extract token and validate
            String token = authHeader.replace("Bearer ", "");
            if (!jwtService.isTokenValid(token)) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(createErrorResponse("Authentication token is invalid or expired"));
            }

            Optional<User> userOpt = userRepository.findByEmail(jwtService.extractEmail(token));

            if (userOpt.isEmpty()) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND).body(createErrorResponse("User not found"));
            }

            User user = userOpt.get();
            if (!user.getRole().equals(User.Role.RESPONDER)) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN)
                        .body(createErrorResponse("Access denied. User is not a responder"));
            }

            Optional<Responder> responderOpt = responderRepository.findByUserId(user.getId());
            if (responderOpt.isEmpty()) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(createErrorResponse("Responder profile not found"));
            }

            Responder responder = responderOpt.get();

            Map<String, Object> response = new HashMap<>();
            response.put("success", true);
            response.put("data", createResponderProfileData(user, responder));

            return ResponseEntity.ok(response);

        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(createErrorResponse("Internal server error"));
        }
    }

    @GetMapping("/available")
    public ResponseEntity<Object> getAvailableResponders() {
        try {
            List<Responder> availableResponders = responderRepository
                    .findByStatusAndIsActiveTrue(Responder.Status.AVAILABLE);

            Map<String, Object> response = new HashMap<>();
            response.put("success", true);
            response.put("data", availableResponders.stream()
                    .filter(r -> r.getUser().isEnabled() && r.getUser().getRole() == User.Role.RESPONDER)
                    .map(this::createResponderSummary).toList());

            return ResponseEntity.ok(response);

        } catch (Exception e) {
            return ResponseEntity.status(500).body(createErrorResponse("Internal server error"));
        }
    }

    @org.springframework.transaction.annotation.Transactional
    @PutMapping({"/status", "/availability"})
    public Map<String, Object> updateAvailability(java.security.Principal principal, @RequestBody Map<String, String> request) {
        UUID id = UUID.fromString(principal.getName());
        int version = principal instanceof org.springframework.security.core.Authentication auth
                && auth.getDetails() instanceof Integer number ? number : 0;
        if (!hasCurrentResponderAccess(id, version))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Responder access is unavailable.");
        var responder = responderRepository.findByUserId(id).filter(r -> Boolean.TRUE.equals(r.getIsActive()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Responder access is unavailable."));
        String status = request.get("status");
        if (status == null || !List.of("AVAILABLE","BUSY","OFF_DUTY").contains(status))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a duty status.");
        responder.setStatus(Responder.Status.valueOf(status));
        responder.setLastStatusUpdate(java.time.LocalDateTime.now());
        return Map.of("success", true, "status", status);
    }

    @PutMapping("/profile")
    public void updateResponderProfile() {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "Submit credential changes through Responder details.");
    }

    /**
     * Search for responders by badge number, name, or branch.
     * Used for the forward alert modal to select target responders.
     */
    @GetMapping("/search")
    public ResponseEntity<Object> searchResponders(
            @RequestHeader("Authorization") String authHeader,
            @org.springframework.web.bind.annotation.RequestParam(required = false, defaultValue = "") String query) {
        try {
            String token = authHeader.replace("Bearer ", "");
            if (!jwtService.isTokenValid(token)) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(createErrorResponse("Invalid token"));
            }

            UUID currentUserId = jwtService.extractUserId(token);

            String term = query == null ? "" : query.strip();
            if (term.length() > 100) return ResponseEntity.badRequest().body(createErrorResponse("Shorten your search."));
            var responders = responderRepository.searchResponders(term, currentUserId,
                    org.springframework.data.domain.PageRequest.of(0, 20));
            List<Map<String, Object>> responderList = new java.util.ArrayList<>();
            for (Responder responder : responders) {
                User user = responder.getUser();
                Map<String, Object> data = new HashMap<>();
                data.put("id", responder.getUserId());
                data.put("badgeNumber", responder.getBadgeNumber());
                data.put("fullName", user.getFullName());
                data.put("generated", user.isGenerated());
                data.put("responderType", responder.getResponderType());
                data.put("branchName", responder.getBranchName());
                data.put("status", responder.getStatus().name());
                responderList.add(data);
            }

            Map<String, Object> response = new HashMap<>();
            response.put("success", true);
            response.put("data", responderList);
            response.put("message", "Responders retrieved successfully");

            return ResponseEntity.ok(response);

        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(createErrorResponse("Internal server error"));
        }
    }

    /**
     * Get pending alerts for the responder (alerts they've been notified about or
     * forwarded to them)
     * Shows alerts where responder has PENDING or FORWARDED status in
     * AlertResponder.
     * This ensures batching works correctly - responders only see alerts they were
     * notified for.
     */
    @GetMapping("/pending-alerts")
    public ResponseEntity<Object> getPendingAlerts(@RequestHeader("Authorization") String authHeader) {
        try {
            // Extract token and validate
            String token = authHeader.replace("Bearer ", "");
            if (!jwtService.isTokenValid(token)) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(createErrorResponse("Authentication token is invalid or expired"));
            }

            Optional<User> userOpt = userRepository.findByEmail(jwtService.extractEmail(token));

            if (userOpt.isEmpty()) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND).body(createErrorResponse("User not found"));
            }

            User user = userOpt.get();
            if (!user.getRole().equals(User.Role.RESPONDER)) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN)
                        .body(createErrorResponse("Access denied. User is not a responder"));
            }

            var workplace = activeStaff(user.getId());
            List<AlertResponder> pendingRecords = alertResponderRepository.findPendingOrForwardedForResponder(
                    user.getId());

            var invitations = alertRepository.findAllById(pendingRecords.stream()
                    .map(AlertResponder::getAlertId).toList()).stream()
                    .filter(alert -> alert.getStatus().isAlertOngoing())
                    .collect(Collectors.toMap(Alert::getId, alert -> alert));
            var people = participants(invitations, pendingRecords);
            List<Map<String, Object>> pendingAlerts = new java.util.ArrayList<>();
            for (AlertResponder ar : pendingRecords) {
                Alert alert = invitations.get(ar.getAlertId());
                if (alert == null) continue;
                Map<String, Object> alertData = new HashMap<>();
                alertData.put("id", alert.getId());
                alertData.put("status", alert.getStatus().getValue());
                alertData.put("generated", alert.isGenerated());
                alertData.put("triggerMethod", alert.getTriggerMethod());
                alertData.put("triggeredAt", alert.getTriggeredAt());

                if (ar.getStatus() == AlertStatus.PENDING) {
                    alertData.put("preview", InvitationPreview.of(
                            alert, people.get(alert.getUserId()), user, workplace));
                }
                alertData.put("severity", alert.getSeverity() != null ? alert.getSeverity() : "MEDIUM");
                alertData.put("incidentType", alert.getIncidentType());

                // Responder-specific status (PENDING or FORWARDED)
                alertData.put("responderStatus", ar.getStatus().getValue());
                alertData.put("createdAt", ar.getCreatedAt());

                // Check if this alert was forwarded to this responder
                boolean isForwarded = ar.isForwarded();
                alertData.put("forwarded", isForwarded);
                if (isForwarded && ar.getForwardedFromResponderId() != null) {
                    var forwarder = people.get(ar.getForwardedFromResponderId());
                    if (forwarder != null) alertData.put("forwardedFrom", forwarder.getFullName());
                    alertData.put("forwardedAt", ar.getForwardedAt());
                }

                // Include batch information for debugging
                String notes = ar.getNotes();
                if (notes != null && notes.startsWith("batch_")) {
                    alertData.put("batchNumber", notes.replace("batch_", ""));
                }

                pendingAlerts.add(alertData);
            }

            Map<String, Object> response = new HashMap<>();
            response.put("success", true);
            response.put("data", pendingAlerts);
            response.put("message", "Pending alerts retrieved successfully");

            return ResponseEntity.ok(response);

        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            return ResponseEntity.status(500).body(createErrorResponse("Internal server error"));
        }
    }

    @GetMapping("/resolved-cases")
    public List<AlertRepository.ResolvedCase> resolvedCases(java.security.Principal principal) {
        UUID id = UUID.fromString(principal.getName());
        activeStaff(id);
        return alertRepository.resolvedCases(id);
    }

    private Responder activeStaff(UUID id) {
        return responderRepository.findByUserId(id).filter(r -> Boolean.TRUE.equals(r.getIsActive()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Responder access is unavailable."));
    }

    private Map<UUID, User> participants(Map<UUID, Alert> alerts, List<AlertResponder> assignments) {
        var ids = alerts.values().stream().map(Alert::getUserId).collect(Collectors.toSet());
        for (var entry : assignments) {
            if (entry.getForwardedFromResponderId() != null) ids.add(entry.getForwardedFromResponderId());
        }
        return userRepository.findAllById(ids).stream().collect(Collectors.toMap(User::getId, person -> person));
    }

    @GetMapping("/accepted-alerts")
    public Map<String, Object> getAcceptedAlerts(java.security.Principal principal) {
        var id = UUID.fromString(principal.getName());
        activeStaff(id);
        var assignments = alertResponderRepository.findActiveForResponder(id);
        var alerts = alertRepository.findAllById(assignments.stream().map(AlertResponder::getAlertId).toList())
                .stream().filter(alert -> alert.getStatus() == AlertStatus.ACTIVE)
                .collect(Collectors.toMap(Alert::getId, alert -> alert));
        var people = participants(alerts, assignments);
        var reports = alertRepository.reportIds(List.copyOf(alerts.keySet()));
        var rows = assignments.stream().filter(entry -> alerts.containsKey(entry.getAlertId())).map(entry -> {
            var details = assignmentDetails(entry, alerts.get(entry.getAlertId()), people);
            details.put("reportId", reports.get(entry.getAlertId()));
            return details;
        }).toList();
        return Map.of("success", true, "data", rows, "message", "Active alerts retrieved successfully");
    }

    @GetMapping("/alert-details/{alertId}")
    public ResponseEntity<Object> getAlertDetails(@PathVariable UUID alertId, java.security.Principal principal) {
        var responderId = UUID.fromString(principal.getName());
        activeStaff(responderId);
        var alertResponder = alertResponderRepository.findByAlertIdAndResponderId(alertId, responderId)
                .filter(entry -> entry.getStatus().isActiveSection())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "No active assignment."));
        var alert = alertRepository.findById(alertId)
                .filter(item -> item.getStatus() == AlertStatus.ACTIVE)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "This assignment has ended."));
        var user = userRepository.findById(alert.getUserId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User details not found."));

        Map<String, Object> alertDetails = new HashMap<>();
        alertDetails.put("alertId", alert.getId());
        alertDetails.put("userId", alert.getUserId());
        alertDetails.put("latitude", alert.getLatitude());
        alertDetails.put("longitude", alert.getLongitude());
        alertDetails.put("address", alert.getAddress());
        alertDetails.put("triggerMethod", alert.getTriggerMethod());
        alertDetails.put("alertMessage", alert.getAlertMessage());
        alertDetails.put("triggeredAt", alert.getTriggeredAt());
        alertDetails.put("status", alert.getStatus().getValue());
        alertDetails.put("verificationStatus", alert.getVerificationStatus());

        // Add user information
        Map<String, Object> userDetails = new HashMap<>();
        userDetails.put("userId", user.getId());
        userDetails.put("fullName", user.getFullName());
        userDetails.put("email", user.getEmail());
        userDetails.put("phoneNumber", user.getPhone());
        userDetails.put("profilePicture", user.getProfilePicture());
        userDetails.put("dateOfBirth", user.getDateOfBirth());

        // Add responder-specific information
        Map<String, Object> responderInfo = new HashMap<>();
        responderInfo.put("status", alertResponder.getStatus().getValue());
        responderInfo.put("acceptedAt", alertResponder.getAcceptedAt());
        responderInfo.put("arrivalTime", alertResponder.getArrivalTime());
        responderInfo.put("eta", alertResponder.getEta());
        responderInfo.put("notes", alertResponder.getNotes());

        Map<String, Object> response = new HashMap<>();
        response.put("success", true);
        response.put("alert", alertDetails);
        response.put("user", userDetails);
        response.put("responder", responderInfo);
        response.put("message", "Alert details retrieved successfully");

        return ResponseEntity.ok(response);
    }

    public record ResponseAction(@jakarta.validation.constraints.NotNull UUID alertId, String status, String eta, String reason) {}

    @PutMapping("/accept-alert")
    public Map<String,Object> acceptAlert(java.security.Principal principal, @jakarta.validation.Valid @RequestBody ResponseAction request) {
        return respond(principal, request, AlertStatus.ACCEPTED);
    }

    @PutMapping("/reject-alert")
    public Map<String,Object> rejectAlert(java.security.Principal principal, @jakarta.validation.Valid @RequestBody ResponseAction request) {
        return respond(principal, request, AlertStatus.REJECTED);
    }

    @PutMapping("/cancel-alert")
    public Map<String,Object> cancelAlert(java.security.Principal principal, @jakarta.validation.Valid @RequestBody ResponseAction request) {
        return respond(principal, request, AlertStatus.CANCELED);
    }

    @PutMapping("/update-status")
    public Map<String,Object> updateAlertResponderStatus(java.security.Principal principal, @jakarta.validation.Valid @RequestBody ResponseAction request) {
        if (request.status() == null || !List.of("EN_ROUTE", "ARRIVED", "RESOLVED").contains(request.status()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a valid response status.");
        return respond(principal, request, AlertStatus.valueOf(request.status()));
    }

    private Map<String,Object> respond(java.security.Principal principal, ResponseAction request, AlertStatus status) {
        int version = principal instanceof org.springframework.security.core.Authentication auth
                && auth.getDetails() instanceof Integer number ? number : 0;
        var alert = sosService.respond(request.alertId(), UUID.fromString(principal.getName()), version,
                status, request.eta(), request.reason());
        return Map.of("success", true, "newStatus", status, "status", alert.getStatus(),
                "severity", alert.getSeverity() == null ? "MEDIUM" : alert.getSeverity());
    }

    /**
     * Forward an alert to one or more responders.
     * The forwarder's record is updated to FORWARDED status.
     * New PENDING records are created for target responders with
     * forwardedFromResponderId set.
     * 
     * Request body can contain either:
     * - "responderIds": array of responder user IDs (preferred)
     * - "badgeNumber": single badge number (legacy support)
     */
    public record ForwardInvitation(@jakarta.validation.constraints.NotNull UUID alertId,
            @jakarta.validation.constraints.Size(max = 20) List<@jakarta.validation.constraints.NotNull UUID> responderIds,
            String badgeNumber) {}

    @org.springframework.transaction.annotation.Transactional
    @PutMapping("/forward-alert")
    public Map<String, Object> forwardAlert(java.security.Principal principal,
            @jakarta.validation.Valid @RequestBody ForwardInvitation request) {
        UUID sender = UUID.fromString(principal.getName());
        int accessVersion = principal instanceof org.springframework.security.core.Authentication auth
                && auth.getDetails() instanceof Integer version ? version : 0;
        if (!hasCurrentResponderAccess(sender, accessVersion)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Responder access is unavailable.");
        }
        UUID alertId = request.alertId();
        var alert = alertRepository.lockById(alertId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Alert not found."));
        var current = alertResponderRepository.findByAlertIdAndResponderId(alertId, sender)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "No invitation for this alert."));
        if (!alert.getStatus().isAlertOngoing() || !List.of(AlertStatus.PENDING, AlertStatus.FORWARDED).contains(current.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This invitation can no longer be forwarded.");
        }

        if (current.getStatus() == AlertStatus.FORWARDED) {
            return Map.of("success", true, "forwardedCount", 0);
        }
        List<UUID> targets = request.responderIds();
        if (targets == null || targets.isEmpty()) {
            if (request.badgeNumber() == null || request.badgeNumber().isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a responder.");
            }
            targets = List.of(responderRepository.findByBadgeNumber(request.badgeNumber().strip())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Responder not found.")).getUserId());
        }
        targets = targets.stream().distinct().toList();
        if (targets.size() > 20 || targets.contains(null)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose up to 20 responders.");
        }
        if (targets.contains(sender) || (alert.getUserId() != null && targets.contains(alert.getUserId()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose another responder.");
        }
        long eligibleTargets = responderRepository.findByUserIdIn(targets).stream()
                .filter(responder -> Boolean.TRUE.equals(responder.getIsActive()) && responder.getStatus() == Responder.Status.AVAILABLE && responder.getUser().isEnabled()
                        && responder.getUser().getRole() == User.Role.RESPONDER)
                .count();
        if (eligibleTargets != targets.size()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "One or more responders are unavailable.");
        }

        int forwarded = 0;
        var now = java.time.LocalDateTime.now();
        for (UUID target : targets) {
            var recipient = alertResponderRepository.findByAlertIdAndResponderId(alertId, target)
                    .orElseGet(() -> new AlertResponder(alertId, target, AlertStatus.PENDING));
            if (recipient.getForwardedFromResponderId() != null || recipient.getStatus() != AlertStatus.PENDING) {
                continue;
            }
            recipient.setStatus(AlertStatus.PENDING);
            recipient.setAcceptedAt(null);
            recipient.setArrivalTime(null);
            recipient.setEta(null);
            recipient.setForwardedFromResponderId(sender);
            recipient.setForwardedAt(now);
            recipient.setNotes("forwarded");
            alertResponderRepository.save(recipient);
            notificationService.inviteForwardedResponder(alert, target);
            forwarded++;
        }
        if (forwarded == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "These responders have already handled this invitation.");
        }
        current.setStatus(AlertStatus.FORWARDED);
        alertResponderRepository.save(current);
        notificationService.refreshInboxAfterCommit(sender);
        return Map.of("success", true, "forwardedCount", forwarded);
    }

    private Map<String, Object> assignmentDetails(AlertResponder alertResponder, Alert alert, Map<UUID, User> people) {
        Map<String, Object> data = new HashMap<>();
        data.put("alertId", alertResponder.getAlertId());
        data.put("id", alertResponder.getAlertId());
        data.put("responderId", alertResponder.getResponderId());
        data.put("responderStatus", alertResponder.getStatus().getValue());
        data.put("acceptedAt", alertResponder.getAcceptedAt());
        data.put("arrivalTime", alertResponder.getArrivalTime());
        data.put("eta", alertResponder.getEta());
        data.put("notes", alertResponder.getNotes());
        data.put("createdAt", alertResponder.getCreatedAt());

        data.put("forwarded", alertResponder.isForwarded());
        var forwarder = people.get(alertResponder.getForwardedFromResponderId());
        if (forwarder != null) {
            data.put("forwardedAt", alertResponder.getForwardedAt());
            data.put("forwardedFrom", forwarder.getFullName());
            data.put("forwardedFromId", forwarder.getId());
        }
        data.put("alertStatus", alert.getStatus().getValue());
        data.put("generated", alert.isGenerated());
        data.put("latitude", alert.getLatitude());
        data.put("longitude", alert.getLongitude());
        data.put("address", alert.getAddress());
        data.put("alertMessage", alert.getAlertMessage());
        data.put("triggerMethod", alert.getTriggerMethod());
        data.put("triggeredAt", alert.getTriggeredAt());
        data.put("severity", alert.getSeverity() != null ? alert.getSeverity() : "MEDIUM");
        data.put("incidentType", alert.getIncidentType());
        var victim = people.get(alert.getUserId());
        if (victim != null) {
            Map<String, Object> victimInfo = new HashMap<>();
            victimInfo.put("userId", victim.getId());
            victimInfo.put("fullName", victim.getFullName());
            victimInfo.put("ageBand", InvitationPreview.ageBand(victim));
            victimInfo.put("phone", victim.getPhone());
            victimInfo.put("profilePicture", victim.getProfilePicture());
            data.put("victim", victimInfo);
        }
        return data;
    }

    private Map<String, Object> createErrorResponse(String message) {
        Map<String, Object> response = new HashMap<>();
        response.put("success", false);
        response.put("error", message);
        return response;
    }

    private Map<String, Object> createResponderProfileData(User user, Responder responder) {
        Map<String, Object> data = new HashMap<>();
        data.put("userId", user.getId());
        data.put("fullName", user.getFullName());
        data.put("email", user.getEmail());
        data.put("phoneNumber", user.getPhone());
        data.put("responderType", responder.getResponderType());
        data.put("badgeNumber", responder.getBadgeNumber());
        data.put("branchName", responder.getBranchName());
        data.put("address", responder.getAddress());
        data.put("workLatitude", responder.getWorkLatitude());
        data.put("workLongitude", responder.getWorkLongitude());
        data.put("status", responder.getStatus());
        data.put("isActive", responder.getIsActive());
        data.put("lastStatusUpdate", responder.getLastStatusUpdate());
        return data;
    }

    private Map<String, Object> createResponderSummary(Responder responder) {
        Map<String, Object> data = new HashMap<>();
        data.put("userId", responder.getUserId());
        data.put("fullName", responder.getUser().getFullName());
        data.put("responderType", responder.getResponderType());
        data.put("badgeNumber", responder.getBadgeNumber());
        data.put("status", responder.getStatus());
        data.put("lastStatusUpdate", responder.getLastStatusUpdate());
        return data;
    }

    @GetMapping("/my-alerts")
    public Map<String, Object> getResponderMyAlerts(java.security.Principal principal) {
        var id = UUID.fromString(principal.getName());
        activeStaff(id);
        var entries = alertResponderRepository.findByResponderId(id).stream()
                .filter(entry -> entry.getAcceptedAt() != null).toList();
        var alerts = alertRepository.findAllById(entries.stream().map(AlertResponder::getAlertId).toList())
                .stream().collect(Collectors.toMap(Alert::getId, alert -> alert));
        var current = entries.stream().filter(entry -> entry.getStatus().isActiveSection())
                .map(entry -> alerts.get(entry.getAlertId())).filter(alert -> alert != null && alert.getStatus() == AlertStatus.ACTIVE)
                .collect(Collectors.toMap(Alert::getId, alert -> alert));
        var people = participants(current, List.of());
        var rows = entries.stream().filter(entry -> alerts.containsKey(entry.getAlertId()))
                .sorted(java.util.Comparator.comparing((AlertResponder entry) -> alerts.get(entry.getAlertId()).getTriggeredAt()).reversed())
                .map(entry -> {
                    var alert = alerts.get(entry.getAlertId());
                    var row = new HashMap<String, Object>();
                    row.put("id", alert.getId());
                    row.put("status", alert.getStatus().getValue());
                    row.put("triggerMethod", alert.getTriggerMethod());
                    row.put("generated", alert.isGenerated());
                    row.put("triggeredAt", alert.getTriggeredAt());
                    row.put("resolvedAt", alert.getResolvedAt());
                    row.put("canceledAt", alert.getCanceledAt());
                    row.put("responderId", id);
                    row.put("responderStatus", entry.getStatus().getValue());
                    row.put("acceptedAt", entry.getAcceptedAt());
                    row.put("arrivalTime", entry.getArrivalTime());
                    row.put("eta", entry.getEta());
                    if (current.containsKey(alert.getId())) {
                        row.put("address", alert.getAddress());
                        row.put("latitude", alert.getLatitude());
                        row.put("longitude", alert.getLongitude());
                        row.put("alertMessage", alert.getAlertMessage());
                        var owner = people.get(alert.getUserId());
                        if (owner != null) {
                            row.put("userId", owner.getId());
                            row.put("userFullName", owner.getFullName());
                            row.put("userEmail", owner.getEmail());
                            row.put("userPhone", owner.getPhone());
                        }
                    }
                    return row;
                }).toList();
        return Map.of("success", true, "data", rows, "count", rows.size());
    }
}
