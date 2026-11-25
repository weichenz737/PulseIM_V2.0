package com.pulse.api.service;

import com.pulse.api.config.MinioProperties;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class GroupAvatarServiceTest {
    @Test
    void snapshotsFirstNineDistinctFoundersAndKeepsExistingSnapshotAndManualAvatar() {
        MemoryJdbc jdbc = new MemoryJdbc();
        GroupAvatarService service = new GroupAvatarService(jdbc, null, null, null, new MinioProperties());
        List<Long> founders = List.of(1L, 2L, 2L, 3L, 4L, 5L, 6L, 7L, 8L, 9L, 10L);
        String url = service.generate(12L, founders);
        assertEquals("/api/v1/auth/avatars/groups/12", url);
        assertEquals(List.of(1L, 2L, 3L, 4L, 5L, 6L, 7L, 8L, 9L), jdbc.readUsers);
        byte[] original = service.image(12L);
        assertNotNull(original);
        jdbc.avatarUrl = "custom-group-avatar";
        service.generate(12L, List.of(20L));
        assertArrayEquals(original, service.image(12L));
        assertEquals("custom-group-avatar", jdbc.avatarUrl);
        assertNull(service.image(999L));
    }

    @Test
    void backfillUsesCreationEventsEvenWhenFoundersHaveLeft() {
        MemoryJdbc jdbc = new MemoryJdbc();
        jdbc.events = List.of(4L, 3L);
        new GroupAvatarService(jdbc, null, null, null, new MinioProperties()).run(null);
        assertEquals(List.of(4L, 3L), jdbc.readUsers);
        assertNotNull(jdbc.image);
        assertFalse(jdbc.readSurvivingMembers);
    }

    @Test
    void legacyBackfillUsesEarliestSurvivingMembersWhenNoCreationEventsExist() {
        MemoryJdbc jdbc = new MemoryJdbc();
        new GroupAvatarService(jdbc, null, null, null, new MinioProperties()).run(null);
        assertTrue(jdbc.readSurvivingMembers);
        assertEquals(List.of(8L, 6L), jdbc.readUsers);
        assertNotNull(jdbc.image);
    }

    private static class MemoryJdbc extends JdbcTemplate {
        byte[] image;
        String avatarUrl;
        List<Long> events = List.of();
        final List<Long> readUsers = new ArrayList<>();
        boolean readSurvivingMembers;

        @Override @SuppressWarnings("unchecked")
        public <T> List<T> query(String sql, RowMapper<T> mapper, Object... args) {
            if (sql.contains("sys_user")) {
                readUsers.add((Long) args[0]);
                return Collections.singletonList(null);
            }
            return image != null && args[0].equals(12L) ? List.of((T) image) : List.of();
        }

        @Override @SuppressWarnings("unchecked")
        public <T> List<T> queryForList(String sql, Class<T> type, Object... args) {
            if (sql.contains("id > ?")) return (List<T>) (((Long) args[0] == 0 && avatarUrl == null) ? List.of(12L) : List.of());
            if (sql.contains("im_group_member_event")) return (List<T>) events;
            if (sql.contains("im_conversation_member")) {
                assertTrue(sql.contains("ORDER BY joined_at ASC NULLS LAST, id ASC LIMIT 9"));
                readSurvivingMembers = true;
                return (List<T>) List.of(8L, 6L);
            }
            throw new AssertionError("Unexpected query: " + sql);
        }

        @Override
        public int update(String sql, Object... args) {
            if (sql.contains("INSERT INTO im_group_avatar")) {
                assertTrue(sql.contains("ON CONFLICT (conversation_id) DO NOTHING"));
                if (image == null) image = (byte[]) args[1];
            } else {
                assertTrue(sql.contains("COALESCE(TRIM(avatar_url), '') = ''"));
                if (avatarUrl == null || avatarUrl.isBlank()) avatarUrl = (String) args[0];
            }
            return 1;
        }
    }
}
