package org.techji.gesus

import java.net.URI

/** Web tabs never share the local UI's origin or its JavaScript interface. */
object Policy {
    const val SHELL = "https://gesus.invalid"
    const val TASK_CENTER = "edu.sjtu.infoplus.taskcenter"
    const val CANVAS_LOGIN = "https://oc.sjtu.edu.cn/login/openid_connect"
    private val appLogin = Regex("jaccount://login[?]uuid=[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", RegexOption.IGNORE_CASE)
    private val profileName = Regex("gesus_private_[0-9a-f]{32}")
    fun privateSuffix(name: String) = profileName.matches(name)

    private val privateActions = setOf(
        "private.return", "private.end", "viewport", "load", "close", "stop",
        "reload", "back", "forward", "find", "next",
    )
    fun allowPrivate(method: String) = method in privateActions

    // Only these public landing pages may be rasterized. No arbitrary URLs,
    // personal links, authentication redirects, query strings or fragments.
    private val publicPreviews = setOf(
        "https://www.sjtu.edu.cn/", "https://gc.sjtu.edu.cn/", "https://gc.sjtu.edu.cn/cn/",
        "https://gc.sjtu.edu.cn/cn/news/", "https://gc.sjtu.edu.cn/cn/academic-calendar/",
        "https://jwc.sjtu.edu.cn/", "https://www.sjtu.edu.cn/tg/index.html",
        "https://jwc.sjtu.edu.cn/xwtg/tztg.htm", "https://github.com/Tech-JI/Gesus",
    )
    fun allowPreview(url: String?) = url != null && url in publicPreviews

    fun isLoginPage(source: String?): Boolean {
        val origin = source?.let(::site) ?: return false
        return origin.host == "jaccount.sjtu.edu.cn" && origin.port in listOf(-1, 443) &&
            origin.rawPath == "/jaccount/jalogin"
    }

    fun canOpenJAccount(source: String?, destination: String) =
        isLoginPage(source) && appLogin.matches(destination)

    fun site(raw: String): URI? = runCatching {
        URI(raw).takeIf {
            raw.length <= 16384 && it.scheme == "https" && it.host != null &&
                it.userInfo == null && it.host.trimEnd('.').lowercase() != "gesus.invalid"
        }
    }.getOrNull()

    private val public = mapOf(
        "campuslife.sjtu.edu.cn" to Regex("/api/jczs/(main|sub)"),
        "gc.sjtu.edu.cn" to Regex("/cn/(academic-calendar|news)/|/wp-content/uploads/20[0-9]{2}/[0-9]{2}/[^/]+[.]pdf|/academics/courses/courses-by-number/"),
        "www.sjtu.edu.cn" to Regex("/tg/(index|20[0-9]{6}/[0-9]{4,10})[.]html"),
        "jwc.sjtu.edu.cn" to Regex("/xwtg/tztg[.]htm"),
        "events.gc.sjtu.edu.cn" to Regex("/"),
        "atlas.gcers.org" to Regex("/api/courses/"),
    )
    private val campus = mapOf(
        "oc.sjtu.edu.cn" to Regex("/(calendar|feeds/calendars/[a-zA-Z0-9_-]+[.]ics|api/v1/(users/self/(profile|graded_submissions|todo)|courses|planner/items|announcements))"),
        "weixin.sjtu.edu.cn" to Regex("/xxzx/sjtu-net/ecard/ecard(balance|bill)[.]php"),
        "dektcjd.sjtu.edu.cn" to Regex("/(student/education/(labor|noLabor)|voluntaryPracticeInfo/getInfo|personalHonor/getHonor)"),
        "degree.gc.sjtu.edu.cn" to Regex("/student/my_report"),
        "i.sjtu.edu.cn" to Regex("/(kbcx/xskbcx_cxXsgrkb|cjcx/cjcx_cxXsgrcj)[.]html"),
        "coursesel.gc.sjtu.edu.cn" to Regex("/(sys/globalInfoByVersion_Login|tpm/(findStudentElectTurns_ElectTurn|findLessonTasksPreview_ElectTurn|findElectResult_ElectTurn|findSections_LessonCalendar|findVirtualLessonCalendar_ElectTurn|findAll_LessonCalendar|findAll_ElectResult|findAll_LessonTask)|jdji/tpm/findOwnCollegeCourse_JiCourse)[.]action"),
    )

    // Only specific read operations may use the site's own cookie. No redirects.
    fun authenticated(uri: URI, post: Boolean, consent: Boolean): Boolean {
        require(site(uri.toString()) != null && uri.port == -1 && uri.fragment == null)
        if (!post && public[uri.host]?.matches(uri.rawPath) == true) return false
        require(consent && campus[uri.host]?.matches(uri.rawPath) == true)
        require(post == (uri.host == "i.sjtu.edu.cn"))
        return true
    }
}
