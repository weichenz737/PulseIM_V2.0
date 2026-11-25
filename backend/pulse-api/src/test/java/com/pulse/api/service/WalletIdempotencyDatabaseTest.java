package com.pulse.api.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import java.util.*;
import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.*;

@EnabledIfEnvironmentVariable(named="PULSE_WALLET_TEST_URL",matches=".+")
class WalletIdempotencyDatabaseTest {
    static void setup(QrReceiptDatabaseTest.Fixture f) {
        QrReceiptDatabaseTest.jdbc(f.c).execute("CREATE TABLE wallet_operation_request(user_id BIGINT,kind TEXT,request_id UUID,fingerprint TEXT,result TEXT,PRIMARY KEY(user_id,kind,request_id))");
        QrReceiptDatabaseTest.jdbc(f.c).execute("CREATE TABLE wallet_withdrawal_account(user_id BIGINT,channel TEXT,account_name TEXT,card_number TEXT,receipt_image BYTEA,receipt_content_type TEXT,updated_at TIMESTAMPTZ DEFAULT NOW(),PRIMARY KEY(user_id,channel));CREATE TABLE wallet_withdrawal(id BIGSERIAL,request_no TEXT,user_id BIGINT,amount BIGINT,channel TEXT,account_name TEXT,card_number TEXT,receipt_image BYTEA,receipt_content_type TEXT,status TEXT DEFAULT 'PENDING')");
    }
    @Test void simultaneousRetriesHaveOneDebitAndReturnTheSameTradeAfterLostResponse() throws Exception {
        try(var f=new QrReceiptDatabaseTest.Fixture();var pool=Executors.newFixedThreadPool(2)) {
            setup(f);UUID request=UUID.randomUUID();var start=new CountDownLatch(1);
            List<Future<Map<String,Object>>> futures=new ArrayList<>();
            for(int i=0;i<2;i++)futures.add(pool.submit(()->{
                try(var c=QrReceiptDatabaseTest.connect(f.schema)) {
                    c.setAutoCommit(false);start.await();var result=QrReceiptDatabaseTest.service(c).qrTransfer(1,2,100,"lunch","123456",request);c.commit();return result;
                }
            }));
            start.countDown();var first=futures.get(0).get(5,TimeUnit.SECONDS);var retry=futures.get(1).get(5,TimeUnit.SECONDS);
            assertThat(first.get("tradeNo")).isEqualTo(retry.get("tradeNo"));
            var db=QrReceiptDatabaseTest.jdbc(f.c);assertThat(db.queryForObject("SELECT wallet_balance FROM sys_user WHERE id=1",Long.class)).isEqualTo(9900);
            assertThat(db.queryForObject("SELECT count(*) FROM wallet_transaction",Integer.class)).isEqualTo(2);
            f.c.setAutoCommit(false);
            assertThatThrownBy(()->QrReceiptDatabaseTest.service(f.c).qrTransfer(1,2,101,"lunch","123456",request)).hasMessageContaining("请求号");f.c.rollback();
            QrReceiptDatabaseTest.service(f.c).qrTransfer(1,2,100,"lunch","123456",UUID.randomUUID());f.c.commit();
            assertThat(db.queryForObject("SELECT count(*) FROM wallet_transaction",Integer.class)).isEqualTo(4);
        }
    }
    @Test void withdrawalRetryFreezesOnceAndChangedRecipientCannotReuseRequest() throws Exception {
        try(var f=new QrReceiptDatabaseTest.Fixture()) {
            setup(f);var s=QrReceiptDatabaseTest.service(f.c);var db=QrReceiptDatabaseTest.jdbc(f.c);f.c.setAutoCommit(false);
            s.saveWithdrawalAccount(1,"BANK","First","6222021234567890",null,null);f.c.commit();
            UUID request=UUID.randomUUID();var first=s.requestWithdrawalFromAccount(1,200,"BANK","123456",request);f.c.commit();
            var retry=s.requestWithdrawalFromAccount(1,200,"BANK","123456",request);f.c.commit();
            assertThat(first.get("requestNo")).isEqualTo(retry.get("requestNo"));
            assertThat(db.queryForObject("SELECT count(*) FROM wallet_withdrawal",Integer.class)).isEqualTo(1);
            assertThat(db.queryForObject("SELECT wallet_balance FROM sys_user WHERE id=1",Long.class)).isEqualTo(9800);
            s.saveWithdrawalAccount(1,"BANK","Other","6222021234569999",null,null);f.c.commit();
            assertThatThrownBy(()->s.requestWithdrawalFromAccount(1,200,"BANK","123456",request)).hasMessageContaining("请求号");f.c.rollback();
        }
    }
    @Test void failedDebitRollsBackRequestAndCanBeRetriedWithCorrectPassword() throws Exception {
        try(var f=new QrReceiptDatabaseTest.Fixture()) {
            setup(f);f.c.setAutoCommit(false);UUID request=UUID.randomUUID();var s=QrReceiptDatabaseTest.service(f.c);
            assertThatThrownBy(()->s.qrTransfer(1,2,100,"","bad",request)).hasMessageContaining("密码");f.c.rollback();
            s.qrTransfer(1,2,100,"","123456",request);f.c.commit();
            assertThat(QrReceiptDatabaseTest.jdbc(f.c).queryForObject("SELECT count(*) FROM wallet_operation_request",Integer.class)).isEqualTo(1);
        }
    }
}
