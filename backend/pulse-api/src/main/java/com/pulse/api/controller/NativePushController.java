package com.pulse.api.controller;
import com.pulse.api.security.AuthContext;
import com.pulse.api.service.ApnsPushService;
import com.pulse.common.result.R;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import java.util.Map;
@RestController
@RequestMapping("/api/v1/push")
@RequiredArgsConstructor
public class NativePushController {
    private final ApnsPushService push;
    @GetMapping("/config") public R<Map<String, Object>> config() { return R.ok(Map.of("apnsEnabled", push.configured())); }
    @PutMapping("/device") public R<Void> register(@RequestBody Map<String, Object> body) {
        push.register(AuthContext.currentUserId(), AuthContext.currentDeviceId(), body); return R.ok();
    }
    @DeleteMapping("/device") public R<Void> remove() { push.remove(AuthContext.currentUserId(), AuthContext.currentDeviceId()); return R.ok(); }
}
