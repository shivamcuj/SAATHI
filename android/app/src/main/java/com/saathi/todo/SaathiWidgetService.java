package com.saathi.todo;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import androidx.core.content.ContextCompat;
import java.time.Instant;
import java.util.Collections;
import java.util.List;

/**
 * Provides scrollable {@link RemoteViews} rows for the SAATHI Home Screen Widget.
 */
public final class SaathiWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new SaathiRemoteViewsFactory(getApplicationContext());
    }

    private static final class SaathiRemoteViewsFactory implements RemoteViewsFactory {
        private final Context context;
        private List<SaathiWidgetHelper.WidgetTaskItem> items = Collections.emptyList();

        SaathiRemoteViewsFactory(Context context) {
            this.context = context;
        }

        @Override
        public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            SaathiDbStore store = SaathiDbStore.shared(context.getFilesDir());
            SaathiWidgetHelper.WidgetSnapshot snapshot = SaathiWidgetHelper.loadWidgetSnapshot(store, Instant.now());
            items = snapshot.items;
        }

        @Override
        public void onDestroy() {
            items = Collections.emptyList();
        }

        @Override
        public int getCount() {
            return items.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= items.size()) return null;
            SaathiWidgetHelper.WidgetTaskItem item = items.get(position);

            RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_saathi_task_item);
            row.setTextViewText(R.id.widget_item_title, item.text);
            row.setTextViewText(R.id.widget_item_subtitle, item.subtitle);

            int dotRes;
            if ("urgent".equals(item.priority)) {
                dotRes = R.drawable.widget_dot_urgent;
            } else if ("high".equals(item.priority)) {
                dotRes = R.drawable.widget_dot_high;
            } else if ("low".equals(item.priority)) {
                dotRes = R.drawable.widget_dot_low;
            } else {
                dotRes = R.drawable.widget_dot_medium;
            }
            row.setImageViewResource(R.id.widget_item_priority_dot, dotRes);

            int subColorRes;
            if (item.overdue) {
                subColorRes = R.color.saathi_widget_overdue_ink;
            } else if (item.daily) {
                subColorRes = R.color.saathi_widget_streak_ink;
            } else {
                subColorRes = R.color.saathi_widget_muted;
            }
            row.setTextColor(R.id.widget_item_subtitle, ContextCompat.getColor(context, subColorRes));

            // 1-tap checkbox completion
            Intent completeFillIn = new Intent();
            completeFillIn.putExtra(SaathiWidgetProvider.EXTRA_ITEM_ACTION, "complete");
            completeFillIn.putExtra(SaathiWidgetProvider.EXTRA_TASK_ID, item.id);
            row.setOnClickFillInIntent(R.id.widget_item_check, completeFillIn);

            // Tapping task text opens the app
            Intent openFillIn = new Intent();
            openFillIn.putExtra(SaathiWidgetProvider.EXTRA_ITEM_ACTION, "open_app");
            row.setOnClickFillInIntent(R.id.widget_item_content, openFillIn);

            return row;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            if (position < 0 || position >= items.size()) return position;
            return items.get(position).id.hashCode();
        }

        @Override
        public boolean hasStableIds() {
            return true;
        }
    }
}
