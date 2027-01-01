package org.techji.gesus

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.SystemClock
import android.webkit.WebView
import android.widget.Toast
import org.json.JSONTokener

/** The school owns the challenge and completes the original Canvas sign-in in this tab. */
internal class MySjtuLogin(
    private val activity: Activity,
    private val page: WebView,
    requested: Boolean,
    private val foreground: () -> Boolean,
) {
    private var pending = requested
    private val deadline = SystemClock.elapsedRealtime() + 30_000

    fun finished(url: String) {
        if (!pending || !Policy.isLoginPage(url)) return
        pending = false
        if (!foreground() || SystemClock.elapsedRealtime() > deadline) return
        // Read only the school's app link, never form fields or cookies.
        page.evaluateJavascript("""
            (() => {
              if (location.origin !== 'https://jaccount.sjtu.edu.cn' ||
                  location.pathname !== '/jaccount/jalogin') return null;
              return document.querySelector('a[href^="jaccount://login?uuid="]')?.href;
            })()
        """.trimIndent()) { result ->
            if (!foreground() || page.url != url) return@evaluateJavascript
            val link = runCatching { JSONTokener(result).nextValue() as? String }.getOrNull()
            if (link == null || !open(link)) message(R.string.use_web_login)
        }
    }

    fun open(link: String): Boolean {
        if (!foreground() || !Policy.canOpenJAccount(page.url, link)) return false
        pending = false
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(link))
            .setPackage(Policy.TASK_CENTER)
            .addCategory(Intent.CATEGORY_BROWSABLE)
        try {
            activity.startActivity(intent)
            message(R.string.return_after_login)
            return true
        } catch (_: ActivityNotFoundException) {
            return false
        } catch (_: SecurityException) {
            return false
        }
    }

    private fun message(text: Int) = Toast.makeText(activity, text, Toast.LENGTH_LONG).show()
}
