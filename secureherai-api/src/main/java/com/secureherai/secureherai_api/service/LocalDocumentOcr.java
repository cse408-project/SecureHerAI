package com.secureherai.secureherai_api.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeFormatterBuilder;
import java.time.format.ResolverStyle;
import java.util.*;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

@Service
public class LocalDocumentOcr {
    private final Semaphore slot = new Semaphore(1);
    private final Path script;
    private final boolean enabled;

    public LocalDocumentOcr(@Value("${LOCAL_OCR_ENABLED:true}") boolean requested,
                            @Value("${LOCAL_OCR_DIRECTORY:ocr}") String directory) {
        Path root = Path.of(directory).toAbsolutePath();
        script = root.resolve("read.cjs");
        enabled = requested && Files.isRegularFile(script) && List.of("eng","ben").stream()
                .allMatch(code -> Files.isRegularFile(root.resolve("node_modules/.ocr-data/"+code+".traineddata.gz")));
    }

    public boolean enabled() { return enabled; }

    // Only for draft suggestions and human review. Never supply these fields to automatic approval.
    public NidScanner.Fields read(byte[] bytes, String mime) {
        if (!enabled || !slot.tryAcquire()) return NidScanner.Fields.EMPTY;
        Process process = null;
        try {
            byte[] image = "application/pdf".equals(mime) ? PdfPreviews.page(bytes, 1) : bytes;
            var builder = new ProcessBuilder("node", script.toString()).redirectError(ProcessBuilder.Redirect.DISCARD);
            builder.environment().keySet().removeIf(k -> !Set.of("PATH","SYSTEMROOT","TEMP","TMP","WINDIR").contains(k.toUpperCase(Locale.ROOT)));
            process = builder.start();
            Process child = process;
            try (var tasks = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
                var result = tasks.submit(() -> {
                    try (var input = child.getOutputStream()) { input.write(image); }
                    try (var output = child.getInputStream()) {
                        return new String(output.readNBytes(50000), StandardCharsets.UTF_8);
                    }
                });
                try {
                    if (process.waitFor(12, TimeUnit.SECONDS) && process.exitValue()==0) return parse(result.get());
                } finally {
                    if (process.isAlive()) process.destroyForcibly();
                }
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } catch (IOException | RuntimeException | java.util.concurrent.ExecutionException unavailable) {
            return NidScanner.Fields.EMPTY;
        } finally {
            if (process != null && process.isAlive()) process.destroyForcibly();
            slot.release();
        }
        return NidScanner.Fields.EMPTY;
    }

    private static String field(String text, String label) {
        var matcher = Pattern.compile("(?imu)^\\h*(?:" + label + ")\\h*[:#.-]?\\h+([^\\r\\n]{1,160})$").matcher(text);
        if (!matcher.find()) return "";
        String value = matcher.group(1).strip();
        return matcher.find() ? "" : value;
    }

    static NidScanner.Fields parse(String raw) {
        StringBuilder digits = new StringBuilder();
        raw.codePoints().forEach(c -> digits.appendCodePoint(Character.isDigit(c) ? '0'+Character.digit(c,10) : c));
        String text = digits.toString().replaceAll("[:\u0983#]\\h*", ": ");
        String nid = NidScanner.normalizeNumber(field(text,
                "(?:NID|ID|National ID)(?:\\h*(?:Number|No\\.?))?|\u0986\u0987\u09a1\u09bf \u09a8\u0982").replace(".",""));
        if (!nid.matches("[0-9]{10}|[0-9]{13}|[0-9]{17}")) nid="";
        String dob = field(text,"Date of Birth|DOB|\u099c\u09a8\u09cd\u09ae \u09a4\u09be\u09b0\u09bf\u0996");
        String date = "";
        for (String pattern : List.of("uuuu-MM-dd","d/M/uuuu","d-M-uuuu","d MMM uuuu","d MMMM uuuu")) {
            try {
                var format = new DateTimeFormatterBuilder().parseCaseInsensitive().appendPattern(pattern)
                        .toFormatter(Locale.ENGLISH).withResolverStyle(ResolverStyle.STRICT);
                date = LocalDate.parse(dob, format).toString();
                break;
            } catch (java.time.format.DateTimeParseException ignored) {}
        }
        String name = field(text,"Name|Full Name");
        return new NidScanner.Fields(name.isBlank() ? field(text,"\u09a8\u09be\u09ae") : name,date,nid,
                field(text,"(?:Staff|Employee|Badge)(?: ID| Number| No)?|\u09ac\u09cd\u09af\u09be\u099c"),
                field(text,"Service(?: Type)?|Department|\u09ac\u09bf\u09ad\u09be\u0997"),
                field(text,"Branch(?: Name)?|Station|\u09b6\u09be\u0996\u09be"));
    }
}
