package com.pulse.api.support;

import com.pulse.api.entity.MomentPost;
import com.pulse.api.vo.MomentVO;
import com.pulse.common.exception.BizException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Function;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;

class MomentPaginationTest {
    private static final OffsetDateTime TIME = OffsetDateTime.parse("2026-12-02T12:00:00.123456+08:00");
    private List<MomentPost> posts(int count) {
        List<MomentPost> list = new ArrayList<>();
        for (long id = count; id > 0; id--) {
            MomentPost post = new MomentPost(); post.setId(id); post.setCreatedAt(TIME); list.add(post);
        }
        return list;
    }
    private Function<MomentPagination.Cursor, List<MomentPost>> query(List<MomentPost> rows) {
        return cursor -> rows.stream().filter(p -> cursor == null || p.getCreatedAt().isBefore(cursor.createdAt())
                || (p.getCreatedAt().isEqual(cursor.createdAt()) && p.getId() < cursor.id()))
                .limit(MomentPagination.BATCH_SIZE).toList();
    }
    private MomentVO visible(MomentPost p) { return MomentVO.builder().id(p.getId()).build(); }

    @Test void equalTimestampsHaveStableTenTenThreePages() {
        var rows = posts(23); var first = MomentPagination.scan(null, 10, query(rows), this::visible);
        assertThat(first.list()).extracting(MomentVO::getId).containsExactly(23L,22L,21L,20L,19L,18L,17L,16L,15L,14L);
        var second = MomentPagination.scan(first.nextCursor(), 10, query(rows), this::visible);
        var last = MomentPagination.scan(second.nextCursor(), 10, query(rows), this::visible);
        assertThat(second.list()).hasSize(10); assertThat(last.list()).extracting(MomentVO::getId).containsExactly(3L,2L,1L);
        assertThat(last.hasMore()).isFalse(); assertThat(last.nextCursor()).isNull();
    }
    @Test void filteringWholeBatchesDoesNotPrematurelyEndTheFeed() {
        AtomicInteger reads = new AtomicInteger(); var query = query(posts(65));
        var page = MomentPagination.scan(null, 10, cursor -> { reads.incrementAndGet(); return query.apply(cursor); },
                p -> p.getId() <= 15 ? visible(p) : null);
        assertThat(page.list()).extracting(MomentVO::getId).containsExactly(15L,14L,13L,12L,11L,10L,9L,8L,7L,6L);
        assertThat(page.hasMore()).isTrue(); assertThat(reads.get()).isEqualTo(4);
    }
    @Test void insertionAndDeletionDoNotShiftTheNextPage() {
        var rows = posts(25); var first = MomentPagination.scan(null, 10, query(rows), this::visible);
        MomentPost newer = new MomentPost(); newer.setId(26L); newer.setCreatedAt(TIME.plusSeconds(1)); rows.add(0,newer);
        rows.removeIf(p -> p.getId() == 16L || p.getId() == 14L);
        var second = MomentPagination.scan(first.nextCursor(), 10, query(rows), this::visible);
        assertThat(second.list()).extracting(MomentVO::getId).containsExactly(15L,13L,12L,11L,10L,9L,8L,7L,6L,5L);
    }
    @Test void exactPageAndEmptyFeedHaveNoSpuriousContinuation() {
        assertThat(MomentPagination.scan(null,10,query(posts(10)),this::visible).hasMore()).isFalse();
        assertThat(MomentPagination.scan(null,10,query(posts(0)),this::visible).list()).isEmpty();
        assertThat(MomentPagination.scan(null,Integer.MAX_VALUE,query(posts(30)),this::visible).list()).hasSize(10);
    }
    @Test void invalidCursorIsRejectedBeforeAnyQuery() {
        assertThatThrownBy(() -> MomentPagination.scan("bad-cursor",10,c -> {throw new AssertionError();},this::visible))
                .isInstanceOf(BizException.class);
        var cursor = new MomentPagination.Cursor(TIME,123L);
        assertThat(MomentPagination.Cursor.parse(cursor.encode())).isEqualTo(cursor);
    }
}
