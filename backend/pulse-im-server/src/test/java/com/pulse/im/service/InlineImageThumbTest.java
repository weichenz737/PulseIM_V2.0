package com.pulse.im.service;

import com.pulse.im.codec.JsonImBridge;
import com.pulse.proto.ChatMessage;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class InlineImageThumbTest {
    @Test
    void acceptsBoundedJpegThumbnailAndKeepsFileReferenceSeparate() throws Exception {
        String thumb = "data:image/jpeg;base64,/9j/2Q==";
        var envelope = JsonImBridge.toEnvelope("""
                {"cmd":"SEND_MSG","msgType":1,"fileId":"0123456789abcdef","inlineThumb":"%s"}
                """.formatted(thumb));
        var chat = ChatMessage.parseFrom(envelope.getPayload());
        assertThat(chat.getContent()).isEqualTo("file:0123456789abcdef");
        assertThat(ImMessageService.sanitizeInlineThumb(chat.getInlineImageThumb())).isEqualTo(thumb);
    }

    @Test
    void dropsOversizedAndNonJpegData() {
        assertThat(ImMessageService.sanitizeInlineThumb("data:image/jpeg;base64,/9j/" + "A".repeat(1800))).isEmpty();
        assertThat(ImMessageService.sanitizeInlineThumb("data:image/svg+xml;base64,PHN2Zz4=")).isEmpty();
    }
}
