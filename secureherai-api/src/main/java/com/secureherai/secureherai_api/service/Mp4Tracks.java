package com.secureherai.secureherai_api.service;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Set;

/** Android uses the same ISO container brands for AAC recordings and camera clips. */
final class Mp4Tracks {
    private static final Set<String> BRANDS = Set.of("isom", "iso2", "iso4", "iso5", "iso6",
            "mp41", "mp42", "M4A ", "M4V ", "avc1", "3gp4", "3gp5", "3gp6");
    private final ByteBuffer data;
    private int budget = 8192;
    private boolean audio, video, payload;

    private Mp4Tracks(byte[] bytes) { data = ByteBuffer.wrap(bytes); }

    static String detect(byte[] bytes) {
        if (bytes.length < 16 || ByteBuffer.wrap(bytes).getInt(4) != 0x66747970) return null; // ftyp
        var parser = new Mp4Tracks(bytes);
        if (!BRANDS.contains(parser.code(8)) || !parser.boxes(0, bytes.length, 0) || !parser.payload) return null;
        return parser.video ? "video/mp4" : parser.audio ? "audio/mp4" : null;
    }

    private String code(int at) {
        return new String(data.array(), at, 4, StandardCharsets.ISO_8859_1);
    }

    private boolean boxes(int start, int end, int depth) {
        for (int at = start; at < end;) {
            if (--budget < 0 || end - at < 8) return false;
            long size = Integer.toUnsignedLong(data.getInt(at));
            int header = 8;
            if (size == 1) {
                if (end - at < 16) return false;
                size = data.getLong(at + 8);
                header = 16;
            } else if (size == 0) size = end - at;
            if (size < header || size > end - at) return false;
            int body = at + header, limit = at + (int) size;
            String type = code(at + 4);
            if (at == 0 && size < 16) return false;
            if (depth == 0 && type.equals("mdat") && body < limit) payload = true;
            if ((depth == 0 && type.equals("moov")) || (depth == 1 && type.equals("trak"))
                    || (depth == 2 && type.equals("mdia"))) {
                if (!boxes(body, limit, depth + 1)) return false;
            } else if (depth == 3 && type.equals("hdlr") && limit - body >= 12) {
                String kind = code(body + 8);
                video |= kind.equals("vide");
                audio |= kind.equals("soun");
            }
            at = limit;
        }
        return true;
    }
}
