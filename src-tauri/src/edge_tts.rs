//! 微软 Edge Neural TTS（免费在线神经网络语音合成）。
//!
//! 走 Edge 浏览器「大声朗读」WebSocket 接口，返回 24kHz MP3 音频流并落盘到
//! `~/Library/Application Support/Glossa/audio-cache/`，随后由 `speech.rs` 复用
//! `afplay` 播放。任何网络、超时或 403 异常都返回 `Err`，由调用方无缝回退到离线 `say`。

use std::fs;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use anyhow::{bail, Context, Result};
use futures_util::{SinkExt, StreamExt};
use sha2::{Digest, Sha256};
use tauri::AppHandle;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;
use uuid::Uuid;

use crate::config;

pub const DEFAULT_EDGE_VOICE: &str = "en-US-AndrewMultilingualNeural";

const TRUSTED_CLIENT_TOKEN: &str = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const CHROMIUM_MAJOR_VERSION: &str = "143";
const SEC_MS_GEC_VERSION: &str = "2-143.0.3650.75";
const WIN_EPOCH_OFFSET_SECS: u64 = 11_644_473_600;
const EDGE_TIMEOUT: Duration = Duration::from_secs(8);
const AUDIO_CACHE_DIR: &str = "audio-cache";
const MIN_AUDIO_BYTES: usize = 512;

// ---- Sec-MS-GEC v2 (CS64 + Salted SHA-256) ----

const SHA256_INITIAL: [u32; 8] = [
    0x6A09_E667, 0xBB67_AE85, 0x3C6E_F372, 0xA54F_F53A,
    0x510E_527F, 0x9B05_688C, 0x1F83_D9AB, 0x5BE0_CD19,
];
const SHA256_STATE: [u32; 8] = [
    0xFD9F_BEA2, 0x9124_3CE7, 0xBE49_9094, 0xCD2E_1E0A,
    0x6C00_6F49, 0x04BD_35AB, 0xFEB0_A7E4, 0x03EF_FBD2,
];
const SHA256_SCHEDULE: [u32; 14] = [
    0xEB24_BF9E, 0x1558_691F, 0xA0C0_9EE2, 0x0CFA_32BA,
    0xA622_EE8C, 0xD1DD_9491, 0xC0DD_25A0, 0xF9E7_0AB6,
    0xF0C3_1573, 0x7058_CE4E, 0x7188_E606, 0x00E5_AB33,
    0xD258_B060, 0x7276_6564,
];
const SHA256_K: [u32; 64] = [
    0x428A_2F98, 0x7137_4491, 0xB5C0_FBCF, 0xE9B5_DBA5,
    0x3956_C25B, 0x59F1_11F1, 0x923F_82A4, 0xAB1C_5ED5,
    0xD807_AA98, 0x1283_5B01, 0x2431_85BE, 0x550C_7DC3,
    0x72BE_5D74, 0x80DE_B1FE, 0x9BDC_06A7, 0xC19B_F174,
    0xE49B_69C1, 0xEFBE_4786, 0x0FC1_9DC6, 0x240C_A1CC,
    0x2DE9_2C6F, 0x4A74_84AA, 0x5CB0_A9DC, 0x76F9_88DA,
    0x983E_5152, 0xA831_C66D, 0xB003_27C8, 0xBF59_7FC7,
    0xC6E0_0BF3, 0xD5A7_9147, 0x06CA_6351, 0x1429_2967,
    0x27B7_0A85, 0x2E1B_2138, 0x4D2C_6DFC, 0x5338_0D13,
    0x650A_7354, 0x766A_0ABB, 0x81C2_C92E, 0x9272_2C85,
    0xA2BF_E8A1, 0xA81A_664B, 0xC24B_8B70, 0xC76C_51A3,
    0xD192_E819, 0xD699_0624, 0xF40E_3585, 0x106A_A070,
    0x19A4_C116, 0x1E37_6C08, 0x2748_774C, 0x34B0_BCB5,
    0x391C_0CB3, 0x4ED8_AA4A, 0x5B9C_CA4F, 0x682E_6FF3,
    0x748F_82EE, 0x78A5_636F, 0x84C8_7814, 0x8CC7_0208,
    0x90BE_FFFA, 0xA450_6CEB, 0xBEF9_A3F7, 0xC671_78F2,
];
const SHA256_ADJUSTMENT: u32 = 0xC9DC_06A7;
const SHA256_SIGMA0_ADJUSTMENT: u32 = 0x059C_0B80;
const SHA256_SIGMA1_ADJUSTMENT: u32 = 0x000B_92C0;

