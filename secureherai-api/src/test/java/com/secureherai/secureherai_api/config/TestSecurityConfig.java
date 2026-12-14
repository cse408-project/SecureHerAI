package com.secureherai.secureherai_api.config;

import com.secureherai.secureherai_api.service.JwtService;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.web.SecurityFilterChain;

import static org.mockito.Mockito.mock;

@TestConfiguration
@EnableWebSecurity
public class TestSecurityConfig {

    @Bean
    public com.secureherai.secureherai_api.security.SessionAccess sessionAccess() {
        return mock(com.secureherai.secureherai_api.security.SessionAccess.class);
    }

    @Bean
    public com.secureherai.secureherai_api.repository.UserRepository userRepository() {
        return mock(com.secureherai.secureherai_api.repository.UserRepository.class);
    }

    @Bean
    @Primary
    public SecurityFilterChain testSecurityFilterChain(HttpSecurity http) throws Exception {
        http
            .csrf(csrf -> csrf.disable())
            .authorizeHttpRequests(auth -> auth
                .anyRequest().permitAll()
            );
        
        return http.build();
    }

    @Bean
    @Primary
    public JwtService jwtService() {
        return mock(JwtService.class);
    }
}
