package com.pulse.api.config;

import lombok.RequiredArgsConstructor;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
@Order(2)
@RequiredArgsConstructor
public class ShipmentSchemaMigrator implements ApplicationRunner {
    private final JdbcTemplate jdbc;

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        jdbc.execute("SELECT pg_advisory_xact_lock(7041155020)");
        jdbc.execute("""
                CREATE TABLE IF NOT EXISTS shipment_post (
                    id BIGSERIAL PRIMARY KEY,
                    admin_id BIGINT REFERENCES sys_admin(id) ON DELETE SET NULL,
                    content TEXT NOT NULL DEFAULT '',
                    published BOOLEAN NOT NULL DEFAULT TRUE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )
                """);
        jdbc.execute("""
                CREATE TABLE IF NOT EXISTS shipment_media (
                    post_id BIGINT NOT NULL REFERENCES shipment_post(id) ON DELETE CASCADE,
                    file_id VARCHAR(64) NOT NULL REFERENCES im_file(file_id),
                    sort_order INT NOT NULL,
                    PRIMARY KEY(post_id, file_id), UNIQUE(post_id, sort_order)
                )
                """);
        jdbc.execute("""
                CREATE TABLE IF NOT EXISTS shipment_like (
                    post_id BIGINT NOT NULL REFERENCES shipment_post(id) ON DELETE CASCADE,
                    user_id BIGINT NOT NULL REFERENCES sys_user(id) ON DELETE CASCADE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    PRIMARY KEY(post_id, user_id)
                )
                """);
        jdbc.execute("""
                CREATE TABLE IF NOT EXISTS shipment_comment (
                    id BIGSERIAL PRIMARY KEY,
                    post_id BIGINT NOT NULL REFERENCES shipment_post(id) ON DELETE CASCADE,
                    user_id BIGINT NOT NULL REFERENCES sys_user(id) ON DELETE CASCADE,
                    content VARCHAR(500) NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )
                """);
        jdbc.execute("ALTER TABLE shipment_post ADD COLUMN IF NOT EXISTS publisher VARCHAR(50) NOT NULL DEFAULT '回声出货'");
        jdbc.execute("ALTER TABLE shipment_post ADD COLUMN IF NOT EXISTS publisher_avatar_file_id VARCHAR(64) REFERENCES im_file(file_id)");
        jdbc.execute("ALTER TABLE shipment_post ADD COLUMN IF NOT EXISTS private_comments BOOLEAN NOT NULL DEFAULT FALSE");
        jdbc.execute("CREATE INDEX IF NOT EXISTS idx_shipment_publisher_avatar ON shipment_post(publisher_avatar_file_id)");
        jdbc.execute("CREATE INDEX IF NOT EXISTS idx_shipment_comment_owner ON shipment_comment(post_id, user_id, id)");
        jdbc.execute("CREATE INDEX IF NOT EXISTS idx_shipment_feed ON shipment_post(id DESC) WHERE published");
        jdbc.execute("CREATE INDEX IF NOT EXISTS idx_shipment_media_file ON shipment_media(file_id)");
        jdbc.execute("CREATE INDEX IF NOT EXISTS idx_shipment_comment_post ON shipment_comment(post_id, id)");
    }
}
