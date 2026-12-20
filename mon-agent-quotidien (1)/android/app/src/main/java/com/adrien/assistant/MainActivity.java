package com.adrien.assistant;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.ContactsContract;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int REQUEST_CODE_STARTUP_PERMISSIONS = 1042;
    private static final int REQUEST_CODE_PICK_CONTACT_PERMISSION = 1043;
    private static final int REQUEST_CODE_PICK_CONTACT = 1044;
    private boolean hasRequestedStartupPermissions = false;
    private String pendingOverlayActionJson = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().addJavascriptInterface(
                new AdrienAndroidJsBridge(),
                "AdrienAndroid"
            );
        }

        requestRequiredRuntimePermissionsOnLaunch(false);
        handleOverlayIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleOverlayIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        notifyWebPermissionsUpdated();
    }

    private void handleOverlayIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        String mode = intent.getStringExtra(AdrienOverlayService.EXTRA_OVERLAY_ACTION);
        if (mode == null || mode.trim().isEmpty()) {
            return;
        }
        String prompt = intent.getStringExtra(AdrienOverlayService.EXTRA_OVERLAY_PROMPT);
        intent.removeExtra(AdrienOverlayService.EXTRA_OVERLAY_ACTION);
        intent.removeExtra(AdrienOverlayService.EXTRA_OVERLAY_PROMPT);

        try {
            JSONObject detail = new JSONObject();
            detail.put("mode", mode.trim());
            if (prompt != null && !prompt.trim().isEmpty()) {
                detail.put("prompt", prompt.trim());
            }
            pendingOverlayActionJson = detail.toString();

            if (getBridge() != null && getBridge().getWebView() != null) {
                final WebView webView = getBridge().getWebView();
                final String script = "window.dispatchEvent(new CustomEvent('adrien:overlay-action', { detail: "
                    + pendingOverlayActionJson + " }));";
                webView.post(() -> webView.evaluateJavascript(script, null));
            }
        } catch (Exception ignored) {
            // Ignore malformed overlay payload
        }
    }

    private void requestRequiredRuntimePermissionsOnLaunch(boolean force) {
        if (hasRequestedStartupPermissions && !force) {
            return;
        }

        List<String> permissionsToRequest = new ArrayList<>();

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            permissionsToRequest.add(Manifest.permission.RECORD_AUDIO);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            permissionsToRequest.add(Manifest.permission.POST_NOTIFICATIONS);
        }

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_CONTACTS)
                != PackageManager.PERMISSION_GRANTED) {
            permissionsToRequest.add(Manifest.permission.READ_CONTACTS);
        }

        hasRequestedStartupPermissions = true;

        if (!permissionsToRequest.isEmpty()) {
            ActivityCompat.requestPermissions(
                this,
                permissionsToRequest.toArray(new String[0]),
                REQUEST_CODE_STARTUP_PERMISSIONS
            );
        }
    }

    private void launchNativeContactPicker() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_CONTACTS)
                != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(
                this,
                new String[] { Manifest.permission.READ_CONTACTS },
                REQUEST_CODE_PICK_CONTACT_PERMISSION
            );
            return;
        }

        Intent intent = new Intent(
            Intent.ACTION_PICK,
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI
        );
        startActivityForResult(intent, REQUEST_CODE_PICK_CONTACT);
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode,
            @NonNull String[] permissions,
            @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_CODE_STARTUP_PERMISSIONS) {
            notifyWebPermissionsUpdated();
        } else if (requestCode == REQUEST_CODE_PICK_CONTACT_PERMISSION) {
            notifyWebPermissionsUpdated();
            boolean granted = grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (granted) {
                launchNativeContactPicker();
            } else {
                notifyContactPickResult("permission_denied", "", "");
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST_CODE_PICK_CONTACT) {
            return;
        }

        if (resultCode != Activity.RESULT_OK || data == null || data.getData() == null) {
            notifyContactPickResult("cancelled", "", "");
            return;
        }

        Uri contactUri = data.getData();
        String[] projection = new String[] {
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        };

        try (Cursor cursor = getContentResolver().query(contactUri, projection, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int nameIdx = cursor.getColumnIndex(
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME
                );
                int phoneIdx = cursor.getColumnIndex(
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                );
                String pickedName = nameIdx >= 0 ? cursor.getString(nameIdx) : "";
                String pickedPhone = phoneIdx >= 0 ? cursor.getString(phoneIdx) : "";
                if (pickedName != null && pickedPhone != null
                        && !pickedName.trim().isEmpty() && !pickedPhone.trim().isEmpty()) {
                    notifyContactPickResult("picked", pickedName.trim(), pickedPhone.trim());
                    return;
                }
            }
        } catch (Exception ignored) {
            // Fall through to cancelled
        }

        notifyContactPickResult("cancelled", "", "");
    }

    private void notifyContactPickResult(String status, String name, String phone) {
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        final WebView webView = getBridge().getWebView();
        try {
            JSONObject detail = new JSONObject();
            detail.put("status", status);
            detail.put("name", name);
            detail.put("phone", phone);
            final String script = "window.dispatchEvent(new CustomEvent('adrien:contact-pick-result', { detail: "
                + detail.toString() + " }));";
            webView.post(() -> webView.evaluateJavascript(script, null));
        } catch (Exception ignored) {
            // Ignore serialization failure
        }
    }

    private void notifyWebPermissionsUpdated() {
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        final WebView webView = getBridge().getWebView();
        webView.post(() ->
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('adrien:android-permissions-updated'));",
                null
            )
        );
    }

    private void launchAndroidAppDetailsSettings() {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.fromParts("package", getPackageName(), null));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(intent);
    }

    private void launchAndroidOverlaySettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            return;
        }
        launchAndroidAppDetailsSettings();
    }

    private boolean checkCanDrawOverlays() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this);
    }

    private String startOverlayServiceInternal(String configJson) {
        if (!checkCanDrawOverlays()) {
            launchAndroidOverlaySettings();
            return "permission_required";
        }
        Intent serviceIntent = new Intent(this, AdrienOverlayService.class);
        if (configJson != null && !configJson.trim().isEmpty()) {
            serviceIntent.putExtra(AdrienOverlayService.EXTRA_AVATAR_CONFIG, configJson);
        }
        ContextCompat.startForegroundService(this, serviceIntent);
        return "started";
    }

    private void updateOverlayServiceConfigInternal(String configJson) {
        if (!AdrienOverlayService.isRunning || configJson == null || configJson.trim().isEmpty()) {
            return;
        }
        Intent serviceIntent = new Intent(this, AdrienOverlayService.class);
        serviceIntent.setAction(AdrienOverlayService.ACTION_UPDATE_CONFIG);
        serviceIntent.putExtra(AdrienOverlayService.EXTRA_AVATAR_CONFIG, configJson);
        startService(serviceIntent);
    }

    private void stopOverlayServiceInternal() {
        Intent serviceIntent = new Intent(this, AdrienOverlayService.class);
        stopService(serviceIntent);
    }

    private final class AdrienAndroidJsBridge {
        @JavascriptInterface
        public void requestRuntimePermissions() {
            runOnUiThread(() -> requestRequiredRuntimePermissionsOnLaunch(true));
        }

        @JavascriptInterface
        public void pickContact() {
            runOnUiThread(MainActivity.this::launchNativeContactPicker);
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(MainActivity.this::launchAndroidAppDetailsSettings);
        }

        @JavascriptInterface
        public void openOverlaySettings() {
            runOnUiThread(MainActivity.this::launchAndroidOverlaySettings);
        }

        @JavascriptInterface
        public boolean canDrawOverlays() {
            return checkCanDrawOverlays();
        }

        @JavascriptInterface
        public boolean isOverlayServiceRunning() {
            return AdrienOverlayService.isRunning;
        }

        @JavascriptInterface
        public String startOverlayAssistant(String configJson) {
            if (!checkCanDrawOverlays()) {
                runOnUiThread(MainActivity.this::launchAndroidOverlaySettings);
                return "permission_required";
            }
            runOnUiThread(() -> startOverlayServiceInternal(configJson));
            return "started";
        }

        @JavascriptInterface
        public void updateOverlayConfig(String configJson) {
            runOnUiThread(() -> updateOverlayServiceConfigInternal(configJson));
        }

        @JavascriptInterface
        public void stopOverlayAssistant() {
            runOnUiThread(MainActivity.this::stopOverlayServiceInternal);
        }

        @JavascriptInterface
        public String consumePendingOverlayAction() {
            String value = pendingOverlayActionJson;
            pendingOverlayActionJson = null;
            return value != null ? value : "";
        }

        @JavascriptInterface
        public String getRuntimePermissionsStatus() {
            JSONObject status = new JSONObject();
            try {
                boolean micGranted = ContextCompat.checkSelfPermission(
                    MainActivity.this,
                    Manifest.permission.RECORD_AUDIO
                ) == PackageManager.PERMISSION_GRANTED;

                boolean notifGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                    || ContextCompat.checkSelfPermission(
                        MainActivity.this,
                        Manifest.permission.POST_NOTIFICATIONS
                    ) == PackageManager.PERMISSION_GRANTED;

                boolean contactsGranted = ContextCompat.checkSelfPermission(
                    MainActivity.this,
                    Manifest.permission.READ_CONTACTS
                ) == PackageManager.PERMISSION_GRANTED;

                boolean overlayGranted = checkCanDrawOverlays();

                status.put("microphone", micGranted ? "granted" : "denied");
                status.put("notifications", notifGranted ? "granted" : "denied");
                status.put("contacts", contactsGranted ? "granted" : "denied");
                status.put("overlay", overlayGranted ? "granted" : "denied");
                status.put("overlayServiceRunning", AdrienOverlayService.isRunning);
            } catch (Exception ignored) {
                // Return partial JSON object
            }
            return status.toString();
        }
    }
}
