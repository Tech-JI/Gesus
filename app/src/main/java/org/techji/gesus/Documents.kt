package org.techji.gesus

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.util.Base64
import android.webkit.*
import android.widget.Toast
import org.json.JSONObject
import org.json.JSONTokener
import java.io.OutputStream
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection

/** The system picker grants access to one document at a time. No storage permission. */
class Documents(private val activity: Activity, private val pool: ExecutorService) {
    private var picker: ValueCallback<Array<Uri>>? = null
    private var writer: ((OutputStream) -> Unit)? = null
    private var name = ""
    private val saved = mutableMapOf<String, Uri>()
    var completed: (JSONObject) -> Unit = {}

    fun choose(callback: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean {
        if (picker != null) return false
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,
                params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
        activity.startActivityForResult(intent, 1)
        picker = callback
        return true
    }

    private fun create(filename: String, type: String?, write: (OutputStream) -> Unit) {
        if (writer != null) return
        name = filename.substringAfterLast('/').take(180).ifBlank { "Gesus" }
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(type?.substringBefore(';')?.takeIf { '/' in it } ?: "application/octet-stream")
            .putExtra(Intent.EXTRA_TITLE, name)
        activity.startActivityForResult(intent, 2)
        writer = write
    }

    fun save(p: JSONObject) = create(p.getString("name"), p.getString("type")) {
        it.write(p.getString("contents").toByteArray())
    }

    fun download(page: WebView, url: String, disposition: String?, type: String?) {
        val source = page.url ?: return
        val origin = Policy.site(source) ?: return
        val filename = URLUtil.guessFileName(url, disposition, type)
        if (url.startsWith("blob:https://${origin.rawAuthority}/")) {
            // Pull bounded chunks after a user chooses a destination. Never expose a
            // Java interface or a filesystem path to a site, even for ZIP exports.
            create(filename, type) { output -> copyBlob(page, source, url, output) }
            return
        }
        val target = Policy.site(url) ?: return
        create(filename, type) { output ->
            val conn = target.toURL().openConnection() as HttpsURLConnection
            try {
                conn.instanceFollowRedirects = false
                conn.readTimeout = 30000
                conn.connectTimeout = 10000
                if (target.rawAuthority == origin.rawAuthority) {
                    CookieManager.getInstance().getCookie(url)?.let { conn.setRequestProperty("Cookie", it) }
                }
                check(conn.responseCode in 200..299)
                conn.inputStream.use { it.copyTo(output) }
            } finally { conn.disconnect() }
        }
    }

    private fun copyBlob(page: WebView, source: String, url: String, output: OutputStream) {
        val key = JSONObject.quote(UUID.randomUUID().toString())
        fun eval(js: String): String {
            val future = java.util.concurrent.CompletableFuture<String>()
            activity.runOnUiThread {
                if (page.url != source) future.complete("null")
                else page.evaluateJavascript("if(location.href===${JSONObject.quote(source)}){ $js }") {
                    future.complete(it)
                }
            }
            return JSONTokener(future.get(15, TimeUnit.SECONDS)).nextValue() as String
        }
        eval("window[$key]='';fetch(${JSONObject.quote(url)}).then(r=>r.blob()).then(b=>window[$key]=b).catch(()=>window[$key]=null);'ok'")
        try {
            var offset = 0
            var attempts = 0
            while (true) {
                val chunk = eval("""
                    (() => {
                      const b = window[$key];
                      if (b === '') return '';
                      if (typeof b === 'string') return b;
                      if (!(b instanceof Blob)) return null;
                      if (b.size <= $offset) return 'done';
                      window[$key] = '';
                      const reader = new FileReader();
                      reader.onload = () => window[$key] = reader.result.split(',')[1];
                      reader.readAsDataURL(b.slice($offset, $offset + 131072));
                      window[$key + '_blob'] = b;
                      return '';
                    })()
                """)
                if (chunk == "done") break
                if (chunk.isEmpty()) {
                    check(++attempts < 500)
                    Thread.sleep(30)
                    continue
                }
                val bytes = Base64.decode(chunk, Base64.DEFAULT)
                check(bytes.size in 1..131072)
                output.write(bytes)
                offset += bytes.size
                attempts = 0
                eval("window[$key]=window[$key+'_blob'];'ok'")
            }
        } finally {
            runCatching { eval("delete window[$key];delete window[$key+'_blob'];'ok'") }
        }
    }

    fun open(token: String) {
        val file = saved.getValue(token)
        activity.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(file,
            activity.contentResolver.getType(file)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
    }

    fun result(code: Int, status: Int, data: Intent?) {
        val ok = status == Activity.RESULT_OK
        if (code == 1) {
            val results = WebChromeClient.FileChooserParams.parseResult(status, data)
            picker?.onReceiveValue(results?.filter { it.scheme == "content" }?.toTypedArray())
            picker = null
        }
        if (code != 2) return
        val task = writer ?: return
        writer = null
        val uri = data?.data ?: return
        if (!ok || uri.scheme != "content") return
        val title = name
        pool.execute {
            val result = runCatching {
                activity.contentResolver.openOutputStream(uri, "wt")!!.use(task)
                activity.contentResolver.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: -1L
            }
            activity.runOnUiThread {
                if (activity.isDestroyed) return@runOnUiThread
                if (result.isSuccess) {
                    val token = UUID.randomUUID().toString()
                    saved[token] = uri
                    completed(JSONObject().put("id", token).put("name", title).put("size", result.getOrThrow()))
                } else Toast.makeText(activity, R.string.save_failed, Toast.LENGTH_LONG).show()
            }
        }
    }
}
