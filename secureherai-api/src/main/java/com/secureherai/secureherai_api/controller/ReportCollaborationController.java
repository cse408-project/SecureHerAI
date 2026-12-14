package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.service.ReportCollaborationService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/report/collaboration")
public class ReportCollaborationController {
    private final ReportCollaborationService collaboration;

    public ReportCollaborationController(ReportCollaborationService collaboration) {
        this.collaboration = collaboration;
    }

    public record ClaimRequest(@NotBlank @Size(max = 1000) String note, Boolean attributed) {}
    public record ActionRequest(@NotNull ReportCollaborationService.Action action) {}
    public record AttributionRequest(@NotNull Boolean attributed) {}

    @GetMapping
    public ReportCollaborationService.Inbox inbox(Authentication auth) {
        return collaboration.inbox(user(auth), role(auth));
    }

    @GetMapping("/{reportId}")
    public ReportCollaborationService.Details details(@PathVariable UUID reportId, Authentication auth) {
        return collaboration.details(reportId, user(auth), role(auth));
    }

    @PostMapping("/{reportId}")
    public ReportCollaborationService.Details claim(@PathVariable UUID reportId, Authentication auth,
            @Valid @RequestBody ClaimRequest request) {
        return collaboration.submit(reportId, user(auth), role(auth), request.note(), Boolean.TRUE.equals(request.attributed()));
    }

    @PatchMapping("/{reportId}/{claimId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void action(@PathVariable UUID reportId, @PathVariable UUID claimId, Authentication auth,
            @Valid @RequestBody ActionRequest request) {
        collaboration.action(reportId, claimId, user(auth), role(auth), request.action());
    }

    @PutMapping("/{reportId}/attribution")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void attribution(@PathVariable UUID reportId, Authentication auth, @Valid @RequestBody AttributionRequest request) {
        collaboration.attribution(reportId, user(auth), role(auth), request.attributed());
    }

    private UUID user(Authentication auth) { return UUID.fromString(auth.getName()); }

    private String role(Authentication auth) {
        return auth.getAuthorities().stream().map(item -> item.getAuthority()).filter(item -> item.startsWith("ROLE_"))
                .map(item -> item.substring(5)).findFirst().orElse("USER");
    }
}
