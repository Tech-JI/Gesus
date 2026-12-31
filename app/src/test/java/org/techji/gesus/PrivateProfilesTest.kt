package org.techji.gesus

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class PrivateProfilesTest {
    @get:Rule val temp = TemporaryFolder()

    @Test fun sweepSkipsActiveDefaultAndUnmarkedProfiles() {
        val markers = temp.newFolder("markers")
        val data = temp.newFolder("data")
        val cache = temp.newFolder("cache")
        val profiles = PrivateProfiles(markers, data, cache)
        val ordinary = File(data, "app_webview").apply { mkdir() }
        val unmarked = File(cache, "WebView_gesus_private_" + "f".repeat(32)).apply { mkdir() }
        var suffix = ""
        val lock = profiles.create { suffix = it }
        val profile = File(data, "app_webview_$suffix")
        val cookie = File(profile, "Default/Cookies")
        val images = File(cache, "WebView_$suffix")
        lock.channel().use {
            cookie.parentFile!!.mkdirs()
            cookie.writeText("fixture")
            images.mkdir()
            profiles.cleanInactive()
            assertTrue(cookie.exists())
            assertTrue(images.exists())
            assertTrue(File(markers, suffix).exists())
        }
        profiles.cleanInactive()
        assertFalse(profile.exists())
        assertFalse(images.exists())
        assertFalse(File(markers, suffix).exists())
        assertTrue(ordinary.exists())
        assertTrue(unmarked.exists())
        profiles.create { assertNotEquals(suffix, it) }.channel().close()
    }

    @Test fun initializationFailureReleasesLockForRetry() {
        val markers = temp.newFolder("markers")
        val profiles = PrivateProfiles(markers, temp.newFolder("data"), temp.newFolder("cache"))
        assertThrows(IllegalStateException::class.java) {
            profiles.create { error("initialization failed") }
        }
        assertEquals(1, markers.list()!!.size)
        profiles.cleanInactive()
        assertTrue(markers.list()!!.isEmpty())
    }
}
