package com.saathi.todo;

import static org.junit.Assert.*;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

public class LocalApiHandlerTest {
    private File tempDir;
    private SaathiDbStore store;
    private LocalApiHandler localApi;

    @Before
    public void setUp() throws Exception {
        tempDir = Files.createTempDirectory("saathi-android-test").toFile();
        store = new SaathiDbStore(tempDir);
        localApi = new LocalApiHandler(store);
    }

    @After
    public void tearDown() {
        deleteRecursive(tempDir);
    }

    @Test
    public void authAndSessionPersistOfflineAcrossRestarts() throws Exception {
        RemoteSyncClient client = new RemoteSyncClient(store, localApi);

        // Unauthenticated should return 401 cleanly (so UI shows login, not "You appear to be offline")
        SaathiApiResponse initialMe = client.handle("GET", "/api/auth/me", Collections.emptyMap(), null);
        assertEquals(401, initialMe.status);

        // Register offline
        JSONObject creds = new JSONObject().put("email", "Raj@Example.com").put("password", "secret123");
        SaathiApiResponse regRes = client.handle("POST", "/api/auth/register", Collections.emptyMap(), creds.toString());
        assertEquals(201, regRes.status);
        JSONObject regUser = new JSONObject(regRes.body).getJSONObject("user");
        assertEquals("raj@example.com", regUser.getString("email"));

        // Simulated cold app restart on device using same storage directory
        SaathiDbStore reopenedStore = new SaathiDbStore(tempDir);
        LocalApiHandler reopenedLocal = new LocalApiHandler(reopenedStore);
        RemoteSyncClient reopenedClient = new RemoteSyncClient(reopenedStore, reopenedLocal);

        SaathiApiResponse meRes = reopenedClient.handle("GET", "/api/auth/me", Collections.emptyMap(), null);
        assertEquals(200, meRes.status);
        assertEquals("raj@example.com", new JSONObject(meRes.body).getJSONObject("user").getString("email"));

        // Logout & re-login offline
        assertEquals(200, reopenedClient.handle("POST", "/api/auth/logout", Collections.emptyMap(), "{}").status);
        assertEquals(401, reopenedClient.handle("GET", "/api/auth/me", Collections.emptyMap(), null).status);
        assertEquals(200, reopenedClient.handle("POST", "/api/auth/login", Collections.emptyMap(), creds.toString()).status);
    }

    @Test
    public void personalTasksRevisionsAndDailyRecurringRolloverWorkOffline() throws Exception {
        RemoteSyncClient client = new RemoteSyncClient(store, localApi);
        registerAndLogin(client, "daily@test.com", "password123");

        String yesterday = LocalDate.now().minusDays(1).toString();
        String today = LocalDate.now().toString();

        JSONObject completedYesterday = new JSONObject()
                .put("id", "TSK-00270")
                .put("text", "Morning workout")
                .put("done", true)
                .put("progress", 100)
                .put("priority", "high")
                .put("category", "Operations")
                .put("dueDate", yesterday)
                .put("dueTime", JSONObject.NULL)
                .put("completedAt", yesterday)
                .put("repeatedTask", "Daily")
                .put("notes", "30 mins")
                .put("subtasks", new JSONArray().put(
                        new JSONObject().put("id", "sub-1").put("text", "Warmup").put("done", true)))
                .put("tags", new JSONArray().put("habit"))
                .put("createdAt", System.currentTimeMillis() - 86_400_000L);

        JSONObject putBody = new JSONObject().put("tasks", new JSONArray().put(completedYesterday));
        Map<String, String> headers = Collections.singletonMap("If-Match", "\"0\"");
        SaathiApiResponse putRes = client.handle("PUT", "/api/tasks", headers, putBody.toString());
        assertEquals(200, putRes.status);
        assertEquals(1, new JSONObject(putRes.body).getInt("revision"));

        // Stale revision should reject with 409
        SaathiApiResponse conflict = client.handle("PUT", "/api/tasks", headers, putBody.toString());
        assertEquals(409, conflict.status);

        // Fetching tasks runs daily recurring rollover automatically
        SaathiApiResponse getRes = client.handle("GET", "/api/tasks", Collections.emptyMap(), null);
        assertEquals(200, getRes.status);
        JSONObject getJson = new JSONObject(getRes.body);
        assertEquals(2, getJson.getInt("revision"));
        JSONArray tasks = getJson.getJSONArray("tasks");
        assertEquals(2, tasks.length());

        JSONObject original = tasks.getJSONObject(0);
        JSONObject spawned = tasks.getJSONObject(1);
        assertTrue(original.getBoolean("done"));
        assertTrue(original.getBoolean("recurrenceSpawned"));
        assertFalse(spawned.getBoolean("done"));
        assertEquals(0, spawned.getInt("progress"));
        assertEquals(today, spawned.getString("dueDate"));
        assertEquals("Daily", spawned.getString("repeatedTask"));
        assertEquals("TSK-00270", spawned.getString("recurrenceId"));
        assertFalse(spawned.getJSONArray("subtasks").getJSONObject(0).getBoolean("done"));
        assertTrue(spawned.getString("id").matches("^TSK-\\d{5}$"));
    }

