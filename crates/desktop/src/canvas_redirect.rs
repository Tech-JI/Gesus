// Guard only Canvas Plus archive transfers. Accept is CORS-safelisted and carries
// no account or file data. Use the same value as addons/canvas/archive.js.
use cef::*;
use reqwest::Url;

const MARKER: &str = "*/*, application/vnd.gesus.canvas-zip;q=0.1";

fn secure(url: &Url, host: &str) -> bool {
    url.scheme() == "https"
        && url.host_str() == Some(host)
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.fragment().is_none()
}

fn numeric(id: &str) -> bool {
    !id.is_empty() && id.bytes().all(|c| c.is_ascii_digit())
}

fn canvas_file(url: &Url) -> bool {
    if !secure(url, "oc.sjtu.edu.cn") {
        return false;
    }
    match url.path().split('/').collect::<Vec<_>>().as_slice() {
        ["", "files", file, "download"] => numeric(file),
        ["", "courses", course, "files", file, "download"] => numeric(course) && numeric(file),
        _ => false,
    }
}

// Only a presigned object issued via Canvas. The object store validates
// the actual signature and expiry. Never log, persist or reconstruct this URL.
fn attachment(url: &Url) -> bool {
    if !secure(url, "s3.jcloud.sjtu.edu.cn") {
        return false;
    }
    if !matches!(url.path().split('/').collect::<Vec<_>>().as_slice(),
        ["",bucket,prefix,"attachments",id,object] if !bucket.is_empty()&&!prefix.is_empty()&&numeric(id)&&!object.is_empty())
    {
        return false;
    }
    let mut algorithm = false;
    let mut signature = false;
    let mut credential = false;
    let mut expires = false;
    for (name, value) in url.query_pairs() {
        match name.as_ref() {
            "X-Amz-Algorithm" => algorithm = value == "AWS4-HMAC-SHA256",
            "X-Amz-Credential" => credential = !value.is_empty(),
            "X-Amz-Signature" => {
                signature = value.len() == 64 && value.bytes().all(|c| c.is_ascii_hexdigit())
            }
            "X-Amz-Expires" => expires = value.parse::<u32>().is_ok_and(|v| v > 0),
            _ => {}
        }
    }
    algorithm && signature && credential && expires
}

fn allowed(from: &str, to: &str) -> bool {
    Url::parse(from).is_ok_and(|url| canvas_file(&url))
        && Url::parse(to).is_ok_and(|url| attachment(&url))
}

pub(super) fn for_request(request: Option<&mut Request>) -> Option<ResourceRequestHandler> {
    let req = request?;
    if CefString::from(&req.header_by_name(Some(&CefString::from("Accept")))).to_string() != MARKER
    {
        return None;
    }
    Some(ArchiveGuard::new())
}

wrap_resource_request_handler! {
    struct ArchiveGuard;
    impl ResourceRequestHandler {
        fn on_before_resource_load(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            request: Option<&mut Request>,
            _callback: Option<&mut Callback>,
        ) -> ReturnValue {
            let permitted = request.is_some_and(|r| {
                CefString::from(&r.method()).to_string() == "GET"
                    && Url::parse(&CefString::from(&r.url()).to_string())
                        .is_ok_and(|url| canvas_file(&url) || attachment(&url))
            });
            if permitted {
                ReturnValue::CONTINUE
            } else {
                ReturnValue::CANCEL
            }
        }

        fn on_resource_redirect(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            request: Option<&mut Request>,
            _response: Option<&mut Response>,
            new_url: Option<&mut CefString>,
        ) {
            let Some(target) = new_url else { return };
            if !request.is_some_and(|r| {
                allowed(&CefString::from(&r.url()).to_string(), &target.to_string())
            }) {
                // This callback cannot cancel directly. A non-network target
                // terminates the fetch before another HTTP request can be sent.
                target.try_set("about:blank");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn canvas_archive_only_allows_one_official_attachment_hop() {
        let from = "https://oc.sjtu.edu.cn/courses/42/files/4/download?verifier=sample";
        let target=format!("https://s3.jcloud.sjtu.edu.cn/bucket/prefix/attachments/42/report.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=demo&X-Amz-Expires=60&X-Amz-Signature={}","a".repeat(64));
        assert!(allowed(from, &target));
        assert!(allowed("https://oc.sjtu.edu.cn/files/4/download", &target));
        assert!(!allowed(&target, &target));
        assert!(!allowed(from, from));
        for bad in [
            target.replace(".cn/", ".cn.example/"),
            target.replace(".cn/", ".cn:444/"),
            target.replace("https:", "http:"),
            target.replace("s3.", "user@s3."),
            target.replace("attachments", "objects"),
            target.replace("Signature", "Missing"),
            target.replace("Expires=60", "Expires=0"),
        ] {
            assert!(!allowed(from, &bad));
        }
    }
}
