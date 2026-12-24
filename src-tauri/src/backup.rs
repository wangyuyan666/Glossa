//! 配置与学习数据的单文件 JSON 备份与恢复。
//!
//! 备份文件包含：
//! - `settings`：服务配置、角色绑定、自定义提示词模板、快捷键、发音与欧路配置
//! - `history`：全部查询历史、多轮追问与词级收藏/欧路标记
//!
//! 支持「脱敏导出」（清空 API Key 与欧路 Token）；恢复脱敏备份时自动保留本机已有同名
//! 服务的密钥，避免误把本机密钥清空。

use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::config::{self, Settings};
use crate::history::{self, History, HistorySnapshot, ImportHistoryStats};

pub const BACKUP_VERSION: u32 = 1;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BackupBundle {
    pub version: u32,
    pub exported_at: i64,
    #[serde(default = "default_true")]
    pub includes_secrets: bool,
    pub settings: Settings,
    #[serde(default)]
    pub history: HistorySnapshot,
}

fn default_true() -> bool {
    true
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ExportOutcome {
    pub path: String,
    pub lookups: usize,
    pub turns: usize,
    pub word_flags: usize,
    pub includes_secrets: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportOutcome {
    pub lookups: usize,
    pub turns: usize,
    pub word_flags: usize,
    pub includes_secrets: bool,
}

fn strip_secrets(mut settings: Settings) -> Settings {
    for provider in &mut settings.providers {
        provider.api_key.clear();
    }
    settings.eudic.token.clear();
    settings.sync.token.clear();
    settings
}

/// 恢复不含密钥的脱敏备份时，尽量保留本机已有的 API Key 和欧路 Token。
fn merge_missing_secrets(mut incoming: Settings, existing: &Settings) -> Settings {
    let existing_by_id: HashMap<&str, &str> = existing
        .providers
        .iter()
        .filter(|p| !p.api_key.is_empty())
        .map(|p| (p.id.as_str(), p.api_key.as_str()))
        .collect();
    let existing_by_url: HashMap<&str, &str> = existing
        .providers
        .iter()
        .filter(|p| !p.api_key.is_empty())
        .map(|p| (p.base_url.trim(), p.api_key.as_str()))
        .collect();

    for provider in &mut incoming.providers {
        if provider.api_key.is_empty() {
            if let Some(&key) = existing_by_id
                .get(provider.id.as_str())
                .or_else(|| existing_by_url.get(provider.base_url.trim()))
            {
                provider.api_key = key.to_string();
            }
        }
    }

    if incoming.eudic.token.is_empty() && !existing.eudic.token.is_empty() {
        incoming.eudic.token = existing.eudic.token.clone();
    }

    if incoming.sync.token.is_empty() && !existing.sync.token.is_empty() {
        incoming.sync.token = existing.sync.token.clone();
    }

    incoming
}

/// 构造备份对象。纯函数，便于单测。
pub fn build_bundle(
    settings: Settings,
    history: HistorySnapshot,
    include_secrets: bool,
) -> BackupBundle {
    let settings = if include_secrets {
        settings
    } else {
        strip_secrets(settings)
    };
    BackupBundle {
        version: BACKUP_VERSION,
        exported_at: history::now_ms(),
        includes_secrets: include_secrets,
        settings,
        history,
    }
}

/// 解析并校验备份 JSON。
pub fn parse_bundle(raw: &str) -> Result<BackupBundle> {
    let bundle: BackupBundle =
        serde_json::from_str(raw).context("备份文件格式无效，不是合法的 Glossa 备份 JSON")?;
    if bundle.version == 0 || bundle.version > BACKUP_VERSION {
        bail!("不支持的备份版本：v{}（当前支持 v{}）", bundle.version, BACKUP_VERSION);
    }
    Ok(bundle)
}

fn backup_filename() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or_default();
    // 转为 UTC+0 的 YYYYMMDD-HHMMSS（无额外依赖，比裸时间戳易读）。
    let days = secs.div_euclid(86_400);
    let sod = secs.rem_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    let hh = sod / 3600;
    let mm = (sod % 3600) / 60;
    let ss = sod % 60;
    format!("glossa-backup-{y:04}{m:02}{d:02}-{hh:02}{mm:02}{ss:02}.json")
}

/// Howard Hinnant 算法：从 1970-01-01 起的天数换算公历 (year, month, day)。
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = (if mp < 10 { mp + 3 } else { mp - 9 }) as u32;
    let y = y + if m <= 2 { 1 } else { 0 };
    (y, m, d)
}

