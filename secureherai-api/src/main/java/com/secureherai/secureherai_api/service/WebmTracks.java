package com.secureherai.secureherai_api.service;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;

/** Read bounded EBML metadata only. Never scan compressed frame bytes for codec names. */
final class WebmTracks {
    private record Element(long id, ByteBuffer data) {}

    private static long integer(ByteBuffer input, boolean size) {
        int first = Byte.toUnsignedInt(input.get());
        if (first == 0) throw new IllegalArgumentException();
        int extra = Integer.numberOfLeadingZeros(first) - 24;
        long value = size ? first ^ (128 >> extra) : first;
        for (int i = 0; i < extra; i++) value = (value << 8) | Byte.toUnsignedInt(input.get());
        return size && value == (1L << (7 * (extra + 1))) - 1 ? -1 : value;
    }

    private static Element next(ByteBuffer input) {
        long id = integer(input, false);
        long size = integer(input, true);
        if (size == -1 && id == 0x18538067) size = input.remaining(); // streaming Segment
        if (size < 0 || size > input.remaining()) throw new IllegalArgumentException();
        var data = input.slice(input.position(), (int) size);
        input.position(input.position() + (int) size);
        return new Element(id, data);
    }

    private static ByteBuffer find(ByteBuffer parent, long id) {
        for (int i = 0; i < 256 && parent.hasRemaining(); i++) {
            var element = next(parent);
            if (element.id == id) return element.data;
        }
        return ByteBuffer.allocate(0);
    }

    static String detect(byte[] bytes) {
        var input = ByteBuffer.wrap(bytes);
        if (bytes.length < 4 || input.getInt(0) != 0x1a45dfa3) return null;
        try {
            var header = next(input);
            if (!find(header.data, 0x4282).equals(StandardCharsets.US_ASCII.encode("webm"))) return null;
            var tracks = find(find(input, 0x18538067), 0x1654ae6b);
            boolean audio = false;
            for (int i = 0; i < 32 && tracks.hasRemaining(); i++) {
                var entry = next(tracks);
                if (entry.id != 0xae) continue;
                var type = find(entry.data.duplicate(), 0x83);
                var codec = find(entry.data, 0x86);
                if (type.remaining() != 1 || codec.remaining() > 32) continue;
                var name = StandardCharsets.US_ASCII.decode(codec).toString();
                int kind = type.get();
                if (kind == 1 && name.matches("V_(VP8|VP9|AV1)")) return "video/webm";
                if (kind == 2 && name.matches("A_(OPUS|VORBIS)")) audio = true;
            }
            return audio ? "audio/webm" : null;
        } catch (java.nio.BufferUnderflowException | IllegalArgumentException invalid) {
            return null;
        }
    }
}
