package id.yorunime.app;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * YORUNIME — WebView shell untuk bundle web (React+Vite) di assets/www.
 *
 * Aset disajikan lewat origin https://appassets.androidplatform.net/
 * (pola WebViewAssetLoader, diimplementasikan manual tanpa AndroidX agar
 * APK bisa dibangun tanpa dependensi eksternal). Origin https memberi
 * localStorage yang persisten dan konteks aman untuk fetch CORS ke
 * resolver production + API Sanka.
 */
public class MainActivity extends Activity {

    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + ASSET_HOST + "/";
    private static final String ASSET_ROOT = "www";

    private WebView webView;
    private FrameLayout rootLayout;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.parseColor("#080808"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#080808"));
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        rootLayout.addView(webView);
        setContentView(rootLayout);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadsImagesAutomatically(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        // Jangan longgarkan penuh: mode kompatibilitas saja agar subresource
        // embed video lama tidak langsung patah, tanpa ALWAYS_ALLOW.
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        String defaultUa = WebSettings.getDefaultUserAgent(this);
        settings.setUserAgentString(defaultUa + " YORUNIME/1.0");

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        WebView.setWebContentsDebuggingEnabled(false);

        webView.setWebViewClient(new AssetWebViewClient());
        webView.setWebChromeClient(new FullscreenChromeClient());

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(START_URL);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            rootLayout.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (customView != null) {
            hideCustomView();
        } else if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    private void hideCustomView() {
        if (customView == null) {
            return;
        }
        rootLayout.removeView(customView);
        customView = null;
        webView.setVisibility(View.VISIBLE);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
        if (customViewCallback != null) {
            customViewCallback.onCustomViewHidden();
            customViewCallback = null;
        }
    }

    /** Fullscreen HTML5 (video) + kunci landscape selama fullscreen. */
    private class FullscreenChromeClient extends WebChromeClient {
        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (customView != null) {
                callback.onCustomViewHidden();
                return;
            }
            customView = view;
            customViewCallback = callback;
            customView.setBackgroundColor(Color.BLACK);
            rootLayout.addView(customView, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT));
            webView.setVisibility(View.GONE);
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }

        @Override
        public void onHideCustomView() {
            hideCustomView();
        }
    }

    /** Menyajikan assets/www pada origin https appassets + SPA fallback. */
    private class AssetWebViewClient extends WebViewClient {

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String scheme = uri.getScheme();
            if (scheme == null) {
                return false;
            }
            scheme = scheme.toLowerCase(Locale.US);
            if ("https".equals(scheme) && ASSET_HOST.equals(uri.getHost())) {
                return false; // navigasi internal SPA
            }
            if ("http".equals(scheme) || "https".equals(scheme)) {
                // Link eksternal dibuka di browser, bukan menimpa app.
                // (Iframe embed video tidak lewat jalur ini.)
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                    // Tidak ada browser: abaikan.
                }
                return true;
            }
            return false; // blob:, data:, about: dibiarkan ke WebView
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!"https".equals(uri.getScheme()) || !ASSET_HOST.equals(uri.getHost())) {
                return null; // request jaringan biasa (API, resolver, gambar, embed)
            }
            String path = uri.getPath();
            if (path == null || path.isEmpty() || "/".equals(path)) {
                path = "/index.html";
            }
            // Service worker web sengaja tidak dibundel: di APK aset sudah
            // lokal, cache SW hanya berisiko menyajikan bundle basi setelah
            // update APK. Registrasi di main.jsx sudah punya .catch().
            if ("/sw.js".equals(path)) {
                return textResponse(404, "Not Found", "no service worker in APK");
            }
            String assetPath = ASSET_ROOT + path;
            InputStream stream = openAsset(assetPath);
            if (stream != null) {
                return new WebResourceResponse(mimeType(path), encoding(path), 200, "OK",
                        cacheHeaders(path), stream);
            }
            // SPA fallback: rute tanpa ekstensi file -> index.html
            String lastSegment = path.substring(path.lastIndexOf('/') + 1);
            if (!lastSegment.contains(".")) {
                InputStream index = openAsset(ASSET_ROOT + "/index.html");
                if (index != null) {
                    return new WebResourceResponse("text/html", "utf-8", 200, "OK",
                            cacheHeaders("/index.html"), index);
                }
            }
            return textResponse(404, "Not Found", "not found: " + path);
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // Renderer WebView mati (mis. kehabisan memori saat video):
            // buat ulang Activity daripada crash.
            recreate();
            return true;
        }

        private InputStream openAsset(String assetPath) {
            // Tolak path traversal.
            if (assetPath.contains("..")) {
                return null;
            }
            try {
                return getAssets().open(assetPath);
            } catch (IOException e) {
                return null;
            }
        }

        private WebResourceResponse textResponse(int status, String reason, String body) {
            return new WebResourceResponse("text/plain", "utf-8", status, reason,
                    cacheHeaders(null),
                    new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8)));
        }

        private Map<String, String> cacheHeaders(String path) {
            Map<String, String> headers = new HashMap<>();
            // Aset Vite ber-hash aman di-cache lama; index.html jangan.
            if (path != null && path.startsWith("/assets/")) {
                headers.put("Cache-Control", "public, max-age=31536000, immutable");
            } else {
                headers.put("Cache-Control", "no-cache");
            }
            return headers;
        }

        private String encoding(String path) {
            String mime = mimeType(path);
            if (mime.startsWith("text/") || mime.contains("javascript")
                    || mime.contains("json") || mime.contains("svg")) {
                return "utf-8";
            }
            return null;
        }

        private String mimeType(String path) {
            String lower = path.toLowerCase(Locale.US);
            if (lower.endsWith(".html")) return "text/html";
            if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript";
            if (lower.endsWith(".css")) return "text/css";
            if (lower.endsWith(".json")) return "application/json";
            if (lower.endsWith(".svg")) return "image/svg+xml";
            if (lower.endsWith(".png")) return "image/png";
            if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
            if (lower.endsWith(".webp")) return "image/webp";
            if (lower.endsWith(".gif")) return "image/gif";
            if (lower.endsWith(".ico")) return "image/x-icon";
            if (lower.endsWith(".woff2")) return "font/woff2";
            if (lower.endsWith(".woff")) return "font/woff";
            if (lower.endsWith(".ttf")) return "font/ttf";
            if (lower.endsWith(".txt")) return "text/plain";
            if (lower.endsWith(".webmanifest")) return "application/manifest+json";
            return "application/octet-stream";
        }
    }
}
