package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.repository.AlertRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.util.UriComponentsBuilder;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.Base64;
import java.util.Locale;
import java.util.UUID;

@Service
public class TrustedContactAlertAccess {
    private record Access(UUID alertId, String email, byte[] code, boolean codeValid, int failures) {}
    public record Location(BigDecimal latitude, BigDecimal longitude, Instant observedAt) {}
    public record View(Location location) {}
    private final JdbcTemplate db;
    private final AlertRepository alerts;
    private final AlertLocationService locations;
    private final JavaMailSender mail;
    private final String from;
    private final String frontendUrl;
    private final SecureRandom random = new SecureRandom();

    public TrustedContactAlertAccess(JdbcTemplate db, AlertRepository alerts, AlertLocationService locations,
            JavaMailSender mail, @Value("${MAIL_FROM:}") String from,
            @Value("${spring.mail.username:}") String username, @Value("${app.frontend.url}") String frontendUrl) {
        this.db = db;
        this.alerts = alerts;
        this.locations = locations;
        this.mail = mail;
        this.from = EmailService.senderAddress(from, username);
        this.frontendUrl = frontendUrl;
    }

    public String link(Alert alert, String email) {
        if (email.length() > 254 || !allowed(alert, email)) return null;
        UUID invite = db.queryForObject("""
                insert into trusted_contact_alert_access (id, alert_id, email) values (?, ?, ?)
                on conflict (alert_id, email) do update set email = excluded.email returning id
                """, UUID.class, UUID.randomUUID(), alert.getId(), email);
        return UriComponentsBuilder.fromUriString(frontendUrl).pathSegment("trusted-alert")
                .queryParam("invite", invite).build().toUriString();
    }

    @Transactional
    public void requestCode(UUID invite) {
        var candidates = db.query("""
                select alert_id, email from trusted_contact_alert_access
                where id = ? and expires_at > now() and code_requests < 3 and failed_attempts < 5
                  and (code_expires_at is null or code_expires_at < now() + interval '210 seconds')
                for update
                """, (row, index) -> new Access(row.getObject(1, UUID.class), row.getString(2), null, false, 0), invite);
        if (candidates.isEmpty() || activeAlert(candidates.getFirst()) == null) return;
        String code = String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000));
        db.update("""
                update trusted_contact_alert_access set code_hash = ?, code_expires_at = now() + interval '5 minutes',
                    code_requests = code_requests + 1 where id = ?
                """, digest(invite, code), invite);
        var message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(candidates.getFirst().email());
        message.setSubject("SecureHerAI: your location access code");
        message.setText("Your verification code is " + code + ". It expires in five minutes.");
        mail.send(message);
    }

    @Transactional
    public String verify(UUID invite, String code) {
        var candidates = db.query("""
                select alert_id, email, code_hash, code_expires_at > now(), failed_attempts
                from trusted_contact_alert_access where id = ? and expires_at > now() for update
                """, (row, index) -> new Access(row.getObject(1, UUID.class), row.getString(2),
                row.getBytes(3), row.getBoolean(4), row.getInt(5)), invite);
        if (candidates.isEmpty()) return null;
        var access = candidates.getFirst();
        if (access.code() == null || !access.codeValid() || access.failures() >= 5 || activeAlert(access) == null) return null;
        if (!MessageDigest.isEqual(access.code(), digest(invite, code))) {
            db.update("update trusted_contact_alert_access set failed_attempts = failed_attempts + 1 where id = ?", invite);
            return null;
        }
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        db.update("""
                update trusted_contact_alert_access set code_hash = null, view_hash = ?,
                    view_expires_at = least(expires_at, now() + interval '10 minutes') where id = ?
                """, digest(invite, token), invite);
        return token;
    }

    public View view(UUID invite, String token) {
        var candidates = db.query("""
                select alert_id, email from trusted_contact_alert_access
                where id = ? and expires_at > now() and view_expires_at > now() and view_hash = ?
                """, (row, index) -> new Access(row.getObject(1, UUID.class), row.getString(2), null, false, 0),
                invite, digest(invite, token));
        if (candidates.isEmpty()) return null;
        Alert alert = activeAlert(candidates.getFirst());
        if (alert == null) return null;
        return new View(latest(alert));
    }

    Location latest(Alert alert) {
        var live = locations.current(alert.getId(), alert.getUserId()).orElse(null);
        if (live != null) return new Location(live.latitude(), live.longitude(), live.lastUpdate().toInstant());
        if (alert.getLatitude() == null || alert.getLongitude() == null) return null;
        Instant observed = alert.getLocationObservedAt() == null
                ? alert.getTriggeredAt().atZone(ZoneId.systemDefault()).toInstant() : alert.getLocationObservedAt();
        return new Location(alert.getLatitude(), alert.getLongitude(), observed);
    }

    @Scheduled(fixedDelay = 60000)
    public void expire() {
        db.update("delete from trusted_contact_alert_access where expires_at < ?", OffsetDateTime.now());
    }

    private Alert activeAlert(Access access) {
        return alerts.findById(access.alertId()).filter(alert -> alert.getStatus().isAlertOngoing()
                && allowed(alert, access.email())).orElse(null);
    }

    private boolean allowed(Alert alert, String email) {
        return Boolean.TRUE.equals(db.queryForObject("""
                select coalesce(bool_and(share_location), false)
                from trusted_contacts where user_id = ? and lower(trim(email)) = ?
                """, Boolean.class, alert.getUserId(), email));
    }

    private static byte[] digest(UUID invite, String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest((invite + ":" + value).getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
