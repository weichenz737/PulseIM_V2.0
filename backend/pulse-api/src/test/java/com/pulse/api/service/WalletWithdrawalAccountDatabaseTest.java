package com.pulse.api.service;

import com.pulse.common.exception.BizException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.sql.DriverManager;
import java.util.Base64;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Uses connection-local temporary tables; never writes to application tables. */
@EnabledIfEnvironmentVariable(named="PULSE_WALLET_TEST_URL", matches=".+")
class WalletWithdrawalAccountDatabaseTest {
    @Test
    void savedAccountsRoundTripAndWithdrawalKeepsItsOriginalSnapshot() throws Exception {
        try (var connection = DriverManager.getConnection(System.getenv("PULSE_WALLET_TEST_URL"),
                System.getenv("PULSE_WALLET_TEST_USER"), System.getenv("PULSE_WALLET_TEST_PASSWORD"))) {
            connection.setAutoCommit(false);
            JdbcTemplate jdbc = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
            try {
                jdbc.execute("CREATE TEMP TABLE sys_user(id BIGINT PRIMARY KEY,wallet_balance BIGINT,payment_password_hash TEXT) ON COMMIT DROP");
                jdbc.execute("CREATE TEMP TABLE wallet_withdrawal_account(user_id BIGINT,channel TEXT,account_name TEXT,card_number TEXT,receipt_image BYTEA,receipt_content_type TEXT,updated_at TIMESTAMPTZ DEFAULT NOW(),PRIMARY KEY(user_id,channel)) ON COMMIT DROP");
                jdbc.execute("CREATE TEMP TABLE wallet_withdrawal(id BIGSERIAL,request_no TEXT,user_id BIGINT,amount BIGINT,channel TEXT,account_name TEXT,card_number TEXT,receipt_image BYTEA,receipt_content_type TEXT) ON COMMIT DROP");
                jdbc.update("INSERT INTO sys_user VALUES(1,1000,'hash'),(2,1000,'hash')");
                PasswordEncoder passwords = mock(PasswordEncoder.class);
                when(passwords.matches("123456", "hash")).thenReturn(true);
                WalletOperationsService service = new WalletOperationsService(jdbc, passwords, mock(WalletAmountConfigService.class), mock(WalletChangePublisher.class));

                service.saveWithdrawalAccount(1, "BANK", "测试用户", "6222 0212 3456 7890", null, null);
                assertThat(service.withdrawalAccounts(1)).hasSize(1);
                assertThat(service.withdrawalAccounts(2)).isEmpty();
                assertThatThrownBy(() -> service.requestWithdrawalFromAccount(2, 100, "BANK", "123456"))
                        .isInstanceOf(BizException.class);
                assertThat(jdbc.queryForObject("SELECT wallet_balance FROM sys_user WHERE id=2", Long.class)).isEqualTo(1000);

                service.requestWithdrawalFromAccount(1, 100, "BANK", "123456");
                service.saveWithdrawalAccount(1, "BANK", "修改后的姓名", "6222021234569999", null, null);
                assertThat(jdbc.queryForObject("SELECT card_number FROM wallet_withdrawal", String.class)).isEqualTo("6222021234567890");
                assertThat(jdbc.queryForObject("SELECT account_name FROM wallet_withdrawal", String.class)).isEqualTo("测试用户");
                assertThat(jdbc.queryForObject("SELECT wallet_balance FROM sys_user WHERE id=1", Long.class)).isEqualTo(900);

                byte[] image = Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNukAAAAASUVORK5CYII=");
                service.saveWithdrawalAccount(1, "ALIPAY", "测试用户", null, image, "image/png");
                service.saveWithdrawalAccount(1, "ALIPAY", "新账户名", null, null, null);
                assertThat((byte[]) service.accountReceipt(1, "ALIPAY").get("receipt_image")).containsExactly(image);
                assertThatThrownBy(() -> service.accountReceipt(2, "ALIPAY")).isInstanceOf(BizException.class);
                service.requestWithdrawalFromAccount(1, 100, "ALIPAY", "123456");
                assertThat(jdbc.queryForObject("SELECT receipt_image FROM wallet_withdrawal WHERE channel='ALIPAY'", byte[].class)).containsExactly(image);
            } finally { connection.rollback(); }
        }
    }
}
