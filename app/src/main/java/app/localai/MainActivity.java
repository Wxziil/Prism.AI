package app.localai;

import android.app.*;
import android.os.*;
import android.content.*;
import android.net.Uri;
import android.webkit.*;
import android.provider.MediaStore;
import androidx.webkit.WebViewAssetLoader;

import java.io.*;
import java.net.*;
import java.util.concurrent.*;

public class MainActivity extends Activity {

    public interface TokenCallback {
        void onToken(String token);
        void onDone();
        void onError(String msg);
    }

    static {
        try { System.loadLibrary("prism"); }
        catch (Throwable t) { android.util.Log.e("Prism", "loadLibrary failed", t); }
    }

    private static final int REQ_CAMERA = 10;
    private static final int REQ_PHOTO  = 11;
    private static final int REQ_FILES  = 12;

    private WebView webView;
    private int top = 0;
    private Uri cameraUri;
    private ValueCallback<Uri[]> pendingFiles;
    private final ExecutorService executor = Executors.newCachedThreadPool();

    /* ---- NATIVE ---- */
    private native boolean llamaLoadNative(String path, int nCtx, int nThreads, int nGpuLayers);
    private native void    llamaGenerateNative(String prompt, int maxTokens, float temp, float topP, int topK, TokenCallback cb);
    private native void    llamaAbortNative();
    private native void    llamaFreeNative();

    /* ---- MODEL PATH (теперь на уровне MainActivity) ---- */
    private String modelPath(String filename) {
        File dir = new File(getFilesDir(), "models");
        if (!dir.exists()) dir.mkdirs();
        return new File(dir, filename).getAbsolutePath();
    }

    private void applyTop(WebView w) {
        w.evaluateJavascript(
            "document.documentElement.style.setProperty('--top','" + top + "px')", null);
    }

