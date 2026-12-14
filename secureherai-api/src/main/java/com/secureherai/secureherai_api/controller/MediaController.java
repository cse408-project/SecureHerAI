package com.secureherai.secureherai_api.controller;

import com.secureherai.secureherai_api.service.StoredMediaService;
import com.secureherai.secureherai_api.service.PdfPreviews;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.http.*;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/media")
public class MediaController {
    private static final String MEDIA_PATH = "/{name:[0-9a-fA-F-]+\\.[a-z0-9]+}";
    private final StoredMediaService media;

    public MediaController(StoredMediaService media) { this.media = media; }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, String> save(@RequestPart MultipartFile file, Principal principal) throws IOException {
        return Map.of("reference", media.upload(UUID.fromString(principal.getName()), file).reference());
    }

    @PostMapping("/access")
    public Map<String, Object> access(@RequestBody Map<String, String> input, Authentication auth) throws IOException {
        var file = lookup(input.getOrDefault("reference", ""));
        if (!allowed(file, auth)) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        int accessVersion = auth.getDetails() instanceof Integer version ? version : 0;
        return Map.of("path", file.reference() + "?ticket=" + media.ticket(file, UUID.fromString(auth.getName()), role(auth), accessVersion),
                "contentType", file.type(),
                "pages", file.type().equals("application/pdf") ? PdfPreviews.count(media.read(file)) : 0);
    }

    @GetMapping("/{name:[0-9a-fA-F-]+\\.[a-z0-9]+}/preview/{page}")
    public ResponseEntity<Resource> preview(@PathVariable String name, @PathVariable int page,
            @RequestParam(required = false) String ticket, Authentication auth) throws IOException {
        var file = lookup("/api/media/" + name);
        if (!file.type().equals("application/pdf") || (!media.accepts(file, ticket) && !allowed(file, auth))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.IMAGE_PNG).body(new ByteArrayResource(PdfPreviews.page(media.read(file), page)));
    }

    @RequestMapping(path = MEDIA_PATH, method = {RequestMethod.GET, RequestMethod.HEAD})
    public void download(@PathVariable String name, @RequestParam(required = false) String ticket,
                         Authentication auth, HttpServletRequest request, HttpServletResponse response) throws IOException {
        var file = lookup("/api/media/" + name);
        if (!media.accepts(file, ticket) && !allowed(file, auth)) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        long total = media.length(file);
        String etag = "\"" + file.id() + "\"";
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader(HttpHeaders.ACCEPT_RANGES, "bytes");
        response.setHeader(HttpHeaders.ETAG, etag);
        if ("HEAD".equals(request.getMethod())) {
            response.setContentType(file.type());
            response.setContentLengthLong(total);
            return;
        }

        String range = request.getHeader(HttpHeaders.RANGE);
        String ifRange = request.getHeader(HttpHeaders.IF_RANGE);
        List<Span> spans;
        try {
            spans = ifRange == null || etag.equals(ifRange) ? parseRanges(range, total) : List.of();
        } catch (IllegalArgumentException unsatisfiable) {
            response.setStatus(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE.value());
            response.setHeader(HttpHeaders.CONTENT_RANGE, "bytes */" + total);
            response.setContentLength(0);
            return;
        }
        if (spans.size() > 1) {
            sendMultipart(file, spans, total, response);
        } else {
            Span span = spans.isEmpty() ? new Span(0, total - 1) : spans.getFirst();
            try (var content = media.open(file, span.start(), span.length(), total)) {
                response.setContentType(file.type());
                response.setContentLengthLong(span.length());
                if (!spans.isEmpty()) {
                    response.setStatus(HttpStatus.PARTIAL_CONTENT.value());
                    response.setHeader(HttpHeaders.CONTENT_RANGE, span.header(total));
                }
                content.copyTo(response.getOutputStream());
            }
        }
    }

    private record Span(long start, long end) {
        long length() { return end - start + 1; }
        String header(long total) { return "bytes " + start + "-" + end + "/" + total; }
    }

    private List<Span> parseRanges(String header, long total) {
        if (header == null || !header.startsWith("bytes=")) return List.of();
        var ranges = HttpRange.parseRanges(header);
        if (ranges.size() > 8) return List.of();
        List<Span> spans = new ArrayList<>(ranges.size());
        for (HttpRange range : ranges) {
            long start = range.getRangeStart(total);
            long end = range.getRangeEnd(total);
            if (start < total && start <= end) spans.add(new Span(start, end));
        }
        if (spans.isEmpty()) throw new IllegalArgumentException("No satisfiable byte range.");
        // When the ranges would send more than the original, send the original in one read.
        return spans.stream().mapToLong(Span::length).sum() > total ? List.of() : spans;
    }

    private void sendMultipart(StoredMediaService.Media file, List<Span> spans, long total,
                               HttpServletResponse response) throws IOException {
        String boundary = UUID.randomUUID().toString();
        var output = response.getOutputStream();
        boolean first = true;
        for (Span span : spans) {
            try (var content = media.open(file, span.start(), span.length(), total)) {
                if (first) {
                    response.setStatus(HttpStatus.PARTIAL_CONTENT.value());
                    response.setContentType("multipart/byteranges; boundary=" + boundary);
                    first = false;
                }
                String part = "--" + boundary + "\r\nContent-Type: " + file.type() + "\r\nContent-Range: " + span.header(total) + "\r\n\r\n";
                output.write(part.getBytes(StandardCharsets.US_ASCII));
                content.copyTo(output);
                output.write('\r');
                output.write('\n');
            }
        }
        output.write(("--" + boundary + "--\r\n").getBytes(StandardCharsets.US_ASCII));
    }

    @DeleteMapping(MEDIA_PATH)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@PathVariable String name, Principal principal) {
        var file = lookup("/api/media/" + name);
        if (!file.owner().equals(UUID.fromString(principal.getName()))) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        media.deleteUnlinked(file);
    }

    private StoredMediaService.Media lookup(String path) {
        return media.find(path).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private boolean allowed(StoredMediaService.Media file, Authentication auth) {
        if (auth == null || "anonymousUser".equals(auth.getName())) return false;
        return media.mayRead(file, UUID.fromString(auth.getName()), role(auth));
    }

    private String role(Authentication auth) {
        return auth.getAuthorities().stream().findFirst().map(item -> item.getAuthority().replace("ROLE_", "")).orElse("");
    }
}
