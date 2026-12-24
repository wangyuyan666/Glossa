//! 发音：调 macOS 的 `say`。
//!
//! **为什么不用 web 的 `speechSynthesis`**：WebKit 只认老式注册的那套嗓子，用户
//! 在「系统设置 → 辅助功能 → 朗读内容 → 管理声音」下载的 Premium / Enhanced
//! 嗓子它一条都看不到（实测：`say -v '?'` 里有 `Ava (Premium)`，webview 的
//! `getVoices()` 里没有）。而 Premium 跟预装的 compact 版听感差一整代，正是
//! 用户会抱怨「难听」的那一档。WebKit 还会把名字里的括号剥掉，`Eddy (English (US))`
//! 变成 `Eddy`，同名重复，前端连唯一标识都拿不到。
//!
//! `say` 看得到全部嗓子，且不引入任何新依赖。代价是每次朗读多一次进程启动
//! （约 100ms），以及只能在 macOS 上用——这个 app 本来就只有 macOS。

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::Serialize;
use tauri::AppHandle;
use tokio::io::AsyncWriteExt;
use tokio::process::{Child, Command};

use crate::config;
use crate::state;

/// 词典与 Edge TTS 共用的音频缓存目录名，位于 `~/Library/Application Support/Glossa/audio-cache`。
pub const AUDIO_CACHE_DIR: &str = "audio-cache";
/// 音频缓存自动淘汰上限（50 MB，约可存 2500–3500 条单词/例句）。
const MAX_AUDIO_CACHE_BYTES: u64 = 50 * 1024 * 1024;
/// 词典音频请求超时：保持紧凑，断网或慢网时尽快无缝回退到离线 `say`。
const DICT_AUDIO_TIMEOUT: Duration = Duration::from_secs(3);
/// 有效 MP3 音频的最小字节数，过滤掉服务端返回空响应或 HTML 报错页。
pub const MIN_AUDIO_BYTES: usize = 512;
const USER_AGENT: &str = "Glossa/1.0";

#[derive(Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AudioCacheStats {
    pub files: usize,
    pub bytes: u64,
}

/// `say -r` 的单位是词/分钟，不是倍率。这是它不带 `-r` 时的默认语速。
const BASE_WORDS_PER_MINUTE: f32 = 175.0;

/// 和 `config.rs` 的 MIN/MAX_SPEECH_RATE 对齐。
const MIN_RATE: f32 = 0.5;
const MAX_RATE: f32 = 1.5;

/// 轮询子进程是否念完的间隔。一次朗读以秒计，这个粒度足够，也不占 CPU。
const POLL_INTERVAL: std::time::Duration = std::time::Duration::from_millis(80);

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Voice {
    /// `say -v` 认的名字，含 `(Premium)` 这类后缀。前端也拿它当唯一标识。
    pub name: String,
    /// BCP-47。`say` 报的是 `en_US`，这里统一成 `en-US`。
    pub lang: String,
}

/// 正在念的那条。`generation` 用来分辨「自己这条」和「后来把自己换掉的那条」。
pub struct Speaking {
    pub generation: u64,
    pub child: Child,
}

/// 解析 `say -v '?'` 的一行。
///
/// 格式是「名字 空白 语言 空白 # 示例句」，但**名字里可以有空格和括号**
/// （`Eddy (English (US))`、`Bad News`），列宽也不固定，所以不能按列切。
/// 可靠的锚点只有两个：`#` 之前的最后一个空白分隔词是语言，其余是名字。
fn parse_voice_line(line: &str) -> Option<Voice> {
    let head = line.split('#').next()?.trim_end();
    let (name, lang) = head.rsplit_once(char::is_whitespace)?;
    let name = name.trim();
    // 语言形如 `en_US` / `zh_CN`。没有下划线说明这是名字的一部分，不是语言列。
    if name.is_empty() || !lang.contains('_') {
        return None;
    }
    Some(Voice {
        name: name.to_string(),
        lang: lang.replace('_', "-"),
    })
}

/// 系统里装了的全部嗓子。
///
/// 取不到时返回空表而不是报错：前端会退回「自动」，仍然出得了声——`say` 不带
/// `-v` 用的就是系统默认嗓。为「列表拿不到」把整个发音判死不划算。
#[tauri::command]
pub async fn list_voices() -> Vec<Voice> {
    let Ok(output) = Command::new("say").arg("-v").arg("?").output().await else {
        return Vec::new();
    };
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(parse_voice_line)
        .collect()
}

fn clamp_rate(rate: f32) -> f32 {
    if rate.is_finite() {
        rate.clamp(MIN_RATE, MAX_RATE)
    } else {
        1.0
    }
}

