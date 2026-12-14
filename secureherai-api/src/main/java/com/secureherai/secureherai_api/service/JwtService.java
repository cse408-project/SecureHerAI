package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.entity.User;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.SignatureAlgorithm;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.security.Key;
import java.util.Date;
import java.util.UUID;
import java.util.Map;

@Service
public class JwtService {
    private static final String ACCESS_VERSION = "accessVersion";

    @Value("${JWT_SECRET}")
    private String secretKey;

    @Value("${JWT_EXPIRATION:86400000}") // 24 hours default
    private long jwtExpiration;

    private Key getSignInKey() {
        byte[] keyBytes = secretKey.getBytes();
        return Keys.hmacShaKeyFor(keyBytes);
    }

    public String generateToken(UUID userId, String email, String role) {
        return generateToken(userId, email, role, 0);
    }

    public String generateToken(User user) {
        return generateToken(user.getId(), user.getEmail(), user.getRole().name(), user.getAccessVersion());
    }

    private String generateToken(UUID userId, String email, String role, int accessVersion) {
        return Jwts.builder()
                .setSubject(userId.toString())
                .setId(UUID.randomUUID().toString())
                .claim("email", email)
                .claim("role", role)
                .claim(ACCESS_VERSION, accessVersion)
                .setIssuedAt(new Date(System.currentTimeMillis()))
                .setExpiration(new Date(System.currentTimeMillis() + jwtExpiration))
                .signWith(getSignInKey(), SignatureAlgorithm.HS256)
                .compact();
    }

    public String generateTokenWithProfileStatus(UUID userId, String email, String role, boolean isProfileComplete) {
        return Jwts.builder()
                .setSubject(userId.toString())
                .setId(UUID.randomUUID().toString())
                .claim("email", email)
                .claim("role", role)
                .claim("profileComplete", isProfileComplete)
                .setIssuedAt(new Date(System.currentTimeMillis()))
                .setExpiration(new Date(System.currentTimeMillis() + jwtExpiration))
                .signWith(getSignInKey(), SignatureAlgorithm.HS256)
                .compact();
    }

    public String generateTokenWithClaims(UUID userId, String email, String role, boolean isProfileComplete, Map<String, Object> additionalClaims) {
        var builder = Jwts.builder()
                .setSubject(userId.toString())
                .setId(UUID.randomUUID().toString())
                .claim("email", email)
                .claim("role", role)
                .claim("profileComplete", isProfileComplete)
                .setIssuedAt(new Date(System.currentTimeMillis()))
                .setExpiration(new Date(System.currentTimeMillis() + jwtExpiration));

        // Add additional claims
        if (additionalClaims != null) {
            for (Map.Entry<String, Object> entry : additionalClaims.entrySet()) {
                builder.claim(entry.getKey(), entry.getValue());
            }
        }

        return builder.signWith(getSignInKey(), SignatureAlgorithm.HS256)
                .compact();
    }

    public Claims extractAllClaims(String token) {
        return Jwts.parserBuilder()
                .setSigningKey(getSignInKey())
                .build()
                .parseClaimsJws(token)
                .getBody();
    }

    public String extractEmail(String token) {
        return extractAllClaims(token).get("email", String.class);
    }

    public String extractSubject(String token) {
        return extractAllClaims(token).getSubject();
    }

    public UUID extractUserId(String token) {
        return UUID.fromString(extractAllClaims(token).getSubject());
    }

    public String extractRole(String token) {
        return extractAllClaims(token).get("role", String.class);
    }

    public int extractAccessVersion(String token) {
        Integer version = extractAllClaims(token).get(ACCESS_VERSION, Integer.class);
        return version == null ? 0 : version;
    }

    public boolean isTokenValid(String token) {
        try {
            return !isTokenExpired(token);
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isTokenExpired(String token) {
        return extractAllClaims(token).getExpiration().before(new Date());
    }
}
