package com.pulse.api.controller;

import com.pulse.common.result.R;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Compatibility response makes older clients discard the retired overlay policy. */
@RestController
public class LegacyClientConfigController {
    @GetMapping("/api/v1/config/chat-watermark")
    public R<Map<String, Boolean>> retiredOverlayPolicy() {
        return R.ok(Map.of("enabled", false));
    }
}
