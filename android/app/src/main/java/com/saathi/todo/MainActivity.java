package com.saathi.todo;

import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.annotation.NonNull;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

public class MainActivity extends BridgeActivity {
    private SaathiDbStore store;
    private SaathiWebBridge webBridge;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;
    private volatile boolean pendingQuickAdd = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        store = SaathiDbStore.shared(getFilesDir());
        LocalApiHandler localApi = new LocalApiHandler(store);
        RemoteSyncClient syncClient = new RemoteSyncClient(store, localApi);
        webBridge = new SaathiWebBridge(this, getBridge(), store, syncClient);
        pendingQuickAdd = isQuickAddIntent(getIntent());

        WebView webView = getBridge().getWebView();
        webView.stopLoading();
        webView.addJavascriptInterface(webBridge, "SaathiAndroidBridge");

        final String bootstrapScript = webBridge.getBootstrapScript();
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(
                    webView,
                    bootstrapScript,
                    Collections.singleton("*")
            );
        }

        // Also inject shim into the HTML document as fallback on WebViews without DOCUMENT_START_SCRIPT
        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse response = super.shouldInterceptRequest(view, request);
                if (response == null || request == null || request.getUrl() == null) {
                    return response;
                }
                String path = request.getUrl().getPath();
                boolean isIndex = path == null || path.isEmpty() || "/".equals(path) || "/index.html".equals(path);
                if (!isIndex || !"text/html".equalsIgnoreCase(response.getMimeType())) {
                    return response;
                }
                return injectBootstrapIntoHtml(response, bootstrapScript);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (pendingQuickAdd && webBridge != null) {
                    pendingQuickAdd = false;
                    webBridge.triggerQuickAddFocus();
                }
            }
        });

        registerNetworkObserver();
        webView.loadUrl(getBridge().getAppUrl());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (isQuickAddIntent(intent)) {
            boolean needsReload = store != null && store.consumeWidgetDirtyForWebView();
            if (needsReload && getBridge() != null) {
                pendingQuickAdd = true;
                getBridge().reload();
            } else if (webBridge != null) {
                pendingQuickAdd = false;
                webBridge.triggerQuickAddFocus();
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (store != null && store.consumeWidgetDirtyForWebView() && getBridge() != null) {
            getBridge().reload();
        }
        SaathiWidgetProvider.notifyDataChanged(this);
    }

    private static boolean isQuickAddIntent(Intent intent) {
        return intent != null && SaathiWidgetProvider.SAATHI_ACTION_QUICK_ADD.equals(
                intent.getStringExtra(SaathiWidgetProvider.EXTRA_SAATHI_ACTION));
    }

    @Override
    public void onDestroy() {
        unregisterNetworkObserver();
        if (webBridge != null) {
            webBridge.shutdown();
        }
        super.onDestroy();
    }

    private void registerNetworkObserver() {
        try {
            connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (connectivityManager == null) return;
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(@NonNull Network network) {
                    if (webBridge != null) webBridge.notifyConnectivityChanged(true);
                }

                @Override
                public void onLost(@NonNull Network network) {
                    if (webBridge != null) webBridge.notifyConnectivityChanged(false);
                }
            };
            connectivityManager.registerDefaultNetworkCallback(networkCallback);
        } catch (Exception ignored) {
        }
    }

    private void unregisterNetworkObserver() {
        try {
            if (connectivityManager != null && networkCallback != null) {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            }
        } catch (Exception ignored) {
        }
    }

    private static WebResourceResponse injectBootstrapIntoHtml(WebResourceResponse original, String script) {
        InputStream stream = original.getData();
        if (stream == null) return original;
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = stream.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            stream.close();
            String html = bos.toString(StandardCharsets.UTF_8.name());
            if (!html.contains("__saathiAndroidPatched")) {
                String tag = "<script id=\"saathi-android-shim\">\n" + script + "\n</script>";
                int headIdx = html.toLowerCase().indexOf("<head>");
                if (headIdx >= 0) {
                    int insertPos = headIdx + "<head>".length();
                    html = html.substring(0, insertPos) + tag + html.substring(insertPos);
                } else {
                    html = tag + html;
                }
            }
            Map<String, String> headers = original.getResponseHeaders() != null
                    ? new LinkedHashMap<>(original.getResponseHeaders())
                    : new LinkedHashMap<>();
            headers.put("Cache-Control", "no-store");
            return new WebResourceResponse(
                    "text/html",
                    "utf-8",
                    200,
                    "OK",
                    headers,
                    new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8))
            );
        } catch (Exception e) {
            return original;
        }
    }
}
