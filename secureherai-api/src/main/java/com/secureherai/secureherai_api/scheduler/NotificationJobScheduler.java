package com.secureherai.secureherai_api.scheduler;

import com.secureherai.secureherai_api.entity.NotificationJob.JobStatus;
import com.secureherai.secureherai_api.entity.NotificationJob.JobType;
import com.secureherai.secureherai_api.enums.AlertStatus;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.NotificationJobRepository;
import com.secureherai.secureherai_api.service.NotificationService;
import lombok.RequiredArgsConstructor;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Comparator;

@Component
@RequiredArgsConstructor
public class NotificationJobScheduler {
    private final NotificationJobRepository jobs;
    private final AlertRepository alerts;
    private final NotificationService notifications;

    @Scheduled(fixedDelay = 2000)
    @Transactional
    public void processPendingJobs() {
        for (var job : jobs.findDueJobs().stream().sorted(Comparator.comparing(item -> item.getAlertId().toString())).toList()) {
            var alert = alerts.lockById(job.getAlertId()).filter(current -> current.getStatus().isAlertOngoing());
            if (alert.isPresent()) {
                if (job.getJobType() == JobType.DELIVER_SOS) {
                    notifications.sendSOSAlertNotifications(alert.get());
                } else if (job.getJobType() == JobType.ESCALATE_NOTIFICATION && alert.get().getStatus() == AlertStatus.WAITING) {
                    notifications.inviteReplacementResponders(alert.get());
                }
            }
            job.setStatus(alert.isPresent() ? JobStatus.COMPLETED : JobStatus.CANCELLED);
            job.setExecutedAt(LocalDateTime.now());
        }
    }
}
