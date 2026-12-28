// Adapted from tauri-apps/cef-rs cefsimple, Apache-2.0 OR MIT.

use cef::application_mac::{CefAppProtocol, CrAppControlProtocol, CrAppProtocol};
use objc2::{
    define_class, extern_methods, msg_send,
    rc::Retained,
    runtime::{AnyObject, Bool, NSObject, NSObjectProtocol, ProtocolObject},
    sel, ClassType, DefinedClass, MainThreadMarker, MainThreadOnly,
};
use objc2_app_kit::{
    NSApp, NSApplication, NSApplicationDelegate, NSApplicationTerminateReply, NSEvent,
    NSEventModifierFlags, NSEventType, NSMenu, NSMenuItem,
};
#[cfg(debug_assertions)]
use objc2_foundation::ns_string;
use objc2_foundation::NSString;
use std::cell::Cell;

define_class! {
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    pub struct SimpleAppDelegate;

    unsafe impl NSObjectProtocol for SimpleAppDelegate {}

    unsafe impl NSApplicationDelegate for SimpleAppDelegate {
        #[unsafe(method(applicationShouldTerminate:))]
        unsafe fn application_should_terminate(&self, _sender: &NSApplication) -> NSApplicationTerminateReply {
            crate::engine::request_quit();
            NSApplicationTerminateReply::TerminateCancel
        }

        #[unsafe(method(applicationShouldHandleReopen:hasVisibleWindows:))]
        unsafe fn application_should_handle_reopen(&self, _sender: &NSApplication, _has_visible_windows: Bool) -> Bool {
            crate::engine::show_window();
            Bool::NO
        }

        #[unsafe(method(applicationSupportsSecureRestorableState:))]
        unsafe fn application_supports_secure_restorable_state(&self, _sender: &NSApplication) -> Bool {
            Bool::YES
        }
    }
}

impl SimpleAppDelegate {
    fn new(mtm: MainThreadMarker) -> Retained<Self> {
        let this = SimpleAppDelegate::alloc(mtm).set_ivars(());
        unsafe { msg_send![super(this), init] }
    }
}

#[derive(Default)]
pub struct SimpleApplicationIvars {
    handling_send_event: Cell<Bool>,
}

define_class!(
    #[unsafe(super(NSApplication))]
    #[ivars = SimpleApplicationIvars]
    pub struct SimpleApplication;

    impl SimpleApplication {
        #[unsafe(method(sendEvent:))]
        unsafe fn send_event(&self, event: &NSEvent) {
            if event.r#type() == NSEventType::KeyDown && is_quit_shortcut(event) {
                if !event.isARepeat() {
                    crate::engine::request_quit();
                }
                return;
            }
            let was_sending_event = self.is_handling_send_event();
            if !was_sending_event {
                self.set_handling_send_event(true);
            }

            let _: () = msg_send![super(self), sendEvent:event];

            if !was_sending_event {
                self.set_handling_send_event(false);
            }
        }

        #[unsafe(method(gesusCommand:))]
        fn gesus_command(&self, item: &NSMenuItem) {
            let Some(action) = item.representedObject() else { return };
            if let Some(name) = action.downcast_ref::<NSString>() {
                let flags = item.keyEquivalentModifierMask();
                crate::engine::menu_command(&name.to_string(),
                    flags.contains(NSEventModifierFlags::Shift),
                    flags.contains(NSEventModifierFlags::Option));
            }
        }

        #[unsafe(method(terminate:))]
        unsafe fn terminate(&self, _sender: Option<&AnyObject>) {
            crate::engine::request_quit();
        }

        // Chromium sends cancelTerminate: when a beforeunload dialog is dismissed.
        #[unsafe(method(cancelTerminate:))]
        unsafe fn cancel_terminate(&self, _sender: Option<&AnyObject>) {
            crate::engine::cancel_quit();
        }
    }

    unsafe impl CrAppControlProtocol for SimpleApplication {
        #[unsafe(method(setHandlingSendEvent:))]
        unsafe fn _set_handling_send_event(&self, handling_send_event: Bool) {
            self.ivars().handling_send_event.set(handling_send_event);
        }
    }

    unsafe impl CrAppProtocol for SimpleApplication {
        #[unsafe(method(isHandlingSendEvent))]
        unsafe fn _is_handling_send_event(&self) -> Bool {
            self.ivars().handling_send_event.get()
        }
    }

    unsafe impl CefAppProtocol for SimpleApplication {}
);

