package com.pulse.api.controller;

import com.pulse.api.security.AuthContext;
import com.pulse.api.service.LocalMessageSyncService;
import com.pulse.common.result.R;
import java.time.OffsetDateTime;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import org.springframework.format.annotation.DateTimeFormat;

@RestController
@RequestMapping("/api/v1/local-sync")
@RequiredArgsConstructor
public class LocalMessageSyncController {
    private final LocalMessageSyncService sync;
    @PostMapping("/start") public R<LocalMessageSyncService.Start> start() { return R.ok(sync.start()); }
    @GetMapping("/onboarding") public R<LocalMessageSyncService.Onboarding> onboarding() {
        return R.ok(sync.onboarding(AuthContext.currentUserId()));
    }
    @GetMapping public R<LocalMessageSyncService.Batch> batch(@RequestParam(defaultValue="0") long cursor,
        @RequestParam @DateTimeFormat(iso=DateTimeFormat.ISO.DATE_TIME) OffsetDateTime since,
        @RequestParam(defaultValue="100") int limit) {
        return R.ok(sync.batch(AuthContext.currentUserId(),cursor,since,limit));
    }
    @GetMapping("/conversations/{id}") public R<?> conversation(@PathVariable Long id) { return R.ok(sync.metadata(AuthContext.currentUserId(),id)); }
    @GetMapping("/history/{id}") public R<LocalMessageSyncService.History> history(@PathVariable Long id,
        @RequestParam @DateTimeFormat(iso=DateTimeFormat.ISO.DATE_TIME) OffsetDateTime since,
        @RequestParam(required=false) Long before,@RequestParam(defaultValue="30") int limit) {
        return R.ok(sync.history(AuthContext.currentUserId(),id,since,before,limit));
    }
    @GetMapping("/notifications") public R<?> notifications(@RequestParam @DateTimeFormat(iso=DateTimeFormat.ISO.DATE_TIME) OffsetDateTime since) {
        return R.ok(sync.notifications(AuthContext.currentUserId(),since));
    }
}
