use super::*;

pub(super) fn internal_drag_url(value: &str) -> bool {
    value.starts_with("tab:")
        || reqwest::Url::parse(value)
            .ok()
            .is_some_and(|url| url.host_str() == Some("tab") && url.port().is_some())
}
fn route_new_tab(browser: Option<&mut Browser>, url: &str) -> bool {
    if !gesus_core::allowed_url(url) {
        return false;
    }
    let Some(browser) = browser else {
        return false;
    };
    let mut owner = None;
    with_engine(|e| {
        owner = e
            .browser_window(browser.identifier())
            .or(Some(e.focused_window))
    });
    if let Some(owner) = owner {
        let mut task = OpenTab::new(owner, url.to_owned());
        post_task(ThreadId::UI, Some(&mut task));
        true
    } else {
        false
    }
}
wrap_task! {struct OpenTab{window:u32,url:String}impl Task{fn execute(&self){with_engine(|e|{if e.select_window(self.window){let _=e.create_tab(&self.url);}});}}}
pub(super) fn upgrade_lecture_requests(frame: &Frame) {
    if frame.is_main() == 0
        || !CefString::from(&frame.url())
            .to_string()
            .starts_with("https://v.sjtu.edu.cn/jy-application-resourcemanage-ui/")
    {
        return;
    }
    frame.execute_java_script(Some(&CefString::from(include_str!("lecture.js"))), None, 0);
}
wrap_request_handler! {pub(super) struct Navigation;impl RequestHandler{
 fn on_before_browse(&self,_browser:Option<&mut Browser>,_frame:Option<&mut Frame>,request:Option<&mut Request>,_gesture:i32,_redirect:i32)->i32{request.is_some_and(|r|internal_drag_url(&CefString::from(&r.url()).to_string())) as i32}
 fn on_open_urlfrom_tab(&self,browser:Option<&mut Browser>,_frame:Option<&mut Frame>,target:Option<&CefString>,disposition:WindowOpenDisposition,_gesture:i32)->i32{
  let url=target.map(ToString::to_string).unwrap_or_default();
  if internal_drag_url(&url){return 1;}
  if [WindowOpenDisposition::NEW_FOREGROUND_TAB,WindowOpenDisposition::NEW_BACKGROUND_TAB,WindowOpenDisposition::NEW_WINDOW].contains(&disposition){return route_new_tab(browser,&url) as i32;}0
 }
}}
pub(super) fn chrome_popup(browser: Option<&mut Browser>, url: Option<&CefString>) -> i32 {
    let chrome = browser
        .as_ref()
        .and_then(|b| b.host())
        .is_some_and(|h| h.runtime_style() == RuntimeStyle::CHROME);
    if chrome {
        route_new_tab(browser, &url.map(ToString::to_string).unwrap_or_default()) as i32
    } else {
        0
    }
}
