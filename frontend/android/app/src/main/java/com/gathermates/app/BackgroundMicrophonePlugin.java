package com.gathermates.app;

import android.content.Intent;
import android.os.Build;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "BackgroundMicrophone")
public class BackgroundMicrophonePlugin extends Plugin {
    @PluginMethod
    public void setActive(PluginCall call) {
        boolean active = call.getBoolean("active", false);
        Intent intent = new Intent(getContext(), BackgroundMicrophoneService.class);
        if (active) {
            intent.setAction(BackgroundMicrophoneService.ACTION_START);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) getContext().startForegroundService(intent);
            else getContext().startService(intent);
        } else {
            getContext().stopService(intent);
        }
        call.resolve();
    }
}
