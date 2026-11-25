package com.pulse.im.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pulse.im.session.SessionManager;
import io.netty.channel.embedded.EmbeddedChannel;
import io.netty.handler.codec.http.websocketx.TextWebSocketFrame;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class MessageDeletionPushTest {
    @Test void deletionReachesEveryDeviceAsADeletionEvent() throws Exception {
        var sessions=mock(SessionManager.class);var first=new EmbeddedChannel();var second=new EmbeddedChannel();
        when(sessions.getChannels(2L)).thenReturn(List.of(first,second));
        try {
            new ImPushService(sessions).pushJson("{\"event\":\"message_deleted\",\"toUserId\":2,\"conversationId\":10,\"msgIds\":[\"m1\",\"m2\"]}");
            for(var channel:List.of(first,second)) {
                channel.runPendingTasks();TextWebSocketFrame frame=channel.readOutbound();assertNotNull(frame);
                try {var node=new ObjectMapper().readTree(frame.text());assertEquals("MESSAGE_DELETED",node.path("cmd").asText());assertEquals("10",node.path("conversationId").asText());assertEquals(2,node.path("msgIds").size());assertFalse(node.has("content"));}
                finally {frame.release();}
            }
        }finally {first.finishAndReleaseAll();second.finishAndReleaseAll();}
    }
}
