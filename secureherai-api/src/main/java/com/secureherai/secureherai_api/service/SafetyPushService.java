package com.secureherai.secureherai_api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.google.auth.oauth2.ServiceAccountCredentials;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import org.bouncycastle.jce.provider.BouncyCastleProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.Security;
import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

@Service
public class SafetyPushService {
    private static final String TITLE = "SecureHerAI";
    private static final String BODY = "You have a safety alert update. Open SecureHerAI to view it.";
    private static final Set<String> WEB_HOSTS = Set.of("fcm.googleapis.com", "updates.push.services.mozilla.com",
            "web.push.apple.com", "wns2-db5p.notify.windows.com");
    private final OkHttpClient http = new OkHttpClient.Builder().callTimeout(Duration.ofSeconds(7))
            .followRedirects(false).followSslRedirects(false).build();
    private final ObjectMapper json;
    private final String credentialsFile;
    private final String publicKey;
    private final String privateKey;
    private final String subject;
    private ServiceAccountCredentials credentials;

    public record BrowserKeys(String p256dh, String auth) {}
    public record BrowserTarget(String endpoint, BrowserKeys keys) {
        public boolean valid() {
            try {
                if (endpoint == null || endpoint.length() > 2000 || keys == null
                        || keys.p256dh() == null || !keys.p256dh().matches("[A-Za-z0-9_-]{87}")
                        || keys.auth() == null || !keys.auth().matches("[A-Za-z0-9_-]{22}")) return false;
                URI uri = URI.create(endpoint);
                if (uri.getHost() == null || !"https".equals(uri.getScheme()) || uri.getUserInfo() != null
                        || uri.getFragment() != null || (uri.getPort() != -1 && uri.getPort() != 443)) return false;
                String host = uri.getHost().toLowerCase(Locale.ROOT);
                return WEB_HOSTS.contains(host) || host.endsWith(".push.apple.com") || host.endsWith(".notify.windows.com");
            } catch (IllegalArgumentException exception) {
                return false;
            }
        }
    }

    public SafetyPushService(ObjectMapper json, @Value("${app.push.fcm-credentials}") String credentialsFile,
            @Value("${app.push.vapid-public-key}") String publicKey, @Value("${app.push.vapid-private-key}") String privateKey,
            @Value("${app.push.vapid-subject}") String subject) {
        this.json = json;
        this.credentialsFile = credentialsFile;
        this.publicKey = publicKey;
        this.privateKey = privateKey;
        this.subject = subject;
        if (webEnabled() && Security.getProvider("BC") == null) Security.addProvider(new BouncyCastleProvider());
    }

    public boolean androidEnabled() { return !credentialsFile.isBlank() && Files.isRegularFile(Path.of(credentialsFile)); }
    public boolean webEnabled() { return !publicKey.isBlank() && !privateKey.isBlank() && !subject.isBlank(); }
    public String publicKey() { return webEnabled() ? publicKey : ""; }

    public int sendAndroid(String token) throws IOException {
        return sendFcm(Map.of("token", token,
                "notification", Map.of("title", TITLE, "body", BODY),
                "android", Map.of("priority", "high", "ttl", "300s", "collapse_key", "secureher-safety",
                        "notification", Map.of("channel_id", "emergency-alerts", "sound", "default", "tag", "secureher-safety")),
                "data", Map.of("screen", "alerts")));
    }

    public int wakeSmsRelay(String token, java.util.UUID alertId) throws IOException {
        return sendFcm(Map.of("token", token,
                "android", Map.of("priority", "high", "ttl", "30s"),
                "data", Map.of("body", json.writeValueAsString(Map.of("smsRelayJob", alertId.toString())))));
    }

    private int sendFcm(Map<String, ?> message) throws IOException {
        var account = fcmAccount();
        account.refreshIfExpired();
        var request = new Request.Builder().url("https://fcm.googleapis.com/v1/projects/" + account.getProjectId() + "/messages:send")
                .header("Authorization", "Bearer " + account.getAccessToken().getTokenValue())
                .post(RequestBody.create(json.writeValueAsBytes(Map.of("message", message)), MediaType.get("application/json"))).build();
        try (var response = http.newCall(request).execute()) {
            return response.code();
        }
    }

    public int sendBrowser(BrowserTarget target) throws Exception {
        if (!target.valid()) return 410;
        var provider = new nl.martijndwars.webpush.PushService(publicKey, privateKey, subject);
        byte[] payload = json.writeValueAsBytes(Map.of("title", TITLE, "body", BODY));
        var message = new nl.martijndwars.webpush.Notification(target.endpoint(), target.keys().p256dh(),
                target.keys().auth(), payload, 300);
        var post = provider.preparePost(message, nl.martijndwars.webpush.Encoding.AES128GCM);
        var request = new Request.Builder().url(post.getURI().toString());
        for (var header : post.getAllHeaders()) request.addHeader(header.getName(), header.getValue());
        try (var content = post.getEntity().getContent()) {
            request.post(RequestBody.create(content.readAllBytes(), MediaType.get("application/octet-stream")));
        }
        try (var response = http.newCall(request.build()).execute()) {
            return response.code();
        }
    }

    private synchronized ServiceAccountCredentials fcmAccount() throws IOException {
        if (credentials != null) return credentials;
        try (InputStream input = Files.newInputStream(Path.of(credentialsFile))) {
            credentials = (ServiceAccountCredentials) ServiceAccountCredentials.fromStream(input)
                    .createScoped(List.of("https://www.googleapis.com/auth/firebase.messaging"));
            return credentials;
        }
    }
}
