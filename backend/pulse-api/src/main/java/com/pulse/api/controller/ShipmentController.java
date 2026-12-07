package com.pulse.api.controller;

import com.pulse.api.security.AuthContext;
import com.pulse.api.service.ShipmentService;
import com.pulse.common.result.R;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/shipments")
@RequiredArgsConstructor
public class ShipmentController {
    private final ShipmentService service;
    public record Comment(String content) {}
    @GetMapping public R<?> feed(@RequestParam(required=false) Long beforeId, @RequestParam(defaultValue="10") int size) { return R.ok(service.feed(AuthContext.currentUserId(), beforeId, size)); }
    @GetMapping("/{id}") public R<?> detail(@PathVariable long id) { return R.ok(service.detail(AuthContext.currentUserId(), id, false)); }
    @PutMapping("/{id}/like") public R<?> like(@PathVariable long id) { return R.ok(service.like(AuthContext.currentUserId(), id, true)); }
    @DeleteMapping("/{id}/like") public R<?> unlike(@PathVariable long id) { return R.ok(service.like(AuthContext.currentUserId(), id, false)); }
    @GetMapping("/{id}/comments") public R<?> comments(@PathVariable long id, @RequestParam(required=false) Long afterId, @RequestParam(defaultValue="10") int size) { return R.ok(service.comments(id, afterId, Math.min(10, size), false, AuthContext.currentUserId())); }
    @PostMapping("/{id}/comments") public R<?> comment(@PathVariable long id, @RequestBody Comment body) { return R.ok(service.comment(AuthContext.currentUserId(), id, body.content())); }
}
