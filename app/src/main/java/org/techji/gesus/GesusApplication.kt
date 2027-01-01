package org.techji.gesus

import android.app.Application
import android.os.Build
import android.webkit.WebView
import java.nio.channels.FileLock

class GesusApplication : Application() {
    private val profiles by lazy { PrivateProfiles(noBackupFilesDir, dataDir, cacheDir) }
    // Keep the lock for the entire private process lifetime, including when
    // the user switches to ordinary tabs. Process death releases it.
    private var profileLock: FileLock? = null
    var privateProcess = false
        private set
    var endingSession = false
    val isolated get() = !endingSession && profileLock?.isValid == true

    override fun onCreate() {
        super.onCreate()
        if (Build.VERSION.SDK_INT < 28 || Application.getProcessName() != "$packageName:private") return
        privateProcess = true
        try {
            profileLock = profiles.create { suffix ->
                // No android.webkit API, even CookieManager, may run before this.
                WebView.setDataDirectorySuffix(suffix)
                WebView.setWebContentsDebuggingEnabled(false)
            }
        } catch (_: Exception) {
            // PrivateActivity refuses to construct any WebView without the lock.
        }
    }

    // Sweep on the regular process's next resume, also covering OS kills
    // which skipped onDestroy. Never touch the default WebView profile.
    fun cleanInactiveProfiles() {
        if (!privateProcess) profiles.cleanInactive()
    }
}
