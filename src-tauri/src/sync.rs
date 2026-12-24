//! Cloudflare Workers + D1 云同步客户端。
//!
//! 负责把本地 SQLite 的查询历史、追问对话、词级收藏与欧路标记双向合并到用户自部署的
//! Cloudflare Worker，以便手机端 PWA 随时做原句挖空复习，以及多台 Mac 之间同步数据。

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::config;
use crate::history::{self, History, HistorySnapshot};
use crate::state;

const USER_AGENT: &str = "Glossa/1.0";
const AUTO_SYNC_DEBOUNCE_MS: u64 = 1500;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncPingResult {
    pub lookups: u64,
    pub vocab: u64,
    pub due: u64,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncOutcome {
    pub uploaded_lookups: usize,
    pub uploaded_flags: usize,
    pub imported_lookups: usize,
    pub imported_turns: usize,
    pub imported_flags: usize,
}

fn normalize_url(raw: &str) -> Result<String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        bail!("请先填写 Cloudflare Worker 地址");
    }
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        bail!("Worker 地址必须以 https:// 或 http:// 开头");
    }
    Ok(trimmed.to_string())
}

fn client() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .context("初始化 HTTP 客户端失败")
}

/// 校验 Worker 地址与 Sync Token 是否可用，并返回云端统计。
pub async fn test_connection(worker_url: &str, token: &str) -> Result<SyncPingResult> {
    let base = normalize_url(worker_url)?;
    let token = token.trim();
    if token.is_empty() {
        bail!("请先填写 Sync Token");
    }

    let resp = client()?
        .get(format!("{base}/api/ping"))
        .header("Authorization", format!("Bearer {token}"))
        .send()
        .await
        .context("无法连接到 Worker，请检查地址与网络")?;

    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if status == reqwest::StatusCode::UNAUTHORIZED {
        bail!("Sync Token 不正确");
    }
    if !status.is_success() {
        bail!("连接失败（HTTP {}）：{}", status.as_u16(), body.trim());
    }

    serde_json::from_str::<SyncPingResult>(&body).context("解析 Worker 返回数据失败")
}

/// 与已保存配置中的 Cloudflare Worker 执行双向增量合并同步。
pub async fn sync_now(app: &AppHandle, history: &History) -> Result<SyncOutcome> {
    let settings = config::load(app);
    let base = normalize_url(&settings.sync.worker_url)?;
    let token = settings.sync.token.trim();
    if token.is_empty() {
        bail!("尚未配置 Sync Token，请先在设置中填写并保存");
    }

    let local = history::export_snapshot(history)?;
    let uploaded_lookups = local.lookups.len();
    let uploaded_flags = local.word_flags.len();

    let resp = client()?
        .post(format!("{base}/api/sync"))
        .header("Authorization", format!("Bearer {token}"))
        .header("Content-Type", "application/json")
        .json(&local)
        .send()
        .await
        .context("同步请求失败，请检查网络连接")?;

    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if status == reqwest::StatusCode::UNAUTHORIZED {
        bail!("Sync Token 不正确");
    }
    if !status.is_success() {
        bail!("同步失败（HTTP {}）：{}", status.as_u16(), body.trim());
    }

    let remote: HistorySnapshot =
        serde_json::from_str(&body).context("解析云端同步数据失败")?;
    let stats = history::import_snapshot(history, &remote, false)?;

    Ok(SyncOutcome {
        uploaded_lookups,
        uploaded_flags,
        imported_lookups: stats.lookups,
        imported_turns: stats.turns,
        imported_flags: stats.word_flags,
    })
}

fn configured_endpoint(app: &AppHandle) -> Option<(String, String)> {
    let settings = config::load(app);
    let base = normalize_url(&settings.sync.worker_url).ok()?;
    let token = settings.sync.token.trim().to_string();
    if token.is_empty() {
        return None;
    }
    Some((base, token))
}

/// 本地记录变动后防抖触发一次后台自动同步（未配置云同步时静默跳过）。
pub fn schedule_auto_sync(app: &AppHandle, history_event: &'static str) {
    if configured_endpoint(app).is_none() {
        return;
    }

    let app_clone = app.clone();
    let handle = tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(AUTO_SYNC_DEBOUNCE_MS)).await;
        match sync_now(&app_clone, &history::state(&app_clone)).await {
            Ok(outcome) => {
                if outcome.imported_lookups > 0
                    || outcome.imported_turns > 0
                    || outcome.imported_flags > 0
                {
                    let _ = app_clone.emit(history_event, ());
                }
            }
            Err(e) => eprintln!("[sync] 自动同步失败: {e}"),
        }
    });

    state::replace_auto_sync(app, handle);
}

/// 删除本地单条历史后，后台同步删除云端对应记录，避免下次合并又被拉回。
pub fn spawn_delete_remote(app: &AppHandle, id: String) {
    let Some((base, token)) = configured_endpoint(app) else {
        return;
    };
    tauri::async_runtime::spawn(async move {
        let Ok(http) = client() else { return };
        let res = http
            .post(format!("{base}/api/delete"))
            .header("Authorization", format!("Bearer {token}"))
            .json(&serde_json::json!({ "id": id }))
            .send()
            .await;
        if let Err(e) = res {
            eprintln!("[sync] 同步删除远端记录失败: {e}");
        }
    });
}

/// 清空本地历史后，后台同步清空云端记录。
pub fn spawn_clear_remote(app: &AppHandle) {
    let Some((base, token)) = configured_endpoint(app) else {
        return;
    };
    tauri::async_runtime::spawn(async move {
        let Ok(http) = client() else { return };
        let res = http
            .post(format!("{base}/api/clear"))
            .header("Authorization", format!("Bearer {token}"))
            .send()
            .await;
        if let Err(e) = res {
            eprintln!("[sync] 同步清空远端记录失败: {e}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_valid_worker_urls() {
        assert_eq!(
            normalize_url(" https://glossa-sync.example.workers.dev/ ").unwrap(),
            "https://glossa-sync.example.workers.dev"
        );
        assert!(normalize_url("").is_err());
        assert!(normalize_url("glossa-sync.workers.dev").is_err());
    }
}
