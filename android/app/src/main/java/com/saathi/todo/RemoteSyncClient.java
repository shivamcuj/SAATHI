package com.saathi.todo;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Coordinates between offline {@link LocalApiHandler} and an optional remote Saathi
 * Node/HTTP server for multi-device sync across the user's email ID.
 * <p>
 * When no server URL is configured, every API request executes locally with zero network
 * requirement while recording changes for future multi-device sync. When a server URL is
 * configured, online requests mirror authoritative state to the device cache and automatically
 * fall back to offline execution + deferred merge sync whenever the network/server is unreachable.
 */
public final class RemoteSyncClient {
    public interface HttpTransport {
        SaathiApiResponse execute(String method, String url, Map<String, String> headers, String body) throws IOException;
    }

    public static final class ConnectionCheckResult {
        public final boolean reachable;
        public final boolean authenticated;
        public final String message;

        public ConnectionCheckResult(boolean reachable, boolean authenticated, String message) {
            this.reachable = reachable;
            this.authenticated = authenticated;
            this.message = message;
        }
    }

    public static final class SyncResult {
        public final boolean ok;
        public final boolean requiresAuth;
        public final String message;

        public SyncResult(boolean ok, boolean requiresAuth, String message) {
            this.ok = ok;
            this.requiresAuth = requiresAuth;
            this.message = message;
        }
    }

    private static final Pattern TEAM_TASKS_RE = Pattern.compile("^/api/teams/([^/]+)/tasks$");
    private static final Pattern TEAM_ACTIVITY_RE = Pattern.compile("^/api/teams/([^/]+)/activity$");
    private static final int CONNECT_TIMEOUT_MS = 3000;
    private static final int READ_TIMEOUT_MS = 7000;

    private final SaathiDbStore store;
    private final LocalApiHandler local;
    private final HttpTransport transport;
    private final Object syncLock = new Object();

    public RemoteSyncClient(SaathiDbStore store, LocalApiHandler local) {
        this(store, local, new DefaultHttpTransport());
    }

    public RemoteSyncClient(SaathiDbStore store, LocalApiHandler local, HttpTransport transport) {
        this.store = store;
        this.local = local;
        this.transport = transport;
    }

    public SaathiDbStore getStore() {
        return store;
    }

    public SaathiApiResponse handle(String method, String pathAndQuery, Map<String, String> headers, String rawBody) {
        String upperMethod = method != null ? method.trim().toUpperCase() : "GET";
        String path = stripQuery(pathAndQuery);
        String serverUrl = store.getServerUrl();

        if (serverUrl.isEmpty()) {
            return handleStandaloneOffline(upperMethod, path, pathAndQuery, headers, rawBody);
        }

        // Auth routes
        if ("POST".equals(upperMethod) && ("/api/auth/login".equals(path) || "/api/auth/register".equals(path))) {
            return handleAuthSubmit(upperMethod, pathAndQuery, headers, rawBody, serverUrl);
        }
        if ("POST".equals(upperMethod) && "/api/auth/logout".equals(path)) {
            return handleLogout(serverUrl, headers, rawBody);
        }
        if ("GET".equals(upperMethod) && "/api/auth/me".equals(path)) {
            return handleAuthMe(serverUrl, headers);
        }
        if (path.equals("/api/auth/reset-capabilities") || path.equals("/api/auth/forgot")
                || path.equals("/api/auth/reset") || path.equals("/api/auth/recover")
                || path.equals("/api/auth/recovery-key") || path.equals("/api/auth/smtp")) {
            return forwardBestEffort(upperMethod, pathAndQuery, headers, rawBody, serverUrl);
        }

        // Personal tasks
        if ("/api/tasks".equals(path)) {
            if ("GET".equals(upperMethod)) return handleGetTasks(serverUrl, headers);
            if ("PUT".equals(upperMethod)) return handlePutTasks(serverUrl, headers, rawBody);
        }

        // Assigned tasks & Teams GETs
        if ("GET".equals(upperMethod)) {
            if ("/api/me/assigned-tasks".equals(path)) {
                return handleGetAssignedTasks(serverUrl, headers);
            }
            if ("/api/teams".equals(path)) {
                return handleGetTeams(serverUrl, headers);
            }
            Matcher mTasks = TEAM_TASKS_RE.matcher(path);
            if (mTasks.matches()) {
                return handleGetTeamTasks(serverUrl, path, mTasks.group(1), headers);
            }
            Matcher mActivity = TEAM_ACTIVITY_RE.matcher(path);
            if (mActivity.matches()) {
                return handleGetTeamActivity(serverUrl, path, mActivity.group(1), headers);
            }
        }

        // Team mutations (online with offline queue fallback)
        if (path.startsWith("/api/teams")) {
            return handleTeamMutation(upperMethod, pathAndQuery, path, headers, rawBody, serverUrl);
        }

        return local.handle(upperMethod, pathAndQuery, headers, rawBody);
    }

