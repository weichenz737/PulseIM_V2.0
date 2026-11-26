package com.pulse.im;

import android.os.Build;
import android.view.View;
import android.webkit.WebView;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/** Checks only native autofill flags; never launches the app UI, a call or media capture. */
@RunWith(AndroidJUnit4.class)
public class FormInputPolicyTest {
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
