package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.service.AndroidSmsRelay;
import com.secureherai.secureherai_api.service.ContactSmsService.DeviceResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/sos/android-sms")
public class AndroidSmsRelayController {
    private final AndroidSmsRelay relay;

    public AndroidSmsRelayController(AndroidSmsRelay relay) {
        this.relay = relay;
    }

    public record Pair(@NotNull UUID deviceKey, @NotBlank @Size(max = 500) String token) {}
    public record Claim(@NotNull UUID deviceKey, boolean includeLocation) {}
    public record Receipt(@NotNull UUID deviceKey, @NotNull @Pattern(regexp = "\\+8801[3-9]\\d{8}") String phone,
                          @NotNull DeviceResult result) {}

    @GetMapping
    public AndroidSmsRelay.Status status(Principal principal,
            @RequestHeader(value = "X-SMS-Device", required = false) UUID deviceKey) {
        return relay.status(owner(principal), deviceKey);
    }

    @PutMapping
    public AndroidSmsRelay.Status pair(Principal principal, @Valid @RequestBody Pair request) {
        return relay.pair(owner(principal), request.deviceKey(), request.token());
    }

    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revoke(Principal principal, @RequestHeader(value = "X-SMS-Device", required = false) UUID deviceKey) {
        relay.revoke(owner(principal), deviceKey);
    }

    @PostMapping("/{alertId}/claim")
    public List<?> claim(Principal principal, @PathVariable UUID alertId, @Valid @RequestBody Claim request) {
        var recipients = relay.claim(owner(principal), alertId, request.deviceKey());
        return request.includeLocation() ? recipients : recipients.stream().map(AndroidSmsRelay.Recipient::phone).toList();
    }

    @PostMapping("/{alertId}/result")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void report(Principal principal, @PathVariable UUID alertId, @Valid @RequestBody Receipt request) {
        relay.report(owner(principal), alertId, request.deviceKey(), request.phone(), request.result());
    }

    private UUID owner(Principal principal) {
        return UUID.fromString(principal.getName());
    }
}
