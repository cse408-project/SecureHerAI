package com.secureherai.secureherai_api.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.CannotGetJdbcConnectionException;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

import java.sql.SQLTransientConnectionException;
import java.util.concurrent.atomic.AtomicLong;

@Configuration(proxyBeanMethods = false)
public class ScheduledJobs {
    private static final Logger log = LoggerFactory.getLogger(ScheduledJobs.class);
    private final AtomicLong nextWarning = new AtomicLong();

    // Keep blocking JDBC jobs off the WebSocket broker's heartbeat scheduler.
    @Bean
    ThreadPoolTaskScheduler taskScheduler(@Value("${spring.task.scheduling.pool.size:3}") int threads) {
        var scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(threads);
        scheduler.setThreadNamePrefix("scheduled-job-");
        scheduler.setErrorHandler(this::report);
        return scheduler;
    }

    private void report(Throwable failure) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (cause instanceof CannotGetJdbcConnectionException || cause instanceof SQLTransientConnectionException) {
                long now = System.currentTimeMillis();
                long next = nextWarning.get();
                if (now >= next && nextWarning.compareAndSet(next, now + 30000)) {
                    log.warn("Scheduled work could not obtain a database connection. Check database availability and pool usage. "
                            + "Repeated connection warnings are limited to one per 30 seconds.", failure);
                }
                return;
            }
        }
        log.error("Scheduled task failed", failure);
    }
}
