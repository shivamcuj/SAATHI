package com.saathi.todo;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.widget.RemoteViews;
import android.widget.Toast;
import androidx.core.content.ContextCompat;
import java.time.Instant;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Native Android Home Screen Widget displaying today's pending tasks, overdue count,
 * and Daily streak status directly from {@link SaathiDbStore}, supporting 1-tap completion
 * and a {@code +} quick-add shortcut into the app composer.
 */
public final class SaathiWidgetProvider extends AppWidgetProvider {
    public static final String ACTION_ITEM_CLICK = "com.saathi.todo.WIDGET_ITEM_CLICK";
    public static final String ACTION_REFRESH = "com.saathi.todo.WIDGET_REFRESH";
    public static final String EXTRA_ITEM_ACTION = "item_action";
    public static final String EXTRA_TASK_ID = "task_id";
    public static final String EXTRA_SAATHI_ACTION = "saathi_action";
    public static final String SAATHI_ACTION_QUICK_ADD = "quick_add";

    private static final ExecutorService WIDGET_EXECUTOR = Executors.newSingleThreadExecutor();

    public static void notifyDataChanged(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(appCtx);
        if (manager == null) return;
        int[] ids = manager.getAppWidgetIds(new ComponentName(appCtx, SaathiWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        updateAllWidgets(appCtx, manager, ids);
        manager.notifyAppWidgetViewDataChanged(ids, R.id.widget_task_list);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        updateAllWidgets(context.getApplicationContext(), appWidgetManager, appWidgetIds);
        appWidgetManager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_task_list);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null || intent.getAction() == null) return;
        Context appCtx = context.getApplicationContext();
        String action = intent.getAction();

        if (ACTION_REFRESH.equals(action)) {
            PendingResult pending = goAsync();
            WIDGET_EXECUTOR.execute(() -> {
                try {
                    SaathiDbStore store = SaathiDbStore.shared(appCtx.getFilesDir());
                    if (!store.getServerUrl().isEmpty()) {
                        RemoteSyncClient syncClient = new RemoteSyncClient(store, new LocalApiHandler(store));
                        syncClient.syncNow();
                    }
                    new Handler(Looper.getMainLooper()).post(() -> notifyDataChanged(appCtx));
                } finally {
                    pending.finish();
                }
            });
            return;
        }

        if (ACTION_ITEM_CLICK.equals(action)) {
            String itemAction = intent.getStringExtra(EXTRA_ITEM_ACTION);
            if ("open_app".equals(itemAction)) {
                launchMainActivity(appCtx, null);
                return;
            }
            if ("complete".equals(itemAction)) {
                String taskId = intent.getStringExtra(EXTRA_TASK_ID);
                SaathiDbStore store = SaathiDbStore.shared(appCtx.getFilesDir());
                SaathiWidgetHelper.CompletionResult result =
                        SaathiWidgetHelper.completePersonalTaskFromWidget(store, taskId, Instant.now());

                if (result.completed) {
                    Toast.makeText(appCtx, "Completed: " + result.taskText, Toast.LENGTH_SHORT).show();
                    notifyDataChanged(appCtx);

                    if (result.shouldAttemptRemoteSync) {
                        PendingResult pending = goAsync();
                        WIDGET_EXECUTOR.execute(() -> {
                            try {
                                RemoteSyncClient syncClient = new RemoteSyncClient(store, new LocalApiHandler(store));
                                syncClient.syncNow();
                                new Handler(Looper.getMainLooper()).post(() -> notifyDataChanged(appCtx));
                            } finally {
                                pending.finish();
                            }
                        });
                    }
                }
            }
        }
    }

    private static void updateAllWidgets(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        SaathiDbStore store = SaathiDbStore.shared(context.getFilesDir());
        SaathiWidgetHelper.WidgetSnapshot snapshot = SaathiWidgetHelper.loadWidgetSnapshot(store, Instant.now());
        for (int widgetId : appWidgetIds) {
            updateSingleWidget(context, manager, widgetId, snapshot);
        }
    }

