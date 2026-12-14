package com.secureherai.secureherai_api.service;

import okhttp3.MediaType;
import okhttp3.MultipartBody;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.time.Duration;

@Service
public class SpeechRecognitionService {
    private static final int MAX_AUDIO_BYTES = 2 * 1024 * 1024;
    private final OkHttpClient client = new OkHttpClient.Builder().callTimeout(Duration.ofSeconds(25)).build();
    private final ObjectMapper mapper;
    private final String endpoint;

    public SpeechRecognitionService(ObjectMapper mapper, @Value("${app.speech.url:}") String endpoint) {
        this.mapper = mapper;
        this.endpoint = endpoint;
    }

    public String transcribe(MultipartFile audio, String language) {
        if (audio.isEmpty() || audio.getSize() > MAX_AUDIO_BYTES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Record a short audio clip under 2 MB.");
        }
        if (!"auto".equals(language) && !language.matches("[a-z]{2,3}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported transcription language.");
        }
        if (endpoint.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Voice SOS is unavailable. Use manual SOS.");
        }
        try {
            var body = new MultipartBody.Builder().setType(MultipartBody.FORM)
                    .addFormDataPart("language", language)
                    .addFormDataPart("audio", "recording", RequestBody.create(audio.getBytes(), MediaType.get("application/octet-stream")))
                    .build();
            var request = new Request.Builder().url(endpoint + "/transcribe").post(body).build();
            try (var response = client.newCall(request).execute()) {
                if (response.code() == 422) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The audio clip could not be read.");
                }
                if (!response.isSuccessful() || response.body() == null) {
                    throw new IOException("Transcription worker unavailable");
                }
                return mapper.readTree(response.body().byteStream()).path("text").asText("");
            }
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Voice SOS is unavailable. Use manual SOS.");
        }
    }
}
