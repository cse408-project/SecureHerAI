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
        int updated = db.update("""
                insert into alert_location (alert_id, user_id, latitude, longitude, updated_at)
                values (?, ?, ?, ?, ?) on conflict (alert_id, user_id)
                do update set latitude=excluded.latitude, longitude=excluded.longitude, updated_at=excluded.updated_at
                where excluded.updated_at > alert_location.updated_at
                """, alertId, userId, location.getLatitude(), location.getLongitude(), observedAt.atOffset(ZoneOffset.UTC));
        if (updated == 1 && alert.getUserId().equals(userId)) {
            // The locked alert serializes concurrent updates from the same account.
            db.update("""
                    insert into sos_path_point(alert_id, observed_at, latitude, longitude)
                    select alert_id, updated_at, latitude, longitude from alert_location l
                    where alert_id=? and user_id=?
                      and not exists (select 1 from sos_path_point p where p.alert_id=l.alert_id
                                      and p.observed_at > l.updated_at - interval '5 minutes')
                      and not exists (select 1 from alerts a where a.id=l.alert_id
                                      and a.location_observed_at > l.updated_at - interval '5 minutes')
                    """, alertId, userId);
        }
    }

    public record LiveAlert(UUID id, boolean owner) {}

    public java.util.List<LiveAlert> active(UUID user) {
        return db.query("""
                select a.id, a.user_id=? from alerts a
                where a.status in ('WAITING','ACTIVE') and (a.user_id=? or exists (
                    select 1 from alert_responders r where r.alert_id=a.id and r.responder_id=?
                    and r.status in ('ACCEPTED','EN_ROUTE','ARRIVED')))
                """, (rs,i) -> new LiveAlert(rs.getObject(1,UUID.class),rs.getBoolean(2)), user,user,user);
    }

    public java.util.List<Point> path(UUID alertId, UUID user) {
        var alert = alerts.findById(alertId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (!user.equals(alert.getUserId()) && !(alert.getStatus().isAlertOngoing()
                && responders.findByAlertIdAndResponderId(alertId,user).map(r -> switch (r.getStatus()) {
                    case ACCEPTED, EN_ROUTE, ARRIVED -> true;
                    default -> false;
                }).orElse(false))) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return db.query("""
                select latitude,longitude,location_observed_at from alerts where id=? and latitude is not null and longitude is not null
                union all
                select latitude,longitude,observed_at from (
                    select latitude,longitude,observed_at from sos_path_point where alert_id=?
                    union
                    select latitude,longitude,updated_at from alert_location where alert_id=? and user_id=?
                ) samples order by 3 asc nulls first
                """, (rs,i) -> new Point(rs.getBigDecimal(1),rs.getBigDecimal(2),rs.getTimestamp(3)),
                alertId,alertId,alertId,alert.getUserId());
    }

    public void stop(UUID alertId, UUID userId) {
        db.update("delete from alert_location where alert_id = ? and user_id = ?", alertId, userId);
    }

    public record Point(java.math.BigDecimal latitude, java.math.BigDecimal longitude, java.sql.Timestamp lastUpdate) {}
    public record ResponderPoint(UUID responderId, Point point) {}

    java.util.Optional<ResponderPoint> currentResponder(UUID alertId) {
        return db.query("""
                select l.user_id, l.latitude, l.longitude, l.updated_at from alert_location l
                join alert_responders ar on ar.alert_id=l.alert_id and ar.responder_id=l.user_id
                join responders r on r.user_id=l.user_id and r.is_active
                join users u on u.id=l.user_id and u.is_enabled and u.role='RESPONDER'
                where l.alert_id=? and ar.status in ('ACCEPTED','EN_ROUTE','ARRIVED')
                  and l.updated_at > now() - interval '2 minutes'
                order by l.updated_at desc, l.user_id limit 1
                """, (row, i) -> new ResponderPoint(row.getObject(1, UUID.class),
                new Point(row.getBigDecimal(2), row.getBigDecimal(3), row.getTimestamp(4))), alertId)
                .stream().findFirst();
    }

    public java.util.Optional<Point> current(UUID alertId, UUID userId) {
        return db.query("""
                select latitude, longitude, updated_at from alert_location
                where alert_id = ? and user_id = ? and updated_at > now() - interval '2 minutes'
                """, (row, i) -> new Point(row.getBigDecimal(1), row.getBigDecimal(2), row.getTimestamp(3)), alertId, userId)
                .stream().findFirst();
    }
}