    private static String jsQuote(String s) {
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '\\': sb.append("\\\\"); break;
                case '"':  sb.append("\\\""); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < 32) sb.append(String.format("\\u%04x", (int) c));
                    else sb.append(c);
            }
        }
        sb.append("\"");
        return sb.toString();
    }

    private void evalJs(String js) {
        runOnUiThread(() -> {
            if (webView != null) webView.evaluateJavascript(js, null);
        });
    }

    @Override
    public void onCreate(Bundle b) {
        super.onCreate(b);

        webView = new WebView(this);
        final android.widget.FrameLayout root = new android.widget.FrameLayout(this);
        root.addView(webView);
        setContentView(root);
        webView.setBackgroundColor(0);

        getWindow().setStatusBarColor(0);
        getWindow().setNavigationBarColor(0);

        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, in) -> {
                android.graphics.Insets bars = in.getInsets(android.view.WindowInsets.Type.systemBars());
                android.graphics.Insets ime  = in.getInsets(android.view.WindowInsets.Type.ime());
                v.setPadding(bars.left, 0, bars.right, Math.max(bars.bottom, ime.bottom));
                top = Math.round(bars.top / getResources().getDisplayMetrics().density);
                applyTop(webView);
                return in;
            });
        }

        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(true);
        webView.getSettings().setAllowContentAccess(true);

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
            .build();

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return loader.shouldInterceptRequest(r.getUrl());
            }
            @Override
            public void onPageFinished(WebView v, String u) { applyTop(v); }
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (pendingFiles != null) pendingFiles.onReceiveValue(null);
                pendingFiles = cb;
                try {
                    Intent i = p.createIntent();
                    startActivityForResult(i, REQ_FILES);
                } catch (Exception e) {
                    pendingFiles = null;
                    return false;
                }
                return true;
            }
        });

        webView.addJavascriptInterface(new Object() {

            @JavascriptInterface
            public long freeMb() {
                ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo();
                ((ActivityManager) getSystemService(ACTIVITY_SERVICE)).getMemoryInfo(m);
                return m.availMem >> 20;
            }

            @JavascriptInterface
            public long diskMb() {
                return getFilesDir().getUsableSpace() >> 20;
            }

            @JavascriptInterface
            public void copy(String s) {
                ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE))
                    .setPrimaryClip(ClipData.newPlainText("AI", s));
            }

            @JavascriptInterface
            public void theme(final boolean dark) {
                runOnUiThread(() -> {
                    root.setBackgroundColor(dark ? 0xff000000 : 0xffffffff);
                    if (Build.VERSION.SDK_INT >= 30) {
                        int light = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                                  | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                        getWindow().getInsetsController()
                            .setSystemBarsAppearance(dark ? 0 : light, light);
                    }
                });
            }

            @JavascriptInterface
            public String getModelPath(String filename) {
                return modelPath(filename);
            }

            @JavascriptInterface
            public boolean modelExists(String filename) {
                File f = new File(modelPath(filename));
                return f.exists() && f.length() > 1024 * 1024;
            }

            @JavascriptInterface
            public void downloadModel(final String url, final String filename) {
                executor.execute(() -> downloadImpl(url, filename));
            }

            @JavascriptInterface
            public boolean llamaLoad(String path, int nCtx, int nThreads, int nGpuLayers) {
                return llamaLoadNative(path, nCtx, nThreads, nGpuLayers);
            }

            @JavascriptInterface
            public void llamaGenerate(String prompt, int maxTokens, float temp, float topP, int topK) {
                executor.execute(() -> llamaGenerateNative(prompt, maxTokens, temp, topP, topK,
                    new TokenCallback() {
                        public void onToken(String token) {
                            evalJs("window.__prismToken && window.__prismToken(" + jsQuote(token) + ")");
                        }
                        public void onDone() {
                            evalJs("window.__prismDone && window.__prismDone()");
                        }
                        public void onError(String msg) {
                            evalJs("window.__prismError && window.__prismError(" + jsQuote(msg) + ")");
                        }
                    }));
            }

            @JavascriptInterface
            public void llamaAbort() { llamaAbortNative(); }

            @JavascriptInterface
            public void pickImage(String mode) {
                runOnUiThread(() -> {
                    try {
                        if ("camera".equals(mode)) {
                            ContentValues values = new ContentValues();
                            values.put(MediaStore.Images.Media.TITLE, "Prism_" + System.currentTimeMillis());
                            values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                            cameraUri = getContentResolver().insert(
                                MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                            Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                            i.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
                            startActivityForResult(i, REQ_CAMERA);
                        } else if ("photo".equals(mode)) {
                            Intent i = new Intent(Intent.ACTION_PICK,
                                MediaStore.Images.Media.EXTERNAL_CONTENT_URI);
                            i.setType("image/*");
                            startActivityForResult(i, REQ_PHOTO);
                        }
                    } catch (Exception e) {
                        evalJs("window.__prismError && window.__prismError(" +
                            jsQuote("Picker error: " + e.getMessage()) + ")");
                    }
                });
            }

        }, "Native");

        webView.loadUrl("https://appassets.androidplatform.net/assets/index.html");
    }

    private void downloadImpl(String urlStr, String filename) {
        File target = new File(modelPath(filename));
        File tmp = new File(target.getAbsolutePath() + ".part");
        try {
            URL url = new URL(urlStr);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("User-Agent", "PrismAI/1.1");
            conn.connect();

            int code = conn.getResponseCode();
            while (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                url = new URL(loc);
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("User-Agent", "PrismAI/1.1");
                conn.connect();
                code = conn.getResponseCode();
            }
            if (code != 200) throw new IOException("HTTP " + code);

            long total = conn.getContentLengthLong();
            long loaded = 0;
            byte[] buf = new byte[128 * 1024];
            int n;
            long lastEmit = 0;

            try (InputStream is = conn.getInputStream();
                 OutputStream os = new BufferedOutputStream(new FileOutputStream(tmp))) {
                while ((n = is.read(buf)) > 0) {
                    os.write(buf, 0, n);
                    loaded += n;
                    long now = System.currentTimeMillis();
                    if (now - lastEmit > 500) {
                        final long L = loaded, T = total;
                        evalJs("window.__prismDownloadProgress && window.__prismDownloadProgress("
                            + L + "," + T + ")");
                        lastEmit = now;
                    }
                }
            }

            if (target.exists()) target.delete();
            if (!tmp.renameTo(target)) throw new IOException("rename failed");
            tmp.delete();

            evalJs("window.__prismDownloadDone && window.__prismDownloadDone(" + jsQuote(filename) + ")");
        } catch (Exception e) {
            tmp.delete();
            evalJs("window.__prismDownloadError && window.__prismDownloadError(" +
                jsQuote(filename) + "," + jsQuote(String.valueOf(e.getMessage())) + ")");
        }
    }

    private void sendImageAsBase64(Uri uri) {
        executor.execute(() -> {
            try {
                InputStream is = getContentResolver().openInputStream(uri);
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                byte[] buf = new byte[16 * 1024];
                int n;
                while ((n = is.read(buf)) > 0) baos.write(buf, 0, n);
                is.close();
                String b64 = android.util.Base64.encodeToString(
                    baos.toByteArray(), android.util.Base64.NO_WRAP);
                evalJs("window.__prismImage && window.__prismImage(" + jsQuote(b64) + ")");
            } catch (Exception e) {
                evalJs("window.__prismError && window.__prismError(" +
                    jsQuote("Image read error: " + e.getMessage()) + ")");
            }
        });
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_CAMERA && res == RESULT_OK && cameraUri != null) {
            sendImageAsBase64(cameraUri);
            cameraUri = null;
        } else if (req == REQ_PHOTO && res == RESULT_OK && data != null && data.getData() != null) {
            sendImageAsBase64(data.getData());
        } else if (req == REQ_FILES && pendingFiles != null) {
            pendingFiles.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
            pendingFiles = null;
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        try { llamaFreeNative(); } catch (Throwable ignored) {}
        executor.shutdownNow();
    }
}
