//! 从整段文本里按 AX 给出的 UTF-16 range 切出前后文。
//!
//! 纯函数模块，不依赖任何 macOS API，可直接用 `cargo test` 验证。
//!
//! macOS Accessibility API 返回的 `CFRange` 是 **UTF-16 code unit** 偏移与长度，
//! 而 Rust `String` 是 UTF-8。中英混排或含 emoji 时，直接把 range 当字节偏移切片会 panic。
//! 本模块统一通过 UTF-16 → UTF-8 字符边界映射处理。

/// 选区左右两侧各自最多回溯/延伸的字符数（超出时按词边界截断）。
const MAX_SIDE_CHARS: usize = 160;
/// 最终上下文的最大字符数上限，避免整篇无标点长文被塞进提示词。
const MAX_CONTEXT_CHARS: usize = 360;

/// 把 UTF-16 code unit 区间 `(location, length)` 安全映射到 `text` 的 UTF-8 字节区间。
///
/// - `length == 0` 或 `location` 越界时返回 `None`。
/// - 若 `location` 或 `location + length` 恰好落在代理对（surrogate pair，如 emoji）中间，
///   自动对齐到包含该字符的完整边界，绝不 panic。
pub fn utf16_range_to_byte_range(
    text: &str,
    utf16_location: usize,
    utf16_length: usize,
) -> Option<(usize, usize)> {
    if utf16_length == 0 {
        return None;
    }

    let utf16_end = utf16_location.checked_add(utf16_length)?;
    let mut u16_pos = 0usize;
    let mut start_byte: Option<usize> = None;
    let mut end_byte: Option<usize> = None;

    for (byte_idx, ch) in text.char_indices() {
        let ch_u16 = ch.len_utf16();
        let next_u16 = u16_pos + ch_u16;

        if start_byte.is_none() && utf16_location < next_u16 {
            start_byte = Some(byte_idx);
        }

        if end_byte.is_none() && utf16_end <= next_u16 {
            // 若结束位置落在字符起始（即 utf16_end == u16_pos），取 byte_idx；
            // 若落在字符内部或末尾，包含整个字符。
            end_byte = Some(if utf16_end == u16_pos {
                byte_idx
            } else {
                byte_idx + ch.len_utf8()
            });
            break;
        }

        u16_pos = next_u16;
    }

    let start = start_byte?;
    let end = end_byte.unwrap_or(text.len());
    if start >= end {
        return None;
    }
    Some((start, end))
}

/// 用 UTF-16 range 从整段文本中切出选中内容本身（作为 `kAXSelectedTextAttribute` 缺失时的补充）。
pub fn slice_utf16_range(
    full_text: &str,
    utf16_location: usize,
    utf16_length: usize,
) -> Option<String> {
    let (start, end) = utf16_range_to_byte_range(full_text, utf16_location, utf16_length)?;
    let selected = full_text[start..end].trim();
    if selected.is_empty() {
        None
    } else {
        Some(selected.to_string())
    }
}

/// 从整段文本中提取选中内容所在的原句/前后文。
///
/// 若选中的内容本身就已经覆盖了整句（或上下文与选中内容相同），返回 `None`，
/// 避免把同一句话重复传给模型。
pub fn extract_context(
    full_text: &str,
    utf16_location: usize,
    utf16_length: usize,
) -> Option<String> {
    let (sel_start, sel_end) = utf16_range_to_byte_range(full_text, utf16_location, utf16_length)?;
    let selected_norm = normalize_whitespace(&full_text[sel_start..sel_end]);
    if selected_norm.is_empty() {
        return None;
    }

    let (left_byte, truncated_left) = find_left_boundary(full_text, sel_start);
    let (right_byte, truncated_right) = find_right_boundary(full_text, sel_end);

    let mut context = normalize_whitespace(&full_text[left_byte..right_byte]);
    if context.is_empty() || context == selected_norm {
        return None;
    }

    // 极端情况下选区本身很长导致总长超限，此时直接放弃上下文（选区本身已经足够长了）。
    if context.chars().count() > MAX_CONTEXT_CHARS {
        return None;
    }

    if truncated_left {
        context = format!("…{context}");
    }
    if truncated_right {
        context.push('…');
    }

    Some(context)
}