const CS64_COEFFICIENTS: [(u32, u32); 14] = [
    (0xE82E_91B1, 0xB327_00D0),
    (0x44DE_24C6, 0x88DF_F51D),
    (0x3BEB_65BC, 0x2951_4038),
    (0xC89C_5933, 0xB328_CBDF),
    (0x8D1E_C211, 0xD405_B4D5),
    (0x314E_F5D5, 0x26E5_5F3C),
    (0xE924_91B1, 0x6078_01C6),
    (0xF0A5_B9D5, 0x82B2_C1FB),
    (0x0606_4CF3, 0xFA51_A3DA),
    (0xDA79_FA60, 0x207C_C464),
    (0xBED2_0560, 0x3C3C_74F3),
    (0x89F9_C9F8, 0xD2D1_4B61),
    (0x35FA_38C6, 0xBB04_A2C1),
    (0xCB49_E3C6, 0xC562_6167),
];
const CS64_FACTOR: u32 = 0x8289_3933;
const CS64_ADJUSTMENT0: u32 = 0xF2F9_0B1A;
const CS64_ADJUSTMENT1: u32 = 0x0B1A_0000;

#[inline]
fn sigma0(v: u32) -> u32 {
    v.rotate_right(7) ^ v.rotate_right(18) ^ (v >> 3)
}

#[inline]
fn sigma1(v: u32) -> u32 {
    v.rotate_right(17) ^ v.rotate_right(19) ^ (v >> 10)
}

fn sha256_rounds(state: [u32; 8], words: &[u32; 64], first_round: usize) -> [u32; 8] {
    let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = state;
    for i in first_round..64 {
        let k = if first_round == 14 && i == 14 {
            SHA256_ADJUSTMENT
        } else {
            SHA256_K[i]
        };
        let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
        let ch = g ^ (e & (f ^ g));
        let t1 = h
            .wrapping_add(s1)
            .wrapping_add(ch)
            .wrapping_add(k)
            .wrapping_add(words[i]);
        let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
        let maj = (a & b) | (c & (a | b));
        let t2 = s0.wrapping_add(maj);

        h = g;
        g = f;
        f = e;
        e = d.wrapping_add(t1);
        d = c;
        c = b;
        b = a;
        a = t1.wrapping_add(t2);
    }
    [a, b, c, d, e, f, g, h]
}

fn expand_sha256_schedule(words: &mut [u32; 64], first_word: usize) {
    for i in first_word..64 {
        words[i] = sigma1(words[i - 2])
            .wrapping_add(words[i - 7])
            .wrapping_add(sigma0(words[i - 15]))
            .wrapping_add(words[i - 16]);
    }
}

