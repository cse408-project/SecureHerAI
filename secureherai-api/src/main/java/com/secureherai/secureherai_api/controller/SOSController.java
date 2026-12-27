package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.dto.sos.SOSAlertResponseDto;
import com.secureherai.secureherai_api.dto.sos.SOSCancelAlertRequestDto;
import com.secureherai.secureherai_api.dto.sos.SOSTextCommandRequestDto;
import com.secureherai.secureherai_api.dto.sos.LocationDto;
import com.secureherai.secureherai_api.service.SpeechRecognitionService;
import com.secureherai.secureherai_api.service.ContactSmsService;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.web.server.ResponseStatusException;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.Instant;
import com.secureherai.secureherai_api.entity.Alert;
import com.secureherai.secureherai_api.enums.AlertStatus;
import com.secureherai.secureherai_api.service.JwtService;
import com.secureherai.secureherai_api.service.SOSService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import jakarta.validation.Valid;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Controller for SOS alert endpoints (voice and text commands)
 */
@RestController
@RequestMapping("/api/sos")
@RequiredArgsConstructor
@Slf4j
public class SOSController {

    private final SOSService sosService;
    private final com.secureherai.secureherai_api.service.SosEvidenceService evidence;
    private final JwtService jwtService;
    private final SpeechRecognitionService speech;
    private final com.secureherai.secureherai_api.service.AlertDeliveryService delivery;
    private final com.secureherai.secureherai_api.repository.AlertRepository alertRepository;

    @DeleteMapping("/alerts/{alertId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteCancelledAlert(@PathVariable UUID alertId, Principal principal) {
        sosService.deleteCancelledAlert(alertId, UUID.fromString(principal.getName()));
    }

    public record ManualAlert(@NotNull UUID requestId, @Valid LocationDto location, UUID expectedOwner, Long voiceAt, Long motionAt,
                              @Size(max = 500) List<@NotNull @Pattern(regexp = "\\+8801[3-9]\\d{8}") String> deviceSmsRecipients) {}

    @PostMapping("/manual")
    public ResponseEntity<SOSAlertResponseDto> createManualAlert(Principal principal, @Valid @RequestBody ManualAlert request) {
        UUID owner = UUID.fromString(principal.getName());
        if (request.expectedOwner() != null && !owner.equals(request.expectedOwner())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The signed-in account changed. Confirm a new SOS to send from this account.");
        }
        if (request.motionAt() != null) {
            return alertCreated(sosService.createMotionAlert(owner, request.requestId(), request.location(),
                    request.deviceSmsRecipients() == null ? List.of() : request.deviceSmsRecipients(), request.motionAt()));
        }
        if (request.voiceAt() != null) {
            return alertCreated(sosService.createDeviceVoiceAlert(owner, request.requestId(), request.location(),
                    request.deviceSmsRecipients() == null ? List.of() : request.deviceSmsRecipients(), request.voiceAt()));
        }
        return alertCreated(request.deviceSmsRecipients() == null || request.deviceSmsRecipients().isEmpty()
                ? sosService.createManualAlert(owner, request.requestId(), request.location())
                : sosService.createManualAlert(owner, request.requestId(), request.location(), request.deviceSmsRecipients()));
    }

    public record DeviceSmsReceipt(@NotNull @Pattern(regexp = "\\+8801[3-9]\\d{8}") String phone,
                                   @NotNull ContactSmsService.DeviceResult result) {}

    @PostMapping("/alerts/{alertId}/device-sms")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reportDeviceSms(@PathVariable UUID alertId, Principal principal, @Valid @RequestBody DeviceSmsReceipt receipt) {
        sosService.reportDeviceSms(alertId, UUID.fromString(principal.getName()), receipt.phone(), receipt.result());
    }

    public record InitialLocation(boolean attached) {}

    @PutMapping("/alerts/{alertId}/initial-location")
    public InitialLocation attachInitialLocation(@PathVariable UUID alertId, Principal principal,
            @Valid @RequestBody LocationDto location) {
        return new InitialLocation(sosService.attachInitialLocation(alertId, UUID.fromString(principal.getName()), location));
    }