/// 在主线程弹出 macOS 原生保存对话框（可自由选择目录与文件名）。
/// 用户点取消时返回 `Ok(None)`。
pub async fn pick_export_path(
    app: &AppHandle,
    default_name: &str,
    title: &str,
) -> Result<Option<PathBuf>> {
    #[cfg(target_os = "macos")]
    {
        let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
        let default_name = default_name.to_string();
        let title = title.to_string();
        app.run_on_main_thread(move || {
            let picked = macos_dialog::save_panel(&default_name, &title);
            let _ = tx.send(picked);
        })
        .context("无法在主线程打开保存对话框")?;
        rx.await.context("等待保存对话框结果失败")
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = title;
        let dir = config::config_dir(app)?;
        Ok(Some(dir.join(default_name)))
    }
}

#[cfg(target_os = "macos")]
mod macos_dialog {
    use std::ffi::{c_char, CStr, CString};
    use std::path::PathBuf;

    use objc2::msg_send;
    use objc2::rc::autoreleasepool;
    use objc2::runtime::{AnyClass, AnyObject, Bool};

    /// `NSModalResponseOK = 1`
    const NS_MODAL_RESPONSE_OK: isize = 1;

    unsafe fn nsstring(s: &str) -> *mut AnyObject {
        let Some(cls) = AnyClass::get(c"NSString") else {
            return std::ptr::null_mut();
        };
        let Ok(cstr) = CString::new(s) else {
            return std::ptr::null_mut();
        };
        msg_send![cls, stringWithUTF8String: cstr.as_ptr()]
    }

    pub fn save_panel(default_name: &str, title_str: &str) -> Option<PathBuf> {
        autoreleasepool(|_| unsafe {
            let cls = AnyClass::get(c"NSSavePanel")?;
            let panel: *mut AnyObject = msg_send![cls, savePanel];
            if panel.is_null() {
                return None;
            }

            let title = nsstring(title_str);
            if !title.is_null() {
                let _: () = msg_send![panel, setTitle: title];
            }
            let name = nsstring(default_name);
            if !name.is_null() {
                let _: () = msg_send![panel, setNameFieldStringValue: name];
            }
            let _: () = msg_send![panel, setCanCreateDirectories: Bool::YES];

            let response: isize = msg_send![panel, runModal];
            if response != NS_MODAL_RESPONSE_OK {
                return None;
            }

            let url: *mut AnyObject = msg_send![panel, URL];
            if url.is_null() {
                return None;
            }
            let path_obj: *mut AnyObject = msg_send![url, path];
            if path_obj.is_null() {
                return None;
            }
            let ptr: *const c_char = msg_send![path_obj, UTF8String];
            if ptr.is_null() {
                return None;
            }
            let path = CStr::from_ptr(ptr).to_str().ok()?;
            Some(PathBuf::from(path))
        })
    }
}

