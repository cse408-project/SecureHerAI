package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.service.EvidenceUploadService;
import com.secureherai.secureherai_api.service.EvidenceUploadService.Progress;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.security.Principal;
import java.util.UUID;

@RestController
@RequestMapping("/api/media/uploads/{id}")
@RequiredArgsConstructor
public class EvidenceUploadController {
    public record Start(int sizeBytes) {}

    private final EvidenceUploadService uploads;

    @PutMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    public Progress start(@PathVariable UUID id, @RequestBody Start start, Principal principal) {
        return uploads.start(owner(principal), id, start.sizeBytes());
    }

    @PutMapping(value = "/chunks/{offset}", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    public Progress append(@PathVariable UUID id, @PathVariable int offset, HttpServletRequest request,
                           Principal principal) throws IOException {
        byte[] bytes = request.getInputStream().readNBytes(EvidenceUploadService.CHUNK_SIZE + 1);
        if (bytes.length > EvidenceUploadService.CHUNK_SIZE) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        return uploads.append(owner(principal), id, offset, bytes);
    }

    @PostMapping("/complete")
    public Progress finish(@PathVariable UUID id, Principal principal) throws IOException {
        return uploads.finish(owner(principal), id);
    }

    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void discard(@PathVariable UUID id, Principal principal) {
        uploads.discard(owner(principal), id);
    }

    private UUID owner(Principal principal) {
        return UUID.fromString(principal.getName());
    }
}
