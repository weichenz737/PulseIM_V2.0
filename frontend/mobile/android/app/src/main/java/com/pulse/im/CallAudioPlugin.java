package com.pulse.im;

import android.content.Context;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.net.Uri;
import java.io.File;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Own the communication route while WebView is running a call. */
@CapacitorPlugin(name = "PulseCallAudio")
public class CallAudioPlugin extends Plugin {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private AudioManager audio;
    private boolean active;
    private boolean requestedSpeaker;
    private int previousMode = AudioManager.MODE_NORMAL;
    private boolean previousSpeaker;

    // WebRTC can reset the route after opening its audio device. Check only
    // during calls, and avoid setters when the requested route is already active.
    private final Runnable maintainRoute = new Runnable() {
        @Override public void run() {
            if (!active) return;
            try { applyRoute(); }
            catch (RuntimeException e) { Log.w("PulseCallAudio", "Cannot maintain call route", e); }
            handler.postDelayed(this, 1000);
        }
    };

    @Override public void load() {
        audio = (AudioManager) getContext().getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
    }

    @PluginMethod public void setRoute(PluginCall call) {
        handler.post(() -> {
            if (audio == null) { call.reject("Audio service is unavailable"); return; }
            try {
                if (!active) {
                    previousMode = audio.getMode();
                    previousSpeaker = audio.isSpeakerphoneOn();
                }
                active = true;
                requestedSpeaker = Boolean.TRUE.equals(call.getBoolean("speaker", true));
                applyRoute();
                handler.removeCallbacks(maintainRoute);
                handler.postDelayed(maintainRoute, 250);
                call.resolve(state());
            } catch (RuntimeException e) { call.reject("Cannot select call audio output", e); }
        });
    }

    @SuppressWarnings("deprecation")
    private void applyRoute() {
        if (!active || audio == null || audio.getMode() == AudioManager.MODE_IN_CALL) return;
        if (audio.getMode() != AudioManager.MODE_IN_COMMUNICATION) audio.setMode(AudioManager.MODE_IN_COMMUNICATION);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            int target = requestedSpeaker ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
            AudioDeviceInfo chosen = null;
            for (AudioDeviceInfo device : audio.getAvailableCommunicationDevices()) {
                if (device.getType() == target) { chosen = device; break; }
            }
            // Tablets may not have an earpiece; use their built-in speaker.
            if (chosen == null && !requestedSpeaker) {
                for (AudioDeviceInfo device : audio.getAvailableCommunicationDevices()) {
                    if (device.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) { chosen = device; break; }
                }
            }
            AudioDeviceInfo current = audio.getCommunicationDevice();
            if (chosen == null) throw new IllegalStateException("Requested audio device is unavailable");
            if ((current == null || current.getId() != chosen.getId()) && !audio.setCommunicationDevice(chosen)) {
                throw new IllegalStateException("Audio device selection was rejected");
            }
        } else if (audio.isSpeakerphoneOn() != requestedSpeaker) {
            audio.setSpeakerphoneOn(requestedSpeaker);
        }
    }

    private MediaPlayer ringback;
    private PluginCall preparing;

    @PluginMethod public void playRingback(PluginCall call) {
        handler.post(() -> {
            try {
                if (!active) { call.reject("Call audio route is inactive"); return; }
                Uri uri = Uri.parse(call.getString("uri", ""));
                File cache = new File(getContext().getCacheDir(), "call-ringback").getCanonicalFile();
                File source = new File(uri.getPath()).getCanonicalFile();
                if (!"file".equals(uri.getScheme()) || !cache.equals(source.getParentFile())) {
                    call.reject("Invalid ringback file"); return;
                }
                stopPlayer();
                MediaPlayer player = new MediaPlayer();
                ringback = player;
                preparing = call;
                player.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
                player.setDataSource(source.getPath());
                player.setLooping(true);
                player.setOnPreparedListener(ready -> {
                    if (ringback != ready || preparing != call) return;
                    preparing = null;
                    if (active) ready.start();
                    call.resolve();
                });
                player.setOnErrorListener((failed, what, extra) -> {
                    if (ringback == failed) {
                        if (preparing == call) { preparing = null; call.reject("Unable to play ringback"); }
                        stopPlayer();
                    }
                    return true;
                });
                player.prepareAsync();
            } catch (Exception e) { preparing = null; stopPlayer(); call.reject("Cannot play ringback", e); }
        });
    }

    private void stopPlayer() {
        if (preparing != null) { preparing.resolve(); preparing = null; }
        if (ringback == null) return;
        ringback.release();
        ringback = null;
    }

    @PluginMethod public void stopRingback(PluginCall call) {
        handler.post(() -> { stopPlayer(); call.resolve(); });
    }

    @PluginMethod public void endCall(PluginCall call) {
        handler.post(() -> {
            try { releaseRoute(); call.resolve(state()); }
            catch (RuntimeException e) { call.reject("Cannot restore audio output", e); }
        });
    }

    @SuppressWarnings("deprecation")
    private void releaseRoute() {
        handler.removeCallbacks(maintainRoute);
        stopPlayer();
        if (!active || audio == null) return;
        active = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) audio.clearCommunicationDevice();
        else audio.setSpeakerphoneOn(previousSpeaker);
        if (audio.getMode() == AudioManager.MODE_IN_COMMUNICATION) {
            audio.setMode(previousMode == AudioManager.MODE_IN_COMMUNICATION ? AudioManager.MODE_NORMAL : previousMode);
        }
    }

    @PluginMethod public void getState(PluginCall call) {
        handler.post(() -> call.resolve(state()));
    }

    @SuppressWarnings("deprecation")
    private JSObject state() {
        JSObject result = new JSObject();
        result.put("active", active);
        result.put("requestedSpeaker", requestedSpeaker);
        result.put("mode", audio == null ? -1 : audio.getMode());
        result.put("speakerOn", audio != null && audio.isSpeakerphoneOn());
        if (audio != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AudioDeviceInfo device = audio.getCommunicationDevice();
            result.put("deviceType", device == null ? -1 : device.getType());
        }
        return result;
    }

    @Override protected void handleOnResume() {
        super.handleOnResume();
        if (active) { handler.removeCallbacks(maintainRoute); handler.post(maintainRoute); }
    }

    @Override protected void handleOnDestroy() {
        releaseRoute();
        super.handleOnDestroy();
    }
}