fn words_per_minute(rate: f32) -> u32 {
    (BASE_WORDS_PER_MINUTE * clamp_rate(rate)).round() as u32
}

/// 判断一段文本是否适合走词典真人发音：1–3 个英文单词/短词组，不含句子标点。
///
/// 实测有道 `dictvoice` 对单词和短词组稳定返回真人 MP3，整句会直接 500；
/// 因此整句与含标点的长表达直接走离线 `say`，避免白等一次网络请求。
fn is_dict_eligible(text: &str) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed.chars().count() > 40 {
        return false;
    }
    let words: Vec<&str> = trimmed.split_whitespace().collect();
    if words.is_empty() || words.len() > 3 {
        return false;
    }
    let mut has_ascii_alpha = false;
    for ch in trimmed.chars() {
        if ch.is_ascii_alphabetic() {
            has_ascii_alpha = true;
        } else if matches!(ch, ' ' | '-' | '\'' | '’') {
            continue;
        } else {
            return false;
        }
    }
    has_ascii_alpha
}

/// 稳定的 64 位 FNV-1a 哈希，用来生成本地音频缓存文件名（零额外依赖）。
fn cache_filename(text: &str, accent: &str) -> String {
    let normalized = text
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
    let accent = if accent.eq_ignore_ascii_case("uk") {
        "uk"
    } else {
        "us"
    };
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in format!("{accent}:{normalized}").as_bytes() {
        hash ^= u64::from(*b);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{accent}-{hash:016x}.mp3")
}

/// 原子写入音频缓存文件，并在总容量超出 `MAX_AUDIO_CACHE_BYTES` 时按最久未访问自动淘汰旧文件。
pub fn write_cached_audio(cache_dir: &Path, path: &Path, bytes: &[u8]) -> Option<PathBuf> {
    let _ = fs::create_dir_all(cache_dir);
    let tmp = path.with_extension("mp3.tmp");
    if fs::write(&tmp, bytes).is_ok() && fs::rename(&tmp, path).is_ok() {
        prune_audio_cache(cache_dir, MAX_AUDIO_CACHE_BYTES);
        Some(path.to_path_buf())
    } else {
        let _ = fs::remove_file(&tmp);
        None
    }
}

/// 当缓存目录总字节数超过 `max_bytes` 时，按最后访问/修改时间从旧到新清理，直到降回 85% 水位。
fn prune_audio_cache(dir: &Path, max_bytes: u64) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<(PathBuf, u64, std::time::SystemTime)> = Vec::new();
    let mut total: u64 = 0;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("mp3") {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        let len = meta.len();
        let ts = meta
            .accessed()
            .or_else(|_| meta.modified())
            .unwrap_or(std::time::UNIX_EPOCH);
        total = total.saturating_add(len);
        files.push((path, len, ts));
    }

    if total <= max_bytes {
        return;
    }

    // 每次触发清理降到 85% 水位，避免贴着上限时每次写入都扫目录删文件。
    let target = (max_bytes * 85) / 100;
    files.sort_by_key(|(_, _, ts)| *ts);
    for (path, len, _) in files {
        if total <= target {
            break;
        }
        if fs::remove_file(&path).is_ok() {
            total = total.saturating_sub(len);
        }
    }
}

#[tauri::command]
pub fn audio_cache_stats(app: AppHandle) -> AudioCacheStats {
    let Ok(dir) = config::config_dir(&app).map(|d| d.join(AUDIO_CACHE_DIR)) else {
        return AudioCacheStats::default();
    };
    let Ok(entries) = fs::read_dir(&dir) else {
        return AudioCacheStats::default();
    };
    let mut stats = AudioCacheStats::default();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("mp3") {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            stats.files += 1;
            stats.bytes = stats.bytes.saturating_add(meta.len());
        }
    }
    stats
}

#[tauri::command]
pub fn clear_audio_cache(app: AppHandle) -> Result<AudioCacheStats, String> {
    let dir = config::config_dir(&app)
        .map(|d| d.join(AUDIO_CACHE_DIR))
        .map_err(|e| e.to_string())?;
    let Ok(entries) = fs::read_dir(&dir) else {
        return Ok(AudioCacheStats::default());
    };
    let mut cleared = AudioCacheStats::default();
    for entry in entries.flatten() {
        let path = entry.path();
        let ext = path.extension().and_then(|e| e.to_str());
        if matches!(ext, Some("mp3") | Some("tmp")) {
            let len = entry.metadata().map(|m| m.len()).unwrap_or(0);
            if fs::remove_file(&path).is_ok() && ext == Some("mp3") {
                cleared.files += 1;
                cleared.bytes = cleared.bytes.saturating_add(len);
            }
        }
    }
    Ok(cleared)
}

