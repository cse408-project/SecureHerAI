package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.dto.sos.LocationDto;
import com.secureherai.secureherai_api.repository.UserRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

@Service
public class NearbyNoticeService {
    public record Preferences(boolean available, boolean shareArea, boolean receiveNotices) {}
    public record Notice(UUID id, double latitude, double longitude, OffsetDateTime time, OffsetDateTime expiresAt) {}
    private record Area(int latitude, int longitude) {
        double centerLatitude() { return (latitude + 0.5) / 100; }
        double centerLongitude() { return (longitude + 0.5) / 100; }
    }
    private record Candidate(UUID alert, UUID owner, Area area) {}
    private final JdbcTemplate db;
    private final UserRepository users;
    private final AlertDeliveryService delivery;
    private final NotificationService notifications;
    private final boolean enabled;
    private final double radiusKm;
    private final int cap;

    public NearbyNoticeService(JdbcTemplate db, UserRepository users, AlertDeliveryService delivery,
            NotificationService notifications, @Value("${NEARBY_NOTICES_ENABLED:false}") boolean enabled,
            @Value("${NEARBY_NOTICES_RADIUS_KM:3}") double radiusKm,
            @Value("${NEARBY_NOTICES_CAP:25}") int cap) {
        this.db = db;
        this.users = users;
        this.delivery = delivery;
        this.notifications = notifications;
        this.enabled = enabled;
        this.radiusKm = Math.max(0.5, Math.min(10, radiusKm));
        this.cap = Math.max(1, Math.min(100, cap));
    }

    public Preferences preferences(UUID user) {
        return db.query("""
                select share_area, receive_notices from nearby_preferences where user_id = ?
                """, (row, index) -> new Preferences(enabled, row.getBoolean(1), row.getBoolean(2)), user)
                .stream().findFirst().orElse(new Preferences(enabled, false, false));
    }

    @Transactional
    public Preferences save(UUID user, boolean share, boolean receive) {
        db.update("""
                insert into nearby_preferences(user_id, share_area, receive_notices) values (?, ?, ?)
                on conflict(user_id) do update set share_area = excluded.share_area, receive_notices = excluded.receive_notices
                """, user, share, receive);
        if (!receive) {
            db.update("delete from nearby_presence where user_id = ?", user);
            db.update("delete from nearby_notice where recipient_id = ?", user);
        }
        if (!share) {
            db.update("""
                    delete from nearby_notice using nearby_broadcast
                    where nearby_notice.alert_id = nearby_broadcast.alert_id and nearby_broadcast.user_id = ?
                    """, user);
        }
        return new Preferences(enabled, share, receive);
    }

    @Transactional
    public UUID start(UUID user, int minutes) {
        users.lockById(user).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (!enabled || !preferences(user).receiveNotices()) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        UUID session = UUID.randomUUID();
        db.update("""
                insert into nearby_presence(user_id, session_id, expires_at, session_ends_at)
                values (?, ?, now() + interval '5 minutes', now() + (? * interval '1 minute'))
                on conflict(user_id) do update set session_id = excluded.session_id, expires_at = excluded.expires_at,
                    session_ends_at = excluded.session_ends_at, latitude_cell = null, longitude_cell = null, observed_at = null
                """, user, session, minutes);
        return session;
    }

    public void locate(UUID user, UUID session, LocationDto fix) {
        if (!enabled || !fix.isRecentAndUsable(Instant.now())) return;
        var area = area(fix.getLatitude().doubleValue(), fix.getLongitude().doubleValue());
        db.update("""
                update nearby_presence set latitude_cell = ?, longitude_cell = ?, observed_at = ?,
                    expires_at = least(session_ends_at, now() + interval '5 minutes')
                where user_id = ? and session_id = ? and session_ends_at > now()
                    and (observed_at is null or observed_at < ?)
                """, area.latitude(), area.longitude(), fix.getObservedAt().atOffset(ZoneOffset.UTC),
                user, session, fix.getObservedAt().atOffset(ZoneOffset.UTC));
    }

    public void stop(UUID user, UUID session) {
        db.update("delete from nearby_presence where user_id = ? and session_id = ?", user, session);
    }

    public List<Notice> notices(UUID recipient, UUID id) {
        if (!enabled) return List.of();
        return db.query("""
                select n.id, n.latitude_cell, n.longitude_cell, n.created_at, n.expires_at
                from nearby_notice n join alerts a on a.id = n.alert_id
                join nearby_preferences sender on sender.user_id = a.user_id and sender.share_area
                join nearby_preferences recipient on recipient.user_id = n.recipient_id and recipient.receive_notices
                where n.recipient_id = ? and n.expires_at > now() and a.status in ('ACTIVE','WAITING')
                  and n.id = coalesce(?, n.id)
                order by n.created_at desc limit 30
                """, (row, i) -> new Notice(row.getObject(1, UUID.class), (row.getInt(2) + 0.5) / 100,
                (row.getInt(3) + 0.5) / 100, row.getObject(4, OffsetDateTime.class),
                row.getObject(5, OffsetDateTime.class)), recipient, id);
    }

