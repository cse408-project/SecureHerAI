package com.secureherai.secureherai_api.service;

import java.util.Optional;
import java.util.UUID;

import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.repository.UserRepository;
import com.secureherai.secureherai_api.security.SessionAccess;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class SessionAccessTest {
    @Test
    void aSessionCannotKeepPermissionsFromAnOldRole() {
        var tokens = mock(JwtService.class);
        var users = mock(UserRepository.class);
        var sessionAccess = new SessionAccess(tokens, users, mock(JdbcTemplate.class));
        var user = new User();
        user.setId(UUID.randomUUID());
        user.setRole(User.Role.USER);
        user.setIsVerified(true);
        when(tokens.isTokenValid("fixture")).thenReturn(true);
        when(tokens.extractUserId("fixture")).thenReturn(user.getId());
        when(tokens.extractRole("fixture")).thenReturn("RESPONDER");
        when(users.findById(user.getId())).thenReturn(Optional.of(user));

        assertTrue(sessionAccess.authenticate("fixture").isEmpty());
        when(tokens.extractRole("fixture")).thenReturn("USER");
        assertTrue(sessionAccess.authenticate("fixture").isPresent());
    }
}
