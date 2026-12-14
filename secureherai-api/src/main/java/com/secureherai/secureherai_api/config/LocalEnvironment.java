package com.secureherai.secureherai_api.config;

import io.github.cdimascio.dotenv.Dotenv;
import io.github.cdimascio.dotenv.DotenvException;
import org.springframework.boot.EnvironmentPostProcessor;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.context.config.ConfigDataEnvironmentPostProcessor;
import org.springframework.core.Ordered;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.StandardEnvironment;

import java.net.URI;
import java.util.HashMap;
import java.util.Map;

public class LocalEnvironment implements EnvironmentPostProcessor, Ordered {
    private static final String DATASOURCE_URL = "SPRING_DATASOURCE_URL";

    @Override
    public int getOrder() {
        return ConfigDataEnvironmentPostProcessor.ORDER + 1;
    }

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        if (environment.matchesProfiles("local")) {
            Map<String, Object> values = new HashMap<>();
            load(".local/safety.env", values);
            load(".env", values);
            load(".env.local", values);
            values.compute("SPEECH_URL", (key, url) -> url == null || url.toString().isBlank()
                    ? "http://127.0.0.1:8090" : url);
            environment.getPropertySources().addAfter(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME,
                    new MapPropertySource("backendDotenv", values));
        }

        String original = environment.getProperty(DATASOURCE_URL, "");
        String jdbc = jdbcUrl(original);
        if (!jdbc.equals(original)) {
            Map<String, Object> normalized = new HashMap<>();
            normalized.put(DATASOURCE_URL, jdbc);
            if (original.equals(environment.getProperty("spring.datasource.url"))) {
                normalized.put("spring.datasource.url", jdbc);
            }
            environment.getPropertySources().addFirst(new MapPropertySource("normalizedDatabaseUrl", normalized));
        }
    }

    private static void load(String filename, Map<String, Object> values) {
        try {
            Dotenv.configure().filename(filename).ignoreIfMissing().load().entries(Dotenv.Filter.DECLARED_IN_ENV_FILE)
                    .forEach(entry -> values.put(entry.getKey(), entry.getValue()));
        } catch (DotenvException error) {
            throw new IllegalStateException("Could not load the backend " + filename + " file. Use KEY=VALUE entries.");
        }
    }

    static String jdbcUrl(String value) {
        String url = value.strip();
        if (url.isEmpty() || url.startsWith("jdbc:")) return url;
        if (url.startsWith("postgresql://") || url.startsWith("postgres://")) {
            try {
                URI uri = URI.create(url);
                String authority = uri.getRawAuthority();
                if (authority != null && !authority.isBlank()) {
                    String host = authority.substring(authority.lastIndexOf('@') + 1);
                    if (!host.isBlank()) {
                        String options = uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery();
                        return "jdbc:postgresql://" + host + uri.getRawPath() + options;
                    }
                }
            } catch (IllegalArgumentException error) {
                // Report the variable name without including the connection string.
            }
        }
        throw new IllegalArgumentException("Set SPRING_DATASOURCE_URL to a PostgreSQL JDBC URL or a Supabase connection URI.");
    }
}
