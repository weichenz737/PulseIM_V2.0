package com.pulse.api.config;

import java.nio.charset.StandardCharsets;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
@Order(2)
@RequiredArgsConstructor
public class LocalMessageSyncSchema implements ApplicationRunner {
    private final JdbcTemplate jdbc;
    @Override @Transactional
    public void run(ApplicationArguments args) throws Exception {
        jdbc.execute("SELECT pg_advisory_xact_lock(7041155020)");
        String sql = new ClassPathResource("db/local-message-sync.sql").getContentAsString(StandardCharsets.UTF_8);
        // PostgreSQL JDBC accepts the full migration, including PL/pgSQL function bodies.
        jdbc.execute(sql);
    }
}