    /* -------------------------- standalone offline -------------------------- */

    private SaathiApiResponse handleStandaloneOffline(
            String method, String path, String pathAndQuery, Map<String, String> headers, String rawBody
    ) {
        JSONObject userBefore = store.findSignedInUser();
        JSONArray prevTasks = null;
        if ("PUT".equals(method) && "/api/tasks".equals(path) && userBefore != null) {
            prevTasks = copyUserTasks(SaathiDbStore.optString(userBefore, "id", ""));
        }

        SaathiApiResponse res = local.handle(method, pathAndQuery, headers, rawBody);

        if ("PUT".equals(method) && "/api/tasks".equals(path) && userBefore != null
                && res.status >= 200 && res.status < 300) {
            String email = SaathiDbStore.optString(userBefore, "email", "");
            JSONArray nextTasks = parseTasksFromBody(res.body);
            store.recordOfflinePersonalDiff(email, prevTasks, nextTasks);
        }
        return withMode(res, "offline");
    }

    /* ------------------------------- auth ----------------------------------- */

    private SaathiApiResponse handleAuthSubmit(
            String method, String pathAndQuery, Map<String, String> headers, String rawBody, String serverUrl
    ) {
        JSONObject parsedBody = safeJson(rawBody);
        String email = SaathiDbStore.optString(parsedBody, "email", "").trim().toLowerCase();
        String password = SaathiDbStore.optString(parsedBody, "password", "");

        try {
            SaathiApiResponse remote = callRemote(method, serverUrl + pathAndQuery, serverUrl, headers, rawBody);
            if (remote.status >= 200 && remote.status < 300) {
                captureSessionCookie(remote);
                JSONObject resJson = safeJson(remote.body);
                JSONObject userJson = resJson.optJSONObject("user");
                if (userJson != null) {
                    store.upsertMirroredUserFromRemote(userJson, password);
                    String remoteUserId = SaathiDbStore.optString(userJson, "id", "");
                    String remoteEmail = SaathiDbStore.optString(userJson, "email", email);
                    if (store.hasPendingPersonalSync(remoteEmail)) {
                        syncPersonalPendingWithRemote(serverUrl, remoteUserId, remoteEmail);
                    }
                    flushTeamMutations(serverUrl);
                }
                store.recordSyncSuccess(System.currentTimeMillis());
                return withMode(remote, "online");
            }
            if (remote.status >= 400 && remote.status < 500) {
                return withMode(remote, "online");
            }
            throw new IOException("Server returned HTTP " + remote.status);
        } catch (IOException ex) {
            store.recordSyncError("Server unreachable — signed in offline");
            SaathiApiResponse localRes = local.handle(method, pathAndQuery, headers, rawBody);
            if (localRes.status == 401 && pathAndQuery.contains("/login")) {
                return SaathiApiResponse.error(401,
                        "Server unreachable and this email has no cached password on device yet.");
            }
            return withMode(localRes, "offline-cached");
        }
    }

    private SaathiApiResponse handleLogout(String serverUrl, Map<String, String> headers, String rawBody) {
        try {
            callRemote("POST", serverUrl + "/api/auth/logout", serverUrl, headers, rawBody);
        } catch (IOException ignored) {
        }
        store.setRemoteCookie("");
        return withMode(local.handle("POST", "/api/auth/logout", headers, rawBody), "offline");
    }

    private SaathiApiResponse handleAuthMe(String serverUrl, Map<String, String> headers) {
        try {
            SaathiApiResponse remote = callRemote("GET", serverUrl + "/api/auth/me", serverUrl, headers, null);
            if (remote.status == 200) {
                JSONObject resJson = safeJson(remote.body);
                JSONObject userJson = resJson.optJSONObject("user");
                if (userJson != null) {
                    store.upsertMirroredUserFromRemote(userJson, null);
                    String userId = SaathiDbStore.optString(userJson, "id", "");
                    String email = SaathiDbStore.optString(userJson, "email", "");
                    if (store.hasPendingPersonalSync(email)) {
                        syncPersonalPendingWithRemote(serverUrl, userId, email);
                    }
                    flushTeamMutations(serverUrl);
                }
                store.recordSyncSuccess(System.currentTimeMillis());
                return withMode(remote, "online");
            }
            if (remote.status == 401) {
                store.setRemoteCookie("");
                return withMode(remote, "online");
            }
            throw new IOException("Server returned HTTP " + remote.status);
        } catch (IOException ex) {
            store.recordSyncError("Server unreachable — offline mode active");
            return withMode(local.handle("GET", "/api/auth/me", headers, null), "offline-cached");
        }
    }

