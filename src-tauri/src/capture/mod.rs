//! 阶段二：macOS 全局快捷键取词层。
//!
//! 两条取词路径（快捷键与 PopClip）并存不互斥。本模块负责：
//! - 前台应用识别与恢复激活（跳过前台是 Glossa 自己，按 Esc 退回原应用）
//! - 辅助功能权限检查与申请
//! - AX 优先取词与上下文截取，`Cmd+C` 剪贴板兜底

pub mod ax;
pub mod clipboard;
pub mod context;
pub mod permission;

use std::str::FromStr;

use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::config::Settings;
use crate::windows::{self, LookupPayload};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Selection {
    pub text: String,
    pub context: Option<String>,
}

/// 默认的全局取词快捷键。
pub const DEFAULT_SHORTCUT: &str = "CommandOrControl+Shift+E";
/// 默认的全局唤出/隐藏主窗口快捷键。
pub const DEFAULT_TOGGLE_SHORTCUT: &str = "CommandOrControl+Shift+G";

/// 根据配置同步全局快捷键注册状态（取词快捷键 + 唤出主窗口快捷键）。
///
/// 先清空已有注册再按新配置重新注册。`RegisterEventHotKey` 优先级低，
/// 快捷键被系统或其他应用占用时会注册失败——绝不静默吞掉，把错误存进状态并明确返回。
pub fn sync_shortcut(app: &AppHandle, settings: &Settings) -> Result<(), String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let capture_parsed = if settings.shortcut_enabled {
        let raw = settings.capture_shortcut.trim();
        let sc = Shortcut::from_str(raw).map_err(|e| {
            let msg = format!("取词快捷键「{raw}」格式无效：{e}");
            crate::state::set_shortcut_error(app, Some(msg.clone()));
            msg
        })?;
        Some((raw.to_string(), sc))
    } else {
        None
    };

    let toggle_parsed = if settings.toggle_shortcut_enabled {
        let raw = settings.toggle_shortcut.trim();
        let sc = Shortcut::from_str(raw).map_err(|e| {
            let msg = format!("唤出窗口快捷键「{raw}」格式无效：{e}");
            crate::state::set_shortcut_error(app, Some(msg.clone()));
            msg
        })?;
        Some((raw.to_string(), sc))
    } else {
        None
    };

    if let (Some((_, cap)), Some((_, tog))) = (&capture_parsed, &toggle_parsed) {
        if cap == tog {
            let msg = "取词快捷键与唤出窗口快捷键不能相同".to_string();
            crate::state::set_shortcut_error(app, Some(msg.clone()));
            return Err(msg);
        }
    }

    if let Some((raw, shortcut)) = capture_parsed {
        if let Err(e) = gs.on_shortcut(shortcut, |app, _shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }
            let app = app.clone();
            // 放到后台线程执行，避免阻塞热键回调线程（Cmd+C 兜底会短轮询剪贴板）。
            std::thread::spawn(move || trigger_lookup(&app));
        }) {
            let msg = format!("取词快捷键「{raw}」注册失败（可能已被系统或其他应用占用）：{e}");
            crate::state::set_shortcut_error(app, Some(msg.clone()));
            return Err(msg);
        }
        eprintln!("[capture] 已注册全局取词快捷键: {raw}");
    }

    if let Some((raw, shortcut)) = toggle_parsed {
        if let Err(e) = gs.on_shortcut(shortcut, |app, _shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }
            if let Err(err) = windows::toggle_main(app) {
                eprintln!("[capture] 切换主窗口失败: {err}");
            }
        }) {
            let _ = gs.unregister_all();
            let msg =
                format!("唤出窗口快捷键「{raw}」注册失败（可能已被系统或其他应用占用）：{e}");
            crate::state::set_shortcut_error(app, Some(msg.clone()));
            return Err(msg);
        }
        eprintln!("[capture] 已注册全局唤出窗口快捷键: {raw}");
    }

    crate::state::set_shortcut_error(app, None);
    Ok(())
}

/// 快捷键按下后的完整取词流程：
/// 跳过前台是 Glossa 自己 → 先取词（拿上下文）→ 再唤起主窗口。
fn trigger_lookup(app: &AppHandle) {
    if is_self_frontmost() {
        eprintln!("[capture] 前台是 Glossa 自己，跳过本次取词");
        return;
    }

    let frontmost_pid = frontmost_app_pid();
    let Some(selection) = capture_selection(frontmost_pid) else {
        eprintln!(
            "[capture] 未抓到选中文本（pid={:?}, trusted={}）",
            frontmost_pid,
            permission::is_trusted()
        );
        return;
    };

    eprintln!(
        "[capture] 取词成功: len={}, has_context={}",
        selection.text.chars().count(),
        selection.context.is_some()
    );

    crate::state::set_previous_app(app, frontmost_pid);

    let payload = LookupPayload {
        text: selection.text,
        context: selection.context,
    };
    crate::state::set_pending_lookup(app, payload.clone());

    if let Err(e) = windows::present(app, &payload) {
        eprintln!("[capture] 唤起主窗口失败: {e}");
    }
}

