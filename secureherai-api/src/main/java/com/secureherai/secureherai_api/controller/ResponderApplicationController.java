package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.service.ResponderApplicationService;
import com.secureherai.secureherai_api.service.ResponderApplicationService.Application;
import com.secureherai.secureherai_api.service.ResponderApplicationService.Request;
import com.secureherai.secureherai_api.service.ResponderApplicationService.Review;
import com.secureherai.secureherai_api.service.ResponderApplicationService.ReviewItem;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class ResponderApplicationController {
    private final ResponderApplicationService applications;

    @GetMapping("/responder-application/coverage")
    public ResponseEntity<ResponderApplicationService.Coverage> coverage(Principal principal) {
        return applications.coverage(UUID.fromString(principal.getName())).map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @GetMapping("/responder-application")
    public ResponseEntity<Application> mine(Principal principal) {
        return applications.find(UUID.fromString(principal.getName())).map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PostMapping("/responder-application")
    public Application apply(Principal principal, @Valid @RequestBody Request request) {
        return applications.submit(UUID.fromString(principal.getName()), request);
    }

    @GetMapping("/admin/responder-applications")
    public List<ReviewItem> pending(@RequestParam(defaultValue="0") int page, @RequestParam(required=false) UUID applicant) {
        return applications.pending(page, applicant);
    }

    @GetMapping("/admin/responder-access")
    public List<ResponderApplicationService.ActiveResponder> active() {
        return applications.active();
    }

    public record StaffSearch(int page, String query) {}

    @org.springframework.web.bind.annotation.PostMapping("/admin/responder-access/search")
    public ResponderApplicationService.StaffPage search(@RequestBody StaffSearch search) {
        return applications.active(search.page(), search.query() == null ? "" : search.query());
    }

    @PutMapping("/admin/responder-access/{userId}/revoke")
    public ResponseEntity<Void> revoke(Principal principal, @PathVariable UUID userId,
                                       @Valid @RequestBody ResponderApplicationService.Revocation revocation) {
        applications.revoke(UUID.fromString(principal.getName()), userId, revocation);
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/admin/responder-applications/{userId}")
    public Application review(Principal principal, @PathVariable UUID userId, @Valid @RequestBody Review review) {
        return applications.review(UUID.fromString(principal.getName()), userId, review);
    }
}
