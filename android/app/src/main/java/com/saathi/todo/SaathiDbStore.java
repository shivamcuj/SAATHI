package com.saathi.todo;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.security.spec.InvalidKeySpecException;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Atomic JSON-file persistence for Saathi offline data (users, sessions, personal tasks,
 * teams, memberships, team tasks, activity log) and remote server sync metadata.
 */
public final class SaathiDbStore {
    public static final long SESSION_TTL_MS = 30L * 24L * 60L * 60L * 1000L;
    private static final int PBKDF2_ITERATIONS = 10000;
    private static final int PBKDF2_KEY_BITS = 256;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Map<String, SaathiDbStore> SHARED_INSTANCES = new ConcurrentHashMap<>();

    private final Object lock = new Object();
    private final File dbFile;
    private final File syncFile;
    private JSONObject db;
    private JSONObject sync;

    /**
     * Returns the process-wide shared store for {@code storageDir} so the WebView bridge,
     * background sync, and Home Screen widget share one synchronized in-memory view and lock.
     */
    public static SaathiDbStore shared(File storageDir) {
        String key;
        try {
            key = storageDir.getCanonicalPath();
        } catch (IOException e) {
            key = storageDir.getAbsolutePath();
        }
        return SHARED_INSTANCES.computeIfAbsent(key, k -> new SaathiDbStore(storageDir));
    }

    public SaathiDbStore(File storageDir) {
        if (!storageDir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            storageDir.mkdirs();
        }
        this.dbFile = new File(storageDir, "saathi_android_db.json");
        this.syncFile = new File(storageDir, "saathi_android_sync.json");
        this.db = loadJsonOrDefault(dbFile, emptyDb());
        this.sync = loadJsonOrDefault(syncFile, emptySync());
        ensureDbStructure(this.db);
        ensureSyncStructure(this.sync);
    }

    public Object getLock() {
        return lock;
    }

    /** Caller must synchronize on {@link #getLock()}. */
    public JSONObject getDb() {
        return db;
    }

    /** Caller must synchronize on {@link #getLock()}. */
    public JSONObject getSync() {
        return sync;
    }

    /** Caller must synchronize on {@link #getLock()}. */
    public void saveDb() {
        ensureDbStructure(db);
        writeAtomic(dbFile, db.toString());
    }

    /** Caller must synchronize on {@link #getLock()}. */
    public void saveSync() {
        ensureSyncStructure(sync);
        writeAtomic(syncFile, sync.toString());
    }

    /* ---------------------------- JSON helpers ---------------------------- */

    public static String optNullableString(JSONObject obj, String key) {
        if (obj == null || !obj.has(key) || obj.isNull(key)) {
            return null;
        }
        Object value = obj.opt(key);
        return value instanceof String ? (String) value : null;
    }

    public static String optString(JSONObject obj, String key, String fallback) {
        String value = optNullableString(obj, key);
        return value != null ? value : fallback;
    }

    public static JSONObject cloneObject(JSONObject src) {
        if (src == null) return null;
        try {
            return new JSONObject(src.toString());
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    public static JSONArray cloneArray(JSONArray src) {
        if (src == null) return new JSONArray();
        try {
            return new JSONArray(src.toString());
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    /* ------------------------- crypto & auth helpers ---------------------- */

    public static String randomHex(int numBytes) {
        byte[] bytes = new byte[numBytes];
        RANDOM.nextBytes(bytes);
        return toHex(bytes);
    }

    public static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format("%02x", b));
        }
        return sb.toString();
    }

    public static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest((input != null ? input : "").getBytes(StandardCharsets.UTF_8));
            return toHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    public static String hashPassword(String password, String salt) {
        try {
            PBEKeySpec spec = new PBEKeySpec(
                    password.toCharArray(),
                    salt.getBytes(StandardCharsets.UTF_8),
                    PBKDF2_ITERATIONS,
                    PBKDF2_KEY_BITS
            );
            SecretKeyFactory skf = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
            byte[] hash = skf.generateSecret(spec).getEncoded();
            return "pbkdf2:" + toHex(hash);
        } catch (NoSuchAlgorithmException | InvalidKeySpecException e) {
            return "sha256:" + sha256Hex(salt + ":" + password);
        }
    }

    public static boolean verifyPassword(String password, String salt, String expectedHash) {
        if (password == null || salt == null || expectedHash == null || expectedHash.isEmpty()) {
            return false;
        }
        String actual = hashPassword(password, salt);
        byte[] a = actual.getBytes(StandardCharsets.UTF_8);
        byte[] b = expectedHash.getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(a, b);
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            int v = b & 0xFF;
            if (v < 16) sb.append('0');
            sb.append(Integer.toHexString(v));
        }
        return sb.toString();
    }

