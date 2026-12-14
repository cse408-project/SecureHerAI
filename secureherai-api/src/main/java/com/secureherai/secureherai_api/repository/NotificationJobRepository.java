package com.secureherai.secureherai_api.repository;

import com.secureherai.secureherai_api.entity.NotificationJob;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.UUID;

public interface NotificationJobRepository extends JpaRepository<NotificationJob, Long> {
    @Modifying(flushAutomatically = true)
    @Query(value = """
            insert into notification_jobs
                (alert_id, job_type, status, batch_number, execute_at, created_at, retry_count, max_retries)
            values (:alertId, 'DELIVER_SOS', 'PENDING', 0, localtimestamp, localtimestamp, 0, 3)
            """, nativeQuery = true)
    void queueSosDelivery(UUID alertId);

    @Modifying(flushAutomatically = true)
    @Query(value = """
            insert into notification_jobs
                (alert_id, job_type, status, batch_number, execute_at, created_at, retry_count, max_retries)
            values (:alertId, 'ESCALATE_NOTIFICATION', 'PENDING', 0, localtimestamp, localtimestamp, 0, 3)
            """, nativeQuery = true)
    void queueReplacementResponders(UUID alertId);

    @Query(value = """
            select * from notification_jobs where status = 'PENDING' and execute_at <= localtimestamp
            order by execute_at limit 8 for update skip locked
            """, nativeQuery = true)
    List<NotificationJob> findDueJobs();
}
