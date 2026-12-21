package com.saathi.todo;

import static org.junit.Assert.*;

import java.io.File;
import java.nio.file.Files;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Collections;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

public class SaathiWidgetHelperTest {
    private File tempDir;
    private SaathiDbStore store;
    private LocalApiHandler localApi;

    @Before
    public void setUp() throws Exception {
        tempDir = Files.createTempDirectory("saathi-widget-test").toFile();
        store = new SaathiDbStore(tempDir);
        localApi = new LocalApiHandler(store);
    }

    @After
    public void tearDown() {
        deleteRecursive(tempDir);
    }

    @Test
    public void snapshotSummarizesTodayOverdueAndDailyStreaksAndCompletesInOneTap() throws Exception {
        // Unsigned user sees signedIn=false cleanly
        SaathiWidgetHelper.WidgetSnapshot signedOut = SaathiWidgetHelper.loadWidgetSnapshot(store, Instant.now());
        assertFalse(signedOut.signedIn);
        assertEquals(0, signedOut.items.size());

        // Sign up offline
        assertEquals(201, localApi.handle("POST", "/api/auth/register", Collections.emptyMap(),
                new JSONObject().put("email", "widget@test.com").put("password", "secret123").toString()).status);

        LocalDate today = LocalDate.now();
        String yesterdayStr = today.minusDays(1).toString();
        String todayStr = today.toString();
        String tomorrowStr = today.plusDays(1).toString();

        JSONArray seed = new JSONArray()
                .put(makeTask("TSK-00001", "Overdue tax filing", false, "urgent", yesterdayStr, "None", null))
                .put(makeTask("TSK-00002", "Today sprint review", false, "high", todayStr, "None", null))
                .put(makeTask("TSK-00003", "Daily reading", true, "medium", yesterdayStr, "Daily", yesterdayStr))
                .put(makeTask("TSK-00004", "Tomorrow prep", false, "low", tomorrowStr, "None", null));

        assertEquals(200, localApi.handle("PUT", "/api/tasks",
                Collections.singletonMap("If-Match", "\"0\""),
                new JSONObject().put("tasks", seed).toString()).status);

        // Loading widget snapshot rolls over yesterday's completed Daily task into today!
        SaathiWidgetHelper.WidgetSnapshot snap = SaathiWidgetHelper.loadWidgetSnapshot(store, Instant.now());
        assertTrue(snap.signedIn);
        assertEquals("widget@test.com", snap.userEmail);
        assertEquals(1, snap.overdueCount);
        assertEquals(2, snap.pendingTodayCount); // Today sprint review + rolled-over Daily reading
        assertEquals(1, snap.dailyPendingCount);
        assertEquals(1, snap.dailyTotalTodayCount);
        assertEquals(4, snap.totalPendingCount);
        assertEquals(4, snap.items.size());

        // Overdue appears first, then today / daily streak, then upcoming
        assertEquals("TSK-00001", snap.items.get(0).id);
        assertTrue(snap.items.get(0).overdue);
        assertEquals("Daily reading", snap.items.get(2).text); // TSK-00002 (high) before Daily (medium)
        assertTrue(snap.items.get(2).daily);
        assertEquals("TSK-00004", snap.items.get(3).id);

        // 1-tap complete the Daily task from the widget
        String dailyId = snap.items.get(2).id;
        SaathiWidgetHelper.CompletionResult comp =
                SaathiWidgetHelper.completePersonalTaskFromWidget(store, dailyId, Instant.now());
        assertTrue(comp.completed);
        assertEquals("Daily reading", comp.taskText);
        assertTrue(store.hasPendingPersonalSync("widget@test.com"));
        assertTrue(store.consumeWidgetDirtyForWebView());
        assertFalse(store.consumeWidgetDirtyForWebView());

        // Subsequent snapshot reflects updated counts & preserves Daily streak completion count
        SaathiWidgetHelper.WidgetSnapshot after = SaathiWidgetHelper.loadWidgetSnapshot(store, Instant.now());
        assertEquals(1, after.overdueCount);
        assertEquals(1, after.pendingTodayCount);
        assertEquals(0, after.dailyPendingCount);
        assertEquals(1, after.dailyTotalTodayCount);
        assertEquals(3, after.totalPendingCount);
    }

    private static JSONObject makeTask(
            String id, String text, boolean done, String priority,
            String dueDate, String repeatedTask, String completedAt
    ) throws Exception {
        JSONObject obj = new JSONObject()
                .put("id", id)
                .put("taskId", id)
                .put("text", text)
                .put("done", done)
                .put("progress", done ? 100 : 0)
                .put("priority", priority)
                .put("dueDate", dueDate != null ? dueDate : JSONObject.NULL)
                .put("dueTime", JSONObject.NULL)
                .put("notes", "")
                .put("repeatedTask", repeatedTask)
                .put("createdAt", 1700000000000L);
        if (completedAt != null) obj.put("completedAt", completedAt);
        return obj;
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