    private static void updateSingleWidget(
            Context context,
            AppWidgetManager manager,
            int appWidgetId,
            SaathiWidgetHelper.WidgetSnapshot snapshot
    ) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_saathi_todo);

        String subtitle = snapshot.signedIn
                ? snapshot.userEmail
                : "Offline & Sync • Tap to sign in";
        views.setTextViewText(R.id.widget_subtitle, subtitle);

        views.setTextViewText(R.id.widget_badge_today, snapshot.pendingTodayCount + " Today");
        views.setTextViewText(R.id.widget_badge_overdue, snapshot.overdueCount + " Overdue");
        String dailyText;
        if (snapshot.dailyTotalTodayCount > 0 && snapshot.dailyPendingCount == 0) {
            dailyText = "Streaks done";
        } else {
            dailyText = snapshot.dailyPendingCount + " Daily";
        }
        views.setTextViewText(R.id.widget_badge_daily, dailyText);

        // Visually mute overdue badge when 0 overdue tasks remain
        int overdueInkColor = ContextCompat.getColor(
                context,
                snapshot.overdueCount > 0 ? R.color.saathi_widget_overdue_ink : R.color.saathi_widget_muted
        );
        views.setTextColor(R.id.widget_badge_overdue, overdueInkColor);

        String emptyText = snapshot.signedIn
                ? "All caught up for today!\nTap + to add a task."
                : "Tap here to sign in to SAATHI";
        views.setTextViewText(R.id.widget_empty_text, emptyText);
        views.setEmptyView(R.id.widget_task_list, R.id.widget_empty_view);

        // Adapter for scrollable task list
        Intent serviceIntent = new Intent(context, SaathiWidgetService.class);
        serviceIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        serviceIntent.setData(Uri.parse(serviceIntent.toUri(Intent.URI_INTENT_SCHEME)));
        views.setRemoteAdapter(R.id.widget_task_list, serviceIntent);

        // Item click template (mutable for RemoteViews fill-in extras on Android 12+)
        Intent itemTemplate = new Intent(context, SaathiWidgetProvider.class);
        itemTemplate.setPackage(context.getPackageName());
        itemTemplate.setAction(ACTION_ITEM_CLICK);
        PendingIntent templatePi = PendingIntent.getBroadcast(
                context,
                appWidgetId,
                itemTemplate,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE
        );
        views.setPendingIntentTemplate(R.id.widget_task_list, templatePi);

        // Header & empty view open app
        PendingIntent openHomePi = createMainActivityPendingIntent(context, 100 + appWidgetId, null);
        views.setOnClickPendingIntent(R.id.widget_header_open, openHomePi);
        views.setOnClickPendingIntent(R.id.widget_empty_view, openHomePi);

        // + quick-add button opens app and focuses task composer
        PendingIntent quickAddPi = createMainActivityPendingIntent(context, 200 + appWidgetId, SAATHI_ACTION_QUICK_ADD);
        views.setOnClickPendingIntent(R.id.widget_btn_add, quickAddPi);

        // Refresh button triggers background sync + list reload
        Intent refreshIntent = new Intent(context, SaathiWidgetProvider.class);
        refreshIntent.setPackage(context.getPackageName());
        refreshIntent.setAction(ACTION_REFRESH);
        PendingIntent refreshPi = PendingIntent.getBroadcast(
                context,
                300 + appWidgetId,
                refreshIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_btn_refresh, refreshPi);

        manager.updateAppWidget(appWidgetId, views);
    }

    private static PendingIntent createMainActivityPendingIntent(Context context, int requestCode, String saathiAction) {
        Intent launch = new Intent(context, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (saathiAction != null) {
            launch.putExtra(EXTRA_SAATHI_ACTION, saathiAction);
            launch.setData(Uri.parse("saathi://widget/" + saathiAction));
        } else {
            launch.setData(Uri.parse("saathi://widget/home"));
        }
        return PendingIntent.getActivity(
                context,
                requestCode,
                launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static void launchMainActivity(Context context, String saathiAction) {
        Intent launch = new Intent(context, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (saathiAction != null) {
            launch.putExtra(EXTRA_SAATHI_ACTION, saathiAction);
        }
        context.startActivity(launch);
    }
}