    @PostMapping("/voice-arming/{requestId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void armVoice(Principal principal, @PathVariable UUID requestId) {
        sosService.armVoice(UUID.fromString(principal.getName()), requestId);
    }

    @DeleteMapping("/voice-arming/{requestId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void disarmVoice(Principal principal, @PathVariable UUID requestId) {
        sosService.disarmVoice(UUID.fromString(principal.getName()), requestId);
    }

    @PostMapping(value = "/voice-command", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<SOSAlertResponseDto> processVoiceCommand(
            Principal principal, @RequestPart MultipartFile audio, @RequestParam UUID requestId,
            @RequestParam(defaultValue = "auto") String language,
            @RequestParam(required = false) @DecimalMin("-90") @DecimalMax("90") BigDecimal latitude,
            @RequestParam(required = false) @DecimalMin("-180") @DecimalMax("180") BigDecimal longitude,
            @RequestParam(required = false) Instant observedAt,
            @RequestParam(required = false) BigDecimal accuracyMeters) {
        if ((latitude == null) != (longitude == null)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Provide both coordinates or omit location.");
        }
        UUID userId = UUID.fromString(principal.getName());
        var existing = sosService.findAttempt(userId, requestId);
        if (existing.isPresent()) {
            return alertCreated(existing.get());
        }
        sosService.requireVoiceArmed(userId, requestId);
        var location = latitude == null ? null : new LocationDto(latitude, longitude, null, observedAt, accuracyMeters);
        var alert = sosService.processArmedVoiceTranscript(userId, requestId, speech.transcribe(audio, language), location);
        if (alert == null) return ResponseEntity.ok(new SOSAlertResponseDto(false, "SOS phrase not recognized. Try again or use manual SOS."));
        try {
            evidence.trigger(alert.getId(),userId,requestId,audio.getBytes());
        } catch (Exception unavailable) {
            log.warn("SOS recorded but trigger audio could not be stored for alert {}", alert.getId());
            return alertCreated(alert, "SOS recorded. Trigger audio could not be saved.");
        }
        return alertCreated(alert);
    }

    public record VoicePractice(boolean recognized) {}

    @PostMapping(value = "/voice-practice", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public VoicePractice practiceVoicePhrase(Principal principal, @RequestPart MultipartFile audio,
            @RequestParam(defaultValue = "auto") String language) {
        UUID userId = UUID.fromString(principal.getName());
        return new VoicePractice(sosService.matchesVoicePhrase(userId, speech.transcribe(audio, language)));
    }

    @GetMapping("/alerts/{alertId}/delivery")
    public java.util.List<com.secureherai.secureherai_api.service.AlertDeliveryService.DeliveryCount> deliveryStatus(
            @PathVariable UUID alertId, Principal principal) {
        alertRepository.findByIdAndUserId(alertId, UUID.fromString(principal.getName()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return delivery.status(alertId);
    }

    private ResponseEntity<SOSAlertResponseDto> alertCreated(Alert alert) {
        return alertCreated(alert, "SOS recorded");
    }

    private ResponseEntity<SOSAlertResponseDto> alertCreated(Alert alert, String message) {
        return ResponseEntity.status(HttpStatus.CREATED).body(new SOSAlertResponseDto(
                true, message, alert.getId(), alert.getUserId(), alert.getLatitude(), alert.getLongitude(),
                alert.getAddress(), alert.getTriggerMethod(), alert.getAlertMessage(), null, alert.getTriggeredAt(),
                alert.getStatus().getValue(), alert.getVerificationStatus(), alert.getCanceledAt(), alert.getResolvedAt()));
    }

    /**
     * Process text command and create an alert if keyword is detected
     * 
     * POST /api/sos/text-command
     */
    @PostMapping("/text-command")
    public ResponseEntity<SOSAlertResponseDto> processTextCommand(
            @RequestHeader("Authorization") String authHeader,
            @RequestBody @Valid SOSTextCommandRequestDto requestDto) {

        try {
            // Extract token and validate
            String token = authHeader.replace("Bearer ", "");
            if (!jwtService.isTokenValid(token)) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(new SOSAlertResponseDto(false, "Authentication token is invalid or expired"));
            }

            // Extract user ID from token
            UUID userId = jwtService.extractUserId(token);
            log.info("Processing text command for user: {}", userId);

            // Process the text command
            Alert alert = sosService.processTextCommand(
                    userId,
                    requestDto.getMessage(),
                    requestDto.getKeyword(),
                    requestDto.getLocation());

            // If no alert was created (keyword doesn't match user's SOS keyword), return
            // appropriate response
            if (alert == null) {
                return ResponseEntity.ok(new SOSAlertResponseDto(
                        false,
                        "Alert not triggered. Keyword does not match your configured SOS keyword."));
            }

            // Return success response with the created alert including all fields
            return ResponseEntity.status(HttpStatus.CREATED).body(new SOSAlertResponseDto(
                    true,
                    "SOS Alert triggered successfully",
                    alert.getId(),
                    alert.getUserId(),
                    alert.getLatitude(),
                    alert.getLongitude(),
                    alert.getAddress(),
                    alert.getTriggerMethod(),
                    alert.getAlertMessage(),
                    alert.getAudioRecording(),
                    alert.getTriggeredAt(),
                    alert.getStatus().getValue(),
                    alert.getVerificationStatus(),
                    alert.getCanceledAt(),
                    alert.getResolvedAt()));

        } catch (Exception e) {
            log.error("Error processing text command", e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(new SOSAlertResponseDto(
                            false,
                            "Error processing text command: " + e.getMessage()));
        }
    }

    /**
     * Get all alerts for the authenticated user
     * 
     * GET /api/sos/alerts
     */
    @GetMapping("/alerts")
    public ResponseEntity<?> getUserAlerts(@RequestHeader("Authorization") String authHeader) {
        try {
            // Extract token and validate
            String token = authHeader.replace("Bearer ", "");
            if (!jwtService.isTokenValid(token)) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(Map.of("success", false, "message", "Authentication token is invalid or expired"));
            }

            // Extract user ID from token
            UUID userId = jwtService.extractUserId(token);
            log.info("Getting alerts for user: {}", userId);

            // Get user alerts
            List<Alert> alerts = sosService.getUserAlerts(userId);

            return ResponseEntity.ok(Map.of(
                    "success", true,
                    "alerts", alerts,
                    "timelines", delivery.timelines(userId)));

        } catch (Exception e) {
            log.error("Error retrieving user alerts", e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Error retrieving alerts: " + e.getMessage()));
        }
    }

    /**
     * Cancel an alert
     * 
     * POST /api/sos/cancel
     */
    @PostMapping("/cancel")
    public ResponseEntity<SOSAlertResponseDto> cancelAlert(
            @RequestHeader("Authorization") String authHeader,
            @RequestBody @Valid SOSCancelAlertRequestDto requestDto) {

        try {
            // Extract token and validate
            String token = authHeader.replace("Bearer ", "");
            if (!jwtService.isTokenValid(token)) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(new SOSAlertResponseDto(false, "Authentication token is invalid or expired"));
            }

            // Extract user ID from token
            UUID userId = jwtService.extractUserId(token);
            log.info("User {} attempting to cancel alert {}", userId, requestDto.getAlertId());

            // Cancel the alert
            Alert updatedAlert = sosService.cancelAlert(requestDto.getAlertId(), userId);

            if (updatedAlert == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(new SOSAlertResponseDto(false, "Alert not found or you are not authorized to cancel it"));
            }

            // Return success response with the updated alert
            return ResponseEntity.ok(new SOSAlertResponseDto(
                    true,
                    "Alert canceled successfully",
                    updatedAlert.getId(),
                    updatedAlert.getUserId(),
                    updatedAlert.getLatitude(),
                    updatedAlert.getLongitude(),
                    updatedAlert.getAddress(),
                    updatedAlert.getTriggerMethod(),
                    updatedAlert.getAlertMessage(),
                    updatedAlert.getAudioRecording(),
                    updatedAlert.getTriggeredAt(),
                    updatedAlert.getStatus().getValue(),
                    updatedAlert.getVerificationStatus(),
                    updatedAlert.getCanceledAt(),
                    updatedAlert.getResolvedAt()));

        } catch (Exception e) {
            log.error("Error canceling alert", e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(new SOSAlertResponseDto(
                            false,
                            "Error canceling alert: " + e.getMessage()));
        }
    }

    /**
     * Get other participant's location for navigation
     * For Users: returns responder's location
     * For Responders: returns user's location
     * 
     * GET /api/sos/alerts/{alertId}/participant-location
     */
    @GetMapping("/alerts/{alertId}/participant-location")
    public ResponseEntity<Map<String, Object>> getParticipantLocation(
            @RequestHeader("Authorization") String authHeader,
            @PathVariable String alertId) {

        try {
            // Extract token and validate
            String token = authHeader.replace("Bearer ", "");
            if (!jwtService.isTokenValid(token)) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(Map.of(
                                "success", false,
                                "error", "Authentication token is invalid or expired"));
            }

            // Get user ID from token
            UUID userId = jwtService.extractUserId(token);

            // Get participant location from service
            Map<String, Object> result = sosService.getAlertParticipantLocation(UUID.fromString(alertId), userId);

            return ResponseEntity.ok(result);

        } catch (ResponseStatusException e) {
            throw e;
        } catch (IllegalArgumentException e) {
            log.error("Invalid alert ID format: {}", alertId, e);
            return ResponseEntity.badRequest()
                    .body(Map.of(
                            "success", false,
                            "error", "Invalid alert ID format"));
        } catch (Exception e) {
            log.error("Error getting participant location for alert: {}", alertId, e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of(
                            "success", false,
                            "error", "Error getting participant location: " + e.getMessage()));
        }
    }

    /**
     * Update alert status (responders can mark as resolved, critical, false_alarm)
     * 
     * PUT /api/sos/alerts/{alertId}/status
     */
    @PutMapping("/alerts/{alertId}/status")
    public ResponseEntity<Map<String, Object>> updateAlertStatus(
            @RequestHeader("Authorization") String authHeader,
            @PathVariable String alertId,
            @RequestBody Map<String, String> requestBody) {

        try {
            // Extract token and validate
            String token = authHeader.replace("Bearer ", "");
            if (!jwtService.isTokenValid(token)) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(Map.of(
                                "success", false,
                                "error", "Authentication token is invalid or expired"));
            }

            // Get user ID from token
            UUID userId = jwtService.extractUserId(token);

            // Extract new status and notes from request body
            String newStatus = requestBody.get("status");
            String notes = requestBody.get("notes");

            if (newStatus == null || newStatus.trim().isEmpty()) {
                return ResponseEntity.badRequest()
                        .body(Map.of(
                                "success", false,
                                "error", "Status is required"));
            }

            // Update alert status
            if (!"FINISHED".equalsIgnoreCase(newStatus))
                throw new IllegalArgumentException("Only FINISHED is supported by this route.");
            Alert updatedAlert = sosService.respond(UUID.fromString(alertId), userId, jwtService.extractAccessVersion(token),
                    com.secureherai.secureherai_api.enums.AlertStatus.RESOLVED, null, notes);

            if (updatedAlert == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of(
                                "success", false,
                                "error", "Alert not found or you are not authorized to update it"));
            }

            Map<String, Object> response = new HashMap<>();
            response.put("success", true);
            response.put("message", "Alert status updated successfully");
            response.put("alertId", updatedAlert.getId().toString());
            response.put("status", updatedAlert.getStatus().getValue());
            response.put("resolvedAt",
                    updatedAlert.getResolvedAt() != null ? updatedAlert.getResolvedAt().toString() : null);

            return ResponseEntity.ok(response);

        } catch (IllegalArgumentException e) {
            log.error("Invalid input: {}", e.getMessage(), e);
            return ResponseEntity.badRequest()
                    .body(Map.of(
                            "success", false,
                            "error", e.getMessage()));
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("Error updating alert status for alert: {}", alertId, e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of(
                            "success", false,
                            "error", "Error updating alert status: " + e.getMessage()));
        }
    }

    /**
     * Get detailed information about an alert including responder info if available
     * 
     * GET /api/sos/alerts/{alertId}/details
     */
    @GetMapping("/alerts/{alertId}/details")
    public ResponseEntity<Map<String, Object>> getAlertDetails(
            @RequestHeader("Authorization") String authHeader,
            @PathVariable String alertId) {

        try {
            // Extract token and validate
            String token = authHeader.replace("Bearer ", "");
            if (!jwtService.isTokenValid(token)) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(Map.of(
                                "success", false,
                                "error", "Authentication token is invalid or expired"));
            }

            // Get user ID from token
            UUID userId = jwtService.extractUserId(token);

            // Get alert details from service
            Map<String, Object> result = sosService.getAlertDetails(UUID.fromString(alertId), userId);

            if (!(boolean) result.get("success")) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND).body(result);
            }

