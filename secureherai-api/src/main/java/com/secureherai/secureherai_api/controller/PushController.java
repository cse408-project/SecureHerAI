package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.service.AlertDeliveryService;
import com.secureherai.secureherai_api.service.SafetyPushService;
import com.secureherai.secureherai_api.service.SafetyPushService.BrowserTarget;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/push")
public class PushController {
    private final SafetyPushService push;
    private final AlertDeliveryService delivery;

    public PushController(SafetyPushService push, AlertDeliveryService delivery) {
        this.push = push;
        this.delivery = delivery;
    }

    @GetMapping("/config")
    public Map<String, Object> config() {
        return Map.of("android", push.androidEnabled(), "vapidPublicKey", push.publicKey());
    }

    @PutMapping("/web")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void register(Principal principal, @RequestBody BrowserTarget target) {
        if (!push.webEnabled()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Web push is unavailable.");
        if (!target.valid()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid browser push subscription.");
        delivery.registerBrowser(UUID.fromString(principal.getName()), target);
    }

    @DeleteMapping("/web")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(Principal principal, @RequestBody BrowserTarget target) {
        delivery.removeBrowser(UUID.fromString(principal.getName()), target.endpoint());
    }
}
