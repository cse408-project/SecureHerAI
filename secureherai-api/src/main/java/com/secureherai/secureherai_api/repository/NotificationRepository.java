package com.secureherai.secureherai_api.repository;

import com.secureherai.secureherai_api.entity.Notification;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

@Repository
public interface NotificationRepository extends JpaRepository<Notification, Long> {

        interface TrustedSos {
                String getName();
                String getPhone();
                String getTriggerMethod();
                String getStatus();
                LocalDateTime getTriggeredAt();
                boolean getGenerated();
                UUID getReportId();
                Double getLatitude();
                Double getLongitude();
                java.time.Instant getObservedAt();
                boolean getLive();
        }

        // Recheck the contact on every open. The inbox and push payload never hold callback details.
        @Query(value = """
                select sender.full_name as name, a.status as status,
                       case when a.status <> 'FINISHED' then sender.phone end as phone,
                       a.trigger_method as "triggerMethod", a.triggered_at as "triggeredAt", a.generated as generated,
                       report.id as "reportId", (l.updated_at is not null) as live,
                       case when access.allowed and a.status <> 'FINISHED' then coalesce(l.latitude,a.latitude) end as latitude,
                       case when access.allowed and a.status <> 'FINISHED' then coalesce(l.longitude,a.longitude) end as longitude,
                       case when access.allowed and a.status <> 'FINISHED' then
                           coalesce(l.updated_at,a.location_observed_at) end as "observedAt"
                from notifications n
                join users recipient on recipient.id = n.user_id
                join alerts a on a.id = n.alert_id
                join users sender on sender.id = a.user_id
                join lateral (
                    select bool_and(c.share_location) as allowed from trusted_contacts c
                    where c.user_id=a.user_id and lower(trim(c.email))=lower(recipient.email)
                    having min(c.created_at) <= n.created_at
                ) access on true
                left join alert_location l on access.allowed and l.alert_id=a.id and l.user_id=a.user_id
                  and a.status in ('WAITING','ACTIVE') and l.updated_at > now() - interval '2 minutes'
                left join incident_reports report on report.alert_id=a.id and report.user_id=a.user_id
                  and access.allowed and report.visibility='public' and not report.anonymous
                where n.id = :id and n.user_id = :recipientId
                  and n.type = 'EMERGENCY_TRUSTED_CONTACT' and n.channel = 'IN_APP'
                  and n.status in ('PENDING','SENT','READ') and n.expires_at > :now
                  and recipient.is_verified and recipient.is_enabled and sender.is_enabled
                  and (a.status in ('WAITING','ACTIVE') or (a.status='FINISHED' and report.id is not null))
                  and a.user_id <> n.user_id
                """, nativeQuery = true)
        java.util.Optional<TrustedSos> trustedSos(@Param("id") long id, @Param("recipientId") UUID recipientId,
                                                  @Param("now") LocalDateTime now);

        // Find notifications by user ID
        List<Notification> findByUserIdOrderByCreatedAtDesc(UUID userId);

        // Find notifications by user ID with pagination
        Page<Notification> findByUserIdOrderByCreatedAtDesc(UUID userId, Pageable pageable);

        // Find unread notifications for a user
        Page<Notification> findByUserIdAndStatusInOrderByCreatedAtDescIdDesc(UUID userId,
                        List<Notification.NotificationStatus> statuses, Pageable pageable);

        List<Notification> findByAlertIdAndType(UUID alertId, Notification.NotificationType type);

        // Find notifications by type for a user
        List<Notification> findByUserIdAndTypeOrderByCreatedAtDesc(UUID userId, Notification.NotificationType type);

        // Count unread notifications for a user
        long countByUserIdAndStatusIn(UUID userId, List<Notification.NotificationStatus> statuses);

        // Count all notifications for a user (for deletion counts)
        @Query("SELECT COUNT(n) FROM Notification n WHERE n.userId = :userId")
        long countByUserId(@Param("userId") UUID userId);

        // Find high priority pending notifications
        @Query("SELECT n FROM Notification n WHERE n.status = :status AND n.priority >= :minPriority ORDER BY n.priority DESC, n.createdAt ASC")
        List<Notification> findHighPriorityPendingNotifications(@Param("status") Notification.NotificationStatus status,
                        @Param("minPriority") Integer minPriority);

        // Find pending notifications by type
        List<Notification> findByStatusAndTypeOrderByCreatedAtAsc(Notification.NotificationStatus status,
                        Notification.NotificationType type);

