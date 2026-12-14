package com.secureherai.secureherai_api.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class FirebaseAccountDeletion {
    private final JdbcTemplate db;
    private final FirebaseIdentityService firebase;

    public FirebaseAccountDeletion(JdbcTemplate db, FirebaseIdentityService firebase) {
        this.db = db;
        this.firebase = firebase;
    }

    public boolean contains(String uid) {
        return Boolean.TRUE.equals(db.queryForObject(
                "select exists(select 1 from firebase_account_deletions where firebase_uid = ?)", Boolean.class, uid));
    }

    public void enqueue(String uid) {
        db.update("insert into firebase_account_deletions(firebase_uid) values (?) on conflict (firebase_uid) do nothing", uid);
    }

    @Scheduled(fixedDelay = 30000)
    @Transactional
    void processNext() {
        db.update("""
                delete from firebase_account_deletions
                where completed_at < current_timestamp - interval '1 day'
                """);
        if (!firebase.configured()) return;
        var pending = db.queryForList("""
                select firebase_uid from firebase_account_deletions
                where completed_at is null and next_attempt_at <= current_timestamp
                order by next_attempt_at limit 1 for update skip locked
                """, String.class);
        if (pending.isEmpty()) return;
        String uid = pending.getFirst();
        try {
            firebase.deleteUser(uid);
            db.update("update firebase_account_deletions set completed_at = current_timestamp where firebase_uid = ?", uid);
        } catch (ResponseStatusException error) {
            db.update("""
                    update firebase_account_deletions
                    set next_attempt_at = current_timestamp + interval '5 minutes'
                    where firebase_uid = ?
                    """, uid);
        }
    }
}
