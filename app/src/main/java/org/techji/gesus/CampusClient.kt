package org.techji.gesus

import android.util.Base64
import android.webkit.CookieManager
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.URI
import javax.net.ssl.HttpsURLConnection

class CampusClient {
    @Volatile var consent = false

    fun read(p: JSONObject): JSONObject {
        val uri = URI(p.getString("url"))
        val body = p.optString("body")
        val session = Policy.authenticated(uri, body.isNotEmpty(), consent)
        val connection = uri.toURL().openConnection() as HttpsURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.connectTimeout = 7000
            connection.readTimeout = 9000
            connection.setRequestProperty("Accept-Language", "zh-CN")
            if (session) {
                check(consent)
                val cookie = CookieManager.getInstance().getCookie(uri.toString())
                    ?: error("needs_login")
                connection.setRequestProperty("Cookie", cookie)
                connection.setRequestProperty("X-Requested-With", "XMLHttpRequest")
            }
            if (body.isNotEmpty()) {
                require(body.length < 2000)
                connection.requestMethod = "POST"
                connection.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                connection.outputStream.use { it.write(body.toByteArray()) }
            }
            val status = connection.responseCode
            if (session && (status in 300..399 || status == 401 || status == 403)) error("needs_login")
            check(status in 200..299)
            val pdf = uri.path.endsWith(".pdf")
            val data = ByteArrayOutputStream()
            connection.inputStream.use { stream ->
                val buf = ByteArray(16384)
                while (true) {
                    val n = stream.read(buf)
                    if (n < 0) break
                    data.write(buf, 0, n)
                    check(data.size() <= if (pdf) 6000000 else 3000000)
                }
            }
            if (session) check(consent)
            return JSONObject().put("text", if (pdf) Base64.encodeToString(data.toByteArray(), Base64.NO_WRAP)
                else data.toString("UTF-8")).put("link", connection.getHeaderField("Link") ?: "")
        } finally {
            connection.disconnect()
        }
    }
}
