//! Apply a short-lived style to the next Canvas dashboard before its first
//! script. A navigation may reuse a renderer launched with older preferences.
use super::*;

fn theme(p: &Preferences, private: bool) -> Option<&'static str> {
    if private || !p.canvas_plus || !p.canvas_dashboard || p.campus_consent != Some(true) {
        return None;
    }
    Some(if !p.canvas_theme {
        "none"
    } else {
        match p.theme.as_str() {
            "light" => "light",
            "dark" => "dark",
            _ => "system",
        }
    })
}

fn dashboard(url: &Url) -> bool {
    login_site(url) == Some("canvas") && matches!(url.path(), "/" | "/dashboard" | "/dashboard/")
}

pub(super) fn release_if_disabled(frame: &Frame, url: &Url, prefs: &Preferences) {
    if dashboard(url) && theme(prefs, false).is_none() {
        run(frame, "window[Symbol.for('gesus.canvas.first-view')]?.()");
    }
}

// A registration belongs to a WebContents, including across renderer swaps.
// Keep only the current theme. No site data or other preferences enter the script.
pub(in crate::engine) struct Script {
    pub(in crate::engine) mode: &'static str,
    pub(in crate::engine) identifier: String,
}

impl Engine {
    pub(in crate::engine) fn sync_canvas_style(&mut self, id: u32) {
        let Some(tab) = self.tabs.get_mut(&id) else {
            return;
        };
        let mode = theme(&self.prefs, self.bridge.private);
        if !gesus_core::allowed_url(&tab.url) {
            return;
        }
        let Some(bid) = tab.browser().map(|b| b.identifier()) else {
            return;
        };
        // Coalesce preference changes in flight. The response will check the
        // current preferences again before keeping the registration.
        if tab.prepaint.as_ref().map(|s| s.mode) == mode
            || self
                .pending
                .values()
                .any(|p| matches!(p.read, resources::Read::Prepaint(_, b, _) if b == bid))
        {
            return;
        }
        if let Some(script) = tab.prepaint.take() {
            self.execute_cdp(
                id,
                "Page.removeScriptToEvaluateOnNewDocument",
                json!({"identifier":script.identifier}),
                mpsc::channel().0,
            );
        }
        let Some(mode) = mode else { return };
        // Redirects can land on the dashboard from another origin. The
        // document-start guard excludes every other page and all subframes.
        // Chromium applies document-start scripts only with Page enabled.
        self.execute_cdp(id, "Page.enable", json!({}), mpsc::channel().0);
        let source = format!(
            r#"if (window === top && location.origin === "https://oc.sjtu.edu.cn") ({})("{}")"#,
            include_str!("canvas/first-view.js"),
            mode
        );
        self.read_cdp(
            id,
            "Page.addScriptToEvaluateOnNewDocument",
            json!({"source":source}),
            mpsc::channel().0,
            resources::Read::Prepaint(id, bid, mode),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dashboard_prepaint_requires_explicit_consent_and_a_regular_tab() {
        let mut p = Preferences {
            canvas_plus: true,
            canvas_dashboard: true,
            canvas_theme: true,
            theme: "dark".into(),
            campus_consent: None,
            ..Default::default()
        };
        assert_eq!(theme(&p, false), None);
        p.campus_consent = Some(true);
        assert_eq!(theme(&p, false), Some("dark"));
        assert_eq!(theme(&p, true), None);
        p.canvas_theme = false;
        assert_eq!(theme(&p, false), Some("none"));
        p.canvas_dashboard = false;
        assert_eq!(theme(&p, false), None);
        p.canvas_dashboard = true;
        p.canvas_plus = false;
        assert_eq!(theme(&p, false), None);
    }

    #[test]
    fn only_the_canvas_dashboard_can_receive_early_styles() {
        for (url, expected) in [
            ("https://oc.sjtu.edu.cn/", true),
            ("https://oc.sjtu.edu.cn/dashboard/", true),
            ("https://oc.sjtu.edu.cn/login", false),
            ("https://oc.sjtu.edu.cn/courses/42", false),
            ("https://oc.sjtu.edu.cn:1234/", false),
            ("https://oc.sjtu.edu.cn.example/", false),
            ("http://oc.sjtu.edu.cn/", false),
        ] {
            assert_eq!(dashboard(&Url::parse(url).unwrap()), expected);
        }
    }
}