    /* ---------------------------- personal tasks ---------------------------- */

    private SaathiApiResponse handleGetTasks(String serverUrl, Map<String, String> headers) {
        JSONObject user = store.findSignedInUser();
        String userId = user != null ? SaathiDbStore.optString(user, "id", "") : "";
        String email = user != null ? SaathiDbStore.optString(user, "email", "") : "";

        if (!email.isEmpty() && store.hasPendingPersonalSync(email)) {
            syncPersonalPendingWithRemote(serverUrl, userId, email);
        }

        try {
            SaathiApiResponse remote = callRemote("GET", serverUrl + "/api/tasks", serverUrl, headers, null);
            if (remote.status == 200) {
                JSONObject payload = safeJson(remote.body);
                JSONArray tasks = payload.optJSONArray("tasks");
                int revision = payload.optInt("revision", 0);
                if (tasks != null && !userId.isEmpty()) {
                    store.cacheRemotePersonalTasks(userId, email, tasks, revision);
                }
                store.recordSyncSuccess(System.currentTimeMillis());
                return withMode(remote, "online");
            }
            if (remote.status == 401) {
                return withMode(remote, "online");
            }
            throw new IOException("Server returned HTTP " + remote.status);
        } catch (IOException ex) {
            store.recordSyncError("Offline — showing cached tasks");
            return withMode(local.handle("GET", "/api/tasks", headers, null), "offline-cached");
        }
    }

    private SaathiApiResponse handlePutTasks(String serverUrl, Map<String, String> headers, String rawBody) {
        JSONObject user = store.findSignedInUser();
        String userId = user != null ? SaathiDbStore.optString(user, "id", "") : "";
        String email = user != null ? SaathiDbStore.optString(user, "email", "") : "";
        JSONArray prevTasks = !userId.isEmpty() ? copyUserTasks(userId) : new JSONArray();
        JSONObject incomingBody = safeJson(rawBody);
        JSONArray incomingTasks = incomingBody.optJSONArray("tasks");

        try {
            // If offline changes exist, merge against current remote revision before saving
            if (!email.isEmpty() && store.hasPendingPersonalSync(email) && incomingTasks != null) {
                SaathiApiResponse mergedRes = mergeAndPushPersonalTasks(serverUrl, userId, email, incomingTasks);
                if (mergedRes != null) {
                    return withMode(mergedRes, "online");
                }
            }

            SaathiApiResponse remote = callRemote("PUT", serverUrl + "/api/tasks", serverUrl, headers, rawBody);
            if (remote.status == 200) {
                JSONObject payload = safeJson(remote.body);
                JSONArray savedTasks = payload.optJSONArray("tasks");
                int rev = payload.optInt("revision", 0);
                if (savedTasks != null && !userId.isEmpty()) {
                    store.cacheRemotePersonalTasks(userId, email, savedTasks, rev);
                }
                store.recordSyncSuccess(System.currentTimeMillis());
                return withMode(remote, "online");
            }
            if (remote.status >= 400 && remote.status < 500) {
                return withMode(remote, "online");
            }
            throw new IOException("Server returned HTTP " + remote.status);
        } catch (IOException ex) {
            store.recordSyncError("Offline — saved locally for sync");
            SaathiApiResponse localRes = saveLocalAllowingRevSync(userId, headers, rawBody);
            if (localRes.status >= 200 && localRes.status < 300 && !email.isEmpty()) {
                JSONArray nextTasks = parseTasksFromBody(localRes.body);
                store.recordOfflinePersonalDiff(email, prevTasks, nextTasks);
            }
            return withMode(localRes, "offline-cached");
        }
    }

    private SaathiApiResponse saveLocalAllowingRevSync(String userId, Map<String, String> headers, String rawBody) {
        return local.handle("PUT", "/api/tasks", headers, rawBody);
    }

    /* -------------------------- teams & caching ----------------------------- */

