package com.pulse.im;

import android.os.Build;
import android.view.View;
import android.view.ContextThemeWrapper;
import android.widget.FrameLayout;
import android.webkit.WebView;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/** Checks editor policies without launching the app UI, a call or media capture. */
@RunWith(AndroidJUnit4.class)
public class FormInputPolicyTest {
    @Test public void floatingToolbarContainersDoNotInheritTheWindowBackground() {
        var instrumentation = InstrumentationRegistry.getInstrumentation();
        instrumentation.runOnMainSync(() -> {
            var context = new ContextThemeWrapper(instrumentation.getTargetContext(), R.style.AppTheme_NoActionBar);
            assertNull("Transparent toolbar containers must not acquire an opaque rectangle",
                new FrameLayout(context).getBackground());
            var window = context.obtainStyledAttributes(new int[] {android.R.attr.windowBackground});
            try {
                assertEquals(context.getColor(R.color.pulse_window_background), window.getColor(0, 0));
            } finally {window.recycle();}
        });
    }

    @Test public void ordinaryEditorsClearCredentialContextAndPasswordEditorsCanRestoreIt() {
        var instrumentation=InstrumentationRegistry.getInstrumentation();
        instrumentation.runOnMainSync(() -> {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
            var view=new WebView(instrumentation.getTargetContext());
            try {
                MainActivity.applyCredentialAutofill(view,false);
                assertEquals(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS,view.getImportantForAutofill());
                MainActivity.applyCredentialAutofill(view,true);
                assertEquals(View.IMPORTANT_FOR_AUTOFILL_AUTO,view.getImportantForAutofill());
                MainActivity.applyCredentialAutofill(view,false);
                assertEquals(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS,view.getImportantForAutofill());
            } finally {view.destroy();}
        });
    }
}
