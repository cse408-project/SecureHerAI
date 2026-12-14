package com.secureherai.secureherai_api.config;

import org.junit.jupiter.api.Test;
import org.springframework.boot.SpringApplication;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.env.SystemEnvironmentPropertySource;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;

class LocalEnvironmentTest {
    @Test
    void convertsSupabaseUriWithoutPuttingCredentialsInTheJdbcUrl() {
        String url = LocalEnvironment.jdbcUrl("postgresql://fixture:fixture@pooler.example.test:5432/postgres?sslmode=verify-full");
        assertEquals("jdbc:postgresql://pooler.example.test:5432/postgres?sslmode=verify-full", url);
    }

    @Test
    void normalizesTheDatasourcePropertyWhenSpringBindsAnEnvironmentVariableDirectly() {
        var environment = new StandardEnvironment();
        environment.getPropertySources().addFirst(new SystemEnvironmentPropertySource("testEnv",
                Map.of("SPRING_DATASOURCE_URL", "postgresql://fixture:fixture@pooler.example.test:5432/postgres")));
        new LocalEnvironment().postProcessEnvironment(environment, new SpringApplication(LocalEnvironmentTest.class));
        assertEquals("jdbc:postgresql://pooler.example.test:5432/postgres", environment.getProperty("spring.datasource.url"));
    }
}