/// 向左寻找句子起点，最多回溯 `MAX_SIDE_CHARS` 个字符。
/// 返回 `(byte_index, was_truncated)`。
fn find_left_boundary(text: &str, sel_start: usize) -> (usize, bool) {
    let before = &text[..sel_start];
    let chars: Vec<(usize, char)> = before.char_indices().collect();
    if chars.is_empty() {
        return (0, false);
    }

    let min_idx = chars.len().saturating_sub(MAX_SIDE_CHARS);
    for i in (min_idx..chars.len()).rev() {
        let (_, ch) = chars[i];
        if ch == '\n' || ch == '\r' {
            let next_byte = chars.get(i + 1).map(|(b, _)| *b).unwrap_or(sel_start);
            return (next_byte, false);
        }
        if matches!(ch, '。' | '！' | '？') {
            let next_byte = chars.get(i + 1).map(|(b, _)| *b).unwrap_or(sel_start);
            return (next_byte, false);
        }
        if matches!(ch, '.' | '!' | '?') {
            // 英文句末标点后通常跟着空白或闭合引号；小数点（3.14）或域名（example.com）不算句界。
            let next_ch = chars.get(i + 1).map(|(_, c)| *c);
            let prev_ch = i.checked_sub(1).and_then(|p| chars.get(p)).map(|(_, c)| *c);
            let followed_by_space = matches!(next_ch, Some(c) if c.is_whitespace());
            let decimal = ch == '.'
                && matches!(prev_ch, Some(c) if c.is_ascii_digit())
                && matches!(next_ch, Some(c) if c.is_ascii_digit());
            if followed_by_space && !decimal {
                let next_byte = chars.get(i + 1).map(|(b, _)| *b).unwrap_or(sel_start);
                return (next_byte, false);
            }
        }
    }

    if min_idx == 0 {
        return (0, false);
    }

    // 达到字符上限时尽量对齐到词边界，避免把英文单词从中间劈开。
    let mut cut = min_idx;
    while cut < chars.len() && !chars[cut].1.is_whitespace() {
        cut += 1;
    }
    let byte = chars
        .get(cut)
        .map(|(b, _)| *b)
        .unwrap_or(chars[min_idx].0);
    (byte, true)
}

/// 向右寻找句子终点，最多延伸 `MAX_SIDE_CHARS` 个字符。
/// 返回 `(byte_index, was_truncated)`。
fn find_right_boundary(text: &str, sel_end: usize) -> (usize, bool) {
    let after = &text[sel_end..];
    let chars: Vec<(usize, char)> = after.char_indices().collect();
    if chars.is_empty() {
        return (text.len(), false);
    }

    let max_idx = chars.len().min(MAX_SIDE_CHARS);
    for i in 0..max_idx {
        let (rel_byte, ch) = chars[i];
        if ch == '\n' || ch == '\r' {
            return (sel_end + rel_byte, false);
        }
        if matches!(ch, '。' | '！' | '？') {
            return (sel_end + rel_byte + ch.len_utf8(), false);
        }
        if matches!(ch, '.' | '!' | '?') {
            let next_ch = chars.get(i + 1).map(|(_, c)| *c);
            let is_end = next_ch.is_none()
                || matches!(next_ch, Some(c) if c.is_whitespace() || matches!(c, '"' | '\'' | '”' | '’' | ')' | ']'));
            if is_end {
                // 如果句末标点后紧跟闭合引号，一并带上更自然。
                let end_rel = match next_ch {
                    Some(c) if matches!(c, '"' | '\'' | '”' | '’') => {
                        chars[i + 1].0 + c.len_utf8()
                    }
                    _ => rel_byte + ch.len_utf8(),
                };
                return (sel_end + end_rel, false);
            }
        }
    }

    if max_idx == chars.len() {
        return (text.len(), false);
    }

    // 达到上限时往回找空白，避免截断单词。
    let mut cut = max_idx;
    while cut > 0 && !chars[cut - 1].1.is_whitespace() {
        cut -= 1;
    }
    let byte = if cut > 0 {
        sel_end + chars[cut].0
    } else {
        sel_end + chars[max_idx].0
    };
    (byte, true)
}

