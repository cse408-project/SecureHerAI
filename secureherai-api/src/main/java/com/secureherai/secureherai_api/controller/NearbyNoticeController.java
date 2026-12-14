package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.dto.sos.LocationDto;
import com.secureherai.secureherai_api.service.NearbyNoticeService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/nearby")
public class NearbyNoticeController {
    public record PreferenceUpdate(boolean shareArea, boolean receiveNotices) {}
    public record Start(@Min(5) @Max(120) int minutes) {}
    public record Session(UUID id) {}
    public record AreaUpdate(@Min(-9000) @Max(8999) int latitudeCell,
                             @Min(-18000) @Max(17999) int longitudeCell,
                             @NotNull Instant observedAt, @NotNull BigDecimal accuracyMeters) {}
    private final NearbyNoticeService nearby;

    @GetMapping("/preferences")
    public NearbyNoticeService.Preferences preferences(Principal principal) {
        return nearby.preferences(owner(principal));
    }

    @PutMapping("/preferences")
    public NearbyNoticeService.Preferences save(Principal principal, @RequestBody PreferenceUpdate preferences) {
        return nearby.save(owner(principal), preferences.shareArea(), preferences.receiveNotices());
    }

    @PostMapping("/presence")
    public Session start(Principal principal, @Valid @RequestBody Start start) {
        return new Session(nearby.start(owner(principal), start.minutes()));
    }

    @PutMapping("/presence/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void locate(Principal principal, @PathVariable UUID id, @Valid @RequestBody AreaUpdate fix) {
        var area = new LocationDto(BigDecimal.valueOf((fix.latitudeCell() + 0.5) / 100),
                BigDecimal.valueOf((fix.longitudeCell() + 0.5) / 100), null, fix.observedAt(), fix.accuracyMeters());
        nearby.locate(owner(principal), id, area);
    }

    @DeleteMapping("/presence/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void stop(Principal principal, @PathVariable UUID id) {
        nearby.stop(owner(principal), id);
    }

    @GetMapping("/notices")
    public List<NearbyNoticeService.Notice> notices(Principal principal) {
        return nearby.notices(owner(principal), null);
    }

    @GetMapping("/notices/{id}")
    public NearbyNoticeService.Notice notice(Principal principal, @PathVariable UUID id) {
        return nearby.notices(owner(principal), id).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private static UUID owner(Principal principal) {
        return UUID.fromString(principal.getName());
    }
}
