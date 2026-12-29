use super::*;

fn eligible(url: &Url) -> bool {
    matches!(url.scheme(), "https" | "http")
        && matches!(url.host_str(),Some(host) if !matches!(host.trim_end_matches('.'),"oc.sjtu.edu.cn"|"jaccount.sjtu.edu.cn"|"gesus.localhost"))
        && url.username().is_empty()
        && url.password().is_none()
        && !url.path().to_ascii_lowercase().ends_with(".pdf")
}

// A site sees only its own resolved mode. Do not inject the profile, the
// exception list, file paths or the browser's background into web content.
fn options(p: &Preferences, url: &Url) -> Option<Json> {
    if !eligible(url) || (p.project_plus && super::project::eligible(url)) {
        return None;
    }
    let reader = &p.web_reader;
    let override_ = reader.sites.get(url.host_str()?.trim_end_matches('.'));
    if reader.mode == "off" || override_ == Some(&false) {
        return None;
    }
    let mode = if override_ == Some(&true) || reader.mode == "always" {
        "dark"
    } else {
        p.theme.as_str()
    };
    if mode == "light" {
        return None;
    }
    Some(json!({
        "mode": mode, "accent":p.accent_color, "style":p.appearance_style,
        "brightness":reader.brightness,"contrast":reader.contrast,"sepia":reader.sepia,
        "skipDark":reader.skip_dark && override_ != Some(&true)
    }))
}

pub(super) fn apply(frame: &Frame, url: &Url, prefs: &Preferences, previous: Option<&Preferences>) {
    // A host rule only changes matching tabs. Once a document has the engine,
    // send slider and palette changes as data, without recompiling its code.
    let before = previous.and_then(|old| options(old, url));
    let after = options(prefs, url);
    if before == after {
        return;
    }
    let Some(settings) = after else {
        run(frame, "window[Symbol.for('gesus.reader')]?.stop?.()");
        return;
    };
    if before.is_some() {
        run(
            frame,
            &format!("window[Symbol.for('gesus.reader')]?.update?.({settings})"),
        );
        return;
    }
    // This asset is emitted by build-reader.mjs after the shell build. It is
    // never loaded by the settings UI and never fetched from a CDN.
    let Some(engine) =
        crate::server::asset("gesus-reader.js").and_then(|data| std::str::from_utf8(data).ok())
    else {
        return;
    };
    run(
        frame,
        &format!(
            "({})({settings}, {}, {engine})",
            include_str!("reader.js"),
            crate::appearance::palette()
        ),
    );
}

pub(super) fn refresh(engine: &Engine, previous: &Preferences) {
    for frame in engine
        .tabs
        .values()
        .filter_map(Tab::browser)
        .filter_map(|b| b.main_frame())
    {
        if let Ok(url) = Url::parse(&CefString::from(&frame.url()).to_string()) {
            apply(&frame, &url, &engine.prefs, Some(previous));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dark_mode_is_local_to_eligible_hosts() {
        let mut p = Preferences {
            theme: "light".into(),
            ..Default::default()
        };
        let article = Url::parse("https://news.example.org/a?topic=b").unwrap();
        assert_eq!(options(&p, &article), None);
        p.web_reader.sites.insert("news.example.org".into(), true);
        p.web_reader
            .sites
            .insert("private.example.org".into(), false);
        let config = options(&p, &article).unwrap();
        assert_eq!(config["mode"], "dark");
        assert!(!config.to_string().contains("example.org"));
        p.theme = "dark".into();
        for line in [
            "https://private.example.org/",
            "https://oc.sjtu.edu.cn/courses/12",
            "https://jaccount.sjtu.edu.cn/",
            "gc://home",
            "chrome://extensions",
            "https://a.com/b.PDF",
            "file:///tmp/page.html",
            "https://gesus.localhost/session/",
        ] {
            assert_eq!(options(&p, &Url::parse(line).unwrap()), None, "{line}");
        }
        p.web_reader.mode = "off".into();
        assert!(options(&p, &article).is_none());
        assert!(crate::server::asset("gesus-reader.js").is_some());
    }
}
