package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.service.SosEvidenceService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/sos/alerts/{id}/evidence")
@RequiredArgsConstructor
public class SosEvidenceController {
    public record EvidenceInput(@NotBlank @Size(max = 120) String reference) {}
    private final SosEvidenceService evidence;

    @GetMapping
    public List<SosEvidenceService.Attachment> list(@PathVariable UUID id, Principal principal) {
        return evidence.list(id, UUID.fromString(principal.getName()));
    }

    @GetMapping("/workspace")
    public SosEvidenceService.Workspace workspace(@PathVariable UUID id, Principal principal) {
        return evidence.workspace(id, UUID.fromString(principal.getName()));
    }

    @PostMapping
    public SosEvidenceService.Attachment attach(@PathVariable UUID id, Principal principal, @Valid @RequestBody EvidenceInput input) {
        return evidence.attach(id, UUID.fromString(principal.getName()), input.reference());
    }

    @PutMapping("/{mediaId}/public")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void visibility(@PathVariable UUID id, @PathVariable UUID mediaId, Principal principal, @RequestParam boolean allow) {
        evidence.visibility(id,UUID.fromString(principal.getName()),mediaId,allow);
    }

    @PutMapping(value = "/trigger/{requestId}", consumes = "audio/wav")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void trigger(@PathVariable UUID id, @PathVariable UUID requestId, Principal principal,
                        jakarta.servlet.http.HttpServletRequest request) throws java.io.IOException {
        var clip = request.getInputStream().readNBytes(SosEvidenceService.MAX_TRIGGER_BYTES + 1);
        if (clip.length > SosEvidenceService.MAX_TRIGGER_BYTES) throw new org.springframework.web.server.ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        evidence.trigger(id,UUID.fromString(principal.getName()),requestId,clip);
    }

    @DeleteMapping("/{mediaId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@PathVariable UUID id, @PathVariable UUID mediaId, Principal principal) {
        evidence.remove(id, UUID.fromString(principal.getName()), mediaId);
    }
}
