package com.pulse.im;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "PulseFormInput")
public class FormInputPlugin extends Plugin {
    @PluginMethod public void setCredentialAutofill(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled"));
        getActivity().runOnUiThread(() -> {
            if (getActivity() instanceof MainActivity activity) activity.setCredentialAutofill(enabled);
            call.resolve();
        });
    }
}