    private SaathiApiResponse handleGetAssignedTasks(String serverUrl, Map<String, String> headers) {
        flushTeamMutations(serverUrl);
        try {
            SaathiApiResponse remote = callRemote("GET", serverUrl + "/api/me/assigned-tasks", serverUrl, headers, null);
            if (remote.status == 200) {
                store.recordSyncSuccess(System.currentTimeMillis());
                return withMode(remote, "online");
            }
            if (remote.status == 401) return withMode(remote, "online");
            throw new IOException("HTTP " + remote.status);
        } catch (IOException ex) {
            store.recordSyncError("Offline — cached team assignments");
            return withMode(local.handle("GET", "/api/me/assigned-tasks", headers, null), "offline-cached");
        }
    }

    private SaathiApiResponse handleGetTeams(String serverUrl, Map<String, String> headers) {
        flushTeamMutations(serverUrl);
        try {
            SaathiApiResponse remote = callRemote("GET", serverUrl + "/api/teams", serverUrl, headers, null);
            if (remote.status == 200) {
                JSONObject user = store.findSignedInUser();
                String viewerId = user != null ? SaathiDbStore.optString(user, "id", "") : "";
                JSONArray teams = safeJson(remote.body).optJSONArray("teams");
                if (teams != null && !viewerId.isEmpty()) {
                    store.replaceCachedTeams(viewerId, teams);
                }
                store.recordSyncSuccess(System.currentTimeMillis());
                return withMode(remote, "online");
            }
            if (remote.status == 401) return withMode(remote, "online");
            throw new IOException("HTTP " + remote.status);
        } catch (IOException ex) {
            store.recordSyncError("Offline — cached teams");
            return withMode(local.handle("GET", "/api/teams", headers, null), "offline-cached");
        }
    }

    private SaathiApiResponse handleGetTeamTasks(
            String serverUrl, String path, String teamId, Map<String, String> headers
    ) {
        flushTeamMutations(serverUrl);
        try {
            SaathiApiResponse remote = callRemote("GET", serverUrl + path, serverUrl, headers, null);
            if (remote.status == 200) {
                JSONArray tasks = safeJson(remote.body).optJSONArray("tasks");
                if (tasks != null) {
                    store.replaceCachedTeamTasks(teamId, tasks);
                }
                store.recordSyncSuccess(System.currentTimeMillis());
                return withMode(remote, "online");
            }
            if (remote.status >= 400 && remote.status < 500) return withMode(remote, "online");
            throw new IOException("HTTP " + remote.status);
        } catch (IOException ex) {
            store.recordSyncError("Offline — cached team board");
            return withMode(local.handle("GET", path, headers, null), "offline-cached");
        }
    }

    private SaathiApiResponse handleGetTeamActivity(
            String serverUrl, String path, String teamId, Map<String, String> headers
    ) {
        try {
            SaathiApiResponse remote = callRemote("GET", serverUrl + path, serverUrl, headers, null);
            if (remote.status == 200) {
                JSONArray activity = safeJson(remote.body).optJSONArray("activity");
                if (activity != null) {
                    store.replaceCachedTeamActivity(teamId, activity);
                }
                return withMode(remote, "online");
            }
            if (remote.status >= 400 && remote.status < 500) return withMode(remote, "online");
            throw new IOException("HTTP " + remote.status);
        } catch (IOException ex) {
            return withMode(local.handle("GET", path, headers, null), "offline-cached");
        }
    }