    @Scheduled(fixedDelay = 2500)
    @Transactional
    public void broadcast() {
        if (!enabled) return;
        var candidates = db.query("""
                select a.id, a.user_id, a.latitude, a.longitude from alerts a join nearby_preferences p
                    on p.user_id = a.user_id and p.share_area
                where a.status in ('WAITING', 'ACTIVE') and a.triggered_at > ?
                  and a.location_observed_at > now() - interval '3 minutes'
                  and a.latitude is not null and a.longitude is not null
                  and not exists (select 1 from nearby_broadcast b where b.alert_id = a.id)
                order by a.triggered_at, a.id limit 5 for update of a skip locked
                """, (row, index) -> new Candidate(row.getObject(1, UUID.class), row.getObject(2, UUID.class),
                area(row.getDouble(3), row.getDouble(4))), LocalDateTime.now().minusMinutes(5));
        for (var candidate : candidates) broadcast(candidate);
    }

    private void broadcast(Candidate candidate) {
        // Serialize the per-sender cooldown across alert records.
        if (!Boolean.TRUE.equals(db.queryForObject("select share_area from nearby_preferences where user_id = ? for update",
                Boolean.class, candidate.owner()))) return;
        Area origin = candidate.area();
        boolean recentlySent = Boolean.TRUE.equals(db.queryForObject("""
                select exists(select 1 from nearby_broadcast b where b.user_id = ?
                    and b.recorded_at > now() - interval '10 minutes' and b.notified_at > now() - interval '10 minutes')
                """, Boolean.class, candidate.owner()));
        db.update("insert into nearby_broadcast(alert_id, user_id) values (?, ?) on conflict do nothing",
                candidate.alert(), candidate.owner());
        if (recentlySent || !hasAreaCoverage(origin)) return;
        boolean notified = false;
        for (UUID recipient : findRecipients(candidate, origin)) {
            if (db.update("""
                    insert into nearby_notice(id, alert_id, recipient_id, latitude_cell, longitude_cell)
                    select ?, ?, p.user_id, ?, ? from nearby_presence p join nearby_preferences receiver
                        on receiver.user_id = p.user_id and receiver.receive_notices
                    join users u on u.id = p.user_id and u.is_enabled
                    where p.user_id = ? and p.expires_at > now()
                    on conflict do nothing
                    """, UUID.randomUUID(), candidate.alert(), origin.latitude(), origin.longitude(), recipient) == 1) {
                notified = true;
                delivery.queueNearbyPush(candidate.alert(), recipient);
                notifications.refreshInboxAfterCommit(recipient);
            }
        }
        if (notified) db.update("update nearby_broadcast set notified_at = clock_timestamp() where alert_id = ?", candidate.alert());
    }

    private List<UUID> findRecipients(Candidate candidate, Area origin) {
        Boolean geospatial = db.queryForObject("""
                select to_regprocedure('nearby_postgis_match(uuid,integer,integer,double precision,integer)') is not null
                """, Boolean.class);
        if (Boolean.TRUE.equals(geospatial)) {
            return db.queryForList("select recipient_id from nearby_postgis_match(?,?,?,?,?)", UUID.class,
                    candidate.owner(), origin.latitude(), origin.longitude(), radiusKm * 1000, cap);
        }
        int latRange = (int) Math.ceil(radiusKm / 1.1) + 1;
        double longitudeFactor = Math.max(0.01, Math.cos(Math.toRadians(origin.centerLatitude())));
        int lonRange = (int) Math.ceil(radiusKm / (1.1 * longitudeFactor)) + 1;
        return db.query("""
                select user_id from (
                    select p.user_id, 6371 * acos(least(1.0, greatest(-1.0,
                        sin(radians(?)) * sin(radians((p.latitude_cell + 0.5) / 100.0))
                        + cos(radians(?)) * cos(radians((p.latitude_cell + 0.5) / 100.0))
                        * cos(radians((p.longitude_cell + 0.5) / 100.0 - ?))))) as distance
                    from nearby_presence p join nearby_preferences pref on pref.user_id = p.user_id and pref.receive_notices
                    where p.user_id <> ? and p.expires_at > now() and p.latitude_cell between ? and ?
                      and (p.longitude_cell between ? and ? or p.longitude_cell + 36000 between ? and ?
                           or p.longitude_cell - 36000 between ? and ?)
                ) candidates where distance <= ? order by distance, user_id limit ?
                """, (row, index) -> row.getObject(1, UUID.class),
                origin.centerLatitude(), origin.centerLatitude(), origin.centerLongitude(), candidate.owner(),
                origin.latitude() - latRange, origin.latitude() + latRange,
                origin.longitude() - lonRange, origin.longitude() + lonRange,
                origin.longitude() - lonRange, origin.longitude() + lonRange,
                origin.longitude() - lonRange, origin.longitude() + lonRange,
                radiusKm, cap);
    }

    private boolean hasAreaCoverage(Area origin) {
        return Boolean.TRUE.equals(db.queryForObject("""
                select count(distinct user_id) >= 3 from incident_reports
                where lower(visibility) = 'public' and latitude is not null and longitude is not null
                    and floor(latitude * 100) = ? and floor(longitude * 100) = ? and incident_time > ?
                """, Boolean.class, origin.latitude(), origin.longitude(), LocalDateTime.now().minusDays(90)));
    }

    @Scheduled(fixedDelay = 60000)
    public void prune() {
        db.update("delete from nearby_presence where session_ends_at <= now()");
        db.update("delete from nearby_notice where expires_at <= now()");
    }

    private static Area area(double latitude, double longitude) {
        return new Area(Math.min(8999, (int) Math.floor(latitude * 100)),
                Math.min(17999, (int) Math.floor(longitude * 100)));
    }
}
