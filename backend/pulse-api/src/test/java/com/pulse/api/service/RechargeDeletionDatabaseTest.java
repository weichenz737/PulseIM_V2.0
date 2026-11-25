package com.pulse.api.service;

import com.pulse.api.entity.SysUser;
import com.pulse.api.mapper.SysUserMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;
import java.util.*;
import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named="PULSE_WALLET_TEST_URL",matches=".+")
class RechargeDeletionDatabaseTest {
    static void schema(QrReceiptDatabaseTest.Fixture f) {
        var db=QrReceiptDatabaseTest.jdbc(f.c);
        db.execute("CREATE TABLE wallet_recharge_method(id BIGINT,enabled BOOLEAN);INSERT INTO wallet_recharge_method VALUES(1,TRUE)");
        db.execute("CREATE TABLE wallet_recharge(id BIGSERIAL PRIMARY KEY,request_no TEXT,client_request_id UUID,user_id BIGINT,method_id BIGINT,amount BIGINT,proof_image BYTEA,proof_content_type TEXT,status TEXT DEFAULT 'PENDING',UNIQUE(user_id,client_request_id))");
        db.execute("CREATE TABLE wallet_withdrawal(user_id BIGINT,status TEXT)");
    }
    static MockMultipartFile proof() {
        return new MockMultipartFile("proof","proof.png","image/png",Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNukAAAAASUVORK5CYII="));
    }
    @Test void deletionWaitsForSubmittedRechargeAndThenRefusesToDeleteItsAccount() throws Exception {
        try(var f=new QrReceiptDatabaseTest.Fixture();var writer=QrReceiptDatabaseTest.connect(f.schema);var pool=Executors.newSingleThreadExecutor()) {
            schema(f);writer.setAutoCommit(false);
            new WalletRechargeService(QrReceiptDatabaseTest.jdbc(writer),mock(WalletOperationsService.class),mock(WalletChangePublisher.class)).submit(1,1,200,UUID.randomUUID(),proof());
            var deleted=pool.submit(()->{
                try(var c=QrReceiptDatabaseTest.connect(f.schema)) {
                    c.setAutoCommit(false);var admin=mock(AdminUserService.class,CALLS_REAL_METHODS);var users=mock(SysUserMapper.class);var user=new SysUser();user.setId(1L);when(users.selectById(1L)).thenReturn(user);
                    ReflectionTestUtils.setField(admin,"userMapper",users);ReflectionTestUtils.setField(admin,"jdbcTemplate",QrReceiptDatabaseTest.jdbc(c));
                    try {admin.deleteUser(1L,List.of(),null,true);return "deleted";}catch(Exception e){return e.getMessage();}finally{c.rollback();}
                }
            });
            assertThatThrownBy(()->deleted.get(200,TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
            writer.commit();assertThat(deleted.get(5,TimeUnit.SECONDS)).contains("充值");
            assertThat(QrReceiptDatabaseTest.jdbc(f.c).queryForObject("SELECT count(*) FROM sys_user WHERE id=1",Integer.class)).isEqualTo(1);
        }
    }
    @Test void rechargeCannotCreateAnOrphanWhenDeletionAcquiresTheUserLockFirst() throws Exception {
        try(var f=new QrReceiptDatabaseTest.Fixture();var deleter=QrReceiptDatabaseTest.connect(f.schema);var pool=Executors.newSingleThreadExecutor()) {
            schema(f);deleter.setAutoCommit(false);QrReceiptDatabaseTest.jdbc(deleter).update("DELETE FROM sys_user WHERE id=1");
            var submitted=pool.submit(()->{
                try(var c=QrReceiptDatabaseTest.connect(f.schema)) {
                    c.setAutoCommit(false);try{new WalletRechargeService(QrReceiptDatabaseTest.jdbc(c),mock(WalletOperationsService.class),mock(WalletChangePublisher.class)).submit(1,1,200,UUID.randomUUID(),proof());return "submitted";}
                    catch(Exception e){return e.getMessage();}finally{c.rollback();}
                }
            });
            assertThatThrownBy(()->submitted.get(200,TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
            deleter.commit();assertThat(submitted.get(5,TimeUnit.SECONDS)).contains("用户不存在");
            assertThat(QrReceiptDatabaseTest.jdbc(f.c).queryForObject("SELECT count(*) FROM wallet_recharge",Integer.class)).isZero();
        }
    }
}