    private SaathiApiResponse handleTeamMutation(
            String method, String pathAndQuery, String path, Map<String, String> headers, String rawBody, String serverUrl
    ) {
        flushTeamMutations(serverUrl);
        try {
            SaathiApiResponse remote = callRemote(method, serverUrl + pathAndQuery, serverUrl, headers, rawBody);
            if (remote.status >= 200 && remote.status < 300) {
                store.recordSyncSuccess(System.currentTimeMillis());
                return withMode(remote, "online");
            }
            if (remote.status >= 400 && remote.status < 500) {
                return withMode(remote, "online");
            }
            throw new IOException("HTTP " + remote.status);
        } catch (IOException ex) {
            store.recordSyncError("Offline — queued team change for sync");
            SaathiApiResponse localRes = local.handle(method, pathAndQuery, headers, rawBody);
            if (localRes.status >= 200 && localRes.status < 300) {
                JSONObject user = store.findSignedInUser();
                String email = user != null ? SaathiDbStore.optString(user, "email", "") : "";
                JSONObject mutation = new JSONObject();
                SaathiDbStore.putQuiet(mutation, "id", UUID.randomUUID().toString());
                SaathiDbStore.putQuiet(mutation, "method", method);
                SaathiDbStore.putQuiet(mutation, "pathAndQuery", pathAndQuery);
                SaathiDbStore.putQuiet(mutation, "body", rawBody != null ? rawBody : "");
                String ifMatch = getHeader(headers, "if-match");
                SaathiDbStore.putQuiet(mutation, "ifMatch", ifMatch != null ? ifMatch : "");
                SaathiDbStore.putQuiet(mutation, "email", email);
                SaathiDbStore.putQuiet(mutation, "createdAt", System.currentTimeMillis());

                // Track local temp ID if offline task created in a team
                if ("POST".equals(method) && TEAM_TASKS_RE.matcher(path).matches()) {
                    JSONObject createdTask = safeJson(localRes.body).optJSONObject("task");
                    if (createdTask != null) {
                        SaathiDbStore.putQuiet(mutation, "localTaskId", SaathiDbStore.optString(createdTask, "id", ""));
                    }
                }
                store.enqueueTeamMutation(mutation);
            }
            return withMode(localRes, "offline-cached");
        }
    }

    private SaathiApiResponse forwardBestEffort(
            String method, String pathAndQuery, Map<String, String> headers, String rawBody, String serverUrl
    ) {
        try {
            return withMode(callRemote(method, serverUrl + pathAndQuery, serverUrl, headers, rawBody), "online");
        } catch (IOException ex) {
            return withMode(local.handle(method, pathAndQuery, headers, rawBody), "offline-cached");
        }
    }

    /* ----------------------- bidirectional sync ----------------------------- */

    public ConnectionCheckResult testConnection(String candidateUrl) {
        String normalized = SaathiDbStore.normalizeServerUrl(candidateUrl);
        if (normalized.isEmpty()) {
            return new ConnectionCheckResult(true, false, "Standalone offline mode active (no server configured).");
        }
        try {
            SaathiApiResponse res = callRemote("GET", normalized + "/api/auth/me", normalized, null, null);
            if (res.status == 200) {
                return new ConnectionCheckResult(true, true, "Connected and signed in to server.");
            }
            if (res.status == 401) {
                return new ConnectionCheckResult(true, false, "Server reachable! Sign in on the app screen to sync your account.");
            }
            return new ConnectionCheckResult(false, false, "Unexpected response (HTTP " + res.status + ").");
        } catch (IOException e) {
            return new ConnectionCheckResult(false, false, "Cannot reach " + normalized + " (" + e.getMessage() + ")");
        }
    }

    public SyncResult syncNow() {
        String serverUrl = store.getServerUrl();
        if (serverUrl.isEmpty()) {
            return new SyncResult(true, false, "Standalone offline mode — all data is stored safely on this device.");
        }

        synchronized (syncLock) {
            try {
                SaathiApiResponse meRes = callRemote("GET", serverUrl + "/api/auth/me", serverUrl, null, null);
                if (meRes.status == 401) {
                    store.setRemoteCookie("");
                    return new SyncResult(false, true, "Sign in with your account to sync with " + serverUrl);
                }
                if (meRes.status != 200) {
                    store.recordSyncError("Server returned HTTP " + meRes.status);
                    return new SyncResult(false, false, "Server error (HTTP " + meRes.status + "). Keeping offline data.");
                }

                JSONObject remoteUser = safeJson(meRes.body).optJSONObject("user");
                if (remoteUser == null) {
                    return new SyncResult(false, false, "Invalid user payload from server.");
                }
                store.upsertMirroredUserFromRemote(remoteUser, null);
                String userId = SaathiDbStore.optString(remoteUser, "id", "");
                String email = SaathiDbStore.optString(remoteUser, "email", "");

                if (store.hasPendingPersonalSync(email)) {
                    syncPersonalPendingWithRemote(serverUrl, userId, email);
                }
                SaathiApiResponse tasksRes = callRemote("GET", serverUrl + "/api/tasks", serverUrl, null, null);
                if (tasksRes.status == 200) {
                    JSONObject tp = safeJson(tasksRes.body);
                    JSONArray tasks = tp.optJSONArray("tasks");
                    int rev = tp.optInt("revision", 0);
                    if (tasks != null) store.cacheRemotePersonalTasks(userId, email, tasks, rev);
                }

                flushTeamMutations(serverUrl);
                SaathiApiResponse teamsRes = callRemote("GET", serverUrl + "/api/teams", serverUrl, null, null);
                if (teamsRes.status == 200) {
                    JSONArray teams = safeJson(teamsRes.body).optJSONArray("teams");
                    if (teams != null) {
                        store.replaceCachedTeams(userId, teams);
                        for (int i = 0; i < teams.length(); i++) {
                            JSONObject t = teams.optJSONObject(i);
                            if (t == null) continue;
                            String teamId = SaathiDbStore.optString(t, "id", "");
                            if (teamId.isEmpty()) continue;
                            SaathiApiResponse tt = callRemote("GET", serverUrl + "/api/teams/" + teamId + "/tasks", serverUrl, null, null);
                            if (tt.status == 200) {
                                JSONArray tTasks = safeJson(tt.body).optJSONArray("tasks");
                                if (tTasks != null) store.replaceCachedTeamTasks(teamId, tTasks);
                            }
                        }
                    }
                }

                store.recordSyncSuccess(System.currentTimeMillis());
                return new SyncResult(true, false, "Synced all tasks and teams for " + email);
            } catch (IOException ex) {
                store.recordSyncError("Offline — server unreachable");
                return new SyncResult(false, false, "Server unreachable right now — offline changes stay queued.");
            }
        }
    }

