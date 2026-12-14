package com.secureherai.secureherai_api.controller;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/admin")
@RequiredArgsConstructor
public class AdminController {
    private final JdbcTemplate db;

    @GetMapping("/stats")
    public ResponseEntity<?> overview(Principal principal) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(db.queryForMap("""
            select (select count(*) from users where is_enabled) as accounts,
                (select count(*) from identity_review i join users u on u.id=i.user_id
                 where u.is_enabled and u.id<>? and i.status='PENDING'
                 and i.submitted_at>=now()-interval '7 days') as identities,
                (select count(*) from responder_applications a join users u on u.id=a.user_id
                 where u.is_enabled and u.role='USER' and a.status='PENDING') as applications,
                (select count(*) from users where role='RESPONDER') as responders,
                (select count(*) from district_archive where state='STAGED') as staged,
                (select count(*) from district_archive where state='PUBLISHED') as published,
                (select count(*) from district_feedback) as corrections
            """,UUID.fromString(principal.getName())));
    }

    public record Lookup(@NotBlank @Email @Size(max=255) String email) {}

    @PostMapping("/users/lookup")
    public ResponseEntity<?> lookup(@Valid @RequestBody Lookup lookup) {
        var result=db.queryForList("""
            select full_name as "fullName",role,is_verified as verified,is_enabled as enabled
            from users where lower(email)=lower(?) limit 1
            """,lookup.email()).stream().findFirst().orElse(Map.of());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(result);
    }
}