/// 弹出保存对话框让用户选择导出目录与文件名，写入备份 JSON。
/// 用户取消时返回 `Ok(None)`；含密钥的备份文件收紧权限到 0600。
pub async fn export_to_file(
    app: &AppHandle,
    history: &History,
    include_secrets: bool,
) -> Result<Option<ExportOutcome>> {
    let settings = config::load(app);
    let default_name = backup_filename();
    let title = if settings.ui_language.is_zh() {
        "导出 Glossa 备份"
    } else {
        "Export Glossa Backup"
    };
    let Some(path) = pick_export_path(app, &default_name, title).await? else {
        return Ok(None);
    };

    let snapshot = history::export_snapshot(history)?;
    let lookups = snapshot.lookups.len();
    let turns = snapshot.turns.len();
    let word_flags = snapshot.word_flags.len();

    let bundle = build_bundle(settings, snapshot, include_secrets);
    let json = serde_json::to_string_pretty(&bundle).context("序列化备份失败")?;

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .with_context(|| format!("创建导出目录失败: {}", parent.display()))?;
    }
    fs::write(&path, json).with_context(|| format!("写入备份文件失败: {}", path.display()))?;

    #[cfg(unix)]
    if include_secrets {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = fs::metadata(&path) {
            let mut perms = meta.permissions();
            perms.set_mode(0o600);
            let _ = fs::set_permissions(&path, perms);
        }
    }

    Ok(Some(ExportOutcome {
        path: path.display().to_string(),
        lookups,
        turns,
        word_flags,
        includes_secrets: include_secrets,
    }))
}

/// 从 JSON 字符串恢复配置与历史。
pub fn import_from_json(
    app: &AppHandle,
    history: &History,
    raw: &str,
    replace: bool,
) -> Result<ImportOutcome> {
    let bundle = parse_bundle(raw)?;
    let existing = config::load(app);

    let next_settings = if bundle.includes_secrets {
        bundle.settings
    } else {
        merge_missing_secrets(bundle.settings, &existing)
    };

    let stats: ImportHistoryStats = history::import_snapshot(history, &bundle.history, replace)?;

    config::save(app, &next_settings)?;
    if let Err(e) = crate::capture::sync_shortcut(app, &next_settings) {
        eprintln!("[backup] 恢复后同步全局快捷键失败: {e}");
    }

    Ok(ImportOutcome {
        lookups: stats.lookups,
        turns: stats.turns,
        word_flags: stats.word_flags,
        includes_secrets: bundle.includes_secrets,
    })
}

/// 在 Finder 中定位指定文件。
pub fn reveal_in_finder(path: &str) -> Result<()> {
    #[cfg(target_os = "macos")]
    {
        let status = Command::new("open")
            .args(["-R", path])
            .status()
            .context("无法打开 Finder")?;
        if !status.success() {
            bail!("在 Finder 中显示文件失败");
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = path;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::{EudicConfig, Protocol, Provider, SyncConfig};

    fn sample_settings() -> Settings {
        Settings {
            providers: vec![Provider {
                id: "p1".into(),
                name: "DeepSeek".into(),
                protocol: Protocol::Openai,
                base_url: "https://api.deepseek.com/v1".into(),
                api_key: "sk-secret".into(),
                max_tokens: None,
            }],
            eudic: EudicConfig {
                token: "NIS secret-token".into(),
                wordbook_id: "0".into(),
            },
            sync: SyncConfig {
                worker_url: "https://glossa-sync.example.workers.dev".into(),
                token: "sync-secret".into(),
            },
            ..Settings::default()
        }
    }

    #[test]
    fn redacts_secrets_when_requested() {
        let bundle = build_bundle(sample_settings(), HistorySnapshot::default(), false);
        assert!(!bundle.includes_secrets);
        assert_eq!(bundle.settings.providers[0].api_key, "");
        assert_eq!(bundle.settings.eudic.token, "");
        assert_eq!(bundle.settings.eudic.wordbook_id, "0");
        assert_eq!(bundle.settings.sync.token, "");
        assert_eq!(
            bundle.settings.sync.worker_url,
            "https://glossa-sync.example.workers.dev"
        );
    }

    #[test]
    fn preserves_local_secrets_when_importing_redacted_backup() {
        let existing = sample_settings();
        let redacted = build_bundle(sample_settings(), HistorySnapshot::default(), false);
        let merged = merge_missing_secrets(redacted.settings, &existing);

        assert_eq!(merged.providers[0].api_key, "sk-secret");
        assert_eq!(merged.eudic.token, "NIS secret-token");
        assert_eq!(merged.sync.token, "sync-secret");
    }

    #[test]
    fn rejects_unsupported_backup_version() {
        let raw = r#"{"version":99,"exportedAt":1,"settings":{}}"#;
        assert!(parse_bundle(raw).is_err());
    }
}
