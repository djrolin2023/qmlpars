package cn.qmlpars.com.widget;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * 小部件与原生桥共用的持久化配置：
 * token 由网页登录成功后通过 JS 桥写入，serverUrl 由 MainActivity 启动时写入，
 * 这样桌面小部件不必依赖 WebView 就能判断登录态与请求后台。
 */
public final class WidgetPrefs {
    private static final String NAME = "qmlpars_app_prefs";
    private static final String KEY_TOKEN = "auth_token";
    private static final String KEY_BASE = "server_url";

    private WidgetPrefs() {}

    private static SharedPreferences sp(Context c) {
        return c.getApplicationContext().getSharedPreferences(NAME, Context.MODE_PRIVATE);
    }

    public static String getToken(Context c) {
        return sp(c).getString(KEY_TOKEN, "");
    }

    public static void setToken(Context c, String token) {
        sp(c).edit().putString(KEY_TOKEN, token == null ? "" : token).apply();
    }

    public static void clearToken(Context c) {
        sp(c).edit().remove(KEY_TOKEN).apply();
    }

    public static String getBaseUrl(Context c) {
        return sp(c).getString(KEY_BASE, "");
    }

    public static void setBaseUrl(Context c, String url) {
        if (url == null) return;
        String u = url.trim();
        while (u.endsWith("/")) u = u.substring(0, u.length() - 1);
        sp(c).edit().putString(KEY_BASE, u).apply();
    }

    // 开屏动画开关，默认开启
    public static boolean isSplashEnabled(Context c) {
        return sp(c).getBoolean("splash_enabled", true);
    }

    public static void setSplashEnabled(Context c, boolean enabled) {
        sp(c).edit().putBoolean("splash_enabled", enabled).apply();
    }
}
