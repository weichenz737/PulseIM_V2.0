package com.pulse.im;

import android.content.Context;
import java.lang.ref.WeakReference;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "PulseNotifications")
public class PulseNotificationsPlugin extends Plugin {
    private static WeakReference<PulseNotificationsPlugin> active = new WeakReference<>(null);
    @Override public void load() { super.load();active=new WeakReference<>(this); }
    static void callAlertEnded(String callId) {
        PulseNotificationsPlugin plugin=active.get();
        if(plugin!=null) plugin.notifyListeners("callAlertEnded",new JSObject().put("callId",callId),true);
    }
    @PluginMethod public void clearCall(PluginCall call) {
        Integer id=call.getInt("id");
        if(id!=null) NativeCallNotifications.cancel(getContext(),id);
        call.resolve();
    }

    @PluginMethod public void notificationStatus(PluginCall call) {
        var result=BackgroundAccessSettings.status(getContext());
        try {
            String launch=getActivity().getIntent().getStringExtra(com.capacitorjs.plugins.localnotifications.LocalNotificationManager.NOTIFICATION_OBJ_INTENT_KEY);
            var extra=launch==null?null:new org.json.JSONObject(launch).optJSONObject("extra");
            result.put("callLaunch",extra!=null && !extra.optString("callId").isEmpty());
        } catch(Exception noCallIntent){result.put("callLaunch",false);}
        call.resolve(result);
    }
    @PluginMethod public void openBackgroundSettings(PluginCall call) {
        try { BackgroundAccessSettings.open(getActivity(),call.getString("kind","app"));call.resolve(); }
        catch(Exception unavailable){call.reject("无法打开系统后台设置",unavailable);}
    }
    @PluginMethod public void openSettings(PluginCall call) {
        android.content.Intent intent = new android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS);
        intent.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        getActivity().startActivity(intent);
        call.resolve();
    }
    @PluginMethod public void postCall(PluginCall call) {
        try { NativeCallNotifications.post(getContext(),call.getData(),false);call.resolve(); }
        catch(Exception error) { call.reject("无法显示通话通知",error); }
    }

    @PluginMethod public void configure(PluginCall call) {
        var prefs = getContext().getSharedPreferences("pulse_messaging", Context.MODE_PRIVATE);
        String user = call.getString("userId", "");
        String token = call.getString("token", "");
        String origin = call.getString("origin", "");
        synchronized (prefs) {
            String existing = prefs.getString("token", "");
            boolean sameAccount = user.equals(prefs.getString("userId", "")) && origin.equals(prefs.getString("origin", ""));
            if (sameAccount && !token.isEmpty() && expires(existing) > expires(token)) token = existing;
            var edit = prefs.edit();
            if (!sameAccount) edit.clear();
            String since = call.getString("since", "");
            if (sameAccount && since.isEmpty()) since = prefs.getString("since", "");
            edit.putString("userId", user).putString("token", user.isEmpty() ? "" : token)
                .putString("origin", origin).putString("since", since)
                .putBoolean("localMode", call.getBoolean("localMode", false))
                .putBoolean("preview", call.getBoolean("preview", true))
                .putBoolean("sound", call.getBoolean("sound", true))
                .putBoolean("vibrate", call.getBoolean("vibrate", true))
                .putBoolean("callNotify", call.getBoolean("callNotify", true))
                .putBoolean("callQuick", call.getBoolean("callQuick", true))
                .putString("ringtoneKey", call.getString("ringtoneKey", "")).apply();
        }
        NativeCallNotifications.clearOtherAccounts(getContext(),user,origin);
        PulseKeepAliveService.configure(getContext(), PulseKeepAliveService.activityResumed);
        BackgroundMessagePoller.wakeForMessages();
        BackgroundMessagePoller.wakeForCalls();
        call.resolve();
    }
    private long expires(String token) {
        try {
            return new org.json.JSONObject(new String(android.util.Base64.decode(token.split("\\.")[1], android.util.Base64.URL_SAFE), java.nio.charset.StandardCharsets.UTF_8)).optLong("exp");
        } catch (Exception ignored) { return 0; }
    }
    @PluginMethod public void session(PluginCall call) {
        var prefs = getContext().getSharedPreferences("pulse_messaging", Context.MODE_PRIVATE);
        JSObject result = new JSObject();
        result.put("userId", prefs.getString("userId", ""));
        result.put("token", prefs.getString("token", ""));
        call.resolve(result);
    }
}