impl SimpleApplication {
    extern_methods! {
        #[unsafe(method(sharedApplication))]
        fn shared_application() -> Retained<Self>;

        #[unsafe(method(setHandlingSendEvent:))]
        fn set_handling_send_event(&self, handling_send_event: bool);

        #[unsafe(method(isHandlingSendEvent))]
        fn is_handling_send_event(&self) -> bool;
    }
}

fn is_quit_shortcut(event: &NSEvent) -> bool {
    let modifiers = NSEventModifierFlags::Command
        | NSEventModifierFlags::Control
        | NSEventModifierFlags::Option
        | NSEventModifierFlags::Shift;
    (event.modifierFlags() & modifiers) == NSEventModifierFlags::Command
        && event
            .charactersIgnoringModifiers()
            .is_some_and(|s| s.to_string().eq_ignore_ascii_case("q"))
}

pub fn is_active() -> bool {
    MainThreadMarker::new().is_some_and(|mtm| NSApp(mtm).isActive())
}

pub fn install_menu(language: &str) {
    let mtm = MainThreadMarker::new().expect("Menus are installed on the main thread");
    let app = NSApp(mtm);
    type Flags = NSEventModifierFlags;
    let cmd = Flags::Command;
    let shift = cmd | Flags::Shift;
    let opt = cmd | Flags::Option;
    let label = |zh: &str, en: &str| NSString::from_str(if language == "en-US" { en } else { zh });
    let bar = NSMenu::new(mtm);
    let section = |zh: &str, en: &str| {
        let item = NSMenuItem::new(mtm);
        let title = label(zh, en);
        item.setTitle(&title);
        bar.addItem(&item);
        let menu = NSMenu::initWithTitle(NSMenu::alloc(mtm), &title);
        item.setSubmenu(Some(&menu));
        menu
    };
    let separator = |menu: &NSMenu| menu.addItem(&NSMenuItem::separatorItem(mtm));
    let native = |menu: &NSMenu, zh: &str, en: &str, key: &str, flags: Flags, selector| {
        // SAFETY: each selector below accepts one sender. Nil targets use the
        // current AppKit first responder, including native file and save panels.
        let item = unsafe {
            menu.addItemWithTitle_action_keyEquivalent(
                &label(zh, en),
                Some(selector),
                &NSString::from_str(key),
            )
        };
        item.setKeyEquivalentModifierMask(flags);
        item
    };
    let action = |menu: &NSMenu, zh: &str, en: &str, key: &str, flags: Flags, name: &str| {
        let item = native(menu, zh, en, key, flags, sel!(gesusCommand:));
        // SAFETY: NSApp owns the menu. representedObject retains the command
        // name, which never contains page text or a URL from a website.
        unsafe {
            item.setTarget(Some(&app));
            item.setRepresentedObject(Some(&NSString::from_str(name)));
        }
    };
    let menu = section("Gesus", "Gesus");
    action(
        &menu,
        "关于 Gesus",
        "About Gesus",
        "",
        cmd,
        "gc://settings/about",
    );
    action(&menu, "设置…", "Settings…", ",", cmd, ",");
    separator(&menu);
    native(&menu, "隐藏 Gesus", "Hide Gesus", "h", cmd, sel!(hide:));
    native(
        &menu,
        "隐藏其他",
        "Hide Others",
        "h",
        opt,
        sel!(hideOtherApplications:),
    );
    native(
        &menu,
        "显示全部",
        "Show All",
        "",
        cmd,
        sel!(unhideAllApplications:),
    );
    separator(&menu);
    native(
        &menu,
        "退出 Gesus",
        "Quit Gesus",
        "q",
        cmd,
        sel!(terminate:),
    );

    let file = section("文件", "File");
    action(&file, "新建标签页", "New Tab", "t", cmd, "t");
    action(&file, "新建窗口", "New Window", "n", cmd, "n");
    action(&file, "新建隐私窗口", "New Private Window", "n", shift, "n");
    separator(&file);
    action(&file, "关闭标签页", "Close Tab", "w", cmd, "w");
    action(&file, "关闭窗口", "Close Window", "w", shift, "w");
    separator(&file);
    action(&file, "网页另存为…", "Save Page As…", "s", cmd, "s");
    action(&file, "打印…", "Print…", "p", cmd, "p");

    let edit = section("编辑", "Edit");
    native(&edit, "撤销", "Undo", "z", cmd, sel!(undo:));
    native(&edit, "重做", "Redo", "z", shift, sel!(redo:));
    separator(&edit);
    native(&edit, "剪切", "Cut", "x", cmd, sel!(cut:));
    native(&edit, "复制", "Copy", "c", cmd, sel!(copy:));
    native(&edit, "粘贴", "Paste", "v", cmd, sel!(paste:));
    native(
        &edit,
        "粘贴并匹配样式",
        "Paste and Match Style",
        "v",
        shift,
        sel!(pasteAndMatchStyle:),
    );
    native(&edit, "删除", "Delete", "", cmd, sel!(delete:));
    native(&edit, "全选", "Select All", "a", cmd, sel!(selectAll:));
    separator(&edit);
    action(&edit, "查找…", "Find…", "f", cmd, "f");
    native(
        &edit,
        "表情与符号",
        "Emoji & Symbols",
        "",
        cmd,
        sel!(orderFrontCharacterPalette:),
    );

    let view = section("显示", "View");
    action(&view, "重新加载", "Reload This Page", "r", cmd, "r");
    action(
        &view,
        "强制重新加载",
        "Force Reload This Page",
        "r",
        shift,
        "r",
    );
    separator(&view);
    action(&view, "实际大小", "Actual Size", "0", cmd, "0");
    action(&view, "放大", "Zoom In", "=", cmd, "=");
    action(&view, "缩小", "Zoom Out", "-", cmd, "-");
    action(
        &view,
        "切换全屏",
        "Toggle Full Screen",
        "f",
        cmd | Flags::Control,
        "F11",
    );
    separator(&view);
    action(&view, "开发者工具", "Developer Tools", "i", opt, "F12");

    let history = section("历史记录", "History");
    action(&history, "后退", "Back", "[", cmd, "BrowserBack");
    action(&history, "前进", "Forward", "]", cmd, "BrowserForward");
    action(
        &history,
        "重新打开关闭的标签页",
        "Reopen Closed Tab",
        "t",
        shift,
        "t",
    );
    separator(&history);
    action(
        &history,
        "显示完整历史记录",
        "Show Full History",
        "y",
        cmd,
        "y",
    );
    action(&history, "下载内容", "Downloads", "j", shift, "j");
    let bookmarks = section("书签", "Bookmarks");
    action(
        &bookmarks,
        "将此页加入书签",
        "Bookmark This Tab",
        "d",
        cmd,
        "d",
    );
    action(
        &bookmarks,
        "显示书签栏",
        "Show Bookmarks Bar",
        "b",
        shift,
        "b",
    );
    action(&bookmarks, "书签管理器", "Bookmark Manager", "b", opt, "b");
    action(
        &bookmarks,
        "稍后阅读",
        "Reading List",
        "",
        cmd,
        "gc://reading",
    );
    let tab = section("标签页", "Tab");
    action(&tab, "搜索标签页", "Search Tabs", "a", shift, "a");
    action(
        &tab,
        "选择上一个标签页",
        "Select Previous Tab",
        "\u{f702}",
        opt,
        "PreviousTab",
    );
    action(
        &tab,
        "选择下一个标签页",
        "Select Next Tab",
        "\u{f703}",
        opt,
        "NextTab",
    );
    action(&tab, "定位到地址栏", "Focus Address Bar", "l", cmd, "l");
    let window = section("窗口", "Window");
    native(
        &window,
        "最小化",
        "Minimize",
        "m",
        cmd,
        sel!(performMiniaturize:),
    );
    native(&window, "缩放", "Zoom", "", cmd, sel!(performZoom:));
    native(
        &window,
        "前置全部窗口",
        "Bring All to Front",
        "",
        cmd,
        sel!(arrangeInFront:),
    );
    let help = section("帮助", "Help");
    action(
        &help,
        "关于 Gesus",
        "About Gesus",
        "",
        cmd,
        "gc://settings/about",
    );
    app.setMainMenu(Some(&bar));
}

