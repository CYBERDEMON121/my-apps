package com.cyberdemon.hateablememory;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.ActivityManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;
import android.util.Base64;
import android.view.PixelCopy;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.util.Locale;

public class MainActivity extends AppCompatActivity {

    private static final String ASSET_ORIGIN = "https://appassets.androidplatform.net/assets/public/";

    private WebView webView;
    private WebViewAssetLoader assetLoader;
    private PermissionRequest pendingWebPermission;
    private TextToSpeech localTts;
    private boolean ttsReady = false;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private final ActivityResultLauncher<String> audioPermLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
                if (pendingWebPermission != null) {
                    if (granted) {
                        pendingWebPermission.grant(pendingWebPermission.getResources());
                    } else {
                        pendingWebPermission.deny();
                    }
                    pendingWebPermission = null;
                }
            });

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF0B0B10);
        setContentView(webView);

        assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);

        localTts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                localTts.setLanguage(Locale.US);
                for (Voice v : localTts.getVoices()) {
                    if (v != null && v.getLocale() != null
                            && "en".equalsIgnoreCase(v.getLocale().getLanguage())
                            && v.getName().toLowerCase(Locale.ROOT).contains("female")) {
                        localTts.setVoice(v);
                        break;
                    }
                }
                localTts.setPitch(1.08f);
                localTts.setSpeechRate(1.02f);
                ttsReady = true;
            }
        });

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if ("appassets.androidplatform.net".equals(url.getHost())) {
                    return assetLoader.shouldInterceptRequest(url);
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                String url = error != null ? error.getUrl() : "";
                if (BridgeHelpers.isLocalOrLanHost(url)) {
                    handler.proceed();
                } else {
                    handler.cancel();
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost();
                if ("appassets.androidplatform.net".equals(host)) {
                    return false;
                }
                if (BridgeHelpers.isSafeExternalUrl(uri.toString())) {
                    openBrowserUri(uri.toString());
                    return true;
                }
                return false;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                mainHandler.post(() -> {
                    boolean needsAudio = false;
                    for (String r : request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) {
                            needsAudio = true;
                            break;
                        }
                    }
                    if (!needsAudio) {
                        request.grant(request.getResources());
                        return;
                    }
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                            == PackageManager.PERMISSION_GRANTED) {
                        request.grant(request.getResources());
                    } else {
                        pendingWebPermission = request;
                        audioPermLauncher.launch(Manifest.permission.RECORD_AUDIO);
                    }
                });
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView == null) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    return;
                }
                webView.evaluateJavascript("window.__handleAndroidBack ? window.__handleAndroidBack() : false", value -> {
                    if ("true".equals(value)) {
                        return;
                    }
                    if (webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        setEnabled(false);
                        getOnBackPressedDispatcher().onBackPressed();
                    }
                });
            }
        });

        webView.loadUrl(ASSET_ORIGIN + "index.html");
    }

    private void openBrowserUri(String url) {
        if (!BridgeHelpers.isSafeExternalUrl(url)) return;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            startActivity(intent);
        } catch (Exception ignored) {}
    }

    private void deliverScreenDataUrl(String dataUrl) {
        String jsArg = JSONObject.quote(dataUrl);
        mainHandler.post(() -> {
            if (webView != null) {
                webView.evaluateJavascript("window.__onAndroidScreenCapture && window.__onAndroidScreenCapture(" + jsArg + ");", null);
            }
        });
    }

    private String encodeScaledJpeg(Bitmap src) {
        int[] dims = BridgeHelpers.scaledDimensions(src.getWidth(), src.getHeight(), 640);
        Bitmap scaled = (dims[0] == src.getWidth() && dims[1] == src.getHeight())
                ? src
                : Bitmap.createScaledBitmap(src, dims[0], dims[1], true);
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        scaled.compress(Bitmap.CompressFormat.JPEG, 68, baos);
        if (scaled != src) scaled.recycle();
        return "data:image/jpeg;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
    }

    @Override
    protected void onDestroy() {
        if (localTts != null) {
            localTts.stop();
            localTts.shutdown();
        }
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }

    public class AndroidBridge {

        @JavascriptInterface
        public String getDefaultServerUrl() {
            return BridgeHelpers.DEFAULT_EMULATOR_SERVER;
        }

        @JavascriptInterface
        public String getTermuxServerUrl() {
            return BridgeHelpers.DEFAULT_TERMUX_SERVER;
        }

        @JavascriptInterface
        public boolean isAndroidNative() {
            return true;
        }

        @JavascriptInterface
        public void openExternalUrl(String url) {
            mainHandler.post(() -> openBrowserUri(url));
        }

        @JavascriptInterface
        public void speakLocal(String text) {
            if (!ttsReady || localTts == null || text == null || text.trim().isEmpty()) return;
            localTts.speak(text.trim(), TextToSpeech.QUEUE_FLUSH, null, "ammu_local_tts");
        }

        @JavascriptInterface
        public void stopLocalSpeak() {
            if (localTts != null) localTts.stop();
        }

        @JavascriptInterface
        public String getDeviceStatusJson() {
            try {
                ActivityManager am = (ActivityManager) getSystemService(ACTIVITY_SERVICE);
                ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                if (am != null) am.getMemoryInfo(mi);
                double totalGb = mi.totalMem / (1024.0 * 1024.0 * 1024.0);
                double availGb = mi.availMem / (1024.0 * 1024.0 * 1024.0);
                JSONObject obj = new JSONObject();
                obj.put("device", Build.MANUFACTURER + " " + Build.MODEL);
                obj.put("android", Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")");
                obj.put("cores", Runtime.getRuntime().availableProcessors());
                obj.put("usedGb", Math.max(0.0, totalGb - availGb));
                obj.put("totalGb", totalGb);
                return obj.toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void requestScreenCapture() {
            mainHandler.post(() -> {
                if (webView == null || webView.getWidth() < 2 || webView.getHeight() < 2) {
                    deliverScreenDataUrl(null);
                    return;
                }
                Bitmap bmp = Bitmap.createBitmap(webView.getWidth(), webView.getHeight(), Bitmap.Config.ARGB_8888);
                try {
                    PixelCopy.request(getWindow(), bmp, copyResult -> {
                        if (copyResult == PixelCopy.SUCCESS) {
                            String url = encodeScaledJpeg(bmp);
                            bmp.recycle();
                            deliverScreenDataUrl(url);
                        } else {
                            bmp.eraseColor(0xFF0B0B10);
                            Canvas c = new Canvas(bmp);
                            webView.draw(c);
                            String url = encodeScaledJpeg(bmp);
                            bmp.recycle();
                            deliverScreenDataUrl(url);
                        }
                    }, mainHandler);
                } catch (Exception e) {
                    bmp.recycle();
                    deliverScreenDataUrl(null);
                }
            });
        }
    }
}
