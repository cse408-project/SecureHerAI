package com.secureherai.secureherai_api.service;

import com.google.auth.oauth2.GoogleCredentials;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.AuthErrorCode;
import com.google.firebase.auth.FirebaseAuthException;
import com.google.firebase.auth.FirebaseToken;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

@Service
public class FirebaseIdentityService {
    private final Path credentials;
    private FirebaseApp app;

    public FirebaseIdentityService(@Value("${app.firebase.credentials:}") String file) {
        this.credentials = file.isBlank() ? null : Path.of(file);
    }

    public boolean configured() {
        return credentials != null && Files.isRegularFile(credentials);
    }

    public FirebaseToken verify(String idToken) {
        try {
            return auth().verifyIdToken(idToken, true);
        } catch (FirebaseAuthException ex) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Firebase could not verify this sign-in.");
        }
    }

    public boolean hasGoogleProvider(String uid) {
        if (uid == null) return false;
        try {
            for (var provider : auth().getUser(uid).getProviderData()) {
                if ("google.com".equals(provider.getProviderId())) return true;
            }
            return false;
        } catch (FirebaseAuthException ex) {
            if (ex.getAuthErrorCode() == AuthErrorCode.USER_NOT_FOUND) return false;
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Could not check Google sign-in.");
        }
    }

    public void deleteUser(String uid) {
        try {
            auth().deleteUser(uid);
        } catch (FirebaseAuthException ex) {
            if (ex.getAuthErrorCode() != AuthErrorCode.USER_NOT_FOUND) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Firebase account deletion will be retried.");
            }
        }
    }

    private synchronized FirebaseAuth auth() {
        if (!configured()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Firebase sign-in is unavailable.");
        }
        if (app == null) {
            try (var stream = Files.newInputStream(credentials)) {
                var options = FirebaseOptions.builder()
                        .setCredentials(GoogleCredentials.fromStream(stream))
                        .setConnectTimeout(8000).setReadTimeout(8000).build();
                app = FirebaseApp.initializeApp(options, "secureherai-auth");
            } catch (IOException | IllegalArgumentException ex) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Firebase sign-in is unavailable.");
            }
        }
        return FirebaseAuth.getInstance(app);
    }

    @PreDestroy
    synchronized void close() {
        if (app != null) app.delete();
    }
}
