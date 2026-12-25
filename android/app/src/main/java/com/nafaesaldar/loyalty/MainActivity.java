package com.nafaesaldar.loyalty;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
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
import java.io.BufferedOutputStream;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.UUID;

public class MainActivity extends Activity {
    private static final String APP_HOST = "nafaes-aldaar.ahmedsaket200.workers.dev";
    private static final int FILE_CHOOSER_REQUEST = 4107;
    private static final int CAMERA_PERMISSION_REQUEST = 4108;
    private static final int LEGACY_STORAGE_PERMISSION_REQUEST = 4109;
    private static final int UNKNOWN_SOURCES_PERMISSION_REQUEST = 4110;
    private static final long MAX_REPORT_BYTES = 100L * 1024L * 1024L;
    private static final int MAX_REPORT_CHUNK_BASE64_CHARS = 64 * 1024;

    private WebView webView;
    private volatile String currentPageUrl;
    private ValueCallback<Uri[]> uploadMessage;
    private PermissionRequest pendingCameraPermissionRequest;
    private final Object reportTransferLock = new Object();
    private String activeReportTransferId;
    private File activeReportTransferFile;
    private OutputStream activeReportTransferOutput;
    private String activeReportTransferName;
    private String activeReportTransferMimeType;
    private long activeReportExpectedBytes;
    private long activeReportWrittenBytes;
    private boolean reportStoragePermissionRequestPending;
    private long appUpdateDownloadId = -1L;
    private String appUpdateExpectedSha256;
    private Uri pendingUpdateInstallUri;
    private boolean awaitingUnknownSourcesPermission;
    private boolean updateReceiverRegistered;

