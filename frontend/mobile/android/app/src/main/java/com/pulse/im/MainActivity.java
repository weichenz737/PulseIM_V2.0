package com.pulse.im;

import android.graphics.Color;
import android.view.View;
import android.view.ActionMode;
import android.view.autofill.AutofillManager;
import android.graphics.Rect;
import android.os.SystemClock;
import android.util.Log;
import androidx.activity.OnBackPressedCallback;
import android.view.ViewTreeObserver;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import android.os.Bundle;
import android.os.Build;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String DEFAULT_BACKGROUND_COLOR = "#edf5ff";
    private boolean credentialAutofill;
    private ViewTreeObserver.OnGlobalLayoutListener keyboardViewportListener;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FormInputPlugin.class);
        registerPlugin(MediaGalleryPlugin.class);
        registerPlugin(CallAudioPlugin.class);
        registerPlugin(StorageInfoPlugin.class);
        registerPlugin(SystemBarPlugin.class);
        registerPlugin(UpdaterPlugin.class);
        registerPlugin(PulseBadge.class);
        registerPlugin(PulseNotificationsPlugin.class);
        super.onCreate(savedInstanceState);
        // Keep the edge-to-edge decision after BridgeActivity has initialized
        // its window. Some MIUI/HyperOS builds otherwise restore the default
        // fitting mode during the parent onCreate and leave a black inset.
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            // Xiaomi devices may add a black contrast scrim over a transparent
            // status bar even when the app supplies the backdrop itself.
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        WebView webView = getBridge().getWebView();
        // The app starts in light mode. A persisted dark shell color from an
        // older launch must not appear between the splash and the first frame.
        int backgroundColor = parseColorOrDefault(DEFAULT_BACKGROUND_COLOR);
        webView.setBackgroundColor(backgroundColor);
        getWindow().getDecorView().setBackgroundColor(backgroundColor);
        setCredentialAutofill(false);
        WebSettings webSettings = webView.getSettings();
        // Debug connects to the local HTTP/WS services from bundled HTTPS pages.
        // Keep the default mixed-content restriction in release builds.
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            webSettings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            webSettings.setAlgorithmicDarkeningAllowed(false);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            webSettings.setForceDark(WebSettings.FORCE_DARK_OFF);
        }
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        observeKeyboardViewport(webView);
        // Keep system back independent of plugin-response traffic (database,
        // notifications and HTTP). The page still owns modal/keyboard rules.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                long started = SystemClock.uptimeMillis();
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('pulse:android-system-back',{cancelable:true}))",
                    result -> {
                        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0)
                            Log.d("PulseBack", "page dispatch "
                            + (SystemClock.uptimeMillis() - started) + "ms");
                        if ("false".equals(result)) return;
                        // Before the web shell is ready, use the Activity's
                        // normal fallback without calling this callback again.
                        setEnabled(false);
                        try { getOnBackPressedDispatcher().onBackPressed(); }
                        finally { setEnabled(true); }
                    }
                );
            }
        });
    }

    void setCredentialAutofill(boolean enabled) {
        credentialAutofill = enabled;
        if (getBridge() != null) applyCredentialAutofill(getBridge().getWebView(), enabled);
    }

    static void applyCredentialAutofill(WebView webView, boolean enabled) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            webView.setImportantForAutofill(enabled ? View.IMPORTANT_FOR_AUTOFILL_AUTO : View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
            if (!enabled) {
                AutofillManager manager = webView.getContext().getSystemService(AutofillManager.class);
                if (manager != null) manager.cancel();
            }
        }
    }

    @Override public void onActionModeStarted(ActionMode mode) {
        super.onActionModeStarted(mode);
        if (!credentialAutofill && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) mode.getMenu().removeItem(android.R.id.autofill);
    }

    @Override public void onResume() {
        super.onResume();
        PulseKeepAliveService.activityResumed = true;
        PulseKeepAliveService.configure(this, true);
    }

    @Override protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }

    @Override public void onPause() {
        PulseKeepAliveService.activityResumed = false;
        BackgroundMessagePoller.wakeForMessages();
        BackgroundMessagePoller.wakeForCalls();
        super.onPause();
    }

    // IME toolbars can change the occluded area without another keyboard
    // animation callback. Measure the real visible frame on every layout.
    private void observeKeyboardViewport(WebView webView) {
        final int[] previous = { -1, -1 };
        keyboardViewportListener = () -> {
            Rect frame = new Rect();
            webView.getWindowVisibleDisplayFrame(frame);
            int[] location = new int[2];
            webView.getLocationOnScreen(location);
            int height = Math.max(0, Math.min(webView.getHeight(), frame.bottom - location[1]));
            WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(webView);
            boolean open = insets != null && insets.isVisible(WindowInsetsCompat.Type.ime());
            int visible = open ? height : 0;
            if (visible == previous[0] && webView.getHeight() == previous[1]) return;
            previous[0] = visible;
            previous[1] = webView.getHeight();
            webView.evaluateJavascript("(()=>{const r=document.documentElement;const h=" + visible
                + "/window.devicePixelRatio;if(h>0)r.style.setProperty('--pulse-native-visible-height',h+'px');"
                + "else r.style.removeProperty('--pulse-native-visible-height');"
                + "window.dispatchEvent(new CustomEvent('pulse:native-viewport'));})()", null);
        };
        webView.getViewTreeObserver().addOnGlobalLayoutListener(keyboardViewportListener);
    }

    @Override
    public void onDestroy() {
        if (keyboardViewportListener != null && getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().getViewTreeObserver().removeOnGlobalLayoutListener(keyboardViewportListener);
        }
        super.onDestroy();
    }

    private static int parseColorOrDefault(String value) {
        try {
            return Color.parseColor(value);
        } catch (IllegalArgumentException exception) {
            return Color.parseColor(DEFAULT_BACKGROUND_COLOR);
        }
    }
}