fn token_sha256_digest(data: &[u8]) -> [u8; 32] {
    let mut words = [0u32; 64];
    words[14] = ((data[0] as u32) << 16) | ((data[1] as u32) << 8) | (data[2] as u32);
    words[15] = u32::from_be_bytes([data[3], data[4], data[5], data[6]]);

    for i in 16..30 {
        let mut val = SHA256_SCHEDULE[i - 16];
        if i - 2 >= 14 {
            let s = if i == 16 {
                sigma1(words[i - 2]) ^ SHA256_SIGMA1_ADJUSTMENT
            } else {
                sigma1(words[i - 2])
            };
            val = val.wrapping_add(s);
        }
        if i - 7 >= 14 {
            val = val.wrapping_add(words[i - 7]);
        }
        if i - 15 >= 14 {
            let s = if i == 29 {
                sigma0(words[i - 15]) ^ SHA256_SIGMA0_ADJUSTMENT
            } else {
                sigma0(words[i - 15])
            };
            val = val.wrapping_add(s);
        }
        words[i] = val;
    }
    words[30] = sigma1(words[28])
        .wrapping_add(words[23])
        .wrapping_add(sigma0(words[15]))
        .wrapping_add(words[14])
        .wrapping_add(SHA256_ADJUSTMENT)
        .wrapping_sub(SHA256_K[14]);

    expand_sha256_schedule(&mut words, 31);
    let working = sha256_rounds(SHA256_STATE, &words, 14);
    let mut state = [0u32; 8];
    for i in 0..8 {
        state[i] = SHA256_INITIAL[i].wrapping_add(working[i]);
    }

    let total_len = 57 + data.len();
    let mut padded = Vec::with_capacity(data.len() + 72);
    padded.extend_from_slice(&data[7..]);
    padded.push(0x80);
    let pad_zeros = (55usize.wrapping_sub(total_len)) % 64;
    padded.resize(padded.len() + pad_zeros, 0);
    padded.extend_from_slice(&((total_len as u64) * 8).to_be_bytes());

    for chunk in padded.chunks_exact(64) {
        let mut block = [0u32; 64];
        for i in 0..16 {
            block[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        expand_sha256_schedule(&mut block, 16);
        let w = sha256_rounds(state, &block, 0);
        for i in 0..8 {
            state[i] = state[i].wrapping_add(w[i]);
        }
    }

    let mut out = [0u8; 32];
    for i in 0..8 {
        out[i * 4..(i + 1) * 4].copy_from_slice(&state[i].to_be_bytes());
    }
    out
}

fn token_cs64_digest(data: &[u8], digest: &[u8; 32]) -> (u32, u32) {
    let key_a = u32::from_le_bytes([digest[0], digest[1], digest[2], digest[3]]) | 1;
    let key_b = u32::from_le_bytes([digest[4], digest[5], digest[6], digest[7]]) | 1;
    let factors = [
        key_a.wrapping_mul(CS64_FACTOR),
        key_b.wrapping_mul(CS64_FACTOR),
    ];

    let mut terms = Vec::with_capacity(48);
    let mut offsets = Vec::with_capacity(48);
    for (idx, &(coeff, off)) in CS64_COEFFICIENTS.iter().enumerate() {
        terms.push(coeff.wrapping_mul(factors[idx % 2]));
        offsets.push(off);
    }

    let mut prefixed = Vec::with_capacity(data.len() + 8);
    prefixed.push(0u8);
    prefixed.extend_from_slice(data);
    while prefixed.len() % 4 != 0 {
        prefixed.push(0);
    }
    let mut words: Vec<u32> = prefixed
        .chunks_exact(4)
        .map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect();
    if words.len() % 2 != 0 {
        words.push(0);
    }

    for (idx, word) in words.into_iter().enumerate() {
        let mut term = word.wrapping_mul(if idx % 2 == 0 { key_a } else { key_b });
        let mut offset = word
            .rotate_left(16)
            .wrapping_mul(if idx % 2 == 0 { 0xEF05_69FB } else { 0xC317_13DB });
        if idx == 0 {
            term = term.wrapping_add(CS64_ADJUSTMENT0.wrapping_mul(factors[0]));
            offset = offset.wrapping_add(CS64_ADJUSTMENT1);
        }
        terms.push(term);
        offsets.push(offset);
    }

    let mut swap_acc: u32 = 0;
    let mut swap_last: u32 = 0;
    let mut state: u32 = 0;
    let mut acc: u32 = 0;

    for i in (0..terms.len()).step_by(2) {
        let (x, y) = (terms[i], terms[i + 1]);
        let t = offsets[i].wrapping_add(x).rotate_left(16);
        let q = t.wrapping_mul(0x76F5_0F34);
        swap_acc = swap_acc.wrapping_add(q.rotate_left(16).wrapping_mul(0xC3EF_EA97).wrapping_add(q));

        let t = offsets[i + 1].wrapping_add(y).rotate_left(16);
        let q = t.wrapping_mul(0x1881_CE3C);
        swap_last = q.rotate_left(16).wrapping_mul(0x35BD_1EC9).wrapping_add(q);
        swap_acc = swap_acc.wrapping_add(swap_last);

        state = state.wrapping_mul(key_a).wrapping_add(x);
        state = state.rotate_left(16).wrapping_mul(0xCF98_B111);
        state = state.rotate_left(16).wrapping_mul(0x8708_5B9F);
        state = state.rotate_left(16).wrapping_mul(0x12CE_B96D);
        state = state.rotate_left(16).wrapping_mul(0x257E_1D83);
        acc = acc.wrapping_add(state);

        let mut t = state.wrapping_mul(key_b).wrapping_add(y);
        t = t.rotate_left(16).wrapping_mul(0xA274_16F5);
        t = t.rotate_left(16).wrapping_mul(0xD383_96FF);
        state = t
            .rotate_left(16)
            .wrapping_mul(0x7C93_2B89)
            .rotate_left(16)
            .wrapping_mul(0xBFA4_9F69);
        acc = acc.wrapping_add(state);
    }

    (swap_last ^ state, swap_acc ^ acc)
}

/// 计算 Edge TTS v2 `Sec-MS-GEC` 时间窗签名（`<16 hex CS64>-<64 hex SHA256>`）。
pub fn generate_sec_ms_gec(unix_secs: u64) -> String {
    let mut ticks = unix_secs + WIN_EPOCH_OFFSET_SECS;
    ticks -= ticks % 300;
    let ticks_100ns = ticks.saturating_mul(10_000_000);
    let payload = format!("{ticks_100ns}{TRUSTED_CLIENT_TOKEN}");
    let digest = token_sha256_digest(payload.as_bytes());
    let (w0, w1) = token_cs64_digest(payload.as_bytes(), &digest);

    let mut cs64_bytes = [0u8; 8];
    cs64_bytes[..4].copy_from_slice(&w0.to_le_bytes());
    cs64_bytes[4..].copy_from_slice(&w1.to_le_bytes());

    let mut out = String::with_capacity(81);
    for b in cs64_bytes {
        out.push_str(&format!("{b:02X}"));
    }
    out.push('-');
    for b in digest {
        out.push_str(&format!("{b:02X}"));
    }
    out
}

fn xml_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            // 剔除 XML 1.0 非法控制字符，避免服务端直接拒绝整段 SSML。
            c if c.is_control() && !matches!(c, '\t' | '\n' | '\r') => {}
            c => out.push(c),
        }
    }
    out
}

