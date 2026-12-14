package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.service.SpeechRecognitionService;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@Profile("local")
@RestController
public class LocalReadinessController {
    private final JdbcTemplate db;
    private final SpeechRecognitionService speech;

    public LocalReadinessController(JdbcTemplate db, SpeechRecognitionService speech) {
        this.db = db;
        this.speech = speech;
    }

    @GetMapping(value = "/api/isOk", params = "services")
    public Map<String, String> check() {
        String database;
        try {
            database = Integer.valueOf(1).equals(db.queryForObject("select 1", Integer.class)) ? "ready" : "unavailable";
        } catch (DataAccessException ignored) {
            database = "unavailable";
        }
        return Map.of("database", database, "speech", speech.readiness());
    }
}
