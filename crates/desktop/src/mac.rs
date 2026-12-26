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
use objc2_foundation::ns_string;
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
    let (hide_title, quit_title) = if language == "en-US" {
        (ns_string!("Hide Gesus"), ns_string!("Quit Gesus"))
    } else {
        (ns_string!("隐藏 Gesus"), ns_string!("退出 Gesus"))
    };
    let bar = NSMenu::new(mtm);
    let item = NSMenuItem::new(mtm);
    bar.addItem(&item);
    let menu = NSMenu::initWithTitle(NSMenu::alloc(mtm), ns_string!("Gesus"));
    item.setSubmenu(Some(&menu));
    // SAFETY: both selectors are standard NSApplication action methods
    // accepting a single object. NSApp outlives the menu it owns.
    unsafe {
        let hide = menu.addItemWithTitle_action_keyEquivalent(
            hide_title,
            Some(sel!(hide:)),
            ns_string!("h"),
        );
        hide.setTarget(Some(&app));
        menu.addItem(&NSMenuItem::separatorItem(mtm));
        let quit = menu.addItemWithTitle_action_keyEquivalent(
            quit_title,
            Some(sel!(terminate:)),
            ns_string!("q"),
        );
        quit.setTarget(Some(&app));
    }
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
            if !item.isAlternate() && matches!(key.as_str(), "q" | "h") {
                menu.insert(key, item.title().to_string().into());
            }
        }
    }
    serde_json::json!({
        "active": app.isActive(),
        "key": w.isKeyWindow(),
        "on_top": window.is_always_on_top() != 0 || w.level() > 0,
        "visible": w.isVisible(),
        "isolated": background_test() && w.ignoresMouseEvents() && w.alphaValue() == 0.0 && w.level() < 0
            && app.activationPolicy() == objc2_app_kit::NSApplicationActivationPolicy::Prohibited,
        "menu": menu,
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
