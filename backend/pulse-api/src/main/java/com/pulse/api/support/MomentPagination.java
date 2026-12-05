package com.pulse.api.support;

import com.pulse.api.entity.MomentPost;
import com.pulse.api.vo.MomentPageVO;
import com.pulse.api.vo.MomentVO;
import com.pulse.common.exception.BizException;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.function.Function;

/** Keyset pagination continues past hidden/broken posts without exposing them. */
public final class MomentPagination {
    public static final int BATCH_SIZE = 20;
    public record Cursor(OffsetDateTime createdAt, long id) {
        public static Cursor parse(String value) {
            if (value == null || value.isBlank()) return null;
            try {
                if (value.length() > 256) throw new IllegalArgumentException();
                String raw = new String(Base64.getUrlDecoder().decode(value), StandardCharsets.UTF_8);
                String[] parts = raw.split("\\|", -1);
                if (parts.length != 2) throw new IllegalArgumentException();
                long id = Long.parseLong(parts[1]);
                if (id <= 0) throw new IllegalArgumentException();
                return new Cursor(OffsetDateTime.parse(parts[0]), id);
            } catch (RuntimeException e) {
                throw new BizException("朋友圈分页参数无效，请下拉刷新");
            }
        }
        public String encode() {
            return Base64.getUrlEncoder().withoutPadding().encodeToString(
                    (createdAt + "|" + id).getBytes(StandardCharsets.UTF_8));
        }
        public static Cursor of(MomentPost post) {
            return new Cursor(post.getCreatedAt(), post.getId());
        }
    }

    public static MomentPageVO scan(String cursor, int requestedLimit,
            Function<Cursor, List<MomentPost>> fetch, Function<MomentPost, MomentVO> visible) {
        int limit = Math.max(1, Math.min(10, requestedLimit));
        Cursor position = Cursor.parse(cursor), lastVisible = null;
        List<MomentVO> list = new ArrayList<>();
        while (true) {
            List<MomentPost> batch = fetch.apply(position);
            if (batch.isEmpty()) return new MomentPageVO(list, null, false);
            for (MomentPost post : batch) {
                MomentVO view = visible.apply(post);
                if (view == null) continue;
                if (list.size() == limit) return new MomentPageVO(list, lastVisible.encode(), true);
                list.add(view);
                lastVisible = Cursor.of(post);
            }
            if (batch.size() < BATCH_SIZE) return new MomentPageVO(list, null, false);
            Cursor next = Cursor.of(batch.get(batch.size() - 1));
            if (next.equals(position)) throw new IllegalStateException("Moment cursor did not advance");
            position = next;
        }
    }

    private MomentPagination() {}
}