    @Test
    public void teamsMultiAssignActivityAndIdempotentDeleteWorkOffline() throws Exception {
        registerAndLogin(new RemoteSyncClient(store, localApi), "host@test.com", "password123");

        // Second offline user exists in local DB so adding member works offline too
        String hostToken = store.getLocalSessionToken();
        SaathiApiResponse hostMe = localApi.handle("GET", "/api/auth/me", Collections.emptyMap(), null);
        String hostId = new JSONObject(hostMe.body).getJSONObject("user").getString("id");

        SaathiApiResponse regMember = localApi.handle("POST", "/api/auth/register", Collections.emptyMap(),
                new JSONObject().put("email", "teammate@test.com").put("password", "password123").toString());
        assertEquals(201, regMember.status);
        String memberId = new JSONObject(regMember.body).getJSONObject("user").getString("id");

        // Restore host session
        store.setLocalSessionToken(hostToken);

        SaathiApiResponse createTeam = localApi.handle("POST", "/api/teams", Collections.emptyMap(),
                new JSONObject().put("name", "Alpha Team").toString());
        assertEquals(201, createTeam.status);
        String teamId = new JSONObject(createTeam.body).getJSONObject("team").getString("id");

        SaathiApiResponse addMem = localApi.handle("POST", "/api/teams/" + teamId + "/members",
                Collections.emptyMap(), new JSONObject().put("email", "teammate@test.com").toString());
        assertEquals(200, addMem.status);
        assertEquals("member", new JSONObject(addMem.body).getString("status"));

        JSONObject taskInput = new JSONObject()
                .put("text", "Deploy APK")
                .put("priority", "urgent")
                .put("dueDate", JSONObject.NULL)
                .put("assigneeIds", new JSONArray().put(hostId).put(memberId));
        SaathiApiResponse createTask = localApi.handle("POST", "/api/teams/" + teamId + "/tasks",
                Collections.emptyMap(), taskInput.toString());
        assertEquals(201, createTask.status);
        JSONObject createdTask = new JSONObject(createTask.body).getJSONObject("task");
        String taskId = createdTask.getString("id");
        assertEquals(2, createdTask.getJSONArray("assigneeIds").length());

        // Assigned tasks endpoint returns it for host
        SaathiApiResponse assigned = localApi.handle("GET", "/api/me/assigned-tasks", Collections.emptyMap(), null);
        assertEquals(200, assigned.status);
        assertEquals(1, new JSONObject(assigned.body).getJSONArray("tasks").length());

        // Patch progress with version 1 -> version 2
        SaathiApiResponse patched = localApi.handle("PATCH", "/api/teams/" + teamId + "/tasks/" + taskId,
                Collections.singletonMap("If-Match", "\"1\""),
                new JSONObject().put("progress", 60).toString());
        assertEquals(200, patched.status);
        assertEquals(2, new JSONObject(patched.body).getJSONObject("task").getInt("version"));

        // Activity log recorded creation & progress update
        SaathiApiResponse act = localApi.handle("GET", "/api/teams/" + teamId + "/activity",
                Collections.emptyMap(), null);
        assertEquals(200, act.status);
        assertTrue(new JSONObject(act.body).getJSONArray("activity").length() >= 2);

        // Delete & idempotent re-delete
        assertEquals(200, localApi.handle("DELETE", "/api/teams/" + teamId + "/tasks/" + taskId,
                Collections.emptyMap(), null).status);
        assertEquals(200, localApi.handle("DELETE", "/api/teams/" + teamId + "/tasks/" + taskId,
                Collections.emptyMap(), null).status);
    }