    private void syncPersonalPendingWithRemote(String serverUrl, String userId, String email) {
        JSONArray localTasks = copyUserTasks(userId);
        mergeAndPushPersonalTasks(serverUrl, userId, email, localTasks);
    }

    private SaathiApiResponse mergeAndPushPersonalTasks(
            String serverUrl, String userId, String email, JSONArray desiredLocalTasks
    ) {
        synchronized (syncLock) {
            try {
                SaathiApiResponse remoteGet = callRemote("GET", serverUrl + "/api/tasks", serverUrl, null, null);
                if (remoteGet.status != 200) return null;

                JSONObject payload = safeJson(remoteGet.body);
                JSONArray serverTasks = payload.optJSONArray("tasks");
                if (serverTasks == null) serverTasks = new JSONArray();
                int serverRev = payload.optInt("revision", 0);

                JSONObject state = store.getEmailSyncStateCopy(email);
                Set<String> modifiedIds = SaathiDbStore.jsonArrayToSet(state.optJSONArray("modifiedTaskIds"));
                Set<String> deletedIds = SaathiDbStore.jsonArrayToSet(state.optJSONArray("deletedTaskIds"));
                Set<String> baselineIds = SaathiDbStore.jsonArrayToSet(state.optJSONArray("baselineTaskIds"));

                JSONArray merged = mergePersonalTasks(serverTasks, desiredLocalTasks, modifiedIds, deletedIds, baselineIds);

                JSONObject putBody = new JSONObject();
                SaathiDbStore.putQuiet(putBody, "tasks", merged);
                Map<String, String> putHeaders = new HashMap<>();
                putHeaders.put("If-Match", "\"" + serverRev + "\"");

                SaathiApiResponse remotePut = callRemote("PUT", serverUrl + "/api/tasks", serverUrl, putHeaders, putBody.toString());
                if (remotePut.status == 200) {
                    JSONObject saved = safeJson(remotePut.body);
                    JSONArray savedTasks = saved.optJSONArray("tasks");
                    int savedRev = saved.optInt("revision", serverRev + 1);
                    if (savedTasks != null) {
                        store.cacheRemotePersonalTasks(userId, email, savedTasks, savedRev);
                    }
                    store.recordSyncSuccess(System.currentTimeMillis());
                    return remotePut;
                }
                return null;
            } catch (IOException e) {
                return null;
            }
        }
    }

    /**
     * 3-way merge preserving tasks created on other devices while applying offline
     * additions, edits, and deletions performed on Android.
     */
    public static JSONArray mergePersonalTasks(
            JSONArray serverTasks,
            JSONArray localTasks,
            Set<String> modifiedIds,
            Set<String> deletedIds,
            Set<String> baselineIds
    ) {
        Map<String, JSONObject> byId = new LinkedHashMap<>();
        if (serverTasks != null) {
            for (int i = 0; i < serverTasks.length(); i++) {
                JSONObject st = serverTasks.optJSONObject(i);
                if (st == null) continue;
                String id = SaathiDbStore.optString(st, "id", "");
                if (id.isEmpty() || deletedIds.contains(id)) continue;
                byId.put(id, SaathiDbStore.cloneObject(st));
            }
        }

        if (localTasks != null) {
            for (int i = 0; i < localTasks.length(); i++) {
                JSONObject lt = localTasks.optJSONObject(i);
                if (lt == null) continue;
                String id = SaathiDbStore.optString(lt, "id", "");
                if (id.isEmpty() || deletedIds.contains(id)) continue;
                boolean createdLocally = !baselineIds.contains(id);
                boolean modifiedLocally = modifiedIds.contains(id);
                if (createdLocally || modifiedLocally) {
                    byId.put(id, SaathiDbStore.cloneObject(lt));
                }
            }
        }

        JSONArray merged = new JSONArray();
        for (JSONObject item : byId.values()) {
            merged.put(item);
        }
        return merged;
    }

