package com.pulse.api.vo;

import java.util.List;

public record MomentPageVO(List<MomentVO> list, String nextCursor, boolean hasMore) {}
