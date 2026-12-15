package com.secureherai.secureherai_api.controller;

import com.google.firebase.auth.FirebaseToken;
import com.secureherai.secureherai_api.entity.User;
import com.secureherai.secureherai_api.service.FirebaseIdentityService;
import com.secureherai.secureherai_api.service.FirebaseSessionService;
import com.secureherai.secureherai_api.service.JwtService;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.UUID;

import static org.hamcrest.Matchers.containsString;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class FirebaseSessionControllerTest {
    private final FirebaseIdentityService firebase = mock(FirebaseIdentityService.class);
    private final FirebaseSessionService sessions = mock(FirebaseSessionService.class);
    private final JwtService jwt = mock(JwtService.class);

    @Test
    void statusUsesTheSignedInAccountAndOnlyReturnsTheProviderFlag() throws Exception {
        var mvc = MockMvcBuilders.standaloneSetup(new FirebaseSessionController(firebase, sessions, jwt, false)).build();
        UUID account = UUID.randomUUID();
        when(sessions.firebaseUid(account)).thenReturn("existing");
        when(firebase.hasGoogleProvider("existing")).thenReturn(true);

        mvc.perform(get("/api/auth/firebase/google-status").principal(account::toString))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, "no-store"))
                .andExpect(jsonPath("$.googleLinked").value(true))
                .andExpect(jsonPath("$.uid").doesNotExist());
    }

    @Test
    void verifiedFirebaseIdentityCreatesAWebCookieAndANativeBearer() throws Exception {
        var mvc = MockMvcBuilders.standaloneSetup(new FirebaseSessionController(firebase, sessions, jwt, false)).build();
        var firebaseUser = mock(FirebaseToken.class);
        var user = new User();
        user.setId(UUID.randomUUID());
        user.setEmail("member@example.test");
        when(firebase.verify("firebase-test-token")).thenReturn(firebaseUser);
        when(sessions.findOrCreate(firebaseUser)).thenReturn(user);
        when(jwt.generateToken(user)).thenReturn("app-test-token");
        String body = "{\"idToken\":\"firebase-test-token\"}";

        mvc.perform(post("/api/auth/firebase/session").secure(true)
                .header("X-SecureHer-Client", "web").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.SET_COOKIE, containsString("HttpOnly")))
                .andExpect(header().string(HttpHeaders.SET_COOKIE, containsString("Secure")))
                .andExpect(jsonPath("$.token").doesNotExist());

        mvc.perform(post("/api/auth/firebase/session").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(header().doesNotExist(HttpHeaders.SET_COOKIE))
                .andExpect(jsonPath("$.token").value("app-test-token"));
    }
}