            return ResponseEntity.ok(result);

        } catch (IllegalArgumentException e) {
            log.error("Invalid alert ID format: {}", alertId, e);
            return ResponseEntity.badRequest()
                    .body(Map.of(
                            "success", false,
                            "error", "Invalid alert ID format"));
        } catch (Exception e) {
            log.error("Error getting alert details for alert: {}", alertId, e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of(
                            "success", false,
                            "error", "Error getting alert details: " + e.getMessage()));
        }
    }

    /**
     * Update alert severity (victim or assigned responder can change severity)
     * 
     * PUT /api/sos/alerts/{alertId}/severity
     */
    @PutMapping("/alerts/{alertId}/severity")
    public ResponseEntity<Map<String, Object>> updateAlertSeverity(
            @RequestHeader("Authorization") String authHeader,
            @PathVariable String alertId,
            @RequestBody Map<String, String> requestBody) {

        try {
            // Extract token and validate
            String token = authHeader.replace("Bearer ", "");
            if (!jwtService.isTokenValid(token)) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(Map.of(
                                "success", false,
                                "error", "Authentication token is invalid or expired"));
            }

            // Get user ID from token
            UUID userId = jwtService.extractUserId(token);

            // Extract new severity from request body
            String newSeverity = requestBody.get("severity");

            if (newSeverity == null || newSeverity.trim().isEmpty()) {
                return ResponseEntity.badRequest()
                        .body(Map.of(
                                "success", false,
                                "error", "Severity is required"));
            }

            // Validate severity value
            String upperSeverity = newSeverity.toUpperCase().trim();
            if (!upperSeverity.equals("CRITICAL") && !upperSeverity.equals("HIGH") &&
                    !upperSeverity.equals("MEDIUM") && !upperSeverity.equals("LOW") &&
                    !upperSeverity.equals("FALSE_ALARM")) {
                return ResponseEntity.badRequest()
                        .body(Map.of(
                                "success", false,
                                "error",
                                "Invalid severity value. Must be one of: CRITICAL, HIGH, MEDIUM, LOW, FALSE_ALARM"));
            }

            // Update alert severity
            Alert updatedAlert = sosService.updateAlertSeverity(UUID.fromString(alertId), userId, upperSeverity);

            if (updatedAlert == null) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of(
                                "success", false,
                                "error", "Alert not found or you are not authorized to update it"));
            }

            Map<String, Object> response = new HashMap<>();
            response.put("success", true);
            response.put("message", "Alert severity updated successfully");
            response.put("alertId", updatedAlert.getId().toString());
            response.put("severity", updatedAlert.getSeverity());

            return ResponseEntity.ok(response);

        } catch (IllegalArgumentException e) {
            log.error("Invalid input: {}", e.getMessage(), e);
            return ResponseEntity.badRequest()
                    .body(Map.of(
                            "success", false,
                            "error", e.getMessage()));
        } catch (Exception e) {
            log.error("Error updating alert severity for alert: {}", alertId, e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of(
                            "success", false,
                            "error", "Error updating alert severity: " + e.getMessage()));
        }
    }

    @PostMapping("/alerts/{alertId}/poke")
    public ResponseEntity<Map<String, Object>> pokeAlert(Principal principal, @PathVariable UUID alertId) {
        Map<String, Object> result = sosService.pokeAlert(alertId, UUID.fromString(principal.getName()));
        if (result.containsKey("error")) {
            return ResponseEntity.status((int) result.getOrDefault("statusCode", 400))
                    .body(Map.of("success", false, "error", result.get("error")));
        }
        return ResponseEntity.ok(result);
    }
}
