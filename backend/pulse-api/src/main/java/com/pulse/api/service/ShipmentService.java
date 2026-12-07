package com.pulse.api.service;

import com.pulse.common.exception.BizException;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
public class ShipmentService {
    private final JdbcTemplate jdbc;
    private final SensitiveWordService sensitiveWords;
    public record SavePost(String content, List<String> mediaFileIds, Boolean published,
                           String publisher, String publisherAvatarFileId, Boolean privateComments) {}

    public Map<String, Object> feed(Long userId, Long beforeId, int size) {
        int limit = Math.max(1, Math.min(size, 10));
        List<Map<String, Object>> rows = posts(userId, "WHERE p.published AND p.id < ?", List.of(beforeId == null ? Long.MAX_VALUE : beforeId), limit + 1, 0);
        boolean hasMore = rows.size() > limit;
        List<Map<String, Object>> list = rows.subList(0, Math.min(limit, rows.size()));
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("list", list);
        result.put("hasMore", hasMore);
        result.put("nextCursor", hasMore ? list.get(list.size() - 1).get("id") : null);
        return result;
    }

    public Map<String, Object> adminList(int page, int size, String keyword, Boolean published) {
        int limit = Math.max(1, Math.min(size, 50));
        int current = Math.max(1, Math.min(page, 100000));
        String where = "WHERE TRUE";
        List<Object> args = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) { where += " AND POSITION(? IN p.content) > 0"; args.add(keyword.trim()); }
        if (published != null) { where += " AND p.published=?"; args.add(published); }
        Long total = jdbc.queryForObject("SELECT COUNT(*) FROM shipment_post p " + where, Long.class, args.toArray());
        return Map.of("list", posts(null, where, args, limit, (current - 1) * limit), "total", total == null ? 0 : total, "page", current, "size", limit);
    }

    private List<Map<String, Object>> posts(Long userId, String where, List<Object> filterArgs, int limit, int offset) {
        List<Object> args = new ArrayList<>();
        long viewer = userId == null ? -1L : userId;
        args.add(viewer); args.add(viewer); args.add(viewer); args.addAll(filterArgs); args.add(limit); args.add(offset);
        List<Map<String, Object>> list = jdbc.query("""
                SELECT p.*, (SELECT COUNT(*) FROM shipment_like l WHERE l.post_id=p.id) AS like_count,
                    (SELECT COUNT(*) FROM shipment_comment c WHERE c.post_id=p.id
                      AND (NOT p.private_comments OR c.user_id=? OR ?=-1)) AS comment_count,
                    EXISTS(SELECT 1 FROM shipment_like l WHERE l.post_id=p.id AND l.user_id=?) AS liked_by_me
                FROM shipment_post p
                """ + where + " ORDER BY p.id DESC LIMIT ? OFFSET ?", (rs, n) -> {
            Map<String, Object> post = new LinkedHashMap<>();
            post.put("id", rs.getString("id")); post.put("content", rs.getString("content"));
            post.put("publisher", rs.getString("publisher")); post.put("published", rs.getBoolean("published"));
            post.put("publisherAvatarFileId", Objects.toString(rs.getString("publisher_avatar_file_id"), ""));
            post.put("privateComments", rs.getBoolean("private_comments"));
            post.put("createdAt", time(rs, "created_at")); post.put("updatedAt", time(rs, "updated_at"));
            post.put("likeCount", rs.getLong("like_count")); post.put("commentCount", rs.getLong("comment_count"));
            post.put("likedByMe", rs.getBoolean("liked_by_me"));
            return post;
        }, args.toArray());
        if (list.isEmpty()) return list;
        String ids = String.join(",", Collections.nCopies(list.size(), "?"));
        Map<String, List<Map<String, Object>>> media = new HashMap<>();
        jdbc.query("SELECT m.post_id, m.file_id, f.content_type FROM shipment_media m JOIN im_file f ON f.file_id=m.file_id WHERE m.post_id IN (" + ids + ") ORDER BY m.sort_order", rs -> {
            Map<String, Object> item = Map.of("fileId", rs.getString("file_id"), "kind", rs.getString("content_type").startsWith("video/") ? "video" : "image");
            media.computeIfAbsent(rs.getString("post_id"), k -> new ArrayList<>()).add(item);
        }, list.stream().map(p -> Long.parseLong((String) p.get("id"))).toArray());
        list.forEach(post -> post.put("media", media.getOrDefault(post.get("id"), List.of())));
        return list;
    }

    public Map<String, Object> detail(Long userId, long id, boolean admin) {
        requirePost(id, admin, false);
        return posts(userId, "WHERE p.id=?", List.of(id), 1, 0).get(0);
    }

    @Transactional
    public Map<String, Object> save(Long adminId, Long id, SavePost body) {
        if (body == null) throw new BizException("请填写出货内容");
        String content = body.content() == null ? "" : body.content().trim();
        List<String> files = body.mediaFileIds() == null ? List.of() : body.mediaFileIds();
        if (content.length() > 5000) throw new BizException("文字不能超过5000字");
        if (files.size() > 9 || files.stream().anyMatch(f -> f == null || f.isBlank()) || new HashSet<>(files).size() != files.size()) throw new BizException("最多选择9个不重复的图片或视频");
        if (content.isEmpty() && files.isEmpty()) throw new BizException("请输入文字或上传图片、视频");
        sensitiveWords.assertCleanText(content);
        if (id != null) requirePost(id, true, true);
        Map<String, Object> existing = id == null ? Map.of() : jdbc.queryForMap("SELECT publisher,publisher_avatar_file_id,private_comments FROM shipment_post WHERE id=?", id);
        String publisher = body.publisher() == null ? Objects.toString(existing.get("publisher"), "回声出货") : body.publisher().trim();
        if (publisher.isEmpty() || publisher.length() > 50) throw new BizException("发布人名称须为1至50字");
        sensitiveWords.assertCleanText(publisher);
        String avatar = body.publisherAvatarFileId() == null ? Objects.toString(existing.get("publisher_avatar_file_id"), "") : body.publisherAvatarFileId().trim();
        if (avatar.length() > 64) throw new BizException("发布头像无效，请重新上传");
        if (!avatar.isEmpty()) {
            Long validAvatar = jdbc.queryForObject("""
                    SELECT COUNT(*) FROM im_file f WHERE f.file_id=? AND f.status='READY' AND f.content_type LIKE 'image/%'
                      AND f.size_bytes<=5242880 AND (f.uploader_id=? OR f.file_id=?)
                    """, Long.class, avatar, -adminId, existing.get("publisher_avatar_file_id"));
            if (validAvatar == null || validAvatar == 0) throw new BizException("发布头像须为不超过5MB的已上传图片");
        }
        boolean privateComments = body.privateComments() == null ? Boolean.TRUE.equals(existing.get("private_comments")) : body.privateComments();
        for (String fileId : files) {
            Long valid = jdbc.queryForObject("""
                    SELECT COUNT(*) FROM im_file f WHERE f.file_id=? AND f.status='READY'
                      AND (f.content_type LIKE 'image/%' OR f.content_type LIKE 'video/%')
                      AND (f.uploader_id=? OR EXISTS(SELECT 1 FROM shipment_media m WHERE m.post_id=? AND m.file_id=f.file_id))
                    """, Long.class, fileId, -adminId, id == null ? -1L : id);
            if (valid == null || valid == 0) throw new BizException("媒体无效，请重新上传");
        }
        boolean published = body.published() == null || body.published();
        if (id == null) id = jdbc.queryForObject("INSERT INTO shipment_post(admin_id,content,published,publisher,publisher_avatar_file_id,private_comments) VALUES(?,?,?,?,?,?) RETURNING id", Long.class, adminId, content, published, publisher, avatar.isEmpty() ? null : avatar, privateComments);
        else jdbc.update("UPDATE shipment_post SET content=?,published=?,publisher=?,publisher_avatar_file_id=?,private_comments=?,updated_at=NOW() WHERE id=?", content, published, publisher, avatar.isEmpty() ? null : avatar, privateComments, id);
        jdbc.update("DELETE FROM shipment_media WHERE post_id=?", id);
        for (int i=0; i<files.size(); i++) jdbc.update("INSERT INTO shipment_media(post_id,file_id,sort_order) VALUES(?,?,?)", id, files.get(i), i);
        return detail(null, id, true);
    }

    @Transactional
    public void publication(long id, boolean published) {
        requirePost(id, true, true);
        jdbc.update("UPDATE shipment_post SET published=?,updated_at=NOW() WHERE id=?", published, id);
    }

    @Transactional
    public void delete(long id) { requirePost(id, true, true); jdbc.update("DELETE FROM shipment_post WHERE id=?", id); }

    @Transactional
    public Map<String, Object> like(Long userId, long id, boolean liked) {
        requirePost(id, false, true);
        if (liked) jdbc.update("INSERT INTO shipment_like(post_id,user_id) VALUES(?,?) ON CONFLICT DO NOTHING", id, userId);
        else jdbc.update("DELETE FROM shipment_like WHERE post_id=? AND user_id=?", id, userId);
        return Map.of("likedByMe", liked, "likeCount", jdbc.queryForObject("SELECT COUNT(*) FROM shipment_like WHERE post_id=?", Long.class, id));
    }

    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Map<String, Object> comments(long postId, Long afterId, int size, boolean admin, Long userId) {
        requirePost(postId, admin, false);
        int limit = Math.max(1, Math.min(size, 50));
        List<Map<String, Object>> rows = jdbc.query("""
                SELECT c.*,u.nickname,u.avatar_url FROM shipment_comment c JOIN sys_user u ON u.id=c.user_id
                JOIN shipment_post p ON p.id=c.post_id
                WHERE c.post_id=? AND c.id>? AND (NOT p.private_comments OR ? OR c.user_id=?) ORDER BY c.id ASC LIMIT ?
                """, (rs, n) -> commentRow(rs), postId, afterId == null ? 0L : afterId, admin, userId, limit + 1);
        boolean hasMore = rows.size() > limit;
        List<Map<String, Object>> list = rows.subList(0, Math.min(limit, rows.size()));
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("list", list); result.put("hasMore", hasMore);
        result.put("nextCursor", hasMore ? list.get(list.size()-1).get("id") : null);
        result.put("privateComments", jdbc.queryForObject("SELECT private_comments FROM shipment_post WHERE id=?", Boolean.class, postId));
        result.put("commentCount", jdbc.queryForObject("SELECT COUNT(*) FROM shipment_comment c JOIN shipment_post p ON p.id=c.post_id WHERE c.post_id=? AND (NOT p.private_comments OR ? OR c.user_id=?)", Long.class, postId, admin, userId));
        return result;
    }

    @Transactional
    public Map<String, Object> comment(Long userId, long postId, String raw) {
        requirePost(postId, false, true);
        String content = raw == null ? "" : raw.trim();
        if (content.isEmpty() || content.length() > 500) throw new BizException("评论须为1至500字");
        sensitiveWords.assertCleanText(content);
        Long id = jdbc.queryForObject("INSERT INTO shipment_comment(post_id,user_id,content) VALUES(?,?,?) RETURNING id", Long.class, postId, userId, content);
        return jdbc.queryForObject("SELECT c.*,u.nickname,u.avatar_url FROM shipment_comment c JOIN sys_user u ON u.id=c.user_id WHERE c.id=?", (rs, n) -> commentRow(rs), id);
    }

    @Transactional
    public void deleteComment(long postId, long commentId) {
        requirePost(postId, true, true);
        if (jdbc.update("DELETE FROM shipment_comment WHERE id=? AND post_id=?", commentId, postId) == 0) throw new BizException("评论不存在");
    }

    private void requirePost(long id, boolean admin, boolean lock) {
        List<Long> found = jdbc.queryForList("SELECT id FROM shipment_post WHERE id=?" + (admin ? "" : " AND published") + (lock ? " FOR UPDATE" : ""), Long.class, id);
        if (found.isEmpty()) throw new BizException(404, "出货内容不存在或已下架");
    }
    private Map<String, Object> commentRow(ResultSet rs) throws SQLException {
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("id", rs.getString("id")); c.put("userId", rs.getString("user_id"));
        c.put("nickname", rs.getString("nickname")); c.put("avatarUrl", rs.getString("avatar_url"));
        c.put("content", rs.getString("content")); c.put("createdAt", time(rs, "created_at"));
        return c;
    }
    private String time(ResultSet rs, String column) throws SQLException { return rs.getObject(column, OffsetDateTime.class).toString(); }
}
