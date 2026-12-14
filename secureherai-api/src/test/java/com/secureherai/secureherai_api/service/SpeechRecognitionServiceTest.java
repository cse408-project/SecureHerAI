package com.secureherai.secureherai_api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.*;

class SpeechRecognitionServiceTest {
    @Test
    void checksWorkerWithoutUploadingAudioAndReportsBusySeparately() throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/health", exchange -> {
            byte[] json = "{\"ready\":true}".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, json.length);
            exchange.getResponseBody().write(json);
            exchange.close();
        });
        server.createContext("/transcribe", exchange -> {
            exchange.getRequestBody().readAllBytes();
            exchange.sendResponseHeaders(429, -1);
            exchange.close();
        });
        server.start();
        String url = "http://127.0.0.1:" + server.getAddress().getPort() + "/";
        var service = new SpeechRecognitionService(new ObjectMapper(), url, true);
        try {
            assertEquals("ready", service.readiness());
            assertEquals("disabled", new SpeechRecognitionService(new ObjectMapper(), url, false).readiness());
            var audio = new MockMultipartFile("audio", new byte[]{1, 2});
            var busy = assertThrows(ResponseStatusException.class, () -> service.transcribe(audio, "auto"));
            assertEquals(429, busy.getStatusCode().value());
        } finally {
            server.stop(0);
        }
        assertEquals("unavailable", service.readiness());
    }
}
