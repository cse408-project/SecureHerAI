package com.secureherai.secureherai_api.service;

import com.secureherai.secureherai_api.repository.AlertResponderRepository;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;

import java.io.ByteArrayOutputStream;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Base64;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;

class StoredMediaServiceTest {
    @TempDir
    Path directory;

    @Test
    void oversizedEvidenceIsRejectedOnBothUploadPaths() {
        var db = mock(JdbcTemplate.class);
        var service = new StoredMediaService(db, mock(AlertResponderRepository.class),
                directory.toString(), "", "", "", "", "", "", "local", "fixture-media-signing-key");
        int length = 5 * 1024 * 1024 + 1;
        var owner = UUID.randomUUID();
        var error = org.springframework.web.server.ResponseStatusException.class;
        org.junit.jupiter.api.Assertions.assertThrows(error, () -> service.storeEvidence(owner, new byte[length]));
        var uploads = new EvidenceUploadService(db, service);
        org.junit.jupiter.api.Assertions.assertThrows(error, () -> uploads.start(owner, UUID.randomUUID(), length));
        org.mockito.Mockito.verifyNoInteractions(db);
    }

    @Test
    void identifiesMp4AudioAndVideoByTrackIncludingFastStart() throws Exception {
        var service = new StoredMediaService(mock(JdbcTemplate.class), mock(AlertResponderRepository.class),
                directory.toString(), "", "", "", "", "", "", "local", "fixture-media-signing-key");
        for (String name : new String[]{"audio.m4a", "video.mp4"}) {
            try (var stream = getClass().getResourceAsStream("/media/" + name)) {
                var bytes = stream.readAllBytes();
                String expected = name.startsWith("audio") ? "audio/mp4" : "video/mp4";
                assertEquals(expected, Mp4Tracks.detect(bytes));
                assertEquals(expected, service.storeEvidence(UUID.randomUUID(), bytes).type());
                org.junit.jupiter.api.Assertions.assertNull(Mp4Tracks.detect(Arrays.copyOf(bytes, 32)));
                Arrays.fill(bytes, 0, 4, (byte) 0xff);
                org.junit.jupiter.api.Assertions.assertNull(Mp4Tracks.detect(bytes));
            }
        }
    }

    @Test
    void detectsBrowserRecordingTracksWithoutTrustingFileName() throws Exception {
        var service = new StoredMediaService(mock(JdbcTemplate.class), mock(AlertResponderRepository.class),
                directory.toString(), "", "", "", "", "", "", "local", "fixture-media-signing-key");
        for (String kind : new String[]{"audio", "video"}) {
            try (var stream = getClass().getResourceAsStream("/media/" + kind + ".webm")) {
                var bytes = stream.readAllBytes();
                assertEquals(kind + "/webm", service.storeEvidence(UUID.randomUUID(), bytes).type());
                org.junit.jupiter.api.Assertions.assertNull(WebmTracks.detect(Arrays.copyOf(bytes, 12)));
            }
        }
    }

    @Test
    void streamsLegacyLocalAndNewS3Attachments() throws Exception {
        byte[] jpeg = Base64.getDecoder().decode("/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==");
        UUID owner = UUID.randomUUID();
        var legacy = new StoredMediaService.Media(UUID.randomUUID(), owner, "image/jpeg", "jpg", null);
        var legacyFile = directory.resolve(legacy.key());
        Files.createDirectories(legacyFile.getParent());
        Files.write(legacyFile, jpeg);

        var remoteObject = new AtomicReference<byte[]>();
        var receivedRange = new AtomicReference<String>();
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/private/", request -> {
            try (request) {
                switch (request.getRequestMethod()) {
                    case "PUT" -> {
                        remoteObject.set(request.getRequestBody().readAllBytes());
                        request.sendResponseHeaders(200, -1);
                    }
                    case "GET" -> {
                        byte[] body = remoteObject.get();
                        String range = request.getRequestHeaders().getFirst("Range");
                        receivedRange.set(range);
                        if ("bytes=2-5".equals(range)) {
                            request.getResponseHeaders().set("Content-Range", "bytes 2-5/" + body.length);
                            body = Arrays.copyOfRange(body, 2, 6);
                            request.sendResponseHeaders(206, body.length);
                        } else {
                            request.sendResponseHeaders(200, body.length);
                        }
                        request.getResponseBody().write(body);
                    }
                    case "HEAD" -> {
                        request.getResponseHeaders().set("Content-Length", String.valueOf(remoteObject.get().length));
                        request.sendResponseHeaders(200, -1);
                    }
                    default -> request.sendResponseHeaders(405, -1);
                }
            }
        });
        server.start();
        try {
            var service = new StoredMediaService(mock(JdbcTemplate.class), mock(AlertResponderRepository.class),
                    directory.toString(), "http://127.0.0.1:" + server.getAddress().getPort(), "private", "private-documents", "us-east-1",
                    "fixture-access-key", "fixture-secret-key", "local", "fixture-media-signing-key");

            assertArrayEquals(jpeg, service.read(legacy));
            long legacyLength = service.length(legacy);
            assertEquals(jpeg.length, legacyLength);
            var requested = new ByteArrayOutputStream();
            try (var stream = service.open(legacy, 4, 6, legacyLength)) {
                stream.copyTo(requested);
            }
            assertArrayEquals(Arrays.copyOfRange(jpeg, 4, 10), requested.toByteArray());
            var s3Media = service.upload(owner, new MockMultipartFile("file", "test.jpg", "image/jpeg", jpeg));
            assertEquals("s3", s3Media.backend());
            assertArrayEquals(jpeg, service.read(s3Media));
            var s3BeforeSize = new StoredMediaService.Media(s3Media.id(), owner, s3Media.type(), s3Media.extension(), "s3");
            assertEquals(jpeg.length, service.length(s3BeforeSize));
            requested.reset();
            try (var stream = service.open(s3Media, 2, 4, service.length(s3Media))) {
                stream.copyTo(requested);
            }
            assertEquals("bytes=2-5", receivedRange.get());
            assertArrayEquals(Arrays.copyOfRange(jpeg, 2, 6), requested.toByteArray());
        } finally {
            server.stop(0);
        }
    }

    @Test
    void acceptsPcmTriggerWavAndRejectsPhotos() throws Exception {
        var service = new StoredMediaService(mock(JdbcTemplate.class), mock(AlertResponderRepository.class),
                directory.toString(), "", "", "", "", "", "", "local", "fixture-media-signing-key");
        var owner = UUID.randomUUID();
        var wav = java.nio.ByteBuffer.allocate(684).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        wav.put("RIFF".getBytes()).putInt(676).put("WAVEfmt ".getBytes()).putInt(16).putShort((short)1)
            .putShort((short)1).putInt(16000).putInt(32000).putShort((short)2).putShort((short)16)
            .put("data".getBytes()).putInt(640);
        assertEquals("wav", service.storeTriggerAudio(owner, wav.array()).extension());
        org.junit.jupiter.api.Assertions.assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> service.storeTriggerAudio(owner, Base64.getDecoder().decode("/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==")));
    }
}
