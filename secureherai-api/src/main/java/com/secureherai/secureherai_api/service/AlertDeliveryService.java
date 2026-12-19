package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.entity.DeviceToken.TokenType;
import com.secureherai.secureherai_api.entity.TrustedContact;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.DeviceTokenRepository;
import com.secureherai.secureherai_api.repository.SettingsRepository;
import com.secureherai.secureherai_api.repository.UserRepository;
import com.secureherai.secureherai_api.service.SafetyPushService.BrowserKeys;
import com.secureherai.secureherai_api.service.SafetyPushService.BrowserTarget;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class AlertDeliveryService {
    private record Job(long id, UUID alertId, String channel, String target, int attempts) {}
    public record DeliveryCount(String channel, String state, long count, OffsetDateTime firstAcceptedAt) {}
    public record AlertTimeline(OffsetDateTime recordedAt, OffsetDateTime firstProviderAcceptedAt,
                                OffsetDateTime firstResponderAcceptedAt) {}
    private final JdbcTemplate db;
    private final AlertRepository alerts;
    private final UserRepository users;
    private final SettingsRepository settings;
    private final DeviceTokenRepository devices;
    private final JavaMailSender mail;
    private final SafetyPushService push;
    private final TrustedContactAlertAccess contactAccess;
    private final String from;
    private final boolean emailEnabled;

    public AlertDeliveryService(JdbcTemplate db, AlertRepository alerts, UserRepository users, SettingsRepository settings, DeviceTokenRepository devices,
            JavaMailSender mail, SafetyPushService push, TrustedContactAlertAccess contactAccess,
            @Value("${MAIL_FROM:}") String from,
            @Value("${spring.mail.username:}") String mailUsername,
            @Value("${spring.mail.host}") String mailHost) {
        this.db = db;
        this.alerts = alerts;
        this.users = users;
        this.settings = settings;
        this.devices = devices;
        this.mail = mail;
        this.push = push;
        this.contactAccess = contactAccess;
        this.from = EmailService.senderAddress(from, mailUsername);
        this.emailEnabled = !mailHost.isBlank();
    }

    public void queueEmail(Alert alert, TrustedContact contact) {
        if (!emailEnabled) return;
        UUID senderId = alert.getUserId();
        boolean allowed = settings.findByUserId(senderId).map(item -> item.getEmailAlerts())
                .orElseGet(() -> users.findById(senderId).map(user -> user.getEmailAlerts()).orElse(false));
        if (!allowed) return;
        enqueue(alert.getId(), "EMAIL", contact.getEmail().strip().toLowerCase(java.util.Locale.ROOT));
    }

    public void queuePush(UUID alertId, UUID userId) {
        queuePush(alertId, userId, false);
    }

    public void queueNearbyPush(UUID alertId, UUID userId) {
        queuePush(alertId, userId, true);
    }

    private void queuePush(UUID alertId, UUID userId, boolean nearby) {
        boolean allowed = settings.findByUserId(userId).map(item -> item.getPushNotifications())
                .orElseGet(() -> users.findById(userId).map(user -> user.getPushNotifications()).orElse(false));
        if (!allowed) return;
        if (push.androidEnabled()) {
            devices.findActiveTokensByType(userId, TokenType.FCM)
                    .forEach(device -> enqueue(alertId, nearby ? "NEARBY_ANDROID_PUSH" : "ANDROID_PUSH", Long.toString(device.getId())));
        }
        if (push.webEnabled()) {
            db.queryForList("select endpoint from browser_push where user_id = ?", String.class, userId)
                    .forEach(endpoint -> enqueue(alertId, nearby ? "NEARBY_WEB_PUSH" : "WEB_PUSH", endpoint));
        }
    }

    private void enqueue(UUID alertId, String channel, String target) {
        db.update("""
                insert into alert_delivery (alert_id, channel, target) values (?, ?, ?)
                on conflict (alert_id, channel, target) do nothing
                """, alertId, channel, target);
    }

    public List<DeliveryCount> status(UUID alertId) {
        return db.query("""
                select channel, state, count(*), min(provider_accepted_at) from alert_delivery
                where alert_id = ? and channel not in ('NEARBY_ANDROID_PUSH', 'NEARBY_WEB_PUSH') group by channel, state
                """, (row, index) -> new DeliveryCount(row.getString(1), row.getString(2), row.getLong(3),
                row.getObject(4, OffsetDateTime.class)), alertId);
    }

    public Map<UUID, AlertTimeline> timelines(UUID userId) {
        return db.query("""
                select a.id, a.triggered_at,
                       (select min(d.provider_accepted_at) from alert_delivery d where d.alert_id = a.id),
                       (select min(r.accepted_at) from alert_responders r where r.alert_id = a.id)
                from alerts a where a.user_id = ?
                """, rows -> {
            Map<UUID, AlertTimeline> result = new HashMap<>();
            ZoneId serverZone = ZoneId.systemDefault();
            while (rows.next()) {
                LocalDateTime acknowledgment = rows.getObject(4, LocalDateTime.class);
                result.put(rows.getObject(1, UUID.class), new AlertTimeline(
                        rows.getObject(2, LocalDateTime.class).atZone(serverZone).toOffsetDateTime(),
                        rows.getObject(3, OffsetDateTime.class),
                        acknowledgment == null ? null : acknowledgment.atZone(serverZone).toOffsetDateTime()));
            }
            return result;
        }, userId);
    }

    public void registerBrowser(UUID userId, BrowserTarget target) {
        db.update("""
                insert into browser_push (endpoint, user_id, p256dh, auth) values (?, ?, ?, ?)
                on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth
                """, target.endpoint(), userId, target.keys().p256dh(), target.keys().auth());
    }

    public void removeBrowser(UUID userId, String endpoint) {
        db.update("delete from browser_push where user_id = ? and endpoint = ?", userId, endpoint);
    }

    @Scheduled(fixedDelay = 2500)
    @Transactional
    public void deliver() {
        var jobs = db.query("""
                select id, alert_id, channel, target, attempts from alert_delivery
                where channel in ('EMAIL','WEB_PUSH','ANDROID_PUSH','NEARBY_WEB_PUSH','NEARBY_ANDROID_PUSH') and state = 'QUEUED' and next_at <= now()
                order by next_at limit 4 for update skip locked
                """, (row, index) -> new Job(row.getLong(1), row.getObject(2, UUID.class), row.getString(3),
                row.getString(4), row.getInt(5)));
        for (Job job : jobs) {
            var alert = alerts.findById(job.alertId()).filter(current -> current.getStatus().isAlertOngoing());
            if (alert.isEmpty()) {
                finish(job, "CANCELLED");
                continue;
            }
            try {
                int code = send(job, alert.get());
                if (code >= 200 && code < 300) finish(job, "PROVIDER_ACCEPTED");
                else if (code == 429 || code >= 500) retry(job);
                else finish(job, "FAILED");
            } catch (Exception failure) {
                retry(job);
            }
        }
    }

    private void retry(Job job) {
        if (job.attempts() >= 2) {
            finish(job, "FAILED");
        } else {
            db.update("update alert_delivery set attempts=attempts+1, next_at=now() + (? * interval '1 second') where id=?",
                    5 * (job.attempts() + 1), job.id());
        }
    }

    private void finish(Job job, String state) {
        db.update("""
                update alert_delivery set state = ?, attempts = attempts + 1,
                    provider_accepted_at = case when ? = 'PROVIDER_ACCEPTED' then clock_timestamp() end
                where id = ?
                """, state, state, job.id());
    }

    private int send(Job job, Alert alert) throws Exception {
        return switch (job.channel()) {
            case "EMAIL" -> emailEnabled ? sendMail(job.target(), alert) : 410;
            case "ANDROID_PUSH" -> sendAndroid(Long.parseLong(job.target()));
            case "WEB_PUSH" -> sendBrowser(job.target());
            case "NEARBY_ANDROID_PUSH" -> nearbyDeliveryAllowed(job) ? sendAndroid(Long.parseLong(job.target())) : 410;
            case "NEARBY_WEB_PUSH" -> nearbyDeliveryAllowed(job) ? sendBrowser(job.target()) : 410;
            default -> 400;
        };
    }

    private boolean nearbyDeliveryAllowed(Job job) {
        UUID recipient = db.query(job.channel().equals("NEARBY_ANDROID_PUSH")
                        ? "select user_id from device_tokens where id::text = ?"
                        : "select user_id from browser_push where endpoint = ?",
                (row, index) -> row.getObject(1, UUID.class), job.target()).stream().findFirst().orElse(null);
        if (recipient == null) return false;
        return Boolean.TRUE.equals(db.queryForObject("""
                select exists (select 1 from nearby_notice n join nearby_broadcast b on b.alert_id = n.alert_id
                    join nearby_preferences sender on sender.user_id = b.user_id and sender.share_area
                    join nearby_preferences receiver on receiver.user_id = n.recipient_id and receiver.receive_notices
                    where n.alert_id = ? and n.recipient_id = ? and n.expires_at > now())
                """, Boolean.class, job.alertId(), recipient));
    }

    int sendMail(String email, Alert alert) {
        var user = users.findById(alert.getUserId()).orElseThrow();
        var relationships = db.queryForList("""
                select distinct relationship from trusted_contacts
                where user_id = ? and lower(trim(email)) = ?
                """, String.class, alert.getUserId(), email);
        if (relationships.isEmpty()) return 410;
        String relationship = relationships.size() == 1 ? relationships.getFirst() : null;
        String role = relationship == null || relationship.isBlank() ? "" :
                " (" + relationship.replaceAll("\\s+", " ").strip() + ")";
        var message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(email);
        message.setSubject("SecureHerAI: SOS from a trusted contact");
        String link = contactAccess.link(alert, email);
        var point = link == null ? null : contactAccess.latest(alert);
        String map = point == null ? "" : String.format(java.util.Locale.ROOT,
                "\n\nLocation recorded at %s UTC\nhttps://maps.google.com/?q=%.5f,%.5f",
                point.observedAt().atOffset(java.time.ZoneOffset.UTC).toLocalDateTime().withNano(0),
                point.latitude(), point.longitude());
        message.setText(user.getFullName() + " sent an emergency alert and listed you as a trusted contact" + role + ".\n\n"
                + "Try calling them or contact local emergency services if appropriate."
                + map
                + (link == null ? "" : "\n\nVerify your email to view this SOS location: " + link));
        mail.send(message);
        return 202;
    }

    private int sendAndroid(long id) throws Exception {
        var device = devices.findById(id).filter(token -> Boolean.TRUE.equals(token.getIsActive()));
        if (device.isEmpty() || !push.androidEnabled()) return 410;
        int code = push.sendAndroid(device.get().getToken());
        if (code == 404 || code == 410) {
            device.get().setIsActive(false);
            devices.save(device.get());
        }
        return code;
    }

    private int sendBrowser(String endpoint) throws Exception {
        if (!push.webEnabled()) return 410;
        var targets = db.query("select p256dh, auth from browser_push where endpoint = ?",
                (row, i) -> new BrowserTarget(endpoint, new BrowserKeys(row.getString(1), row.getString(2))), endpoint);
        if (targets.isEmpty()) return 410;
        int code = push.sendBrowser(targets.getFirst());
        if (code == 404 || code == 410) db.update("delete from browser_push where endpoint = ?", endpoint);
        return code;
    }
}
