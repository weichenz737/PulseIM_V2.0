package com.pulse.api.service;

import com.pulse.common.exception.BizException;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class WalletRechargeService {
    private static final Set<String> CHANNELS = Set.of("ALIPAY", "WECHAT", "BANK");
    private static final Set<String> STATUSES = Set.of("PENDING", "COMPLETED", "REJECTED");
    private static final String METHODS = """
            SELECT DISTINCT ON (channel) id,channel,account_name,account_number,enabled,
                receipt_image IS NOT NULL AS has_image,updated_at
            FROM wallet_recharge_method ORDER BY channel,id DESC
            """;
    private static final String FIELDS = """
            SELECT r.id,r.request_no,r.user_id,r.amount,r.status,r.rejection_reason,
                r.created_at,r.reviewed_at,m.channel,m.account_name,m.account_number,m.id AS method_id
            """;
    private static final String TABLES = """
            FROM wallet_recharge r JOIN wallet_recharge_method m ON m.id=r.method_id
            """;
    private static final String ADMIN_FIELDS = """
            ,r.reviewer_id,r.reviewer_name,u.nickname,u.pulse_id
            """;
    private static final String USER_JOIN = " LEFT JOIN sys_user u ON u.id=r.user_id ";

    private final JdbcTemplate jdbc;
    private final WalletOperationsService operations;
    private final WalletChangePublisher walletChanges;

    public record Picture(byte[] bytes, String contentType) {}

    public List<Map<String, Object>> methods(boolean admin) {
        return jdbc.queryForList("SELECT * FROM (" + METHODS + ") m"
                + (admin ? "" : " WHERE enabled") + " ORDER BY channel");
    }

    @Transactional
    public void saveMethod(String channel, String accountName, String accountNumber, boolean enabled,
                           MultipartFile receiptImage) throws IOException {
        validateChannel(channel);
        String name = text(accountName, 100, "收款人姓名", true);
        String number = text(accountNumber, 128, "收款账号", "BANK".equals(channel));
        if ("BANK".equals(channel)) {
            number = number.replaceAll("\\s+", "");
            if (!number.matches("[0-9]{12,32}")) throw new BizException("请输入有效的银行卡号");
        }
        // Serialize edits to a channel, including the first configuration.
        jdbc.query("SELECT pg_advisory_xact_lock(8241,?)", rs -> {}, channel.hashCode());
        Picture receipt = null;
        if (!"BANK".equals(channel)) {
            receipt = receiptImage != null && !receiptImage.isEmpty()
                    ? readPicture(receiptImage, "收款图片") : latestMethodPicture(channel);
            if (receipt == null) throw new BizException("请上传收款图片");
        }
        jdbc.update("""
                INSERT INTO wallet_recharge_method(channel,account_name,account_number,enabled,receipt_image,receipt_content_type)
                VALUES (?,?,?,?,?,?)
                """, channel, name, number, enabled, receipt == null ? null : receipt.bytes(),
                receipt == null ? null : receipt.contentType());
    }

    private Picture latestMethodPicture(String channel) {
        return jdbc.query("""
                SELECT receipt_image,receipt_content_type FROM wallet_recharge_method
                WHERE channel=? ORDER BY id DESC LIMIT 1
                """, (rs, i) -> new Picture(rs.getBytes(1), rs.getString(2)), channel)
                .stream().filter(image -> image.bytes() != null).findFirst().orElse(null);
    }

    public Picture methodPicture(long id, boolean admin) {
        String sql = """
                SELECT receipt_image,receipt_content_type FROM wallet_recharge_method
                WHERE id=? AND receipt_image IS NOT NULL
                """;
        return picture(sql + (admin ? "" : """
                 AND enabled AND id=(SELECT MAX(latest.id) FROM wallet_recharge_method latest
                                     WHERE latest.channel=wallet_recharge_method.channel)
                """), id);
    }

    @Transactional
    public Map<String, Object> submit(long userId, long methodId, long amount, UUID clientRequestId,
                                      MultipartFile proof) throws IOException {
        if (jdbc.queryForList("SELECT id FROM sys_user WHERE id=? FOR UPDATE",userId).isEmpty()) throw new BizException("用户不存在");
        if (amount <= 0) throw new BizException("请输入大于零的充值金额");
        if (jdbc.queryForList("SELECT id FROM wallet_recharge_method WHERE id=? AND enabled", methodId).isEmpty()) {
            throw new BizException("该收款方式不可用，请返回充值页刷新");
        }
        Picture image = readPicture(proof, "充值凭证");
        String requestNo = "RC" + UUID.randomUUID().toString().replace("-", "").toUpperCase();
        jdbc.update("""
                INSERT INTO wallet_recharge(request_no,client_request_id,user_id,method_id,amount,proof_image,proof_content_type)
                VALUES (?,?,?,?,?,?,?) ON CONFLICT (user_id,client_request_id) DO NOTHING
                """, requestNo, clientRequestId, userId, methodId, amount, image.bytes(), image.contentType());
        var row = jdbc.queryForMap("""
                SELECT id,request_no,method_id,amount FROM wallet_recharge WHERE user_id=? AND client_request_id=?
                """, userId, clientRequestId);
        if (((Number) row.get("amount")).longValue() != amount || ((Number) row.get("method_id")).longValue() != methodId) {
            throw new BizException("该提交已用于另一笔申请，请重新填写");
        }
        return Map.of("id", row.get("id"), "request_no", row.get("request_no"));
    }

    public Map<String, Object> list(Long userId, String status, String channel, String keyword,
                                   OffsetDateTime from, OffsetDateTime to, int page, int size) {
        boolean admin = userId == null;
        var args = new ArrayList<>();
        StringBuilder where = new StringBuilder(" WHERE 1=1 ");
        if (!admin) { where.append(" AND r.user_id=?"); args.add(userId); }
        if (status != null && !status.isBlank()) {
            if (!STATUSES.contains(status)) throw new BizException("无效的审核状态");
            where.append(" AND r.status=?"); args.add(status);
        }
        if (channel != null && !channel.isBlank()) {
            validateChannel(channel); where.append(" AND m.channel=?"); args.add(channel);
        }
        if (from != null) { where.append(" AND r.created_at>=?"); args.add(from); }
        if (to != null) { where.append(" AND r.created_at<?"); args.add(to); }
        if (admin && keyword != null && !keyword.isBlank()) {
            String query = "%" + keyword.trim() + "%";
            where.append(" AND (r.request_no ILIKE ? OR u.nickname ILIKE ? OR CAST(u.pulse_id AS TEXT) ILIKE ? OR CAST(r.user_id AS TEXT)=?)");
            args.addAll(List.of(query, query, query, keyword.trim()));
        }
        String tables = TABLES + (admin ? USER_JOIN : "") + where;
        Long total = jdbc.queryForObject("SELECT COUNT(*) " + tables, Long.class, args.toArray());
        int limit = Math.max(1, Math.min(size, 100));
        int currentPage = Math.max(1, page);
        args.add(limit);
        args.add((long) (currentPage - 1) * limit);
        var rows = jdbc.queryForList(FIELDS + (admin ? ADMIN_FIELDS : "") + tables
                + " ORDER BY r.created_at DESC,r.id DESC LIMIT ? OFFSET ?", args.toArray());
        return Map.of("list", rows, "total", total, "page", currentPage, "size", limit);
    }

    public Map<String, Object> detail(Long userId, long id) {
        boolean admin = userId == null;
        var rows = jdbc.queryForList(FIELDS + (admin ? ADMIN_FIELDS : "") + TABLES
                + (admin ? USER_JOIN + " WHERE r.id=?" : " WHERE r.id=? AND r.user_id=?"),
                admin ? new Object[]{id} : new Object[]{id, userId});
        return rows.stream().findFirst().orElseThrow(() -> new BizException("充值申请不存在"));
    }

    public Picture proof(Long userId, long id) {
        String sql = "SELECT proof_image,proof_content_type FROM wallet_recharge WHERE id=?";
        return userId == null ? picture(sql, id) : picture(sql + " AND user_id=?", id, userId);
    }

    @Transactional
    public Map<String, Object> review(long adminId, long id, boolean approve, String reason) {
        var row = jdbc.queryForList("SELECT user_id,request_no,amount,status FROM wallet_recharge WHERE id=? FOR UPDATE", id)
                .stream().findFirst().orElseThrow(() -> new BizException("充值申请不存在"));
        if (!"PENDING".equals(row.get("status"))) throw new BizException("该申请已经审核，请刷新后查看");
        String rejection = approve ? null : text(reason, 256, "拒绝原因", true);
        String reviewer = jdbc.queryForList("SELECT username FROM sys_admin WHERE id=?", String.class, adminId)
                .stream().findFirst().orElseThrow(() -> new BizException("审核人不存在"));
        long userId = ((Number) row.get("user_id")).longValue();
        if (approve) {
            long amount = ((Number) row.get("amount")).longValue();
            if (jdbc.update("UPDATE sys_user SET wallet_balance=wallet_balance+? WHERE id=?", amount, userId) != 1) {
                throw new BizException("申请用户不存在");
            }
            operations.addTransaction((String) row.get("request_no"), userId, "IN", "RECHARGE",
                    amount, null, "充值审核通过", null);
        }
        jdbc.update("""
                UPDATE wallet_recharge SET status=?,rejection_reason=?,reviewer_id=?,reviewer_name=?,reviewed_at=NOW() WHERE id=?
                """, approve ? "COMPLETED" : "REJECTED", rejection, adminId, reviewer, id);
        walletChanges.changed(userId);
        return detail(null, id);
    }

    private Picture picture(String sql, Object... args) {
        return jdbc.query(sql, (rs, i) -> new Picture(rs.getBytes(1), rs.getString(2)), args)
                .stream().findFirst().orElseThrow(() -> new BizException("图片不存在"));
    }

    private static Picture readPicture(MultipartFile file, String label) throws IOException {
        if (file == null || file.isEmpty()) throw new BizException("请上传" + label);
        if (file.getSize() > 5L * 1024 * 1024) throw new BizException(label + "不能超过 5 MB");
        byte[] bytes = file.getBytes();
        String type = file.getContentType();
        if (!WalletOperationsService.validImage(bytes, type)) throw new BizException(label + "仅支持 JPG、PNG 或 WebP");
        return new Picture(bytes, type);
    }

    private static void validateChannel(String channel) {
        if (channel == null || !CHANNELS.contains(channel)) throw new BizException("无效的充值方式");
    }

    private static String text(String input, int max, String label, boolean required) {
        String value = input == null ? "" : input.trim();
        if (value.isEmpty() && required) throw new BizException("请填写" + label);
        if (value.length() > max) throw new BizException(label + "不能超过 " + max + " 个字符");
        return value.isEmpty() ? null : value;
    }
}