fn normalize_whitespace(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utf16_offset(s: &str, needle: &str) -> (usize, usize) {
        let byte_start = s.find(needle).expect("needle not found");
        let loc = s[..byte_start].encode_utf16().count();
        let len = needle.encode_utf16().count();
        (loc, len)
    }

    #[test]
    fn extracts_containing_english_sentence() {
        let paragraph = "First sentence here. She had to take on more responsibility at work. Last sentence.";
        let (loc, len) = utf16_offset(paragraph, "take on");
        let ctx = extract_context(paragraph, loc, len).unwrap();
        assert_eq!(ctx, "She had to take on more responsibility at work.");
    }

    #[test]
    fn handles_mixed_cjk_and_emoji_without_panicking() {
        // emoji 在 UTF-16 里占 2 个 code unit，中文占 1 个 code unit / 3 字节。
        let text = "今天学到一个词🔥：The system is remarkably resilient under load. 下一个。";
        let (loc, len) = utf16_offset(text, "resilient");
        let selected = slice_utf16_range(text, loc, len).unwrap();
        assert_eq!(selected, "resilient");

        let ctx = extract_context(text, loc, len).unwrap();
        assert_eq!(
            ctx,
            "今天学到一个词🔥：The system is remarkably resilient under load."
        );
    }

    #[test]
    fn surrogate_pair_split_aligns_safely() {
        let text = "A🔥B";
        // 'A' = 1 u16, '🔥' = 2 u16 (indices 1..3), 'B' = 1 u16 (index 3)
        // 故意从代理对中间切入
        let range = utf16_range_to_byte_range(text, 2, 1);
        assert_eq!(range, Some((1, 5))); // 对齐到完整 '🔥'
        assert_eq!(&text[1..5], "🔥");
    }

    #[test]
    fn returns_none_when_selection_is_the_whole_sentence() {
        let text = "She had to take on more responsibility.";
        let (loc, len) = utf16_offset(text, text);
        assert_eq!(extract_context(text, loc, len), None);
    }

    #[test]
    fn stops_at_newlines_and_does_not_split_decimals() {
        let text = "Line one\nThe growth rate hit 3.14 percent this quarter.\nLine three";
        let (loc, len) = utf16_offset(text, "quarter");
        let ctx = extract_context(text, loc, len).unwrap();
        assert_eq!(ctx, "The growth rate hit 3.14 percent this quarter.");
    }

    #[test]
    fn truncates_very_long_unpunctuated_text_with_ellipsis() {
        let prefix = "alpha ".repeat(40); // 240 chars
        let suffix = "omega ".repeat(40); // 240 chars
        let text = format!("{prefix}resilient {suffix}");
        let (loc, len) = utf16_offset(&text, "resilient");
        let ctx = extract_context(&text, loc, len).unwrap();
        assert!(ctx.contains("resilient"));
        assert!(ctx.starts_with('…'));
        assert!(ctx.ends_with('…'));
        assert!(ctx.chars().count() <= MAX_CONTEXT_CHARS + 2);
    }

    #[test]
    fn out_of_bounds_or_empty_range_returns_none() {
        assert_eq!(utf16_range_to_byte_range("hello", 0, 0), None);
        assert_eq!(utf16_range_to_byte_range("hello", 99, 2), None);
        assert_eq!(extract_context("hello world", 99, 2), None);
    }
}
