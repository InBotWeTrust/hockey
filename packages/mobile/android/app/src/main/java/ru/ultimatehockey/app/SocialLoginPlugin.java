package ru.ultimatehockey.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.vk.id.AccessToken;
import com.vk.id.VKID;
import com.vk.id.VKIDAuthFail;
import com.vk.id.auth.AuthCodeData;
import com.vk.id.auth.VKIDAuthCallback;
import com.vk.id.auth.VKIDAuthParams;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

@CapacitorPlugin(name = "SocialLogin")
public final class SocialLoginPlugin extends Plugin {
    private static final String[] TELEGRAM = {"org.telegram.messenger", "org.telegram.messenger.web"};
    private static boolean vkInitialized;

    private boolean installed(String name) {
        try {
            return getContext().getPackageManager().getApplicationInfo(name, 0).enabled;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    private String telegramPackage() {
        for (String name : TELEGRAM) if (installed(name)) return name;
        return null;
    }

    @PluginMethod
    public void openMax(PluginCall call) {
        String id = call.getString("attemptId", "");
        if (!id.matches("[a-zA-Z0-9_-]{32}")) { call.reject("INVALID_ATTEMPT"); return; }
        Uri target = Uri.parse("https://max.ru/id101602099457_2_bot?start=uh_" + id);
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(new Intent(Intent.ACTION_VIEW, target).setPackage("ru.oneme.app"));
                call.resolve();
            } catch (ActivityNotFoundException | SecurityException e) {
                call.reject("MAX_UNAVAILABLE");
            }
        });
    }

    @PluginMethod
    public void availability(PluginCall call) {
        JSObject result = new JSObject();
        if ("telegram".equals(call.getString("provider")) && telegramPackage() != null) {
            if ("0".equals(BuildConfig.TELEGRAM_ID)) { call.reject("NOT_CONFIGURED"); return; }
            result.put("clientId", BuildConfig.TELEGRAM_ID);
        } else if ("vk".equals(call.getString("provider")) && installed("com.vkontakte.android")) {
            if (!BuildConfig.VK_CONFIGURED) { call.reject("NOT_CONFIGURED"); return; }
            result.put("clientId", BuildConfig.VK_ID);
        }
        call.resolve(result);
    }

    @PluginMethod
    public void open(PluginCall call) {
        String challenge = call.getString("challenge", "");
        if (!challenge.matches("[a-zA-Z0-9_-]{43}")) { call.reject("INVALID_CHALLENGE"); return; }
        if ("telegram".equals(call.getString("provider"))) {
            new Thread(() -> openTelegram(call, challenge), "TelegramLogin").start();
        } else if ("vk".equals(call.getString("provider")) && BuildConfig.VK_CONFIGURED) {
            getActivity().runOnUiThread(() -> openVk(call, challenge));
        } else call.reject("NOT_CONFIGURED");
    }

    // Telegram Android cross-app protocol. The server holds the verifier across process death.
    private void openTelegram(PluginCall call, String challenge) {
        HttpURLConnection connection = null;
        try {
            String name = telegramPackage();
            if (name == null) { call.reject("NOT_INSTALLED"); return; }
            String id = BuildConfig.TELEGRAM_ID;
            Uri endpoint = Uri.parse("https://oauth.telegram.org/crossapp").buildUpon()
                .appendQueryParameter("client_id", id).appendQueryParameter("response_type", "code")
                .appendQueryParameter("scope", "openid profile")
                .appendQueryParameter("redirect_uri", "https://" + BuildConfig.TELEGRAM_LOGIN_HOST + "/tglogin")
                .appendQueryParameter("android_sdk", "1").appendQueryParameter("code_challenge", challenge)
                .appendQueryParameter("code_challenge_method", "S256").build();
            connection = (HttpURLConnection) new URL(endpoint.toString()).openConnection();
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(12000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Accept", "application/json");
            if (connection.getResponseCode() != 200) { call.reject("TELEGRAM_UNAVAILABLE"); return; }
            StringBuilder body = new StringBuilder();
            try (BufferedReader input = new BufferedReader(new InputStreamReader(connection.getInputStream()))) {
                String line;
                while ((line = input.readLine()) != null) body.append(line);
            }
            JSONObject json = new JSONObject(body.toString());
            String url = json.optString("url");
            if (url.isEmpty()) url = json.getJSONObject("result").getString("url");
            Uri target = Uri.parse(url);
            if (!"tg".equals(target.getScheme()) && !("https".equals(target.getScheme()) && "t.me".equals(target.getHost()))) { call.reject("BAD_TELEGRAM_URL"); return; }
            getActivity().runOnUiThread(() -> {
                try {
                    getActivity().startActivity(new Intent(Intent.ACTION_VIEW, target).setPackage(name));
                    call.resolve(new JSObject().put("status", "opened"));
                } catch (ActivityNotFoundException | SecurityException e) { call.reject("NOT_INSTALLED"); }
            });
        } catch (Exception e) { call.reject("TELEGRAM_UNAVAILABLE"); }
        finally { if (connection != null) connection.disconnect(); }
    }

    private void openVk(PluginCall call, String challenge) {
        try {
            if (!vkInitialized) {
                VKID.Companion.init(getContext().getApplicationContext());
                vkInitialized = true;
            }
            VKIDAuthParams.Builder builder = new VKIDAuthParams.Builder();
            builder.setCodeChallenge(challenge);
            VKID.Companion.getInstance().authorize(getActivity(), new VKIDAuthCallback() {
                @Override public void onAuthCode(AuthCodeData data, boolean complete) {
                    if (!complete) return;
                    JSObject response = new JSObject();
                    response.put("status", "code");
                    response.put("code", data.getCode());
                    response.put("deviceId", data.getDeviceId());
                    call.resolve(response);
                }
                @Override public void onAuth(AccessToken token) { call.reject("UNEXPECTED_TOKEN"); }
                @Override public void onFail(VKIDAuthFail failure) {
                    if (failure instanceof VKIDAuthFail.Canceled) call.resolve(new JSObject().put("status", "cancelled"));
                    else call.reject("VK_UNAVAILABLE");
                }
            }, builder.build());
        } catch (Exception e) { call.reject("VK_UNAVAILABLE"); }
    }
}
