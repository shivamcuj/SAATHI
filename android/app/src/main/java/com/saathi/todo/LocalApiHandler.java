package com.saathi.todo;

import java.io.UnsupportedEncodingException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Pure Java implementation of Saathi's REST API backed by {@link SaathiDbStore}.
 * Runs completely offline inside the Android app with full feature parity:
 * auth, personal tasks with revisions, daily/weekly/monthly recurring rollover,
 * teams, multi-member assignment, activity logs, and assigned-task views.
 */
public final class LocalApiHandler {
    private static final int MIN_PASSWORD_LENGTH = 8;
    private static final int MAX_PASSWORD = 200;
    private static final int MAX_TASKS = 2000;
    private static final int MAX_TEXT = 500;
    private static final int MAX_NOTES = 2000;
    private static final int MAX_TEAM_NAME = 60;
    private static final int MAX_TEAM_MEMBERS = 50;
    private static final int MAX_TEAMS_PER_USER = 20;
    private static final int MAX_TAG_LENGTH = 30;
    private static final int MAX_TAGS_PER_TASK = 15;

    private static final Pattern EMAIL_RE = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    private static final Pattern DATE_RE = Pattern.compile("^\\d{4}-\\d{2}-\\d{2}$");
    private static final Pattern TIME_RE = Pattern.compile("^([01]\\d|2[0-3]):[0-5]\\d$");
    private static final Pattern IF_MATCH_RE = Pattern.compile("^\\s*\"(\\d+)\"\\s*$");
    private static final Pattern TSK_EXACT_RE = Pattern.compile("^TSK-\\d{5}$");
    private static final Pattern TSK_NUM_RE = Pattern.compile("^TSK-(\\d+)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern ANY_NUM_RE = Pattern.compile("\\d{3,5}");

    private static final Set<String> PRIORITIES = new HashSet<>(Arrays.asList("low", "medium", "high", "urgent"));
    private static final Set<String> RECURRENCE_CADENCES = new HashSet<>(
            Arrays.asList("None", "Daily", "Weekly", "Bi-weekly", "Monthly"));
    private static final Set<String> TEAM_TASK_CREATE_KEYS = new HashSet<>(Arrays.asList(
            "text", "priority", "dueDate", "dueTime", "notes", "progress",
            "assigneeId", "assigneeIds", "dueAt", "dueTimeZone", "subtasks", "tags",
            "category", "originalDueDate", "dateShifted", "deadline", "completedAt",
            "repeatedTask", "recurrenceId", "recurrenceSpawned",
            "shiftCount", "shiftDays", "shiftReason"
    ));
    private static final Set<String> TEAM_TASK_PATCH_KEYS;

    static {
        TEAM_TASK_PATCH_KEYS = new HashSet<>(TEAM_TASK_CREATE_KEYS);
        TEAM_TASK_PATCH_KEYS.add("done");
    }

    private static final Random TASK_ID_RANDOM = new Random();

    private final SaathiDbStore store;

    private static final class ApiHttpException extends RuntimeException {
        final int status;
        final JSONObject details;

        ApiHttpException(int status, String message) {
            this(status, message, null);
        }

        ApiHttpException(int status, String message, JSONObject details) {
            super(message);
            this.status = status;
            this.details = details;
        }
    }

    public LocalApiHandler(SaathiDbStore store) {
        this.store = store;
    }

    public SaathiApiResponse handle(String method, String pathAndQuery, Map<String, String> headers, String rawBody) {
        String upperMethod = method != null ? method.trim().toUpperCase() : "GET";
        String path = stripQuery(pathAndQuery);
        if (!path.startsWith("/api/")) {
            return SaathiApiResponse.error(404, "Not found");
        }

        Map<String, String> safeHeaders = headers != null ? headers : Collections.emptyMap();

        try {
            synchronized (store.getLock()) {
                pruneExpiredSessionsUnsafe();

                if ("POST".equals(upperMethod) && "/api/auth/register".equals(path)) {
                    return handleRegisterUnsafe(parseJsonObject(rawBody));
                }
                if ("POST".equals(upperMethod) && "/api/auth/login".equals(path)) {
                    return handleLoginUnsafe(parseJsonObject(rawBody));
                }
                if ("POST".equals(upperMethod) && "/api/auth/logout".equals(path)) {
                    return handleLogoutUnsafe();
                }
                if ("GET".equals(upperMethod) && "/api/auth/me".equals(path)) {
                    return handleMeUnsafe();
                }
                if ("GET".equals(upperMethod) && "/api/auth/reset-capabilities".equals(path)) {
                    return SaathiApiResponse.json(200, new JSONObject()
                            .put("emailConfigured", false)
                            .put("loopbackConsole", false)
                            .put("desktopApp", false)
                            .put("canConfigureSmtp", false)
                            .put("recoveryKeySupported", false));
                }
                if (path.equals("/api/auth/forgot") || path.equals("/api/auth/reset")
                        || path.equals("/api/auth/recover") || path.equals("/api/auth/recovery-key")
                        || path.equals("/api/auth/smtp")) {
                    return SaathiApiResponse.error(
                            503,
                            "Password recovery and email settings require connecting to your online SAATHI server."
                    );
                }
                if ("GET".equals(upperMethod) && "/api/me/assigned-tasks".equals(path)) {
                    return handleAssignedTasksUnsafe();
                }
                if ("/api/tasks".equals(path)) {
                    if ("GET".equals(upperMethod)) return handleGetTasksUnsafe();
                    if ("PUT".equals(upperMethod)) return handlePutTasksUnsafe(safeHeaders, parseJsonObject(rawBody));
                }
                if ("/api/teams".equals(path)) {
                    if ("GET".equals(upperMethod)) return handleGetTeamsUnsafe();
                    if ("POST".equals(upperMethod)) return handleCreateTeamUnsafe(parseJsonObject(rawBody));
                }

                String[] segments = path.substring("/api/".length()).split("/");
                // /api/teams/:teamId
                if (segments.length == 2 && "teams".equals(segments[0])) {
                    String teamId = urlDecode(segments[1]);
                    if ("PATCH".equals(upperMethod)) return handleRenameTeamUnsafe(teamId, parseJsonObject(rawBody));
                    if ("DELETE".equals(upperMethod)) return handleDeleteTeamUnsafe(teamId);
                }
                // /api/teams/:teamId/members
                if (segments.length == 3 && "teams".equals(segments[0]) && "members".equals(segments[2])) {
                    if ("POST".equals(upperMethod)) {
                        return handleAddTeamMemberUnsafe(urlDecode(segments[1]), parseJsonObject(rawBody));
                    }
                }
                // /api/teams/:teamId/members/:userId
                if (segments.length == 4 && "teams".equals(segments[0]) && "members".equals(segments[2])) {
                    if ("DELETE".equals(upperMethod)) {
                        return handleRemoveTeamMemberUnsafe(urlDecode(segments[1]), urlDecode(segments[3]));
                    }
                }
                // /api/teams/:teamId/invites/:inviteId
                if (segments.length == 4 && "teams".equals(segments[0]) && "invites".equals(segments[2])) {
                    if ("DELETE".equals(upperMethod)) {
                        return handleCancelInviteUnsafe(urlDecode(segments[1]), urlDecode(segments[3]));
                    }
                }
                // /api/teams/:teamId/leave
                if (segments.length == 3 && "teams".equals(segments[0]) && "leave".equals(segments[2])) {
                    if ("POST".equals(upperMethod)) {
                        return handleLeaveTeamUnsafe(urlDecode(segments[1]));
                    }
                }
                // /api/teams/:teamId/tasks
                if (segments.length == 3 && "teams".equals(segments[0]) && "tasks".equals(segments[2])) {
                    String teamId = urlDecode(segments[1]);
                    if ("GET".equals(upperMethod)) return handleGetTeamTasksUnsafe(teamId);
                    if ("POST".equals(upperMethod)) return handleCreateTeamTaskUnsafe(teamId, parseJsonObject(rawBody));
                }
                // /api/teams/:teamId/activity
                if (segments.length == 3 && "teams".equals(segments[0]) && "activity".equals(segments[2])) {
                    if ("GET".equals(upperMethod)) return handleGetTeamActivityUnsafe(urlDecode(segments[1]));
                }
                // /api/teams/:teamId/tasks/:taskId
                if (segments.length == 4 && "teams".equals(segments[0]) && "tasks".equals(segments[2])) {
                    String teamId = urlDecode(segments[1]);
                    String taskId = urlDecode(segments[3]);
                    if ("PATCH".equals(upperMethod)) {
                        return handlePatchTeamTaskUnsafe(teamId, taskId, safeHeaders, parseJsonObject(rawBody));
                    }
                    if ("DELETE".equals(upperMethod)) {
                        return handleDeleteTeamTaskUnsafe(teamId, taskId);
                    }
                }

                return SaathiApiResponse.error(404, "Not found");
            }
        } catch (ApiHttpException ex) {
            return SaathiApiResponse.error(ex.status, ex.getMessage(), ex.details);
        } catch (JSONException ex) {
            return SaathiApiResponse.error(500, "Something went wrong");
        }
    }

    /* ----------------------------- auth handlers ---------------------------- */

    private SaathiApiResponse handleRegisterUnsafe(JSONObject body) throws JSONException {
        String email = normalizeEmail(SaathiDbStore.optString(body, "email", ""));
        String password = SaathiDbStore.optString(body, "password", "");
        validateCredentials(email, password);

        if (store.findUserByEmailUnsafe(email) != null) {
            throw new ApiHttpException(409, "An account with that email already exists");
        }

        String salt = SaathiDbStore.randomHex(16);
        String hash = SaathiDbStore.hashPassword(password, salt);
        JSONObject user = new JSONObject();
        user.put("id", UUID.randomUUID().toString());
        user.put("email", email);
        user.put("salt", salt);
        user.put("hash", hash);
        user.put("createdAt", System.currentTimeMillis());

        store.getDb().optJSONArray("users").put(user);
        claimInvitesUnsafe(user);
        startLocalSessionUnsafe(user);
        store.saveDb();
        store.saveSync();

        return SaathiApiResponse.json(201, new JSONObject().put("user", publicUser(user)));
    }

    private SaathiApiResponse handleLoginUnsafe(JSONObject body) throws JSONException {
        String email = normalizeEmail(SaathiDbStore.optString(body, "email", ""));
        String password = SaathiDbStore.optString(body, "password", "");
        if (!EMAIL_RE.matcher(email).matches() || password.isEmpty()) {
            throw new ApiHttpException(400, "Email and password are required");
        }

        JSONObject user = store.findUserByEmailUnsafe(email);
        if (user == null || !SaathiDbStore.verifyPassword(
                password,
                SaathiDbStore.optString(user, "salt", ""),
                SaathiDbStore.optString(user, "hash", "")
        )) {
            throw new ApiHttpException(401, "Incorrect email or password");
        }

        claimInvitesUnsafe(user);
        startLocalSessionUnsafe(user);
        store.saveDb();
        store.saveSync();

        return SaathiApiResponse.json(200, new JSONObject().put("user", publicUser(user)));
    }

    private SaathiApiResponse handleLogoutUnsafe() throws JSONException {
        String token = SaathiDbStore.optString(store.getSync(), "localSessionToken", "");
        if (!token.isEmpty()) {
            String tokenHash = SaathiDbStore.sha256Hex(token);
            JSONArray sessions = store.getDb().optJSONArray("sessions");
            JSONArray kept = new JSONArray();
            for (int i = 0; i < sessions.length(); i++) {
                JSONObject s = sessions.optJSONObject(i);
                if (s != null && !tokenHash.equals(SaathiDbStore.optString(s, "tokenHash", ""))) {
                    kept.put(s);
                }
            }
            store.getDb().put("sessions", kept);
            store.getSync().put("localSessionToken", "");
            store.saveDb();
            store.saveSync();
        }
        return SaathiApiResponse.json(200, new JSONObject().put("ok", true));
    }

    private SaathiApiResponse handleMeUnsafe() throws JSONException {
        JSONObject user = store.findUserByLocalTokenUnsafe();
        if (user == null) {
            throw new ApiHttpException(401, "Not signed in");
        }
        return SaathiApiResponse.json(200, new JSONObject().put("user", publicUser(user)));
    }

    /* ---------------------------- personal tasks ---------------------------- */

    private SaathiApiResponse handleGetTasksUnsafe() throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        JSONObject tasksMap = store.getDb().optJSONObject("tasks");
        JSONArray currentTasks = tasksMap.optJSONArray(userId);
        if (currentTasks == null) currentTasks = new JSONArray();

        RolloverResult rolled = rolloverRecurringTasks(currentTasks, Instant.now(), false);
        JSONObject personalRevs = store.getDb().optJSONObject("revisions").optJSONObject("personal");
        int revision = personalRevs.optInt(userId, 0);
        if (rolled.changed) {
            tasksMap.put(userId, rolled.tasks);
            revision += 1;
            personalRevs.put(userId, revision);
            store.saveDb();
            currentTasks = rolled.tasks;
        }

        JSONObject payload = new JSONObject();
        payload.put("tasks", currentTasks);
        payload.put("revision", revision);
        return SaathiApiResponse.json(200, payload);
    }