    private final BroadcastReceiver appUpdateDownloadReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || !DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) return;
            long completedId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
            if (completedId == appUpdateDownloadId) {
                handleAppUpdateDownloadCompleted(completedId);
            }
        }
    };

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
        registerAppUpdateDownloadReceiver();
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
        String originalUserAgent = settings.getUserAgentString();
        if (originalUserAgent != null && !originalUserAgent.contains("NafaisAlDarNative/")) {
            settings.setUserAgentString(originalUserAgent + " NafaisAlDarNative/2.0");
        }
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

        // Each bridge checks the current HTTPS origin before doing any native work.
        webView.addJavascriptInterface(new NativeDownloadBridge(), "AndroidDownloads");
        webView.addJavascriptInterface(new AndroidAppBridge(), "AndroidApp");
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
        public boolean ensureReportStoragePermission() {
            if (!isTrustedManagerPage()) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ||
                    checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED) {
                return true;
            }

            runOnUiThread(() -> {
                if (!isTrustedManagerPage()) {
                    notifyReportStoragePermissionResult(false);
                    return;
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ||
                        checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED) {
                    notifyReportStoragePermissionResult(true);
                    return;
                }
                if (reportStoragePermissionRequestPending) return;

                reportStoragePermissionRequestPending = true;
                try {
                    requestPermissions(
                            new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE},
                            LEGACY_STORAGE_PERMISSION_REQUEST
                    );
                } catch (Exception exception) {
                    reportStoragePermissionRequestPending = false;
                    notifyReportStoragePermissionResult(false);
                }
            });
            return false;
        }

        @JavascriptInterface
        public String beginReportTransfer(String fileName, String mimeType, long expectedBytes) {
            if (!isTrustedManagerPage() || expectedBytes <= 0 || expectedBytes > MAX_REPORT_BYTES) {
                return "";
            }

            String normalizedMimeType = normalizeReportMimeType(mimeType);
            if (normalizedMimeType == null) return "";
            String extension = reportExtensionForMimeType(normalizedMimeType);
            String safeName = normalizeReportFileName(fileName, extension);

            synchronized (reportTransferLock) {
                // Do not replace a report transfer that is already in progress.
                if (activeReportTransferId != null) return "";
                try {
                    File transferFile = File.createTempFile("nafaes-report-", ".part", getCacheDir());
                    OutputStream output = new BufferedOutputStream(new FileOutputStream(transferFile));
                    activeReportTransferId = UUID.randomUUID().toString();
                    activeReportTransferFile = transferFile;
                    activeReportTransferOutput = output;
                    activeReportTransferName = safeName;
                    activeReportTransferMimeType = normalizedMimeType;
                    activeReportExpectedBytes = expectedBytes;
                    activeReportWrittenBytes = 0L;
                    return activeReportTransferId;
                } catch (IOException exception) {
                    clearActiveReportTransferLocked(true);
                    return "";
                }
            }
        }

        @JavascriptInterface
        public boolean appendReportTransferChunk(String transferId, String base64Chunk) {
            if (!isTrustedManagerPage() || transferId == null || base64Chunk == null ||
                    base64Chunk.isEmpty() || base64Chunk.length() > MAX_REPORT_CHUNK_BASE64_CHARS) {
                return false;
            }

            synchronized (reportTransferLock) {
                if (!transferId.equals(activeReportTransferId) || activeReportTransferOutput == null) {
                    return false;
                }
                try {
                    byte[] chunk = Base64.decode(base64Chunk, Base64.NO_WRAP);
                    if (chunk.length == 0 || activeReportWrittenBytes + chunk.length > activeReportExpectedBytes) {
                        return false;
                    }
                    activeReportTransferOutput.write(chunk);
                    activeReportWrittenBytes += chunk.length;
                    return true;
                } catch (IllegalArgumentException | IOException exception) {
                    return false;
                }
            }
        }

        @JavascriptInterface
        public boolean finishReportTransfer(String transferId) {
            if (!isTrustedManagerPage() || transferId == null) return false;

            File completedFile;
            String fileName;
            String mimeType;
            synchronized (reportTransferLock) {
                if (!transferId.equals(activeReportTransferId) || activeReportTransferOutput == null ||
                        activeReportWrittenBytes != activeReportExpectedBytes) {
                    clearActiveReportTransferLocked(true);
                    return false;
                }
                try {
                    activeReportTransferOutput.flush();
                    activeReportTransferOutput.close();
                } catch (IOException exception) {
                    clearActiveReportTransferLocked(true);
                    return false;
                }

                completedFile = activeReportTransferFile;
                fileName = activeReportTransferName;
                mimeType = activeReportTransferMimeType;
                clearActiveReportTransferLocked(false);

                // Keep the transfer lock until Downloads has committed the file.
                // A second report cannot overlap the final publish operation.
                return saveReportFileToDownloads(completedFile, fileName, mimeType);
            }
        }

        @JavascriptInterface
        public void cancelReportTransfer(String transferId) {
            if (transferId == null) return;
            synchronized (reportTransferLock) {
                if (transferId.equals(activeReportTransferId)) {
                    clearActiveReportTransferLocked(true);
                }
            }
        }
    }

    private final class AndroidAppBridge {
        @JavascriptInterface
        public int getInstalledVersionCode() {
            return isTrustedAppUrl(currentPageUrl) ? BuildConfig.VERSION_CODE : 0;
        }

        @JavascriptInterface
        public String getInstalledVersionName() {
            return isTrustedAppUrl(currentPageUrl) ? BuildConfig.VERSION_NAME : "";
        }

        @JavascriptInterface
        public boolean downloadAndInstall(String expectedSha256, String versionName) {
            if (!isTrustedAppUrl(currentPageUrl) || expectedSha256 == null ||
                    !expectedSha256.matches("(?i)^[a-f0-9]{64}$")) {
                return false;
            }
            String safeVersion = versionName == null ? "new" : versionName.replaceAll("[^A-Za-z0-9._-]", "");
            if (safeVersion.isEmpty()) safeVersion = "new";
            if (safeVersion.length() > 40) safeVersion = safeVersion.substring(0, 40);
            final String expected = expectedSha256.toLowerCase(Locale.ROOT);
            final String finalVersion = safeVersion;
            runOnUiThread(() -> enqueueAppUpdateDownload(expected, finalVersion));
            return true;
        }
    }

    private void registerAppUpdateDownloadReceiver() {
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // DownloadManager broadcasts from its privileged provider process, not the app UID.
            // This receiver is safe to export because it checks the active download ID, status,
            // and the release SHA-256 before passing anything to the package installer.
            registerReceiver(appUpdateDownloadReceiver, filter, Context.RECEIVER_EXPORTED);
        } else {
            registerReceiver(appUpdateDownloadReceiver, filter);
        }
        updateReceiverRegistered = true;
    }

    private void enqueueAppUpdateDownload(String expectedSha256, String versionName) {
        if (!isTrustedAppUrl(currentPageUrl)) return;
        DownloadManager downloadManager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        if (downloadManager == null) {
            Toast.makeText(this, "خدمة التنزيل غير متاحة.", Toast.LENGTH_LONG).show();
            return;
        }

        if (appUpdateDownloadId != -1L) {
            downloadManager.remove(appUpdateDownloadId);
            appUpdateDownloadId = -1L;
        }

        try {
            Uri downloadUri = new Uri.Builder()
                    .scheme("https")
                    .authority(APP_HOST)
                    .appendPath("api")
                    .appendPath("app-update")
                    .appendPath("download")
                    .build();
            String fileName = "nafaes-aldaar-update-" + versionName + ".apk";
            DownloadManager.Request request = new DownloadManager.Request(downloadUri);
            request.setTitle("تحديث نفائس الدار");
            request.setDescription("تنزيل الإصدار " + versionName);
            request.setMimeType("application/vnd.android.package-archive");
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(false);
            request.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, fileName);

            String userAgent = webView != null ? webView.getSettings().getUserAgentString() : null;
            if (userAgent != null) request.addRequestHeader("User-Agent", userAgent);

            appUpdateExpectedSha256 = expectedSha256;
            appUpdateDownloadId = downloadManager.enqueue(request);
            Toast.makeText(this, "بدأ تنزيل تحديث نفائس الدار.", Toast.LENGTH_LONG).show();
        } catch (Exception exception) {
            appUpdateDownloadId = -1L;
            appUpdateExpectedSha256 = null;
            Toast.makeText(this, "تعذر بدء تنزيل التحديث.", Toast.LENGTH_LONG).show();
        }
    }

    private void handleAppUpdateDownloadCompleted(long downloadId) {
        DownloadManager downloadManager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        if (downloadManager == null) return;
        try (Cursor cursor = downloadManager.query(new DownloadManager.Query().setFilterById(downloadId))) {
            if (cursor == null || !cursor.moveToFirst()) {
                Toast.makeText(this, "تعذر العثور على ملف التحديث.", Toast.LENGTH_LONG).show();
                return;
            }
            int statusColumn = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
            int status = statusColumn >= 0 ? cursor.getInt(statusColumn) : DownloadManager.STATUS_FAILED;
            if (status != DownloadManager.STATUS_SUCCESSFUL) {
                Toast.makeText(this, "فشل تنزيل التحديث. تحقق من اتصال الإنترنت.", Toast.LENGTH_LONG).show();
                appUpdateDownloadId = -1L;
                appUpdateExpectedSha256 = null;
                return;
            }
        } catch (Exception exception) {
            Toast.makeText(this, "تعذر التحقق من اكتمال تنزيل التحديث.", Toast.LENGTH_LONG).show();
            return;
        }

        Uri downloadedUri = downloadManager.getUriForDownloadedFile(downloadId);
        String expected = appUpdateExpectedSha256;
        appUpdateDownloadId = -1L;
        appUpdateExpectedSha256 = null;
        if (downloadedUri == null || expected == null || !matchesSha256(downloadedUri, expected)) {
            downloadManager.remove(downloadId);
            Toast.makeText(this, "تم رفض ملف التحديث لأن التحقق الأمني لم ينجح.", Toast.LENGTH_LONG).show();
            return;
        }

        pendingUpdateInstallUri = downloadedUri;
        launchAppUpdateInstaller();
    }

    private boolean matchesSha256(Uri uri, String expectedSha256) {
        try (InputStream input = getContentResolver().openInputStream(uri)) {
            if (input == null) return false;
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[8192];
            int read;
            while ((read = input.read(buffer)) != -1) digest.update(buffer, 0, read);
            StringBuilder actual = new StringBuilder(64);
            for (byte value : digest.digest()) actual.append(String.format(Locale.ROOT, "%02x", value & 0xff));
            return MessageDigest.isEqual(
                    actual.toString().getBytes(java.nio.charset.StandardCharsets.US_ASCII),
                    expectedSha256.toLowerCase(Locale.ROOT).getBytes(java.nio.charset.StandardCharsets.US_ASCII)
            );
        } catch (Exception exception) {
            return false;
        }
    }

    private void launchAppUpdateInstaller() {
        if (pendingUpdateInstallUri == null || isFinishing()) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                !getPackageManager().canRequestPackageInstalls()) {
            try {
                awaitingUnknownSourcesPermission = true;
                Intent settingsIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())
                );
                startActivityForResult(settingsIntent, UNKNOWN_SOURCES_PERMISSION_REQUEST);
                Toast.makeText(this, "اسمح للتطبيق بتثبيت التحديث، ثم عد إلى نفائس الدار.", Toast.LENGTH_LONG).show();
            } catch (Exception exception) {
                awaitingUnknownSourcesPermission = false;
                Toast.makeText(this, "تعذر فتح إعداد السماح بتثبيت التحديثات.", Toast.LENGTH_LONG).show();
            }
            return;
        }

        try {
            Intent installIntent = new Intent(Intent.ACTION_INSTALL_PACKAGE);
            installIntent.setDataAndType(
                    pendingUpdateInstallUri,
                    "application/vnd.android.package-archive"
            );
            installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(installIntent);
            pendingUpdateInstallUri = null;
            awaitingUnknownSourcesPermission = false;
        } catch (ActivityNotFoundException | SecurityException exception) {
            Toast.makeText(this, "تعذر فتح مثبت تطبيقات Android.", Toast.LENGTH_LONG).show();
        }
    }

    private String normalizeReportMimeType(String mimeType) {
        if (mimeType == null) return null;
        String value = mimeType.split(";")[0].trim().toLowerCase(Locale.ROOT);
        if ("text/csv".equals(value) ||
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".equals(value) ||
                "application/pdf".equals(value)) {
            return value;
        }
        return null;
    }

    private String reportExtensionForMimeType(String mimeType) {
        if ("application/pdf".equals(mimeType)) return ".pdf";
        if ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".equals(mimeType)) return ".xlsx";
        return ".csv";
    }

    private String normalizeReportFileName(String fileName, String extension) {
        String safeName = fileName == null ? "nafaes-report" :
                fileName.replaceAll("[^A-Za-z0-9._-]", "_");
        if (safeName.isEmpty()) safeName = "nafaes-report";
        if (!safeName.toLowerCase(Locale.ROOT).endsWith(extension)) {
            int dot = safeName.lastIndexOf('.');
            if (dot > 0) safeName = safeName.substring(0, dot);
            safeName += extension;
        }
        return safeName;
    }

    private void clearActiveReportTransferLocked(boolean deleteFile) {
        try {
            if (activeReportTransferOutput != null) activeReportTransferOutput.close();
        } catch (IOException ignored) {
            // Cleanup continues even when a partially written report cannot be closed.
        }
        File transferFile = activeReportTransferFile;
        activeReportTransferId = null;
        activeReportTransferFile = null;
        activeReportTransferOutput = null;
        activeReportTransferName = null;
        activeReportTransferMimeType = null;
        activeReportExpectedBytes = 0L;
        activeReportWrittenBytes = 0L;
        if (deleteFile && transferFile != null) transferFile.delete();
    }

    private void notifyReportStoragePermissionResult(boolean granted) {
        if (webView == null || !isTrustedManagerPage()) return;
        String result = granted ? "true" : "false";
        webView.evaluateJavascript(
                "(function(){var callback=window.__nafaesReportStoragePermissionResult;" +
                        "if(typeof callback==='function')callback(" + result + ");})();",
                null
        );
    }

    private boolean saveReportFileToDownloads(File sourceFile, String fileName, String mimeType) {
        if (sourceFile == null) return false;
        if (!sourceFile.isFile() || !sourceFile.canRead()) {
            sourceFile.delete();
            return false;
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
                checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            sourceFile.delete();
            runOnUiThread(() -> Toast.makeText(
                    this,
                    "يلزم السماح بالوصول إلى مساحة التخزين لحفظ التقرير.",
                    Toast.LENGTH_LONG
            ).show());
            return false;
        }

        boolean saved = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? writeReportWithMediaStore(sourceFile, fileName, mimeType)
                : writeLegacyReportFile(sourceFile, fileName, mimeType);
        sourceFile.delete();
        String message = saved
                ? "تم حفظ التقرير في مجلد التنزيلات."
                : "تعذر حفظ التقرير في مجلد التنزيلات. تحقق من مساحة التخزين ثم أعد المحاولة.";
        runOnUiThread(() -> Toast.makeText(this, message, Toast.LENGTH_LONG).show());
        return saved;
    }

    private boolean writeReportWithMediaStore(File sourceFile, String fileName, String mimeType) {
        Uri reportUri = null;
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
            values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            values.put(MediaStore.Downloads.IS_PENDING, 1);

            reportUri = getContentResolver().insert(
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    values
            );
            if (reportUri == null) throw new IOException("Could not create the download file.");

            try (InputStream input = new FileInputStream(sourceFile);
                 OutputStream output = getContentResolver().openOutputStream(reportUri, "w")) {
                if (output == null) throw new IOException("Could not open the download file.");
                copyReportStream(input, output);
            }

            values.clear();
            values.put(MediaStore.Downloads.IS_PENDING, 0);
            if (getContentResolver().update(reportUri, values, null, null) <= 0) {
                throw new IOException("Could not publish the download file.");
            }
            showReportOpenShareDialog(reportUri, mimeType, fileName);
            return true;
        } catch (Exception exception) {
            if (reportUri != null) getContentResolver().delete(reportUri, null, null);
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    private boolean writeLegacyReportFile(File sourceFile, String fileName, String mimeType) {
        try {
            File directory = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            if (!directory.exists() && !directory.mkdirs()) {
                throw new IOException("Could not create the Downloads directory.");
            }
            File destination = new File(directory, fileName);
            try (InputStream input = new FileInputStream(sourceFile);
                 OutputStream output = new FileOutputStream(destination)) {
                copyReportStream(input, output);
            }
            MediaScannerConnection.scanFile(
                    this,
                    new String[]{destination.getAbsolutePath()},
                    new String[]{mimeType},
                    (paths, uris) -> {
                        if (uris != null && uris.length > 0 && uris[0] != null) {
                            showReportOpenShareDialog(uris[0], mimeType, fileName);
                        } else {
                            runOnUiThread(() -> Toast.makeText(
                                    this,
                                    "تم حفظ التقرير في مجلد التنزيلات. يمكنك فتحه من تطبيق الملفات.",
                                    Toast.LENGTH_LONG
                            ).show());
                        }
                    }
            );
            return true;
        } catch (Exception exception) {
            return false;
        }
    }

    private void showReportOpenShareDialog(Uri reportUri, String mimeType, String fileName) {
        if (reportUri == null) return;
        runOnUiThread(() -> new AlertDialog.Builder(this)
                .setTitle("تم حفظ التقرير")
                .setMessage(fileName + "\nتم حفظ الملف في مجلد التنزيلات. هل تريد فتحه أو مشاركته؟")
                .setPositiveButton("فتح", (dialog, which) -> openSavedReport(reportUri, mimeType))
                .setNeutralButton("مشاركة", (dialog, which) -> shareSavedReport(reportUri, mimeType))
                .setNegativeButton("لاحقاً", (dialog, which) -> { })
                .show());
    }

    private void openSavedReport(Uri reportUri, String mimeType) {
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(reportUri, mimeType);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException | SecurityException exception) {
            Toast.makeText(
                    this,
                    "تم حفظ الملف، لكن لا يوجد تطبيق قادر على فتح هذا النوع من التقارير. يمكنك فتحه من مجلد التنزيلات أو مشاركته.",
                    Toast.LENGTH_LONG
            ).show();
        }
    }

    private void shareSavedReport(Uri reportUri, String mimeType) {
        Intent intent = new Intent(Intent.ACTION_SEND);
        intent.setType(mimeType);
        intent.putExtra(Intent.EXTRA_STREAM, reportUri);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivity(Intent.createChooser(intent, "مشاركة التقرير"));
        } catch (ActivityNotFoundException | SecurityException exception) {
            Toast.makeText(this, "تم حفظ الملف، لكن تعذرت مشاركته من هذا الجهاز.", Toast.LENGTH_LONG).show();
        }
    }

    private void copyReportStream(InputStream input, OutputStream output) throws IOException {
        byte[] buffer = new byte[16 * 1024];
        int read;
        while ((read = input.read(buffer)) != -1) output.write(buffer, 0, read);
        output.flush();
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
        if (requestCode == UNKNOWN_SOURCES_PERMISSION_REQUEST) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                    getPackageManager().canRequestPackageInstalls()) {
                launchAppUpdateInstaller();
            } else {
                awaitingUnknownSourcesPermission = false;
                Toast.makeText(this, "لم يتم السماح بتثبيت التحديث.", Toast.LENGTH_LONG).show();
            }
            return;
        }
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
            reportStoragePermissionRequestPending = false;
            boolean granted = grantResults.length > 0
                    && grantResults[0] == PackageManager.PERMISSION_GRANTED
                    && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
            notifyReportStoragePermissionResult(granted);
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
        if (webView != null) webView.onResume();
        if (awaitingUnknownSourcesPermission && pendingUpdateInstallUri != null &&
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                getPackageManager().canRequestPackageInstalls()) {
            launchAppUpdateInstaller();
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
        synchronized (reportTransferLock) {
            clearActiveReportTransferLocked(true);
        }
        currentPageUrl = null;
        if (updateReceiverRegistered) {
            try {
                unregisterReceiver(appUpdateDownloadReceiver);
            } catch (IllegalArgumentException ignored) {}
            updateReceiverRegistered = false;
        }
        pendingUpdateInstallUri = null;
        appUpdateExpectedSha256 = null;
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
