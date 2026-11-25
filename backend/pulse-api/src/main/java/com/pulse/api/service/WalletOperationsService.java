package com.pulse.api.service;

import com.pulse.common.exception.BizException;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.ArrayList;

@Service
@RequiredArgsConstructor
public class WalletOperationsService {
    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final WalletAmountConfigService amountConfig;
    private final WalletChangePublisher walletChanges;

    /** The request lock, debit and saved response share the caller's transaction. */
    private Map<String,Object> once(long user, String kind, UUID request, String fingerprint,
                                    java.util.function.Supplier<Map<String,Object>> work) {
        if (request == null) throw new BizException("缺少交易请求号，请刷新后重试");
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,7041155040))", Object.class,
                user+":"+kind+":"+request);
        var existing=jdbc.queryForList("SELECT fingerprint,result FROM wallet_operation_request WHERE user_id=? AND kind=? AND request_id=?",user,kind,request);
        if (!existing.isEmpty()) {
            if (!fingerprint.equals(existing.get(0).get("fingerprint"))) throw new BizException("请求号已用于其他交易，请重新确认");
            try { return new com.fasterxml.jackson.databind.ObjectMapper().readValue((String)existing.get(0).get("result"),new com.fasterxml.jackson.core.type.TypeReference<Map<String,Object>>() {}); }
            catch(java.io.IOException e) { throw new IllegalStateException(e); }
        }
        Map<String,Object> result=work.get();
        try {
            jdbc.update("INSERT INTO wallet_operation_request(user_id,kind,request_id,fingerprint,result) VALUES(?,?,?,?,?)",user,kind,request,fingerprint,new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(result));
        } catch(com.fasterxml.jackson.core.JsonProcessingException e) { throw new IllegalStateException(e); }
        return result;
    }
    private String fingerprint(Object... fields) {
        try {
            byte[] data=new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsBytes(fields);
            return java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(data));
        } catch(Exception e) { throw new IllegalStateException(e); }
    }
    @Transactional
    public Map<String,Object> qrTransfer(long from,long to,long amount,String remark,String password,UUID request) {
        return once(from,"QR_TRANSFER",request,fingerprint(to,amount,trim(remark,128)),()->qrTransfer(from,to,amount,remark,password));
    }
    @Transactional
    public Map<String,Object> requestWithdrawalFromAccount(long user,long amount,String channel,String password,UUID request) {
        jdbc.queryForObject("SELECT id FROM sys_user WHERE id=? FOR UPDATE",Long.class,user);
        String method=accountChannel(channel);
        var account=jdbc.queryForList("SELECT account_name,card_number,receipt_image,receipt_content_type FROM wallet_withdrawal_account WHERE user_id=? AND channel=? FOR SHARE",user,method);
        if(account.isEmpty()) throw new BizException("请先填写收款信息");
        var row=account.get(0);
        return once(user,"WITHDRAWAL",request,fingerprint(amount,method,row.get("account_name"),row.get("card_number"),row.get("receipt_image"),row.get("receipt_content_type")),()->requestWithdrawalFromAccount(user,amount,channel,password));
    }
    @Transactional
    public Map<String,Object> requestWithdrawal(long user,long amount,String channel,String name,String card,byte[] image,String type,String password,UUID request) {
        return once(user,"WITHDRAWAL",request,fingerprint(amount,accountChannel(channel),name,card,image,type),()->requestWithdrawal(user,amount,channel,name,card,image,type,password));
    }

    public Map<String, Object> recipient(long receiverId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id,nickname,pulse_id FROM sys_user WHERE id=?", receiverId);
        if (rows.isEmpty()) throw new BizException("收款用户不存在");
        return rows.get(0);
    }

    @Transactional
    public Map<String, Object> qrTransfer(long senderId, long receiverId, long amount, String remark, String password) {
        if (senderId == receiverId) throw new BizException("不能向自己转账");
        long limit = amountConfig.getLimits().transferMaxCents();
        if (amount <= 0 || amount > limit) throw new BizException("转账金额超出允许范围");
        List<Map<String, Object>> users = jdbc.queryForList(
                "SELECT id,wallet_balance,payment_password_hash FROM sys_user WHERE id IN (?,?) ORDER BY id FOR UPDATE",
                senderId, receiverId);
        if (users.size() != 2) throw new BizException("收款用户不存在");
        Map<String, Object> sender = users.stream().filter(row -> ((Number) row.get("id")).longValue() == senderId)
                .findFirst().orElseThrow(() -> new BizException("付款用户不存在"));
        String hash = (String) sender.get("payment_password_hash");
        if (!StringUtils.hasText(hash)) throw new BizException("请先设置支付密码");
        if (!passwordEncoder.matches(password == null ? "" : password, hash)) throw new BizException("支付密码错误");
        if (((Number) sender.get("wallet_balance")).longValue() < amount) throw new BizException("钱包余额不足");
        String no = tradeNo("QR");
        jdbc.update("UPDATE sys_user SET wallet_balance=wallet_balance-? WHERE id=?", amount, senderId);
        jdbc.update("UPDATE sys_user SET wallet_balance=wallet_balance+? WHERE id=?", amount, receiverId);
        addTransaction(no, senderId, "OUT", "TRANSFER", amount, receiverId, trim(remark, 128), "QR_TRANSFER");
        addTransaction(no, receiverId, "IN", "TRANSFER", amount, senderId, "收款码收款", "QR_TRANSFER");
        walletChanges.changed(senderId, receiverId);
        return Map.of("tradeNo", no, "amount", amount, "receiverId", receiverId);
    }

    @Transactional
    public Map<String, Object> beginReceiveSession(long userId) {
        // QR payments acquire this same receiver lock BEFORE inserting ledger
        // rows. The boundary therefore cannot skip a lower-id uncommitted payment.
        if (jdbc.queryForList("SELECT id FROM sys_user WHERE id=? FOR UPDATE", userId).isEmpty())
            throw new BizException("用户不存在");
        Long cursor = jdbc.queryForObject("SELECT COALESCE(MAX(id),0) FROM wallet_transaction WHERE user_id=? AND source='QR_TRANSFER' AND direction='IN'", Long.class, userId);
        return Map.of("cursor", String.valueOf(cursor));
    }

    public Map<String, Object> receivePayments(long userId, long afterId) {
        if (afterId < 0) throw new BizException("收款查询游标不正确");
        List<Map<String, Object>> found = jdbc.queryForList("""
                SELECT t.id::text AS id,t.trade_no,t.amount,t.created_at,
                       t.counterparty_user_id::text AS payer_id,u.pulse_id AS payer_pulse_id,u.avatar_url AS payer_avatar,
                       COALESCE(NULLIF(TRIM(fr.remark),''),NULLIF(TRIM(u.nickname),''),'已注销用户') AS payer_name
                FROM wallet_transaction t
                LEFT JOIN sys_user u ON u.id=t.counterparty_user_id
                LEFT JOIN im_friend fr ON fr.user_id=t.user_id AND fr.friend_id=t.counterparty_user_id
                WHERE t.user_id=? AND t.source='QR_TRANSFER' AND t.direction='IN' AND t.id>?
                ORDER BY t.id ASC LIMIT 101
                """, userId, afterId);
        boolean more = found.size() > 100;
        List<Map<String, Object>> items = more ? new ArrayList<>(found.subList(0, 100)) : found;
        String cursor = items.isEmpty() ? String.valueOf(afterId) : String.valueOf(items.get(items.size()-1).get("id"));
        return Map.of("items", items, "cursor", cursor, "hasMore", more);
    }

    public List<Map<String, Object>> myWithdrawals(long userId) {
        return jdbc.queryForList("""
                SELECT id,request_no,amount,channel,account_name,
                       CASE WHEN card_number IS NULL THEN NULL ELSE RIGHT(card_number,4) END card_last4,
                       status,rejection_reason,created_at,processed_at
                FROM wallet_withdrawal WHERE user_id=? ORDER BY created_at DESC LIMIT 100
                """, userId);
    }

    public long frozenBalance(long userId) {
        Long total = jdbc.queryForObject(
                "SELECT COALESCE(SUM(amount),0) FROM wallet_withdrawal WHERE user_id=? AND status='PENDING'",
                Long.class, userId);
        return total == null ? 0 : total;
    }

    public List<Map<String, Object>> withdrawalAccounts(long userId) {
        return jdbc.queryForList("""
                SELECT channel,account_name,card_number,receipt_image IS NOT NULL AS has_receipt_image,updated_at
                FROM wallet_withdrawal_account WHERE user_id=? ORDER BY channel
                """, userId);
    }

    public Map<String, Object> accountReceipt(long userId, String channel) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT receipt_image,receipt_content_type FROM wallet_withdrawal_account
                WHERE user_id=? AND channel=?
                """, userId, accountChannel(channel));
        if (rows.isEmpty() || rows.get(0).get("receipt_image") == null) throw new BizException("请先填写该提现方式的收款信息");
        return rows.get(0);
    }

    @Transactional
    public void saveWithdrawalAccount(long userId, String channel, String name, String card,
            byte[] image, String contentType) {
        jdbc.queryForObject("SELECT id FROM sys_user WHERE id=? FOR UPDATE", Long.class, userId);
        String method = accountChannel(channel);
        if (!StringUtils.hasText(name) || name.trim().length() > 100) throw new BizException("请填写收款人姓名");
        if ("BANK".equals(method)) {
            card = card == null ? "" : card.replaceAll("\\s", "");
            if (!card.matches("[0-9]{12,32}")) throw new BizException("请填写正确的银行卡号");
            image = null; contentType = null;
        } else {
            card = null;
            if (image == null || image.length == 0) {
                Map<String, Object> previous = accountReceipt(userId, method);
                image = (byte[]) previous.get("receipt_image");
                contentType = (String) previous.get("receipt_content_type");
            }
            if (image.length > 5_000_000 || !validImage(image, contentType))
                throw new BizException("请上传5MB以内的PNG、JPG或WebP收款码图片");
        }
        jdbc.update("""
                INSERT INTO wallet_withdrawal_account(user_id,channel,account_name,card_number,receipt_image,receipt_content_type)
                VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,channel) DO UPDATE SET
                account_name=EXCLUDED.account_name,card_number=EXCLUDED.card_number,
                receipt_image=EXCLUDED.receipt_image,receipt_content_type=EXCLUDED.receipt_content_type,updated_at=NOW()
                """, userId, method, name.trim(), card, image, contentType);
    }

    @Transactional
    public Map<String, Object> requestWithdrawalFromAccount(long userId, long amount, String channel, String password) {
        jdbc.queryForObject("SELECT id FROM sys_user WHERE id=? FOR UPDATE", Long.class, userId);
        String method = accountChannel(channel);
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT account_name,card_number,receipt_image,receipt_content_type FROM wallet_withdrawal_account
                WHERE user_id=? AND channel=? FOR SHARE
                """, userId, method);
        if (rows.isEmpty()) throw new BizException("请先到支付安全中填写该提现方式的收款信息");
        Map<String, Object> account = rows.get(0);
        return requestWithdrawal(userId, amount, method, (String) account.get("account_name"),
                (String) account.get("card_number"), (byte[]) account.get("receipt_image"),
                (String) account.get("receipt_content_type"), password);
    }

    private static String accountChannel(String channel) {
        String value = channel == null ? "" : channel.trim().toUpperCase(java.util.Locale.ROOT);
        if (!List.of("ALIPAY", "WECHAT", "BANK").contains(value)) throw new BizException("提现方式不正确");
        return value;
    }

    @Transactional
    public Map<String, Object> requestWithdrawal(long userId, long amount, String channel,
            String accountName, String cardNumber, byte[] image, String contentType, String password) {
        if (amount <= 0) throw new BizException("提现金额必须大于0");
        if (!StringUtils.hasText(accountName) || accountName.trim().length() > 100) throw new BizException("请填写收款人姓名");
        String method = channel == null ? "" : channel.trim().toUpperCase();
        if (!List.of("ALIPAY", "WECHAT", "BANK").contains(method)) throw new BizException("提现方式不正确");
        if ("BANK".equals(method)) {
            if (!StringUtils.hasText(cardNumber) || !cardNumber.matches("[0-9 ]{12,40}")) throw new BizException("请填写正确的银行卡号");
            image = null;
            contentType = null;
        } else {
            if (image == null || image.length == 0 || image.length > 5_000_000
                    || !validImage(image, contentType))
                throw new BizException("请上传5MB以内的PNG、JPG或WebP收款码图片");
            cardNumber = null;
        }
        Map<String, Object> user = jdbc.queryForMap(
                "SELECT wallet_balance,payment_password_hash FROM sys_user WHERE id=? FOR UPDATE", userId);
        String hash = (String) user.get("payment_password_hash");
        if (!StringUtils.hasText(hash)) throw new BizException("请先设置支付密码");
        if (!passwordEncoder.matches(password == null ? "" : password, hash)) throw new BizException("支付密码错误");
        if (((Number) user.get("wallet_balance")).longValue() < amount) throw new BizException("钱包余额不足");
        String no = tradeNo("WD");
        jdbc.update("UPDATE sys_user SET wallet_balance=wallet_balance-? WHERE id=?", amount, userId);
        jdbc.update("""
                INSERT INTO wallet_withdrawal(request_no,user_id,amount,channel,account_name,card_number,receipt_image,receipt_content_type)
                VALUES(?,?,?,?,?,?,?,?)
                """, no, userId, amount, method, accountName.trim(), cardNumber, image, contentType);
        return Map.of("requestNo", no, "amount", amount, "status", "PENDING");
    }

    public Map<String, Object> adminWithdrawals(String status, String keyword, int page, int size) {
        int safePage = Math.max(1, page), safeSize = Math.min(100, Math.max(1, size));
        StringBuilder filter = new StringBuilder();
        List<Object> args = new ArrayList<>();
        if (StringUtils.hasText(status)) { filter.append(" AND w.status=?"); args.add(status.trim()); }
        if (StringUtils.hasText(keyword)) {
            filter.append(" AND (w.request_no ILIKE ? OR u.nickname ILIKE ? OR u.pulse_id ILIKE ? OR CAST(w.user_id AS TEXT)=?)");
            String pattern = "%" + keyword.trim() + "%";
            args.add(pattern); args.add(pattern); args.add(pattern); args.add(keyword.trim());
        }
        Long total = jdbc.queryForObject("SELECT COUNT(*) FROM wallet_withdrawal w LEFT JOIN sys_user u ON u.id=w.user_id WHERE 1=1" + filter,
                Long.class, args.toArray());
        List<Object> listArgs = new ArrayList<>(args);
        listArgs.add(safeSize);
        listArgs.add((long) (safePage - 1) * safeSize);
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT w.id,w.request_no,w.user_id,COALESCE(u.nickname,'已注销用户') nickname,w.amount,w.channel,w.account_name,
                       CASE WHEN w.card_number IS NULL THEN NULL ELSE RIGHT(w.card_number,4) END card_last4,
                       w.status,w.rejection_reason,w.transfer_reference,w.operator_id,w.created_at,w.processed_at
                FROM wallet_withdrawal w LEFT JOIN sys_user u ON u.id=w.user_id WHERE 1=1
                """ + filter + " ORDER BY w.created_at DESC,w.id DESC LIMIT ? OFFSET ?", listArgs.toArray());
        return Map.of("list", rows, "total", total == null ? 0 : total, "page", safePage, "size", safeSize);
    }

    public Map<String, Object> adminWithdrawal(long id) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT w.id,w.request_no,w.user_id,COALESCE(u.nickname,'已注销用户') nickname,w.amount,w.channel,w.account_name,w.card_number,
                       w.receipt_image IS NOT NULL has_receipt_image,w.status,w.rejection_reason,
                       w.transfer_reference,w.operator_id,w.created_at,w.processed_at
                FROM wallet_withdrawal w LEFT JOIN sys_user u ON u.id=w.user_id WHERE w.id=?
                """, id);
        if (rows.isEmpty()) throw new BizException("提现申请不存在");
        return rows.get(0);
    }

    public Map<String, Object> withdrawalImage(long id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT receipt_image,receipt_content_type FROM wallet_withdrawal WHERE id=?", id);
        if (rows.isEmpty()) throw new BizException("提现申请不存在");
        Map<String, Object> row = rows.get(0);
        if (row.get("receipt_image") == null) throw new BizException("收款码图片不存在");
        return row;
    }

    @Transactional
    public Map<String, Object> completeWithdrawal(long adminId, long id, String reference) {
        if (!StringUtils.hasText(reference)) throw new BizException("请填写线下转账凭证号");
        Map<String, Object> row = lockWithdrawal(id);
        if (!"PENDING".equals(row.get("status"))) throw new BizException("该申请已处理");
        jdbc.update("UPDATE wallet_withdrawal SET status='COMPLETED',transfer_reference=?,operator_id=?,processed_at=NOW() WHERE id=?",
                trim(reference, 128), adminId, id);
        long userId = ((Number) row.get("user_id")).longValue();
        addTransaction(String.valueOf(row.get("request_no")), userId, "OUT", "WITHDRAWAL",
                ((Number) row.get("amount")).longValue(), null, "提现至" + row.get("channel"));
        return adminWithdrawal(id);
    }

    @Transactional
    public Map<String, Object> rejectWithdrawal(long adminId, long id, String reason) {
        if (!StringUtils.hasText(reason)) throw new BizException("请填写驳回原因");
        Map<String, Object> row = lockWithdrawal(id);
        if (!"PENDING".equals(row.get("status"))) throw new BizException("该申请已处理");
        long userId = ((Number) row.get("user_id")).longValue();
        long amount = ((Number) row.get("amount")).longValue();
        jdbc.update("UPDATE sys_user SET wallet_balance=wallet_balance+? WHERE id=?", amount, userId);
        jdbc.update("UPDATE wallet_withdrawal SET status='REJECTED',rejection_reason=?,operator_id=?,processed_at=NOW() WHERE id=?",
                trim(reason, 256), adminId, id);
        return adminWithdrawal(id);
    }

    private Map<String, Object> lockWithdrawal(long id) {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT * FROM wallet_withdrawal WHERE id=? FOR UPDATE", id);
        if (rows.isEmpty()) throw new BizException("提现申请不存在");
        return rows.get(0);
    }

    private void addTransaction(String no, long userId, String direction, String type, long amount,
            Long counterparty, String remark) {
        addTransaction(no, userId, direction, type, amount, counterparty, remark, null);
    }

    void addTransaction(String no, long userId, String direction, String type, long amount,
            Long counterparty, String remark, String source) {
        jdbc.update("""
                INSERT INTO wallet_transaction(trade_no,user_id,direction,trade_type,amount,balance_after,counterparty_user_id,remark,source,created_at)
                SELECT ?,?,?,?,?,wallet_balance,?,?,?,clock_timestamp() FROM sys_user WHERE id=?
                """, no, userId, direction, type, amount, counterparty, remark, source, userId);
    }

    private static String tradeNo(String prefix) {
        return prefix + UUID.randomUUID().toString().replace("-", "").substring(0, 24).toUpperCase();
    }

    private static String trim(String text, int max) {
        if (text == null) return "";
        String value = text.trim();
        return value.length() > max ? value.substring(0, max) : value;
    }

    static boolean validImage(byte[] image, String contentType) {
        if ("image/png".equals(contentType))
            return image.length >= 8 && (image[0] & 0xff) == 0x89 && image[1] == 0x50
                    && image[2] == 0x4e && image[3] == 0x47;
        if ("image/jpeg".equals(contentType))
            return image.length >= 4 && (image[0] & 0xff) == 0xff && (image[1] & 0xff) == 0xd8;
        if ("image/webp".equals(contentType))
            return image.length >= 12 && image[0] == 'R' && image[1] == 'I'
                    && image[2] == 'F' && image[3] == 'F' && image[8] == 'W'
                    && image[9] == 'E' && image[10] == 'B' && image[11] == 'P';
        return false;
    }
}