    private SaathiApiResponse handlePutTasksUnsafe(Map<String, String> headers, JSONObject body) throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        JSONArray rawTasks = body.optJSONArray("tasks");
        if (rawTasks == null) {
            throw new ApiHttpException(400, "tasks must be an array");
        }
        if (rawTasks.length() > MAX_TASKS) {
            throw new ApiHttpException(400, "You can have at most " + MAX_TASKS + " tasks");
        }

        JSONObject personalRevs = store.getDb().optJSONObject("revisions").optJSONObject("personal");
        int currentRevision = personalRevs.optInt(userId, 0);
        Integer expectedRevision = parseIfMatch(getHeader(headers, "if-match"));
        if (expectedRevision == null) {
            throw new ApiHttpException(428, "A current revision is required");
        }
        if (expectedRevision != currentRevision) {
            JSONArray existing = store.getDb().optJSONObject("tasks").optJSONArray(userId);
            JSONObject details = new JSONObject();
            details.put("tasks", existing != null ? existing : new JSONArray());
            details.put("revision", currentRevision);
            throw new ApiHttpException(409, "Tasks changed elsewhere", details);
        }

        JSONArray validated = new JSONArray();
        for (int i = 0; i < rawTasks.length(); i++) {
            validated.put(validatePersonalTask(rawTasks.opt(i), i));
        }

        store.getDb().optJSONObject("tasks").put(userId, validated);
        int nextRevision = currentRevision + 1;
        personalRevs.put(userId, nextRevision);
        store.saveDb();

