package com.pulse.api.security;

import com.pulse.api.support.AdminPermissionCodes;
import org.junit.jupiter.api.Test;


import static org.assertj.core.api.Assertions.assertThat;

class AdminAccessInterceptorTest {
    @Test
    void removedCirclePermissionsCannotBeAssigned() {
        assertThat(AdminPermissionCodes.all()).doesNotContain(
                "communities", "community_topics", "community_content", "community_reports");
        assertThat(AdminPermissionCodes.parse("communities,community_topics,community_content,community_reports"))
                .isEmpty();
    }

    @Test
    void containerConfigRoutesUseTheContainerConfigPermission() {
        assertThat(AdminAccessInterceptor.resolvePermission("/api/admin/container-config"))
                .isEqualTo(AdminPermissionCodes.CONTAINER_CONFIG);
        assertThat(AdminAccessInterceptor.resolvePermission("/api/admin/container-config/prepare"))
                .isEqualTo(AdminPermissionCodes.CONTAINER_CONFIG);
        assertThat(AdminPermissionCodes.all()).contains(AdminPermissionCodes.CONTAINER_CONFIG);
    }
}
