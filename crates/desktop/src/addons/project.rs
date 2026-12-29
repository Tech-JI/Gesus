use super::*;

pub(super) fn eligible(url: &Url) -> bool {
    login_site(url) == Some("other")
        && url.host_str() == Some("make.sjtu.edu.cn")
        && (url.path() == "/"
            || ["/thdprint", "/laser", "/format-factory"]
                .iter()
                .any(|prefix| {
                    url.path()
                        .strip_prefix(prefix)
                        .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
                }))
}
pub(super) fn apply(frame: &Frame, url: &Url, p: &Preferences, refresh: bool) {
    if login_site(url) != Some("other") || url.host_str() != Some("make.sjtu.edu.cn") {
        return;
    }
    if !p.project_plus {
        if refresh {
            run(frame, "window[Symbol.for('gesus.project')]?.stop?.()");
        }
        return;
    }
    if !eligible(url) {
        return;
    }
    let options = json!({"en":p.language=="en-US","theme":p.theme,"accent":p.accent_color,"style":p.appearance_style});
    run(
        frame,
        &format!(
            "({})({options},{},{},{})",
            include_str!("project.js"),
            crate::appearance::palette(),
            json!(include_str!("project.css")),
            json!(include_str!("project-site.css"))
        ),
    );
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_workshop_pages() {
        assert!(eligible(
            &Url::parse("https://make.sjtu.edu.cn/thdprint/upload").unwrap()
        ));
        for url in [
            "http://make.sjtu.edu.cn/",
            "https://make.sjtu.edu.cn:9000/",
            "https://make.sjtu.edu.cn.evil.org/",
            "https://make.sjtu.edu.cn/user/authorize",
            "https://make.sjtu.edu.cn/lasers",
            "https://make.sjtu.edu.cn/cad/",
        ] {
            assert!(!eligible(&Url::parse(url).unwrap()));
        }
    }
}
