package org.techji.gesus

import java.io.File
import java.nio.channels.FileChannel
import java.nio.channels.FileLock
import java.nio.file.Files
import java.nio.file.StandardOpenOption
import java.util.UUID

internal class PrivateProfiles(private val markers: File, private val data: File, private val cache: File) {
    fun create(initialize: (String) -> Unit): FileLock {
        val suffix = "gesus_private_" + UUID.randomUUID().toString().replace("-", "")
        val marker = File(markers, suffix)
        val channel = FileChannel.open(marker.toPath(), StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE)
        try {
            val lock = channel.lock()
            // A simultaneous sweep might have unlinked the marker before locking.
            check(marker.isFile)
            initialize(suffix)
            return lock
        } catch (error: Throwable) {
            channel.close()
            throw error
        }
    }

    fun cleanInactive() {
        for (marker in markers.listFiles().orEmpty()) {
            val suffix = marker.name
            if (!Policy.privateSuffix(suffix) || !marker.isFile || Files.isSymbolicLink(marker.toPath())) continue
            try {
                FileChannel.open(marker.toPath(), StandardOpenOption.WRITE).use { channel ->
                    channel.tryLock() ?: return@use
                    for (dir in listOf(File(data, "app_webview_$suffix"), File(cache, "WebView_$suffix"))) {
                        if (dir.exists()) {
                            // Files.walk does not follow symlinks, including Chromium's lock files.
                            Files.walk(dir.toPath()).use { paths ->
                                paths.sorted(Comparator.reverseOrder()).forEach(Files::delete)
                            }
                        }
                    }
                    marker.delete()
                }
            } catch (_: Exception) {
                // A live or busy profile stays marked for a later sweep.
            }
        }
    }
}
