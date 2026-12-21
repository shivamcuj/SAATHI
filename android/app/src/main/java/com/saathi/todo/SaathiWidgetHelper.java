package com.saathi.todo;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Pure Java data projector and 1-tap completion handler for the Android Home Screen Widget.
 * Reads directly from {@link SaathiDbStore} ({@code saathi_android_db.json}) so the widget
 * works completely offline and stays synchronized with personal tasks and Daily streaks.
 */
public final class SaathiWidgetHelper {
    private static final Pattern DATE_RE = Pattern.compile("^\\d{4}-\\d{2}-\\d{2}$");
    private static final DateTimeFormatter SHORT_DATE_FMT =
            DateTimeFormatter.ofPattern("MMM d", Locale.getDefault());

    private SaathiWidgetHelper() {}

    public static final class WidgetTaskItem {
        public final String id;
        public final String text;
        public final String priority;
        public final String dueDate;
        public final String dueTime;
        public final String category;
        public final String repeatedTask;
        public final boolean overdue;
        public final boolean dueToday;
        public final boolean daily;
        public final String subtitle;

        public WidgetTaskItem(
                String id,
                String text,
                String priority,
                String dueDate,
                String dueTime,
                String category,
                String repeatedTask,
                boolean overdue,
                boolean dueToday,
                boolean daily,
                String subtitle
        ) {
            this.id = id;
            this.text = text;
            this.priority = priority;
            this.dueDate = dueDate;
            this.dueTime = dueTime;
            this.category = category;
            this.repeatedTask = repeatedTask;
            this.overdue = overdue;
            this.dueToday = dueToday;
            this.daily = daily;
            this.subtitle = subtitle;
        }
    }

    public static final class WidgetSnapshot {
        public final boolean signedIn;
        public final String userEmail;
        public final int pendingTodayCount;
        public final int overdueCount;
        public final int dailyPendingCount;
        public final int dailyTotalTodayCount;
        public final int totalPendingCount;
        public final List<WidgetTaskItem> items;

        public WidgetSnapshot(
                boolean signedIn,
                String userEmail,
                int pendingTodayCount,
                int overdueCount,
                int dailyPendingCount,
                int dailyTotalTodayCount,
                int totalPendingCount,
                List<WidgetTaskItem> items
        ) {
            this.signedIn = signedIn;
            this.userEmail = userEmail;
            this.pendingTodayCount = pendingTodayCount;
            this.overdueCount = overdueCount;
            this.dailyPendingCount = dailyPendingCount;
            this.dailyTotalTodayCount = dailyTotalTodayCount;
            this.totalPendingCount = totalPendingCount;
            this.items = Collections.unmodifiableList(items);
        }
    }

    public static final class CompletionResult {
        public final boolean completed;
        public final String taskText;
        public final boolean shouldAttemptRemoteSync;

        public CompletionResult(boolean completed, String taskText, boolean shouldAttemptRemoteSync) {
            this.completed = completed;
            this.taskText = taskText;
            this.shouldAttemptRemoteSync = shouldAttemptRemoteSync;
        }
    }

