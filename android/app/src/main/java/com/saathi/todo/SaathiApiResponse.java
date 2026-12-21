package com.saathi.todo;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Immutable HTTP-like response returned by the Android local/hybrid API layer
 * back to the WebView fetch interceptor.
 */
public final class SaathiApiResponse {
    public final int status;
    public final String body;
    public final Map<String, String> headers;
    public final boolean networkError;

    public SaathiApiResponse(int status, String body, Map<String, String> headers, boolean networkError) {
        this.status = status;
        this.body = body != null ? body : "";
        if (headers != null && !headers.isEmpty()) {
            this.headers = Collections.unmodifiableMap(new LinkedHashMap<>(headers));
        } else {
            this.headers = Collections.emptyMap();
        }
        this.networkError = networkError;
    }

    public static SaathiApiResponse json(int status, JSONObject payload) {
        return json(status, payload, null);
    }

    public static SaathiApiResponse json(int status, JSONObject payload, Map<String, String> extraHeaders) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Content-Type", "application/json; charset=utf-8");
        headers.put("Cache-Control", "no-store");
        if (extraHeaders != null) {
            headers.putAll(extraHeaders);
        }
        return new SaathiApiResponse(status, payload != null ? payload.toString() : "{}", headers, false);
    }

    public static SaathiApiResponse error(int status, String message) {
        return error(status, message, null);
    }

    public static SaathiApiResponse error(int status, String message, JSONObject details) {
        JSONObject payload = new JSONObject();
        try {
            if (details != null) {
                java.util.Iterator<String> keys = details.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    payload.put(key, details.get(key));
                }
            }
            payload.put("error", message != null ? message : "Request failed");
        } catch (JSONException ignored) {
        }
        return json(status, payload);
    }

    public static SaathiApiResponse networkFailure(String message) {
        return new SaathiApiResponse(0, message != null ? message : "Network error", Collections.emptyMap(), true);
    }

    public JSONObject toBridgeJson(String modeLabel) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("status", status);
            obj.put("body", body);
            obj.put("networkError", networkError);
            JSONObject headerJson = new JSONObject();
            for (Map.Entry<String, String> entry : headers.entrySet()) {
                headerJson.put(entry.getKey(), entry.getValue());
            }
            if (modeLabel != null && !modeLabel.isEmpty()) {
                headerJson.put("X-Saathi-Mode", modeLabel);
            }
            obj.put("headers", headerJson);
        } catch (JSONException ignored) {
        }
        return obj;
    }
}
