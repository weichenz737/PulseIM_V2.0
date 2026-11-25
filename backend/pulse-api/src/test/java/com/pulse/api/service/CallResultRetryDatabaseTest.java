package com.pulse.api.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named="PULSE_WALLET_TEST_URL",matches=".+")
class CallResultRetryDatabaseTest {
    @Test void failedCallRollsBackAloneAndIsDeferredWhileOtherResultsContinue() throws Exception {
        try(var f=new CallStateDatabaseTest.Fixture()) {
            f.db.execute(new org.springframework.core.io.ClassPathResource("db/call-result-retry.sql").getContentAsString(java.nio.charset.StandardCharsets.UTF_8));
            f.db.execute("CREATE TABLE im_call_log(call_id TEXT,connected BOOLEAN,duration_sec INTEGER,reason TEXT,result_text TEXT)");
            for(String call:java.util.List.of("bad","good")){
                f.send(1,"a",CallStateDatabaseTest.signal("CALL_INVITE",call,2));f.send(1,"a",CallStateDatabaseTest.signal("CALL_HANGUP",call,2));
            }
            f.db.update("UPDATE im_call_session SET ended_at=clock_timestamp()-interval '3 seconds'");f.c.commit();f.c.setAutoCommit(true);
            var social=mock(SocialService.class);var fail=new AtomicBoolean(true);
            when(social.recordCallResult(anyString(),anyString())).thenAnswer(call->{
                String id=call.getArgument(0);
                Long cid=f.db.queryForObject("SELECT conversation_id FROM im_call_session WHERE call_id=?",Long.class,id);
                f.db.update("INSERT INTO im_message(conversation_id,from_user_id,client_msg_id) VALUES(?,1,?)",cid,"callrec_"+id);
                if(id.equals("bad") && fail.get())throw new IllegalStateException("simulated failure after insert");return null;
            });
            var source=new SingleConnectionDataSource(f.c,true);
            var worker=new CallResultReconciler(f.db,social,new TransactionTemplate(new DataSourceTransactionManager(source)));
            worker.reconcile();
            assertThat(f.db.queryForObject("SELECT record_done FROM im_call_session WHERE call_id='good'",Boolean.class)).isTrue();
            assertThat(f.db.queryForObject("SELECT record_done FROM im_call_session WHERE call_id='bad'",Boolean.class)).isFalse();
            assertThat(f.db.queryForObject("SELECT count(*) FROM im_message WHERE client_msg_id='callrec_bad'",Integer.class)).isZero();
            assertThat(f.db.queryForObject("SELECT record_attempts FROM im_call_session WHERE call_id='bad'",Integer.class)).isEqualTo(1);
            worker.reconcile();verify(social,times(1)).recordCallResult(eq("bad"),anyString());
            fail.set(false);f.db.update("UPDATE im_call_session SET record_retry_at=clock_timestamp()-interval '1 second' WHERE call_id='bad'");worker.reconcile();worker.reconcile();
            assertThat(f.db.queryForObject("SELECT count(*) FROM im_message",Integer.class)).isEqualTo(2);
            assertThat(f.db.queryForObject("SELECT record_done FROM im_call_session WHERE call_id='bad'",Boolean.class)).isTrue();
            f.c.setAutoCommit(false);
        }
    }
}
