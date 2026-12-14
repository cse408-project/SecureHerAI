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
}