    /**
     * Loads the active user's widget summary and sorted actionable task list directly from
     * {@link SaathiDbStore}, automatically running recurring streak rollover when a new day starts.
     */
    public static WidgetSnapshot loadWidgetSnapshot(SaathiDbStore store, Instant now) {
        if (store == null) {
            return new WidgetSnapshot(false, "", 0, 0, 0, 0, 0, Collections.emptyList());
        }

        ZoneId zone = ZoneId.systemDefault();
        String today = now.atZone(zone).toLocalDate().toString();

        synchronized (store.getLock()) {
            JSONObject user = store.findUserByLocalTokenUnsafe();
            if (user == null) {
                return new WidgetSnapshot(false, "", 0, 0, 0, 0, 0, Collections.emptyList());
            }

            String userId = SaathiDbStore.optString(user, "id", "");
            String email = SaathiDbStore.optString(user, "email", "");
            JSONObject tasksMap = store.getDb().optJSONObject("tasks");
            JSONArray rawTasks = tasksMap.optJSONArray(userId);
            if (rawTasks == null) rawTasks = new JSONArray();

            LocalApiHandler.RolloverResult rolled = LocalApiHandler.rolloverRecurringTasks(rawTasks, now, false);
            if (rolled.changed) {
                SaathiDbStore.putQuiet(tasksMap, userId, rolled.tasks);
                JSONObject personalRevs = store.getDb().optJSONObject("revisions").optJSONObject("personal");
                int rev = personalRevs.optInt(userId, 0);
                SaathiDbStore.putQuiet(personalRevs, userId, rev + 1);
                store.saveDb();
                SaathiDbStore.putQuiet(store.getSync(), "widgetDirtyForWebView", true);
                store.saveSync();
                rawTasks = rolled.tasks;
            }

            int pendingTodayCount = 0;
            int overdueCount = 0;
            int dailyPendingCount = 0;
            int dailyTotalTodayCount = 0;
            int totalPendingCount = 0;

            List<SortableTask> sortable = new ArrayList<>();
            for (int i = 0; i < rawTasks.length(); i++) {
                JSONObject t = rawTasks.optJSONObject(i);
                if (t == null) continue;

                boolean done = t.optBoolean("done", false);
                String repeatedTask = SaathiDbStore.optString(t, "repeatedTask", "None");
                boolean isDaily = "Daily".equals(repeatedTask);
                String completedAt = SaathiDbStore.optNullableString(t, "completedAt");
                String dueDate = SaathiDbStore.optNullableString(t, "dueDate");
                if (dueDate != null && !DATE_RE.matcher(dueDate).matches()) dueDate = null;

                if (isDaily) {
                    boolean isForTodayCycle = !done || today.equals(completedAt) || today.equals(dueDate);
                    if (isForTodayCycle) {
                        dailyTotalTodayCount++;
                        if (!done) dailyPendingCount++;
                    }
                }

                if (done) continue;

                totalPendingCount++;
                boolean isOverdue = dueDate != null && dueDate.compareTo(today) < 0;
                boolean isDueToday = today.equals(dueDate) || (isDaily && dueDate == null);
                if (isOverdue) overdueCount++;
                if (isDueToday) pendingTodayCount++;

                String id = SaathiDbStore.optString(t, "id", "");
                String text = SaathiDbStore.optString(t, "text", "");
                String priority = SaathiDbStore.optString(t, "priority", "medium");
                String dueTime = SaathiDbStore.optNullableString(t, "dueTime");
                String category = SaathiDbStore.optString(t, "category", "");
                long createdAt = t.optLong("createdAt", 0L);

                int bucket = isOverdue ? 0 : ((isDueToday || isDaily) ? 1 : 2);
                String subtitle = buildSubtitle(dueDate, dueTime, category, isOverdue, isDueToday, isDaily, priority);
                WidgetTaskItem item = new WidgetTaskItem(
                        id, text, priority, dueDate, dueTime, category, repeatedTask,
                        isOverdue, isDueToday, isDaily, subtitle
                );
                sortable.add(new SortableTask(item, bucket, priorityRank(priority), dueDate, createdAt));
            }

            Collections.sort(sortable, WIDGET_ORDER);
            List<WidgetTaskItem> ordered = new ArrayList<>(sortable.size());
            for (SortableTask s : sortable) ordered.add(s.item);

            return new WidgetSnapshot(
                    true,
                    email,
                    pendingTodayCount,
                    overdueCount,
                    dailyPendingCount,
                    dailyTotalTodayCount,
                    totalPendingCount,
                    ordered
            );
        }
    }

