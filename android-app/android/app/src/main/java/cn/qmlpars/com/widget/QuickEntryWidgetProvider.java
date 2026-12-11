package cn.qmlpars.com.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.widget.RemoteViews;

import cn.qmlpars.com.MainActivity;

/**
 * 快捷入口小部件（2×1）：点「车牌识别」或「车辆管理」直达对应页面。
 * 不依赖登录态，未登录时进入 APP 后由页面自身引导登录。
 */
public class QuickEntryWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        int layoutId = resId(context, "widget_quick_entry", "layout");
        if (layoutId == 0) return;
        int plateId = resId(context, "wq_plate", "id");
        int vehiclesId = resId(context, "wq_vehicles", "id");
        for (int id : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), layoutId);
            if (plateId != 0) views.setOnClickPendingIntent(plateId, open(context, "qmlpars://plate", 1001));
            if (vehiclesId != 0) views.setOnClickPendingIntent(vehiclesId, open(context, "qmlpars://vehicles", 1002));
            appWidgetManager.updateAppWidget(id, views);
        }
    }

    private static int resId(Context c, String name, String type) {
        return c.getResources().getIdentifier(name, type, c.getPackageName());
    }

    private PendingIntent open(Context context, String data, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(Intent.ACTION_VIEW);
        intent.setData(Uri.parse(data));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(context, requestCode, intent, flags);
    }
}
