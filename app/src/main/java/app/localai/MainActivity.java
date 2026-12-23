package app.localai;
import android.app.*; import android.os.*; import android.content.*; import android.net.Uri; import android.webkit.*;
import androidx.webkit.WebViewAssetLoader;
public class MainActivity extends Activity {
  private ValueCallback<Uri[]> files;
  private int top;
  private void applyTop(WebView w) { w.evaluateJavascript("document.documentElement.style.setProperty('--top','" + top + "px')", null); }
  @Override public void onCreate(Bundle b) {
    super.onCreate(b);
    final WebView w = new WebView(this);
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
      @Override public void onPageFinished(WebView v, String u) { applyTop(v); }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
    });
    w.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (files != null) files.onReceiveValue(null);
        files = cb;
        try { startActivityForResult(p.createIntent(), 1); } catch (Exception e) { files = null; return false; }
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
    w.loadUrl("https://appassets.androidplatform.net/assets/index.html");
  }
  @Override protected void onActivityResult(int q, int r, Intent d) {
    if (q == 1 && files != null) { files.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r, d)); files = null; }
  }
}