    @Test
    public void hybridOnlineFallbackAndThreeWaySyncMergeAcrossDevices() throws Exception {
        final AtomicBoolean online = new AtomicBoolean(true);
        final AtomicInteger remoteRev = new AtomicInteger(1);
        final JSONObject remoteUser = new JSONObject()
                .put("id", "srv-user-1")
                .put("email", "sync@test.com")
                .put("createdAt", 1000L);
        final List<JSONObject> remoteTasks = new ArrayList<>();
        remoteTasks.add(makeTask("TSK-00101", "Original A", false, 0));
        remoteTasks.add(makeTask("TSK-00102", "To Delete Offline B", false, 0));
        final AtomicReference<JSONObject> pushedBodyRef = new AtomicReference<>();

        RemoteSyncClient.HttpTransport mockTransport = (method, url, headers, body) -> {
            if (!online.get()) {
                throw new IOException("No route to host");
            }
            try {
                if ("POST".equals(method) && url.endsWith("/api/auth/login")) {
                    Map<String, String> h = new HashMap<>();
                    h.put("Set-Cookie", "todo_session=tok-123; HttpOnly; Path=/");
                    return SaathiApiResponse.json(200, new JSONObject().put("user", remoteUser), h);
                }
                if ("GET".equals(method) && url.endsWith("/api/auth/me")) {
                    return SaathiApiResponse.json(200, new JSONObject().put("user", remoteUser));
                }
                if ("GET".equals(method) && url.endsWith("/api/tasks")) {
                    JSONObject p = new JSONObject()
                            .put("tasks", new JSONArray(remoteTasks))
                            .put("revision", remoteRev.get());
                    return SaathiApiResponse.json(200, p);
                }
                if ("PUT".equals(method) && url.endsWith("/api/tasks")) {
                    JSONObject req = new JSONObject(body);
                    pushedBodyRef.set(req);
                    JSONArray incoming = req.getJSONArray("tasks");
                    remoteTasks.clear();
                    for (int i = 0; i < incoming.length(); i++) {
                        remoteTasks.add(incoming.getJSONObject(i));
                    }
                    int nextRev = remoteRev.incrementAndGet();
                    return SaathiApiResponse.json(200,
                            new JSONObject().put("tasks", incoming).put("revision", nextRev));
                }
                return SaathiApiResponse.error(404, "Not mocked");
            } catch (JSONException je) {
                throw new RuntimeException(je);
            }
        };

        store.setServerUrl("http://192.168.1.50:5173");
        RemoteSyncClient client = new RemoteSyncClient(store, localApi, mockTransport);

        // Step 1: Online login & initial fetch caches baseline tasks locally
        SaathiApiResponse loginRes = client.handle("POST", "/api/auth/login", Collections.emptyMap(),
                new JSONObject().put("email", "sync@test.com").put("password", "password123").toString());
        assertEquals(200, loginRes.status);
        SaathiApiResponse initTasks = client.handle("GET", "/api/tasks", Collections.emptyMap(), null);
        assertEquals(200, initTasks.status);

        // Step 2: Network drops! App stays signed in and edits tasks offline
        online.set(false);
        SaathiApiResponse offlineMe = client.handle("GET", "/api/auth/me", Collections.emptyMap(), null);
        assertEquals(200, offlineMe.status);
        assertEquals("offline-cached", offlineMe.headers.get("X-Saathi-Mode"));

        JSONArray offlineEdited = new JSONArray()
                .put(makeTask("TSK-00101", "Edited A Offline", true, 100))
                .put(makeTask("TSK-00901", "Created C Offline", false, 0));
        SaathiApiResponse offlinePut = client.handle("PUT", "/api/tasks",
                Collections.singletonMap("If-Match", "\"1\""),
                new JSONObject().put("tasks", offlineEdited).toString());
        assertEquals(200, offlinePut.status);
        assertTrue(store.hasPendingPersonalSync("sync@test.com"));

        // Meanwhile another device added TSK-00500 on the server!
        remoteTasks.add(makeTask("TSK-00500", "Added On PC Device", false, 0));

        // Step 3: Network returns! syncNow merges offline edit + offline add + offline delete + PC add
        online.set(true);
        RemoteSyncClient.SyncResult syncResult = client.syncNow();
        assertTrue(syncResult.ok);
        assertFalse(store.hasPendingPersonalSync("sync@test.com"));

        Map<String, String> mergedById = new HashMap<>();
        for (JSONObject t : remoteTasks) {
            mergedById.put(t.getString("id"), t.getString("text"));
        }
        assertEquals("Edited A Offline", mergedById.get("TSK-00101"));
        assertFalse("Offline deletion should stay deleted", mergedById.containsKey("TSK-00102"));
        assertEquals("Created C Offline", mergedById.get("TSK-00901"));
        assertEquals("Added On PC Device", mergedById.get("TSK-00500"));
    }

