package org.techji.gesus

import org.junit.Assert.*
import org.junit.Test
import java.net.URI

class PolicyTest {
    @Test fun privateTabsOnlyHaveNavigationAndSearch() {
        for (method in listOf("load", "close", "find", "back", "viewport", "private.return", "private.end"))
            assertTrue(method, Policy.allowPrivate(method))
        for (method in listOf("private.open", "script", "thumbnail", "share", "consent", "read", "open",
            "save", "download", "downloads", "unknown"))
            assertFalse(method, Policy.allowPrivate(method))
    }

    @Test fun onlyKnownPublicPagesAreEligibleForPreviews() {
        val home = "https://www.sjtu.edu.cn/"
        assertTrue(Policy.allowPreview(home))
        for (url in listOf(null, home + "?token=abc", home + "#login", home + "profile/",
            "https://www.sjtu.edu.cn.example.org/", "https://jaccount.sjtu.edu.cn/",
            "https://oc.sjtu.edu.cn/", "https://example.org/", Policy.SHELL))
            assertFalse(url, Policy.allowPreview(url))
    }

    @Test fun cleanupDoesNotMatchRegularProfilesOrOtherAppFiles() {
        val session = "gesus_private_0123456789abcdef0123456789abcdef"
        assertTrue(Policy.privateSuffix(session))
        for (name in listOf("app_webview", "WebView", "private", "gesus_private_", session + "/..",
            "../$session", session.uppercase(), session + ".bak"))
            assertFalse(name, Policy.privateSuffix(name))
    }

    @Test fun onlyTheSchoolLoginPageCanOpenTaskCenter() {
        val school = "https://jaccount.sjtu.edu.cn/jaccount/jalogin?sid=fixture"
        val link = "jaccount://login?uuid=00000000-0000-0000-0000-000000000001"
        assertTrue(Policy.canOpenJAccount(school, link))
        for (origin in listOf(null, "https://example.org", school.replace(".cn/", ".cn.example.org/"),
            school.replace(".cn/", ".cn:8443/"), school.replace("https:", "http:"),
            school.replace("jalogin", "other"), Policy.SHELL))
            assertFalse(Policy.canOpenJAccount(origin, link))
        for (target in listOf("intent://login", "jaccount:", "jaccountx://foo", "javascript:void(0)",
            "jaccount://login?uuid=bad", link + "&next=example", link.replace("//login", "//other")))
            assertFalse(Policy.canOpenJAccount(school, target))
    }

    @Test fun tabsCannotNavigateToLocalContent() {
        assertNotNull(Policy.site("https://oc.sjtu.edu.cn/courses/1"))
        for (url in listOf("http://oc.sjtu.edu.cn", "file:///android_asset/index.html",
            "https://gesus.invalid./", "https://GESUS.INVALID", "javascript:alert(1)",
            "https://user:pw@example.org", "content://downloads/1", "data:text/html,abc"))
            assertNull(url, Policy.site(url))
    }

    @Test fun onlyExplicitReadEndpointsReceiveTheirOwnCookies() {
        val profile = URI("https://oc.sjtu.edu.cn/api/v1/users/self/profile")
        assertTrue(Policy.authenticated(profile, false, true))
        assertThrows(IllegalArgumentException::class.java) { Policy.authenticated(profile, false, false) }
        assertThrows(IllegalArgumentException::class.java) { Policy.authenticated(profile, true, true) }
        assertTrue(Policy.authenticated(URI("https://i.sjtu.edu.cn/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151"), true, true))
        assertFalse(Policy.authenticated(URI("https://campuslife.sjtu.edu.cn/api/jczs/main"), false, false))
        for (url in listOf("https://oc.sjtu.edu.cn/api/v1/users/self", "https://oc.sjtu.edu.cn:8080/api/v1/courses",
            "https://oc.sjtu.edu.cn.example.org/api/v1/courses", "https://jaccount.sjtu.edu.cn/",
            "https://oc.sjtu.edu.cn/api/v1/../courses", "https://oc.sjtu.edu.cn/feeds/calendars/x%2Ftest.ics"))
            assertThrows(IllegalArgumentException::class.java) { Policy.authenticated(URI(url), false, true) }
    }
}
