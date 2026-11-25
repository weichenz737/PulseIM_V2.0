package com.pulse.api.service;

import com.pulse.api.config.MinioProperties;
import com.pulse.api.util.AvatarImages;
import io.minio.GetObjectArgs;
import io.minio.MinioClient;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/** Store the rendered portrait, so membership/profile changes never change the founding snapshot. */
@Slf4j
@Service
@Order(2)
@RequiredArgsConstructor
public class GroupAvatarService implements ApplicationRunner {
    private final JdbcTemplate jdbc;
    private final FileService files;
    private final ChatFileStorageService chatFiles;
    private final MinioClient minio;
    private final MinioProperties minioProperties;
    private static final Pattern CHAT_AVATAR = Pattern.compile("/api/v1/files/([^/]+)/(?:download|avatar)/?");

    @Override
    public void run(ApplicationArguments args) {
        long cursor = 0;
        while (true) {
            List<Long> groups = jdbc.queryForList("""
                    SELECT id FROM im_conversation WHERE type = 2 AND id > ?
                    AND COALESCE(TRIM(avatar_url), '') = '' ORDER BY id LIMIT 100
                    """, Long.class, cursor);
            if (groups.isEmpty()) break;
            for (Long id : groups) {
                try { generate(id, foundingMembers(id)); }
                catch (Exception e) { log.warn("Group avatar backfill failed for {}: {}", id, e.toString()); }
            }
            cursor = groups.get(groups.size() - 1);
        }
    }

    private List<Long> foundingMembers(Long groupId) {
        List<Long> ids = jdbc.queryForList("""
                SELECT user_id FROM im_group_member_event
                WHERE conversation_id = ? AND event_type = 'join' AND source IN ('create', 'create_invite')
                GROUP BY user_id ORDER BY MIN(id) LIMIT 9
                """, Long.class, groupId);
        if (!ids.isEmpty()) return ids;
        // Legacy installations may predate membership events. Use earliest surviving membership.
        ids = jdbc.queryForList("""
                SELECT user_id FROM im_conversation_member WHERE conversation_id = ?
                ORDER BY joined_at ASC NULLS LAST, id ASC LIMIT 9
                """, Long.class, groupId);
        if (!ids.isEmpty()) return ids;
        return jdbc.queryForList("SELECT owner_id FROM im_conversation WHERE id = ? AND owner_id IS NOT NULL", Long.class, groupId);
    }

    @Transactional
    public String generate(Long groupId, List<Long> foundingIds) {
        List<BufferedImage> images = new ArrayList<>();
        for (Long userId : foundingIds.stream().distinct().limit(9).toList()) {
            List<String> urls = jdbc.query("SELECT avatar_url FROM sys_user WHERE id = ?",
                    (rs, row) -> rs.getString(1), userId);
            String url = urls.isEmpty() ? null : urls.get(0);
            BufferedImage image = null;
            try { image = readAvatar(url); }
            catch (Exception e) { log.warn("Cannot read founding avatar for user {}: {}", userId, e.toString()); }
            if (image == null) {
                // Same stable FNV assignment as the app, including users missing from legacy records.
                int hash = 0x811c9dc5;
                for (char c : String.valueOf(userId).toCharArray()) hash = (hash ^ c) * 16777619;
                image = decode(AvatarImages.defaultImage("preset-" + (Integer.remainderUnsigned(hash, 9) + 1)));
            }
            images.add(image);
        }
        if (images.isEmpty()) images.add(decode(AvatarImages.defaultImage("default")));
        jdbc.update("""
                INSERT INTO im_group_avatar (conversation_id, image_data) VALUES (?, ?)
                ON CONFLICT (conversation_id) DO NOTHING
                """, groupId, AvatarImages.groupImage(images));
        String url = "/api/v1/auth/avatars/groups/" + groupId;
        // Never replace a manually uploaded avatar, including concurrent edits during startup.
        jdbc.update("""
                UPDATE im_conversation SET avatar_url = ?
                WHERE id = ? AND type = 2 AND COALESCE(TRIM(avatar_url), '') = ''
                """, url, groupId);
        return url;
    }

    public byte[] image(Long groupId) {
        List<byte[]> images = jdbc.query("""
                SELECT a.image_data FROM im_group_avatar a JOIN im_conversation c ON c.id = a.conversation_id
                WHERE a.conversation_id = ? AND c.type = 2
                """, (rs, row) -> rs.getBytes(1), groupId);
        return images.isEmpty() ? null : images.get(0);
    }

    private BufferedImage readAvatar(String url) throws Exception {
        if (url == null || url.isBlank()) return null;
        URI uri = URI.create(url);
        String path = uri.getPath();
        String prefix = "/api/v1/auth/avatars/";
        if (path.startsWith(prefix) && AvatarImages.validDefault(path.substring(prefix.length()))) {
            return decode(AvatarImages.defaultImage(path.substring(prefix.length())));
        }
        var chat = CHAT_AVATAR.matcher(path);
        if (chat.matches()) {
            try (var input = chatFiles.openProfileAvatar(chatFiles.requireProfileAvatar(chat.group(1)))) {
                return ImageIO.read(input);
            }
        }
        if (path.startsWith("/api/v1/files/raw/")) {
            return ImageIO.read(files.resolveAvatarPath(path.substring("/api/v1/files/raw/".length())).toFile());
        }
        // Read configured object storage directly. Never fetch arbitrary user-supplied URLs.
        String base = minioProperties.getPublicBaseUrl();
        if (base != null && url.startsWith(base.replaceAll("/+$", "") + "/avatar/")) {
            String key = uri.getPath().substring(URI.create(base.replaceAll("/+$", "") + "/").getPath().length());
            try (InputStream input = minio.getObject(GetObjectArgs.builder()
                    .bucket(minioProperties.getBucket()).object(key).build())) {
                return ImageIO.read(input);
            }
        }
        return null;
    }

    private static BufferedImage decode(byte[] bytes) {
        try { return ImageIO.read(new ByteArrayInputStream(bytes)); }
        catch (java.io.IOException e) { throw new java.io.UncheckedIOException(e); }
    }
}
