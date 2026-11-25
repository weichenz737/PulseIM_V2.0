package com.pulse.api.config;

import com.pulse.api.service.WalletAmountConfigService;
import com.pulse.api.service.WalletChangePublisher;
import com.pulse.api.service.WalletOperationsService;
import com.pulse.api.service.WalletRechargeService;
import com.pulse.common.exception.BizException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.Base64;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.mock;

@EnabledIfEnvironmentVariable(named="PULSE_WALLET_TEST_URL", matches=".+")
class WalletRechargeDatabaseTest {
    @Test
    void persistsAuditAndSnapshotAndCreditsOnlyOnceDuringConcurrentReview() throws Exception {
        var ds = new DriverManagerDataSource(System.getenv("PULSE_WALLET_TEST_URL"),
                System.getenv("PULSE_WALLET_TEST_USER"), System.getenv("PULSE_WALLET_TEST_PASSWORD"));
        var root = new JdbcTemplate(ds);
        String schema = "recharge_test_" + UUID.randomUUID().toString().replace("-", "");
        root.execute("CREATE SCHEMA " + schema);
        try {
            var scoped = new DriverManagerDataSource(ds.getUrl() + (ds.getUrl().contains("?") ? "&" : "?") + "currentSchema=" + schema,
                    ds.getUsername(), ds.getPassword());
            var jdbc = new JdbcTemplate(scoped);
            jdbc.execute("CREATE TABLE sys_user(id BIGINT PRIMARY KEY,nickname TEXT,pulse_id TEXT,wallet_balance BIGINT NOT NULL)");
            jdbc.execute("CREATE TABLE sys_admin(id BIGINT PRIMARY KEY,username TEXT NOT NULL)");
            jdbc.execute("""
                    CREATE TABLE wallet_transaction(trade_no TEXT,user_id BIGINT,direction TEXT,trade_type TEXT,
                        amount BIGINT,balance_after BIGINT,counterparty_user_id BIGINT,remark TEXT,source TEXT,created_at TIMESTAMPTZ)
                    """);
            new SchemaMigrator(jdbc).createWalletRechargeSchema();
            jdbc.update("INSERT INTO sys_user VALUES (1,'测试用户','101',1000),(2,'其他用户','102',0)");
            jdbc.update("INSERT INTO sys_admin VALUES (7,'reviewer'),(8,'second')");
            var changes = mock(WalletChangePublisher.class);
            var operations = new WalletOperationsService(jdbc, mock(PasswordEncoder.class), mock(WalletAmountConfigService.class), changes);
            var recharge = new WalletRechargeService(jdbc, operations, changes);
            var tx = new TransactionTemplate(new DataSourceTransactionManager(scoped));
            byte[] bytes = Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNukAAAAASUVORK5CYII=");
            var image = new MockMultipartFile("proof", "receipt.png", "image/png", bytes);
            recharge.saveMethod("ALIPAY", "原收款人", "", true, image);
            long method = ((Number) recharge.methods(false).getFirst().get("id")).longValue();
            assertThat(recharge.methods(false).getFirst().get("account_number")).isNull();
            assertThat(recharge.methodPicture(method, false).bytes()).containsExactly(bytes);
            var token = UUID.randomUUID();
            var first = recharge.submit(1, method, 2500, token, image);
            long id = ((Number) first.get("id")).longValue();
            assertThat(recharge.submit(1, method, 2500, token, image)).isEqualTo(first);
            assertThatThrownBy(() -> recharge.submit(1, method, 2600, token, image)).isInstanceOf(BizException.class);
            assertThatThrownBy(() -> recharge.proof(2L, id)).isInstanceOf(BizException.class);
            assertThatThrownBy(() -> recharge.detail(2L, id)).isInstanceOf(BizException.class);
            assertThat(recharge.proof(1L, id).bytes()).containsExactly(bytes);
            recharge.saveMethod("ALIPAY", "新收款人", "demo", true, null);
            assertThat(recharge.detail(null, id)).containsEntry("account_name", "原收款人").containsKey("created_at");
            assertThat(recharge.list(null, "PENDING", "ALIPAY", "101", null, null, 1, 20)).containsEntry("total", 1L);

            var barrier = new CyclicBarrier(2);
            try (var pool = Executors.newFixedThreadPool(2)) {
                Callable<Boolean> approve = () -> {
                    barrier.await(5, TimeUnit.SECONDS);
                    try {
                        tx.executeWithoutResult(status -> recharge.review(7, id, true, null));
                        return true;
                    } catch (BizException error) {
                        assertThat(error.getMessage()).contains("已经审核");
                        return false;
                    }
                };
                var a = pool.submit(approve);
                var b = pool.submit(approve);
                assertThat(a.get(10, TimeUnit.SECONDS)).isNotEqualTo(b.get(10, TimeUnit.SECONDS));
            }
            assertThat(jdbc.queryForObject("SELECT wallet_balance FROM sys_user WHERE id=1", Long.class)).isEqualTo(3500);
            assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM wallet_transaction WHERE trade_type='RECHARGE'", Long.class)).isEqualTo(1);
            assertThat(recharge.detail(null, id)).containsEntry("reviewer_name", "reviewer").containsEntry("status", "COMPLETED");
            assertThat(recharge.detail(null, id).get("reviewed_at")).isNotNull();

            long rejectedId = ((Number) recharge.submit(1, method, 500, UUID.randomUUID(), image).get("id")).longValue();
            assertThatThrownBy(() -> tx.executeWithoutResult(status -> recharge.review(8, rejectedId, false, "")))
                    .isInstanceOf(BizException.class);
            tx.executeWithoutResult(status -> recharge.review(8, rejectedId, false, "金额不一致"));
            assertThat(recharge.detail(1L, rejectedId)).containsEntry("status", "REJECTED").containsEntry("rejection_reason", "金额不一致");
            assertThat(recharge.detail(null, rejectedId)).containsEntry("reviewer_name", "second");
            assertThat(jdbc.queryForObject("SELECT wallet_balance FROM sys_user WHERE id=1", Long.class)).isEqualTo(3500);
            recharge.saveMethod("ALIPAY", "新收款人", "demo", false, null);
            assertThat(recharge.methods(false)).isEmpty();
        } finally {
            root.execute("DROP SCHEMA " + schema + " CASCADE");
        }
    }
}