pub fn setup_simple_application() {
    // SAFETY: mtm ensures that here is the main thread.
    let _ = SimpleApplication::shared_application();
    #[cfg(debug_assertions)]
    if background_test() {
        let app = NSApp(MainThreadMarker::new().unwrap());
        assert!(app.setActivationPolicy(objc2_app_kit::NSApplicationActivationPolicy::Prohibited));
    }

    assert!(
        NSApp(MainThreadMarker::new().expect("Not running on the main thread"))
            .isKindOfClass(SimpleApplication::class())
    );
}

#[cfg(debug_assertions)]
pub(crate) fn background_test() -> bool {
    std::env::args().any(|a| a == "--gesus-background-test")
        && std::env::args().any(|a| a == "--use-mock-keychain")
}

#[cfg(debug_assertions)]
fn native_window(window: &cef::Window) -> Option<Retained<objc2_app_kit::NSWindow>> {
    use cef::ImplWindow;
    // SAFETY: On macOS CefWindowHandle is an NSView pointer. Its owner
    // remains alive for this call on the main thread.
    let view = unsafe {
        window
            .window_handle()
            .cast::<objc2_app_kit::NSView>()
            .as_ref()
    }?;
    view.window()
}

#[cfg(debug_assertions)]
pub fn prepare_test_window(window: &cef::Window) {
    if background_test() {
        let w = native_window(window).expect("Missing test NSWindow");
        // Hidden windows drop AppKit mouse events.
        w.setCanHide(false);
        w.setIgnoresMouseEvents(true);
        w.setAlphaValue(0.0);
        w.setLevel(-1);
    }
}

