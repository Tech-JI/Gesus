use super::*;

impl Engine {
    // The native host decides which integrations apply. The page contributes
    // only observations for the popup, never a permission or a login result.
    pub(in crate::engine) fn addon_status(&mut self, id: u32, reply: Reply) {
        let Some(tab) = self.tabs.get(&id).filter(|tab| {
            id == self.active
                && tab.window_id == self.current_window
                && gesus_core::allowed_url(&tab.url)
        }) else {
            let _ = reply.send(json!({"error":"inactive"}));
            return;
        };
        let url = Url::parse(&tab.url).expect("allowed web URL");
        let site = login_site(&url);
        let prefs = &self.prefs;
        let options = json!({
            "media": prefs.media_tools,
            "booking": booking_enabled(&url, prefs),
            "canvas": (site == Some("canvas")).then_some(self.canvas_enabled()),
            "project": project::eligible(&url).then_some(prefs.project_plus),
            "atlas": site == Some("atlas"),
            "login": site.map(|name| prefs.quick_login && prefs.quick_login_sites.iter().any(|key| key == name)),
        });
        let expression = format!("({})({options})", include_str!("status.js"));
        self.read_cdp(
            id,
            "Runtime.evaluate",
            json!({"expression":expression,"returnByValue":true,"silent":true,"userGesture":false,"timeout":500}),
            reply,
            resources::Read::AddonStatus(id,tab.revision),
        );
    }
}
