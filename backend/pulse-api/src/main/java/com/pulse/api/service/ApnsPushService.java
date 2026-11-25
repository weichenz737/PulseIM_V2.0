package com.pulse.api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Duration;
import java.util.*;

/** APNs alert delivery runs on the server even when iOS suspends the WebView. */
@Slf4j
@Service
@RequiredArgsConstructor
public class ApnsPushService {
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    @Value("${pulse.apns.enabled:false}") private boolean enabled;
    @Value("${pulse.apns.team-id:}") private String teamId;
    @Value("${pulse.apns.key-id:}") private String keyId;
    @Value("${pulse.apns.private-key-path:}") private String keyPath;
    @Value("${pulse.apns.topic:com.pulse.im}") private String topic;
    private final HttpClient client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_2).connectTimeout(Duration.ofSeconds(8)).build();
    private volatile String cachedJwt;
    private volatile long jwtTime;
    public boolean configured() { return enabled && !teamId.isBlank() && !keyId.isBlank() && !keyPath.isBlank() && Files.isReadable(Path.of(keyPath)); }

    @org.springframework.transaction.annotation.Transactional
    public void register(Long user, String device, Map<String, Object> body) {
        String token = String.valueOf(body.getOrDefault("token", ""));
        if (device == null || !token.matches("[a-fA-F0-9]{64,200}")) throw new com.pulse.common.exception.BizException("推送设备信息无效");
        jdbc.update("DELETE FROM sys_apns_device WHERE token=? AND device_id<>?", token.toLowerCase(Locale.ROOT), device);
        jdbc.update("""
                INSERT INTO sys_apns_device(user_id, device_id, token, sandbox, active, preview, sound)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (device_id) DO UPDATE SET user_id=EXCLUDED.user_id, token=EXCLUDED.token,
                sandbox=EXCLUDED.sandbox, active=EXCLUDED.active, preview=EXCLUDED.preview,
                sound=EXCLUDED.sound,
                last_badge=CASE WHEN sys_apns_device.user_id<>EXCLUDED.user_id THEN -1 ELSE sys_apns_device.last_badge END,
                last_stamp=CASE WHEN sys_apns_device.user_id<>EXCLUDED.user_id THEN '' ELSE sys_apns_device.last_stamp END,
                updated_at=NOW()
                """, user, device, token.toLowerCase(Locale.ROOT), Boolean.TRUE.equals(body.get("sandbox")),
                !Boolean.FALSE.equals(body.get("active")), !Boolean.FALSE.equals(body.get("preview")), !Boolean.FALSE.equals(body.get("sound")));
        java.time.OffsetDateTime localSince = null;
        if (body.get("since") != null && !String.valueOf(body.get("since")).isBlank()) {
            try { localSince=java.time.OffsetDateTime.parse(String.valueOf(body.get("since"))); } catch (Exception ignored) { }
        }
        jdbc.update("UPDATE sys_apns_device SET local_mode=?,local_since=? WHERE user_id=? AND device_id=?",Boolean.TRUE.equals(body.get("localMode")),localSince,user,device);

    }
    public void remove(Long user, String device) { jdbc.update("DELETE FROM sys_apns_device WHERE user_id=? AND device_id=?", user, device); }

    @Scheduled(fixedDelay = 5000, initialDelay = 20000, scheduler = "apnsScheduler")
    public void deliver() {
        if (!configured()) return;
        var devices = jdbc.queryForList("""
                SELECT p.* FROM sys_apns_device p JOIN sys_user_trusted_device d
                ON d.user_id=p.user_id AND d.device_id=p.device_id
                WHERE (NOT p.active OR p.updated_at < NOW() - INTERVAL '90 seconds') AND d.revoked_at IS NULL
                """);
        for (var device : devices) {
            try { deliverTo(device); }
            catch (Exception e) { log.warn("APNs delivery failed for device row {}: {}", device.get("id"), e.getClass().getSimpleName()); }
        }
    }
    private void deliverTo(Map<String, Object> device) throws Exception {
        Long user = ((Number) device.get("user_id")).longValue();
        var rows = jdbc.queryForList("""
                SELECT m.unread_count, m.mute, c.last_msg_time FROM im_conversation_member m
                JOIN im_conversation c ON c.id=m.conversation_id
                WHERE m.user_id=? AND COALESCE(m.hidden,FALSE)=FALSE
                """, user);
        if (Boolean.TRUE.equals(device.get("local_mode"))) {
            Object since=device.get("local_since");
            if (since==null) return;
            rows=jdbc.queryForList("""
                SELECT count(*) AS unread_count,m.mute,max(x.send_time) AS last_msg_time
                FROM im_conversation_member m JOIN im_conversation c ON c.id=m.conversation_id
                JOIN im_message x ON x.conversation_id=m.conversation_id
                WHERE m.user_id=? AND NOT COALESCE(m.hidden,false) AND x.from_user_id<>?
                  AND x.send_time>=? AND (m.last_read_at IS NULL OR x.send_time>m.last_read_at)
                  AND (c.type<>2 OR m.joined_at IS NULL OR x.send_time>=m.joined_at)
                  AND NOT COALESCE(x.recalled,false)
                  AND (x.burn_expires_at IS NULL OR x.burn_expires_at>NOW())
                  AND (x.auto_delete_expires_at IS NULL OR x.auto_delete_expires_at>NOW())
                  AND NOT EXISTS(SELECT 1 FROM im_message_hide h WHERE h.user_id=m.user_id AND h.msg_id=x.msg_id)
                GROUP BY m.conversation_id,m.mute
                """,user,user,since);
        }
        int total = 0;
        String latest = "";
        int alertCount = 0;
        for (var row : rows) {
            int unread = Math.max(0, ((Number) Optional.ofNullable(row.get("unread_count")).orElse(0)).intValue());
            total += unread;
            if (unread > 0 && !Boolean.TRUE.equals(row.get("mute"))) {
                alertCount += unread;
                String stamp = String.valueOf(row.get("last_msg_time"));
                if (stamp.compareTo(latest) > 0) latest = stamp;
            }
        }
        if (total == ((Number) device.get("last_badge")).intValue() && latest.equals(device.get("last_stamp"))) return;
        Map<String, Object> aps = new LinkedHashMap<>();
        aps.put("badge", total);
        boolean alert = alertCount > 0 && !latest.equals(device.get("last_stamp"));
        if (alert) {
            // Never include private message content in the server polling fallback.
            aps.put("alert", Map.of("title", "Pulse", "body", "你收到了新的消息"));
            if (Boolean.TRUE.equals(device.get("sound"))) aps.put("sound", "default");
        }
        String host = Boolean.TRUE.equals(device.get("sandbox")) ? "api.sandbox.push.apple.com" : "api.push.apple.com";
        HttpRequest request = HttpRequest.newBuilder(URI.create("https://" + host + "/3/device/" + device.get("token")))
            .timeout(Duration.ofSeconds(10)).header("authorization", "bearer " + jwt())
            .header("apns-topic", topic).header("apns-push-type", "alert").header("apns-priority", "10")
            .header("apns-collapse-id", "pulse-unread")
            .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("aps", aps)))).build();
        HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() == 200) jdbc.update("UPDATE sys_apns_device SET last_badge=?, last_stamp=? WHERE id=? AND token=?", total, latest, device.get("id"), device.get("token"));
        else if (response.statusCode() == 410 || response.body().contains("BadDeviceToken")) jdbc.update("DELETE FROM sys_apns_device WHERE id=? AND token=?", device.get("id"), device.get("token"));
        else throw new java.io.IOException("APNs HTTP " + response.statusCode());
    }
    private synchronized String jwt() throws Exception {
        long now = System.currentTimeMillis() / 1000;
        if (cachedJwt != null && now - jwtTime < 3000) return cachedJwt;
        Base64.Encoder b64 = Base64.getUrlEncoder().withoutPadding();
        String header = b64.encodeToString(json.writeValueAsBytes(Map.of("alg", "ES256", "kid", keyId)));
        String payload = b64.encodeToString(json.writeValueAsBytes(Map.of("iss", teamId, "iat", now)));
        String input = header + "." + payload;
        String pem = Files.readString(Path.of(keyPath)).replaceAll("-----[^-]+-----", "").replaceAll("\\s", "");
        PrivateKey key = KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(Base64.getDecoder().decode(pem)));
        Signature signature = Signature.getInstance("SHA256withECDSAinP1363Format");
        signature.initSign(key); signature.update(input.getBytes(StandardCharsets.US_ASCII));
        cachedJwt = input + "." + b64.encodeToString(signature.sign()); jwtTime = now;
        return cachedJwt;
    }
}