#[cfg(debug_assertions)]
pub fn test_state(window: &cef::Window) -> serde_json::Value {
    use cef::ImplWindow;
    let app = NSApp(MainThreadMarker::new().unwrap());
    let Some(w) = native_window(window) else {
        return serde_json::Value::Null;
    };
    let mut menu = serde_json::Map::new();
    if let Some(items) = app
        .mainMenu()
        .and_then(|m| m.itemAtIndex(0))
        .and_then(|i| i.submenu())
    {
        for item in items.itemArray().iter() {
            let key = item.keyEquivalent().to_string();
            if item.keyEquivalentModifierMask() == NSEventModifierFlags::Command
                && matches!(key.as_str(), "q" | "h")
            {
                menu.insert(key, item.title().to_string().into());
            }
        }
    }
    let menus = app.mainMenu().map(|bar| {
        bar.itemArray()
            .iter()
            .filter_map(|item| item.submenu())
            .map(|sub| {
                let entries = sub
                    .itemArray()
                    .iter()
                    .filter(|item| !item.isHidden())
                    .map(|item| item.title().to_string())
                    .collect::<Vec<_>>();
                (sub.title().to_string(), entries)
            })
            .collect::<std::collections::BTreeMap<_, _>>()
    });
    serde_json::json!({
        "active": app.isActive(),
        "key": w.isKeyWindow(),
        "on_top": window.is_always_on_top() != 0 || w.level() > 0,
        "visible": w.isVisible(),
        "isolated": background_test() && w.ignoresMouseEvents() && w.alphaValue() == 0.0 && w.level() < 0
            && app.activationPolicy() == objc2_app_kit::NSApplicationActivationPolicy::Prohibited,
        "menu": menu,
        "menus": menus,
    })
}