fn build_ssml(text: &str, voice: &str) -> String {
    let escaped = xml_escape(text.trim());
    // 合成恒定 1.0x 原速音频，语速交给本地 `afplay -r` 实时调节，调语速不穿透缓存。
    format!(
        "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>\
         <voice name='{voice}'><prosody pitch='+0Hz' rate='+0%' volume='+0%'>{escaped}</prosody></voice>\
         </speak>"
    )
}

fn cache_filename(text: &str, voice: &str) -> String {
    let normalized = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut hasher = Sha256::new();
    hasher.update(voice.trim().as_bytes());
    hasher.update(b":");
    hasher.update(normalized.as_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(24);
    for b in &digest[..12] {
        hex.push_str(&format!("{b:02x}"));
    }
    format!("edge-{hex}.mp3")
}

/// 通过 WebSocket 从 Edge TTS 合成 MP3 字节流。
pub async fn synthesize_bytes(text: &str, voice: &str) -> Result<Vec<u8>> {
    let voice = if voice.trim().is_empty() {
        DEFAULT_EDGE_VOICE
    } else {
        voice.trim()
    };
    let unix_secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let gec = generate_sec_ms_gec(unix_secs);
    let conn_id = Uuid::new_v4().simple().to_string();

    let url = format!(
        "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1\
         ?TrustedClientToken={TRUSTED_CLIENT_TOKEN}\
         &ConnectionId={conn_id}\
         &Sec-MS-GEC={gec}\
         &Sec-MS-GEC-Version={SEC_MS_GEC_VERSION}"
    );

    let mut req = url.into_client_request().context("构造 Edge TTS 请求失败")?;
    let muid = Uuid::new_v4().simple().to_string().to_uppercase();
    let headers = req.headers_mut();
    headers.insert(
        "Origin",
        HeaderValue::from_static("chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold"),
    );
    headers.insert(
        "User-Agent",
        HeaderValue::from_str(&format!(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) \
             Chrome/{CHROMIUM_MAJOR_VERSION}.0.0.0 Safari/537.36 Edg/{CHROMIUM_MAJOR_VERSION}.0.0.0"
        ))
        .context("构造 User-Agent 失败")?,
    );
    headers.insert(
        "Cookie",
        HeaderValue::from_str(&format!("muid={muid};")).context("构造 Cookie 失败")?,
    );
    headers.insert(
        "Accept-Encoding",
        HeaderValue::from_static("gzip, deflate, br, zstd"),
    );
    headers.insert(
        "Accept-Language",
        HeaderValue::from_static("en-US,en;q=0.9"),
    );
    headers.insert("Pragma", HeaderValue::from_static("no-cache"));
    headers.insert("Cache-Control", HeaderValue::from_static("no-cache"));

    let (mut ws, _) = tokio_tungstenite::connect_async(req)
        .await
        .context("连接 Edge TTS WebSocket 失败")?;

    let config_msg = "Content-Type:application/json; charset=utf-8\r\n\
                      Path:speech.config\r\n\r\n\
                      {\"context\":{\"synthesis\":{\"audio\":{\"metadataoptions\":\
                      {\"sentenceBoundaryEnabled\":\"false\",\"wordBoundaryEnabled\":\"false\"},\
                      \"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}";
    ws.send(Message::Text(config_msg.to_string()))
        .await
        .context("发送 Edge TTS 配置帧失败")?;

    let req_id = Uuid::new_v4().simple().to_string();
    let ssml = build_ssml(text, voice);
    let ssml_msg = format!(
        "X-RequestId:{req_id}\r\n\
         Content-Type:application/ssml+xml\r\n\
         Path:ssml\r\n\r\n\
         {ssml}"
    );
    ws.send(Message::Text(ssml_msg))
        .await
        .context("发送 Edge TTS SSML 失败")?;

    let mut audio = Vec::with_capacity(16 * 1024);
    while let Some(frame) = ws.next().await {
        match frame.context("读取 Edge TTS 数据帧失败")? {
            Message::Binary(data) => {
                if data.len() < 2 {
                    continue;
                }
                let header_len = u16::from_be_bytes([data[0], data[1]]) as usize;
                let payload_start = 2 + header_len;
                if payload_start > data.len() {
                    continue;
                }
                let header_str = std::str::from_utf8(&data[2..payload_start]).unwrap_or("");
                if header_str.contains("Path:audio") {
                    audio.extend_from_slice(&data[payload_start..]);
                }
            }
            Message::Text(txt) => {
                if txt.contains("Path:turn.end") {
                    break;
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    let _ = ws.close(None).await;

    if audio.len() < MIN_AUDIO_BYTES {
        bail!("Edge TTS 返回音频为空");
    }
    Ok(audio)
}

/// 优先读取本地缓存，未命中时走 Edge TTS 合成并落盘缓存。
pub async fn fetch_cached_audio(app: &AppHandle, text: &str, voice: &str) -> Option<PathBuf> {
    let voice = if voice.trim().is_empty() {
        DEFAULT_EDGE_VOICE
    } else {
        voice.trim()
    };
    let cache_dir = config::config_dir(app).ok()?.join(AUDIO_CACHE_DIR);
    let path = cache_dir.join(cache_filename(text, voice));

    if let Ok(meta) = fs::metadata(&path) {
        if meta.len() >= MIN_AUDIO_BYTES as u64 {
            return Some(path);
        }
    }

    let bytes = match tokio::time::timeout(EDGE_TIMEOUT, synthesize_bytes(text, voice)).await {
        Ok(Ok(bytes)) => bytes,
        Ok(Err(e)) => {
            eprintln!("[edge_tts] 合成失败，回退系统朗读: {e}");
            return None;
        }
        Err(_) => {
            eprintln!("[edge_tts] 合成超时，回退系统朗读");
            return None;
        }
    };

    let _ = fs::create_dir_all(&cache_dir);
    let tmp = path.with_extension("mp3.tmp");
    if fs::write(&tmp, &bytes).is_ok() && fs::rename(&tmp, &path).is_ok() {
        Some(path)
    } else {
        let _ = fs::remove_file(&tmp);
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_v2_gec_format_aligned_to_5_min_window() {
        let a = generate_sec_ms_gec(1_735_000_000);
        let b = generate_sec_ms_gec(1_735_000_120);
        let (cs64, sha) = a.split_once('-').expect("v2 token should contain '-'");
        assert_eq!(cs64.len(), 16);
        assert_eq!(sha.len(), 64);
        assert!(cs64
            .chars()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_lowercase()));
        assert!(sha
            .chars()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_lowercase()));
        // 落在同一个 300 秒窗口内应产生相同签名
        assert_eq!(a, b);
    }

    #[test]
    fn escapes_xml_special_chars_in_ssml() {
        let ssml = build_ssml("A & B < \"C\"", DEFAULT_EDGE_VOICE);
        assert!(ssml.contains("A &amp; B &lt; &quot;C&quot;"));
        assert!(ssml.contains(DEFAULT_EDGE_VOICE));
    }

    #[tokio::test]
    #[ignore = "hits live Microsoft Edge TTS endpoint"]
    async fn live_edge_tts_smoke_test() {
        let bytes = synthesize_bytes(
            "The quick brown fox jumps over the lazy dog.",
            DEFAULT_EDGE_VOICE,
        )
        .await
        .expect("Edge TTS synthesis should succeed");
        println!("Edge TTS synthesized {} bytes of MP3", bytes.len());
        assert!(bytes.len() > 2048);
    }
}
