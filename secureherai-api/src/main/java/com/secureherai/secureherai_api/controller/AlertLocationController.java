package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.dto.sos.LocationDto;
import com.secureherai.secureherai_api.service.AlertLocationService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.UUID;

@RestController
@RequestMapping("/api/sos/alerts")
public class AlertLocationController {
    private final AlertLocationService locations;
    public AlertLocationController(AlertLocationService locations) { this.locations = locations; }

    @GetMapping("/live")
    public java.util.List<AlertLocationService.LiveAlert> active(Principal user) {
        return locations.active(UUID.fromString(user.getName()));
    }

    @GetMapping("/{alertId}/location/path")
    public java.util.List<AlertLocationService.Point> path(@PathVariable UUID alertId, Principal user) {
        return locations.path(alertId, UUID.fromString(user.getName()));
    }

    @PutMapping("/{alertId}/location")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void share(@PathVariable UUID alertId, Principal user, @Valid @RequestBody LocationDto location) {
        locations.share(alertId, UUID.fromString(user.getName()), location);
    }

    @DeleteMapping("/{alertId}/location")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void stop(@PathVariable UUID alertId, Principal user) {
        locations.stop(alertId, UUID.fromString(user.getName()));
    }
}
