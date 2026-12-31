package org.techji.gesus

import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.Gravity
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.*
import android.widget.FrameLayout
import android.widget.Button
import android.widget.Toast
import android.window.OnBackInvokedDispatcher
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.Executors

class PrivateActivity : MainActivity()

open class MainActivity : Activity() {
    private val privateMode = this is PrivateActivity
    private val host get() = application as GesusApplication
    private var lastDark = false
    private var barsDark: Boolean? = null
    @Volatile private var awaitingOverview = false
    private lateinit var root: FrameLayout
    private lateinit var shell: WebView
    private var shellFailed = false
    private val pages = mutableMapOf<Int, PageView>()
    private var active = 0
    private val pool = Executors.newFixedThreadPool(4)
    private val campus = CampusClient()
    private lateinit var files: Documents

    @SuppressLint("SetJavaScriptEnabled")
    private fun <T : WebView> configure(view: T) = view.apply {
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
            if (privateMode) cacheMode = WebSettings.LOAD_NO_CACHE
        }
        if (privateMode) {
            isSaveEnabled = false
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        }
        webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>,
                                           params: FileChooserParams): Boolean {
                if (!privateMode) return files.choose(callback, params)
                Toast.makeText(this@MainActivity, R.string.private_files, Toast.LENGTH_SHORT).show()
                return false
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(if (privateMode) null else savedInstanceState)
        if (privateMode) {
            if (!host.isolated) {
                Toast.makeText(this, R.string.private_failed, Toast.LENGTH_LONG).show()
                finish()
                return
            }
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
        awaitingOverview = intent.getBooleanExtra("overview", false)
        root = FrameLayout(this)
        files = Documents(this, pool)
        files.completed = { emit("download", it) }
        setContentView(root)
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
            root.setOnApplyWindowInsetsListener { view, insets ->
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or
                    WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
        }
        lastDark = systemDark()
        applyBars(lastDark)
        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) {
                back()
            }
        }
        shell = configure(PageView(this))
        shell.setBackgroundColor(surfaceColor(lastDark))
        root.addView(shell)
        // This view accepts only bundled resources. Reject every navigation,
        // including subframes. Ordinary pages are always distinct WebViews.
        shell.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String) {
                view.postDelayed({
                    if (!shellFailed && !isDestroyed) {
                        view.evaluateJavascript("document.documentElement.hasAttribute('data-ready')") { ready ->
                            if (ready == "false" && !isDestroyed && !shellFailed)
                                showRetry(R.string.update_webview)
                        }
                    }
                }, 10_000)
            }
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                // The OS may reclaim a renderer used by several WebViews at once.
                shellFailed = true
                campus.consent = false
                pages.keys.toList().forEach(::dispose)
                root.removeView(view)
                view.destroy()
                showRetry(R.string.retry_webview)
                return true
            }
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                val uri = request.url
                val file = uri.path.orEmpty().removePrefix("/")
                val type = when (file.substringAfterLast('.')) {
                    "html" -> "text/html"
                    "js" -> "application/javascript"
                    "css" -> "text/css"
                    "svg" -> "image/svg+xml"
                    else -> null
                }
                if (uri.scheme == "https" && uri.authority == "gesus.invalid" &&
                    file.matches(Regex("(assets/)?[a-zA-Z0-9_.-]+[.][a-z]+")) && type != null &&
                    (!request.isForMainFrame || file == "index.html")) {
                    val stream = runCatching { assets.open(file) }.getOrNull()
                    if (stream != null) return WebResourceResponse(type, "UTF-8", stream)
                }
                return WebResourceResponse("text/plain", "UTF-8", 403, "Blocked",
                    emptyMap(), ByteArrayInputStream(ByteArray(0)))
            }
        }
        shell.addJavascriptInterface(Bridge(), "Gesus")
        shell.loadUrl(Policy.SHELL + "/index.html")
    }

    private fun showRetry(label: Int) {
        root.addView(Button(this).apply {
            setText(label)
            setOnClickListener { recreate() }
        }, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
    }

    private fun back() {
        if (shellFailed) return finish()
        shell.evaluateJavascript("window.phoneBack?.()") {
            if (it != "true") {
                if (privateMode) switchWindow(false) else moveTaskToBack(true)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // Hide the previous site before bringing this window forward. The
        // shell acknowledges after its own overview has been mounted.
        awaitingOverview = intent.getBooleanExtra("overview", false)
        if (awaitingOverview) pages.values.forEach { it.visibility = View.INVISIBLE }
        emit("overview", JSONObject().put("open", awaitingOverview))
    }

    private fun switchWindow(toPrivate: Boolean, overview: Boolean = false) {
        if (privateMode == toPrivate || isFinishing) return
        if (toPrivate && Build.VERSION.SDK_INT < 28) {
            Toast.makeText(this, R.string.private_unavailable, Toast.LENGTH_LONG).show()
            return
        }
        val destination = if (toPrivate) PrivateActivity::class.java else MainActivity::class.java
        // Preserve both live windows without passing URLs, cookies or form data.
        startActivity(Intent(this, destination).putExtra("overview", overview).addFlags(
            Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or Intent.FLAG_ACTIVITY_SINGLE_TOP
        ))
    }
    // API 33+ uses the platform dispatcher registered in onCreate.
    @SuppressLint("GestureBackNavigation")
    @Deprecated("Android 12 and older")
    override fun onBackPressed() = back()

    private fun emit(event: String, data: JSONObject) {
        if (!isDestroyed && !shellFailed) shell.evaluateJavascript("window.phoneEvent?.('$event',$data)", null)
    }

    private fun createPage(id: Int, mySjtu: Boolean): PageView = configure(PageView(this) { action ->
        if (active == id && pages[id]?.isShown == true) {
            emit("gesture", JSONObject().put("id", id).put("action", action))
        }
    }).apply {
        visibility = View.INVISIBLE
        settings.apply {
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
        }
        val login = MySjtuLogin(this@MainActivity, this, mySjtu) {
            !privateMode && active == id && pages[id] === this && isShown && hasWindowFocus()
        }
        webViewClient = object : WebViewClient() {
            private fun report(view: WebView, event: String, url: String?) {
                if (pages[id] != view || url == null || Policy.site(url) == null) return
                emit("page", JSONObject().put("id", id).put("event", event)
                    .put("url", url).put("title", view.title.orEmpty().take(400))
                    .put("back", view.canGoBack()).put("forward", view.canGoForward()))
            }
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                if (uri.scheme.equals("jaccount", ignoreCase = true)) {
                    if (request.isForMainFrame && request.hasGesture()) login.open(uri.toString())
                    return true
                }
                return Policy.site(request.url.toString()) == null
            }
            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                committed = null
                report(view, "start", url)
            }
            override fun onPageCommitVisible(view: WebView, url: String) {
                committed = url.takeIf { !privateMode && Policy.allowPreview(it) }
            }
            override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
                if (url != committed) committed = null
                report(view, "history", url)
            }
            override fun onPageFinished(view: WebView, url: String) {
                if (view.url == url) {
                    report(view, "finish", url)
                    if (campus.consent) login.finished(url)
                }
            }
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (pages[id] == view) {
                    dispose(id)
                    emit("crash", JSONObject().put("id", id))
                }
                return true
            }
        }
        setDownloadListener { url, _, disposition, mime, _ ->
            if (privateMode) Toast.makeText(this@MainActivity, R.string.private_files, Toast.LENGTH_SHORT).show()
            else if (active == id) files.download(this, url, disposition, mime)
        }
        root.addView(this)
    }

    private fun dispose(id: Int) {
        pages.remove(id)?.let {
            root.removeView(it)
            it.destroy()
        }
    }

    private fun viewport(p: JSONObject) {
        active = p.getInt("id")
        if (p.optBoolean("overview")) awaitingOverview = false
        val scale = resources.displayMetrics.density
        for ((id, view) in pages) {
            val selected = id == active && !awaitingOverview && p.getBoolean("visible")
            if (selected) {
                view.shellBack = p.optBoolean("back")
                view.shellForward = p.optBoolean("forward")
                view.layoutParams = FrameLayout.LayoutParams(-1, -1).apply {
                    topMargin = (p.getDouble("top") * scale).toInt()
                    bottomMargin = (p.getDouble("bottom") * scale).toInt()
                }
            }
            view.visibility = if (selected) View.VISIBLE else View.INVISIBLE
        }
        applyBars(p.optBoolean("dark"))
    }

    private fun systemDark() = resources.configuration.uiMode and
        Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    private fun surfaceColor(dark: Boolean) = when {
        privateMode -> 0xff191821.toInt()
        dark -> 0xff121318.toInt()
        else -> 0xfff2f5fb.toInt()
    }

    @Suppress("DEPRECATION")
    private fun applyBars(dark: Boolean) {
        if (barsDark == dark) return
        barsDark = dark
        val light = !privateMode && !dark
        val color = surfaceColor(dark)
        root.setBackgroundColor(color)
        if (::shell.isInitialized && !shellFailed) shell.setBackgroundColor(color)
        if (Build.VERSION.SDK_INT < 35) {
            window.statusBarColor = color
            window.navigationBarColor = color
        }
        if (Build.VERSION.SDK_INT >= 30) {
            val bars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (light) bars else 0, bars)
        } else {
            val bars = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            window.decorView.systemUiVisibility = if (light) bars else 0
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        val dark = systemDark()
        if (dark == lastDark) return
        lastDark = dark
        if (::shell.isInitialized) emit("appearance", JSONObject().put("dark", dark))
    }

    private inner class Bridge {
        @JavascriptInterface fun isPrivate() = privateMode
        @JavascriptInterface fun canPrivate() = Build.VERSION.SDK_INT >= 28
        @JavascriptInterface fun isDark() = systemDark()
        @JavascriptInterface fun version() = packageManager.getPackageInfo(packageName, 0).versionName
        @JavascriptInterface fun startInOverview() = awaitingOverview

        @JavascriptInterface fun post(message: String) {
            val request = runCatching { JSONObject(message) }.getOrNull() ?: return
            val key = request.optInt("key")
            val p = request.optJSONObject("params") ?: return
            fun reply(value: Any? = null, error: String? = null) {
                if (key != 0) runOnUiThread {
                    emit("reply", JSONObject().put("key", key).put("value", value).put("error", error))
                }
            }
            val method = request.optString("method")
            if (privateMode && !Policy.allowPrivate(method)) {
                reply(error = "private")
                return
            }
            runOnUiThread {
                if (isDestroyed || isFinishing || shellFailed) return@runOnUiThread
                try {
                    val id = p.optInt("id")
                    val page = pages[id]
                    when (method) {
                        "read" -> {
                            pool.execute {
                                runCatching { campus.read(p) }.onSuccess { reply(it) }.onFailure {
                                    reply(error = if (it.message == "needs_login") "needs_login" else "offline")
                                }
                            }
                            return@runOnUiThread
                        }
                        "private.open" -> switchWindow(true, overview = true)
                        "private.return" -> switchWindow(false, p.optBoolean("overview"))
                        "private.end" -> if (privateMode) {
                            // Do not reuse this profile if a new window opens during the exit animation.
                            host.endingSession = true
                            finish()
                        }
                        "thumbnail" -> {
                            val url = p.getString("url")
                            val image = page?.thumbnail(url)
                            if (page == null || image == null) reply(JSONObject.NULL)
                            else pool.execute {
                                val jpeg = PageView.encode(image)
                                runOnUiThread {
                                    if (pages[id] === page && page.committed == url && page.url == url)
                                        reply(jpeg ?: JSONObject.NULL)
                                    else reply(JSONObject.NULL)
                                }
                            }
                            return@runOnUiThread
                        }
                        "consent" -> campus.consent = p.getBoolean("allow")
                        "viewport" -> viewport(p)
                        "load" -> {
                            val url = p.getString("url")
                            check(Policy.site(url) != null)
                            val login = !privateMode && campus.consent && p.optBoolean("mySjtu") && url == Policy.CANVAS_LOGIN
                            val view = page ?: createPage(id, login).also { pages[id] = it }
                            view.loadUrl(url)
                        }
                        "close" -> dispose(id)
                        "stop" -> page?.stopLoading()
                        "reload" -> page?.reload()
                        "back" -> page?.goBack()
                        "forward" -> page?.goForward()
                        "find" -> page?.findAllAsync(p.optString("text"))
                        "next" -> page?.findNext(p.getBoolean("forward"))
                        "script" -> {
                            check(page != null && page.url == p.getString("url"))
                            val guard = JSONObject.quote(page.url)
                            val source = p.getString("source")
                            page.evaluateJavascript("if(location.href===$guard && self===top){\n$source\n}") {
                                reply(it)
                            }
                            return@runOnUiThread
                        }
                        "save" -> files.save(p)
                        "download" -> files.download(checkNotNull(page), p.getString("url"), "", "")
                        "downloads" -> startActivity(Intent(DownloadManager.ACTION_VIEW_DOWNLOADS))
                        "open" -> files.open(p.getString("token"))
                        "share" -> {
                            val intent = Intent(Intent.ACTION_SEND).setType("text/plain")
                                .putExtra(Intent.EXTRA_TEXT, p.getString("url"))
                            startActivity(Intent.createChooser(intent, "Gesus"))
                        }
                        else -> error("Unavailable")
                    }
                    reply(true)
                } catch (_: Exception) {
                    if (key == 0) Toast.makeText(this@MainActivity, R.string.operation_failed, Toast.LENGTH_SHORT).show()
                    reply(error = "unavailable")
                }
            }
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        files.result(requestCode, resultCode, data)
    }

    override fun onPause() {
        if (::shell.isInitialized && !shellFailed && !privateMode) shell.evaluateJavascript("window.phonePause?.()", null)
        if (!privateMode) CookieManager.getInstance().flush()
        pages.values.forEach { it.onPause() }
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        if (!privateMode) {
            // Allow the exiting activity to destroy its WebViews and release its profile lock.
            root.postDelayed({
                if (!isDestroyed) pool.execute { host.cleanInactiveProfiles() }
            }, 1200)
        }
        pages.values.forEach { it.onResume() }
    }

    override fun onDestroy() {
        pages.keys.toList().forEach(::dispose)
        pool.shutdownNow()
        if (::shell.isInitialized && !shellFailed) {
            root.removeView(shell)
            shell.destroy()
        }
        super.onDestroy()
        // The suffix is process-wide. A later session must initialize WebView
        // in a new private process. Switching windows is not a finish.
        if (privateMode && isFinishing && host.privateProcess) {
            android.os.Process.killProcess(android.os.Process.myPid())
        }
    }
}
