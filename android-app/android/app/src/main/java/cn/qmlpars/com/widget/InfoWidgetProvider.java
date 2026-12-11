package cn.qmlpars.com.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

import cn.qmlpars.com.MainActivity;

/**
 * 信息小部件（4×2）：今日识别次数 + 最近识别车牌。
 * 未登录（无 token）时显示「请先登录」，点击进入 APP 登录；
 * 登录态由网页登录成功后经 JS 桥写入 SharedPreferences。
 * 说明：全部资源 id 用 getIdentifier 获取，避免依赖 R 类（打包页允许改包名）。
 */
public class InfoWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        refreshAsync(context);
    }

    @Override
    public void onEnabled(Context context) {
        refreshAsync(context);
    }

    // 供 MainActivity / JS 桥在登录、退出、回到前台时调用
    public static void refreshAsync(final Context context) {
        final Context app = context.getApplicationContext();
        final AppWidgetManager mgr = AppWidgetManager.getInstance(app);
        final int[] ids = mgr.getAppWidgetIds(new ComponentName(app, InfoWidgetProvider.class));
        if (ids == null || ids.length == 0) return;

        final String token = WidgetPrefs.getToken(app);
        final String base = WidgetPrefs.getBaseUrl(app);
        if (token.isEmpty() || base.isEmpty()) {
            render(app, mgr, ids, "--", "请先登录后查看识别数据", "未登录 · 点击打开登录页", "qmlpars://login");
            return;
        }
        render(app, mgr, ids, null, null, "正在刷新…", "qmlpars://plate");
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    String res = httpGet(base + "/api/widget/summary", token);
                    if (res == null) { render(app, mgr, ids, null, null, "网络异常，点击重试", "qmlpars://plate"); return; }
                    JSONObject j = new JSONObject(res);
                    if (!j.optBoolean("success", false)) {
                        String msg = j.optString("message", "");
                        render(app, mgr, ids, "--", "请先登录后查看识别数据",
                                msg.contains("登录") ? "登录已失效，点击重新登录" : "请先登录", "qmlpars://login");
                        return;
                    }
                    JSONObject d = j.optJSONObject("data");
                    if (d == null) { render(app, mgr, ids, null, null, "暂无数据", "qmlpars://plate"); return; }
                    int today = d.optInt("todayTotal", 0);
                    String plate = "最近：—";
                    JSONObject latest = d.optJSONObject("latest");
                    if (latest != null) {
                        String p = latest.optString("plateNo", "");
                        String r = latest.optString("result", "");
                        if (!p.isEmpty()) plate = "最近：" + p + (r.isEmpty() ? "" : "（" + r + "）");
                    }
                    String time = new SimpleDateFormat("HH:mm", Locale.getDefault()).format(new Date());
                    render(app, mgr, ids, String.valueOf(today), plate, "更新于 " + time + " · 点击打开 APP", "qmlpars://plate");
                } catch (Exception e) {
                    render(app, mgr, ids, null, null, "刷新失败，点击重试", "qmlpars://plate");
                }
            }
        }).start();
    }

    private static String httpGet(String url, String token) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("x-user-token", token);
            int code = conn.getResponseCode();
            InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
            if (is == null) return null;
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
            is.close();
            String s = bos.toString("UTF-8");
            if (code == 401) return s; // 由调用方解析提示
            return code == 200 ? s : null;
        } catch (Exception e) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static int resId(Context c, String name, String type) {
        return c.getResources().getIdentifier(name, type, c.getPackageName());
    }

    // count/plateText 传 null 表示保持当前展示，只更新状态行
    private static void render(Context c, AppWidgetManager mgr, int[] ids, String count, String plateText, String status, String data) {
        int layoutId = resId(c, "widget_info", "layout");
        if (layoutId == 0) return;
        int rootId = resId(c, "wi_root", "id");
        int countId = resId(c, "wi_count", "id");
        int latestId = resId(c, "wi_latest", "id");
        int statusId = resId(c, "wi_status", "id");
        PendingIntent click = openApp(c, data);
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), layoutId);
            if (count != null && countId != 0) v.setTextViewText(countId, count);
            if (plateText != null && latestId != 0) v.setTextViewText(latestId, plateText);
            if (status != null && statusId != 0) v.setTextViewText(statusId, status);
            if (rootId != 0) v.setOnClickPendingIntent(rootId, click);
            mgr.updateAppWidget(id, v);
        }
    }

    private static PendingIntent openApp(Context c, String data) {
        Intent intent = new Intent(c, MainActivity.class);
        intent.setAction(Intent.ACTION_VIEW);
        intent.setData(Uri.parse(data));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(c, 2001, intent, flags);
    }
}
