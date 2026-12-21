package com.saathi.todo;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.text.InputType;
import android.view.Gravity;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.appcompat.app.AlertDialog;
import com.getcapacitor.Bridge;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Exposes {@code window.SaathiAndroidBridge} to the Capacitor WebView so all {@code /api/*}
 * requests resolve through {@link RemoteSyncClient} (online server sync + full offline
 * on-device fallback), sync status UI can be managed natively, and CSV exports save to Downloads.
 */
public final class SaathiWebBridge {
    private final Activity activity;
    private final Bridge bridge;
    private final SaathiDbStore store;
    private final RemoteSyncClient syncClient;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private volatile boolean destroyed = false;

    public SaathiWebBridge(Activity activity, Bridge bridge, SaathiDbStore store, RemoteSyncClient syncClient) {
        this.activity = activity;
        this.bridge = bridge;
        this.store = store;
        this.syncClient = syncClient;
    }

    public void shutdown() {
        destroyed = true;
        executor.shutdownNow();
    }

    public void notifyConnectivityChanged(boolean connected) {
        if (destroyed) return;
        if (connected && !store.getServerUrl().isEmpty()) {
            executor.execute(() -> {
                RemoteSyncClient.SyncResult result = syncClient.syncNow();
                pushStatusUpdateToJs(result.ok ? "online" : "offline-cached");
                if (result.ok) {
                    evalJs("window.dispatchEvent(new CustomEvent('saathi:android-synced'));");
                    refreshHomeWidgets();
                }
            });
        } else {
            pushStatusUpdateToJs(store.getServerUrl().isEmpty() ? "offline" : "offline-cached");
        }
    }

    public void triggerQuickAddFocus() {
        evalJs("window.__saathiFocusQuickAdd && window.__saathiFocusQuickAdd();");
    }

    private void refreshHomeWidgets() {
        if (destroyed) return;
        mainHandler.post(() -> {
            if (!destroyed) SaathiWidgetProvider.notifyDataChanged(activity);
        });
    }

    @JavascriptInterface
    public void callApi(String requestId, String method, String pathAndQuery, String headersJson, String body) {
        if (destroyed) return;
        executor.execute(() -> {
            SaathiApiResponse response;
            try {
                Map<String, String> headers = parseHeadersMap(headersJson);
                response = syncClient.handle(method, pathAndQuery, headers, body);
            } catch (Throwable t) {
                response = SaathiApiResponse.error(500, "Local request error: " + t.getMessage());
            }

            if (pathAndQuery != null && (pathAndQuery.startsWith("/api/tasks")
                    || pathAndQuery.startsWith("/api/auth/"))
                    && response.status >= 200 && response.status < 300) {
                refreshHomeWidgets();
            }

            String modeLabel = response.headers.get("X-Saathi-Mode");
            JSONObject bridgeJson = response.toBridgeJson(modeLabel);
            try {
                bridgeJson.put("statusMeta", store.getSyncStatusSummary());
            } catch (JSONException ignored) {
            }

            String js = "window.__saathiResolve && window.__saathiResolve("
                    + JSONObject.quote(requestId != null ? requestId : "")
                    + ", " + bridgeJson + ");";
            evalJs(js);
        });
    }

    @JavascriptInterface
    public String getSyncStatusJson() {
        return store.getSyncStatusSummary().toString();
    }

    @JavascriptInterface
    public void openSyncDialog() {
        if (destroyed) return;
        mainHandler.post(this::showSyncSettingsDialog);
    }

    @JavascriptInterface
    public void saveExportFile(String filename, String content) {
        if (destroyed) return;
        final String safeName = (filename == null || filename.trim().isEmpty())
                ? "saathi-export.csv"
                : filename.trim().replaceAll("[^a-zA-Z0-9._-]", "_");
        final String safeContent = content != null ? content : "";

        executor.execute(() -> {
            boolean saved = writeToDownloads(activity, safeName, safeContent);
            mainHandler.post(() -> Toast.makeText(
                    activity,
                    saved ? ("Saved " + safeName + " to Downloads") : "Could not save export file",
                    Toast.LENGTH_LONG
            ).show());
        });
    }

    private void showSyncSettingsDialog() {
        if (activity.isFinishing() || destroyed) return;

        JSONObject summary = store.getSyncStatusSummary();
        String currentUrl = SaathiDbStore.optString(summary, "serverUrl", "");
        String activeEmail = SaathiDbStore.optString(summary, "activeEmail", "");
        int pendingCount = summary.optInt("pendingCount", 0);
        long lastSyncAt = summary.optLong("lastSyncAt", 0L);
        String lastErr = SaathiDbStore.optString(summary, "lastSyncError", "");

        int padPx = dp(20);
        LinearLayout container = new LinearLayout(activity);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setPadding(padPx, dp(12), padPx, dp(4));

        TextView statusView = new TextView(activity);
        statusView.setTextSize(13f);
        statusView.setText(formatDialogStatus(currentUrl, activeEmail, pendingCount, lastSyncAt, lastErr));
        container.addView(statusView);

        TextView label = new TextView(activity);
        label.setTextSize(12f);
        label.setPadding(0, dp(14), 0, dp(4));
        label.setText("Server URL for multi-device sync (e.g. http://192.168.1.10:5173):");
        container.addView(label);

        EditText urlInput = new EditText(activity);
        urlInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        urlInput.setSingleLine(true);
        urlInput.setHint("Leave empty for Standalone Offline Mode");
        urlInput.setText(currentUrl);
        urlInput.setSelection(urlInput.getText().length());
        container.addView(urlInput);

        TextView helper = new TextView(activity);
        helper.setTextSize(11.5f);
        helper.setPadding(0, dp(6), 0, 0);
        helper.setText("Tip: All features work offline without a server URL. Add your PC or cloud server URL whenever you want to sync this email ID across devices.");
        container.addView(helper);

        AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("Saathi Sync & Offline Mode")
                .setView(container)
                .setPositiveButton("Save & Sync", null)
                .setNeutralButton("Offline Only", (d, which) -> {
                    store.setServerUrl("");
                    pushStatusUpdateToJs("offline");
                    Toast.makeText(activity, "Switched to Standalone Offline Mode", Toast.LENGTH_SHORT).show();
                })
                .setNegativeButton("Close", null)
                .create();

        dialog.setOnShowListener(d -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String entered = urlInput.getText() != null ? urlInput.getText().toString().trim() : "";
            String normalized = SaathiDbStore.normalizeServerUrl(entered);
            store.setServerUrl(normalized);

            if (normalized.isEmpty()) {
                pushStatusUpdateToJs("offline");
                Toast.makeText(activity, "Standalone Offline Mode active", Toast.LENGTH_SHORT).show();
                dialog.dismiss();
                return;
            }

            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(false);
            statusView.setText("Connecting to " + normalized + "...");
            executor.execute(() -> {
                RemoteSyncClient.SyncResult syncResult = syncClient.syncNow();
                RemoteSyncClient.ConnectionCheckResult connCheck =
                        syncResult.ok || syncResult.requiresAuth
                                ? new RemoteSyncClient.ConnectionCheckResult(true, !syncResult.requiresAuth, syncResult.message)
                                : syncClient.testConnection(normalized);

                mainHandler.post(() -> {
                    if (destroyed || activity.isFinishing()) return;
                    dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(true);
                    pushStatusUpdateToJs(syncResult.ok ? "online" : "offline-cached");
                    refreshHomeWidgets();
                    Toast.makeText(activity, connCheck.message, Toast.LENGTH_LONG).show();
                    if (syncResult.ok || syncResult.requiresAuth) {
                        dialog.dismiss();
                        bridge.reload();
                    } else {
                        JSONObject updated = store.getSyncStatusSummary();
                        statusView.setText(formatDialogStatus(
                                normalized,
                                SaathiDbStore.optString(updated, "activeEmail", ""),
                                updated.optInt("pendingCount", 0),
                                updated.optLong("lastSyncAt", 0L),
                                SaathiDbStore.optString(updated, "lastSyncError", "")
                        ));
                    }
                });
            });
        }));

        dialog.show();
    }

    private static String formatDialogStatus(
            String url, String activeEmail, int pendingCount, long lastSyncAt, String lastErr
    ) {
        StringBuilder sb = new StringBuilder();
        sb.append("Mode: ").append(url.isEmpty() ? "Standalone Offline (On-Device)" : "Multi-Device Sync (" + url + ")");
        sb.append("\nAccount: ").append(activeEmail.isEmpty() ? "Not signed in yet" : activeEmail);
        if (!url.isEmpty()) {
            sb.append("\nPending offline changes: ").append(pendingCount);
            if (lastSyncAt > 0L) {
                String formatted = new SimpleDateFormat("MMM d, h:mm a", Locale.getDefault()).format(new Date(lastSyncAt));
                sb.append("\nLast synced: ").append(formatted);
            }
            if (!lastErr.isEmpty()) {
                sb.append("\nStatus: ").append(lastErr);
            }
        } else if (pendingCount > 0) {
            sb.append("\nLocal changes ready for future sync: ").append(pendingCount);
        }
        return sb.toString();
    }

    private void pushStatusUpdateToJs(String mode) {
        JSONObject summary = store.getSyncStatusSummary();
        SaathiDbStore.putQuiet(summary, "mode", mode != null ? mode : "");
        evalJs("window.__saathiUpdateSyncStatus && window.__saathiUpdateSyncStatus(" + summary + ");");
    }

    private void evalJs(String js) {
        if (destroyed) return;
        mainHandler.post(() -> {
            if (destroyed || bridge == null || bridge.getWebView() == null) return;
            bridge.getWebView().evaluateJavascript(js, null);
        });
    }

    private int dp(int value) {
        return Math.round(value * activity.getResources().getDisplayMetrics().density);
    }

    private static Map<String, String> parseHeadersMap(String headersJson) {
        Map<String, String> map = new LinkedHashMap<>();
        if (headersJson == null || headersJson.trim().isEmpty()) return map;
        try {
            JSONObject obj = new JSONObject(headersJson);
            Iterator<String> keys = obj.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                String v = SaathiDbStore.optNullableString(obj, k);
                if (v != null) map.put(k, v);
            }
        } catch (JSONException ignored) {
        }
        return map;
    }

    private static boolean writeToDownloads(Context context, String filename, String content) {
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver resolver = context.getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
            values.put(MediaStore.Downloads.MIME_TYPE, "text/csv");
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri != null) {
                try (OutputStream os = resolver.openOutputStream(uri)) {
                    if (os != null) {
                        os.write(bytes);
                        return true;
                    }
                } catch (Exception ignored) {
                }
            }
        }

        File dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (dir == null) dir = context.getFilesDir();
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        File outFile = new File(dir, filename);
        try (FileOutputStream fos = new FileOutputStream(outFile)) {
            fos.write(bytes);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Injected into the WebView before app JavaScript starts so every same-origin {@code /api/*}
     * fetch routes seamlessly through {@link SaathiWebBridge}, CSV downloads save natively,
     * and a subtle floating sync status pill lets the user toggle Offline / Online Sync anytime.
     */
    public String getBootstrapScript() {
        return "(function(){\n"
                + "  if (window.__saathiAndroidPatched) return;\n"
                + "  window.__saathiAndroidPatched = true;\n"
                + "  var pending = Object.create(null);\n"
                + "  var seq = 0;\n"
                + "  var origFetch = window.fetch.bind(window);\n"
                + "  var lastStatus = null;\n"
                + "\n"
                + "  window.__saathiResolve = function(id, payload) {\n"
                + "    var entry = pending[id];\n"
                + "    if (!entry) return;\n"
                + "    delete pending[id];\n"
                + "    if (payload && payload.statusMeta) {\n"
                + "      window.__saathiUpdateSyncStatus(payload.statusMeta);\n"
                + "    }\n"
                + "    if (!payload || payload.networkError || !payload.status) {\n"
                + "      entry.reject(new TypeError((payload && payload.body) || 'Network error'));\n"
                + "      return;\n"
                + "    }\n"
                + "    try {\n"
                + "      var respHeaders = new Headers(payload.headers || {});\n"
                + "      entry.resolve(new Response(payload.body || '', { status: payload.status, headers: respHeaders }));\n"
                + "    } catch (e) {\n"
                + "      entry.reject(e);\n"
                + "    }\n"
                + "  };\n"
                + "\n"
                + "  window.fetch = async function(input, init) {\n"
                + "    var bridge = window.SaathiAndroidBridge;\n"
                + "    if (!bridge) return origFetch(input, init);\n"
                + "    var urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : String(input));\n"
                + "    var parsed;\n"
                + "    try { parsed = new URL(urlStr, window.location.href); } catch (e) { return origFetch(input, init); }\n"
                + "    if (parsed.origin !== window.location.origin || parsed.pathname.indexOf('/api/') !== 0) {\n"
                + "      return origFetch(input, init);\n"
                + "    }\n"
                + "    var method = (init && init.method) || (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET');\n"
                + "    var mergedHeaders = new Headers(typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined);\n"
                + "    if (init && init.headers) {\n"
                + "      new Headers(init.headers).forEach(function(v, k) { mergedHeaders.set(k, v); });\n"
                + "    }\n"
                + "    var headersObj = {};\n"
                + "    mergedHeaders.forEach(function(v, k) { headersObj[k] = v; });\n"
                + "    var bodyStr = '';\n"
                + "    if (init && init.body !== undefined && init.body !== null) {\n"
                + "      bodyStr = typeof init.body === 'string' ? init.body : String(init.body);\n"
                + "    } else if (typeof Request !== 'undefined' && input instanceof Request && method !== 'GET' && method !== 'HEAD') {\n"
                + "      try { bodyStr = await input.clone().text(); } catch (e) {}\n"
                + "    }\n"
                + "    var reqId = 'r_' + (++seq);\n"
                + "    return new Promise(function(resolve, reject) {\n"
                + "      pending[reqId] = { resolve: resolve, reject: reject };\n"
                + "      try {\n"
                + "        bridge.callApi(reqId, String(method || 'GET').toUpperCase(), parsed.pathname + parsed.search, JSON.stringify(headersObj), bodyStr);\n"
                + "      } catch (err) {\n"
                + "        delete pending[reqId];\n"
                + "        reject(err);\n"
                + "      }\n"
                + "    });\n"
                + "  };\n"
                + "\n"
                + "  document.addEventListener('click', function(ev) {\n"
                + "    var el = ev.target && ev.target.closest ? ev.target.closest('a[download]') : null;\n"
                + "    if (!el || !window.SaathiAndroidBridge) return;\n"
                + "    var href = el.getAttribute('href') || '';\n"
                + "    if (href.indexOf('blob:') === 0 || href.indexOf('data:') === 0) {\n"
                + "      ev.preventDefault();\n"
                + "      var fname = el.getAttribute('download') || 'saathi-export.csv';\n"
                + "      origFetch(href).then(function(r) { return r.text(); }).then(function(txt) {\n"
                + "        window.SaathiAndroidBridge.saveExportFile(fname, txt);\n"
                + "      }).catch(function(){});\n"
                + "    }\n"
                + "  }, true);\n"
                + "\n"
                + "  function applyPillAppearance(pill, dot, txt, meta) {\n"
                + "    var isDark = document.documentElement.classList.contains('dark');\n"
                + "    pill.style.background = isDark ? 'rgba(24,24,36,0.88)' : 'rgba(255,255,255,0.92)';\n"
                + "    pill.style.color = isDark ? '#e5e7eb' : '#1f2937';\n"
                + "    pill.style.borderColor = isDark ? 'rgba(139,92,246,0.35)' : 'rgba(99,102,241,0.25)';\n"
                + "    if (!meta || !meta.onlineConfigured) {\n"
                + "      dot.style.background = '#8b5cf6';\n"
                + "      txt.textContent = 'Offline • Sync';\n"
                + "    } else if (meta.lastSyncError || (meta.pendingCount && meta.pendingCount > 0)) {\n"
                + "      dot.style.background = '#f59e0b';\n"
                + "      txt.textContent = meta.pendingCount ? ('Pending ' + meta.pendingCount) : 'Offline Cache';\n"
                + "    } else {\n"
                + "      dot.style.background = '#10b981';\n"
                + "      txt.textContent = 'Synced';\n"
                + "    }\n"
                + "  }\n"
                + "\n"
                + "  function ensurePill() {\n"
                + "    if (!document.body) return null;\n"
                + "    var existing = document.getElementById('saathi-sync-pill');\n"
                + "    if (existing) return existing;\n"
                + "    var pill = document.createElement('button');\n"
                + "    pill.id = 'saathi-sync-pill';\n"
                + "    pill.type = 'button';\n"
                + "    pill.setAttribute('aria-label', 'Server Sync & Offline Settings');\n"
                + "    pill.style.cssText = 'position:fixed;right:12px;bottom:calc(env(safe-area-inset-bottom,0px) + 12px);z-index:9999;display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:9999px;border:1px solid rgba(99,102,241,0.25);font-family:system-ui,-apple-system,sans-serif;font-size:11px;font-weight:600;box-shadow:0 4px 14px rgba(15,23,42,0.12);backdrop-filter:blur(8px);cursor:pointer;opacity:0.94;';\n"
                + "    var dot = document.createElement('span');\n"
                + "    dot.id = 'saathi-sync-dot';\n"
                + "    dot.style.cssText = 'width:7px;height:7px;border-radius:9999px;display:inline-block;';\n"
                + "    var txt = document.createElement('span');\n"
                + "    txt.id = 'saathi-sync-text';\n"
                + "    pill.appendChild(dot);\n"
                + "    pill.appendChild(txt);\n"
                + "    pill.addEventListener('click', function() {\n"
                + "      if (window.SaathiAndroidBridge) window.SaathiAndroidBridge.openSyncDialog();\n"
                + "    });\n"
                + "    document.body.appendChild(pill);\n"
                + "    try {\n"
                + "      if (!lastStatus && window.SaathiAndroidBridge) {\n"
                + "        lastStatus = JSON.parse(window.SaathiAndroidBridge.getSyncStatusJson());\n"
                + "      }\n"
                + "    } catch (e) {}\n"
                + "    applyPillAppearance(pill, dot, txt, lastStatus);\n"
                + "    new MutationObserver(function() {\n"
                + "      applyPillAppearance(pill, dot, txt, lastStatus);\n"
                + "    }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });\n"
                + "    return pill;\n"
                + "  }\n"
                + "\n"
                + "  window.__saathiUpdateSyncStatus = function(meta) {\n"
                + "    if (meta) lastStatus = meta;\n"
                + "    var pill = ensurePill();\n"
                + "    if (!pill) return;\n"
                + "    var dot = document.getElementById('saathi-sync-dot');\n"
                + "    var txt = document.getElementById('saathi-sync-text');\n"
                + "    if (dot && txt) applyPillAppearance(pill, dot, txt, lastStatus);\n"
                + "  };\n"
                + "\n"
                + "  window.__saathiFocusQuickAdd = function() {\n"
                + "    var attempts = 0;\n"
                + "    function tryFocus() {\n"
                + "      attempts++;\n"
                + "      var input = document.querySelector('input[aria-label=\\'New task\\']');\n"
                + "      if (input) {\n"
                + "        try {\n"
                + "          input.scrollIntoView({ behavior: 'smooth', block: 'center' });\n"
                + "          input.focus();\n"
                + "        } catch (e) {}\n"
                + "        return;\n"
                + "      }\n"
                + "      if (attempts < 25) {\n"
                + "        setTimeout(tryFocus, 120);\n"
                + "      }\n"
                + "    }\n"
                + "    tryFocus();\n"
                + "  };\n"
                + "\n"
                + "  if (document.readyState === 'loading') {\n"
                + "    document.addEventListener('DOMContentLoaded', ensurePill);\n"
                + "  } else {\n"
                + "    ensurePill();\n"
                + "  }\n"
                + "})();\n";
    }
}