        JSONObject payload = new JSONObject();
        payload.put("tasks", validated);
        payload.put("revision", nextRevision);
        Map<String, String> extraHeaders = new HashMap<>();
        extraHeaders.put("ETag", "\"" + nextRevision + "\"");
        return SaathiApiResponse.json(200, payload, extraHeaders);
    }

    private SaathiApiResponse handleAssignedTasksUnsafe() throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");

        List<JSONObject> assigned = new ArrayList<>();
        JSONArray teams = store.getDb().optJSONArray("teams");
        JSONObject teamTasksMap = store.getDb().optJSONObject("teamTasks");

        for (int i = 0; i < teams.length(); i++) {
            JSONObject team = teams.optJSONObject(i);
            if (team == null) continue;
            String teamId = SaathiDbStore.optString(team, "id", "");
            if (!isMemberUnsafe(teamId, userId)) continue;
            String teamName = SaathiDbStore.optString(team, "name", "Team");
            JSONArray tasks = teamTasksMap.optJSONArray(teamId);
            if (tasks == null) continue;

            for (int j = 0; j < tasks.length(); j++) {
                JSONObject task = tasks.optJSONObject(j);
                if (task == null) continue;
                if (!isTaskAssignedToUser(task, userId)) continue;
                JSONObject copy = SaathiDbStore.cloneObject(task);
                copy.put("teamId", teamId);
                copy.put("teamName", teamName);
                assigned.add(copy);
            }
        }

        assigned.sort((a, b) -> {
            boolean aDone = a.optBoolean("done", false);
            boolean bDone = b.optBoolean("done", false);
            if (aDone != bDone) return aDone ? 1 : -1;
            String aKey = SaathiDbStore.optString(a, "dueDate", "9999-99-99");
            String bKey = SaathiDbStore.optString(b, "dueDate", "9999-99-99");
            int cmp = aKey.compareTo(bKey);
            if (cmp != 0) return cmp;
            return Long.compare(a.optLong("createdAt", 0L), b.optLong("createdAt", 0L));
        });

        JSONArray result = new JSONArray();
        for (JSONObject item : assigned) result.put(item);
        return SaathiApiResponse.json(200, new JSONObject().put("tasks", result));
    }

    /* -------------------------------- teams --------------------------------- */

    private SaathiApiResponse handleGetTeamsUnsafe() throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        return SaathiApiResponse.json(200, new JSONObject().put("teams", teamsForUserUnsafe(userId)));
    }

    private SaathiApiResponse handleCreateTeamUnsafe(JSONObject body) throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        String name = validateTeamName(SaathiDbStore.optNullableString(body, "name"));

        JSONArray teams = store.getDb().optJSONArray("teams");
        int owned = 0;
        for (int i = 0; i < teams.length(); i++) {
            JSONObject t = teams.optJSONObject(i);
            if (t != null && userId.equals(SaathiDbStore.optString(t, "ownerId", ""))) owned++;
        }
        if (owned >= MAX_TEAMS_PER_USER) {
            throw new ApiHttpException(400, "You can host at most " + MAX_TEAMS_PER_USER + " teams");
        }

        long now = System.currentTimeMillis();
        JSONObject team = new JSONObject();
        team.put("id", UUID.randomUUID().toString());
        team.put("name", name);
        team.put("ownerId", userId);
        team.put("createdAt", now);
        teams.put(team);

        JSONObject membership = new JSONObject();
        membership.put("teamId", team.getString("id"));
        membership.put("userId", userId);
        membership.put("joinedAt", now);
        store.getDb().optJSONArray("memberships").put(membership);
        store.saveDb();

        return SaathiApiResponse.json(201, new JSONObject().put("team", teamViewUnsafe(team, userId)));
    }

    private SaathiApiResponse handleRenameTeamUnsafe(String teamId, JSONObject body) throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        JSONObject team = teamForMemberUnsafe(teamId, userId);
        requireHost(team, userId);
        team.put("name", validateTeamName(SaathiDbStore.optNullableString(body, "name")));
        store.saveDb();
        return SaathiApiResponse.json(200, new JSONObject().put("team", teamViewUnsafe(team, userId)));
    }

    private SaathiApiResponse handleDeleteTeamUnsafe(String teamId) throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        JSONObject team = teamForMemberUnsafe(teamId, userId);
        requireHost(team, userId);

        store.getDb().put("teams", filterOut(store.getDb().optJSONArray("teams"), "id", teamId));
        store.getDb().put("memberships", filterOut(store.getDb().optJSONArray("memberships"), "teamId", teamId));
        store.getDb().put("teamInvites", filterOut(store.getDb().optJSONArray("teamInvites"), "teamId", teamId));
        store.getDb().optJSONObject("teamTasks").remove(teamId);
        store.getDb().optJSONObject("teamActivity").remove(teamId);
        store.saveDb();

        return SaathiApiResponse.json(200, new JSONObject().put("ok", true));
    }

    private SaathiApiResponse handleAddTeamMemberUnsafe(String teamId, JSONObject body) throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        String userEmail = SaathiDbStore.optString(user, "email", "");
        JSONObject team = teamForMemberUnsafe(teamId, userId);
        requireHost(team, userId);

        String email = normalizeEmail(SaathiDbStore.optString(body, "email", ""));
        if (!EMAIL_RE.matcher(email).matches()) throw new ApiHttpException(400, "Enter a valid email address");
        if (email.equals(userEmail)) throw new ApiHttpException(400, "You are already on this team");

        JSONObject existingUser = store.findUserByEmailUnsafe(email);
        if (existingUser != null && isMemberUnsafe(teamId, SaathiDbStore.optString(existingUser, "id", ""))) {
            throw new ApiHttpException(409, "That person is already on this team");
        }
        JSONArray invites = store.getDb().optJSONArray("teamInvites");
        for (int i = 0; i < invites.length(); i++) {
            JSONObject inv = invites.optJSONObject(i);
            if (inv != null && teamId.equals(SaathiDbStore.optString(inv, "teamId", ""))
                    && email.equals(SaathiDbStore.optString(inv, "email", ""))) {
                throw new ApiHttpException(409, "That email has already been invited");
            }
        }

        int seats = memberIdsUnsafe(teamId).size() + countInvitesForTeamUnsafe(teamId);
        if (seats >= MAX_TEAM_MEMBERS) {
            throw new ApiHttpException(400, "A team can have at most " + MAX_TEAM_MEMBERS + " people");
        }

        if (existingUser != null) {
            JSONObject membership = new JSONObject();
            membership.put("teamId", teamId);
            membership.put("userId", existingUser.getString("id"));
            membership.put("joinedAt", System.currentTimeMillis());
            store.getDb().optJSONArray("memberships").put(membership);
            recordTeamActivityUnsafe(teamId, user, "added member", null, email);
        } else {
            JSONObject invite = new JSONObject();
            invite.put("id", UUID.randomUUID().toString());
            invite.put("teamId", teamId);
            invite.put("email", email);
            invite.put("invitedBy", userId);
            invite.put("createdAt", System.currentTimeMillis());
            invites.put(invite);
        }

        store.saveDb();
        JSONObject res = new JSONObject();
        res.put("team", teamViewUnsafe(team, userId));
        res.put("status", existingUser != null ? "member" : "invited");
        return SaathiApiResponse.json(200, res);
    }

    private SaathiApiResponse handleRemoveTeamMemberUnsafe(String teamId, String targetId) throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        JSONObject team = teamForMemberUnsafe(teamId, userId);
        requireHost(team, userId);

        String ownerId = SaathiDbStore.optString(team, "ownerId", "");
        if (targetId.equals(ownerId)) throw new ApiHttpException(400, "The host cannot be removed");
        if (!isMemberUnsafe(teamId, targetId)) throw new ApiHttpException(404, "That person is not on this team");

        removeMembershipUnsafe(teamId, targetId, ownerId);
        store.saveDb();
        return SaathiApiResponse.json(200, new JSONObject().put("team", teamViewUnsafe(team, userId)));
    }

    private SaathiApiResponse handleCancelInviteUnsafe(String teamId, String inviteId) throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        JSONObject team = teamForMemberUnsafe(teamId, userId);
        requireHost(team, userId);

        JSONArray invites = store.getDb().optJSONArray("teamInvites");
        JSONArray kept = new JSONArray();
        boolean changed = false;
        for (int i = 0; i < invites.length(); i++) {
            JSONObject inv = invites.optJSONObject(i);
            if (inv == null) continue;
            if (teamId.equals(SaathiDbStore.optString(inv, "teamId", ""))
                    && inviteId.equals(SaathiDbStore.optString(inv, "id", ""))) {
                changed = true;
                continue;
            }
            kept.put(inv);
        }
        if (changed) {
            store.getDb().put("teamInvites", kept);
            store.saveDb();
        }
        return SaathiApiResponse.json(200, new JSONObject().put("team", teamViewUnsafe(team, userId)));
    }

    private SaathiApiResponse handleLeaveTeamUnsafe(String teamId) throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        JSONObject team = teamForMemberUnsafe(teamId, userId);
        String ownerId = SaathiDbStore.optString(team, "ownerId", "");
        if (ownerId.equals(userId)) {
            throw new ApiHttpException(400, "The host cannot leave. Delete the team instead.");
        }
        removeMembershipUnsafe(teamId, userId, ownerId);
        store.saveDb();
        return SaathiApiResponse.json(200, new JSONObject().put("ok", true));
    }

    /* ------------------------------ team tasks ------------------------------ */

    private SaathiApiResponse handleGetTeamTasksUnsafe(String teamId) throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        teamForMemberUnsafe(teamId, userId);

        JSONObject teamTasksMap = store.getDb().optJSONObject("teamTasks");
        JSONArray current = teamTasksMap.optJSONArray(teamId);
        if (current == null) current = new JSONArray();

        RolloverResult rolled = rolloverRecurringTasks(current, Instant.now(), true);
        if (rolled.changed) {
            teamTasksMap.put(teamId, rolled.tasks);
            bumpTeamRevisionUnsafe(teamId);
            store.saveDb();
            current = rolled.tasks;
        }
        return SaathiApiResponse.json(200, new JSONObject().put("tasks", current));
    }

    private SaathiApiResponse handleCreateTeamTaskUnsafe(String teamId, JSONObject body) throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        teamForMemberUnsafe(teamId, userId);
        assertKnownKeys(body, TEAM_TASK_CREATE_KEYS);

        JSONArray assigneeIds = new JSONArray().put(userId);
        if (body.has("assigneeIds") || body.has("assigneeId")) {
            JSONArray validated = validateAssigneeIdsUnsafe(teamId, body.opt("assigneeIds"),
                    body.has("assigneeId") ? SaathiDbStore.optNullableString(body, "assigneeId") : null,
                    body.has("assigneeIds"), body.has("assigneeId"));
            if (validated != null) assigneeIds = validated;
        }
        String assigneeId = assigneeIds.length() > 0 ? assigneeIds.optString(0, userId) : userId;

        String text = validateText(body.opt("text"), "Task text");
        String priority = body.has("priority") && !body.isNull("priority")
                ? validatePriority(body.opt("priority"), "Priority") : "medium";
        String dueDate = body.has("dueDate") && !body.isNull("dueDate")
                ? validateDueDate(body.opt("dueDate"), "Deadline") : null;
        String dueTime = (body.has("dueTime") && !body.isNull("dueTime"))
                ? validateDueTime(body.opt("dueTime"), dueDate, "Deadline time") : null;
        String notes = body.has("notes") && !body.isNull("notes")
                ? validateNotes(body.opt("notes"), "Notes") : "";
        int progress = body.has("progress") && !body.isNull("progress")
                ? validateProgress(body.opt("progress"), "Progress") : 0;

        JSONObject teamTasksMap = store.getDb().optJSONObject("teamTasks");
        JSONArray tasks = teamTasksMap.optJSONArray(teamId);
        if (tasks == null) tasks = new JSONArray();
        if (tasks.length() >= MAX_TASKS) {
            throw new ApiHttpException(400, "A team can have at most " + MAX_TASKS + " tasks");
        }

        long now = System.currentTimeMillis();
        String newTaskId = generateTaskId();
        JSONObject task = new JSONObject();
        task.put("id", newTaskId);
        task.put("taskId", newTaskId);
        task.put("text", text);
        task.put("done", progress == 100);
        task.put("priority", priority);
        task.put("dueDate", dueDate != null ? dueDate : JSONObject.NULL);
        task.put("dueTime", dueTime != null ? dueTime : JSONObject.NULL);
        task.put("progress", progress);
        task.put("notes", notes);
        task.put("createdAt", now);
        task.put("version", 1);
        task.put("createdBy", userId);
        task.put("assigneeId", assigneeId);
        task.put("assigneeIds", assigneeIds);
        task.put("updatedAt", now);

        String dueAt = validateDueAt(body.opt("dueAt"), dueDate, dueTime, "Task");
        if (dueAt != null) task.put("dueAt", dueAt);
        String dueTimeZone = validateDueTimeZone(body.opt("dueTimeZone"), dueDate, dueTime, "Task");
        if (dueTimeZone != null) task.put("dueTimeZone", dueTimeZone);
        JSONArray subtasks = validateSubtasks(body.opt("subtasks"), "Subtasks");
        if (subtasks != null) task.put("subtasks", subtasks);
        JSONArray tags = validateTags(body.opt("tags"), "Tags");
        if (tags != null) task.put("tags", tags);

        copyTeamTelemetryFields(body, task, newTaskId);

        tasks.put(task);
        teamTasksMap.put(teamId, tasks);
        bumpTeamRevisionUnsafe(teamId);
        recordTeamActivityUnsafe(teamId, user, "created task", text, null);
        store.saveDb();

        return SaathiApiResponse.json(201, new JSONObject().put("task", task));
    }

    private SaathiApiResponse handlePatchTeamTaskUnsafe(
            String teamId, String taskId, Map<String, String> headers, JSONObject body
    ) throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        JSONObject team = teamForMemberUnsafe(teamId, userId);

        JSONObject teamTasksMap = store.getDb().optJSONObject("teamTasks");
        JSONArray tasks = teamTasksMap.optJSONArray(teamId);
        if (tasks == null) tasks = new JSONArray();
        int idx = findTeamTaskIndex(tasks, taskId);
        if (idx < 0) throw new ApiHttpException(404, "Task not found");

        JSONObject task = tasks.optJSONObject(idx);
        Integer expectedVersion = parseIfMatch(getHeader(headers, "if-match"));
        if (expectedVersion == null) throw new ApiHttpException(428, "A current version is required");
        if (expectedVersion != task.optInt("version", 1)) {
            throw new ApiHttpException(409, "This task changed elsewhere", new JSONObject().put("task", task));
        }

        assertKnownKeys(body, TEAM_TASK_PATCH_KEYS);
        if (!canEditTask(team, task, userId) && !isProgressPatch(body)) {
            throw new ApiHttpException(403, "Only the assignee or the team host can change task details");
        }

        JSONObject next = applyTeamTaskPatch(teamId, task, body, userId);
        tasks.put(idx, next);
        teamTasksMap.put(teamId, tasks);
        bumpTeamRevisionUnsafe(teamId);

        recordPatchActivityUnsafe(teamId, user, task, next, body);
        store.saveDb();

        Map<String, String> extraHeaders = new HashMap<>();
        extraHeaders.put("ETag", "\"" + next.optInt("version", 1) + "\"");
        return SaathiApiResponse.json(200, new JSONObject().put("task", next), extraHeaders);
    }

    private SaathiApiResponse handleDeleteTeamTaskUnsafe(String teamId, String taskId) throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        teamForMemberUnsafe(teamId, userId);

        JSONObject teamTasksMap = store.getDb().optJSONObject("teamTasks");
        JSONArray tasks = teamTasksMap.optJSONArray(teamId);
        if (tasks == null) tasks = new JSONArray();
        int idx = findTeamTaskIndex(tasks, taskId);
        if (idx < 0) {
            return SaathiApiResponse.json(200, new JSONObject().put("ok", true).put("deleted", true));
        }
        if (!isMemberUnsafe(teamId, userId)) {
            throw new ApiHttpException(403, "Only team members can delete this task");
        }

        JSONObject target = tasks.optJSONObject(idx);
        String targetRealId = SaathiDbStore.optString(target, "id", "");
        JSONArray kept = new JSONArray();
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject entry = tasks.optJSONObject(i);
            if (entry == null) continue;
            String eid = SaathiDbStore.optString(entry, "id", "");
            String etid = SaathiDbStore.optString(entry, "taskId", "");
            if (i == idx || (!targetRealId.isEmpty() && targetRealId.equals(eid))
                    || taskId.equals(eid) || taskId.equals(etid)
                    || (!eid.isEmpty() && formatTaskId(eid).equals(taskId))
                    || (!etid.isEmpty() && formatTaskId(etid).equals(taskId))) {
                continue;
            }
            kept.put(entry);
        }

        teamTasksMap.put(teamId, kept);
        bumpTeamRevisionUnsafe(teamId);
        recordTeamActivityUnsafe(teamId, user, "deleted task", SaathiDbStore.optString(target, "text", ""), null);
        store.saveDb();

        return SaathiApiResponse.json(200, new JSONObject().put("ok", true));
    }

    private SaathiApiResponse handleGetTeamActivityUnsafe(String teamId) throws JSONException {
        JSONObject user = requireUserUnsafe();
        String userId = SaathiDbStore.optString(user, "id", "");
        teamForMemberUnsafe(teamId, userId);
        JSONArray activity = store.getDb().optJSONObject("teamActivity").optJSONArray(teamId);
        return SaathiApiResponse.json(200, new JSONObject().put("activity", activity != null ? activity : new JSONArray()));
    }

    /* -------------------------- recurring rollover -------------------------- */

    public static final class RolloverResult {
        public final JSONArray tasks;
        public final boolean changed;

        RolloverResult(JSONArray tasks, boolean changed) {
            this.tasks = tasks;
            this.changed = changed;
        }
    }

    public static RolloverResult rolloverRecurringTasks(JSONArray tasks, Instant nowInstant, boolean isTeam) {
        if (tasks == null || tasks.length() == 0) {
            return new RolloverResult(tasks != null ? tasks : new JSONArray(), false);
        }

        ZoneId zone = ZoneId.systemDefault();
        String today = nowInstant.atZone(zone).toLocalDate().toString();
        Set<String> existingIds = new HashSet<>();
        List<JSONObject> working = new ArrayList<>();
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject t = tasks.optJSONObject(i);
            if (t == null) continue;
            JSONObject copy = SaathiDbStore.cloneObject(t);
            working.add(copy);
            String id = SaathiDbStore.optString(copy, "id", "");
            if (!id.isEmpty()) existingIds.add(id);
        }

        List<JSONObject> spawned = new ArrayList<>();
        boolean changed = false;

        for (int i = 0; i < working.size(); i++) {
            JSONObject task = working.get(i);
            String cadence = SaathiDbStore.optString(task, "repeatedTask", "None");
            if ("None".equals(cadence) || !RECURRENCE_CADENCES.contains(cadence)) continue;
            if (!task.optBoolean("done", false) || task.optBoolean("recurrenceSpawned", false)) continue;

            String completedKey = SaathiDbStore.optNullableString(task, "completedAt");
            if (completedKey == null || !DATE_RE.matcher(completedKey).matches()) completedKey = null;
            if (completedKey != null && completedKey.compareTo(today) >= 0) continue;

            long createdAtMs = task.optLong("createdAt", nowInstant.toEpochMilli());
            String createdKey = Instant.ofEpochMilli(createdAtMs).atZone(zone).toLocalDate().toString();
            String dueKey = SaathiDbStore.optNullableString(task, "dueDate");
            if (dueKey == null || !DATE_RE.matcher(dueKey).matches()) dueKey = null;

            String anchor;
            if (dueKey != null && completedKey != null) {
                anchor = dueKey.compareTo(completedKey) > 0 ? dueKey : completedKey;
            } else {
                anchor = dueKey != null ? dueKey : (completedKey != null ? completedKey : createdKey);
            }

            String nextDue = nextRecurrenceKey(anchor, cadence);
            if (nextDue == null || nextDue.compareTo(today) > 0) continue;

            String taskId = SaathiDbStore.optString(task, "id", "");
            String explicitRecId = SaathiDbStore.optNullableString(task, "recurrenceId");
            String seriesId = (explicitRecId != null && !explicitRecId.isEmpty()) ? explicitRecId : taskId;

            boolean alreadyActive = isSeriesActiveForToday(working, spawned, task, seriesId, explicitRecId != null, cadence, today);

            SaathiDbStore.putQuiet(task, "recurrenceId", seriesId);
            SaathiDbStore.putQuiet(task, "recurrenceSpawned", true);
            changed = true;

            if (alreadyActive || (working.size() + spawned.size() >= MAX_TASKS)) continue;

            String newId = uniqueTaskId(existingIds);
            long nextCreatedAt = nowInstant.toEpochMilli() + spawned.size();
            JSONObject child = new JSONObject();
            SaathiDbStore.putQuiet(child, "id", newId);
            SaathiDbStore.putQuiet(child, "taskId", newId);
            SaathiDbStore.putQuiet(child, "text", SaathiDbStore.optString(task, "text", ""));
            SaathiDbStore.putQuiet(child, "done", false);
            SaathiDbStore.putQuiet(child, "priority", SaathiDbStore.optString(task, "priority", "medium"));
            SaathiDbStore.putQuiet(child, "dueDate", today);
            String dueTime = SaathiDbStore.optNullableString(task, "dueTime");
            SaathiDbStore.putQuiet(child, "dueTime", dueTime != null ? dueTime : JSONObject.NULL);
            SaathiDbStore.putQuiet(child, "progress", 0);
            SaathiDbStore.putQuiet(child, "notes", SaathiDbStore.optString(task, "notes", ""));
            SaathiDbStore.putQuiet(child, "createdAt", nextCreatedAt);
            SaathiDbStore.putQuiet(child, "category", SaathiDbStore.optString(task, "category", "Software Engineering"));
            SaathiDbStore.putQuiet(child, "originalDueDate", today);
            SaathiDbStore.putQuiet(child, "deadline", today);
            SaathiDbStore.putQuiet(child, "repeatedTask", cadence);
            SaathiDbStore.putQuiet(child, "recurrenceId", seriesId);
            SaathiDbStore.putQuiet(child, "shiftCount", 0);
            SaathiDbStore.putQuiet(child, "shiftDays", 0);
            SaathiDbStore.putQuiet(child, "shiftReason", "None");

            JSONArray srcSubtasks = task.optJSONArray("subtasks");
            if (srcSubtasks != null && srcSubtasks.length() > 0) {
                JSONArray resetSubs = new JSONArray();
                for (int s = 0; s < srcSubtasks.length(); s++) {
                    JSONObject sub = srcSubtasks.optJSONObject(s);
                    if (sub == null) continue;
                    JSONObject subCopy = SaathiDbStore.cloneObject(sub);
                    SaathiDbStore.putQuiet(subCopy, "done", false);
                    resetSubs.put(subCopy);
                }
                if (resetSubs.length() > 0) SaathiDbStore.putQuiet(child, "subtasks", resetSubs);
            }
            JSONArray srcTags = task.optJSONArray("tags");
            if (srcTags != null && srcTags.length() > 0) {
                SaathiDbStore.putQuiet(child, "tags", SaathiDbStore.cloneArray(srcTags));
            }
            if (isTeam) {
                SaathiDbStore.putQuiet(child, "version", 1);
                SaathiDbStore.putQuiet(child, "createdBy", SaathiDbStore.optString(task, "createdBy", ""));
                SaathiDbStore.putQuiet(child, "assigneeId", SaathiDbStore.optString(task, "assigneeId", ""));
                JSONArray srcAssignees = task.optJSONArray("assigneeIds");
                if (srcAssignees != null) {
                    SaathiDbStore.putQuiet(child, "assigneeIds", SaathiDbStore.cloneArray(srcAssignees));
                }
                SaathiDbStore.putQuiet(child, "updatedAt", nextCreatedAt);
            }

            spawned.add(child);
        }

        if (!changed) {
            return new RolloverResult(tasks, false);
        }
        JSONArray out = new JSONArray();
        for (JSONObject item : working) out.put(item);
        for (JSONObject item : spawned) out.put(item);
        return new RolloverResult(out, true);
    }

    private static boolean isSeriesActiveForToday(
            List<JSONObject> working, List<JSONObject> spawned, JSONObject sourceTask,
            String seriesId, boolean hasExplicitRecId, String cadence, String today
    ) {
        String sourceId = SaathiDbStore.optString(sourceTask, "id", "");
        String sourceTextLower = SaathiDbStore.optString(sourceTask, "text", "").trim().toLowerCase();
        List<JSONObject> combined = new ArrayList<>(working.size() + spawned.size());
        combined.addAll(working);
        combined.addAll(spawned);

        for (JSONObject other : combined) {
            String otherId = SaathiDbStore.optString(other, "id", "");
            if (otherId.equals(sourceId)) continue;
            String otherRecId = SaathiDbStore.optNullableString(other, "recurrenceId");
            String otherSeries = (otherRecId != null && !otherRecId.isEmpty()) ? otherRecId : otherId;

            boolean sameSeries;
            if (hasExplicitRecId) {
                sameSeries = seriesId.equals(otherSeries);
            } else {
                String otherTextLower = SaathiDbStore.optString(other, "text", "").trim().toLowerCase();
                String otherCadence = SaathiDbStore.optString(other, "repeatedTask", "None");
                sameSeries = seriesId.equals(otherSeries)
                        || (otherTextLower.equals(sourceTextLower) && cadence.equals(otherCadence));
            }
            if (!sameSeries) continue;
            if (!other.optBoolean("done", false)) return true;
            String otherDue = SaathiDbStore.optNullableString(other, "dueDate");
            if (otherDue != null && otherDue.compareTo(today) >= 0) return true;
            String otherComp = SaathiDbStore.optNullableString(other, "completedAt");
            if (otherComp != null && otherComp.compareTo(today) >= 0) return true;
        }
        return false;
    }

    public static String nextRecurrenceKey(String anchorDate, String cadence) {
        if (anchorDate == null || !DATE_RE.matcher(anchorDate).matches()) return null;
        try {
            LocalDate date = LocalDate.parse(anchorDate);
            switch (cadence) {
                case "Daily":
                    return date.plusDays(1).toString();
                case "Weekly":
                    return date.plusDays(7).toString();
                case "Bi-weekly":
                    return date.plusDays(14).toString();
                case "Monthly":
                    return date.plusMonths(1).toString();
                default:
                    return null;
            }
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    /* -------------------------- ID & validation ---------------------------- */

    public static String generateTaskId() {
        int n = TASK_ID_RANDOM.nextInt(99999) + 1;
        return String.format("TSK-%05d", n);
    }

    public static String formatTaskId(String rawId) {
        if (rawId == null) return generateTaskId();
        String trimmed = rawId.trim();
        if (trimmed.isEmpty()) return generateTaskId();
        if (TSK_EXACT_RE.matcher(trimmed).matches()) return trimmed;

        Matcher mNum = TSK_NUM_RE.matcher(trimmed);
        if (mNum.matches()) {
            String digits = mNum.group(1);
            String padded = digits.length() > 5
                    ? digits.substring(digits.length() - 5)
                    : String.format("%5s", digits).replace(' ', '0');
            return "TSK-" + padded;
        }

        Matcher mAny = ANY_NUM_RE.matcher(trimmed);
        if (mAny.find()) {
            String digits = mAny.group(0);
            String padded = String.format("%5s", digits).replace(' ', '0');
            return "TSK-" + padded;
        }

        long hash = 0;
        for (int i = 0; i < trimmed.length(); i++) {
            hash = (hash * 31L + trimmed.charAt(i)) & 0xFFFFFFFFL;
        }
        int num = (int) (hash % 99999L) + 1;
        return String.format("TSK-%05d", num);
    }

    private static String uniqueTaskId(Set<String> existing) {
        for (int i = 0; i < 25; i++) {
            String candidate = generateTaskId();
            if (!existing.contains(candidate)) {
                existing.add(candidate);
                return candidate;
            }
        }
        String fallback = generateTaskId();
        existing.add(fallback);
        return fallback;
    }

    private JSONObject validatePersonalTask(Object rawObj, int index) throws JSONException {
        String label = "Task " + (index + 1);
        if (!(rawObj instanceof JSONObject)) {
            throw new ApiHttpException(422, label + " must be an object");
        }
        JSONObject raw = (JSONObject) rawObj;
        String text = validateText(raw.opt("text"), label + " text");
        String notes = validateNotes(raw.opt("notes"), label + " notes");
        String priority = validatePriority(raw.opt("priority"), label + " priority");
        String dueDate = validateDueDate(raw.opt("dueDate"), label + " deadline");
        String dueTime = validateDueTime(raw.opt("dueTime"), dueDate, label + " deadline time");
        int progress = validateProgress(raw.opt("progress"), label + " progress");
        long createdAt = validateCreatedAt(raw.opt("createdAt"), label + " createdAt");
        String rawId = raw.has("id") ? validateId(raw.opt("id"), label + " id") : generateTaskId();
        String id = formatTaskId(rawId);

        JSONObject task = new JSONObject();
        task.put("id", id);
        task.put("taskId", id);
        task.put("text", text);
        task.put("done", progress == 100);
        task.put("priority", priority);
        task.put("dueDate", dueDate != null ? dueDate : JSONObject.NULL);
        task.put("dueTime", dueTime != null ? dueTime : JSONObject.NULL);
        task.put("progress", progress);
        task.put("notes", notes);
        task.put("createdAt", createdAt);

        String dueAt = validateDueAt(raw.opt("dueAt"), dueDate, dueTime, label);
        if (dueAt != null) task.put("dueAt", dueAt);
        String dueTimeZone = validateDueTimeZone(raw.opt("dueTimeZone"), dueDate, dueTime, label);
        if (dueTimeZone != null) task.put("dueTimeZone", dueTimeZone);
        JSONArray subtasks = validateSubtasks(raw.opt("subtasks"), label + " subtasks");
        if (subtasks != null) task.put("subtasks", subtasks);
        JSONArray tags = validateTags(raw.opt("tags"), label + " tags");
        if (tags != null) task.put("tags", tags);

        String category = SaathiDbStore.optNullableString(raw, "category");
        if (category != null) task.put("category", clampStr(category, 100));
        String originalDueDate = SaathiDbStore.optNullableString(raw, "originalDueDate");
        if (originalDueDate != null) task.put("originalDueDate", originalDueDate);
        String dateShifted = SaathiDbStore.optNullableString(raw, "dateShifted");
        if (dateShifted != null) task.put("dateShifted", dateShifted);
        String deadline = SaathiDbStore.optNullableString(raw, "deadline");
        if (deadline != null) task.put("deadline", deadline);
        String completedAt = SaathiDbStore.optNullableString(raw, "completedAt");
        if (completedAt != null) task.put("completedAt", completedAt);
        String repeatedTask = SaathiDbStore.optNullableString(raw, "repeatedTask");
        if (repeatedTask != null) task.put("repeatedTask", repeatedTask);
        String recurrenceId = SaathiDbStore.optNullableString(raw, "recurrenceId");
        if (recurrenceId != null && !recurrenceId.trim().isEmpty()) {
            task.put("recurrenceId", clampStr(recurrenceId, 64));
        }
        if (raw.has("recurrenceSpawned") && !raw.isNull("recurrenceSpawned")) {
            task.put("recurrenceSpawned", raw.optBoolean("recurrenceSpawned", false));
        }
        if (raw.has("shiftCount") && !raw.isNull("shiftCount")) {
            task.put("shiftCount", raw.optInt("shiftCount", 0));
        }
        if (raw.has("shiftDays") && !raw.isNull("shiftDays")) {
            task.put("shiftDays", raw.optInt("shiftDays", 0));
        }
        String shiftReason = SaathiDbStore.optNullableString(raw, "shiftReason");
        if (shiftReason != null) task.put("shiftReason", clampStr(shiftReason, 100));

        return task;
    }

    private void copyTeamTelemetryFields(JSONObject body, JSONObject task, String newTaskId) throws JSONException {
        String category = SaathiDbStore.optNullableString(body, "category");
        if (category != null) task.put("category", clampStr(category, 100));
        String originalDueDate = SaathiDbStore.optNullableString(body, "originalDueDate");
        if (originalDueDate != null) task.put("originalDueDate", originalDueDate);
        String dateShifted = SaathiDbStore.optNullableString(body, "dateShifted");
        if (dateShifted != null) task.put("dateShifted", dateShifted);
        String deadline = SaathiDbStore.optNullableString(body, "deadline");
        if (deadline != null) task.put("deadline", deadline);
        String completedAt = SaathiDbStore.optNullableString(body, "completedAt");
        if (completedAt != null) task.put("completedAt", completedAt);
        String repeatedTask = SaathiDbStore.optNullableString(body, "repeatedTask");
        if (repeatedTask != null) {
            String normalized = RECURRENCE_CADENCES.contains(repeatedTask) ? repeatedTask : "None";
            task.put("repeatedTask", normalized);
            if (!"None".equals(normalized)) {
                String reqRecId = SaathiDbStore.optNullableString(body, "recurrenceId");
                task.put("recurrenceId", reqRecId != null && !reqRecId.trim().isEmpty()
                        ? clampStr(reqRecId, 64) : newTaskId);
            }
        }
        String recId = SaathiDbStore.optNullableString(body, "recurrenceId");
        if (recId != null && !task.has("recurrenceId")) task.put("recurrenceId", clampStr(recId, 64));
        if (body.has("recurrenceSpawned") && !body.isNull("recurrenceSpawned")) {
            task.put("recurrenceSpawned", body.optBoolean("recurrenceSpawned", false));
        }
        if (body.has("shiftCount") && !body.isNull("shiftCount")) task.put("shiftCount", body.optInt("shiftCount", 0));
        if (body.has("shiftDays") && !body.isNull("shiftDays")) task.put("shiftDays", body.optInt("shiftDays", 0));
        String shiftReason = SaathiDbStore.optNullableString(body, "shiftReason");
        if (shiftReason != null) task.put("shiftReason", clampStr(shiftReason, 100));
    }

    private JSONObject applyTeamTaskPatch(String teamId, JSONObject task, JSONObject body, String userId) throws JSONException {
        JSONObject next = SaathiDbStore.cloneObject(task);
        if (body.has("text")) next.put("text", validateText(body.opt("text"), "Task text"));
        if (body.has("priority")) next.put("priority", validatePriority(body.opt("priority"), "Priority"));
        if (body.has("notes")) next.put("notes", validateNotes(body.opt("notes"), "Notes"));
        if (body.has("subtasks")) {
            JSONArray subs = validateSubtasks(body.opt("subtasks"), "Subtasks");
            if (subs != null) next.put("subtasks", subs);
            else next.remove("subtasks");
        }
        if (body.has("tags")) {
            JSONArray tags = validateTags(body.opt("tags"), "Tags");
            if (tags != null) next.put("tags", tags);
            else next.remove("tags");
        }

        boolean clearingDueDate = body.has("dueDate") && body.isNull("dueDate");
        String nextDueDate = body.has("dueDate")
                ? validateDueDate(body.opt("dueDate"), "Deadline")
                : SaathiDbStore.optNullableString(task, "dueDate");
        String nextDueTime;
        if (body.has("dueTime")) {
            nextDueTime = validateDueTime(body.opt("dueTime"), nextDueDate, "Deadline time");
        } else if (clearingDueDate || nextDueDate == null) {
            nextDueTime = null;
        } else {
            nextDueTime = SaathiDbStore.optNullableString(task, "dueTime");
        }
        next.put("dueDate", nextDueDate != null ? nextDueDate : JSONObject.NULL);
        next.put("dueTime", nextDueTime != null ? nextDueTime : JSONObject.NULL);

        int progress = task.has("progress") && !task.isNull("progress")
                ? task.optInt("progress", 0)
                : (task.optBoolean("done", false) ? 100 : 0);
        if (body.has("done") && !body.has("progress")) {
            Object rawDone = body.opt("done");
            if (!(rawDone instanceof Boolean)) throw new ApiHttpException(422, "Done must be true or false");
            progress = ((Boolean) rawDone) ? 100 : 0;
        }
        if (body.has("progress")) {
            progress = validateProgress(body.opt("progress"), "Progress");
        }
        next.put("progress", progress);
        boolean isDone = progress == 100;
        next.put("done", isDone);
        if (isDone) {
            String reqCompletedAt = SaathiDbStore.optNullableString(body, "completedAt");
            String existingCompletedAt = SaathiDbStore.optNullableString(task, "completedAt");
            String today = LocalDate.now().toString();
            next.put("completedAt", reqCompletedAt != null ? reqCompletedAt
                    : (existingCompletedAt != null ? existingCompletedAt : today));
        } else {
            next.put("completedAt", JSONObject.NULL);
        }

        if (body.has("assigneeIds") || body.has("assigneeId")) {
            JSONArray validated = validateAssigneeIdsUnsafe(teamId, body.opt("assigneeIds"),
                    body.has("assigneeId") ? SaathiDbStore.optNullableString(body, "assigneeId") : null,
                    body.has("assigneeIds"), body.has("assigneeId"));
            if (validated != null) {
                next.put("assigneeIds", validated);
                next.put("assigneeId", validated.length() > 0 ? validated.optString(0, userId) : userId);
            }
        }

        String dueAt = validateDueAt(body.opt("dueAt"), nextDueDate, nextDueTime, "Task");
        if (dueAt != null) next.put("dueAt", dueAt);
        String dueTimeZone = validateDueTimeZone(body.opt("dueTimeZone"), nextDueDate, nextDueTime, "Task");
        if (dueTimeZone != null) next.put("dueTimeZone", dueTimeZone);
        if (nextDueDate == null || nextDueTime == null) {
            next.remove("dueAt");
            next.remove("dueTimeZone");
        }

        String category = SaathiDbStore.optNullableString(body, "category");
        if (category != null) next.put("category", clampStr(category, 100));
        String originalDueDate = SaathiDbStore.optNullableString(body, "originalDueDate");
        if (originalDueDate != null) next.put("originalDueDate", originalDueDate);
        String dateShifted = SaathiDbStore.optNullableString(body, "dateShifted");
        if (dateShifted != null) next.put("dateShifted", dateShifted);
        String deadline = SaathiDbStore.optNullableString(body, "deadline");
        if (deadline != null) next.put("deadline", deadline);
        if (body.has("repeatedTask") && !body.isNull("repeatedTask")) {
            String rep = SaathiDbStore.optString(body, "repeatedTask", "None");
            String norm = RECURRENCE_CADENCES.contains(rep) ? rep : "None";
            next.put("repeatedTask", norm);
            if (!"None".equals(norm) && !next.has("recurrenceId")) {
                next.put("recurrenceId", SaathiDbStore.optString(task, "id", ""));
            }
            if ("None".equals(norm)) {
                next.put("recurrenceSpawned", false);
            }
        }
        String recId = SaathiDbStore.optNullableString(body, "recurrenceId");
        if (recId != null) next.put("recurrenceId", clampStr(recId, 64));
        if (body.has("recurrenceSpawned") && !body.isNull("recurrenceSpawned")) {
            next.put("recurrenceSpawned", body.optBoolean("recurrenceSpawned", false));
        }
        if (body.has("shiftCount") && !body.isNull("shiftCount")) next.put("shiftCount", body.optInt("shiftCount", 0));
        if (body.has("shiftDays") && !body.isNull("shiftDays")) next.put("shiftDays", body.optInt("shiftDays", 0));
        String shiftReason = SaathiDbStore.optNullableString(body, "shiftReason");
        if (shiftReason != null) next.put("shiftReason", clampStr(shiftReason, 100));

        int prevVersion = Math.max(1, task.optInt("version", 1));
        next.put("version", prevVersion + 1);
        next.put("updatedAt", System.currentTimeMillis());
        return next;
    }

    private void recordPatchActivityUnsafe(
            String teamId, JSONObject user, JSONObject prevTask, JSONObject nextTask, JSONObject body
    ) throws JSONException {
        boolean prevDone = prevTask.optBoolean("done", false);
        boolean nextDone = nextTask.optBoolean("done", false);
        String prevDue = SaathiDbStore.optString(prevTask, "dueDate", "");
        String bodyDue = SaathiDbStore.optString(body, "dueDate", "");
        String nextDue = SaathiDbStore.optString(nextTask, "dueDate", "");

        String action = "updated task";
        String detail = null;
        if (!prevDone && nextDone) {
            action = "completed task";
        } else if (prevDone && !nextDone) {
            action = "reopened task";
        } else if (body.has("shiftReason") || (!bodyDue.isEmpty() && !bodyDue.equals(prevDue))) {
            action = "shifted deadline";
            detail = !nextDue.isEmpty() ? "due " + nextDue : null;
        } else if (body.has("assigneeIds") || body.has("assigneeId")) {
            action = "reassigned task";
        } else if (body.has("progress") && nextTask.optInt("progress", 0) != prevTask.optInt("progress", 0)) {
            action = "updated progress";
            detail = nextTask.optInt("progress", 0) + "%";
        } else if (body.has("priority") && !SaathiDbStore.optString(nextTask, "priority", "")
                .equals(SaathiDbStore.optString(prevTask, "priority", ""))) {
            action = "changed priority";
            detail = SaathiDbStore.optString(nextTask, "priority", "");
        } else if (body.has("category") && !SaathiDbStore.optString(nextTask, "category", "")
                .equals(SaathiDbStore.optString(prevTask, "category", ""))) {
            action = "changed category";
            detail = SaathiDbStore.optString(nextTask, "category", "");
        }
        recordTeamActivityUnsafe(teamId, user, action, SaathiDbStore.optString(nextTask, "text", ""), detail);
    }

    /* ----------------------------- helpers ---------------------------------- */

    private JSONObject requireUserUnsafe() {
        JSONObject user = store.findUserByLocalTokenUnsafe();
        if (user == null) {
            throw new ApiHttpException(401, "Not signed in");
        }
        return user;
    }

    private void pruneExpiredSessionsUnsafe() {
        long now = System.currentTimeMillis();
        JSONArray sessions = store.getDb().optJSONArray("sessions");
        JSONArray valid = new JSONArray();
        boolean changed = false;
        for (int i = 0; i < sessions.length(); i++) {
            JSONObject s = sessions.optJSONObject(i);
            if (s != null && s.optLong("expiresAt", 0L) > now) {
                valid.put(s);
            } else {
                changed = true;
            }
        }
        if (changed) {
            SaathiDbStore.putQuiet(store.getDb(), "sessions", valid);
            store.saveDb();
        }
    }

    private void startLocalSessionUnsafe(JSONObject user) throws JSONException {
        String token = SaathiDbStore.newToken();
        long now = System.currentTimeMillis();
        JSONObject session = new JSONObject();
        session.put("tokenHash", SaathiDbStore.sha256Hex(token));
        session.put("userId", user.getString("id"));
        session.put("createdAt", now);
        session.put("expiresAt", now + SaathiDbStore.SESSION_TTL_MS);
        store.getDb().optJSONArray("sessions").put(session);
        store.getSync().put("localSessionToken", token);
    }

    private void claimInvitesUnsafe(JSONObject user) throws JSONException {
        String userEmail = SaathiDbStore.optString(user, "email", "");
        String userId = SaathiDbStore.optString(user, "id", "");
        JSONArray invites = store.getDb().optJSONArray("teamInvites");
        JSONArray kept = new JSONArray();
        long now = System.currentTimeMillis();
        for (int i = 0; i < invites.length(); i++) {
            JSONObject inv = invites.optJSONObject(i);
            if (inv == null) continue;
            if (userEmail.equals(SaathiDbStore.optString(inv, "email", ""))) {
                String teamId = SaathiDbStore.optString(inv, "teamId", "");
                if (!isMemberUnsafe(teamId, userId)) {
                    JSONObject m = new JSONObject();
                    m.put("teamId", teamId);
                    m.put("userId", userId);
                    m.put("joinedAt", now);
                    store.getDb().optJSONArray("memberships").put(m);
                }
            } else {
                kept.put(inv);
            }
        }
        store.getDb().put("teamInvites", kept);
    }

    private boolean isMemberUnsafe(String teamId, String userId) {
        JSONArray memberships = store.getDb().optJSONArray("memberships");
        for (int i = 0; i < memberships.length(); i++) {
            JSONObject m = memberships.optJSONObject(i);
            if (m != null && teamId.equals(SaathiDbStore.optString(m, "teamId", ""))
                    && userId.equals(SaathiDbStore.optString(m, "userId", ""))) {
                return true;
            }
        }
        return false;
    }

    private Set<String> memberIdsUnsafe(String teamId) {
        Set<String> ids = new HashSet<>();
        JSONArray memberships = store.getDb().optJSONArray("memberships");
        for (int i = 0; i < memberships.length(); i++) {
            JSONObject m = memberships.optJSONObject(i);
            if (m != null && teamId.equals(SaathiDbStore.optString(m, "teamId", ""))) {
                ids.add(SaathiDbStore.optString(m, "userId", ""));
            }
        }
        return ids;
    }

    private int countInvitesForTeamUnsafe(String teamId) {
        int count = 0;
        JSONArray invites = store.getDb().optJSONArray("teamInvites");
        for (int i = 0; i < invites.length(); i++) {
            JSONObject inv = invites.optJSONObject(i);
            if (inv != null && teamId.equals(SaathiDbStore.optString(inv, "teamId", ""))) count++;
        }
        return count;
    }

    private JSONObject teamForMemberUnsafe(String teamId, String userId) {
        JSONArray teams = store.getDb().optJSONArray("teams");
        for (int i = 0; i < teams.length(); i++) {
            JSONObject team = teams.optJSONObject(i);
            if (team != null && teamId.equals(SaathiDbStore.optString(team, "id", ""))) {
                if (!isMemberUnsafe(teamId, userId)) break;
                return team;
            }
        }
        throw new ApiHttpException(404, "Team not found");
    }

    private void requireHost(JSONObject team, String userId) {
        if (!userId.equals(SaathiDbStore.optString(team, "ownerId", ""))) {
            throw new ApiHttpException(403, "Only the team host can do that");
        }
    }

    private JSONArray teamsForUserUnsafe(String userId) throws JSONException {
        List<JSONObject> list = new ArrayList<>();
        JSONArray teams = store.getDb().optJSONArray("teams");
        for (int i = 0; i < teams.length(); i++) {
            JSONObject team = teams.optJSONObject(i);
            if (team == null) continue;
            if (isMemberUnsafe(SaathiDbStore.optString(team, "id", ""), userId)) {
                list.add(team);
            }
        }
        list.sort(Comparator.comparingLong(t -> t.optLong("createdAt", 0L)));
        JSONArray views = new JSONArray();
        for (JSONObject t : list) views.put(teamViewUnsafe(t, userId));
        return views;
    }

    private JSONObject teamViewUnsafe(JSONObject team, String viewerId) throws JSONException {
        String teamId = team.getString("id");
        String ownerId = team.getString("ownerId");
        List<JSONObject> membersList = new ArrayList<>();
        JSONArray memberships = store.getDb().optJSONArray("memberships");
        for (int i = 0; i < memberships.length(); i++) {
            JSONObject m = memberships.optJSONObject(i);
            if (m == null || !teamId.equals(SaathiDbStore.optString(m, "teamId", ""))) continue;
            String uid = SaathiDbStore.optString(m, "userId", "");
            JSONObject u = store.findUserByIdUnsafe(uid);
            if (u == null) continue;
            JSONObject entry = new JSONObject();
            entry.put("id", uid);
            entry.put("email", SaathiDbStore.optString(u, "email", ""));
            entry.put("role", ownerId.equals(uid) ? "owner" : "member");
            entry.put("joinedAt", m.optLong("joinedAt", 0L));
            membersList.add(entry);
        }
        membersList.sort((a, b) -> {
            String ra = SaathiDbStore.optString(a, "role", "member");
            String rb = SaathiDbStore.optString(b, "role", "member");
            if (!ra.equals(rb)) return "owner".equals(ra) ? -1 : 1;
            return SaathiDbStore.optString(a, "email", "").compareTo(SaathiDbStore.optString(b, "email", ""));
        });
        JSONArray members = new JSONArray();
        for (JSONObject entry : membersList) members.put(entry);

        List<JSONObject> invitesList = new ArrayList<>();
        if (ownerId.equals(viewerId)) {
            JSONArray invites = store.getDb().optJSONArray("teamInvites");
            for (int i = 0; i < invites.length(); i++) {
                JSONObject inv = invites.optJSONObject(i);
                if (inv != null && teamId.equals(SaathiDbStore.optString(inv, "teamId", ""))) {
                    JSONObject item = new JSONObject();
                    item.put("id", SaathiDbStore.optString(inv, "id", ""));
                    item.put("email", SaathiDbStore.optString(inv, "email", ""));
                    item.put("createdAt", inv.optLong("createdAt", 0L));
                    invitesList.add(item);
                }
            }
            invitesList.sort(Comparator.comparingLong(x -> x.optLong("createdAt", 0L)));
        }
        JSONArray pendingInvites = new JSONArray();
        for (JSONObject inv : invitesList) pendingInvites.put(inv);

        JSONObject view = new JSONObject();
        view.put("id", teamId);
        view.put("name", SaathiDbStore.optString(team, "name", ""));
        view.put("ownerId", ownerId);
        view.put("createdAt", team.optLong("createdAt", 0L));
        view.put("role", ownerId.equals(viewerId) ? "owner" : "member");
        view.put("members", members);
        view.put("pendingInvites", pendingInvites);
        return view;
    }

    private void removeMembershipUnsafe(String teamId, String targetId, String fallbackOwnerId) throws JSONException {
        JSONArray memberships = store.getDb().optJSONArray("memberships");
        JSONArray kept = new JSONArray();
        for (int i = 0; i < memberships.length(); i++) {
            JSONObject m = memberships.optJSONObject(i);
            if (m == null) continue;
            if (teamId.equals(SaathiDbStore.optString(m, "teamId", ""))
                    && targetId.equals(SaathiDbStore.optString(m, "userId", ""))) {
                continue;
            }
            kept.put(m);
        }
        store.getDb().put("memberships", kept);

        JSONArray tasks = store.getDb().optJSONObject("teamTasks").optJSONArray(teamId);
        if (tasks != null) {
            for (int i = 0; i < tasks.length(); i++) {
                JSONObject task = tasks.optJSONObject(i);
                if (task == null) continue;
                if (targetId.equals(SaathiDbStore.optString(task, "assigneeId", ""))) {
                    task.put("assigneeId", fallbackOwnerId);
                }
                JSONArray assignees = task.optJSONArray("assigneeIds");
                if (assignees != null) {
                    JSONArray filtered = new JSONArray();
                    for (int j = 0; j < assignees.length(); j++) {
                        String id = assignees.optString(j, "");
                        if (!targetId.equals(id) && !id.isEmpty()) filtered.put(id);
                    }
                    if (filtered.length() == 0) filtered.put(fallbackOwnerId);
                    task.put("assigneeIds", filtered);
                    task.put("assigneeId", filtered.optString(0, fallbackOwnerId));
                }
            }
        }
    }

    private void bumpTeamRevisionUnsafe(String teamId) throws JSONException {
        JSONObject teamRevs = store.getDb().optJSONObject("revisions").optJSONObject("teamTasks");
        int curr = teamRevs.optInt(teamId, 0);
        teamRevs.put(teamId, curr + 1);
    }

    private void recordTeamActivityUnsafe(
            String teamId, JSONObject user, String action, String taskText, String detail
    ) throws JSONException {
        JSONObject actMap = store.getDb().optJSONObject("teamActivity");
        JSONArray existing = actMap.optJSONArray(teamId);
        JSONObject entry = new JSONObject();
        entry.put("id", UUID.randomUUID().toString());
        entry.put("teamId", teamId);
        entry.put("userId", SaathiDbStore.optString(user, "id", ""));
        entry.put("userEmail", SaathiDbStore.optString(user, "email", ""));
        entry.put("action", action);
        if (taskText != null && !taskText.isEmpty()) entry.put("taskText", clampStr(taskText, 140));
        if (detail != null && !detail.isEmpty()) entry.put("detail", clampStr(detail, 140));
        entry.put("createdAt", System.currentTimeMillis());

        JSONArray next = new JSONArray();
        next.put(entry);
        if (existing != null) {
            for (int i = 0; i < existing.length() && next.length() < 50; i++) {
                next.put(existing.opt(i));
            }
        }
        actMap.put(teamId, next);
    }

    private static boolean isTaskAssignedToUser(JSONObject task, String userId) {
        String primary = SaathiDbStore.optString(task, "assigneeId", "");
        if (userId.equals(primary) || "all".equals(primary)) return true;
        JSONArray assignees = task.optJSONArray("assigneeIds");
        if (assignees != null) {
            for (int i = 0; i < assignees.length(); i++) {
                String id = assignees.optString(i, "");
                if ("all".equals(id) || userId.equals(id)) return true;
            }
        }
        return false;
    }

    private static boolean canEditTask(JSONObject team, JSONObject task, String userId) {
        if (userId.equals(SaathiDbStore.optString(team, "ownerId", ""))
                || userId.equals(SaathiDbStore.optString(task, "createdBy", ""))) {
            return true;
        }
        return isTaskAssignedToUser(task, userId);
    }

    private static boolean isProgressPatch(JSONObject body) {
        if (body == null || body.length() == 0) return false;
        Iterator<String> keys = body.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            if (!"progress".equals(key) && !"done".equals(key) && !"subtasks".equals(key)) {
                return false;
            }
        }
        return true;
    }

    private static int findTeamTaskIndex(JSONArray tasks, String targetId) {
        if (tasks == null || targetId == null || targetId.isEmpty()) return -1;
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject entry = tasks.optJSONObject(i);
            if (entry == null) continue;
            String eid = SaathiDbStore.optString(entry, "id", "");
            String etid = SaathiDbStore.optString(entry, "taskId", "");
            if (targetId.equals(eid) || targetId.equals(etid)) return i;
            if (!eid.isEmpty() && formatTaskId(eid).equals(targetId)) return i;
            if (!etid.isEmpty() && formatTaskId(etid).equals(targetId)) return i;
        }
        return -1;
    }

    private JSONArray validateAssigneeIdsUnsafe(
            String teamId, Object rawIds, String fallbackId, boolean hasIds, boolean hasFallback
    ) throws JSONException {
        if (!hasIds || rawIds == null || rawIds == JSONObject.NULL) {
            if (hasFallback) {
                if (fallbackId == null || fallbackId.isEmpty()) {
                    throw new ApiHttpException(422, "Assignee must be a non-empty string");
                }
                if ("all".equals(fallbackId)) return new JSONArray().put("all");
                if (!isMemberUnsafe(teamId, fallbackId)) {
                    throw new ApiHttpException(400, "That person is not on this team");
                }
                return new JSONArray().put(fallbackId);
            }
            return null;
        }
        if (!(rawIds instanceof JSONArray)) {
            throw new ApiHttpException(422, "Assignees must be an array");
        }
        JSONArray arr = (JSONArray) rawIds;
        if (arr.length() == 0) {
            throw new ApiHttpException(422, "At least one assignee is required");
        }
        Set<String> validMembers = memberIdsUnsafe(teamId);
        List<String> normalized = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            Object item = arr.opt(i);
            if (!(item instanceof String) || ((String) item).isEmpty()) {
                throw new ApiHttpException(422, "Each assignee must be a non-empty string");
            }
            String id = (String) item;
            if ("all".equals(id)) {
                if (!normalized.contains("all")) normalized.add("all");
            } else {
                if (!validMembers.contains(id)) {
                    throw new ApiHttpException(400, "Person " + id + " is not on this team");
                }
                if (!normalized.contains(id)) normalized.add(id);
            }
        }
        JSONArray out = new JSONArray();
        for (String id : normalized) out.put(id);
        return out;
    }

    /* ------------------------- primitive validators ------------------------- */

    private static void validateCredentials(String email, String password) {
        if (!EMAIL_RE.matcher(email).matches()) throw new ApiHttpException(400, "Enter a valid email address");
        if (password == null || password.length() < MIN_PASSWORD_LENGTH) {
            throw new ApiHttpException(400, "Password must be at least " + MIN_PASSWORD_LENGTH + " characters");
        }
        if (password.length() > MAX_PASSWORD) throw new ApiHttpException(400, "Password is too long");
    }

    private static String validateTeamName(String value) {
        String name = value != null ? value.trim() : "";
        if (name.isEmpty()) throw new ApiHttpException(400, "Team name is required");
        if (name.length() > MAX_TEAM_NAME) {
            throw new ApiHttpException(400, "Team name must be " + MAX_TEAM_NAME + " characters or fewer");
        }
        return name;
    }

    private static String validateText(Object value, String label) {
        if (!(value instanceof String) || ((String) value).trim().isEmpty()) {
            throw new ApiHttpException(422, label + " must be a non-empty string");
        }
        String text = ((String) value).trim();
        if (text.length() > MAX_TEXT) {
            throw new ApiHttpException(422, label + " must be " + MAX_TEXT + " characters or fewer");
        }
        return text;
    }

    private static String validateNotes(Object value, String label) {
        if (!(value instanceof String)) throw new ApiHttpException(422, label + " must be a string");
        String notes = (String) value;
        if (notes.length() > MAX_NOTES) {
            throw new ApiHttpException(422, label + " must be " + MAX_NOTES + " characters or fewer");
        }
        return notes;
    }

    private static String validatePriority(Object value, String label) {
        if (!(value instanceof String) || !PRIORITIES.contains(value)) {
            throw new ApiHttpException(422, label + " must be low, medium, high, or urgent");
        }
        return (String) value;
    }

    private static String validateDueDate(Object value, String label) {
        if (value == null || value == JSONObject.NULL) return null;
        if (!(value instanceof String) || !isRealCalendarDate((String) value)) {
            throw new ApiHttpException(422, label + " must be a valid YYYY-MM-DD date");
        }
        return (String) value;
    }

    private static String validateDueTime(Object value, String dueDate, String label) {
        if (value == null || value == JSONObject.NULL) return null;
        if (!(value instanceof String) || !TIME_RE.matcher((String) value).matches()) {
            throw new ApiHttpException(422, label + " must be an HH:MM 24-hour time");
        }
        if (dueDate == null) throw new ApiHttpException(422, label + " requires a dueDate");
        return (String) value;
    }

    private static int validateProgress(Object value, String label) {
        if (!(value instanceof Number)) throw new ApiHttpException(422, label + " must be an integer between 0 and 100");
        double d = ((Number) value).doubleValue();
        if (d < 0 || d > 100 || d != Math.floor(d)) {
            throw new ApiHttpException(422, label + " must be an integer between 0 and 100");
        }
        return (int) d;
    }

    private static long validateCreatedAt(Object value, String label) {
        if (!(value instanceof Number)) throw new ApiHttpException(422, label + " must be a positive timestamp");
        long v = ((Number) value).longValue();
        if (v <= 0) throw new ApiHttpException(422, label + " must be a positive timestamp");
        return v;
    }

    private static String validateId(Object value, String label) {
        if (value == null || value == JSONObject.NULL) return generateTaskId();
        if (!(value instanceof String) || ((String) value).trim().isEmpty() || ((String) value).length() > 64) {
            throw new ApiHttpException(422, label + " must be a non-empty string of at most 64 characters");
        }
        return (String) value;
    }

    private static String validateDueAt(Object value, String dueDate, String dueTime, String label) {
        if (value == null || value == JSONObject.NULL) return null;
        if (dueDate == null || dueTime == null) {
            throw new ApiHttpException(422, label + " dueAt requires a deadline date and time");
        }
        if (!(value instanceof String)) {
            throw new ApiHttpException(422, label + " dueAt must be an ISO date-time string");
        }
        try {
            Instant.parse((String) value);
            return (String) value;
        } catch (DateTimeParseException e) {
            throw new ApiHttpException(422, label + " dueAt must be an ISO date-time string");
        }
    }

    private static String validateDueTimeZone(Object value, String dueDate, String dueTime, String label) {
        if (value == null || value == JSONObject.NULL) return null;
        if (dueDate == null || dueTime == null) {
            throw new ApiHttpException(422, label + " dueTimeZone requires a deadline date and time");
        }
        if (!(value instanceof String) || ((String) value).length() > 64) {
            throw new ApiHttpException(422, label + " dueTimeZone must be a string of at most 64 characters");
        }
        return (String) value;
    }

    private static JSONArray validateSubtasks(Object value, String label) throws JSONException {
        if (value == null || value == JSONObject.NULL) return null;
        if (!(value instanceof JSONArray)) throw new ApiHttpException(422, label + " must be an array");
        JSONArray arr = (JSONArray) value;
        if (arr.length() > 100) throw new ApiHttpException(422, label + " cannot exceed 100 items");
        JSONArray out = new JSONArray();
        for (int i = 0; i < arr.length(); i++) {
            String subLabel = label + " subtask " + (i + 1);
            Object item = arr.opt(i);
            if (!(item instanceof JSONObject)) throw new ApiHttpException(422, subLabel + " must be an object");
            JSONObject raw = (JSONObject) item;
            JSONObject sub = new JSONObject();
            sub.put("id", validateId(raw.opt("id"), subLabel + " id"));
            sub.put("text", validateText(raw.opt("text"), subLabel + " text"));
            sub.put("done", raw.optBoolean("done", false));
            out.put(sub);
        }
        return out;
    }

    private static JSONArray validateTags(Object value, String label) {
        if (value == null || value == JSONObject.NULL) return null;
        if (!(value instanceof JSONArray)) throw new ApiHttpException(422, label + " must be an array");
        JSONArray arr = (JSONArray) value;
        if (arr.length() > MAX_TAGS_PER_TASK) {
            throw new ApiHttpException(422, label + " cannot exceed " + MAX_TAGS_PER_TASK + " tags");
        }
        Set<String> seen = new HashSet<>();
        JSONArray unique = new JSONArray();
        for (int i = 0; i < arr.length(); i++) {
            String itemLabel = label + " item " + (i + 1);
            Object raw = arr.opt(i);
            if (!(raw instanceof String) || ((String) raw).trim().isEmpty()) {
                throw new ApiHttpException(422, itemLabel + " must be a non-empty string");
            }
            String tag = ((String) raw).trim();
            if (tag.length() > MAX_TAG_LENGTH) {
                throw new ApiHttpException(422, itemLabel + " must be " + MAX_TAG_LENGTH + " characters or fewer");
            }
            String key = tag.toLowerCase();
            if (seen.add(key)) unique.put(tag);
        }
        return unique;
    }

    private static void assertKnownKeys(JSONObject body, Set<String> allowed) {
        Iterator<String> keys = body.keys();
        List<String> unknown = new ArrayList<>();
        while (keys.hasNext()) {
            String k = keys.next();
            if (!allowed.contains(k)) unknown.add(k);
        }
        if (!unknown.isEmpty()) {
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < unknown.size(); i++) {
                if (i > 0) sb.append(", ");
                sb.append(unknown.get(i));
            }
            throw new ApiHttpException(400, "Unknown field(s): " + sb);
        }
    }

    private static boolean isRealCalendarDate(String value) {
        if (!DATE_RE.matcher(value).matches()) return false;
        try {
            LocalDate.parse(value);
            return true;
        } catch (DateTimeParseException e) {
            return false;
        }
    }

    private static Integer parseIfMatch(String header) {
        if (header == null) return null;
        Matcher m = IF_MATCH_RE.matcher(header);
        if (!m.matches()) return null;
        try {
            return Integer.parseInt(m.group(1));
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static JSONObject parseJsonObject(String rawBody) {
        if (rawBody == null || rawBody.trim().isEmpty()) return new JSONObject();
        try {
            return new JSONObject(rawBody);
        } catch (JSONException e) {
            throw new ApiHttpException(400, "Request body must be valid JSON");
        }
    }

    private static String normalizeEmail(String value) {
        return value != null ? value.trim().toLowerCase() : "";
    }

    private static String stripQuery(String pathAndQuery) {
        if (pathAndQuery == null) return "/";
        int q = pathAndQuery.indexOf('?');
        return q >= 0 ? pathAndQuery.substring(0, q) : pathAndQuery;
    }

    private static String urlDecode(String value) {
        try {
            return URLDecoder.decode(value, StandardCharsets.UTF_8.name());
        } catch (UnsupportedEncodingException e) {
            return value;
        }
    }

    private static String getHeader(Map<String, String> headers, String lowerName) {
        for (Map.Entry<String, String> entry : headers.entrySet()) {
            if (entry.getKey() != null && entry.getKey().equalsIgnoreCase(lowerName)) {
                return entry.getValue();
            }
        }
        return null;
    }

    private static JSONObject publicUser(JSONObject user) throws JSONException {
        JSONObject pub = new JSONObject();
        pub.put("id", SaathiDbStore.optString(user, "id", ""));
        pub.put("email", SaathiDbStore.optString(user, "email", ""));
        pub.put("createdAt", user.optLong("createdAt", 0L));
        return pub;
    }

    private static JSONArray filterOut(JSONArray array, String field, String value) {
        JSONArray out = new JSONArray();
        if (array == null) return out;
        for (int i = 0; i < array.length(); i++) {
            JSONObject item = array.optJSONObject(i);
            if (item != null && !value.equals(SaathiDbStore.optString(item, field, ""))) {
                out.put(item);
            }
        }
        return out;
    }

    private static String clampStr(String s, int maxLen) {
        return s.length() <= maxLen ? s : s.substring(0, maxLen);
    }
}
