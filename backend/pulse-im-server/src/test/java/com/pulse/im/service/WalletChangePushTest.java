package com.pulse.im.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulse.im.session.SessionManager;
import io.netty.channel.embedded.EmbeddedChannel;
import io.netty.handler.codec.http.websocketx.TextWebSocketFrame;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class WalletChangePushTest {
    @Test void refreshesAllUserDevicesWithoutCreatingAChatMessage() throws Exception {
        SessionManager sessions = mock(SessionManager.class);
        EmbeddedChannel phone = new EmbeddedChannel(), desktop = new EmbeddedChannel();
        when(sessions.getChannels(7L)).thenReturn(List.of(phone, desktop));
        try {
            new ImPushService(sessions).pushJson("{\"event\":\"wallet_changed\",\"toUserId\":7}");
            for (EmbeddedChannel channel : List.of(phone, desktop)) {
                channel.runPendingTasks();
                TextWebSocketFrame frame = channel.readOutbound();
                assertNotNull(frame);
                try {
                    var json = new ObjectMapper().readTree(frame.text());
                    assertEquals("WALLET_CHANGED", json.path("cmd").asText());
                    assertEquals("wallet_changed", json.path("event").asText());
                    assertEquals("7", json.path("toUserId").asText());
                    assertFalse(json.has("conversationId"));
                    assertFalse(json.has("msgId"));
                } finally { frame.release(); }
            }
        } finally { phone.finishAndReleaseAll(); desktop.finishAndReleaseAll(); }
    }
}
