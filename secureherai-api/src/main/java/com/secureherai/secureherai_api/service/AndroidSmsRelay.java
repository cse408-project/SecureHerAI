package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.DeviceToken.Platform;
import com.secureherai.secureherai_api.entity.DeviceToken.TokenType;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.DeviceTokenRepository;
import com.secureherai.secureherai_api.repository.SettingsRepository;
import com.secureherai.secureherai_api.repository.TrustedContactRepository;
import com.secureherai.secureherai_api.repository.UserRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
public class AndroidSmsRelay {
    private final JdbcTemplate db;
    private final UserRepository users;
    private final AlertRepository alerts;
    private final DeviceTokenRepository tokens;
    private final SettingsRepository settings;
    private final TrustedContactRepository contacts;
    private final SafetyPushService push;
    private final TrustedContactAlertAccess locationAccess;
    private final boolean enabled;

    public record Status(boolean available, String phone, boolean thisPhone) {}
    private record Wake(UUID alertId, String token) {}

    public AndroidSmsRelay(JdbcTemplate db, UserRepository users, AlertRepository alerts, DeviceTokenRepository tokens,
            SettingsRepository settings, TrustedContactRepository contacts, SafetyPushService push, TrustedContactAlertAccess locationAccess,
            @Value("${SOS_SMS_ANDROID_RELAY_ENABLED:false}") boolean enabled) {
        this.db = db;
        this.users = users;
        this.alerts = alerts;
        this.tokens = tokens;
        this.settings = settings;
        this.contacts = contacts;
        this.push = push;
        this.locationAccess = locationAccess;
        this.enabled = enabled;
    }

    public UUID pairedDevice(UUID owner) {
        if (!enabled || !push.androidEnabled()) return null;
        return db.queryForList("""
                select r.device_key from android_sms_relay r join device_tokens t on t.id = r.device_token_id
                where r.user_id = ? and t.user_id = r.user_id and t.is_active
                """, UUID.class, owner).stream().findFirst().orElse(null);
    }

    public Status status(UUID owner, UUID deviceKey) {
        boolean available = enabled && push.androidEnabled();
        return db.query("""
                select coalesce(nullif(t.device_name, ''), 'Android phone'), r.device_key
                from android_sms_relay r join device_tokens t on t.id = r.device_token_id
                where r.user_id = ? and t.user_id = r.user_id and t.is_active
                """, (row, n) -> new Status(available, row.getString(1), row.getObject(2, UUID.class).equals(deviceKey)), owner)
                .stream().findFirst().orElseGet(() -> new Status(available, null, false));
    }

