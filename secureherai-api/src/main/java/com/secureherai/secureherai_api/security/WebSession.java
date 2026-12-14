package com.secureherai.secureherai_api.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.web.util.WebUtils;

import java.time.Duration;

public final class WebSession {
    public static final String COOKIE = "secureher_session";
    public static final String CLIENT_HEADER = "X-SecureHer-Client";

    private WebSession() {}

    public static String token(HttpServletRequest request) {
        var cookie = WebUtils.getCookie(request, COOKIE);
        return cookie == null ? null : cookie.getValue();
    }

    public static void set(HttpServletRequest request, HttpServletResponse response, String token) {
        var cookie = ResponseCookie.from(COOKIE, token)
                .path("/").sameSite("Lax").httpOnly(true).secure(request.isSecure())
                .maxAge(token.isEmpty() ? Duration.ZERO : Duration.ofDays(1)).build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
    }
}
