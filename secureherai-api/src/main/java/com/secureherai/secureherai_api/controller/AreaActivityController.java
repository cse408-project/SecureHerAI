package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.service.AreaActivityService;
import com.secureherai.secureherai_api.service.SOSService;
import com.secureherai.secureherai_api.service.SpeechRecognitionService;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequiredArgsConstructor
public class AreaActivityController {
    private final AreaActivityService areas;
    private final SpeechRecognitionService speech;

    public record VoiceCheckIn(boolean recognized) {}

    @PostMapping(value = "/api/safety/check-in/voice", consumes = "multipart/form-data")
    public VoiceCheckIn checkIn(@RequestPart MultipartFile audio) {
        return new VoiceCheckIn(SOSService.matchesSafeCheckIn(speech.transcribe(audio, "auto")));
    }

    @GetMapping("/api/safety/zones")
    public java.util.List<AreaActivityService.Activity> zones() {
        return areas.zones();
    }

    @GetMapping("/api/safety/area-activity")
    public AreaActivityService.AreaActivity activity(
            @RequestParam @Min(-9000) @Max(8999) int latitudeCell,
            @RequestParam @Min(-18000) @Max(17999) int longitudeCell) {
        return areas.activity(latitudeCell, longitudeCell);
    }
}
