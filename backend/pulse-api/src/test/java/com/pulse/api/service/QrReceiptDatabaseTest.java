package com.pulse.api.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.security.crypto.password.PasswordEncoder;
import java.sql.*;
import java.util.*;
import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Isolated random test schema: never reads or modifies application tables. */
@EnabledIfEnvironmentVariable(named="PULSE_WALLET_TEST_URL", matches=".+")
class QrReceiptDatabaseTest {
    static Connection connect(String schema) throws Exception {
        Connection c = DriverManager.getConnection(System.getenv("PULSE_WALLET_TEST_URL"),
                System.getenv("PULSE_WALLET_TEST_USER"), System.getenv("PULSE_WALLET_TEST_PASSWORD"));
        if (schema != null) c.setSchema(schema);
        return c;
    }
    static JdbcTemplate jdbc(Connection c) { return new JdbcTemplate(new SingleConnectionDataSource(c, true)); }
    static WalletOperationsService service(Connection c) {
        PasswordEncoder passwords = mock(PasswordEncoder.class);
        when(passwords.matches("123456", "hash")).thenReturn(true);
        WalletAmountConfigService limits = mock(WalletAmountConfigService.class);
        when(limits.getLimits()).thenReturn(new WalletAmountConfigService.Limits(20000,1000000,null));
        return new WalletOperationsService(jdbc(c), passwords, limits, mock(WalletChangePublisher.class));
    }
    static class Fixture implements AutoCloseable {
        final String schema = "qr_receipt_test_" + UUID.randomUUID().toString().replace("-", "");
        final Connection c;
        Fixture() throws Exception {
            c = connect(null); jdbc(c).execute("CREATE SCHEMA " + schema); c.setSchema(schema);
            jdbc(c).execute("CREATE TABLE sys_user(id BIGINT PRIMARY KEY,nickname TEXT,pulse_id TEXT,avatar_url TEXT,wallet_balance BIGINT,payment_password_hash TEXT)");
            jdbc(c).execute("CREATE TABLE im_friend(user_id BIGINT,friend_id BIGINT,remark TEXT)");
            jdbc(c).execute("CREATE TABLE wallet_transaction(id BIGSERIAL PRIMARY KEY,trade_no TEXT,user_id BIGINT,direction TEXT,trade_type TEXT,amount BIGINT,balance_after BIGINT,counterparty_user_id BIGINT,remark TEXT,source TEXT,created_at TIMESTAMPTZ DEFAULT clock_timestamp())");
            jdbc(c).execute("INSERT INTO sys_user VALUES(1,'付款人','1111111',NULL,10000,'hash'),(2,'收款人','2222222',NULL,10000,'hash'),(3,'其他账号','3333333',NULL,10000,'hash')");
            jdbc(c).execute("INSERT INTO im_friend VALUES(2,1,'林小雨')");
        }
        public void close() throws Exception { try { jdbc(c).execute("DROP SCHEMA " + schema + " CASCADE"); } finally { c.close(); } }
    }
    @Test void onlyCommittedQrIncomeForTheAuthenticatedReceiverIsReturnedAndPaged() throws Exception {
        try (Fixture f = new Fixture()) {
            WalletOperationsService s = service(f.c);
            s.qrTransfer(1,2,100,"旧付款","123456");
            long boundary = Long.parseLong((String)s.beginReceiveSession(2).get("cursor"));
            jdbc(f.c).execute("INSERT INTO wallet_transaction(trade_no,user_id,direction,trade_type,amount,counterparty_user_id,source) VALUES('ordinary',2,'IN','TRANSFER',50,1,NULL),('other',3,'IN','TRANSFER',50,1,'QR_TRANSFER'),('out',2,'OUT','TRANSFER',50,1,'QR_TRANSFER')");
            jdbc(f.c).execute("INSERT INTO wallet_transaction(trade_no,user_id,direction,trade_type,amount,counterparty_user_id,source) SELECT 'new-'||n,2,'IN','TRANSFER',22,1,'QR_TRANSFER' FROM generate_series(1,105) n");
            Map<String,Object> page = s.receivePayments(2,boundary);
            var rows = (List<Map<String,Object>>)page.get("items");
            assertThat(rows).hasSize(100); assertThat(page.get("hasMore")).isEqualTo(true);
            assertThat(rows).allSatisfy(r -> { assertThat(r.get("payer_name")).isEqualTo("林小雨"); assertThat(r.get("payer_pulse_id")).isEqualTo("1111111"); assertThat(r.get("amount")).isEqualTo(22L); });
            var last = s.receivePayments(2,Long.parseLong((String)page.get("cursor")));
            assertThat((List<?>)last.get("items")).hasSize(5); assertThat(last.get("hasMore")).isEqualTo(false);
            assertThatThrownBy(() -> s.receivePayments(2,-1)).hasMessageContaining("游标");
        }
    }
    @Test void enteringWaitsForAnInFlightPaymentSoTheCursorCannotSkipIt() throws Exception {
        try (Fixture f = new Fixture(); Connection writer = connect(f.schema)) {
            writer.setAutoCommit(false);
            service(writer).qrTransfer(1,2,100,"尚未提交","123456");
            try (ExecutorService pool = Executors.newSingleThreadExecutor()) {
                Future<Map<String,Object>> session = pool.submit(() -> {
                    try (Connection reader = connect(f.schema)) {
                        reader.setAutoCommit(false);
                        var result = service(reader).beginReceiveSession(2); reader.commit(); return result;
                    }
                });
                assertThatThrownBy(() -> session.get(200,TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
                writer.commit();
                long boundary = Long.parseLong((String)session.get(5,TimeUnit.SECONDS).get("cursor"));
                assertThat((List<?>)service(f.c).receivePayments(2,boundary).get("items")).isEmpty();
                service(f.c).qrTransfer(1,2,200,"新到账","123456");
                assertThat((List<?>)service(f.c).receivePayments(2,boundary).get("items")).hasSize(1);
            } finally { writer.rollback(); }
        }
    }
    @Test void rolledBackPaymentNeverAppearsAsReceived() throws Exception {
        try (Fixture f = new Fixture(); Connection writer = connect(f.schema)) {
            writer.setAutoCommit(false); service(writer).qrTransfer(1,2,100,"回滚付款","123456");
            assertThat((List<?>)service(f.c).receivePayments(2,0).get("items")).isEmpty();
            writer.rollback(); assertThat((List<?>)service(f.c).receivePayments(2,0).get("items")).isEmpty();
        }
    }
}