#[cfg(debug_assertions)]
pub fn test_pointer(window: &cef::Window, x: i32, y: i32, move_only: bool, right: bool) {
    use objc2_foundation::{NSPoint, NSProcessInfo};
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let Some(root) = native_window(window) else {
        return;
    };
    let local = NSPoint::new(x.into(), root.frame().size.height - f64::from(y));
    let (down, up) = if right {
        (NSEventType::RightMouseDown, NSEventType::RightMouseUp)
    } else {
        (NSEventType::LeftMouseDown, NSEventType::LeftMouseUp)
    };
    let mouse_event = NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure;
    for kind in [NSEventType::MouseMoved, down, up] {
        if let Some(event) = mouse_event(
            kind,
            local,
            NSEventModifierFlags::empty(),
            NSProcessInfo::processInfo().systemUptime(),
            root.windowNumber(),
            None,
            0,
            isize::from(kind != NSEventType::MouseMoved),
            if kind == down { 1.0 } else { 0.0 },
        ) {
            NSApp(mtm).postEvent_atStart(&event, false);
        }
        if move_only {
            break;
        }
    }
}

#[cfg(debug_assertions)]
pub fn test_select_all(window: &cef::Window) -> bool {
    // A background-test window is intentionally never key. Route the real
    // menu item to this window's responder chain instead of NSApp.keyWindow.
    let app = NSApp(MainThreadMarker::new().unwrap());
    let Some(responder) = native_window(window).and_then(|w| w.firstResponder()) else {
        return false;
    };
    let Some(bar) = app.mainMenu() else {
        return false;
    };
    for menu in bar.itemArray().iter().filter_map(|i| i.submenu()) {
        for item in menu.itemArray().iter() {
            if item.keyEquivalentModifierMask() == NSEventModifierFlags::Command
                && *item.keyEquivalent() == *ns_string!("a")
                && item.action() == Some(sel!(selectAll:))
            {
                // SAFETY: selectAll: accepts a single sender, the menu item.
                return unsafe { responder.tryToPerform_with(sel!(selectAll:), Some(&item)) };
            }
        }
    }
    false
}

#[cfg(debug_assertions)]
pub fn test_quit_shortcut(window: &cef::Window) {
    use objc2_foundation::{NSPoint, NSProcessInfo};
    let Some(root) = native_window(window) else {
        return;
    };
    let key_event = NSEvent::keyEventWithType_location_modifierFlags_timestamp_windowNumber_context_characters_charactersIgnoringModifiers_isARepeat_keyCode;
    let Some(event) = key_event(
        NSEventType::KeyDown,
        NSPoint::default(),
        NSEventModifierFlags::Command,
        NSProcessInfo::processInfo().systemUptime(),
        root.windowNumber(),
        None,
        ns_string!("q"),
        ns_string!("q"),
        false,
        12,
    ) else {
        return;
    };
    NSApp(MainThreadMarker::new().unwrap()).postEvent_atStart(&event, false);
}

pub fn setup_simple_app_delegate(language: &str) -> Retained<SimpleAppDelegate> {
    let mtm = MainThreadMarker::new().expect("Not running on the main thread");

    let simple_delegate = SimpleAppDelegate::new(mtm);
    let delegate_proto =
        ProtocolObject::<dyn NSApplicationDelegate>::from_retained(simple_delegate.clone());
    let app = NSApp(MainThreadMarker::new().expect("Not running on the main thread"));
    assert!(app.isKindOfClass(SimpleApplication::class()));
    app.setDelegate(Some(&delegate_proto));
    assert!(app
        .delegate()
        .unwrap()
        .isKindOfClass(SimpleAppDelegate::class()));

    install_menu(language);
    simple_delegate
}
