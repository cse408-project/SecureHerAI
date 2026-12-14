package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.entity.TrustedContact;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.SettingsRepository;
import com.secureherai.secureherai_api.repository.TrustedContactRepository;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.UUID;

@Service
public class ContactSmsService {
    private final JdbcTemplate db;
    private final AlertRepository alerts;
    private final SettingsRepository settings;
    private final TrustedContactRepository contacts;
    private final AndroidSmsRelay relay;

    public ContactSmsService(JdbcTemplate db, AlertRepository alerts, SettingsRepository settings,
            TrustedContactRepository contacts, AndroidSmsRelay relay) {
        this.db = db;
        this.alerts = alerts;
        this.settings = settings;
        this.contacts = contacts;
        this.relay = relay;
    }

    public void claimDevice(Alert alert, List<String> numbers) {
        if (numbers.isEmpty() || !allowed(alert.getUserId())) return;
        contacts.findByUserId(alert.getUserId()).stream().filter(contact -> Boolean.TRUE.equals(contact.getSmsEnabled()))
                .map(contact -> bangladeshMobile(contact.getPhone())).filter(phone -> phone != null && numbers.contains(phone))
                .distinct().forEach(phone -> db.update("""
                        insert into alert_delivery (alert_id, channel, target, state)
                        values (?, 'SMS_DEVICE', ?, 'QUEUED_LOCALLY')
                        on conflict (alert_id, channel, target) do nothing
                        """, alert.getId(), phone));
    }

    public enum DeviceResult { DEVICE_SENT, FAILED, UNCONFIRMED }

    public void reportDevice(UUID alertId, UUID owner, String phone, DeviceResult result) {
        alerts.findByIdAndUserId(alertId, owner)
                .orElseThrow(() -> new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.NOT_FOUND));
        db.update("""
                update alert_delivery set state = ? where alert_id = ? and channel = 'SMS_DEVICE'
                and target = ? and state = 'QUEUED_LOCALLY'
                """, result.name(), alertId, phone);
    }

    public void queue(Alert alert, List<TrustedContact> trustedContacts) {
        UUID owner = alert.getUserId();
        if (!allowed(owner)) return;
        UUID device = relay.pairedDevice(owner);
        trustedContacts.stream().filter(contact -> Boolean.TRUE.equals(contact.getSmsEnabled()))
                .map(contact -> bangladeshMobile(contact.getPhone())).filter(java.util.Objects::nonNull).distinct()
                .forEach(phone -> db.update("""
                        insert into alert_delivery (alert_id, channel, target, state, relay_device_key, relay_expires_at)
                        values (?, 'SMS_DEVICE', ?, ?, ?, now() + interval '5 minutes')
                        on conflict (alert_id, channel, target) do nothing
                        """, alert.getId(), phone, device == null ? "UNAVAILABLE" : "RELAY_QUEUED", device));
    }

    private boolean allowed(UUID userId) {
        return settings.findByUserId(userId).map(item -> Boolean.TRUE.equals(item.getSmsAlerts())).orElse(false);
    }

    static String bangladeshMobile(String value) {
        if (value == null) return null;
        String phone = value.replaceAll("[\\s()-]", "");
        if (phone.matches("01[3-9]\\d{8}")) return "+88" + phone;
        if (phone.matches("8801[3-9]\\d{8}")) return "+" + phone;
        return phone.matches("\\+8801[3-9]\\d{8}") ? phone : null;
    }
}
