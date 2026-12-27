package com.secureherai.secureherai_api.config;

import com.secureherai.secureherai_api.security.ApiAuthenticationEntryPoint;
import com.secureherai.secureherai_api.security.JwtAuthFilter;
import jakarta.servlet.DispatcherType;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.net.URI;
import java.util.List;

@Configuration
public class SecurityConfig {
    @Bean
    SecurityFilterChain filterChain(HttpSecurity http, JwtAuthFilter authFilter,
                                   ApiAuthenticationEntryPoint entryPoint,
                                   @Value("${app.auth.local-otp-enabled:false}") boolean localOtp,
                                   UrlBasedCorsConfigurationSource cors) throws Exception {
        http.cors(config -> config.configurationSource(cors))
                .csrf(config -> config.disable())
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/media/*", "/api/media/*/preview/*").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.HEAD, "/api/media/*").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/trusted-alert/code",
                                "/api/trusted-alert/verify", "/api/trusted-alert/location").permitAll()
                        .requestMatchers("/api/isOk", "/api/auth/logout",
                                "/api/auth/firebase/config", "/api/auth/firebase/session", "/ws/emergency").permitAll()
                        .requestMatchers("/api/auth/login", "/api/auth/register", "/api/auth/verify-login-code",
                                "/api/auth/forgot-password", "/api/auth/reset-password")
                            .access((authentication, context) -> new AuthorizationDecision(localOtp))
                        .requestMatchers("/api/admin/**").hasRole("ADMIN")
                        .requestMatchers("/api/responder/**", "/api/notifications/accept-emergency").hasRole("RESPONDER")
                        .anyRequest().authenticated())
                .exceptionHandling(exceptions -> exceptions.authenticationEntryPoint(entryPoint))
                .addFilterBefore(authFilter, UsernamePasswordAuthenticationFilter.class)
                .httpBasic(config -> config.disable())
                .formLogin(config -> config.disable());
        return http.build();
    }

    @Bean
    UrlBasedCorsConfigurationSource appCors(@Value("${app.frontend.url}") String frontend) {
        var configuration = new CorsConfiguration();
        var uri = URI.create(frontend);
        configuration.setAllowedOrigins(List.of(uri.getScheme() + "://" + uri.getAuthority()));
        configuration.setAllowedMethods(List.of("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("Authorization", "Content-Type", "X-SecureHer-Client", "Range", "If-Range"));
        configuration.setExposedHeaders(List.of("Accept-Ranges", "Content-Range", "ETag"));
        configuration.setAllowCredentials(true);
        var source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", configuration);
        return source;
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }
}