    private void flushTeamMutations(String serverUrl) {
        JSONArray queue = store.getPendingTeamMutationsCopy();
        if (queue.length() == 0) return;

        synchronized (syncLock) {
            queue = store.getPendingTeamMutationsCopy();
            if (queue.length() == 0) return;

            JSONObject signedIn = store.findSignedInUser();
            String currentEmail = signedIn != null ? SaathiDbStore.optString(signedIn, "email", "") : "";

            Map<String, String> tempToRemoteTaskId = new HashMap<>();
            List<JSONObject> remaining = new ArrayList<>();
            boolean haltedByNetwork = false;

            for (int i = 0; i < queue.length(); i++) {
                JSONObject item = queue.optJSONObject(i);
                if (item == null) continue;
                String mEmail = SaathiDbStore.optString(item, "email", "");
                if (!mEmail.isEmpty() && !currentEmail.isEmpty() && !mEmail.equals(currentEmail)) {
                    remaining.add(item);
                    continue;
                }
                if (haltedByNetwork) {
                    remaining.add(item);
                    continue;
                }

                String method = SaathiDbStore.optString(item, "method", "POST");
                String pathAndQuery = rewriteMappedTaskId(SaathiDbStore.optString(item, "pathAndQuery", ""), tempToRemoteTaskId);
                String body = SaathiDbStore.optString(item, "body", "");
                String ifMatch = SaathiDbStore.optString(item, "ifMatch", "");

                Map<String, String> headers = new HashMap<>();
                if (!ifMatch.isEmpty()) headers.put("If-Match", ifMatch);

                try {
                    SaathiApiResponse res = callRemote(method, serverUrl + pathAndQuery, serverUrl, headers,
                            body.isEmpty() ? null : body);
                    if (res.status >= 200 && res.status < 300) {
                        String localTaskId = SaathiDbStore.optString(item, "localTaskId", "");
                        if (!localTaskId.isEmpty()) {
                            JSONObject created = safeJson(res.body).optJSONObject("task");
                            String remoteTaskId = created != null ? SaathiDbStore.optString(created, "id", "") : "";
                            if (!remoteTaskId.isEmpty()) {
                                tempToRemoteTaskId.put(localTaskId, remoteTaskId);
                            }
                        }
                    } else if (res.status >= 500) {
                        haltedByNetwork = true;
                        remaining.add(item);
                    }
                    // 4xx conflicts/not-found are dropped to avoid blocking subsequent items forever
                } catch (IOException e) {
                    haltedByNetwork = true;
                    remaining.add(item);
                }
            }

            JSONArray nextQueue = new JSONArray();
            for (JSONObject item : remaining) nextQueue.put(item);
            store.setPendingTeamMutations(nextQueue);
        }
    }

    private static String rewriteMappedTaskId(String path, Map<String, String> mapping) {
        String result = path;
        for (Map.Entry<String, String> e : mapping.entrySet()) {
            if (result.contains(e.getKey())) {
                result = result.replace(e.getKey(), e.getValue());
            }
        }
        return result;
    }

    /* ---------------------------- HTTP transport ---------------------------- */

    private SaathiApiResponse callRemote(
            String method, String fullUrl, String serverUrl, Map<String, String> clientHeaders, String body
    ) throws IOException {
        Map<String, String> outbound = new LinkedHashMap<>();
        outbound.put("Accept", "application/json");
        if (body != null && !body.isEmpty()) {
            outbound.put("Content-Type", "application/json; charset=utf-8");
        }
        String origin = originOf(serverUrl);
        if (!origin.isEmpty()) {
            outbound.put("Origin", origin);
        }
        String cookie = store.getRemoteCookie();
        if (!cookie.isEmpty()) {
            outbound.put("Cookie", cookie);
        }
        if (clientHeaders != null) {
            String ifMatch = getHeader(clientHeaders, "if-match");
            if (ifMatch != null && !ifMatch.isEmpty()) {
                outbound.put("If-Match", ifMatch);
            }
        }
        return transport.execute(method, fullUrl, outbound, body);
    }

