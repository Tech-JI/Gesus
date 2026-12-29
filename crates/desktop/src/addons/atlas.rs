use super::*;

// Track only the questionnaire path and a deadline. The university page
// already receives the hint from Atlas. Never transfer codes between tabs.
#[derive(Default)]
pub(in crate::engine) struct AtlasFlow {
    pending: Option<(String, Instant)>,
    // The first page can be the SJTU sign-in gate. Its script must
    // independently confirm that it followed the login control.
    resume: Option<(String, Instant)>,
}
fn questionnaire(url: &Url) -> Option<&str> {
    if login_site(url) != Some("other")
        || url.host_str()? != "wj.sjtu.edu.cn"
        || url.fragment().is_some()
    {
        return None;
    }
    let path = url.path().trim_end_matches('/');
    let id = path.strip_prefix("/q/")?;
    if !(1..=80).contains(&id.len())
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return None;
    }
    let code = url.query()?.strip_prefix("otp_hint=")?;
    (code.len() == 8 && code.bytes().all(|c| c.is_ascii_digit())).then_some(path)
}
impl AtlasFlow {
    fn navigate(&mut self, previous: &str, url: &Url, referrer: &str) {
        let from_login = Url::parse(previous).is_ok_and(|u| {
            login_site(&u) == Some("atlas")
                && u.path().trim_end_matches('/') == "/login"
                && u.query().is_none()
                && u.fragment().is_none()
        });
        if from_login && Url::parse(referrer).is_ok_and(|u| login_site(&u) == Some("atlas")) {
            self.resume = None;
            self.pending = questionnaire(url).map(|path| (path.into(), Instant::now()));
            return;
        }
        if let Some((path, start)) = &self.resume {
            let sso = campus_login(url.as_str()) == Some(CampusLogin::JAccount);
            let wj = login_site(url) == Some("other")
                && url.host_str() == Some("wj.sjtu.edu.cn")
                && (!url.path().starts_with("/q/") || questionnaire(url) == Some(path));
            if start.elapsed() >= Duration::from_secs(120) || !(sso || wj) {
                self.resume = None;
            }
        }
        if let Some((path, start)) = &self.pending {
            let sso = campus_login(url.as_str()) == Some(CampusLogin::JAccount);
            if start.elapsed() >= Duration::from_secs(120)
                || (!sso && questionnaire(url) != Some(path.as_str()))
            {
                self.pending = None;
            }
        }
    }
    fn consume(&mut self, url: &Url) -> Option<u64> {
        let path = questionnaire(url)?;
        let (expected, start) = self.pending.take()?;
        if path != expected {
            return None;
        }
        let remaining = Duration::from_secs(120).checked_sub(start.elapsed())?;
        self.resume = Some((expected, start));
        Some(remaining.as_millis() as u64)
    }
    fn inject(&mut self, url: &Url) -> Option<(u64, bool)> {
        if let Some(ms) = self.consume(url) {
            return Some((ms, false));
        }
        let path = questionnaire(url)?;
        let (expected, start) = self.resume.take()?;
        let remaining = Duration::from_secs(120).checked_sub(start.elapsed())?;
        (path == expected).then_some((remaining.as_millis() as u64, true))
    }
}
fn enabled(p: &Preferences) -> bool {
    p.quick_login && p.atlas_auto_submit && p.quick_login_sites.iter().any(|site| site == "atlas")
}
impl Engine {
    pub(in crate::engine) fn atlas_navigation(
        &mut self,
        id: i32,
        address: &str,
        request: &Request,
    ) {
        if self.bridge.private || !enabled(&self.prefs) {
            return;
        }
        let Some(tab) = self
            .tabs
            .values_mut()
            .find(|t| t.browser().is_some_and(|b| b.identifier() == id))
        else {
            return;
        };
        let Ok(url) = Url::parse(address) else {
            tab.atlas_flow = AtlasFlow::default();
            return;
        };
        if request.transition_type().get_raw() & TransitionType::FORWARD_BACK_FLAG.get_raw() != 0 {
            tab.atlas_flow = AtlasFlow::default();
            return;
        }
        tab.atlas_flow.navigate(
            &tab.url,
            &url,
            &CefString::from(&request.referrer_url()).to_string(),
        );
    }
    pub(super) fn apply_questionnaire(&mut self, id: i32, frame: &Frame, url: &Url) {
        if !enabled(&self.prefs) || questionnaire(url).is_none() {
            return;
        }
        if let Some((ms, returning)) = self
            .tabs
            .values_mut()
            .find(|t| t.browser().is_some_and(|b| b.identifier() == id))
            .and_then(|t| t.atlas_flow.inject(url))
        {
            run(
                frame,
                &format!(
                    "({})({ms},{returning})",
                    include_str!("atlas-questionnaire.js")
                ),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn questionnaire_can_resume_once_after_sign_in() {
        let mut flow = AtlasFlow::default();
        let login = "https://atlas.gcers.org/login";
        let link = Url::parse("https://wj.sjtu.edu.cn/q/form?otp_hint=00001000").unwrap();
        let enter = |flow: &mut AtlasFlow| {
            flow.navigate(login, &link, login);
            assert!(!flow.inject(&link).unwrap().1);
        };
        enter(&mut flow);
        for dest in [
            "https://jaccount.sjtu.edu.cn/oauth2/authorize",
            "https://wj.sjtu.edu.cn/login/callback?code=test",
        ] {
            flow.navigate(link.as_str(), &Url::parse(dest).unwrap(), "");
        }
        assert!(flow.inject(&link).unwrap().1);
        assert!(flow.inject(&link).is_none());
        for invalid in [
            "https://wj.sjtu.edu.cn/q/other?otp_hint=00001000",
            "https://wj.sjtu.edu.cn.example.org/login",
            "https://atlas.gcers.org/logout",
            "http://wj.sjtu.edu.cn/login",
        ] {
            enter(&mut flow);
            flow.navigate(link.as_str(), &Url::parse(invalid).unwrap(), "");
            assert!(flow.inject(&link).is_none());
        }
    }
    #[test]
    fn only_login_handoffs_can_start_a_single_questionnaire() {
        let mut flow = AtlasFlow::default();
        let login = "https://atlas.gcers.org/login";
        let link = Url::parse("https://wj.sjtu.edu.cn/q/testForm?otp_hint=00001000").unwrap();
        for from in [
            "https://atlas.gcers.org/signup",
            "https://atlas.gcers.org/reset",
            "https://atlas.gcers.org.evil.invalid/login",
            "https://atlas.gcers.org/login?error=1",
        ] {
            flow.navigate(from, &link, login);
            assert!(flow.consume(&link).is_none());
        }
        flow.navigate(login, &link, "");
        assert!(flow.consume(&link).is_none());
        flow.navigate(login, &link, "https://atlas.gcers.org/");
        flow.navigate(
            link.as_str(),
            &Url::parse("https://jaccount.sjtu.edu.cn/jaccount/jalogin").unwrap(),
            "",
        );
        assert!(flow.consume(&link).is_some());
        assert!(flow.consume(&link).is_none());
        for invalid in [
            "https://wj.sjtu.edu.cn/q/a?otp_hint=00102030",
            "https://wj.sjtu.edu.cn/q/testForm?otp_hint=12345678&x=4",
            "http://wj.sjtu.edu.cn/q/testForm?otp_hint=00001000",
            "https://wj.sjtu.edu.cn.example.com/q/testForm?otp_hint=00001000",
        ] {
            flow.navigate(login, &link, login);
            flow.navigate(link.as_str(), &Url::parse(invalid).unwrap(), "");
            assert!(flow.consume(&link).is_none());
        }
        flow.pending = Some((
            "/q/testForm".into(),
            Instant::now() - Duration::from_secs(121),
        ));
        assert!(flow.consume(&link).is_none());
    }
}
