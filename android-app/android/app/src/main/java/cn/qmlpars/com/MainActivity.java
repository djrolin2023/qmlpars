package cn.qmlpars.com;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.Toast;

import com.getcapacitor.BridgeActivity;

import androidx.core.content.FileProvider;

import java.io.File;
import java.net.URL;

import cn.qmlpars.com.widget.InfoWidgetProvider;
import cn.qmlpars.com.widget.WidgetPrefs;

public class MainActivity extends BridgeActivity {

    // 开屏覆盖层：WebView 起来后盖在上面，达到设定的最短显示时间后淡出移除。
    // 未使用 @capacitor/splash-screen 插件（工程未安装），因此这里用原生方式实现，
    // 由 res/values/splash_config.xml 提供底色与时长（打包时按后台配置生成）。
    private FrameLayout splashOverlay;

    private final Handler uiHandler = new Handler(Looper.getMainLooper());
    private long updateDownloadId = -1L;
    private File updateApkFile;
    // 长按图标快捷方式待打开的页面（冷启动时等 WebView 初始化后再打开）
    private String pendingShortcutView;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        pendingShortcutView = parseShortcutView(getIntent());
        installUpdateBridge();
        // 记录服务器地址，供桌面小部件在 APP 未运行时也能请求后台
        try { WidgetPrefs.setBaseUrl(this, getBridge().getServerUrl()); } catch (Exception ignored) {}
        // 仅冷启动展示开屏；旋转/重建等场景不再重复弹出
        if (savedInstanceState == null) showSplash();
    }

    @Override
    public void onResume() {
        super.onResume();
        // 回到前台时刷新「今日识别」小部件（登录态可能已变化）
        InfoWidgetProvider.refreshAsync(this);
    }

    @Override
    public void onStart() {
        super.onStart();
        // Capacitor 在 super.onStart() 里加载默认地址，这里随后覆盖为快捷方式页面
        if (pendingShortcutView != null) {
            String view = pendingShortcutView;
            pendingShortcutView = null;
            openShortcutView(view);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String view = parseShortcutView(intent);
        if (view != null) openShortcutView(view);
    }

    // 解析 shortcuts.xml 里的 qmlpars://plate 与 qmlpars://vehicles
    private String parseShortcutView(Intent intent) {
        try {
            Uri data = intent != null ? intent.getData() : null;
            if (data == null) return null;
            String s = data.toString().toLowerCase();
            if (s.endsWith("plate")) return "plate";
            if (s.endsWith("vehicles")) return "vehicles";
            if (s.endsWith("login")) return "login";
        } catch (Exception ignored) {}
        return null;
    }

    // 快捷方式统一进首页 index.html，再用 hash 切到对应 Tab；
    // 小部件未登录时直接进登录页
    private void openShortcutView(String view) {
        try {
            WebView webView = getBridge().getWebView();
            String base = getBridge().getServerUrl();
            if (webView == null || base == null || base.length() == 0) return;
            String root = base.endsWith("/") ? base.substring(0, base.length() - 1) : base;
            if ("login".equals(view)) webView.loadUrl(root + "/login.html");
            else webView.loadUrl(root + "/index.html#" + view);
        } catch (Exception ignored) {}
    }

    // 暴露原生更新下载能力：网页侧调用 window.QmlparsApp.installUpdate(apkUrl)
    private void installUpdateBridge() {
        try {
            WebView webView = getBridge().getWebView();
            if (webView != null) webView.addJavascriptInterface(new UpdateBridge(), "QmlparsApp");
        } catch (Exception ignored) {}
    }

    private class UpdateBridge {
        // 注意：addJavascriptInterface 的方法运行在 WebView 的 JS 线程，必须切回主线程
        @JavascriptInterface
        public void installUpdate(final String url) {
            if (!isAllowedUpdateUrl(url)) {
                toast("更新地址无效");
                return;
            }
            uiHandler.post(new Runnable() {
                @Override public void run() { startUpdateDownload(url); }
            });
        }

        // 网页登录成功后写入 token，供桌面「今日识别」小部件使用
        @JavascriptInterface
        public void setAuthToken(final String token) {
            try {
                if (token == null || token.length() == 0) return;
                WidgetPrefs.setToken(MainActivity.this, token);
                WidgetPrefs.setBaseUrl(MainActivity.this, getBridge().getServerUrl());
                InfoWidgetProvider.refreshAsync(MainActivity.this);
            } catch (Exception ignored) {}
        }

        // 退出登录时清除 token，小部件随即显示「请先登录」
        @JavascriptInterface
        public void clearAuthToken() {
            try {
                WidgetPrefs.clearToken(MainActivity.this);
                InfoWidgetProvider.refreshAsync(MainActivity.this);
            } catch (Exception ignored) {}
        }

        // 清除缓存：只清 WebView 缓存与表单数据，保留登录 token
        @JavascriptInterface
        public void clearCache() {
            uiHandler.post(new Runnable() {
                @Override public void run() {
                    try {
                        WebView w = getBridge().getWebView();
                        if (w != null) {
                            w.clearCache(true);
                            w.clearFormData();
                            w.clearSslPreferences();
                        }
                    } catch (Exception ignored) {}
                }
            });
        }

        // 开屏动画开关（原生开屏覆盖层）
        @JavascriptInterface
        public void setSplashEnabled(final boolean enabled) {
            WidgetPrefs.setSplashEnabled(MainActivity.this, enabled);
        }

        @JavascriptInterface
        public boolean getSplashEnabled() {
            return WidgetPrefs.isSplashEnabled(MainActivity.this);
        }
    }

    // 仅允许下载与当前服务器同源的 APK，避免任意网页驱动本机下载
    private boolean isAllowedUpdateUrl(String url) {
        try {
            URL target = new URL(url);
            String proto = target.getProtocol();
            if (!"http".equalsIgnoreCase(proto) && !"https".equalsIgnoreCase(proto)) return false;
            String serverUrl = getBridge().getServerUrl();
            if (serverUrl != null && serverUrl.length() > 0) {
                if (!target.getHost().equalsIgnoreCase(new URL(serverUrl).getHost())) return false;
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void startUpdateDownload(String url) {
        try {
            // Android 8+ 安装 APK 需要「允许安装未知来源应用」权限
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
                toast("请先允许安装未知来源应用，然后再点一次更新");
                try {
                    Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + getPackageName()));
                    startActivity(i);
                } catch (Exception ignored) {}
                return;
            }
            String fileName = url.substring(url.lastIndexOf('/') + 1);
            if (!fileName.toLowerCase().endsWith(".apk")) fileName = "qmlpars-update.apk";

            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            req.setTitle("乾明车牌识别 更新");
            req.setDescription("正在下载新版本安装包…");
            req.setMimeType("application/vnd.android.package-archive");
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, fileName);
            File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            updateApkFile = dir != null ? new File(dir, fileName) : null;

            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            updateDownloadId = dm.enqueue(req);
            toast("已开始下载，完成后会自动弹出安装");
            pollDownload(dm, 0);
        } catch (Exception e) {
            toast("下载失败：" + e.getMessage());
        }
    }

    // 轮询下载进度（约 700ms 一次，最长约 7 分钟），完成后立即拉起系统安装器
    private void pollDownload(final DownloadManager dm, final int attempt) {
        final long id = updateDownloadId;
        if (id < 0) return;
        if (attempt > 600) { toast("下载超时，请重试"); return; }
        uiHandler.postDelayed(new Runnable() {
            @Override public void run() {
                DownloadManager.Query q = new DownloadManager.Query().setFilterById(id);
                Cursor c = null;
                try {
                    c = dm.query(q);
                    if (c != null && c.moveToFirst()) {
                        int status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                        if (status == DownloadManager.STATUS_SUCCESSFUL) {
                            installApk(dm.getUriForDownloadedFile(id));
                            return;
                        }
                        if (status == DownloadManager.STATUS_FAILED) {
                            toast("下载失败，请检查网络后重试");
                            return;
                        }
                    }
                } catch (Exception ignored) {
                } finally {
                    if (c != null) c.close();
                }
                pollDownload(dm, attempt + 1);
            }
        }, 700);
    }

    private void installApk(Uri uri) {
        try {
            // 部分 ROM 上 DownloadManager 的 content URI 安装器读不到，回退到 FileProvider
            if (uri == null && updateApkFile != null && updateApkFile.exists()) {
                uri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", updateApkFile);
            }
            if (uri == null) { toast("安装包下载失败，请重试"); return; }
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Exception e) {
            toast("无法启动安装器：" + e.getMessage());
        }
    }

    private void toast(final String msg) {
        uiHandler.post(new Runnable() {
            @Override public void run() {
                Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void showSplash() {
        try {
            // 设置里关闭「开屏动画」后不再展示
            if (!WidgetPrefs.isSplashEnabled(this)) return;
            String pkg = getPackageName();

            int splashId = getResources().getIdentifier("splash", "drawable", pkg);
            if (splashId == 0) return;

            int bgColor = Color.parseColor("#0f172a");
            int bgId = getResources().getIdentifier("splash_bg", "color", pkg);
            if (bgId != 0) {
                try { bgColor = getResources().getColor(bgId); } catch (Exception ignored) {}
            }

            int durId = getResources().getIdentifier("splash_show_duration", "integer", pkg);
            int duration = durId != 0 ? getResources().getInteger(durId) : 3000;
            if (duration < 0) duration = 0;
            if (duration > 10000) duration = 10000;

            splashOverlay = new FrameLayout(this);
            splashOverlay.setBackgroundColor(bgColor);
            splashOverlay.setClickable(true);

            ImageView image = new ImageView(this);
            image.setImageResource(splashId);
            image.setScaleType(ImageView.ScaleType.CENTER_CROP);
            splashOverlay.addView(image, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Gravity.CENTER));

            ViewGroup root = findViewById(android.R.id.content);
            if (root == null) { splashOverlay = null; return; }
            root.addView(splashOverlay, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT));

            uiHandler.postDelayed(new Runnable() {
                @Override public void run() { hideSplash(); }
            }, duration);
        } catch (Exception ignored) {
            splashOverlay = null;
        }
    }

    private void hideSplash() {
        final FrameLayout overlay = splashOverlay;
        if (overlay == null) return;
        splashOverlay = null;
        overlay.animate().alpha(0f).setDuration(350).setListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) {
                ViewGroup parent = (ViewGroup) overlay.getParent();
                if (parent != null) parent.removeView(overlay);
            }
        }).start();
    }
}
