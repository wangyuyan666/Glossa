//! 窗口显示与待处理查询的载荷类型。

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

pub const MAIN_LABEL: &str = "main";
pub const SETTINGS_LABEL: &str = "settings";

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LookupPayload {
    pub text: String,
    /// 选中文本所在的上下文。PopClip 取词拿不到，恒为 None；
    /// 自建取词层（见 AGENTS.md 的阶段二 TODO）会填。
    pub context: Option<String>,
}

/// 显示并聚焦某个常驻窗口。窗口都是启动时建好、平时隐藏，这里只负责唤出来。
pub fn show(app: &AppHandle, label: &str) -> Result<()> {
    let window = app
        .get_webview_window(label)
        .with_context(|| format!("找不到 {label} 窗口"))?;
    window.show()?;
    window.unminimize().ok();
    window.set_focus()?;
    crate::first_mouse::allow(&window);
    Ok(())
}

/// 按需创建并显示设置窗口。
///
/// 设置窗口不随启动预建、关闭即销毁，平时不常驻 WKWebView 渲染进程与系统 AutoFill 进程。
pub fn show_settings(app: &AppHandle) -> Result<()> {
    if let Some(window) = app.get_webview_window(SETTINGS_LABEL) {
        window.show()?;
        window.unminimize().ok();
        window.set_focus()?;
        crate::first_mouse::allow(&window);
        return Ok(());
    }

    let title = if crate::config::load(app).ui_language.is_zh() {
        "Glossa 设置"
    } else {
        "Glossa Settings"
    };

    let window = WebviewWindowBuilder::new(
        app,
        SETTINGS_LABEL,
        WebviewUrl::App("index.html?w=settings".into()),
    )
    .title(title)
    .inner_size(860.0, 640.0)
    .min_inner_size(700.0, 500.0)
    .resizable(true)
    .center()
    .accept_first_mouse(true)
    .visible(false)
    .build()
    .context("创建 settings 窗口失败")?;

    crate::first_mouse::allow(&window);
    window.show()?;
    window.set_focus()?;
    Ok(())
}

pub fn show_main(app: &AppHandle) -> Result<()> {
    show(app, MAIN_LABEL)
}

/// 关闭并销毁设置窗口，释放其 WKWebView 进程。
pub fn close_settings(app: &AppHandle) -> Result<()> {
    if let Some(window) = app.get_webview_window(SETTINGS_LABEL) {
        window.close()?;
    }
    Ok(())
}

/// 隐藏主窗口，如果此前是从其他应用触发取词进来的，把焦点交回原应用。
pub fn dismiss_main(app: &AppHandle) -> Result<()> {
    let window = app
        .get_webview_window(MAIN_LABEL)
        .context("找不到 main 窗口")?;
    window.hide()?;
    if let Some(pid) = crate::state::take_previous_app(app) {
        crate::capture::activate_app(pid);
    }
    Ok(())
}

/// 切换主窗口显示/隐藏（供全局唤出快捷键与菜单栏使用）。
///
/// 唤出时用与 `present` 相同的临时置顶技巧绕过 macOS 后台抢焦点限制，并通知前端聚焦顶部查询框。
pub fn toggle_main(app: &AppHandle) -> Result<()> {
    let window = app
        .get_webview_window(MAIN_LABEL)
        .context("找不到 main 窗口")?;
    let visible = window.is_visible().unwrap_or(false);
    let focused = window.is_focused().unwrap_or(false);
    if visible && focused {
        return dismiss_main(app);
    }

    if !crate::capture::is_self_frontmost() {
        crate::state::set_previous_app(app, crate::capture::frontmost_app_pid());
    }

    window.set_always_on_top(true)?;
    window.show()?;
    window.unminimize().ok();
    window.set_focus()?;
    window.set_always_on_top(false)?;
    crate::first_mouse::allow(&window);

    let _ = app.emit_to(MAIN_LABEL, "focus-query", ());
    Ok(())
}

/// 唤出主窗口并把查询送过去。取词层（`server.rs`）的落点。
///
/// 这里不能只调 `show_main`：查询是 PopClip 发起的，那一刻前台 app 是别人，
/// 而 macOS 15 收紧了跨 app 激活，后台进程光靠 `set_focus()` 抢不到前台——
/// 窗口会显示但压在别人下面，用户以为没反应。
///
/// 办法是先临时置顶，把窗口 order 到最前，再撤销置顶：窗口已经在前面了，
/// 撤销不会把它压回去，也就不会变成一个永远盖住别人的窗口。
pub fn present(app: &AppHandle, payload: &LookupPayload) -> Result<()> {
    let window = app
        .get_webview_window(MAIN_LABEL)
        .context("找不到 main 窗口")?;

    window.set_always_on_top(true)?;
    window.show()?;
    window.unminimize().ok();
    window.set_focus()?;
    window.set_always_on_top(false)?;
    crate::first_mouse::allow(&window);

    app.emit_to(MAIN_LABEL, "lookup", payload.clone())?;
    Ok(())
}
