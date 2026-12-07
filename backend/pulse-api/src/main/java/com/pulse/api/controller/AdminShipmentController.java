package com.pulse.api.controller;

import com.pulse.api.security.AuthContext;
import com.pulse.api.service.FileService;
import com.pulse.api.service.ShipmentService;
import com.pulse.common.exception.BizException;
import com.pulse.common.result.R;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/admin/shipments")
@RequiredArgsConstructor
public class AdminShipmentController {
    private final ShipmentService service;
    private final FileService files;
    public record Publication(Boolean published) {}
    @GetMapping public R<?> list(@RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size, @RequestParam(required=false) String keyword, @RequestParam(required=false) Boolean published) { return R.ok(service.adminList(page, size, keyword, published)); }
    @PostMapping public R<?> create(@RequestBody ShipmentService.SavePost body) { return R.ok(service.save(AuthContext.currentUserId(), null, body)); }
    @PutMapping("/{id}") public R<?> update(@PathVariable long id, @RequestBody ShipmentService.SavePost body) { return R.ok(service.save(AuthContext.currentUserId(), id, body)); }
    @PutMapping("/{id}/publication") public R<?> publication(@PathVariable long id, @RequestBody Publication body) { if(body.published()==null) throw new BizException("请选择发布状态"); service.publication(id, body.published()); return R.ok(); }
    @DeleteMapping("/{id}") public R<?> delete(@PathVariable long id) { service.delete(id); return R.ok(); }
    @GetMapping("/{id}/comments") public R<?> comments(@PathVariable long id, @RequestParam(required=false) Long afterId, @RequestParam(defaultValue="50") int size) { return R.ok(service.comments(id, afterId, size, true, AuthContext.currentUserId())); }
    @DeleteMapping("/{id}/comments/{commentId}") public R<?> deleteComment(@PathVariable long id, @PathVariable long commentId) { service.deleteComment(id, commentId); return R.ok(); }
    @PostMapping(value="/media", consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    public R<?> media(@RequestParam("file") MultipartFile file) {
        String type = file.getContentType() == null ? "" : file.getContentType().toLowerCase(java.util.Locale.ROOT);
        if(file.isEmpty() || !(type.startsWith("image/") || type.startsWith("video/"))) throw new BizException("请选择图片或视频");
        if(file.getSize() > 200L*1024*1024) throw new BizException("单个文件不能超过200MB");
        // Keep administrative uploads out of ordinary users' uploader namespace.
        return R.ok(files.uploadChatFile(-AuthContext.currentUserId(), file));
    }
}
