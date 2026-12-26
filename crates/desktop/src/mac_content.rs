//! CEF panels share the shell's NSWindow and responder chain.
use super::*;

pub(super) struct ContentLayer {
    panel: Panel,
    viewport: Panel,
    target: Viewport,
}

wrap_panel_delegate! {
    struct ContentSize { target: Viewport }
    impl ViewDelegate {
        fn preferred_size(&self, _view: Option<&mut View>) -> Size {
            let bounds = self.target.borrow();
            Size { width: bounds.width, height: bounds.height }
        }
    }
    impl PanelDelegate {}
}

wrap_panel_delegate! {
    struct LayerLayout { target: Viewport }
    impl ViewDelegate {
        fn on_layout_changed(&self, view: Option<&mut View>, _bounds: Option<&Rect>) {
            if let Some(view) = view {
                native_tools::fit_manager(view, &self.target.borrow());
            }
        }
    }
    impl PanelDelegate {}
}

impl ContentLayer {
    pub(super) fn attach(
        window: &Window,
        view: &BrowserView,
        bounds: &Rect,
    ) -> Result<Self, String> {
        let target = Viewport::new(RefCell::new(bounds.clone()));
        let mut layout = LayerLayout::new(target.clone());
        let panel = panel_create(Some(&mut layout)).ok_or("无法创建网页区域")?;
        panel.set_visible(0);
        // The inner panel shields the renderer from FillLayout's intermediate full-window size.
        panel
            .set_to_box_layout(Some(&BoxLayoutSettings::default()))
            .ok_or("无法创建网页布局")?;
        let mut size = ContentSize::new(target.clone());
        let viewport = panel_create(Some(&mut size)).ok_or("无法创建网页视图")?;
        viewport.set_to_fill_layout();
        panel.set_bounds(Some(bounds));
        window.add_child_view(Some(&mut View::from(&panel)));
        panel.add_child_view(Some(&mut View::from(&viewport)));
        viewport.add_child_view(Some(&mut View::from(view)));
        panel.layout();
        Ok(Self {
            panel,
            viewport,
            target,
        })
    }

    pub(super) fn is_valid(&self) -> i32 {
        self.panel.is_valid()
    }
    pub(super) fn bounds(&self) -> Rect {
        self.panel.bounds()
    }
    pub(super) fn is_visible(&self) -> i32 {
        self.panel.is_visible()
    }
    pub(super) fn set_bounds(&self, bounds: Option<&Rect>) {
        if let Some(bounds) = bounds {
            *self.target.borrow_mut() = bounds.clone();
            self.viewport.invalidate_layout();
            native_tools::fit_manager(&View::from(&self.panel), bounds);
            self.panel.layout();
        }
    }
    pub(super) fn set_visible(&self, visible: i32) {
        if self.panel.is_visible() != visible {
            self.panel.set_visible(visible);
        }
    }
    pub(super) fn raise(&self, window: &Window) {
        if self.is_valid() != 0 {
            window.reorder_child_view(Some(&mut View::from(&self.panel)), -1);
        }
    }
    pub(super) fn destroy(&self) {
        self.set_visible(0);
        self.viewport.remove_all_child_views();
        self.panel.remove_all_child_views();
        if let Some(window) = self.panel.window() {
            window.remove_child_view(Some(&mut View::from(&self.panel)));
        }
    }
}
