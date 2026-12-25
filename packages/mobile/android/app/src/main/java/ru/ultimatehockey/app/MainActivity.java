package ru.ultimatehockey.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SecureSessionPlugin.class);
        registerPlugin(ApkUpdaterPlugin.class);
        registerPlugin(SocialLoginPlugin.class);
        AndroidSafeArea safeArea = new AndroidSafeArea();
        bridgeBuilder.addWebViewListener(safeArea);
        super.onCreate(savedInstanceState);
        if (bridge != null) safeArea.attach(bridge.getWebView());
    }
}
