package com.pulse.api.service;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AppVersionServiceTest {
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final AppVersionService versions = new AppVersionService(jdbc);

    @Test
    void servesTheForcedApkToCurrentAndLegacyAndroid() {
        when(jdbc.queryForList(anyString())).thenReturn(List.of(Map.of(
                "version_code", 151, "apk_url", "/pulse.apk", "enabled", true, "force_update", true)));
        for (var release : List.of(versions.latest("android", ""), versions.latest("", "Mozilla/5.0 (Linux; Android 13)"))) {
            assertThat(release).containsEntry("forceUpdate", true).containsEntry("apkUrl", "/pulse.apk");
        }
    }

    @Test
    void skipsApkPolicyForIosAndUnidentifiedClients() {
        for (var release : List.of(versions.latest("ios", "Android"), versions.latest("", "Mozilla/5.0 (iPhone)"),
                versions.latest("", "Pulse/1 CFNetwork/1 Darwin/1"), versions.latest("", ""))) {
            assertThat(release).containsEntry("enabled", false).containsEntry("forceUpdate", false).containsEntry("apkUrl", "");
        }
        verifyNoInteractions(jdbc);
    }
}
