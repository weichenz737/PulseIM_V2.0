package com.pulse.api.controller;

import com.pulse.api.security.AuthContext;
import com.pulse.api.service.WalletService;
import com.pulse.api.service.WalletOperationsService;
import com.pulse.api.service.WalletRechargeService;
import com.pulse.common.result.R;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/wallet")
@RequiredArgsConstructor
public class WalletController {
    private final WalletService walletService;
    private final WalletOperationsService operations;
    private final WalletRechargeService recharge;

    @GetMapping("/recharge-methods")
    public R<List<Map<String,Object>>> rechargeMethods() { return R.ok(recharge.methods(false)); }

    @GetMapping("/recharge-methods/{id}/image")
    public ResponseEntity<byte[]> rechargeMethodImage(@PathVariable long id) {
        return rechargePicture(recharge.methodPicture(id, false));
    }

    @GetMapping("/recharges")
    public R<Map<String,Object>> recharges(@RequestParam(required=false) String status,
            @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size) {
        return R.ok(recharge.list(AuthContext.currentUserId(), status, null, null, null, null, page, size));
    }

    @PostMapping(value="/recharges", consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    public R<Map<String,Object>> submitRecharge(@RequestParam long methodId, @RequestParam long amount,
            @RequestParam UUID clientRequestId, @RequestParam MultipartFile proof) throws java.io.IOException {
        return R.ok(recharge.submit(AuthContext.currentUserId(), methodId, amount, clientRequestId, proof));
    }

    @GetMapping("/recharges/{id}")
    public R<Map<String,Object>> rechargeDetail(@PathVariable long id) {
        return R.ok(recharge.detail(AuthContext.currentUserId(), id));
    }

    @GetMapping("/recharges/{id}/proof")
    public ResponseEntity<byte[]> rechargeProof(@PathVariable long id) {
        return rechargePicture(recharge.proof(AuthContext.currentUserId(), id));
    }

    static ResponseEntity<byte[]> rechargePicture(WalletRechargeService.Picture picture) {
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(picture.contentType()))
                .header("Cache-Control", "no-store").header("X-Content-Type-Options", "nosniff").body(picture.bytes());
    }