/// 优先从本地缓存取词典真人 MP3，未命中时从有道 `dictvoice` 拉取并落盘缓存。
/// 任何网络、超时或格式异常都返回 `None`，由调用方无缝回退到离线 `say`。
async fn fetch_dict_audio(app: &AppHandle, text: &str, accent: &str) -> Option<PathBuf> {
    let cache_dir = config::config_dir(app).ok()?.join(AUDIO_CACHE_DIR);
    let path = cache_dir.join(cache_filename(text, accent));

    if let Ok(meta) = fs::metadata(&path) {
        if meta.len() >= MIN_AUDIO_BYTES as u64 {
            return Some(path);
        }
    }

    let normalized = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let voice_type = if accent.eq_ignore_ascii_case("uk") {
        "1"
    } else {
        "2"
    };

    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(DICT_AUDIO_TIMEOUT)
        .build()
        .ok()?;
    let resp = client
        .get("https://dict.youdao.com/dictvoice")
        .query(&[("audio", normalized.as_str()), ("type", voice_type)])
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !content_type.contains("audio") && !content_type.contains("octet-stream") {
        return None;
    }

    let bytes = resp.bytes().await.ok()?;
    if bytes.len() < MIN_AUDIO_BYTES {
        return None;
    }

    write_cached_audio(&cache_dir, &path, &bytes)
}

fn spawn_afplay(path: &Path, rate: f32) -> std::io::Result<Child> {
    let r = clamp_rate(rate);
    Command::new("afplay")
        .arg("-r")
        .arg(format!("{r:.2}"))
        .arg("-q")
        .arg("1")
        .arg(path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
}

async fn spawn_say(text: &str, voice: Option<&str>, rate: f32) -> Result<Child, String> {
    let mut command = Command::new("say");
    command.arg("-r").arg(words_per_minute(rate).to_string());
    if let Some(name) = voice.map(str::trim).filter(|n| !n.is_empty()) {
        command.arg("-v").arg(name);
    }
    // **文本走 stdin 而不是参数**：不经过 shell，没有注入面，不受 argv 长度限制，
    // 而且以 `-` 开头的选中内容不会被 say 当成选项。
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    let mut child = command.spawn().map_err(|e| e.to_string())?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(text.as_bytes()).await;
        // stdin 不关掉的话 say 会一直等输入，永远不退出。
        drop(stdin);
    }
    Ok(child)
}

/// 停掉正在念的那条。没有在念也不算错。
#[tauri::command]
pub fn stop_speaking(app: AppHandle) {
    state::stop_speaking(&app);
}

/// 念一段文本，念完（或被打断）才返回。
///
/// 单词 / 短词组在开启词典真人发音时优先走本地缓存或在线词典 MP3（`afplay` 播放），
/// 整句或网络不可用时自动无缝回退到 macOS 离线 `say`。
#[tauri::command]
pub async fn speak(
    app: AppHandle,
    text: String,
    voice: Option<String>,
    rate: f32,
    dict_audio: Option<bool>,
    accent: Option<String>,
    engine: Option<String>,
    edge_voice: Option<String>,
) -> Result<(), String> {
    let use_dict = dict_audio.unwrap_or(true) && is_dict_eligible(&text);
    let accent_str = accent.as_deref().unwrap_or("us");
    let use_edge = engine
        .as_deref()
        .map(|s| s.eq_ignore_ascii_case("edge"))
        .unwrap_or(false);

    let mut child = None;
    if use_dict {
        if let Some(path) = fetch_dict_audio(&app, &text, accent_str).await {
            if let Ok(c) = spawn_afplay(&path, rate) {
                child = Some(c);
            }
        }
    }

    if child.is_none() && use_edge {
        let ev = edge_voice
            .as_deref()
            .unwrap_or(crate::edge_tts::DEFAULT_EDGE_VOICE);
        if let Some(path) = crate::edge_tts::fetch_cached_audio(&app, &text, ev).await {
            if let Ok(c) = spawn_afplay(&path, rate) {
                child = Some(c);
            }
        }
    }

    let child = match child {
        Some(c) => c,
        None => spawn_say(&text, voice.as_deref(), rate).await?,
    };

    // 登记的同时掐掉上一条——同时响两个嗓子比不出声更糟。
    let generation = state::start_speaking(&app, child);

    // 等它念完。tokio 的 Child 存在 Mutex 里没法直接 await，只能轮询；每轮都要
    // 确认 state 里的还是不是自己那条，被换走就立刻收工，不然会一直等到别人念完。
    loop {
        tokio::time::sleep(POLL_INTERVAL).await;
        match state::poll_speech(&app, generation) {
            Poll::Running => {}
            Poll::Done => return Ok(()),
            // 静默失败是最坏的：用户点了喇叭没声音，看不出是嗓音没了还是 app 坏了。
            Poll::Failed => {
                return Err("朗读未能正常播放，选的嗓音可能已被卸载".to_string())
            }
        }
    }
}

