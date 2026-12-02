package cn.kanshan.resonance;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String ASSET_ROOT = "/assets/";
    private static final String HOME = "https://" + ASSET_HOST + ASSET_ROOT + "index.html";
    private static final String POSTER_STATE = "poster";
    private static final int CREATE_POSTER = 102;

    private final ExecutorService files = Executors.newSingleThreadExecutor();
    private FrameLayout container;
    private WebView web;
    private Uri pendingPoster;
    private boolean backPending;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) {
            String poster = state.getString(POSTER_STATE);
            if (poster != null) pendingPoster = Uri.parse(poster);
        }
        if (Build.VERSION.SDK_INT < 26) getWindow().setNavigationBarColor(0xff202735);
        if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);
        container = new FrameLayout(this);
        container.setBackgroundColor(getColor(R.color.app_background));
        setContentView(container);
        applyInsets();
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
        files.execute(() -> PosterProvider.cleanCache(getCacheDir()));
        openHome();
    }

    private void applyInsets() {
        if (Build.VERSION.SDK_INT < 30) return;
        getWindow().setDecorFitsSystemWindows(false);
        container.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
            return WindowInsets.CONSUMED;
        });
        container.requestApplyInsets();
    }

    private void openHome() {
        container.removeAllViews();
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.app_background));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setWebViewClient(new LocalContent());
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        web.addJavascriptInterface(new AndroidBridge(), "KanshanAndroid");
        container.addView(web, new FrameLayout.LayoutParams(-1, -1));
        web.loadUrl(HOME);
    }

    private static boolean isLocal(Uri url) {
        return "https".equals(url.getScheme()) && ASSET_HOST.equals(url.getHost()) && url.getPort() == -1;
    }

    private static String assetName(Uri url) {
        String path = url.getPath();
        if (path == null || !path.startsWith(ASSET_ROOT)) return null;
        String relative = path.substring(ASSET_ROOT.length());
        for (String segment : relative.split("/", -1)) {
            if (segment.isEmpty() || segment.equals("..") || segment.equals(".") || segment.contains("\\")) {
                return null;
            }
        }
        return relative;
    }

    private static String contentType(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".avif")) return "image/avif";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        return "application/octet-stream";
    }

    private static WebResourceResponse emptyResponse(int code, String title) {
        return new WebResourceResponse("text/plain", "UTF-8", code, title,
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private void openExternal(Uri url) {
        Intent intent = new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE);
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException missing) {
            notifyUser(R.string.no_browser);
        }
    }

    private void recoverWebView(WebView failed) {
        if (web != failed) return;
        container.removeView(failed);
        failed.destroy();
        web = null;
        Button reload = new Button(this);
        reload.setText(R.string.reload_app);
        reload.setOnClickListener(view -> openHome());
        container.addView(reload, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
    }

    private final class LocalContent extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (isLocal(url)) return !"index.html".equals(assetName(url));
            if (request.isForMainFrame() && request.hasGesture() && "https".equals(url.getScheme())) {
                openExternal(url);
            }
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!isLocal(url)) return emptyResponse(403, "Forbidden");
            String asset = assetName(url);
            if (asset == null || !"GET".equals(request.getMethod())) return emptyResponse(404, "Not Found");
            try {
                InputStream source = getAssets().open(asset);
                String type = contentType(asset);
                String encoding = type.startsWith("text/") || type.endsWith("json") || type.endsWith("xml")
                        ? "UTF-8" : null;
                Map<String, String> headers = new HashMap<>();
                headers.put("X-Content-Type-Options", "nosniff");
                headers.put("Cache-Control", "no-cache");
                if ("text/html".equals(type)) {
                    headers.put("Content-Security-Policy",
                            "frame-src 'none'; child-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
                }
                return new WebResourceResponse(type, encoding, 200, "OK", headers, source);
            } catch (IOException missing) {
                return emptyResponse(404, "Not Found");
            }
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            recoverWebView(view);
            return true;
        }
    }

    @Override
    public void onBackPressed() {
        handleBack();
    }

    private void handleBack() {
        if (web == null) {
            super.onBackPressed();
            return;
        }
        if (backPending) return;
        backPending = true;
        web.evaluateJavascript("!window.dispatchEvent(new Event('kanshan:back',{cancelable:true}))", result -> {
            backPending = false;
            if (isFinishing() || "true".equals(result)) return;
            if (web != null && web.canGoBack()) web.goBack();
            else finishAfterTransition();
        });
    }

    private void notifyUser(int message) {
        runOnUiThread(() -> {
            if (!isFinishing() && !isDestroyed()) Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
        });
    }

    private final class AndroidBridge {
        @JavascriptInterface
        public void openHttpsUrl(String target) {
            if (target == null || target.length() > 8192) return;
            Uri url = Uri.parse(target);
            if (!"https".equals(url.getScheme()) || url.getHost() == null || url.getUserInfo() != null || isLocal(url)) {
                return;
            }
            runOnUiThread(() -> {
                if (!isFinishing() && !isDestroyed()) openExternal(url);
            });
        }

        @JavascriptInterface
        public void sharePng(String dataUrl, String name) {
            preparePoster(dataUrl, name, false);
        }

        @JavascriptInterface
        public void savePng(String dataUrl, String name) {
            preparePoster(dataUrl, name, true);
        }
    }

    private void preparePoster(String dataUrl, String name, boolean save) {
        if (files.isShutdown()) return;
        files.execute(() -> {
            try {
                Uri poster = PosterProvider.create(getCacheDir(), dataUrl, name);
                runOnUiThread(() -> {
                    if (!isFinishing() && !isDestroyed()) showPoster(poster, save);
                });
            } catch (IOException | IllegalArgumentException failure) {
                notifyUser(R.string.poster_failed);
            }
        });
    }

    private void showPoster(Uri poster, boolean save) {
        try {
            if (save) {
                if (pendingPoster != null) return;
                pendingPoster = poster;
                Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("image/png")
                        .putExtra(Intent.EXTRA_TITLE, poster.getLastPathSegment());
                startActivityForResult(picker, CREATE_POSTER);
            } else {
                Intent share = new Intent(Intent.ACTION_SEND).setType("image/png")
                        .putExtra(Intent.EXTRA_STREAM, poster)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                share.setClipData(ClipData.newRawUri(getString(R.string.share_poster), poster));
                startActivity(Intent.createChooser(share, getString(R.string.share_poster)));
            }
        } catch (ActivityNotFoundException missing) {
            if (save) pendingPoster = null;
            notifyUser(R.string.poster_failed);
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != CREATE_POSTER) return;
        Uri source = pendingPoster;
        pendingPoster = null;
        if (result != RESULT_OK || data == null || data.getData() == null || source == null) return;
        Uri target = data.getData();
        files.execute(() -> {
            try (InputStream input = getContentResolver().openInputStream(source);
                 OutputStream output = getContentResolver().openOutputStream(target, "w")) {
                if (input == null || output == null) throw new IOException("Document unavailable");
                byte[] buffer = new byte[16384];
                int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                output.flush();
                notifyUser(R.string.poster_saved);
            } catch (IOException | SecurityException failure) {
                notifyUser(R.string.poster_failed);
            }
        });
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (pendingPoster != null) state.putString(POSTER_STATE, pendingPoster.toString());
    }

    @Override
    protected void onPause() {
        if (web != null) {
            web.onPause();
            web.pauseTimers();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) {
            web.resumeTimers();
            web.onResume();
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            container.removeView(web);
            web.removeJavascriptInterface("KanshanAndroid");
            web.destroy();
            web = null;
        }
        files.shutdown();
        super.onDestroy();
    }
}
