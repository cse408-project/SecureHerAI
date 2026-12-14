package com.secureherai.secureherai_api.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.UUID;

import static java.nio.charset.StandardCharsets.UTF_8;

@Service
public class EmergencyIdentity {
    private final SecretKeySpec key;
    private final SecureRandom random = new SecureRandom();

    public EmergencyIdentity(@Value("${EMERGENCY_NID_KEY:}") String encoded) {
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(encoded.trim());
        } catch (IllegalArgumentException invalid) {
            bytes = new byte[0];
        }
        key = bytes.length == 32 ? new SecretKeySpec(bytes, "AES") : null;
    }

    public boolean available() { return key != null; }

    public byte[] seal(UUID owner, String value) {
        byte[] nonce = new byte[12];
        random.nextBytes(nonce);
        byte[] protectedValue = transform(owner, Cipher.ENCRYPT_MODE, nonce, value.getBytes(UTF_8));
        return ByteBuffer.allocate(nonce.length + protectedValue.length).put(nonce).put(protectedValue).array();
    }

    public String open(UUID owner, byte[] value) {
        ByteBuffer buffer = ByteBuffer.wrap(value);
        byte[] nonce = new byte[12];
        buffer.get(nonce);
        byte[] ciphertext = new byte[buffer.remaining()];
        buffer.get(ciphertext);
        return new String(transform(owner, Cipher.DECRYPT_MODE, nonce, ciphertext), UTF_8);
    }

    private byte[] transform(UUID owner, int mode, byte[] nonce, byte[] input) {
        if (available()) {
            try {
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(mode, key, new GCMParameterSpec(128, nonce));
                cipher.updateAAD(owner.toString().getBytes(UTF_8));
                return cipher.doFinal(input);
            } catch (GeneralSecurityException failure) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "NID unavailable.");
            }
        }
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "NID storage is unavailable.");
    }
}
