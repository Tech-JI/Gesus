//! Internal pages do not load in the web view. Interleave them with Chromium's
//! session history by index. Keep web URLs (including authentication queries),
//! form state and reload/POST decisions in Chromium itself.
use super::*;
use std::rc::Rc as Shared;

#[derive(Clone, Debug, PartialEq)]
enum Page {
    Shell(String),
    Web(i32),
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Position {
    index: i32,
    total: i32,
    traversal: bool,
}

wrap_navigation_entry_visitor! {
    struct CurrentEntry { result: Shared<RefCell<Option<Position>>> }
    impl NavigationEntryVisitor {
        fn visit(&self, entry: Option<&mut NavigationEntry>, current: i32, index: i32, total: i32) -> i32 {
            if current != 0 {
                let traversal = entry.is_some_and(|e| e.transition_type().get_raw() & TransitionType::FORWARD_BACK_FLAG.get_raw() != 0);
                *self.result.borrow_mut() = Some(Position { index, total, traversal });
                return 0;
            }
            1
        }
    }
}

fn position(browser: &Browser) -> Option<Position> {
    // Engine commands and display callbacks already run on the CEF UI thread.
    let result = Shared::default();
    let mut visitor = CurrentEntry::new(Shared::clone(&result));
    browser.host()?.navigation_entries(Some(&mut visitor), 1);
    let value = *result.borrow();
    value
}

#[derive(Default)]
pub(super) struct History {
    entries: Vec<Page>,
    cursor: usize,
    retained: Option<Position>,
}

impl History {
    fn push(&mut self, page: Page) {
        self.entries.truncate(self.cursor + 1);
        if self.entries.last() != Some(&page) {
            self.entries.push(page);
        }
        if self.entries.len() > 100 {
            self.entries.remove(0);
        }
        self.cursor = self.entries.len().saturating_sub(1);
    }

    fn commit(&mut self, pos: Position) {
        let previous = self.retained.replace(pos);
        if previous == Some(pos) && self.entries.get(self.cursor) == Some(&Page::Web(pos.index)) {
            return;
        }
        // The first visit to a shell page may be several web entries deep.
        if self.entries.is_empty() {
            for index in 0..=pos.index {
                self.push(Page::Web(index));
            }
            return;
        }
        if let Some(old) = previous {
            if pos.total == old.total
                && pos.index != old.index
                && (pos.traversal
                    || pos.index < old.index
                    || self.entries.get(self.cursor) == Some(&Page::Web(pos.index)))
            {
                // Forward/back from the page itself (including same-document
                // history). Ignore discarded branches after a shell navigation.
                if let Some(i) = self.entries.iter().position(|p| *p == Page::Web(pos.index)) {
                    self.cursor = i;
                    return;
                }
            }
            // A new document can replace the retained entry (e.g. when loading
            // the same URL). There must only be one live slot for that index.
            if old.index == pos.index
                && self.entries.get(self.cursor) != Some(&Page::Web(pos.index))
            {
                self.entries.truncate(self.cursor + 1);
                self.entries.retain(|p| *p != Page::Web(pos.index));
            }
        }
        self.push(Page::Web(pos.index));
    }

    fn can_step(&self, forward: bool) -> bool {
        if forward {
            self.cursor + 1 < self.entries.len()
        } else {
            self.cursor > 0
        }
    }
}

impl Tab {
    pub(super) fn can_step(&self, forward: bool) -> bool {
        if self.trail.entries.is_empty() {
            return !self.url.starts_with("gc://")
                && if forward { self.forward } else { self.back };
        }
        self.trail.can_step(forward)
    }

    pub(super) fn starting_navigation(&mut self, url: &str) {
        if gesus_core::is_extensions_url(url) || gesus_core::is_extensions_url(&self.url) {
            self.trail = History::default();
            self.back = false;
            self.forward = false;
            return;
        }
        let local = self.url.starts_with("gc://");
        if local && self.trail.entries.is_empty() {
            self.trail.push(Page::Shell(self.url.clone()));
        }
        if !local && url.starts_with("gc://") {
            if let Some(pos) = self.browser().as_ref().and_then(position) {
                self.trail.commit(pos);
            }
        }
        if url.starts_with("gc://") {
            self.trail.push(Page::Shell(url.into()));
        } else if self.url != url {
            self.trail.entries.truncate(self.trail.cursor + 1);
        }
    }

    pub(super) fn web_committed(&mut self) {
        if !self.trail.entries.is_empty() {
            if let Some(pos) = self.browser().as_ref().and_then(position) {
                self.trail.commit(pos);
            }
        }
    }

    pub(super) fn step(&mut self, forward: bool) {
        if !self.can_step(forward) {
            return;
        }
        if self.trail.entries.is_empty() {
            if let Some(b) = self.browser() {
                if forward {
                    b.go_forward()
                } else {
                    b.go_back()
                }
            }
            return;
        }
        let cursor = if forward {
            self.trail.cursor + 1
        } else {
            self.trail.cursor - 1
        };
        match self.trail.entries[cursor].clone() {
            Page::Shell(url) => {
                self.title = local_title(&url).into();
                self.url = url;
                self.favicon.clear();
                self.loading = false;
            }
            Page::Web(target) => {
                let Some(b) = self.browser() else { return };
                let Some(frame) = b.main_frame() else { return };
                let Some(pos) = position(&b) else { return };
                // Do not reload when crossing a shell boundary back to the live
                // document. A new web branch can have skipped retained entries.
                self.url = tab_text(&CefString::from(&frame.url()));
                self.title = b
                    .host()
                    .and_then(|h| h.visible_navigation_entry())
                    .map(|e| tab_text(&CefString::from(&e.title())))
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| self.url.clone());
                match target - pos.index {
                    0 => self.loading = b.is_loading() != 0,
                    -1 => b.go_back(),
                    1 => b.go_forward(),
                    delta => {
                        let script = format!("history.go({delta})");
                        frame.execute_java_script(Some(&CefString::from(script.as_str())), None, 0);
                    }
                }
            }
        }
        self.trail.cursor = cursor;
        self.revision += 1;
    }
}