    @Test
    public void standaloneOfflineTasksSyncUpWhenServerConnectedLater() throws Exception {
        RemoteSyncClient standaloneClient = new RemoteSyncClient(store, localApi);
        registerAndLogin(standaloneClient, "offlinefirst@test.com", "password123");

        SaathiApiResponse savedOffline = standaloneClient.handle(
                "PUT",
                "/api/tasks",
                Collections.singletonMap("If-Match", "\"0\""),
                new JSONObject().put("tasks", new JSONArray()
                        .put(makeTask("TSK-00777", "Built offline first", false, 0))).toString()
        );
        assertEquals(200, savedOffline.status);
        assertTrue(store.hasPendingPersonalSync("offlinefirst@test.com"));

        // Later the user connects a remote server that already has a cloud task for the same email
        final JSONObject remoteUser = new JSONObject()
                .put("id", "cloud-u-9")
                .put("email", "offlinefirst@test.com")
                .put("createdAt", 2000L);
        final List<JSONObject> serverTasks = new ArrayList<>();
        serverTasks.add(makeTask("TSK-00888", "Already in cloud", false, 0));
        final AtomicInteger serverRev = new AtomicInteger(3);

        RemoteSyncClient.HttpTransport mockTransport = (method, url, headers, body) -> {
            try {
                if ("POST".equals(method) && url.endsWith("/api/auth/login")) {
                    Map<String, String> h = new HashMap<>();
                    h.put("Set-Cookie", "todo_session=cloud-tok; HttpOnly; Path=/");
                    return SaathiApiResponse.json(200, new JSONObject().put("user", remoteUser), h);
                }
                if ("GET".equals(method) && url.endsWith("/api/tasks")) {
                    return SaathiApiResponse.json(200,
                            new JSONObject().put("tasks", new JSONArray(serverTasks)).put("revision", serverRev.get()));
                }
                if ("PUT".equals(method) && url.endsWith("/api/tasks")) {
                    JSONArray incoming = new JSONObject(body).getJSONArray("tasks");
                    serverTasks.clear();
                    for (int i = 0; i < incoming.length(); i++) {
                        serverTasks.add(incoming.getJSONObject(i));
                    }
                    return SaathiApiResponse.json(200,
                            new JSONObject().put("tasks", incoming).put("revision", serverRev.incrementAndGet()));
                }
                return SaathiApiResponse.error(404, "Not mocked");
            } catch (JSONException je) {
                throw new RuntimeException(je);
            }
        };

        store.setServerUrl("http://192.168.1.99:5173");
        RemoteSyncClient connectedClient = new RemoteSyncClient(store, localApi, mockTransport);
        SaathiApiResponse loginRes = connectedClient.handle("POST", "/api/auth/login", Collections.emptyMap(),
                new JSONObject().put("email", "offlinefirst@test.com").put("password", "password123").toString());
        assertEquals(200, loginRes.status);

        // Offline task migrated to cloud user ID and pushed cleanly without losing existing cloud task
        assertEquals(2, serverTasks.size());
        Map<String, String> ids = new HashMap<>();
        for (JSONObject t : serverTasks) ids.put(t.getString("id"), t.getString("text"));
        assertEquals("Built offline first", ids.get("TSK-00777"));
        assertEquals("Already in cloud", ids.get("TSK-00888"));
        assertFalse(store.hasPendingPersonalSync("offlinefirst@test.com"));
    }

    private static void registerAndLogin(RemoteSyncClient client, String email, String password) throws Exception {
        SaathiApiResponse res = client.handle("POST", "/api/auth/register", Collections.emptyMap(),
                new JSONObject().put("email", email).put("password", password).toString());
        assertEquals(201, res.status);
    }

    private static JSONObject makeTask(String id, String text, boolean done, int progress) throws Exception {
        return new JSONObject()
                .put("id", id)
                .put("taskId", id)
                .put("text", text)
                .put("done", done)
                .put("progress", progress)
                .put("priority", "medium")
                .put("dueDate", JSONObject.NULL)
                .put("dueTime", JSONObject.NULL)
                .put("notes", "")
                .put("createdAt", 1700000000000L);
    }

    private static void deleteRecursive(File file) {
        if (file == null || !file.exists()) return;
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) deleteRecursive(child);
        }
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }
}
