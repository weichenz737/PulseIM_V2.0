package com.pulse.api.service;

import com.pulse.common.exception.BizException;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class WalletOperationsServiceTest {
    @Test
    void withdrawalRequiresAnAccountOwnedByCurrentUserBeforeFreezingMoney() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        WalletOperationsService service = new WalletOperationsService(jdbc, mock(PasswordEncoder.class), mock(WalletAmountConfigService.class), mock(WalletChangePublisher.class));
        when(jdbc.queryForList(anyString(), any(Object[].class))).thenReturn(List.of());
        assertThatThrownBy(() -> service.requestWithdrawalFromAccount(3L, 100L, "BANK", "123456"))
                .isInstanceOf(BizException.class).hasMessageContaining("请先");
        verify(jdbc).queryForList(contains("WHERE user_id=? AND channel=? FOR SHARE"), eq(3L), eq("BANK"));
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void withdrawalSnapshotsSavedBankInformation() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        PasswordEncoder passwords = mock(PasswordEncoder.class);
        WalletOperationsService service = new WalletOperationsService(jdbc, passwords, mock(WalletAmountConfigService.class), mock(WalletChangePublisher.class));
        when(jdbc.queryForList(anyString(), any(Object[].class))).thenReturn(List.of(
                Map.of("account_name", "张三", "card_number", "6222021234567890")));
        when(jdbc.queryForMap(anyString(), eq(3L))).thenReturn(Map.of("wallet_balance", 500L, "payment_password_hash", "hash"));
        when(passwords.matches("123456", "hash")).thenReturn(true);

        service.requestWithdrawalFromAccount(3L, 100L, "BANK", "123456");

        verify(jdbc).update(contains("INSERT INTO wallet_withdrawal("), anyString(), eq(3L), eq(100L),
                eq("BANK"), eq("张三"), eq("6222021234567890"), isNull(), isNull());
        verify(jdbc).update(eq("UPDATE sys_user SET wallet_balance=wallet_balance-? WHERE id=?"), eq(100L), eq(3L));
    }

    @Test
    void bankInformationIsSavedForOnlyTheSelectedUserAndChannel() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        WalletOperationsService service = new WalletOperationsService(jdbc, mock(PasswordEncoder.class), mock(WalletAmountConfigService.class), mock(WalletChangePublisher.class));
        service.saveWithdrawalAccount(3L, "BANK", " 张三 ", "6222 0212 3456 7890", null, null);
        verify(jdbc).update(contains("INSERT INTO wallet_withdrawal_account"), eq(3L), eq("BANK"),
                eq("张三"), eq("6222021234567890"), isNull(), isNull());
    }

    @Test
    void qrTransferDebitsSenderAndCreditsReceiverWithOneTradeNumber() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        PasswordEncoder passwords = mock(PasswordEncoder.class);
        WalletAmountConfigService config = mock(WalletAmountConfigService.class);
        when(config.getLimits()).thenReturn(new WalletAmountConfigService.Limits(20_000, 1_000_000, null));
        when(jdbc.queryForList(anyString(), any(Object[].class))).thenReturn(List.of(
                Map.of("id", 1L, "wallet_balance", 5_000L, "payment_password_hash", "hash"),
                Map.of("id", 2L, "wallet_balance", 0L, "payment_password_hash", "hash")));
        when(passwords.matches("123456", "hash")).thenReturn(true);
        WalletChangePublisher changes = mock(WalletChangePublisher.class);
        WalletOperationsService service = new WalletOperationsService(jdbc, passwords, config, changes);

        Map<String, Object> result = service.qrTransfer(1L, 2L, 1_200L, "午餐", "123456");
        verify(changes).changed(1L, 2L);

        verify(jdbc).update(eq("UPDATE sys_user SET wallet_balance=wallet_balance-? WHERE id=?"), eq(1_200L), eq(1L));
        verify(jdbc).update(eq("UPDATE sys_user SET wallet_balance=wallet_balance+? WHERE id=?"), eq(1_200L), eq(2L));
        verify(jdbc).update(contains("INSERT INTO wallet_transaction"), eq(result.get("tradeNo")), eq(1L), eq("OUT"), eq("TRANSFER"), eq(1_200L), eq(2L), eq("午餐"), eq("QR_TRANSFER"), eq(1L));
        verify(jdbc).update(contains("INSERT INTO wallet_transaction"), eq(result.get("tradeNo")), eq(2L), eq("IN"), eq("TRANSFER"), eq(1_200L), eq(1L), eq("收款码收款"), eq("QR_TRANSFER"), eq(2L));
    }

    @Test
    void rejectedWithdrawalRefundsOnlyPendingRequest() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        WalletOperationsService service = new WalletOperationsService(jdbc, mock(PasswordEncoder.class), mock(WalletAmountConfigService.class), mock(WalletChangePublisher.class));
        when(jdbc.queryForList(anyString(), any(Object[].class)))
                .thenReturn(List.of(Map.of("id", 7L, "user_id", 3L, "amount", 2_500L, "status", "PENDING")))
                .thenReturn(List.of(Map.of("id", 7L, "status", "REJECTED")));

        service.rejectWithdrawal(9L, 7L, "信息有误");

        verify(jdbc).update(eq("UPDATE sys_user SET wallet_balance=wallet_balance+? WHERE id=?"), eq(2_500L), eq(3L));
        verify(jdbc, never()).update(contains("INSERT INTO wallet_transaction"), any(Object[].class));
    }

    @Test
    void processedWithdrawalCannotRefundAgain() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        WalletOperationsService service = new WalletOperationsService(jdbc, mock(PasswordEncoder.class), mock(WalletAmountConfigService.class), mock(WalletChangePublisher.class));
        when(jdbc.queryForList(anyString(), any(Object[].class)))
                .thenReturn(List.of(Map.of("id", 7L, "user_id", 3L, "amount", 2_500L, "status", "COMPLETED")));

        assertThatThrownBy(() -> service.rejectWithdrawal(9L, 7L, "重复处理"))
                .isInstanceOf(BizException.class);
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }
}
