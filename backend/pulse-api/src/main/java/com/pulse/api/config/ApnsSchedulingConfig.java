package com.pulse.api.config;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
@Configuration
public class ApnsSchedulingConfig {
    // Keep existing expiry/cleanup jobs off the HTTP/2 delivery thread.
    @Bean(name = "taskScheduler")
    public ThreadPoolTaskScheduler taskScheduler() {
        ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("pulse-scheduled-");
        scheduler.setDaemon(true);
        return scheduler;
    }
    @Bean(name = "apnsScheduler")
    public ThreadPoolTaskScheduler apnsScheduler() {
        ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("pulse-apns-");
        scheduler.setDaemon(true);
        return scheduler;
    }
}
