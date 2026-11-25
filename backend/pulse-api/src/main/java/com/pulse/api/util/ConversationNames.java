package com.pulse.api.util;
import com.pulse.common.exception.BizException;
public final class ConversationNames {
    private ConversationNames() {}
    public static final int MAX_LENGTH = 12;
    public static String requireName(String raw, String label) {
        String name = raw == null ? "" : raw.trim();
        if (name.isEmpty()) throw new BizException(label + "不能为空");
        if (name.codePointCount(0, name.length()) > MAX_LENGTH) throw new BizException(label + "不能超过12个字");
        return name;
    }
    public static String defaultGroupName(String raw) {
        String name = raw == null || raw.isBlank() ? "新建群聊" : raw.trim();
        return name.codePointCount(0, name.length()) <= MAX_LENGTH ? name
                : name.substring(0, name.offsetByCodePoints(0, MAX_LENGTH - 3)) + "...";
    }
}