    @GetMapping public R<Map<String,Object>> summary() { return R.ok(walletService.summary(AuthContext.currentUserId())); }
    @GetMapping("/operations-summary")
    public R<Map<String,Object>> operationsSummary() {
        return R.ok(Map.of("frozenBalance", operations.frozenBalance(AuthContext.currentUserId())));
    }
    @GetMapping("/receive/{userId}")
    public R<Map<String,Object>> recipient(@PathVariable long userId) { return R.ok(operations.recipient(userId)); }
    @GetMapping("/receive-session")
    public ResponseEntity<R<Map<String,Object>>> receiveSession() {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(R.ok(operations.beginReceiveSession(AuthContext.currentUserId())));
    }
    @GetMapping("/receive-payments")
    public ResponseEntity<R<Map<String,Object>>> receivePayments(@RequestParam long afterId) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(R.ok(operations.receivePayments(AuthContext.currentUserId(), afterId)));
    }
    @PostMapping("/qr-transfers")
    public R<Map<String,Object>> qrTransfer(@RequestBody Map<String,Object> body) {
        return R.ok(operations.qrTransfer(AuthContext.currentUserId(), lng(body,"receiverId"),
                lng(body,"amount"), str(body,"remark"), str(body,"paymentPassword"), requestId(body)));
    }
    @GetMapping("/withdrawals")
    public R<List<Map<String,Object>>> withdrawals() { return R.ok(operations.myWithdrawals(AuthContext.currentUserId())); }
    @GetMapping("/withdrawal-accounts")
    public R<List<Map<String,Object>>> withdrawalAccounts() {
        return R.ok(operations.withdrawalAccounts(AuthContext.currentUserId()));
    }
    @PostMapping(value="/withdrawal-accounts/{channel}", consumes="multipart/form-data")
    public R<Void> saveWithdrawalAccount(@PathVariable String channel, @RequestParam String accountName,
            @RequestParam(required=false) String cardNumber, @RequestParam(required=false) MultipartFile receiptImage) throws java.io.IOException {
        operations.saveWithdrawalAccount(AuthContext.currentUserId(), channel, accountName, cardNumber,
                receiptImage == null ? null : receiptImage.getBytes(), receiptImage == null ? null : receiptImage.getContentType());
        return R.ok();
    }
    @GetMapping("/withdrawal-accounts/{channel}/receipt-image")
    public ResponseEntity<byte[]> accountReceipt(@PathVariable String channel) {
        Map<String,Object> row = operations.accountReceipt(AuthContext.currentUserId(), channel);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType((String) row.get("receipt_content_type")))
                .header("Cache-Control", "no-store").body((byte[]) row.get("receipt_image"));
    }
    @PostMapping("/withdrawals/from-account")
    public R<Map<String,Object>> withdrawalFromAccount(@RequestBody Map<String,Object> body) {
        return R.ok(operations.requestWithdrawalFromAccount(AuthContext.currentUserId(), lng(body,"amount"),
                str(body,"channel"), str(body,"paymentPassword"), requestId(body)));
    }
    @PostMapping(value="/withdrawals", consumes="multipart/form-data")
    public R<Map<String,Object>> withdrawal(@RequestParam long amount, @RequestParam String channel,
            @RequestParam String accountName, @RequestParam(required=false) String cardNumber,
            @RequestParam(required=false) MultipartFile receiptImage, @RequestParam String paymentPassword, @RequestParam UUID clientRequestId) throws java.io.IOException {
        return R.ok(operations.requestWithdrawal(AuthContext.currentUserId(), amount, channel, accountName,
                cardNumber, receiptImage == null ? null : receiptImage.getBytes(),
                receiptImage == null ? null : receiptImage.getContentType(), paymentPassword, clientRequestId));
    }
    @GetMapping("/config")
    public R<Map<String, Object>> config() {
        return R.ok(walletService.amountConfig());
    }
    @PutMapping("/payment-password")
    public R<Void> paymentPassword(@RequestBody Map<String,Object> body) {
        walletService.setPaymentPassword(AuthContext.currentUserId(), str(body,"password"), str(body,"oldPassword"));
        return R.ok();
    }
    @PostMapping("/payment-password/reset")
    public R<Void> resetPaymentPassword(@RequestBody Map<String,Object> body) {
        walletService.resetPaymentPasswordBySms(
                AuthContext.currentUserId(), str(body,"code"), str(body,"password"));
        return R.ok();
    }
    @GetMapping("/transactions")
    public R<List<Map<String,Object>>> transactions(@RequestParam(required=false) String type,
            @RequestParam(required=false) String direction,
            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE_TIME) OffsetDateTime from,
            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE_TIME) OffsetDateTime to,
            @RequestParam(defaultValue="1") int page,
            @RequestParam(defaultValue="500") int size) {
        return R.ok(walletService.transactions(AuthContext.currentUserId(), type, direction, from, to, page, size));
    }
    @GetMapping("/transactions/{id}")
    public R<Map<String,Object>> transactionDetail(@PathVariable Long id) {
        return R.ok(walletService.transactionDetail(AuthContext.currentUserId(), id));
    }
    @PostMapping("/red-packets")
    public R<Map<String,Object>> redPacket(@RequestBody Map<String,Object> b) {
        return R.ok(walletService.sendRedPacket(AuthContext.currentUserId(), lng(b,"conversationId"), str(b,"packetType"),
                nullableLong(b.get("targetUserId")), lng(b,"totalAmount"), integer(b,"count",1),
                str(b,"greeting"), str(b,"paymentPassword")));
    }
    @PostMapping("/red-packets/{no}/receive")
    public R<Map<String,Object>> receive(@PathVariable String no) {
        return R.ok(walletService.receiveRedPacket(AuthContext.currentUserId(), no));
    }
    @GetMapping("/red-packets/{no}")
    public R<Map<String,Object>> detail(@PathVariable String no) {
        return R.ok(walletService.redPacketDetail(AuthContext.currentUserId(), no));
    }
    @PostMapping("/transfers")
    public R<Map<String,Object>> transfer(@RequestBody Map<String,Object> b) {
        return R.ok(walletService.transfer(AuthContext.currentUserId(), lng(b,"conversationId"),
                lng(b,"receiverId"), lng(b,"amount"), str(b,"remark"), str(b,"paymentPassword")));
    }
    @PostMapping("/transfers/{no}/receive")
    public R<Map<String,Object>> receiveTransfer(@PathVariable String no) {
        return R.ok(walletService.receiveTransfer(AuthContext.currentUserId(), no));
    }
    @GetMapping("/transfers/{no}")
    public R<Map<String,Object>> transferDetail(@PathVariable String no) {
        return R.ok(walletService.transferDetail(AuthContext.currentUserId(), no));
    }
    private static String str(Map<String,Object> b,String k){ return b.get(k)==null ? null : String.valueOf(b.get(k)); }
    private static long lng(Map<String,Object> b,String k){ return Long.parseLong(String.valueOf(b.get(k))); }
    private static int integer(Map<String,Object>b,String k,int d){ return b.get(k)==null?d:Integer.parseInt(String.valueOf(b.get(k))); }
    private static Long nullableLong(Object v){ return v==null||String.valueOf(v).isBlank()?null:Long.valueOf(String.valueOf(v)); }
    private UUID requestId(Map<String,Object> body) {
        try { return UUID.fromString(str(body,"clientRequestId")); }
        catch(Exception e) { throw new com.pulse.common.exception.BizException("缺少有效交易请求号，请刷新后重试"); }
    }

}
