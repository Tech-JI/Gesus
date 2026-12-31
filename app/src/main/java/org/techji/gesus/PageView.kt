package org.techji.gesus

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Build
import android.util.Base64
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.WindowInsets
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.webkit.CookieManager
import android.webkit.WebView
import java.io.ByteArrayOutputStream
import kotlin.math.abs

/** Only ordinary and private site tabs have edge navigation, never the local UI. */
class PageView @JvmOverloads constructor(context: Context, private val navigate: ((String) -> Unit)? = null) : WebView(context) {
    private val confidential = context is PrivateActivity
    var committed: String? = null
    // WebView's own history stops at the boundary with the local shell.
    var shellBack = false
    var shellForward = false
    private var direction = 0
    private var handled = false
    private var originX = 0f
    private var originY = 0f
    private var initialScroll = 0
    private val dp = resources.displayMetrics.density

    override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection? {
        val connection = super.onCreateInputConnection(outAttrs)
        // Ask the keyboard not to learn from private addresses or form entries.
        if (confidential) outAttrs.imeOptions = outAttrs.imeOptions or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
        return connection
    }

    @Suppress("DEPRECATION")
    private fun edge(x: Float): Int {
        // Do not request an exclusion rectangle or intercept system Back.
        var fromLeft = x
        var fromRight = width - x
        if (Build.VERSION.SDK_INT >= 29) {
            val insets = if (Build.VERSION.SDK_INT >= 30)
                rootWindowInsets?.getInsets(WindowInsets.Type.systemGestures())
            else rootWindowInsets?.systemGestureInsets
            fromLeft -= insets?.left ?: 0
            fromRight -= insets?.right ?: 0
        }
        return when {
            fromLeft in 0f..(28 * dp) -> -1
            fromRight in 0f..(28 * dp) -> 1
            else -> 0
        }
    }

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (navigate == null) return super.dispatchTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_DOWN) {
            handled = false
            direction = if (event.toolTypeIsFinger()) edge(event.x) else 0
            if (direction < 0 && !shellBack && !canGoBack()) direction = 0
            if (direction > 0 && !shellForward && !canGoForward()) direction = 0
            if (direction != 0 && canScrollHorizontally(direction)) direction = 0
            originX = event.x
            originY = event.y
            initialScroll = scrollY
        }
        if (handled) return true
        if (event.pointerCount != 1 || event.actionMasked == MotionEvent.ACTION_CANCEL) direction = 0
        if (direction != 0 && (event.actionMasked == MotionEvent.ACTION_MOVE || event.actionMasked == MotionEvent.ACTION_UP)) {
            val dx = (originX - event.x) * direction / dp
            val dy = abs(originY - event.y) / dp
            if (event.eventTime - event.downTime >= ViewConfiguration.getLongPressTimeout() ||
                dx < -8 || dy > 24 || abs(scrollY - initialScroll) > 8 * dp || canScrollHorizontally(direction)
            ) direction = 0
            if (direction != 0 && dx >= 60 && dx >= dy * 3) {
                val cancel = MotionEvent.obtain(event)
                cancel.action = MotionEvent.ACTION_CANCEL
                super.dispatchTouchEvent(cancel)
                cancel.recycle()
                handled = true
                navigate(if (direction < 0) "back" else "forward")
                return true
            }
        }
        return super.dispatchTouchEvent(event)
    }

    private fun MotionEvent.toolTypeIsFinger() = getToolType(0) == MotionEvent.TOOL_TYPE_FINGER

    /** Repaint only small, known public pages. No disk cache or network fetch. */
    fun thumbnail(expected: String): Bitmap? {
        if (confidential || navigate == null || !Policy.allowPreview(expected) || expected != committed || expected != url ||
            progress != 100 || width < 1 || height < 1 || !isAttachedToWindow ||
            !CookieManager.getInstance().getCookie(expected).isNullOrEmpty()) return null
        val scale = minOf(192f / width, 1f)
        val bitmap = Bitmap.createBitmap((width * scale).toInt().coerceAtLeast(1),
            (height * scale).toInt().coerceIn(1, 280), Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.scale(scale, scale)
        canvas.translate(-scrollX.toFloat(), -scrollY.toFloat())
        draw(canvas)
        return bitmap
    }

    companion object {
        // JPEG compression and base64 encoding run off the UI thread.
        fun encode(bitmap: Bitmap): String? = try {
            val bytes = ByteArrayOutputStream()
            if (bitmap.compress(Bitmap.CompressFormat.JPEG, 60, bytes) && bytes.size() <= 48 * 1024)
                "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
            else null
        } finally {
            bitmap.recycle()
        }
    }
}
