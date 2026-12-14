package com.secureherai.secureherai_api.service;

import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

@Service
@RequiredArgsConstructor
public class VoiceArmingService {
    private final JdbcTemplate db;

    public void open(UUID user, UUID attempt) {
        db.update("""
                insert into voice_arming(user_id, request_id, expires_at)
                values (?, ?, now() + interval '35 seconds') on conflict do nothing
                """, user, attempt);
        requireOpen(user, attempt, false);
    }

    public void close(UUID user, UUID attempt) {
        db.update("""
                insert into voice_arming(user_id, request_id, expires_at, closed)
                values (?, ?, now() + interval '35 seconds', true)
                on conflict (user_id, request_id) do update set closed = true
                """, user, attempt);
    }

    public void requireOpen(UUID user, UUID attempt, boolean lock) {
        String sql = "select request_id from voice_arming where user_id = ? and request_id = ? and not closed and expires_at > now()";
        if (db.queryForList(lock ? sql + " for update" : sql, UUID.class, user, attempt).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Voice SOS has ended. Start listening again or send manual SOS.");
        }
    }

    @Scheduled(fixedDelay = 60000)
    public void expire() {
        db.update("delete from voice_arming where expires_at < now() - interval '1 minute'");
    }
}
