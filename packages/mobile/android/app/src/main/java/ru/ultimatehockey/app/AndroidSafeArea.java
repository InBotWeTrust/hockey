package ru.ultimatehockey.app;

import android.webkit.WebView;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.WebViewListener;

/** Feed only the part of the status bar or cutout overlapping the WebView to CSS. */
final class AndroidSafeArea extends WebViewListener {
    private int lastTop = -1;
    private final int[] location = new int[2];

    void attach(WebView view) {
        view.addOnLayoutChangeListener((v, l, t, r, b, oldL, oldT, oldR, oldB) -> update(view));
        ViewCompat.setOnApplyWindowInsetsListener(view, (v, insets) -> {
            v.post(() -> update(view));
            return ViewCompat.onApplyWindowInsets(v, insets);
        });
        ViewCompat.requestApplyInsets(view);
    }

    @Override
    public void onPageLoaded(WebView view) {
        lastTop = -1;
        update(view);
    }

    static int cssOverlap(int top, int viewTop, float density) {
        return (int) Math.ceil(Math.max(0, top - viewTop) / density);
    }

    private void update(WebView view) {
        WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(view);
        if (insets == null) return;
        int top = insets.getInsets(WindowInsetsCompat.Type.statusBars()
            | WindowInsetsCompat.Type.displayCutout()).top;
        view.getLocationInWindow(location);
        int cssTop = cssOverlap(top, location[1], view.getResources().getDisplayMetrics().density);
        if (cssTop == lastTop) return;
        lastTop = cssTop;
        view.evaluateJavascript("document.documentElement?.style.setProperty('--android-safe-top','"
            + cssTop + "px')", null);
    }
}