    /* --------------------------- sync settings ---------------------------- */

    public String getServerUrl() {
        synchronized (lock) {
            return normalizeServerUrl(optString(sync, "serverUrl", ""));
        }
    }

    public void setServerUrl(String url) {
        synchronized (lock) {
            String normalized = normalizeServerUrl(url);
            String previous = normalizeServerUrl(optString(sync, "serverUrl", ""));
            putQuiet(sync, "serverUrl", normalized);
            if (!normalized.equals(previous)) {
                putQuiet(sync, "remoteCookie", "");
                putQuiet(sync, "lastSyncError", "");
            }
            saveSync();
        }
    }

    public static String normalizeServerUrl(String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        if (trimmed.isEmpty()) return "";
        if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
            trimmed = "http://" + trimmed;
        }
        return trimmed;
    }

    public String getLocalSessionToken() {
        synchronized (lock) {
            return optString(sync, "localSessionToken", "");
        }
    }

    public void setLocalSessionToken(String token) {
        synchronized (lock) {
            putQuiet(sync, "localSessionToken", token != null ? token : "");
            saveSync();
        }
    }

    public String getRemoteCookie() {
        synchronized (lock) {
            return optString(sync, "remoteCookie", "");
        }
    }

    public void setRemoteCookie(String cookie) {
        synchronized (lock) {
            putQuiet(sync, "remoteCookie", cookie != null ? cookie : "");
            saveSync();
        }
    }

    public void recordSyncSuccess(long timestampMs) {
        synchronized (lock) {
            putQuiet(sync, "lastSyncAt", timestampMs);
            putQuiet(sync, "lastSyncError", "");
            saveSync();
        }
    }

    public void recordSyncError(String errorMessage) {
        synchronized (lock) {
            putQuiet(sync, "lastSyncError", errorMessage != null ? errorMessage : "Offline");
            saveSync();
        }
    }

    public void setWidgetDirtyForWebView(boolean dirty) {
        synchronized (lock) {
            putQuiet(sync, "widgetDirtyForWebView", dirty);
            saveSync();
        }
    }

    public boolean consumeWidgetDirtyForWebView() {
        synchronized (lock) {
            boolean dirty = sync.optBoolean("widgetDirtyForWebView", false);
            if (dirty) {
                putQuiet(sync, "widgetDirtyForWebView", false);
                saveSync();
            }
            return dirty;
        }
    }

    public JSONObject getSyncStatusSummary() {
        synchronized (lock) {
            JSONObject status = new JSONObject();
            String url = getServerUrl();
            JSONObject lastUser = sync.optJSONObject("lastSyncedUser");
            String activeEmail = "";
            if (lastUser != null) {
                activeEmail = optString(lastUser, "email", "");
            } else {
                JSONObject signedIn = findUserByLocalTokenUnsafe();
                if (signedIn != null) activeEmail = optString(signedIn, "email", "");
            }
            int pendingCount = countPendingItemsUnsafe(activeEmail);
            putQuiet(status, "serverUrl", url);
            putQuiet(status, "onlineConfigured", !url.isEmpty());
            putQuiet(status, "hasRemoteSession", !optString(sync, "remoteCookie", "").isEmpty());
            putQuiet(status, "lastSyncAt", sync.optLong("lastSyncAt", 0L));
            putQuiet(status, "lastSyncError", optString(sync, "lastSyncError", ""));
            putQuiet(status, "pendingCount", pendingCount);
            putQuiet(status, "activeEmail", activeEmail);
            return status;
        }
    }

    /** Returns signed-in user object for the persisted localSessionToken, or null. */
    public JSONObject findSignedInUser() {
        synchronized (lock) {
            return findUserByLocalTokenUnsafe();
        }
    }

    public JSONObject findUserByLocalTokenUnsafe() {
        String token = optString(sync, "localSessionToken", "");
        if (token.isEmpty()) return null;
        String tokenHash = sha256Hex(token);
        long now = System.currentTimeMillis();
        JSONArray sessions = db.optJSONArray("sessions");
        if (sessions == null) return null;
        String userId = null;
        for (int i = 0; i < sessions.length(); i++) {
            JSONObject session = sessions.optJSONObject(i);
            if (session == null) continue;
            if (tokenHash.equals(optString(session, "tokenHash", "")) && session.optLong("expiresAt", 0L) > now) {
                userId = optString(session, "userId", "");
                break;
            }
        }
        if (userId == null || userId.isEmpty()) return null;
        return findUserByIdUnsafe(userId);
    }

    public JSONObject findUserByIdUnsafe(String userId) {
        if (userId == null || userId.isEmpty()) return null;
        JSONArray users = db.optJSONArray("users");
        if (users == null) return null;
        for (int i = 0; i < users.length(); i++) {
            JSONObject user = users.optJSONObject(i);
            if (user != null && userId.equals(optString(user, "id", ""))) {
                return user;
            }
        }
        return null;
    }

    public JSONObject findUserByEmailUnsafe(String email) {
        if (email == null || email.isEmpty()) return null;
        String normalized = email.trim().toLowerCase();
        JSONArray users = db.optJSONArray("users");
        if (users == null) return null;
        for (int i = 0; i < users.length(); i++) {
            JSONObject user = users.optJSONObject(i);
            if (user != null && normalized.equals(optString(user, "email", ""))) {
                return user;
            }
        }
        return null;
    }

    /**
     * Upserts a user confirmed by the remote server, migrating any offline-created local data
     * under the same email if its offline userId differed from the server userId.
     * Issues/refreshes localSessionToken so offline restarts stay signed in.
     */
    public void upsertMirroredUserFromRemote(JSONObject remoteUser, String rawPasswordIfKnown) {
        if (remoteUser == null) return;
        String remoteId = optString(remoteUser, "id", "");
        String email = optString(remoteUser, "email", "").trim().toLowerCase();
        long createdAt = remoteUser.optLong("createdAt", System.currentTimeMillis());
        if (remoteId.isEmpty() || email.isEmpty()) return;

        synchronized (lock) {
            JSONArray users = db.optJSONArray("users");
            JSONObject existingByEmail = findUserByEmailUnsafe(email);
            if (existingByEmail != null) {
                String oldId = optString(existingByEmail, "id", "");
                if (!oldId.isEmpty() && !oldId.equals(remoteId)) {
                    migrateUserIdUnsafe(oldId, remoteId);
                    putQuiet(existingByEmail, "id", remoteId);
                }
                if (rawPasswordIfKnown != null && !rawPasswordIfKnown.isEmpty()) {
                    String salt = randomHex(16);
                    putQuiet(existingByEmail, "salt", salt);
                    putQuiet(existingByEmail, "hash", hashPassword(rawPasswordIfKnown, salt));
                }
                putQuiet(existingByEmail, "createdAt", createdAt);
            } else {
                JSONObject user = new JSONObject();
                putQuiet(user, "id", remoteId);
                putQuiet(user, "email", email);
                if (rawPasswordIfKnown != null && !rawPasswordIfKnown.isEmpty()) {
                    String salt = randomHex(16);
                    putQuiet(user, "salt", salt);
                    putQuiet(user, "hash", hashPassword(rawPasswordIfKnown, salt));
                } else {
                    putQuiet(user, "salt", "");
                    putQuiet(user, "hash", "");
                }
                putQuiet(user, "createdAt", createdAt);
                users.put(user);
            }

            // Ensure current localSessionToken points to remoteId so offline fallback stays authenticated
            String token = optString(sync, "localSessionToken", "");
            JSONObject active = findUserByLocalTokenUnsafe();
            if (active == null || !remoteId.equals(optString(active, "id", ""))) {
                token = newToken();
                JSONObject session = new JSONObject();
                long now = System.currentTimeMillis();
                putQuiet(session, "tokenHash", sha256Hex(token));
                putQuiet(session, "userId", remoteId);
                putQuiet(session, "createdAt", now);
                putQuiet(session, "expiresAt", now + SESSION_TTL_MS);
                db.optJSONArray("sessions").put(session);
                putQuiet(sync, "localSessionToken", token);
            }

            JSONObject lastUser = new JSONObject();
            putQuiet(lastUser, "id", remoteId);
            putQuiet(lastUser, "email", email);
            putQuiet(lastUser, "createdAt", createdAt);
            putQuiet(sync, "lastSyncedUser", lastUser);

            saveDb();
            saveSync();
        }
    }

    private void migrateUserIdUnsafe(String oldId, String newId) {
        JSONObject tasks = db.optJSONObject("tasks");
        if (tasks.has(oldId) && !tasks.has(newId)) {
            putQuiet(tasks, newId, tasks.opt(oldId));
        }
        tasks.remove(oldId);

        JSONObject personalRevs = db.optJSONObject("revisions").optJSONObject("personal");
        int oldRev = personalRevs.optInt(oldId, 0);
        if (oldRev > 0 && !personalRevs.has(newId)) {
            putQuiet(personalRevs, newId, oldRev);
        }
        personalRevs.remove(oldId);

        JSONArray teams = db.optJSONArray("teams");
        for (int i = 0; i < teams.length(); i++) {
            JSONObject team = teams.optJSONObject(i);
            if (team != null && oldId.equals(optString(team, "ownerId", ""))) {
                putQuiet(team, "ownerId", newId);
            }
        }
        JSONArray memberships = db.optJSONArray("memberships");
        for (int i = 0; i < memberships.length(); i++) {
            JSONObject m = memberships.optJSONObject(i);
            if (m != null && oldId.equals(optString(m, "userId", ""))) {
                putQuiet(m, "userId", newId);
            }
        }
        JSONObject teamTasks = db.optJSONObject("teamTasks");
        Iterator<String> teamKeys = teamTasks.keys();
        while (teamKeys.hasNext()) {
            JSONArray list = teamTasks.optJSONArray(teamKeys.next());
            if (list == null) continue;
            for (int i = 0; i < list.length(); i++) {
                JSONObject task = list.optJSONObject(i);
                if (task == null) continue;
                if (oldId.equals(optString(task, "createdBy", ""))) putQuiet(task, "createdBy", newId);
                if (oldId.equals(optString(task, "assigneeId", ""))) putQuiet(task, "assigneeId", newId);
                JSONArray assignees = task.optJSONArray("assigneeIds");
                if (assignees != null) {
                    for (int j = 0; j < assignees.length(); j++) {
                        if (oldId.equals(assignees.optString(j, ""))) {
                            try {
                                assignees.put(j, newId);
                            } catch (JSONException ignored) {
                            }
                        }
                    }
                }
            }
        }
        JSONArray sessions = db.optJSONArray("sessions");
        for (int i = 0; i < sessions.length(); i++) {
            JSONObject s = sessions.optJSONObject(i);
            if (s != null && oldId.equals(optString(s, "userId", ""))) {
                putQuiet(s, "userId", newId);
            }
        }
    }

    /* ----------------------- remote mirror & offline diff ----------------- */

    public void cacheRemotePersonalTasks(String userId, String email, JSONArray remoteTasks, int remoteRevision) {
        if (userId == null || userId.isEmpty()) return;
        synchronized (lock) {
            putQuiet(db.optJSONObject("tasks"), userId, cloneArray(remoteTasks));
            putQuiet(db.optJSONObject("revisions").optJSONObject("personal"), userId, Math.max(0, remoteRevision));
            saveDb();

            if (email != null && !email.isEmpty()) {
                JSONObject state = getOrCreateEmailSyncStateUnsafe(email);
                putQuiet(state, "dirtyPersonal", false);
                putQuiet(state, "modifiedTaskIds", new JSONArray());
                putQuiet(state, "deletedTaskIds", new JSONArray());
                putQuiet(state, "baselineTaskIds", extractTaskIds(remoteTasks));
                saveSync();
            }
        }
    }

    public void recordOfflinePersonalDiff(String email, JSONArray previousTasks, JSONArray nextTasks) {
        if (email == null || email.isEmpty()) return;
        synchronized (lock) {
            JSONObject state = getOrCreateEmailSyncStateUnsafe(email);
            Set<String> modified = jsonArrayToSet(state.optJSONArray("modifiedTaskIds"));
            Set<String> deleted = jsonArrayToSet(state.optJSONArray("deletedTaskIds"));
            Set<String> baseline = jsonArrayToSet(state.optJSONArray("baselineTaskIds"));

            java.util.Map<String, String> prevSerialized = new java.util.HashMap<>();
            if (previousTasks != null) {
                for (int i = 0; i < previousTasks.length(); i++) {
                    JSONObject t = previousTasks.optJSONObject(i);
                    if (t != null) {
                        String id = optString(t, "id", "");
                        if (!id.isEmpty()) prevSerialized.put(id, t.toString());
                    }
                }
            }

            Set<String> nextIds = new HashSet<>();
            if (nextTasks != null) {
                for (int i = 0; i < nextTasks.length(); i++) {
                    JSONObject t = nextTasks.optJSONObject(i);
                    if (t == null) continue;
                    String id = optString(t, "id", "");
                    if (id.isEmpty()) continue;
                    nextIds.add(id);
                    deleted.remove(id);
                    String prevJson = prevSerialized.get(id);
                    if (prevJson == null || !prevJson.equals(t.toString())) {
                        modified.add(id);
                    }
                }
            }

            for (String prevId : prevSerialized.keySet()) {
                if (!nextIds.contains(prevId)) {
                    modified.remove(prevId);
                    if (baseline.contains(prevId)) {
                        deleted.add(prevId);
                    }
                }
            }
            for (String baseId : baseline) {
                if (!nextIds.contains(baseId)) {
                    deleted.add(baseId);
                }
            }

            putQuiet(state, "dirtyPersonal", true);
            putQuiet(state, "modifiedTaskIds", setToJsonArray(modified));
            putQuiet(state, "deletedTaskIds", setToJsonArray(deleted));
            saveSync();
        }
    }

    public boolean hasPendingPersonalSync(String email) {
        if (email == null || email.isEmpty()) return false;
        synchronized (lock) {
            JSONObject emailStates = sync.optJSONObject("emailSyncStates");
            if (emailStates == null) return false;
            JSONObject state = emailStates.optJSONObject(email.trim().toLowerCase());
            return state != null && state.optBoolean("dirtyPersonal", false);
        }
    }

    public JSONObject getEmailSyncStateCopy(String email) {
        synchronized (lock) {
            JSONObject state = getOrCreateEmailSyncStateUnsafe(email);
            return cloneObject(state);
        }
    }

    public void enqueueTeamMutation(JSONObject mutation) {
        synchronized (lock) {
            JSONArray queue = sync.optJSONArray("pendingTeamMutations");
            queue.put(mutation);
            saveSync();
        }
    }

    public JSONArray getPendingTeamMutationsCopy() {
        synchronized (lock) {
            return cloneArray(sync.optJSONArray("pendingTeamMutations"));
        }
    }

    public void setPendingTeamMutations(JSONArray remaining) {
        synchronized (lock) {
            putQuiet(sync, "pendingTeamMutations", remaining != null ? cloneArray(remaining) : new JSONArray());
            saveSync();
        }
    }

    public void replaceCachedTeams(String viewerId, JSONArray remoteTeams) {
        if (viewerId == null || viewerId.isEmpty() || remoteTeams == null) return;
        synchronized (lock) {
            Set<String> remoteTeamIds = new HashSet<>();
            JSONArray teams = db.optJSONArray("teams");
            JSONArray memberships = db.optJSONArray("memberships");
            JSONArray invites = db.optJSONArray("teamInvites");

            for (int i = 0; i < remoteTeams.length(); i++) {
                JSONObject rt = remoteTeams.optJSONObject(i);
                if (rt == null) continue;
                String teamId = optString(rt, "id", "");
                if (teamId.isEmpty()) continue;
                remoteTeamIds.add(teamId);

                upsertTeamRowUnsafe(teams, teamId, optString(rt, "name", "Team"),
                        optString(rt, "ownerId", viewerId), rt.optLong("createdAt", System.currentTimeMillis()));

                // Replace memberships for this team
                memberships = filterOutByField(memberships, "teamId", teamId);
                JSONArray rMembers = rt.optJSONArray("members");
                if (rMembers != null) {
                    for (int j = 0; j < rMembers.length(); j++) {
                        JSONObject rm = rMembers.optJSONObject(j);
                        if (rm == null) continue;
                        String mId = optString(rm, "id", "");
                        String mEmail = optString(rm, "email", "").trim().toLowerCase();
                        long joinedAt = rm.optLong("joinedAt", System.currentTimeMillis());
                        if (mId.isEmpty()) continue;
                        upsertMemberUserStubUnsafe(mId, mEmail, joinedAt);
                        JSONObject mem = new JSONObject();
                        putQuiet(mem, "teamId", teamId);
                        putQuiet(mem, "userId", mId);
                        putQuiet(mem, "joinedAt", joinedAt);
                        memberships.put(mem);
                    }
                }

                // Replace pendingInvites if server included them (owner view)
                if (viewerId.equals(optString(rt, "ownerId", ""))) {
                    invites = filterOutByField(invites, "teamId", teamId);
                    JSONArray rInvites = rt.optJSONArray("pendingInvites");
                    if (rInvites != null) {
                        for (int j = 0; j < rInvites.length(); j++) {
                            JSONObject ri = rInvites.optJSONObject(j);
                            if (ri == null) continue;
                            JSONObject inv = new JSONObject();
                            putQuiet(inv, "id", optString(ri, "id", newToken()));
                            putQuiet(inv, "teamId", teamId);
                            putQuiet(inv, "email", optString(ri, "email", "").trim().toLowerCase());
                            putQuiet(inv, "invitedBy", viewerId);
                            putQuiet(inv, "createdAt", ri.optLong("createdAt", System.currentTimeMillis()));
                            invites.put(inv);
                        }
                    }
                }
            }

            // Remove viewer's memberships to teams no longer returned by server
            JSONArray cleanedMemberships = new JSONArray();
            for (int i = 0; i < memberships.length(); i++) {
                JSONObject m = memberships.optJSONObject(i);
                if (m == null) continue;
                String tId = optString(m, "teamId", "");
                String uId = optString(m, "userId", "");
                if (viewerId.equals(uId) && !remoteTeamIds.contains(tId)) {
                    continue;
                }
                cleanedMemberships.put(m);
            }

            putQuiet(db, "memberships", cleanedMemberships);
            putQuiet(db, "teamInvites", invites);
            saveDb();
        }
    }

    public void replaceCachedTeamTasks(String teamId, JSONArray tasks) {
        if (teamId == null || teamId.isEmpty() || tasks == null) return;
        synchronized (lock) {
            putQuiet(db.optJSONObject("teamTasks"), teamId, cloneArray(tasks));
            saveDb();
        }
    }

    public void replaceCachedTeamActivity(String teamId, JSONArray activity) {
        if (teamId == null || teamId.isEmpty() || activity == null) return;
        synchronized (lock) {
            putQuiet(db.optJSONObject("teamActivity"), teamId, cloneArray(activity));
            saveDb();
        }
    }

    /* ------------------------- internal DB helpers ------------------------ */

    private int countPendingItemsUnsafe(String email) {
        int count = 0;
        if (email != null && !email.isEmpty()) {
            JSONObject emailStates = sync.optJSONObject("emailSyncStates");
            JSONObject state = emailStates != null ? emailStates.optJSONObject(email.trim().toLowerCase()) : null;
            if (state != null && state.optBoolean("dirtyPersonal", false)) {
                count += 1;
            }
        }
        JSONArray queue = sync.optJSONArray("pendingTeamMutations");
        if (queue != null) count += queue.length();
        return count;
    }

    private JSONObject getOrCreateEmailSyncStateUnsafe(String email) {
        String key = email != null ? email.trim().toLowerCase() : "";
        JSONObject states = sync.optJSONObject("emailSyncStates");
        if (states == null) {
            states = new JSONObject();
            putQuiet(sync, "emailSyncStates", states);
        }
        JSONObject entry = states.optJSONObject(key);
        if (entry == null) {
            entry = new JSONObject();
            putQuiet(entry, "dirtyPersonal", false);
            putQuiet(entry, "modifiedTaskIds", new JSONArray());
            putQuiet(entry, "deletedTaskIds", new JSONArray());
            putQuiet(entry, "baselineTaskIds", new JSONArray());
            putQuiet(states, key, entry);
        }
        return entry;
    }

    private void upsertTeamRowUnsafe(JSONArray teams, String id, String name, String ownerId, long createdAt) {
        for (int i = 0; i < teams.length(); i++) {
            JSONObject t = teams.optJSONObject(i);
            if (t != null && id.equals(optString(t, "id", ""))) {
                putQuiet(t, "name", name);
                putQuiet(t, "ownerId", ownerId);
                putQuiet(t, "createdAt", createdAt);
                return;
            }
        }
        JSONObject row = new JSONObject();
        putQuiet(row, "id", id);
        putQuiet(row, "name", name);
        putQuiet(row, "ownerId", ownerId);
        putQuiet(row, "createdAt", createdAt);
        teams.put(row);
    }

    private void upsertMemberUserStubUnsafe(String id, String email, long createdAt) {
        if (findUserByIdUnsafe(id) != null) return;
        JSONObject u = new JSONObject();
        putQuiet(u, "id", id);
        putQuiet(u, "email", email);
        putQuiet(u, "salt", "");
        putQuiet(u, "hash", "");
        putQuiet(u, "createdAt", createdAt);
        db.optJSONArray("users").put(u);
    }

    private static JSONArray filterOutByField(JSONArray array, String field, String value) {
        JSONArray out = new JSONArray();
        if (array == null) return out;
        for (int i = 0; i < array.length(); i++) {
            JSONObject item = array.optJSONObject(i);
            if (item != null && !value.equals(optString(item, field, ""))) {
                out.put(item);
            }
        }
        return out;
    }

    private static JSONArray extractTaskIds(JSONArray tasks) {
        JSONArray ids = new JSONArray();
        if (tasks == null) return ids;
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject t = tasks.optJSONObject(i);
            if (t == null) continue;
            String id = optString(t, "id", "");
            if (!id.isEmpty()) ids.put(id);
        }
        return ids;
    }

    public static Set<String> jsonArrayToSet(JSONArray arr) {
        Set<String> set = new HashSet<>();
        if (arr == null) return set;
        for (int i = 0; i < arr.length(); i++) {
            String s = arr.optString(i, "");
            if (s != null && !s.isEmpty() && !"null".equals(s)) {
                set.add(s);
            }
        }
        return set;
    }

    private static JSONArray setToJsonArray(Set<String> set) {
        JSONArray arr = new JSONArray();
        for (String item : set) arr.put(item);
        return arr;
    }

    private static JSONObject emptyDb() {
        JSONObject root = new JSONObject();
        ensureDbStructure(root);
        return root;
    }

    private static JSONObject emptySync() {
        JSONObject root = new JSONObject();
        ensureSyncStructure(root);
        return root;
    }

    private static void ensureDbStructure(JSONObject obj) {
        ensureArray(obj, "users");
        ensureArray(obj, "sessions");
        ensureObject(obj, "tasks");
        JSONObject revs = ensureObject(obj, "revisions");
        ensureObject(revs, "personal");
        ensureObject(revs, "teamTasks");
        ensureArray(obj, "teams");
        ensureArray(obj, "memberships");
        ensureArray(obj, "teamInvites");
        ensureObject(obj, "teamTasks");
        ensureObject(obj, "teamActivity");
    }

    private static void ensureSyncStructure(JSONObject obj) {
        if (!obj.has("serverUrl")) putQuiet(obj, "serverUrl", "");
        if (!obj.has("localSessionToken")) putQuiet(obj, "localSessionToken", "");
        if (!obj.has("remoteCookie")) putQuiet(obj, "remoteCookie", "");
        if (!obj.has("lastSyncAt")) putQuiet(obj, "lastSyncAt", 0L);
        if (!obj.has("lastSyncError")) putQuiet(obj, "lastSyncError", "");
        ensureObject(obj, "emailSyncStates");
        ensureArray(obj, "pendingTeamMutations");
    }

    private static void ensureArray(JSONObject obj, String key) {
        if (!(obj.opt(key) instanceof JSONArray)) {
            putQuiet(obj, key, new JSONArray());
        }
    }

    private static JSONObject ensureObject(JSONObject obj, String key) {
        Object existing = obj.opt(key);
        if (existing instanceof JSONObject) {
            return (JSONObject) existing;
        }
        JSONObject created = new JSONObject();
        putQuiet(obj, key, created);
        return created;
    }

    public static void putQuiet(JSONObject obj, String key, Object value) {
        try {
            obj.put(key, value);
        } catch (JSONException ignored) {
        }
    }

    private static JSONObject loadJsonOrDefault(File file, JSONObject fallback) {
        if (!file.exists()) return fallback;
        try (FileInputStream fis = new FileInputStream(file);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = fis.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            String text = bos.toString(StandardCharsets.UTF_8.name());
            if (text.trim().isEmpty()) return fallback;
            return new JSONObject(text);
        } catch (IOException | JSONException e) {
            return fallback;
        }
    }

    private static void writeAtomic(File target, String contents) {
        File tmp = new File(target.getParentFile(), target.getName() + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(contents.getBytes(StandardCharsets.UTF_8));
            fos.getFD().sync();
        } catch (IOException e) {
            return;
        }
        if (target.exists() && !target.delete()) {
            // Best-effort overwrite fallback if rename fails on older Android FS
            try (FileOutputStream fos = new FileOutputStream(target)) {
                fos.write(contents.getBytes(StandardCharsets.UTF_8));
            } catch (IOException ignored) {
            }
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
            return;
        }
        if (!tmp.renameTo(target)) {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }
}
