package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.dto.sos.LocationDto;
import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.entity.AlertResponder;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.entity.Responder;
import com.secureherai.secureherai_api.repository.NotificationJobRepository;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import com.secureherai.secureherai_api.enums.AlertStatus;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.AlertResponderRepository;
import com.secureherai.secureherai_api.repository.UserRepository;
import com.secureherai.secureherai_api.repository.ResponderRepository;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.time.LocalDateTime;
import java.time.Instant;

/**
 * Service for handling SOS alerts (voice and text-based)
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class SOSService {

    private final AlertRepository alertRepository;
    private final AlertResponderRepository alertResponderRepository;
    private final UserRepository userRepository;
    private final ResponderRepository responderRepository;
    private final NotificationService notificationService;
    private final SettingsService settingsService;
    private final AlertLocationService locations;
    private final NotificationJobRepository jobRepository;
    private final ContactSmsService contactSms;
    private final VoiceArmingService voiceArming;
    private final CancelledAlertService cancelledAlerts;

    public void deleteCancelledAlert(UUID alertId, UUID owner) {
        cancelledAlerts.delete(alertId, owner);
    }

    @Transactional
    public Alert createDeviceVoiceAlert(UUID owner, UUID requestId, LocationDto location, List<String> phones, long voiceAt) {
        return deviceAlert(owner,requestId,location,phones,voiceAt,"voice");
    }

    @Transactional
    public Alert createMotionAlert(UUID owner, UUID requestId, LocationDto location, List<String> phones, long motionAt) {
        return deviceAlert(owner,requestId,location,phones,motionAt,"motion");
    }

    private Alert deviceAlert(UUID owner, UUID requestId, LocationDto location, List<String> phones, long voiceAt, String method) {
        long now = System.currentTimeMillis();
        if (voiceAt < now - 86400000L || voiceAt > now + 300000L) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "SOS timestamp is outside the delivery window.");
        }
        return createAlert(owner, requestId, location, method,
                "Device " + method + " trigger at " + java.time.Instant.ofEpochMilli(voiceAt), phones);
    }

    @Transactional
    public Alert createManualAlert(UUID userId, UUID requestId, LocationDto location) {
        return createAlert(userId, requestId, location, "manual", "Manual SOS");
    }

    @Transactional
    public Alert createManualAlert(UUID userId, UUID requestId, LocationDto location, List<String> deviceRecipients) {
        return createAlert(userId, requestId, location, "manual", "Manual SOS", deviceRecipients);
    }

    @Transactional
    public Alert processVoiceTranscript(UUID userId, UUID requestId, String transcript, LocationDto location) {
        return matchesVoicePhrase(userId, transcript)
                ? createAlert(userId, requestId, location, "voice", "Spoken SOS phrase recognized") : null;
    }

    public void armVoice(UUID userId, UUID requestId) { voiceArming.open(userId, requestId); }
    public void disarmVoice(UUID userId, UUID requestId) { voiceArming.close(userId, requestId); }
    public void requireVoiceArmed(UUID userId, UUID requestId) { voiceArming.requireOpen(userId, requestId, false); }

    @Transactional
    public Alert processArmedVoiceTranscript(UUID userId, UUID requestId, String transcript, LocationDto location) {
        voiceArming.requireOpen(userId, requestId, true);
        return processVoiceTranscript(userId, requestId, transcript, location);
    }

    public boolean matchesVoicePhrase(UUID userId, String transcript) {
        String spoken = normalizePhrase(transcript);
        if (spoken.isEmpty()) return false;
        String configured = normalizePhrase(settingsService.getSosKeyword(userId));
        if (configured.equals(spoken)) return true;
        return configured.equals("help") && List.of("help me",
                "\u0986\u09AE\u09BE\u0995\u09C7 \u09B8\u09BE\u09B9\u09BE\u09AF\u09CD\u09AF \u0995\u09B0\u09C1\u09A8").contains(spoken);
    }

    @Transactional
    public Alert processTextCommand(UUID userId, String message, String keyword, LocationDto location) {
        String configured = normalizePhrase(settingsService.getSosKeyword(userId));
        if (configured.isEmpty() || !configured.equals(normalizePhrase(keyword))) {
            return null;
        }
        return createAlert(userId, UUID.randomUUID(), location, "text", message);
    }

    public Optional<Alert> findAttempt(UUID userId, UUID requestId) {
        return alertRepository.findByUserIdAndClientRequestId(userId, requestId);
    }

    static String normalizePhrase(String value) {
        if (value == null) return "";
        return java.text.Normalizer.normalize(value, java.text.Normalizer.Form.NFKC)
                .toLowerCase(java.util.Locale.ROOT)
                .replaceAll("[^\\p{L}\\p{M}\\p{N}]+", " ").strip();
    }

    public static boolean matchesSafeCheckIn(String transcript) {
        return List.of("i m safe", "i am safe", "আমি নিরাপদে আছি").contains(normalizePhrase(transcript));
    }

    private Alert createAlert(UUID userId, UUID requestId, LocationDto location, String trigger, String message) {
        return createAlert(userId, requestId, location, trigger, message, List.of());
    }

    private Alert createAlert(UUID userId, UUID requestId, LocationDto location, String trigger, String message,
            List<String> deviceRecipients) {
        userRepository.lockById(userId).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        var existing = findAttempt(userId, requestId);
        if (existing.isPresent()) {
            return existing.get();
        }
        cancelledAlerts.rejectReplay(userId, requestId);
        Alert alert = new Alert();
        alert.setUserId(userId);
        alert.setClientRequestId(requestId);
        alert.setTriggerMethod(trigger);
        alert.setAlertMessage(message == null ? null : message.substring(0, Math.min(message.length(), 250)));
        alert.setIncidentType("emergency");
        alert.setSeverity("HIGH");
        alert.setStatus(AlertStatus.WAITING);
        if (location != null && ((location.getObservedAt() == null && location.getAccuracyMeters() == null)
                || location.isRecentAndUsable(Instant.now()))) {
            attachLocation(alert, location);
        }
        Alert saved = alertRepository.save(alert);
        if (!deviceRecipients.isEmpty()) {
            alertRepository.flush();
            contactSms.claimDevice(saved, deviceRecipients);
        }
        jobRepository.queueSosDelivery(saved.getId());
        return saved;
    }

    @Transactional
    public void reportDeviceSms(UUID alertId, UUID userId, String phone, ContactSmsService.DeviceResult result) {
        contactSms.reportDevice(alertId, userId, phone, result);
    }

    @Transactional
    public boolean attachInitialLocation(UUID alertId, UUID userId, LocationDto location) {
        var alert = alertRepository.lockById(alertId)
                .filter(candidate -> candidate.getUserId().equals(userId) && candidate.getStatus().isAlertOngoing())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "No active alert."));
        if (alert.getLatitude() != null && alert.getLongitude() != null) return true;
        if (!location.isRecentAndUsable(Instant.now())) return false;
        attachLocation(alert, location);
        return true;
    }

    private static void attachLocation(Alert alert, LocationDto location) {
        alert.setLatitude(location.getLatitude());
        alert.setLongitude(location.getLongitude());
        alert.setLocationObservedAt(location.getObservedAt());
        if (location.getAddress() != null) {
            alert.setAddress(location.getAddress().substring(0, Math.min(location.getAddress().length(), 250)));
        }
    }

    /**
     * Get all alerts for a specific user
     *
     * @param userId The user ID
     * @return List of user's alerts
     */
    public List<Alert> getUserAlerts(UUID userId) {
        log.info("Getting all alerts for user: {}", userId);
        var alerts = alertRepository.findByUserId(userId);
        var reports = alertRepository.reportIds(alerts.stream().map(Alert::getId).toList());
        alerts.forEach(alert -> alert.setReportId(reports.get(alert.getId())));
        return alerts;
    }

    /**
     * Cancel an alert
     *
     * @param alertId The alert ID
     * @param userId  The user ID (for authorization)
     * @return The updated alert or null if not found or unauthorized
     */
    @Transactional
    public Alert cancelAlert(UUID alertId, UUID userId) {
        var result = alertRepository.lockById(alertId).filter(alert -> alert.getUserId().equals(userId));
        if (result.isEmpty()) return null;
        Alert alert = result.get();
        if (alert.getCanceledAt() != null) return alert;
        if (!alert.getStatus().isAlertOngoing()) return null;
        var now = LocalDateTime.now();
        alert.setStatus(AlertStatus.DELETED);
        alert.setCanceledAt(now);
        alert.setDeletedAt(now);
        for (var assignment : alertResponderRepository.findByAlertId(alertId)) {
            if (assignment.getStatus().isActiveSection() || assignment.getStatus().isPendingSection()) {
                assignment.setStatus(AlertStatus.CANCELED);
                notificationService.refreshInboxAfterCommit(assignment.getResponderId());
            }
        }
        return alertRepository.save(alert);
    }

    /**
     * Get participant location for navigation
     * For Users: returns responder's location
     * For Responders: returns user's location
     */
    @Transactional(readOnly = true)
    public Map<String, Object> getAlertParticipantLocation(UUID alertId, UUID requesterId) {
        log.info("Getting participant location for alert: {} by user: {}", alertId, requesterId);

        // Find the alert
        Optional<Alert> alertOpt = alertRepository.findById(alertId);
        if (!alertOpt.isPresent()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No active alert.");
        }

        Alert alert = alertOpt.get();
        if (!alert.getStatus().isAlertOngoing()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No active alert.");

        // Get the user who created the alert
        Optional<User> userOpt = userRepository.findById(alert.getUserId());
        if (!userOpt.isPresent()) {
            throw new RuntimeException("Alert user not found");
        }
        User alertUser = userOpt.get();

        // Check if requester is the alert user
        boolean isUser = alert.getUserId().equals(requesterId);

        // Check if requester is a responder for this alert
        Optional<AlertResponder> alertResponderOpt = alertResponderRepository.findByAlertIdAndResponderId(alertId,
                requesterId);
        boolean isResponder = alertResponderOpt.map(record -> switch (record.getStatus()) {
            case ACCEPTED, EN_ROUTE, ARRIVED -> true;
            default -> false;
        }).orElse(false);

        if (!isUser && !isResponder) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No active alert.");
        }

        Map<String, Object> result = new HashMap<>();

        if (isUser) {
            // User is requesting responder's location
            // Find ANY responder for this alert
            List<AlertResponder> alertResponders = alertResponderRepository.findByAlertId(alertId);
            if (alertResponders.isEmpty()) {
                throw new RuntimeException("No responder assigned to this alert yet");
            }

            // Get the first accepted responder
            AlertResponder acceptedResponder = alertResponders.stream()
                    .filter(ar -> AlertStatus.ACCEPTED.equals(ar.getStatus()) ||
                            AlertStatus.EN_ROUTE.equals(ar.getStatus()) ||
                            AlertStatus.ARRIVED.equals(ar.getStatus()))
                    .findFirst()
                    .orElseThrow(() -> new RuntimeException("No active responder found for this alert"));

            Optional<Responder> responderOpt = responderRepository.findById(acceptedResponder.getResponderId());
            if (!responderOpt.isPresent()) {
                throw new RuntimeException("Responder not found");
            }
            Responder responder = responderOpt.get();

            result.put("success", true);

            Map<String, Object> participantLocation = new HashMap<>();
            var point = locations.current(alertId, responder.getUserId()).orElse(null);
            participantLocation.put("latitude", point == null ? null : point.latitude());
            participantLocation.put("longitude", point == null ? null : point.longitude());
            participantLocation.put("lastUpdate", point == null ? null : point.lastUpdate());
            result.put("participantLocation", participantLocation);

            Map<String, Object> participantInfo = new HashMap<>();
            participantInfo.put("name", responder.getUser().getFullName());
            participantInfo.put("role", "RESPONDER");
            participantInfo.put("responderType", responder.getResponderType().toString());
            participantInfo.put("badgeNumber", responder.getBadgeNumber());

            // Add contact information
            participantInfo.put("phone", responder.getUser().getPhone());
            participantInfo.put("email", responder.getUser().getEmail());
            participantInfo.put("profilePicture", responder.getUser().getProfilePicture());

            result.put("participantInfo", participantInfo);
        } else {
            // Responder is requesting user's location
            result.put("success", true);

            Map<String, Object> participantLocation = new HashMap<>();
            var point = locations.current(alertId, alertUser.getId()).orElse(null);
            participantLocation.put("latitude", point == null ? alert.getLatitude() : point.latitude());
            participantLocation.put("longitude", point == null ? alert.getLongitude() : point.longitude());
            participantLocation.put("lastUpdate", point != null ? point.lastUpdate()
                    : (alert.getLocationObservedAt() != null ? alert.getLocationObservedAt() : alert.getTriggeredAt()));
            result.put("participantLocation", participantLocation);

            Map<String, Object> participantInfo = new HashMap<>();
            participantInfo.put("name", alertUser.getFullName());
            participantInfo.put("role", "USER");

            // Add contact information
            participantInfo.put("phone", alertUser.getPhone());
            participantInfo.put("email", alertUser.getEmail());
            participantInfo.put("profilePicture", alertUser.getProfilePicture());

            result.put("participantInfo", participantInfo);
        }

        return result;
    }

    // Serialize all response routes with cancellation, reassignment and access revocation.
    @Transactional
    public Alert respond(UUID alertId, UUID responderId, int version, AlertStatus next, String eta, String notes) {
        if (alertId == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose an alert.");
        var account = userRepository.lockById(responderId)
                .filter(user -> user.isEnabled() && user.getRole() == User.Role.RESPONDER && user.getAccessVersion() == version)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Responder access is unavailable."));
        var staff = responderRepository.findByUserId(responderId).filter(r -> Boolean.TRUE.equals(r.getIsActive()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Responder access is unavailable."));
        var alert = alertRepository.lockById(alertId).filter(a -> !a.getUserId().equals(account.getId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Alert unavailable."));
        var assignment = alertResponderRepository.findByAlertIdAndResponderId(alertId, responderId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "No invitation for this alert."));
        var current = assignment.getStatus();
        if (current == next) return alert;
        if (!alert.getStatus().isAlertOngoing() || !current.canTransitionTo(next)
                || (current.isActiveSection() && alert.getStatus() != AlertStatus.ACTIVE)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This request has changed. Refresh your inbox.");
        }
        if (next == AlertStatus.ACCEPTED && staff.getStatus() != Responder.Status.AVAILABLE)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Set your duty status to Available before accepting.");
        if ((eta != null && eta.length() > 80) || (notes != null && notes.length() > 200))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Shorten the response notes or ETA.");

        assignment.setStatus(next);
        var now = LocalDateTime.now();
        if (next == AlertStatus.ACCEPTED) assignment.setAcceptedAt(now);
        if (next == AlertStatus.ARRIVED) assignment.setArrivalTime(now);
        if (eta != null && !eta.isBlank()) assignment.setEta(eta.strip());
        if (notes != null && !notes.isBlank()) assignment.setNotes(notes.strip());
        alertResponderRepository.saveAndFlush(assignment);
        String event = next.name();
        if (next == AlertStatus.ACCEPTED && alert.getStatus() == AlertStatus.WAITING) {
            alert.setStatus(AlertStatus.ACTIVE);
            alertResponderRepository.deleteOtherPendingByAlertId(alertId, responderId);
        } else if (next == AlertStatus.RESOLVED || next == AlertStatus.CANCELED) {
            boolean last = alertResponderRepository.countActiveByAlertId(alertId) == 0;
            if (last && next == AlertStatus.RESOLVED) {
                alert.setStatus(AlertStatus.FINISHED);
                alert.setResolvedAt(now);
            } else if (last) {
                alert.setStatus(AlertStatus.WAITING);
                jobRepository.queueReplacementResponders(alertId);
            } else {
                event = next == AlertStatus.RESOLVED ? "RESPONSE_COMPLETE" : "WITHDRAWN";
            }
        }
        if (next != AlertStatus.REJECTED)
            notificationService.sendAlertStatusUpdate(alert.getUserId(), alertId, event, responderId);
        notificationService.refreshInboxAfterCommit(responderId);
        return alert;
    }

    private boolean assignedToActiveAlert(Alert alert, UUID userId) {
        return alert.getStatus() == AlertStatus.ACTIVE
                && alertResponderRepository.findByAlertIdAndResponderId(alert.getId(), userId)
                   .filter(entry -> entry.getStatus().isActiveSection()).isPresent()
                && userRepository.findById(userId).filter(user -> user.isEnabled() && user.getRole() == User.Role.RESPONDER).isPresent()
                && responderRepository.findByUserId(userId).filter(r -> Boolean.TRUE.equals(r.getIsActive())).isPresent();
    }

    /**
     * Update alert severity (victim or assigned responder can change)
     *
     * @param alertId     The alert ID to update
     * @param userId      The user ID making the update (must be victim or assigned
     *                    responder)
     * @param newSeverity The new severity value (CRITICAL, HIGH, MEDIUM, LOW,
     *                    FALSE_ALARM)
     * @return The updated alert or null if not found/unauthorized
     */
    @Transactional
    public Alert updateAlertSeverity(UUID alertId, UUID userId, String newSeverity) {
        log.info("Updating alert {} severity to {} by user {}", alertId, newSeverity, userId);

        // Find the alert
        var alert = alertRepository.lockById(alertId).filter(a -> a.getStatus().isAlertOngoing()).orElse(null);
        if (alert == null) return null;
        boolean isVictim = alert.getUserId().equals(userId);
        boolean isAssignedResponder = !isVictim && assignedToActiveAlert(alert, userId);

        if (!isVictim && !isAssignedResponder) {
            log.warn("User {} is not authorized to update severity for alert {}", userId, alertId);
            return null;
        }

        // Alert must be ongoing (WAITING or ACTIVE)
        if (!alert.getStatus().isAlertOngoing()) {
            log.warn("Cannot update severity for completed alert {}", alertId);
            throw new IllegalArgumentException("Cannot update severity for a completed alert");
        }

        // Update severity
        alert.setSeverity(newSeverity);
        Alert updatedAlert = alertRepository.save(alert);

        log.info("Alert {} severity updated to {} by {}", alertId, newSeverity, isVictim ? "victim" : "responder");

        return updatedAlert;
    }

    /**
     * Get alert details including responder information if available
     *
     * @param alertId The alert ID to retrieve
     * @param userId  The user ID requesting the details (for authorization)
     * @return Map containing alert details and responder info if available
     */
    @Transactional(readOnly = true)
    public Map<String, Object> getAlertDetails(UUID alertId, UUID userId) {
        log.info("Getting alert details for alertId: {} requested by userId: {}", alertId, userId);

        Map<String, Object> result = new HashMap<>();

        // Find the alert
        Optional<Alert> alertOpt = alertRepository.findById(alertId);
        if (alertOpt.isEmpty()) {
            log.warn("Alert not found: {}", alertId);
            result.put("success", false);
            result.put("error", "Alert not found");
            return result;
        }

        Alert alert = alertOpt.get();

        boolean isAuthorized = alert.getUserId().equals(userId) || assignedToActiveAlert(alert, userId);
        if (!isAuthorized) {
            log.warn("User {} is not authorized to view alert {}", userId, alertId);
            result.put("success", false);
            result.put("error", "Not authorized to view this alert");
            return result;
        }

        // Basic alert details
        result.put("success", true);
        result.put("alert", alert);

        // If there are responders assigned, include their information
        List<AlertResponder> alertResponders = alertResponderRepository.findByAlertId(alertId);
        if (!alertResponders.isEmpty()) {
            List<Map<String, Object>> responderInfoList = new java.util.ArrayList<>();

            for (AlertResponder alertResponder : alertResponders) {
                if (!alertResponder.getStatus().isActiveSection()) continue;
                Optional<Responder> responderOpt = responderRepository.findById(alertResponder.getResponderId());
                if (responderOpt.isPresent()) {
                    Responder responder = responderOpt.get();
                    User responderUser = responder.getUser();

                    Map<String, Object> responderInfo = new HashMap<>();
                    responderInfo.put("responderId", responder.getUserId());
                    responderInfo.put("name", responderUser.getFullName());
                    responderInfo.put("phone", responderUser.getPhone());
                    responderInfo.put("email", responderUser.getEmail());
                    responderInfo.put("profilePicture", responderUser.getProfilePicture());
                    responderInfo.put("responderType", responder.getResponderType().toString());
                    responderInfo.put("badgeNumber", responder.getBadgeNumber());
                    responderInfo.put("status", alertResponder.getStatus());
                    responderInfo.put("acceptedAt", alertResponder.getAcceptedAt());

                    responderInfoList.add(responderInfo);
                }
            }

            result.put("responders", responderInfoList);
        }

        return result;
    }

    /**
     * Poke alert - Send notification to more nearby responders
     * Limited to MAX_POKES (2) pokes per alert
     *
     * @param alertId The alert ID to poke
     * @param userId  The user ID making the poke (must be the victim)
     * @return Map containing result of the poke operation
     */
    @Transactional
    public Map<String, Object> pokeAlert(UUID alertId, UUID userId) {
        log.info("Poking alert {} by user {}", alertId, userId);

        Map<String, Object> result = new HashMap<>();

        // Find the alert
        Optional<Alert> alertOpt = alertRepository.lockById(alertId);
        if (alertOpt.isEmpty()) {
            log.warn("Alert not found: {}", alertId);
            result.put("error", "Alert not found");
            result.put("statusCode", 404);
            return result;
        }

        Alert alert = alertOpt.get();

        // Check authorization: user must be the victim
        if (!alert.getUserId().equals(userId)) {
            log.warn("User {} is not authorized to poke alert {}", userId, alertId);
            result.put("error", "Not authorized to poke this alert");
            result.put("statusCode", 403);
            return result;
        }

        // Alert must be ongoing (WAITING or ACTIVE)
        if (!alert.getStatus().isAlertOngoing()) {
            log.warn("Cannot poke completed alert {}", alertId);
            result.put("error", "Cannot poke a completed alert");
            result.put("statusCode", 400);
            return result;
        }

        // Check poke count limit (MAX_POKES = 2)
        final int MAX_POKES = 2;
        int currentPokeCount = alert.getPokeCount() != null ? alert.getPokeCount() : 0;

        if (currentPokeCount >= MAX_POKES) {
            log.warn("Poke limit reached for alert {}", alertId);
            result.put("error", "Maximum poke limit reached (" + MAX_POKES + " pokes)");
            result.put("statusCode", 429);
            result.put("pokeCount", currentPokeCount);
            result.put("maxPokes", MAX_POKES);
            return result;
        }
        LocalDateTime now = LocalDateTime.now();
        if (alert.getLastPokedAt() != null && alert.getLastPokedAt().isAfter(now.minusMinutes(1))) {
            result.put("error", "Wait one minute before requesting more responders.");
            result.put("statusCode", 429);
            return result;
        }

        // Get victim user
        Optional<User> victimOpt = userRepository.findById(userId);
        if (victimOpt.isEmpty()) {
            log.error("Victim user not found: {}", userId);
            result.put("error", "User not found");
            result.put("statusCode", 404);
            return result;
        }

        User victim = victimOpt.get();

        // Get already notified responder IDs
        List<AlertResponder> existingResponders = alertResponderRepository.findByAlertId(alertId);
        List<UUID> excludeIds = existingResponders.stream()
                .map(AlertResponder::getResponderId)
                .toList();

        // Notify new responders through the notification service
        int notifiedCount = notificationService.pokeAlertToNewResponders(alert, victim, excludeIds);
        alert.setLastPokedAt(now);

        if (notifiedCount == 0) {
            log.warn("No new responders available to notify for alert {}", alertId);
            result.put("error", "No new responders available nearby");
            result.put("statusCode", 404);
            return result;
        }

        // Increment poke count
        alert.setPokeCount(currentPokeCount + 1);
        alertRepository.save(alert);

        log.info("Successfully poked alert {} - notified {} new responders (poke {}/{})",
                alertId, notifiedCount, currentPokeCount + 1, MAX_POKES);

        result.put("success", true);
        result.put("message", "Sent invitations to " + notifiedCount + " additional responders.");
        result.put("notifiedCount", notifiedCount);
        result.put("pokeCount", currentPokeCount + 1);
        result.put("maxPokes", MAX_POKES);
        result.put("canPokeAgain", currentPokeCount + 1 < MAX_POKES);

        return result;
    }
}
