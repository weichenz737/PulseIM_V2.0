package com.pulse.im;

import android.content.Context;
import android.content.pm.PackageManager;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class BackgroundAccessSettingsTest {
    @Test public void settingsTargetsResolveAndUnknownAutoStartIsNotReportedAsGranted() {
        Context context=InstrumentationRegistry.getInstrumentation().getTargetContext();
        var status=BackgroundAccessSettings.status(context);
        assertTrue(status.has("batteryExempt"));assertTrue(status.has("backgroundRestricted"));
        assertEquals(PackageManager.PERMISSION_GRANTED,context.checkSelfPermission("android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS"));
        assertNotNull(BackgroundAccessSettings.battery(context).resolveActivity(context.getPackageManager()));
        if(BackgroundAccessSettings.needsAutoStartReview(android.os.Build.MANUFACTURER)) {
            assertEquals("unknown",status.optString("autoStartState"));
            assertNotNull("The connected OEM must have a direct auto-start entry",BackgroundAccessSettings.autoStart(context));
        }
    }
}
