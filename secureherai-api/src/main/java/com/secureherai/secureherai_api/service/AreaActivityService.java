package com.secureherai.secureherai_api.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class AreaActivityService {
    private enum Level { UNKNOWN, GREEN, YELLOW, RED }
    private record Cell(int latitude, int longitude) {}
    public record Activity(int latitudeCell, int longitudeCell, String level, Double score, boolean generated) {}
    public record AreaActivity(int version, int days, Instant generatedAt, Instant expiresAt, List<Activity> cells) {}
    private final JdbcTemplate db;
    private AreaActivity zoneSnapshot;
    private final Map<Cell, AreaActivity> cache = new LinkedHashMap<>(128, 0.75f, true);

    public AreaActivityService(JdbcTemplate db) {
        this.db = db;
    }

    public AreaActivity activity(int latitude, int longitude) {
        var center = new Cell(latitude, longitude);
        Instant now = Instant.now();
        synchronized (cache) {
            var hit = cache.get(center);
            if (hit != null && hit.expiresAt().isAfter(now)) return hit;
        }
        var result = calculate(latitude - 2, latitude + 2, longitude - 2, longitude + 2, now);
        synchronized (cache) {
            cache.put(center, result);
            if (cache.size() > 256) cache.remove(cache.keySet().iterator().next());
        }
        return result;
    }

    public synchronized List<Activity> zones() {
        Instant now = Instant.now();
        if (zoneSnapshot == null || !zoneSnapshot.expiresAt().isAfter(now)) {
            var result = calculate(-9000, 8999, -18000, 17999, now);
            var visible = result.cells().stream().filter(cell -> cell.score() != null).toList();
            zoneSnapshot = new AreaActivity(result.version(), result.days(), now, result.expiresAt(), visible);
        }
        return zoneSnapshot.cells();
    }

    private AreaActivity calculate(int south, int north, int west, int east, Instant now) {
        LocalDateTime serverNow = LocalDateTime.now();
        var cells = db.query("""
                with distinct_events as (
                    select floor(latitude * 100)::int as lat, floor(longitude * 100)::int as lon,
                        user_id, incident_type, incident_time::date as day, max(incident_time) as observed, bool_or(generated) as generated
                    from incident_reports
                    where lower(visibility)='public' and latitude is not null and longitude is not null
                      and floor(latitude * 100) between ? and ? and floor(longitude * 100) between ? and ?
                      and incident_time >= ? and incident_time <= ?
                    group by lat, lon, user_id, incident_type, day
                ), contribution as (
                    select lat, lon, user_id, least(3.0, sum(case when observed >= ? then 1.0
                        when observed >= ? then 0.6 else 0.3 end)) as weight, bool_or(generated) as generated
                    from distinct_events group by lat, lon, user_id
                )
                select lat, lon, count(*), sum(weight), bool_or(generated) from contribution group by lat, lon
                """, (row, i) -> {
                    double score = row.getDouble(4);
                    Level level = row.getInt(3) < 3 ? Level.UNKNOWN : score >= 8 ? Level.RED :
                            score >= 3 ? Level.YELLOW : Level.GREEN;
                    return new Activity(row.getInt(1), row.getInt(2), level.name(),
                            level == Level.UNKNOWN ? null : Math.round(score * 10) / 10.0, row.getBoolean(5));
                }, south, north, west, east,
                serverNow.minusDays(90), serverNow, serverNow.minusDays(14), serverNow.minusDays(45));
        return new AreaActivity(1, 90, now, now.plusSeconds(300), cells);
    }
}