    @Transactional
    public Status pair(UUID owner, UUID deviceKey, String token) {
        if (!enabled || !push.androidEnabled()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        users.lockById(owner).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        if (!smsAllowed(owner)) throw new ResponseStatusException(HttpStatus.CONFLICT, "Enable SOS texts first.");
        var device = tokens.findByToken(token).filter(item -> owner.equals(item.getUserId()) && item.getIsActive()
                && item.getPlatform() == Platform.ANDROID && item.getTokenType() == TokenType.FCM)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "Register Android notifications first."));
        db.update("""
                insert into android_sms_relay (user_id, device_token_id, device_key) values (?, ?, ?)
                on conflict (user_id) do update set device_token_id = excluded.device_token_id,
                    device_key = excluded.device_key, paired_at = case
                        when android_sms_relay.device_key = excluded.device_key then android_sms_relay.paired_at
                        else now() end
                """, owner, device.getId(), deviceKey);
        return status(owner, deviceKey);
    }

    @Transactional
    public void revoke(UUID owner, UUID deviceKey) {
        users.lockById(owner).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        if (deviceKey == null) db.update("delete from android_sms_relay where user_id = ?", owner);
        else db.update("delete from android_sms_relay where user_id = ? and device_key = ?", owner, deviceKey);
    }

    public record Recipient(String phone, TrustedContactAlertAccess.Location location) {}

    @Transactional
    public List<Recipient> claim(UUID owner, UUID alertId, UUID deviceKey) {
        if (!enabled) return List.of();
        users.lockById(owner).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        var alert = alerts.lockById(alertId).filter(item -> owner.equals(item.getUserId()) && item.getStatus().isAlertOngoing());
        if (alert.isEmpty() || !smsAllowed(owner) || !status(owner, deviceKey).thisPhone()) return List.of();
        var trusted = contacts.findByUserId(owner);
        var point = locationAccess.latest(alert.get());
        Set<String> eligible = trusted.stream().filter(item -> Boolean.TRUE.equals(item.getSmsEnabled()))
                .map(item -> ContactSmsService.bangladeshMobile(item.getPhone())).filter(Objects::nonNull).collect(Collectors.toSet());
        var queued = db.queryForList("""
                select target from alert_delivery where alert_id = ? and channel = 'SMS_DEVICE'
                    and state = 'RELAY_QUEUED' and relay_device_key = ? and relay_expires_at > now()
                order by id
                """, String.class, alertId, deviceKey);
        return queued.stream().filter(phone -> {
            boolean allowed = eligible.contains(phone);
            // A lost claim response is ambiguous. Never issue this number again automatically.
            int updated = db.update("""
                    update alert_delivery set state = ? where alert_id = ? and channel = 'SMS_DEVICE' and target = ?
                        and state = 'RELAY_QUEUED' and relay_device_key = ? and relay_expires_at > clock_timestamp()
                    """, allowed ? "UNCONFIRMED" : "CANCELLED", alertId, phone, deviceKey);
            return allowed && updated == 1;
        }).map(phone -> new Recipient(phone, trusted.stream()
                .filter(item -> phone.equals(ContactSmsService.bangladeshMobile(item.getPhone())))
                .allMatch(item -> Boolean.TRUE.equals(item.getShareLocation())) ? point : null)).toList();
    }

    public void report(UUID owner, UUID alertId, UUID deviceKey, String phone, ContactSmsService.DeviceResult result) {
        db.update("""
                update alert_delivery d set state = ? from alerts a where a.id = d.alert_id and a.user_id = ?
                    and d.alert_id = ? and d.channel = 'SMS_DEVICE' and d.target = ?
                    and d.state = 'UNCONFIRMED' and d.relay_device_key = ?
                """, result.name(), owner, alertId, phone, deviceKey);
    }

    @Scheduled(fixedDelay = 2000)
    public void dispatch() {
        db.update("""
                update alert_delivery d set state = case when d.relay_expires_at <= now() then 'EXPIRED' else 'CANCELLED' end
                from alerts a where d.alert_id = a.id and d.channel = 'SMS_DEVICE' and d.state = 'RELAY_QUEUED'
                    and (d.relay_expires_at <= now() or a.status not in ('WAITING', 'ACTIVE') or not exists (
                        select 1 from android_sms_relay r join device_tokens t on t.id = r.device_token_id
                        join settings s on s.user_id = r.user_id
                        where r.user_id = a.user_id and r.device_key = d.relay_device_key
                            and t.user_id = r.user_id and t.is_active and s.sms_alerts))
                """);
        if (!enabled || !push.androidEnabled()) return;
        var due = db.query("""
                with ready as (
                    select a.id, r.device_key, t.token from alerts a join android_sms_relay r on r.user_id = a.user_id
                    join device_tokens t on t.id = r.device_token_id and t.user_id = r.user_id and t.is_active
                    where a.status in ('WAITING', 'ACTIVE') and exists (
                        select 1 from alert_delivery d where d.alert_id = a.id and d.channel = 'SMS_DEVICE'
                            and d.state = 'RELAY_QUEUED' and d.relay_device_key = r.device_key
                            and d.relay_expires_at > now() and d.next_at <= now())
                    order by a.triggered_at limit 6 for update of a skip locked
                ), scheduled as (
                    update alert_delivery d set next_at = now() + interval '20 seconds' from ready
                    where d.alert_id = ready.id and d.channel = 'SMS_DEVICE' and d.state = 'RELAY_QUEUED'
                        and d.relay_device_key = ready.device_key and d.relay_expires_at > now() and d.next_at <= now()
                    returning ready.id, ready.token
                ) select distinct id, token from scheduled
                """, (row, n) -> new Wake(row.getObject(1, UUID.class), row.getString(2)));
        for (var wake : due) {
            try {
                push.wakeSmsRelay(wake.token(), wake.alertId());
            } catch (IOException ignored) {
                // The remaining claim window permits another wake-up without resending a claimed text.
            }
        }
    }

    private boolean smsAllowed(UUID owner) {
        return settings.findByUserId(owner).map(item -> Boolean.TRUE.equals(item.getSmsAlerts())).orElse(false);
    }
}
