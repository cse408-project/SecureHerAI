package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.service.TrustedContactAlertAccess;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/trusted-alert")
public class TrustedAlertController {
    private final TrustedContactAlertAccess access;

    public record Invite(@NotNull UUID invite) {}
    public record Verification(@NotNull UUID invite, @NotNull @Pattern(regexp = "\\d{6}") String code) {}
    public record ViewRequest(@NotNull UUID invite, @NotNull @Pattern(regexp = "[A-Za-z0-9_-]{43}") String token) {}
    public record Verified(String token) {}

    @PostMapping("/code")
    public ResponseEntity<Void> sendCode(@Valid @RequestBody Invite request) {
        access.requestCode(request.invite());
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
    }

    @PostMapping("/verify")
    public ResponseEntity<Verified> verify(@Valid @RequestBody Verification request) {
        String token = access.verify(request.invite(), request.code());
        if (token == null) return ResponseEntity.notFound().cacheControl(CacheControl.noStore()).build();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new Verified(token));
    }

    @PostMapping("/location")
    public ResponseEntity<TrustedContactAlertAccess.View> getLocation(@Valid @RequestBody ViewRequest request) {
        var view = access.view(request.invite(), request.token());
        if (view == null) return ResponseEntity.notFound().cacheControl(CacheControl.noStore()).build();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(view);
    }
}
