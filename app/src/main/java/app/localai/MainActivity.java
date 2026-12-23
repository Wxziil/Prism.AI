package app.localai;
import android.app.*; import android.os.*; import android.content.*; import android.net.Uri; import android.webkit.*;
import androidx.webkit.WebViewAssetLoader;
public class MainActivity extends Activity {
  private ValueCallback<Uri[]> files;
  private int top;
  private WebView web;
  private Uri photo;
  private void applyTop(WebView w) { w.evaluateJavascript("document.documentElement.style.setProperty('--top','" + top + "px')", null); }
  private void localReset() { getIntent().putExtra("crashed", true); recreate(); }
  @Override public void onCreate(Bundle b) {
    super.onCreate(b);
    final WebView w = new WebView(this); web = w;
    final android.widget.FrameLayout root = new android.widget.FrameLayout(this);
    root.addView(w); setContentView(root); w.setBackgroundColor(0);
    getWindow().setStatusBarColor(0); getWindow().setNavigationBarColor(0);
    if (Build.VERSION.SDK_INT >= 30) {
      getWindow().setDecorFitsSystemWindows(false);
      root.setOnApplyWindowInsetsListener((v, in) -> {
        android.graphics.Insets bars = in.getInsets(android.view.WindowInsets.Type.systemBars());
        android.graphics.Insets ime = in.getInsets(android.view.WindowInsets.Type.ime());
        v.setPadding(bars.left, 0, bars.right, Math.max(bars.bottom, ime.bottom));
        top = Math.round(bars.top / getResources().getDisplayMetrics().density);
        applyTop(w);
        return in;
      });
    }
    w.getSettings().setJavaScriptEnabled(true); w.getSettings().setDomStorageEnabled(true);
    final WebViewAssetLoader loader = new WebViewAssetLoader.Builder().addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
    w.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return loader.shouldInterceptRequest(r.getUrl()); }
      // the model can run the renderer out of memory: restart the screen instead of crashing
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { ((android.view.ViewGroup) v.getParent()).removeView(v); v.destroy(); web = null; localReset(); return true; }
      @Override public void onPageFinished(WebView v, String u) { applyTop(v); }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
    });
    w.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (files != null) files.onReceiveValue(null);
        files = cb; photo = null;
        try {
          if (p.isCaptureEnabled()) {
            java.io.File dir = new java.io.File(getCacheDir(), "camera"); dir.mkdirs();
            java.io.File[] old = dir.listFiles(); if (old != null) for (java.io.File f : old) f.delete();
            photo = androidx.core.content.FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", new java.io.File(dir, "photo-" + System.currentTimeMillis() + ".jpg"));
            Intent i = new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE).putExtra(android.provider.MediaStore.EXTRA_OUTPUT, photo);
            i.setClipData(ClipData.newRawUri("", photo)); i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(i, 2);
          } else {
            String[] accept = p.getAcceptTypes();
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
            i.setType(accept.length > 0 && accept[0].startsWith("image/") ? "image/*" : "*/*");
            i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            startActivityForResult(i, 1);
          }
        } catch (Exception e) { files = null; return false; }
        return true;
      }
    });
    w.addJavascriptInterface(new Object() {
      @JavascriptInterface public long freeMb() {
        ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo();
        ((ActivityManager) getSystemService(ACTIVITY_SERVICE)).getMemoryInfo(m); return m.availMem >> 20;
      }
      @JavascriptInterface public long diskMb() { return getFilesDir().getUsableSpace() >> 20; }
      @JavascriptInterface public void copy(String s) { ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("AI", s)); }
      @JavascriptInterface public void theme(final boolean dark) {
        runOnUiThread(() -> {
          root.setBackgroundColor(dark ? 0xff000000 : 0xffffffff);
          if (Build.VERSION.SDK_INT >= 30) {
            int light = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(dark ? 0 : light, light);
          } else {
            getWindow().setStatusBarColor(0xff000000); getWindow().setNavigationBarColor(0xff000000);
          }
        });
      }
    }, "Native");
    w.loadUrl("https://appassets.androidplatform.net/assets/index.html" + (getIntent().getBooleanExtra("crashed", false) ? "#crashed" : ""));
  }
  @Override protected void onActivityResult(int q, int r, Intent d) {
    if (files == null) return;
    Uri[] out = null;
    if (r == RESULT_OK) {
      if (q == 2 && photo != null) out = new Uri[]{photo};
      else if (d != null && d.getClipData() != null) {
        out = new Uri[d.getClipData().getItemCount()];
        for (int i = 0; i < out.length; i++) out[i] = d.getClipData().getItemAt(i).getUri();
      } else if (d != null && d.getData() != null) out = new Uri[]{d.getData()};
    }
    files.onReceiveValue(out); files = null;
  }
  @Override public void onTrimMemory(int level) {
    super.onTrimMemory(level);
    if (level == TRIM_MEMORY_RUNNING_CRITICAL && web != null) web.evaluateJavascript("window.stopAll&&stopAll()", null);
  }
  @Override protected void onDestroy() {
    if (web != null) { web.destroy(); web = null; }
    super.onDestroy();
  }
}