/// 尝试抓取当前前台应用的选中文本（含尽可能获取的上下文）。
///
/// 必须在唤起主窗口**之前**调用——先显示主窗口会让 Glossa 成为前台应用，
/// 接着读 AX 就会读到我们自己的窗口。
pub fn capture_selection(frontmost_pid: Option<i32>) -> Option<Selection> {
    if !permission::is_trusted() {
        return None;
    }

    if let Some(sel) = ax::capture(frontmost_pid) {
        return Some(sel);
    }

    clipboard::capture().map(|text| Selection {
        text,
        context: None,
    })
}

/// 供 PopClip 等外部取词入口在「未自带上下文」时顺手补全原句上下文。
///
/// 仅在已获辅助功能权限且前台不是 Glossa 自己时静默尝试（绝不弹权限框），
/// 并校验 AX 读到的选区或上下文确实包含目标词，避免焦点刚切走时串入无关句子。
pub fn capture_context_for(text: &str, frontmost_pid: Option<i32>) -> Option<String> {
    if !permission::is_trusted() {
        return None;
    }
    let sel = ax::capture(frontmost_pid)?;
    let ctx = sel.context?;
    if context_matches_text(text, &sel.text, &ctx) {
        Some(ctx)
    } else {
        None
    }
}

fn context_matches_text(target: &str, ax_text: &str, ctx: &str) -> bool {
    let target = target.trim().to_lowercase();
    if target.is_empty() {
        return false;
    }
    ax_text.trim().to_lowercase() == target || ctx.to_lowercase().contains(&target)
}

#[cfg(test)]
mod tests {
    use super::context_matches_text;

    #[test]
    fn accepts_matching_selection_or_containing_context() {
        assert!(context_matches_text(
            "resilient",
            "Resilient",
            "Teams stay resilient under pressure."
        ));
        assert!(context_matches_text(
            "under pressure",
            "pressure",
            "Teams stay resilient under pressure."
        ));
        assert!(!context_matches_text(
            "resilient",
            "different",
            "Completely unrelated sentence."
        ));
    }
}

/// 当前前台应用的 PID。
pub fn frontmost_app_pid() -> Option<i32> {
    #[cfg(target_os = "macos")]
    {
        macos_app::frontmost_app_pid()
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

/// 当前前台应用是否是 Glossa 自己（用于跳过用户在主窗口里误按取词快捷键）。
pub fn is_self_frontmost() -> bool {
    frontmost_app_pid() == Some(std::process::id() as i32)
}

/// 把焦点交回之前记录的前台应用（Esc 隐藏主窗口后回到刚才阅读的位置）。
pub fn activate_app(pid: i32) {
    #[cfg(target_os = "macos")]
    macos_app::activate_app(pid);
    #[cfg(not(target_os = "macos"))]
    let _ = pid;
}

#[cfg(target_os = "macos")]
mod macos_app {
    use objc2::msg_send;
    use objc2::rc::autoreleasepool;
    use objc2::runtime::{AnyClass, AnyObject, Bool};

    /// `NSApplicationActivateIgnoringOtherApps = 1 << 1`
    const ACTIVATE_IGNORING_OTHER_APPS: usize = 1 << 1;

    pub fn frontmost_app_pid() -> Option<i32> {
        autoreleasepool(|_| unsafe {
            let ws_cls = AnyClass::get(c"NSWorkspace")?;
            let ws: *mut AnyObject = msg_send![ws_cls, sharedWorkspace];
            if ws.is_null() {
                return None;
            }
            let app: *mut AnyObject = msg_send![ws, frontmostApplication];
            if app.is_null() {
                return None;
            }
            let pid: i32 = msg_send![app, processIdentifier];
            if pid > 0 {
                Some(pid)
            } else {
                None
            }
        })
    }

    pub fn activate_app(pid: i32) {
        if pid <= 0 || pid == std::process::id() as i32 {
            return;
        }
        autoreleasepool(|_| unsafe {
            let Some(cls) = AnyClass::get(c"NSRunningApplication") else {
                return;
            };
            let app: *mut AnyObject =
                msg_send![cls, runningApplicationWithProcessIdentifier: pid];
            if app.is_null() {
                return;
            }
            let _: Bool = msg_send![app, activateWithOptions: ACTIVATE_IGNORING_OTHER_APPS];
        });
    }
}
