package com.secureherai.secureherai_api.repository;

import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.enums.AlertStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface AlertRepository extends JpaRepository<Alert, UUID> {

    interface LinkedReport {
        UUID getAlertId();
        UUID getReportId();
    }

    interface ResolvedCase {
        UUID getId();
        UUID getReportId();
        LocalDateTime getTriggeredAt();
        String getIncidentType();
        String getTriggerMethod();
        boolean getGenerated();
    }

    @Query("""
            select a.id as id, r.id as reportId, a.triggeredAt as triggeredAt,
                a.incidentType as incidentType, a.triggerMethod as triggerMethod, a.generated as generated
            from AlertResponder ar join Alert a on a.id=ar.alertId
            left join IncidentReport r on r.alertId=a.id
            where ar.responderId=:responder and ar.status=RESOLVED
            order by a.triggeredAt desc
            """)
    List<ResolvedCase> resolvedCases(@Param("responder") UUID responder);

    @Query("select r.alertId as alertId, r.id as reportId from IncidentReport r where r.alertId in :ids")
    List<LinkedReport> linkedReports(@Param("ids") List<UUID> ids);

    default java.util.Map<UUID, UUID> reportIds(List<UUID> ids) {
        if (ids.isEmpty()) return java.util.Map.of();
        return linkedReports(ids).stream().collect(java.util.stream.Collectors.toMap(
                LinkedReport::getAlertId, LinkedReport::getReportId));
    }

    // Find alerts by user ID
    List<Alert> findByUserId(UUID userId);
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select a from Alert a where a.id = :id")
    Optional<Alert> lockById(@org.springframework.data.repository.query.Param("id") UUID id);
    Optional<Alert> findByUserIdAndClientRequestId(UUID userId, UUID clientRequestId);

    // Find active alerts by user ID
    List<Alert> findByUserIdAndStatus(UUID userId, AlertStatus status);

    // Find alert by ID and user ID (for authorization)
    Optional<Alert> findByIdAndUserId(UUID id, UUID userId);

    // Find alerts within a time range
    List<Alert> findByTriggeredAtBetween(LocalDateTime startTime, LocalDateTime endTime);

    // Find alerts by status
    List<Alert> findByStatus(AlertStatus status);

    // Find alerts by verification status
    List<Alert> findByVerificationStatus(String verificationStatus);

    // Find recent alerts by user (last 24 hours)
    @Query("SELECT a FROM Alert a WHERE a.userId = :userId AND a.triggeredAt >= :since ORDER BY a.triggeredAt DESC")
    List<Alert> findRecentAlertsByUser(@Param("userId") UUID userId, @Param("since") LocalDateTime since);

    // Find active alerts for all users (for responders) - only ACTIVE status
    @Query(value = "SELECT * FROM alerts WHERE status = 'ACTIVE' ORDER BY triggered_at DESC", nativeQuery = true)
    List<Alert> findActiveAlerts();

    // Find only alerts with high severity (for priority)
    @Query(value = "SELECT * FROM alerts WHERE status = 'ACTIVE' AND severity = 'CRITICAL' ORDER BY triggered_at DESC", nativeQuery = true)
    List<Alert> findCriticalAlerts();

    // Count alerts by user and status
    @Query("SELECT COUNT(a) FROM Alert a WHERE a.userId = :userId AND a.status = :status")
    Long countByUserIdAndStatus(@Param("userId") UUID userId, @Param("status") AlertStatus status);

    // Find only alert IDs by user ID (to avoid loading full entities with
    // relationships)
    @Query("SELECT a.id FROM Alert a WHERE a.userId = :userId")
    List<UUID> findAlertIdsByUserId(@Param("userId") UUID userId);

    // Delete all alerts by user ID (for account deletion)
    @Modifying
    @org.springframework.transaction.annotation.Transactional
    @Query("DELETE FROM Alert a WHERE a.userId = :userId")
    void deleteByUserId(@Param("userId") UUID userId);
}
