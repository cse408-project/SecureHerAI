package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.dto.EmergencyAlertDTO;
import com.secureherai.secureherai_api.dto.notification.NotificationCreateDto;
import com.secureherai.secureherai_api.dto.notification.NotificationResponseDto;
import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.entity.AlertResponder;
import com.secureherai.secureherai_api.entity.Notification;
import com.secureherai.secureherai_api.entity.Responder;
import com.secureherai.secureherai_api.entity.TrustedContact;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.enums.AlertStatus;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.AlertResponderRepository;
import com.secureherai.secureherai_api.repository.NotificationRepository;
import com.secureherai.secureherai_api.repository.ResponderRepository;
import com.secureherai.secureherai_api.repository.TrustedContactRepository;
import com.secureherai.secureherai_api.repository.UserRepository;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Service for handling notification operations
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class NotificationService {
    private static final List<Notification.NotificationStatus> UNREAD = List.of(
            Notification.NotificationStatus.PENDING, Notification.NotificationStatus.SENT);

    public void accountUpdate(UUID userId, String target, String title, String message) {
        createNotification(new NotificationCreateDto(userId, Notification.NotificationType.SYSTEM_NOTIFICATION,
                Notification.NotificationChannel.IN_APP, title, message, Map.of("screen", target), 0));
    }


    private final NotificationRepository notificationRepository;
    private final TrustedContactRepository trustedContactRepository;
    private final ResponderRepository responderRepository;
    private final UserRepository userRepository;
    private final EmailService emailService;
    private final AlertResponderRepository alertResponderRepository;
    private final AlertRepository alertRepository;
    private final AlertDeliveryService delivery;
    private final ContactSmsService sms;
    private final SimpMessagingTemplate messagingTemplate;
    private static final Duration EMERGENCY_TTL = Duration.ofMinutes(30);
    private static final int BATCH_SIZE = 10;
    private static final int MAX_RESPONDERS = 10;

    public Optional<NotificationRepository.TrustedSos> trustedSos(long id, UUID recipient) {
        return notificationRepository.trustedSos(id, recipient, LocalDateTime.now());
    }

    /**
     * Create a new notification
     */
    @Transactional
    public NotificationResponseDto createNotification(NotificationCreateDto createDto) {
        log.info("Creating notification for user: {}, type: {}", createDto.getUserId(), createDto.getType());

        // Verify user exists before creating notification to avoid FK constraint
        // violation
        if (!userRepository.existsById(createDto.getUserId())) {
            log.warn("Cannot create notification: user {} not found", createDto.getUserId());
            return null;
        }

        Notification notification = new Notification();
        notification.setUserId(createDto.getUserId());
        notification.setType(createDto.getType());
        notification.setChannel(createDto.getChannel());
        notification.setTitle(createDto.getTitle());
        notification.setMessage(createDto.getMessage());
        notification.setPayload(createDto.getPayload());
        notification.setPriority(createDto.getPriority());

        Notification saved = notificationRepository.save(notification);

        // Send notification asynchronously if needed
        sendNotificationAsync(saved);
        refreshInboxAfterCommit(saved.getUserId());

        return NotificationResponseDto.fromEntity(saved);
    }

    /**
     * Send SOS alert notifications to trusted contacts and nearby responders
     */
    @Transactional
    public void sendSOSAlertNotifications(Alert alert) {
        log.info("Sending SOS alert notifications for alert: {}", alert.getId());

        // Send to trusted contacts
        sendTrustedContactNotifications(alert);

        // Send to nearest active responders
        sendNearbyResponderNotifications(alert, Set.of());
    }

    /**
     * Send notifications to trusted contacts
     */
    private void sendTrustedContactNotifications(Alert alert) {
        List<TrustedContact> trustedContacts = trustedContactRepository.findByUserId(alert.getUserId());
        sms.queue(alert, trustedContacts);

        var type = Notification.NotificationType.EMERGENCY_TRUSTED_CONTACT;
        var notified = notificationRepository.findByAlertIdAndType(alert.getId(), type).stream()
                .map(Notification::getUserId).collect(Collectors.toSet());
        for (TrustedContact contact : trustedContacts) {
            if (contact.getEmail() == null || contact.getEmail().isBlank()) continue;
            delivery.queueEmail(alert, contact);
            userRepository.findByEmail(contact.getEmail().strip().toLowerCase(java.util.Locale.ROOT))
                    .filter(user -> user.isEnabled() && Boolean.TRUE.equals(user.getIsVerified()))
                    .filter(user -> !user.getId().equals(alert.getUserId()) && notified.add(user.getId()))
                    .ifPresent(user -> createNotificationWithTTL(user.getId(), type,
                            Notification.NotificationChannel.IN_APP,
                            alert.isGenerated() ? "Generated SOS" : "Trusted contact SOS",
                            "Open this SOS to see who needs help and call them.",
                            Map.of(), 15, alert.getId(), 0));
        }
    }

    /**
     * Send notifications to nearby active responders with TTL and 10-responder
     * limit
     */
    public void inviteReplacementResponders(Alert alert) {
        var assigned = alertResponderRepository.findByAlertId(alert.getId()).stream()
                .map(AlertResponder::getResponderId).collect(Collectors.toSet());
        sendNearbyResponderNotifications(alert, assigned);
    }

    private void sendNearbyResponderNotifications(Alert alert, Set<UUID> excluded) {
        // Get all active responders
        List<Responder> activeResponders = responderRepository.findByStatusAndIsActiveTrue(Responder.Status.AVAILABLE).stream()
                .filter(responder -> !responder.getUserId().equals(alert.getUserId()) && !excluded.contains(responder.getUserId())
                        && responder.getUser().isEnabled()
                        && responder.getUser().getRole() == User.Role.RESPONDER)
                .toList();

        if (activeResponders.isEmpty()) {
            log.warn("No active responders available for alert: {}", alert.getId());
            return;
        }

        // Calculate distance and sort by nearest
        List<ResponderWithDistance> sortedResponders = selectResponders(alert, activeResponders, MAX_RESPONDERS);

        if (sortedResponders.isEmpty()) {
            log.warn("No responders found within range for alert: {}", alert.getId());
            return;
        }

        log.info("Found {} responders for alert: {}, starting TTL batch process",
                sortedResponders.size(), alert.getId());

        // Send to first batch (nearest 2 responders)
        sendEmergencyBatch(alert, sortedResponders, 1);
    }

    @Transactional
    public void inviteForwardedResponder(Alert alert, UUID recipient) {
        createNotificationWithTTL(recipient, Notification.NotificationType.EMERGENCY_NEARBY,
                Notification.NotificationChannel.IN_APP, "SOS invitation",
                "A responder forwarded an SOS to you. Open Alerts to review it.",
                createAlertPayload(alert), 15, alert.getId(), 1);
    }

    /**
     * Send "Are you safe?" follow-up notification
     */
    @Transactional
    public void sendAreYouSafeNotification(UUID userId, UUID alertId) {
        Map<String, Object> payload = new HashMap<>();
        payload.put("alertId", alertId);
        payload.put("followUpType", "safety_check");

        String title = "🔍 Safety Check";
        String message = "Are you safe? Your emergency alert is still active. Please respond to confirm your status.";

        NotificationCreateDto notificationDto = new NotificationCreateDto(
                userId,
                Notification.NotificationType.ARE_YOU_SAFE,
                Notification.NotificationChannel.BOTH,
                title,
                message,
                payload,
                12 // Very high priority
        );

        createNotification(notificationDto);
    }

    /**
     * Get notifications for a user
     */
    public List<NotificationResponseDto> getUserNotifications(UUID userId) {
        List<Notification> notifications = notificationRepository.findByUserIdOrderByCreatedAtDesc(userId);
        return notifications.stream()
                .map(NotificationResponseDto::fromEntity)
                .collect(Collectors.toList());
    }

    /**
     * Get notifications for a user with pagination
     */
    public Page<NotificationResponseDto> getUserNotifications(UUID userId, Pageable pageable) {
        Page<Notification> notifications = notificationRepository.findByUserIdOrderByCreatedAtDesc(userId, pageable);
        return notifications.map(NotificationResponseDto::fromEntity);
    }

    /**
     * Get unread notifications for a user
     */
    public Page<NotificationResponseDto> getUnreadNotifications(UUID userId, Pageable pageable) {
        return notificationRepository.findByUserIdAndStatusInOrderByCreatedAtDescIdDesc(userId, UNREAD, pageable)
                .map(NotificationResponseDto::fromEntity);
    }

    /**
     * Mark notification as read
     */
    @Transactional
    public boolean markNotificationAsRead(Long notificationId, UUID userId) {
        int updated = notificationRepository.markAsRead(notificationId, userId,
                Notification.NotificationStatus.READ, LocalDateTime.now());
        return updated > 0;
    }

    /**
     * Mark all notifications as read for a user
     */
    @Transactional
    public int markAllNotificationsAsRead(UUID userId) {
        return notificationRepository.markAllAsRead(userId, UNREAD,
                Notification.NotificationStatus.READ,
                LocalDateTime.now());
    }

    /**
     * Count unread notifications for a user
     */
    public long countUnreadNotifications(UUID userId) {
        return notificationRepository.countByUserIdAndStatusIn(userId, UNREAD);
    }

    /**
     * Get all notifications for a specific alert (both in-app and email
     * notifications)
     */
    public Map<String, Object> getAllNotificationsForAlert(UUID alertId, UUID requestingUserId) {
        if (alertRepository.findById(alertId).filter(a -> a.getUserId().equals(requestingUserId)).isEmpty())
            return Map.of("success", false, "message", "Alert unavailable.");
        var notices = notificationRepository.findByAlertIdAndType(alertId, Notification.NotificationType.EMERGENCY_NEARBY);
        return Map.of("success", true, "alertId", alertId, "delivery", delivery.status(alertId),
                "summary", Map.of("respondersNotified", notices.stream().map(Notification::getUserId).distinct().count()));
    }

    /**
     * Send emergency notifications to a batch of responders with TTL
     * Also creates AlertResponder records with PENDING status for proper tracking
     */
    @Transactional
    public void sendEmergencyBatch(Alert alert, List<ResponderWithDistance> allResponders, int batchNumber) {
        // Check if we've already notified the maximum number of responders
        long totalNotified = notificationRepository.countRespondersNotifiedForAlert(
                alert.getId(), Notification.NotificationType.EMERGENCY_NEARBY);

        if (totalNotified >= MAX_RESPONDERS) {
            log.warn("Maximum responders ({}) already notified for alert: {}", MAX_RESPONDERS, alert.getId());
            return;
        }

        int startIndex = (batchNumber - 1) * BATCH_SIZE;
        int endIndex = Math.min(startIndex + BATCH_SIZE, allResponders.size());

        if (startIndex >= allResponders.size()) {
            log.warn("No more responders available for alert: {} (reached end of list)", alert.getId());
            return;
        }

        List<ResponderWithDistance> batchResponders = allResponders.subList(startIndex, endIndex);

        log.info("Sending emergency batch {} to {} responders for alert: {}",
                batchNumber, batchResponders.size(), alert.getId());

        for (ResponderWithDistance responderWithDistance : batchResponders) {
            Responder responder = responderWithDistance.getResponder();

            // Create AlertResponder record with PENDING status (if not already exists)
            // This is crucial for tracking which responders have been notified
            if (!alertResponderRepository.existsByAlertIdAndResponderId(alert.getId(), responder.getUserId())) {
                AlertResponder alertResponder = new AlertResponder(
                        alert.getId(),
                        responder.getUserId(),
                        AlertStatus.PENDING);
                alertResponder.setNotes("batch_" + batchNumber); // Track which batch this responder was notified in
                alertResponderRepository.save(alertResponder);
                log.info("Created PENDING AlertResponder record for responder: {} alert: {} batch: {}",
                        responder.getUserId(), alert.getId(), batchNumber);
            }

            // Create notification payload
            Map<String, Object> payload = createAlertPayload(alert);
            payload.put("responderType", responder.getResponderType());
            payload.put("batchNumber", batchNumber);
            payload.put("expiresAt", LocalDateTime.now().plus(EMERGENCY_TTL));

            String title = "SOS invitation";
            String message = "An SOS needs a responder. Open Alerts to review the invitation.";

            // Create and save notification with TTL
            createNotificationWithTTL(
                    responder.getUserId(),
                    Notification.NotificationType.EMERGENCY_NEARBY,
                    Notification.NotificationChannel.IN_APP,
                    title,
                    message,
                    payload,
                    15, // High priority for emergency
                    alert.getId(),
                    batchNumber);

            log.info("Emergency notification sent to responder: {} for alert: {}",
                    responder.getUserId(), alert.getId());
        }

        // Schedule expiration check for this batch

    }

    /**
     * Create notification with TTL and batch tracking
     */
    private Notification createNotificationWithTTL(UUID userId, Notification.NotificationType type,
            Notification.NotificationChannel channel, String title, String message,
            Map<String, Object> payload, Integer priority, UUID alertId, Integer batchNumber) {

        Notification notification = new Notification();
        notification.setUserId(userId);
        notification.setType(type);
        notification.setChannel(channel);
        notification.setTitle(title);
        notification.setMessage(message);
        notification.setPayload(payload);
        notification.setPriority(priority);
        notification.setAlertId(alertId);
        notification.setBatchNumber(batchNumber);
        notification.setTTL(EMERGENCY_TTL);
        notification.setStatus(Notification.NotificationStatus.PENDING);

        notification = notificationRepository.save(notification);
        sendNotificationAsync(notification);
        refreshInboxAfterCommit(userId);
        return notification;
    }

    public void refreshInboxAfterCommit(UUID recipient) {
        if (!org.springframework.transaction.support.TransactionSynchronizationManager.isSynchronizationActive()) {
            sendWebSocketNotification(recipient, "SYSTEM", Map.of());
            return;
        }
        org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                new org.springframework.transaction.support.TransactionSynchronization() {
                    @Override public void afterCommit() {
                        sendWebSocketNotification(recipient, "SYSTEM", Map.of());
                    }
                });
    }

    /**
     * Send notification asynchronously
     */
    private void sendNotificationAsync(Notification notification) {
        try {
            if (notification.getChannel() == Notification.NotificationChannel.EMAIL ||
                    notification.getChannel() == Notification.NotificationChannel.BOTH) {

                // Get user's email address
                userRepository.findById(notification.getUserId()).ifPresent(user -> {
                    try {
                        emailService.sendNotificationEmail(
                                user.getEmail(),
                                notification.getTitle(),
                                notification.getTitle(),
                                notification.getMessage());
                        log.info("Email notification sent for notification: {}", notification.getId());
                    } catch (Exception e) {
                        log.error("Failed to send email for notification: {}", notification.getId(), e);
                    }
                });
            }

            // Send push notifications for IN_APP or BOTH channels
            if (notification.getChannel() == Notification.NotificationChannel.IN_APP ||
                    notification.getChannel() == Notification.NotificationChannel.BOTH) {

                // In-app notifications are saved to database (already done by
                // createNotification)
                // But we can also send real-time push notifications to user's devices

                if (notification.getAlertId() != null) {
                    delivery.queuePush(notification.getAlertId(), notification.getUserId());
                }
            }

            // Mark as sent
            notification.markAsSent();
            notificationRepository.save(notification);

        } catch (Exception e) {
            log.error("Failed to send notification: {}", notification.getId(), e);
            notification.markAsFailed();
            notificationRepository.save(notification);
        }
    }

    /**
     * Create alert payload for notifications
     */
    private Map<String, Object> createAlertPayload(Alert alert) {
        Map<String, Object> payload = new HashMap<>();
        payload.put("alertId", alert.getId());
        payload.put("triggerMethod", alert.getTriggerMethod());
        payload.put("triggeredAt", alert.getTriggeredAt());
        return payload;
    }

    /**
     * Calculate distance between two points using Haversine formula
     */
    static double calculateDistance(BigDecimal lat1, BigDecimal lon1, BigDecimal lat2, BigDecimal lon2) {
        if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) {
            return Double.MAX_VALUE; // Responder location not available
        }

        final int R = 6371; // Radius of the earth in km

        double latDistance = Math.toRadians(lat2.doubleValue() - lat1.doubleValue());
        double lonDistance = Math.toRadians(lon2.doubleValue() - lon1.doubleValue());
        double a = Math.sin(latDistance / 2) * Math.sin(latDistance / 2)
                + Math.cos(Math.toRadians(lat1.doubleValue())) * Math.cos(Math.toRadians(lat2.doubleValue()))
                        * Math.sin(lonDistance / 2) * Math.sin(lonDistance / 2);
        double c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        double distance = R * c; // Distance in km

        return distance;
    }

    static double dispatchDistance(Alert alert, Responder responder, LocalDateTime now) {
        var person = responder.getUser();
        if (InvitationPreview.hasRecentLocation(person, now))
            return calculateDistance(alert.getLatitude(), alert.getLongitude(),
                    person.getCurrentLatitude(), person.getCurrentLongitude());
        if (!InvitationPreview.hasWorkLocation(responder)) return Double.MAX_VALUE;
        return calculateDistance(alert.getLatitude(), alert.getLongitude(),
                BigDecimal.valueOf(responder.getWorkLatitude()), BigDecimal.valueOf(responder.getWorkLongitude()));
    }

    private List<ResponderWithDistance> selectResponders(Alert alert, List<Responder> available, int limit) {
        if (alert.getLatitude() == null || alert.getLongitude() == null)
            return available.stream().limit(limit).map(r -> new ResponderWithDistance(r, Double.MAX_VALUE)).toList();
        var now = LocalDateTime.now();
        return available.stream()
                .map(r -> new ResponderWithDistance(r, dispatchDistance(alert, r, now)))
                .filter(candidate -> candidate.getDistance() <= 15)
                .sorted(Comparator.comparingDouble(ResponderWithDistance::getDistance))
                .limit(limit).toList();
    }

    /**
     * Helper class for responder with distance calculation
     */
    private static class ResponderWithDistance {
        private final Responder responder;
        private final double distance;

        public ResponderWithDistance(Responder responder, double distance) {
            this.responder = responder;
            this.distance = distance;
        }

        public Responder getResponder() {
            return responder;
        }

        public double getDistance() {
            return distance;
        }
    }

    /**
     * Send WebSocket notification to user for real-time updates
     */
    private void sendWebSocketNotification(UUID userId, String type, Map<String, Object> data) {
        try {
            Map<String, Object> message = new HashMap<>();
            message.put("type", type);
            message.put("timestamp", LocalDateTime.now().toString());
            message.putAll(data);

            messagingTemplate.convertAndSendToUser(
                    userId.toString(),
                    "/queue/notifications",
                    message);
            log.debug("WebSocket notification sent to user {}", userId);
        } catch (Exception e) {
            log.error("Failed to send WebSocket notification to user {}: {}", userId, e.getMessage());
        }
    }

    /**
     * Send alert status update notification to user
     * Called when a responder updates the status of an alert (accepted, en_route,
     * arrived, resolved, etc.)
     */
    @Transactional
    public void sendAlertStatusUpdate(UUID userId, UUID alertId, String newStatus, UUID responderId) {
        log.info("Sending alert status update notification: userId={}, alertId={}, status={}, responderId={}",
                userId, alertId, newStatus, responderId);

        // Check if the user still exists before creating notification
        Optional<User> alertUser = userRepository.findById(userId);
        if (alertUser.isEmpty()) {
            log.warn("Cannot send alert status update notification: user {} not found (may have been deleted)", userId);
            return;
        }

        // Get responder name for the notification
        String responderName = "A responder";
        Optional<User> responderUser = userRepository.findById(responderId);
        if (responderUser.isPresent()) {
            responderName = responderUser.get().getFullName();
        }

        // Create notification title and message based on status
        String title;
        String message;
        Notification.NotificationType notificationType;

        notificationType = Notification.NotificationType.SYSTEM_NOTIFICATION;
        switch (newStatus) {
            case "ACCEPTED" -> {
                title = "Responder accepted";
                message = responderName + " accepted your SOS.";
                notificationType = Notification.NotificationType.EMERGENCY_ACCEPTED;
            }
            case "EN_ROUTE" -> { title = "Responder en route"; message = responderName + " is on the way."; }
            case "ARRIVED" -> { title = "Responder arrived"; message = responderName + " reported arrival."; }
            case "RESOLVED" -> { title = "SOS resolved"; message = responderName + " marked your SOS resolved."; }
            case "CANCELED" -> { title = "Response withdrawn"; message = responderName + " withdrew. Your SOS is still waiting for a responder."; }
            case "WITHDRAWN" -> { title = "Response withdrawn"; message = responderName + " withdrew. Another responder is still assigned."; }
            case "RESPONSE_COMPLETE" -> { title = "Response complete"; message = responderName + " finished their response. Your SOS remains active."; }
            default -> throw new IllegalArgumentException("Unsupported response status");
        }

        // Create payload
        Map<String, Object> payload = new HashMap<>();
        payload.put("alertId", alertId.toString());
        payload.put("status", newStatus);
        payload.put("responderId", responderId.toString());
        payload.put("responderName", responderName);
        payload.put("updatedAt", LocalDateTime.now().toString());

        // Create and save notification
        NotificationCreateDto notificationDto = new NotificationCreateDto(
                userId,
                notificationType,
                Notification.NotificationChannel.IN_APP,
                title,
                message,
                payload,
                10 // High priority for status updates
        );

        createNotification(notificationDto);

        log.info("Alert status update notification sent successfully for alert {}", alertId);
    }

    /**
     * Poke alert - Send notification to additional nearby responders
     * Used when victim wants to notify more responders for their active alert
     * 
     * @param alert      The alert to poke
     * @param victim     The victim user
     * @param excludeIds List of responder IDs already notified (to exclude)
     * @return Number of new responders notified
     */
    @Transactional
    public int pokeAlertToNewResponders(Alert alert, User victim, List<UUID> excludeIds) {
        log.info("Poking alert {} - finding new responders (excluding {} already notified)",
                alert.getId(), excludeIds.size());

        // Get active responders excluding already notified ones
        List<Responder> activeResponders = responderRepository.findByStatusAndIsActiveTrue(Responder.Status.AVAILABLE)
                .stream()
                .filter(r -> !excludeIds.contains(r.getUserId()))
                .filter(r -> !r.getUserId().equals(alert.getUserId()) && r.getUser() != null
                        && r.getUser().isEnabled() && r.getUser().getRole() == User.Role.RESPONDER)
                .toList();

        if (activeResponders.isEmpty()) {
            log.warn("No new active responders available for alert: {}", alert.getId());
            return 0;
        }

        // Calculate distance and sort by nearest
        List<ResponderWithDistance> sortedResponders = selectResponders(alert, activeResponders, BATCH_SIZE);

        if (sortedResponders.isEmpty()) {
            log.warn("No new responders found within range for poke alert: {}", alert.getId());
            return 0;
        }

        int notifiedCount = 0;
        int pokeNumber = (alert.getPokeCount() != null ? alert.getPokeCount() : 0) + 1;

        for (ResponderWithDistance responderWithDistance : sortedResponders) {
            Responder responder = responderWithDistance.getResponder();

            // Create AlertResponder record with PENDING status
            if (!alertResponderRepository.existsByAlertIdAndResponderId(alert.getId(), responder.getUserId())) {
                AlertResponder alertResponder = new AlertResponder(
                        alert.getId(),
                        responder.getUserId(),
                        AlertStatus.PENDING);
                alertResponder.setNotes("poke_" + pokeNumber);
                alertResponderRepository.save(alertResponder);
                log.info("Created PENDING AlertResponder record for responder: {} alert: {} (poke {})",
                        responder.getUserId(), alert.getId(), pokeNumber);
            }

            // Create notification payload
            Map<String, Object> payload = createAlertPayload(alert);
            payload.put("responderType", responder.getResponderType());
            payload.put("pokeNumber", pokeNumber);
            payload.put("expiresAt", LocalDateTime.now().plus(EMERGENCY_TTL));
            payload.put("isPoke", true);

            String title = "SOS invitation";
            String message = "An SOS needs more responders. Open Alerts to review the invitation.";

            // Create and save notification with TTL
            createNotificationWithTTL(
                    responder.getUserId(),
                    Notification.NotificationType.EMERGENCY_NEARBY,
                    Notification.NotificationChannel.IN_APP,
                    title,
                    message,
                    payload,
                    15, // High priority for emergency
                    alert.getId(),
                    pokeNumber);
            delivery.queuePush(alert.getId(), responder.getUserId());

            log.info("Poke notification sent to responder: {} for alert: {} (poke {})",
                    responder.getUserId(), alert.getId(), pokeNumber);

            notifiedCount++;
        }

        log.info("Poke alert {} complete - notified {} new responders", alert.getId(), notifiedCount);
        return notifiedCount;
    }
}
