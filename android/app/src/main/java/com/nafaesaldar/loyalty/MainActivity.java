package com.nafaesaldar.loyalty;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.SslErrorHandler;
import android.net.http.SslError;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Locale;

public class MainActivity extends Activity {
    private static final String APP_HOST = "nafaes-aldaar.ahmedsaket200.workers.dev";
    private static final int FILE_CHOOSER_REQUEST = 4107;
    private static final int CAMERA_PERMISSION_REQUEST = 4108;
    private static final int LEGACY_STORAGE_PERMISSION_REQUEST = 4109;
    private static final int MAX_REPORT_BYTES = 10 * 1024 * 1024;

    private WebView webView;
    private volatile String currentPageUrl;
    private ValueCallback<Uri[]> uploadMessage;
    private PermissionRequest pendingCameraPermissionRequest;
    private byte[] pendingLegacyReportBytes;
    private String pendingLegacyReportName;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureSystemBars();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(245, 241, 233));
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(245, 241, 233));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        setContentView(root);
        applySafeAreaInsets(root);

        configureWebView();
        webView.loadUrl(getString(R.string.app_start_url));
    }

    private void configureSystemBars() {
        Window window = getWindow();
        window.setStatusBarColor(Color.rgb(245, 241, 233));
        window.setNavigationBarColor(Color.rgb(245, 241, 233));
        window.setBackgroundDrawableResource(android.R.color.white);

        int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        window.getDecorView().setSystemUiVisibility(flags);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
            window.setStatusBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false);
        }
    }

    private void applySafeAreaInsets(View root) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets bars =
                        insets.getInsets(android.view.WindowInsets.Type.systemBars());
                if (webView != null) {
                    webView.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                }
                return insets;
            });
            root.requestApplyInsets();
        } else {
            root.setFitsSystemWindows(true);
        }
    }

    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleNavigation(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleNavigation(Uri.parse(url));
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                // Never bypass certificate errors for the production website.
                handler.cancel();
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                currentPageUrl = url;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                currentPageUrl = url;
                // The website already runs as an installed app inside this APK.
                view.evaluateJavascript(
                        "(function(){var b=document.getElementById('pwa-install-button');if(b)b.hidden=true;})();",
                        null
                );
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    if (!isTrustedAppOrigin(request.getOrigin())) {
                        request.deny();
                        return;
                    }

                    boolean requestsVideoCapture = false;
                    for (String resource : request.getResources()) {
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                            requestsVideoCapture = true;
                            break;
                        }
                    }
                    if (!requestsVideoCapture) {
                        request.deny();
                        return;
                    }

                    if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                        if (pendingCameraPermissionRequest != null) {
                            pendingCameraPermissionRequest.deny();
                        }
                        pendingCameraPermissionRequest = request;
                        requestPermissions(
                                new String[]{Manifest.permission.CAMERA},
                                CAMERA_PERMISSION_REQUEST
                        );
                        return;
                    }

                    request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                });
            }

            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (uploadMessage != null) {
                    uploadMessage.onReceiveValue(null);
                }
                uploadMessage = filePathCallback;
                try {
                    Intent chooserIntent = fileChooserParams.createIntent();
                    startActivityForResult(chooserIntent, FILE_CHOOSER_REQUEST);
                    return true;
                } catch (ActivityNotFoundException | SecurityException exception) {
                    uploadMessage = null;
                    Toast.makeText(MainActivity.this,
                            "تعذر فتح مستعرض الملفات على هذا الجهاز.",
                            Toast.LENGTH_LONG).show();
                    return false;
                }
            }
        });

        // The bridge is used only by the manager page to save generated CSV reports.
        webView.addJavascriptInterface(new NativeDownloadBridge(), "AndroidDownloads");
        webView.setDownloadListener(createDownloadListener());
    }

    private boolean isTrustedAppOrigin(Uri origin) {
        return origin != null
                && "https".equalsIgnoreCase(origin.getScheme())
                && APP_HOST.equalsIgnoreCase(origin.getHost());
    }

    private boolean isTrustedAppUrl(String value) {
        if (value == null) return false;
        return isTrustedAppOrigin(Uri.parse(value));
    }

    private boolean isTrustedManagerPage() {
        String current = currentPageUrl;
        return isTrustedAppUrl(current) && "/manager".equals(Uri.parse(current).getPath());
    }

    private final class NativeDownloadBridge {
        @JavascriptInterface
        public boolean saveBase64File(String dataUrl, String fileName, String mimeType) {
            if (!isTrustedManagerPage() || dataUrl == null || dataUrl.length() > 14_000_000) {
                return false;
            }

            int separator = dataUrl.indexOf(',');
            if (separator <= 0) return false;
            String metadata = dataUrl.substring(0, separator).toLowerCase(Locale.ROOT);
            if (!metadata.startsWith("data:text/csv") || !metadata.contains(";base64")) {
                return false;
            }

            try {
                byte[] bytes = Base64.decode(dataUrl.substring(separator + 1), Base64.DEFAULT);
                if (bytes.length == 0 || bytes.length > MAX_REPORT_BYTES) return false;

                String safeName = fileName == null ? "nafaes-report.csv"
                        : fileName.replaceAll("[^A-Za-z0-9._-]", "_");
                if (safeName.isEmpty()) safeName = "nafaes-report.csv";
                if (!safeName.toLowerCase(Locale.ROOT).endsWith(".csv")) safeName += ".csv";

                final String finalName = safeName;
                runOnUiThread(() -> saveReportToDownloads(bytes, finalName));
                return true;
            } catch (IllegalArgumentException exception) {
                return false;
            }
        }
    }

    private void saveReportToDownloads(byte[] bytes, String fileName) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            saveReportWithMediaStore(bytes, fileName);
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED) {
            pendingLegacyReportBytes = bytes;
            pendingLegacyReportName = fileName;
            requestPermissions(
                    new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE},
                    LEGACY_STORAGE_PERMISSION_REQUEST
            );
            return;
        }

        writeLegacyReport(bytes, fileName);
    }

    private void saveReportWithMediaStore(byte[] bytes, String fileName) {
        Uri reportUri = null;
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
            values.put(MediaStore.Downloads.MIME_TYPE, "text/csv");
            values.put(MediaStore.Downloads.IS_PENDING, 1);

            reportUri = getContentResolver().insert(
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    values
            );
            if (reportUri == null) throw new IOException("Could not create the download file.");

            try (OutputStream output = getContentResolver().openOutputStream(reportUri)) {
                if (output == null) throw new IOException("Could not open the download file.");
                output.write(bytes);
                output.flush();
            }

            values.clear();
            values.put(MediaStore.Downloads.IS_PENDING, 0);
            getContentResolver().update(reportUri, values, null, null);
            Toast.makeText(this, "تم حفظ التقرير في مجلد التنزيلات.", Toast.LENGTH_LONG).show();
        } catch (Exception exception) {
            if (reportUri != null) getContentResolver().delete(reportUri, null, null);
            Toast.makeText(this, "تعذر حفظ التقرير في مجلد التنزيلات.", Toast.LENGTH_LONG).show();
        }
    }

    @SuppressWarnings("deprecation")
    private void writeLegacyReport(byte[] bytes, String fileName) {
        try {
            File directory = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            if (!directory.exists() && !directory.mkdirs()) {
                throw new IOException("Could not create the Downloads directory.");
            }
            File destination = new File(directory, fileName);
            try (FileOutputStream output = new FileOutputStream(destination)) {
                output.write(bytes);
                output.flush();
            }
            MediaScannerConnection.scanFile(
                    this,
                    new String[]{destination.getAbsolutePath()},
                    new String[]{"text/csv"},
                    null
            );
            Toast.makeText(this, "تم حفظ التقرير في مجلد التنزيلات.", Toast.LENGTH_LONG).show();
        } catch (Exception exception) {
            Toast.makeText(this, "تعذر حفظ التقرير في مجلد التنزيلات.", Toast.LENGTH_LONG).show();
        }
    }

    private boolean handleNavigation(Uri uri) {
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (scheme == null) {
            return true;
        }

        if ("https".equalsIgnoreCase(scheme) && APP_HOST.equalsIgnoreCase(host)) {
            return false;
        }

        if ("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme)
                || "tel".equalsIgnoreCase(scheme)
                || "mailto".equalsIgnoreCase(scheme)
                || "sms".equalsIgnoreCase(scheme)) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (ActivityNotFoundException | SecurityException exception) {
                Toast.makeText(this, "لا يوجد تطبيق مناسب لفتح هذا الرابط.", Toast.LENGTH_SHORT).show();
            }
        }
        // Unknown schemes are blocked instead of being handed to arbitrary apps.
        return true;
    }

    private DownloadListener createDownloadListener() {
        return (url, userAgent, contentDisposition, mimeType, contentLength) -> {
            try {
                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                request.setTitle(URLUtil.guessFileName(url, contentDisposition, mimeType));
                request.setDescription("تنزيل ملف من نفائس الدار");
                request.setNotificationVisibility(
                        DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                );
                request.setAllowedOverMetered(true);
                request.setAllowedOverRoaming(false);
                request.setDestinationInExternalPublicDir(
                        Environment.DIRECTORY_DOWNLOADS,
                        URLUtil.guessFileName(url, contentDisposition, mimeType)
                );

                String cookie = CookieManager.getInstance().getCookie(url);
                if (cookie != null) {
                    request.addRequestHeader("Cookie", cookie);
                }
                if (userAgent != null) {
                    request.addRequestHeader("User-Agent", userAgent);
                }
                if (mimeType != null) {
                    request.setMimeType(mimeType);
                }

                DownloadManager manager =
                        (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                if (manager != null) {
                    manager.enqueue(request);
                    Toast.makeText(this, "بدأ تنزيل الملف.", Toast.LENGTH_SHORT).show();
                } else {
                    Toast.makeText(this, "خدمة التنزيل غير متاحة.", Toast.LENGTH_LONG).show();
                }
            } catch (Exception exception) {
                Toast.makeText(this, "تعذر تنزيل الملف.", Toast.LENGTH_LONG).show();
            }
        };
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST) {
            if (uploadMessage != null) {
                Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                uploadMessage.onReceiveValue(results);
                uploadMessage = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode,
            String[] permissions,
            int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);

        if (requestCode == CAMERA_PERMISSION_REQUEST) {
            PermissionRequest pending = pendingCameraPermissionRequest;
            pendingCameraPermissionRequest = null;
            boolean granted = grantResults.length > 0
                    && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (pending != null) {
                if (granted && isTrustedAppOrigin(pending.getOrigin())) {
                    pending.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                } else {
                    pending.deny();
                    Toast.makeText(this, "يلزم السماح باستخدام الكاميرا لمسح رمز QR.", Toast.LENGTH_LONG).show();
                }
            }
            return;
        }

        if (requestCode == LEGACY_STORAGE_PERMISSION_REQUEST) {
            byte[] bytes = pendingLegacyReportBytes;
            String fileName = pendingLegacyReportName;
            pendingLegacyReportBytes = null;
            pendingLegacyReportName = null;
            boolean granted = grantResults.length > 0
                    && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (granted && bytes != null && fileName != null) {
                writeLegacyReport(bytes, fileName);
            } else {
                Toast.makeText(this, "لم يتم منح إذن حفظ التقرير.", Toast.LENGTH_LONG).show();
            }
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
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
    protected void onDestroy() {
        if (pendingCameraPermissionRequest != null) {
            pendingCameraPermissionRequest.deny();
            pendingCameraPermissionRequest = null;
        }
        pendingLegacyReportBytes = null;
        pendingLegacyReportName = null;
        currentPageUrl = null;
        if (uploadMessage != null) {
            uploadMessage.onReceiveValue(null);
            uploadMessage = null;
        }
        if (webView != null) {
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.setWebViewClient(null);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