    private void captureSessionCookie(SaathiApiResponse res) {
        for (Map.Entry<String, String> entry : res.headers.entrySet()) {
            if (entry.getKey() == null || !entry.getKey().equalsIgnoreCase("Set-Cookie")) continue;
            String val = entry.getValue();
            if (val == null) continue;
            String firstPair = val.split(";")[0].trim();
            if (firstPair.startsWith("todo_session=")) {
                String token = firstPair.substring("todo_session=".length()).trim();
                store.setRemoteCookie(token.isEmpty() ? "" : "todo_session=" + token);
            }
        }
    }

    private JSONArray copyUserTasks(String userId) {
        synchronized (store.getLock()) {
            JSONArray existing = store.getDb().optJSONObject("tasks").optJSONArray(userId);
            return SaathiDbStore.cloneArray(existing);
        }
    }

    private static JSONArray parseTasksFromBody(String body) {
        return safeJson(body).optJSONArray("tasks");
    }

    private static JSONObject safeJson(String text) {
        if (text == null || text.trim().isEmpty()) return new JSONObject();
        try {
            return new JSONObject(text);
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    private static SaathiApiResponse withMode(SaathiApiResponse res, String mode) {
        if (res == null) return SaathiApiResponse.error(500, "No response");
        Map<String, String> merged = new LinkedHashMap<>(res.headers);
        merged.put("X-Saathi-Mode", mode);
        return new SaathiApiResponse(res.status, res.body, merged, res.networkError);
    }

    private static String stripQuery(String pathAndQuery) {
        if (pathAndQuery == null) return "/";
        int q = pathAndQuery.indexOf('?');
        return q >= 0 ? pathAndQuery.substring(0, q) : pathAndQuery;
    }

    private static String getHeader(Map<String, String> headers, String lowerName) {
        if (headers == null) return null;
        for (Map.Entry<String, String> e : headers.entrySet()) {
            if (e.getKey() != null && e.getKey().equalsIgnoreCase(lowerName)) return e.getValue();
        }
        return null;
    }

    private static String originOf(String urlStr) {
        try {
            URI uri = URI.create(urlStr);
            if (uri.getScheme() == null || uri.getAuthority() == null) return urlStr;
            return uri.getScheme() + "://" + uri.getAuthority();
        } catch (IllegalArgumentException e) {
            return urlStr;
        }
    }

    public static final class DefaultHttpTransport implements HttpTransport {
        @Override
        public SaathiApiResponse execute(String method, String urlStr, Map<String, String> headers, String body)
                throws IOException {
            HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod(method);

            if (headers != null) {
                for (Map.Entry<String, String> h : headers.entrySet()) {
                    if (h.getKey() != null && h.getValue() != null) {
                        conn.setRequestProperty(h.getKey(), h.getValue());
                    }
                }
            }

            boolean sendsBody = body != null && ("POST".equals(method) || "PUT".equals(method) || "PATCH".equals(method));
            if (sendsBody) {
                conn.setDoOutput(true);
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                }
            }

            int status = conn.getResponseCode();
            InputStream stream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String respBody = "";
            if (stream != null) {
                try (InputStream in = stream; ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        bos.write(buf, 0, n);
                    }
                    respBody = bos.toString(StandardCharsets.UTF_8.name());
                }
            }

            Map<String, String> respHeaders = new LinkedHashMap<>();
            Map<String, List<String>> rawHeaders = conn.getHeaderFields();
            if (rawHeaders != null) {
                for (Map.Entry<String, List<String>> e : rawHeaders.entrySet()) {
                    if (e.getKey() == null || e.getValue() == null || e.getValue().isEmpty()) continue;
                    // For Set-Cookie, pick the session cookie if multiple headers arrive
                    if ("Set-Cookie".equalsIgnoreCase(e.getKey())) {
                        for (String cookieVal : e.getValue()) {
                            if (cookieVal != null && cookieVal.contains("todo_session=")) {
                                respHeaders.put("Set-Cookie", cookieVal);
                                break;
                            }
                        }
                    } else {
                        respHeaders.put(e.getKey(), e.getValue().get(0));
                    }
                }
            }
            conn.disconnect();
            return new SaathiApiResponse(status, respBody, respHeaders, false);
        }
    }
}