        // Mark notification as read
        @Modifying
        @Transactional
        @Query("UPDATE Notification n SET n.status = :status, n.readAt = :readAt WHERE n.id = :id AND n.userId = :userId")
        int markAsRead(@Param("id") Long id, @Param("userId") UUID userId,
                        @Param("status") Notification.NotificationStatus status, @Param("readAt") LocalDateTime readAt);

        // Mark all notifications as read for a user
        @Modifying
        @Transactional
        @Query("UPDATE Notification n SET n.status = :newStatus, n.readAt = :readAt WHERE n.userId = :userId AND n.status IN :currentStatus")
        int markAllAsRead(@Param("userId") UUID userId,
                        @Param("currentStatus") List<Notification.NotificationStatus> currentStatus,
                        @Param("newStatus") Notification.NotificationStatus newStatus,
                        @Param("readAt") LocalDateTime readAt);

        // Update notification status
        @Modifying
        @Transactional
        @Query("UPDATE Notification n SET n.status = :status, n.sentAt = :sentAt WHERE n.id = :id")
        int updateStatus(@Param("id") Long id, @Param("status") Notification.NotificationStatus status,
                        @Param("sentAt") LocalDateTime sentAt);

        // Find notifications that need to be sent (pending status)
        @Query("SELECT n FROM Notification n WHERE n.status = :status ORDER BY n.priority DESC, n.createdAt ASC")
        List<Notification> findPendingNotifications(@Param("status") Notification.NotificationStatus status);

        // Find notifications created after a specific time
        @Query("SELECT n FROM Notification n WHERE n.userId = :userId AND n.createdAt > :since ORDER BY n.createdAt DESC")
        List<Notification> findByUserIdAndCreatedAtAfter(@Param("userId") UUID userId,
                        @Param("since") LocalDateTime since);

        // Delete old notifications (cleanup)
        @Modifying
        @Transactional
        @Query("DELETE FROM Notification n WHERE n.createdAt < :cutoffDate AND n.status = :status")
        int deleteOldNotifications(@Param("cutoffDate") LocalDateTime cutoffDate,
                        @Param("status") Notification.NotificationStatus status);

        // Find notifications by channel
        List<Notification> findByChannelAndStatusOrderByCreatedAtAsc(Notification.NotificationChannel channel,
                        Notification.NotificationStatus status);

        // Get notification statistics for a user
        @Query(value = "SELECT " +
                        "COUNT(CASE WHEN status = 'PENDING' THEN 1 END) as pending, " +
                        "COUNT(CASE WHEN status = 'SENT' THEN 1 END) as sent, " +
                        "COUNT(CASE WHEN status = 'READ' THEN 1 END) as read, " +
                        "COUNT(CASE WHEN status = 'FAILED' THEN 1 END) as failed " +
                        "FROM notifications WHERE user_id = :userId", nativeQuery = true)
        Object[] getNotificationStats(@Param("userId") UUID userId);

        // TTL and batch-related queries
        @Query("SELECT n FROM Notification n WHERE n.alertId = :alertId AND n.type = :type AND n.status = :status")
        List<Notification> findByAlertIdAndTypeAndStatus(
                        @Param("alertId") UUID alertId,
                        @Param("type") Notification.NotificationType type,
                        @Param("status") Notification.NotificationStatus status);

        @Query("SELECT n FROM Notification n WHERE n.expiresAt < :now AND n.status = :status AND n.type = :type")
        List<Notification> findExpiredEmergencyNotifications(
                        @Param("now") LocalDateTime now,
                        @Param("status") Notification.NotificationStatus status,
                        @Param("type") Notification.NotificationType type);

        @Query("SELECT MAX(n.batchNumber) FROM Notification n WHERE n.alertId = :alertId AND n.type = :type")
        Integer findMaxBatchNumberForAlert(
                        @Param("alertId") UUID alertId,
                        @Param("type") Notification.NotificationType type);

        @Query("SELECT COUNT(DISTINCT n.userId) FROM Notification n WHERE n.alertId = :alertId AND n.type = :type")
        long countRespondersNotifiedForAlert(
                        @Param("alertId") UUID alertId,
                        @Param("type") Notification.NotificationType type);

        // Delete all notifications by user ID (for account deletion)
        @Modifying
        @org.springframework.transaction.annotation.Transactional
        @Query("DELETE FROM Notification n WHERE n.userId = :userId")
        void deleteByUserId(@Param("userId") UUID userId);
}
