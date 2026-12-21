package com.saathi.todo;

import android.content.Context;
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
    private SaathiWebBridge webBridge;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        SaathiDbStore store = new SaathiDbStore(getFilesDir());
        LocalApiHandler localApi = new LocalApiHandler(store);
        RemoteSyncClient syncClient = new RemoteSyncClient(store, localApi);
        webBridge = new SaathiWebBridge(this, getBridge(), store, syncClient);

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
        });

        registerNetworkObserver();
        webView.loadUrl(getBridge().getAppUrl());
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
