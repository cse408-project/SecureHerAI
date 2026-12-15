package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.security.WebSession;
import com.secureherai.secureherai_api.service.FirebaseIdentityService;
import com.secureherai.secureherai_api.service.FirebaseSessionService;
import com.secureherai.secureherai_api.service.JwtService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/auth/firebase")
public class FirebaseSessionController {
    public record SessionRequest(@NotBlank @Size(max = 8192) String idToken) {
        @Override public String toString() { return "SessionRequest"; }
    }

    private final FirebaseIdentityService firebase;
    private final FirebaseSessionService sessions;
    private final JwtService jwt;
    private final boolean localOtp;

    public FirebaseSessionController(FirebaseIdentityService firebase, FirebaseSessionService sessions, JwtService jwt,
                                    @Value("${app.auth.local-otp-enabled:false}") boolean localOtp) {
        this.firebase = firebase;
        this.sessions = sessions;
        this.jwt = jwt;
        this.localOtp = localOtp;
    }

    @GetMapping("/config")
    public Map<String, Boolean> config() {
        return Map.of("enabled", firebase.configured(), "emailCodeEnabled", localOtp);
    }

    @PostMapping("/session")
    public Map<String, Object> session(@RequestBody @Valid SessionRequest input, HttpServletRequest request,
                                       HttpServletResponse response) {
        var user = sessions.findOrCreate(firebase.verify(input.idToken()));
        String token = jwt.generateToken(user);
        response.setHeader("Cache-Control", "no-store");
        if ("web".equals(request.getHeader(WebSession.CLIENT_HEADER))) {
            WebSession.set(request, response, token);
            return Map.of("success", true);
        }
        return Map.of("success", true, "token", token);
    }

    @GetMapping("/google-status")
    public Map<String, Boolean> googleStatus(Principal principal, HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        String uid = sessions.firebaseUid(UUID.fromString(principal.getName()));
        return Map.of("googleLinked", firebase.hasGoogleProvider(uid));
    }

    @PostMapping("/link")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void link(@RequestBody @Valid SessionRequest input, Principal principal) {
        sessions.link(UUID.fromString(principal.getName()), firebase.verify(input.idToken()));
    }
}
