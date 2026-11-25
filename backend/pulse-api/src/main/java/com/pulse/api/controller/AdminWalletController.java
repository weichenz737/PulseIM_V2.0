package com.pulse.api.controller;

import com.pulse.api.service.WalletService;
import com.pulse.api.service.WalletOperationsService;
import com.pulse.api.service.WalletRechargeService;
import com.pulse.api.security.AuthContext;
import com.pulse.common.result.R;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.multipart.MultipartFile;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/admin/wallet")
@RequiredArgsConstructor
public class AdminWalletController {
    private final WalletService walletService;
    private final WalletOperationsService operations;
    private final WalletRechargeService recharge;

    @GetMapping("/recharge-methods")
    public R<List<Map<String,Object>>> rechargeMethods() { return R.ok(recharge.methods(true)); }

    @PostMapping(value="/recharge-methods/{channel}", consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    public R<Void> saveRechargeMethod(@PathVariable String channel, @RequestParam String accountName,
            @RequestParam(required=false) String accountNumber, @RequestParam boolean enabled,
            @RequestParam(required=false) MultipartFile receiptImage) throws java.io.IOException {
        recharge.saveMethod(channel, accountName, accountNumber, enabled, receiptImage);
        return R.ok();
    }

    @GetMapping("/recharge-methods/{id}/image")
    public ResponseEntity<byte[]> rechargeMethodImage(@PathVariable long id) {
        return WalletController.rechargePicture(recharge.methodPicture(id, true));
    }

    @GetMapping("/recharges")
    public R<Map<String,Object>> recharges(@RequestParam(required=false) String status,
            @RequestParam(required=false) String channel, @RequestParam(required=false) String keyword,
            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE_TIME) OffsetDateTime from,
            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE_TIME) OffsetDateTime to,
            @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size) {
        return R.ok(recharge.list(null, status, channel, keyword, from, to, page, size));
    }

    @GetMapping("/recharges/{id}")
    public R<Map<String,Object>> rechargeDetail(@PathVariable long id) { return R.ok(recharge.detail(null, id)); }

    @GetMapping("/recharges/{id}/proof")
    public ResponseEntity<byte[]> rechargeProof(@PathVariable long id) {
        return WalletController.rechargePicture(recharge.proof(null, id));
    }

    @PostMapping("/recharges/{id}/approve")
    public R<Map<String,Object>> approveRecharge(@PathVariable long id) {
        return R.ok(recharge.review(AuthContext.currentUserId(), id, true, null));
    }

    @PostMapping("/recharges/{id}/reject")
    public R<Map<String,Object>> rejectRecharge(@PathVariable long id, @RequestBody RechargeRejection body) {
        return R.ok(recharge.review(AuthContext.currentUserId(), id, false, body.reason()));
    }

    public record RechargeRejection(String reason) {}

    @GetMapping("/withdrawals")
    public R<Map<String,Object>> withdrawals(@RequestParam(required=false) String status,
            @RequestParam(required=false) String keyword,
            @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size) {
        return R.ok(operations.adminWithdrawals(status, keyword, page, size));
    }
    @GetMapping("/withdrawals/{id}")
    public R<Map<String,Object>> withdrawal(@PathVariable long id) { return R.ok(operations.adminWithdrawal(id)); }
    @GetMapping("/withdrawals/{id}/receipt-image")
    public ResponseEntity<byte[]> withdrawalImage(@PathVariable long id) {
        Map<String,Object> image = operations.withdrawalImage(id);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(String.valueOf(image.get("receipt_content_type"))))
                .header("Cache-Control", "no-store")
                .body((byte[]) image.get("receipt_image"));
    }
    @PostMapping("/withdrawals/{id}/complete")
    public R<Map<String,Object>> completeWithdrawal(@PathVariable long id, @RequestBody Map<String,Object> body) {
        return R.ok(operations.completeWithdrawal(AuthContext.currentUserId(), id,
                String.valueOf(body.getOrDefault("transferReference", ""))));
    }
    @PostMapping("/withdrawals/{id}/reject")
    public R<Map<String,Object>> rejectWithdrawal(@PathVariable long id, @RequestBody Map<String,Object> body) {
        return R.ok(operations.rejectWithdrawal(AuthContext.currentUserId(), id,
                String.valueOf(body.getOrDefault("reason", ""))));
    }

    @GetMapping("/red-packets")
    public R<Map<String, Object>> redPackets(
            @RequestParam(required = false) Integer conversationType,
            @RequestParam(required = false) String packetType,
            @RequestParam(required = false) String keyword,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return R.ok(walletService.adminRedPackets(conversationType, packetType, keyword, page, size));
    }

    @GetMapping("/transfers")
    public R<Map<String, Object>> transfers(
            @RequestParam(required = false) Integer conversationType,
            @RequestParam(required = false) String keyword,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return R.ok(walletService.adminTransfers(conversationType, keyword, page, size));
    }

    @GetMapping("/transactions")
    public R<Map<String, Object>> transactions(
            @RequestParam(required = false) Long userId,
            @RequestParam(required = false) String type,
            @RequestParam(required = false) String direction,
            @RequestParam(required = false) String keyword,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return R.ok(walletService.adminBalanceTransactions(userId, type, direction, keyword, page, size));
    }
}
