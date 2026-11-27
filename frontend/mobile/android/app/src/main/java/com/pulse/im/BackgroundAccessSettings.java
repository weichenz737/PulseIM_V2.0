package com.pulse.im;

import android.app.ActivityManager;
import android.content.*;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import java.util.*;

/** Standard power state is queryable; OEM auto-start switches are not a public Android permission. */
final class BackgroundAccessSettings {
    private static String maker() { return Build.MANUFACTURER.toLowerCase(Locale.ROOT); }
    static boolean needsAutoStartReview(String maker) {
        return Arrays.asList("xiaomi","redmi","poco","vivo","iqoo","oppo","realme","oneplus","huawei","honor","asus").contains(maker.toLowerCase(Locale.ROOT));
    }
    static JSObject status(Context context) {
        var result=new JSObject();String pkg=context.getPackageName();
        result.put("enabled",androidx.core.app.NotificationManagerCompat.from(context).areNotificationsEnabled());
        result.put("batteryExempt",context.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(pkg));
        result.put("backgroundRestricted",Build.VERSION.SDK_INT>=28 && context.getSystemService(ActivityManager.class).isBackgroundRestricted());
        result.put("autoStartState",needsAutoStartReview(maker())?"unknown":"notRequired");
        result.put("manufacturer",Build.MANUFACTURER);
        result.put("autoStartSettingsAvailable",autoStart(context)!=null);
        boolean incoming=false;
        for(var notice:context.getSystemService(android.app.NotificationManager.class).getActiveNotifications())
            if(android.app.Notification.CATEGORY_CALL.equals(notice.getNotification().category))incoming=true;
        result.put("hasIncomingCall",incoming);
        return result;
    }
    private static Intent details(Context context) {
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+context.getPackageName()));
    }
    private static Intent component(Context context,String pkg,String name) {
        Intent intent=new Intent().setComponent(new ComponentName(pkg,name));
        intent.putExtra("package_name",context.getPackageName()).putExtra("packageName",context.getPackageName())
            .putExtra("package_label",context.getApplicationInfo().loadLabel(context.getPackageManager()).toString());
        var resolved=context.getPackageManager().resolveActivity(intent,0);
        return resolved!=null && resolved.activityInfo.exported?intent:null;
    }
    private static Intent first(Context context,String[][] candidates) {
        for(var c:candidates){var intent=component(context,c[0],c[1]);if(intent!=null)return intent;}return null;
    }
    static Intent autoStart(Context context) {
        return first(context,switch(maker()) {
            case "xiaomi","redmi","poco" -> new String[][]{{"com.miui.securitycenter","com.miui.permcenter.autostart.AutoStartManagementActivity"}};
            case "vivo","iqoo" -> new String[][]{
                {"com.vivo.permissionmanager","com.vivo.permissionmanager.activity.BgStartUpManagerActivity"},
                {"com.iqoo.secure","com.iqoo.secure.ui.phoneoptimize.BgStartUpManager"},
                {"com.iqoo.secure","com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"}};
            case "oppo","realme","oneplus" -> new String[][]{
                {"com.oplus.safecenter","com.oplus.safecenter.startupapp.StartupAppListActivity"},
                {"com.coloros.safecenter","com.coloros.safecenter.permission.startup.StartupAppListActivity"}};
            case "huawei","honor" -> new String[][]{{"com.huawei.systemmanager","com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"}};
            case "asus" -> new String[][]{{"com.asus.mobilemanager","com.asus.mobilemanager.powersaver.PowerSaverSettings"}};
            default -> new String[0][];
        });
    }
    static Intent battery(Context context) {
        String pkg=context.getPackageName();
        if(!context.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(pkg)) {
            Intent request=new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,Uri.parse("package:"+pkg));
            if(request.resolveActivity(context.getPackageManager())!=null)return request;
        }
        Intent vendor=first(context,switch(maker()) {
            case "xiaomi","redmi","poco" -> new String[][]{{"com.miui.powerkeeper","com.miui.powerkeeper.ui.HiddenAppsConfigActivity"}};
            case "vivo","iqoo" -> new String[][]{{"com.vivo.abe","com.vivo.applicationbehaviorengine.ui.ExcessivePowerManagerActivity"}};
            default -> new String[0][];
        });
        return vendor!=null?vendor:details(context);
    }
    static void open(Context context,String kind) {
        Intent target="autostart".equals(kind)?autoStart(context):"battery".equals(kind)?battery(context):details(context);
        if(target!=null)try{context.startActivity(target);return;}catch(ActivityNotFoundException|SecurityException unavailable){/* Try the public app page. */}
        context.startActivity(details(context));
    }
}
