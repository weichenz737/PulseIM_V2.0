package com.pulse.api.controller;

import com.pulse.api.service.AppVersionService;
import com.pulse.common.result.R;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/v1/app-version")
@RequiredArgsConstructor
public class AppVersionController {
    private final AppVersionService service;

    @GetMapping("/latest")
    public ResponseEntity<R<Map<String, Object>>> latest(
            @RequestParam(value = "platform", defaultValue = "") String platform,
            @RequestHeader(value = HttpHeaders.USER_AGENT, defaultValue = "") String userAgent) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(R.ok(service.latest(platform, userAgent)));
    }
}