/// app 退出前掐掉还在念的进程。
///
/// `say` 是独立进程，不管它的话窗口都关了声音还在响，用户只能干等它念完。
pub fn shutdown(app: &AppHandle) {
    state::stop_speaking(app);
}

pub enum Poll {
    Running,
    Done,
    /// `say` 非零退出。最常见的原因是选的嗓音已经被卸载了。
    Failed,
}

/// 供 `state` 查某一代朗读的进展。放在这里是因为 `Speaking` 的语义属于本模块。
///
/// 被 `stop_speaking` 停掉的那条已经从 slot 里摘走了，走的是 `None` 分支，
/// 所以**用户主动停不会被当成失败**——只有自然退出且非零才算。
pub fn poll(slot: &mut Option<Speaking>, generation: u64) -> Poll {
    match slot.as_mut() {
        // 已经被停掉、或被后来的一条换走了，自己这条到此为止。
        None => Poll::Done,
        Some(speaking) if speaking.generation != generation => Poll::Done,
        Some(speaking) => match speaking.child.try_wait() {
            Ok(Some(status)) => {
                *slot = None;
                if status.success() {
                    Poll::Done
                } else {
                    Poll::Failed
                }
            }
            // 查不动了（进程已被别处回收），当结束处理，别把任务挂死。
            Err(_) => {
                *slot = None;
                Poll::Done
            }
            Ok(None) => Poll::Running,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_names_that_contain_spaces_and_parens() {
        assert_eq!(
            parse_voice_line("Ava (Premium)       en_US    # Hello! My name is Ava."),
            Some(Voice {
                name: "Ava (Premium)".into(),
                lang: "en-US".into(),
            })
        );
        assert_eq!(
            parse_voice_line("Eddy (English (US)) en_US    # Hello! My name is Eddy."),
            Some(Voice {
                name: "Eddy (English (US))".into(),
                lang: "en-US".into(),
            })
        );
        assert_eq!(
            parse_voice_line("Bad News            en_US    # Hello! My name is Bad News."),
            Some(Voice {
                name: "Bad News".into(),
                lang: "en-US".into(),
            })
        );
    }

    #[test]
    fn skips_lines_that_are_not_voices() {
        assert_eq!(parse_voice_line(""), None);
        assert_eq!(parse_voice_line("# just a comment"), None);
        // 末词没有下划线，说明这行没有语言列。
        assert_eq!(parse_voice_line("Samantha"), None);
    }

    #[test]
    fn maps_the_rate_multiplier_onto_words_per_minute() {
        assert_eq!(words_per_minute(1.0), 175);
        assert_eq!(words_per_minute(0.8), 140);
        // 越界和 NaN 都得落在能听清的范围里，别让手改的配置把语速拉到听不清。
        assert_eq!(words_per_minute(0.0), 88);
        assert_eq!(words_per_minute(99.0), 263);
        assert_eq!(words_per_minute(f32::NAN), 175);
    }

    #[test]
    fn detects_words_and_short_phrases_for_dict_audio() {
        assert!(is_dict_eligible("resilient"));
        assert!(is_dict_eligible("take on"));
        assert!(is_dict_eligible("state-of-the-art"));
        assert!(is_dict_eligible("don't give up"));
        assert!(!is_dict_eligible(""));
        assert!(!is_dict_eligible("I have got this."));
        assert!(!is_dict_eligible("The quick brown fox jumps"));
        assert!(!is_dict_eligible("你好世界"));
    }

    #[test]
    fn builds_deterministic_accent_scoped_cache_filenames() {
        assert_eq!(
            cache_filename("Take  On", "us"),
            cache_filename("take on", "us")
        );
        assert_ne!(
            cache_filename("resilient", "us"),
            cache_filename("resilient", "uk")
        );
    }

    #[test]
    fn prunes_oldest_audio_cache_files_over_limit() {
        let dir = std::env::temp_dir().join(format!("glossa-cache-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let a = dir.join("a.mp3");
        let b = dir.join("b.mp3");
        let c = dir.join("c.mp3");
        fs::write(&a, vec![1u8; 600]).unwrap();
        std::thread::sleep(Duration::from_millis(20));
        fs::write(&b, vec![2u8; 600]).unwrap();
        std::thread::sleep(Duration::from_millis(20));
        fs::write(&c, vec![3u8; 600]).unwrap();

        prune_audio_cache(&dir, 1_500);

        // 1800 > 1500 -> 降到 <= 1275（85%），最老的 a.mp3 被删，b/c 保留
        assert!(!a.exists());
        assert!(b.exists());
        assert!(c.exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
