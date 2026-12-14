package com.secureherai.secureherai_api.security;

import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.repository.UserRepository;
import com.secureherai.secureherai_api.service.JwtService;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.util.HexFormat;
import java.util.Optional;

@Service
public class SessionAccess {
    private final JwtService tokens;
    private final UserRepository users;
    private final JdbcTemplate db;

    public SessionAccess(JwtService tokens, UserRepository users, JdbcTemplate db) {
        this.tokens = tokens;
        this.users = users;
        this.db = db;
    }

    public Optional<User> authenticate(String token) {
        if (token == null || !tokens.isTokenValid(token)) return Optional.empty();
        boolean revoked = Boolean.TRUE.equals(db.queryForObject(
                "select exists(select 1 from revoked_sessions where token_hash = ?)", Boolean.class, hash(token)));
        if (revoked) return Optional.empty();
        String sessionRole = tokens.extractRole(token);
        int accessVersion = tokens.extractAccessVersion(token);
        return users.findById(tokens.extractUserId(token))
                .filter(User::isEnabled)
                .filter(user -> user.getRole().name().equals(sessionRole) && user.getAccessVersion() == accessVersion);
    }

    public void revoke(String token) {
        if (token == null || !tokens.isTokenValid(token)) return;
        var expiry = new Timestamp(tokens.extractAllClaims(token).getExpiration().getTime());
        db.update("insert into revoked_sessions(token_hash, expires_at) values (?, ?) on conflict (token_hash) do nothing",
                hash(token), expiry);
    }

    @Scheduled(fixedDelay = 3600000)
    void clearExpired() {
        db.update("delete from revoked_sessions where expires_at <= current_timestamp");
    }

    private static String hash(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is unavailable", e);
        }
    }
}
