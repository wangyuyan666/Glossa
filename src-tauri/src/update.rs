//! 基于 GitHub Releases 的轻量版本检测。
//!
//! 本应用以未签名 DMG 形式发布在 GitHub Releases，不依赖额外的 updater 签名密钥体系：
//! 请求 `releases/latest` 对比语义化版本号，自动匹配当前架构（aarch64 / x64）的 DMG 下载链接。

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

const LATEST_RELEASE_URL: &str =
    "https://api.github.com/repos/wangyuyan666/Glossa/releases/latest";

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_url: String,
    pub download_url: Option<String>,
    pub notes: String,
}

#[derive(Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
}

#[derive(Deserialize)]
struct GithubRelease {
    tag_name: String,
    html_url: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let clean = raw.trim().trim_start_matches(['v', 'V']);
    let core = clean.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let patch = parts.next().unwrap_or("0").parse().ok()?;
    Some((major, minor, patch))
}

pub fn is_newer_version(latest: &str, current: &str) -> bool {
    match (parse_semver(latest), parse_semver(current)) {
        (Some(l), Some(c)) => l > c,
        _ => false,
    }
}

fn preferred_arch_suffix() -> &'static str {
    match std::env::consts::ARCH {
        "aarch64" => "aarch64.dmg",
        "x86_64" => "x64.dmg",
        _ => ".dmg",
    }
}

fn pick_dmg_url(assets: &[GithubAsset], suffix: &str) -> Option<String> {
    assets
        .iter()
        .find(|a| a.name.ends_with(suffix))
        .or_else(|| assets.iter().find(|a| a.name.ends_with(".dmg")))
        .map(|a| a.browser_download_url.clone())
}

async fn fetch_latest(current_version: &str) -> Result<UpdateInfo> {
    let client = reqwest::Client::builder()
        .user_agent(format!("Glossa/{current_version}"))
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .context("初始化 HTTP 客户端失败")?;

    let resp = client
        .get(LATEST_RELEASE_URL)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .context("无法连接到 GitHub，请检查网络")?;

    let status = resp.status();
    if !status.is_success() {
        bail!("检查更新失败（HTTP {}）", status.as_u16());
    }

    let release: GithubRelease = resp.json().await.context("解析 GitHub Release 响应失败")?;
    let latest_version = release.tag_name.trim().trim_start_matches(['v', 'V']).to_string();
    let has_update = is_newer_version(&latest_version, current_version);
    let download_url = pick_dmg_url(&release.assets, preferred_arch_suffix());

    Ok(UpdateInfo {
        current_version: current_version.to_string(),
        latest_version,
        has_update,
        release_url: release.html_url,
        download_url,
        notes: release.body.unwrap_or_default().trim().to_string(),
    })
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<UpdateInfo, String> {
    let current = app.package_info().version.to_string();
    fetch_latest(&current).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semantic_versions_correctly() {
        assert!(is_newer_version("1.2.1", "1.2.0"));
        assert!(is_newer_version("v1.3.0", "1.2.9"));
        assert!(is_newer_version("2.0.0", "1.9.9"));
        assert!(!is_newer_version("1.2.0", "1.2.0"));
        assert!(!is_newer_version("v1.1.9", "1.2.0"));
        assert!(!is_newer_version("invalid", "1.2.0"));
    }

    #[test]
    fn picks_matching_architecture_dmg() {
        let assets = vec![
            GithubAsset {
                name: "Glossa_1.2.1_x64.dmg".into(),
                browser_download_url: "https://example.com/x64.dmg".into(),
            },
            GithubAsset {
                name: "Glossa_1.2.1_aarch64.dmg".into(),
                browser_download_url: "https://example.com/arm.dmg".into(),
            },
        ];
        assert_eq!(
            pick_dmg_url(&assets, "aarch64.dmg").as_deref(),
            Some("https://example.com/arm.dmg")
        );
        assert_eq!(
            pick_dmg_url(&assets, "x64.dmg").as_deref(),
            Some("https://example.com/x64.dmg")
        );
    }
}
