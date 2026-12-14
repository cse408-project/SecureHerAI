package com.secureherai.secureherai_api.service;

import com.google.firebase.auth.FirebaseToken;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.repository.UserRepository;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

@Service
public class FirebaseSessionService {
    private final UserRepository users;

    private final FirebaseAccountDeletion deletions;

    public FirebaseSessionService(UserRepository users, FirebaseAccountDeletion deletions) {
        this.users = users;
        this.deletions = deletions;
    }

    @Transactional
    public User findOrCreate(FirebaseToken identity) {
        String email = verifiedEmail(identity);
        if (deletions.contains(identity.getUid())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This account is being deleted.");
        }
        var known = users.findByFirebaseUid(identity.getUid());
        if (known.isPresent()) return enabled(known.get());

        var account = users.findByEmail(email);
        if (account.isPresent()) {
            User existing = account.get();
            if (existing.getGoogleSubject() != null && googleSubjects(identity).contains(existing.getGoogleSubject())) {
                return bind(locked(existing.getId()), identity);
            }
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Sign in to the existing account first, then link Google in Settings.");
        }

        var user = new User();
        String name = identity.getName();
        user.setFullName(name == null || name.isBlank() ? email : name.substring(0, Math.min(100, name.length())));
        user.setEmail(email);
        user.setPasswordHash("!");
        user.setOauthProvider("FIREBASE");
        user.setIsVerified(true);
        user.setRole(User.Role.USER);
        return bind(user, identity);
    }

    @Transactional
    public void link(UUID userId, FirebaseToken identity) {
        String email = verifiedEmail(identity);
        User user = locked(userId);
        if (!user.getEmail().equalsIgnoreCase(email)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Choose the same email as your SecureHerAI account.");
        }
        bind(user, identity);
    }

    private User locked(UUID userId) {
        return users.lockById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }

    private User bind(User user, FirebaseToken identity) {
        enabled(user);
        if (deletions.contains(identity.getUid())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This account is being deleted.");
        }
        if (user.getFirebaseUid() != null && !user.getFirebaseUid().equals(identity.getUid())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This account already has a Firebase identity.");
        }
        user.setFirebaseUid(identity.getUid());
        try {
            return users.saveAndFlush(user);
        } catch (DataIntegrityViolationException ex) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This identity is already linked. Try signing in again.");
        }
    }

    private static User enabled(User user) {
        if (!user.isEnabled()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This account is disabled.");
        return user;
    }

    private static String verifiedEmail(FirebaseToken identity) {
        String email = identity.getEmail();
        if (!identity.isEmailVerified() || email == null || email.isBlank()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Verify your email before signing in.");
        }
        return email.strip().toLowerCase(Locale.ROOT);
    }

    private static List<?> googleSubjects(FirebaseToken identity) {
        if (identity.getClaims().get("firebase") instanceof Map<?, ?> firebase
                && firebase.get("identities") instanceof Map<?, ?> identities
                && identities.get("google.com") instanceof List<?> subjects) return subjects;
        return List.of();
    }
}
