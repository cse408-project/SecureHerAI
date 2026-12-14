package com.secureherai.secureherai_api.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;

@Component
public class JwtAuthFilter extends OncePerRequestFilter {
    private final SessionAccess sessions;

    public JwtAuthFilter(SessionAccess sessions) {
        this.sessions = sessions;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String authorization = request.getHeader("Authorization");
        String jwt = authorization != null && authorization.startsWith("Bearer ") ? authorization.substring(7) : null;
        boolean fromCookie = authorization == null;
        if (fromCookie) jwt = WebSession.token(request);
        var user = sessions.authenticate(jwt);
        if (user.isEmpty()) {
            chain.doFilter(request, response);
            return;
        }
        if (fromCookie && request.getServletPath().startsWith("/api/")
                && !List.of("GET", "HEAD", "OPTIONS").contains(request.getMethod())
                && !"web".equals(request.getHeader(WebSession.CLIENT_HEADER))) {
            response.sendError(HttpServletResponse.SC_FORBIDDEN);
            return;
        }
        var authentication = UsernamePasswordAuthenticationToken.authenticated(
                user.get().getId().toString(), null, user.get().getAuthorities());
        authentication.setDetails(user.get().getAccessVersion());
        SecurityContextHolder.getContext().setAuthentication(authentication);
        if (!fromCookie) {
            chain.doFilter(request, response);
            return;
        }

        String header = "Bearer " + jwt;
        chain.doFilter(new HttpServletRequestWrapper(request) {
            @Override public String getHeader(String name) {
                return "Authorization".equalsIgnoreCase(name) ? header : super.getHeader(name);
            }
            @Override public java.util.Enumeration<String> getHeaders(String name) {
                return "Authorization".equalsIgnoreCase(name) ? Collections.enumeration(List.of(header)) : super.getHeaders(name);
            }
            @Override public java.util.Enumeration<String> getHeaderNames() {
                var names = new LinkedHashSet<>(Collections.list(super.getHeaderNames()));
                names.add("Authorization");
                return Collections.enumeration(names);
            }
        }, response);
    }
}
