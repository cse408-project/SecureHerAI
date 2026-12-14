package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.dto.sos.LocationDto;
import com.secureherai.secureherai_api.repository.AlertRepository;
import com.secureherai.secureherai_api.repository.AlertResponderRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

@Service
public class AlertLocationService {
    private final JdbcTemplate db;
    private final AlertRepository alerts;
    private final AlertResponderRepository responders;

    @Autowired
    public AlertLocationService(JdbcTemplate db, AlertRepository alerts, AlertResponderRepository responders) {
        this.db = db;
        this.alerts = alerts;
        this.responders = responders;
    }

    @Transactional
    public void share(UUID alertId, UUID userId, LocationDto location) {
        var alert = alerts.lockById(alertId).filter(active -> active.getStatus().isAlertOngoing())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "No active alert."));
        if (!alert.getUserId().equals(userId) && !responders.findByAlertIdAndResponderId(alertId, userId)
                .map(participant -> switch (participant.getStatus()) {
                    case ACCEPTED, EN_ROUTE, ARRIVED -> true;
                    default -> false;
                }).orElse(false)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No active alert.");
        }
        Instant now = Instant.now();
        if ((location.getObservedAt() != null || location.getAccuracyMeters() != null)
                && !location.isRecentAndUsable(now)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT, "Location fix is stale or imprecise.");
        }
        Instant observedAt = location.getObservedAt() == null ? now : location.getObservedAt();
        db.update("""
                insert into alert_location (alert_id, user_id, latitude, longitude, updated_at)
                values (?, ?, ?, ?, ?) on conflict (alert_id, user_id)
                do update set latitude=excluded.latitude, longitude=excluded.longitude, updated_at=excluded.updated_at
                where excluded.updated_at > alert_location.updated_at
                """, alertId, userId, location.getLatitude(), location.getLongitude(), observedAt.atOffset(ZoneOffset.UTC));
    }

    public void stop(UUID alertId, UUID userId) {
        db.update("delete from alert_location where alert_id = ? and user_id = ?", alertId, userId);
    }

    public record Point(java.math.BigDecimal latitude, java.math.BigDecimal longitude, java.sql.Timestamp lastUpdate) {}
    public java.util.Optional<Point> current(UUID alertId, UUID userId) {
        return db.query("""
                select latitude, longitude, updated_at from alert_location
                where alert_id = ? and user_id = ? and updated_at > now() - interval '2 minutes'
                """, (row, i) -> new Point(row.getBigDecimal(1), row.getBigDecimal(2), row.getTimestamp(3)), alertId, userId)
                .stream().findFirst();
    }
}