    /**
     * Marks a pending personal task completed directly in {@link SaathiDbStore}, bumps its revision,
     * records offline diff for remote sync, and marks the WebView dirty so it refreshes on resume.
     */
    public static CompletionResult completePersonalTaskFromWidget(
            SaathiDbStore store, String taskId, Instant now
    ) {
        if (store == null || taskId == null || taskId.trim().isEmpty()) {
            return new CompletionResult(false, "", false);
        }

        String today = now.atZone(ZoneId.systemDefault()).toLocalDate().toString();
        String completedTitle = null;
        String email = "";
        JSONArray prevTasks = null;
        JSONArray nextTasks = null;
        boolean hasServerUrl = false;

        synchronized (store.getLock()) {
            JSONObject user = store.findUserByLocalTokenUnsafe();
            if (user == null) {
                return new CompletionResult(false, "", false);
            }

            String userId = SaathiDbStore.optString(user, "id", "");
            email = SaathiDbStore.optString(user, "email", "");
            JSONObject tasksMap = store.getDb().optJSONObject("tasks");
            JSONArray current = tasksMap.optJSONArray(userId);
            if (current == null || current.length() == 0) {
                return new CompletionResult(false, "", false);
            }

            prevTasks = SaathiDbStore.cloneArray(current);
            JSONArray updated = SaathiDbStore.cloneArray(current);
            for (int i = 0; i < updated.length(); i++) {
                JSONObject task = updated.optJSONObject(i);
                if (task == null) continue;
                String eid = SaathiDbStore.optString(task, "id", "");
                String etid = SaathiDbStore.optString(task, "taskId", "");
                if (taskId.equals(eid) || taskId.equals(etid)) {
                    if (task.optBoolean("done", false)) {
                        return new CompletionResult(false, SaathiDbStore.optString(task, "text", ""), false);
                    }
                    SaathiDbStore.putQuiet(task, "done", true);
                    SaathiDbStore.putQuiet(task, "progress", 100);
                    SaathiDbStore.putQuiet(task, "completedAt", today);
                    completedTitle = SaathiDbStore.optString(task, "text", "Task");
                    break;
                }
            }

            if (completedTitle == null) {
                return new CompletionResult(false, "", false);
            }

            SaathiDbStore.putQuiet(tasksMap, userId, updated);
            JSONObject personalRevs = store.getDb().optJSONObject("revisions").optJSONObject("personal");
            int currentRev = personalRevs.optInt(userId, 0);
            SaathiDbStore.putQuiet(personalRevs, userId, currentRev + 1);
            store.saveDb();

            nextTasks = updated;
            hasServerUrl = !store.getServerUrl().isEmpty();
        }

        store.recordOfflinePersonalDiff(email, prevTasks, nextTasks);
        store.setWidgetDirtyForWebView(true);
        return new CompletionResult(true, completedTitle, hasServerUrl);
    }

    private static String buildSubtitle(
            String dueDate,
            String dueTime,
            String category,
            boolean isOverdue,
            boolean isDueToday,
            boolean isDaily,
            String priority
    ) {
        List<String> parts = new ArrayList<>();
        if (isOverdue) {
            parts.add("Overdue · " + formatShortDate(dueDate));
        } else if (isDaily) {
            parts.add(dueTime != null && !dueTime.isEmpty() ? "Daily · " + dueTime : "Daily streak");
        } else if (isDueToday) {
            parts.add(dueTime != null && !dueTime.isEmpty() ? "Today · " + dueTime : "Due today");
        } else if (dueDate != null) {
            String dateLabel = formatShortDate(dueDate);
            parts.add(dueTime != null && !dueTime.isEmpty() ? dateLabel + " · " + dueTime : dateLabel);
        }

        if ("urgent".equals(priority) || "high".equals(priority)) {
            parts.add(priority.substring(0, 1).toUpperCase(Locale.ROOT) + priority.substring(1));
        }
        if (category != null && !category.isEmpty() && parts.size() < 2) {
            parts.add(category);
        }
        if (parts.isEmpty()) {
            return "Personal task";
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.size(); i++) {
            if (i > 0) sb.append(" · ");
            sb.append(parts.get(i));
        }
        return sb.toString();
    }

    private static String formatShortDate(String dateKey) {
        if (dateKey == null) return "";
        try {
            return LocalDate.parse(dateKey).format(SHORT_DATE_FMT);
        } catch (DateTimeParseException e) {
            return dateKey;
        }
    }

    private static int priorityRank(String priority) {
        if ("urgent".equals(priority)) return 0;
        if ("high".equals(priority)) return 1;
        if ("medium".equals(priority)) return 2;
        return 3;
    }

    private static final class SortableTask {
        final WidgetTaskItem item;
        final int bucket;
        final int priorityRank;
        final String dueDateKey;
        final long createdAt;

        SortableTask(WidgetTaskItem item, int bucket, int priorityRank, String dueDateKey, long createdAt) {
            this.item = item;
            this.bucket = bucket;
            this.priorityRank = priorityRank;
            this.dueDateKey = dueDateKey != null ? dueDateKey : "9999-99-99";
            this.createdAt = createdAt;
        }
    }

    private static final Comparator<SortableTask> WIDGET_ORDER = (a, b) -> {
        int c = Integer.compare(a.bucket, b.bucket);
        if (c != 0) return c;
        c = a.dueDateKey.compareTo(b.dueDateKey);
        if (c != 0) return c;
        c = Integer.compare(a.priorityRank, b.priorityRank);
        if (c != 0) return c;
        return Long.compare(a.createdAt, b.createdAt);
    };
}
