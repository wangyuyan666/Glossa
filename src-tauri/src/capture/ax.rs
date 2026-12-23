//! 通过 macOS Accessibility API 读取当前焦点控件的选中文本与上下文。
//!
//! 优先读取：
//! - `AXSelectedText`：选中的文字本身
//! - `AXValue` + `AXSelectedTextRange`：整段文本 + UTF-16 选区，交由 `context.rs` 切出原句
//!
//! 上下文是尽力而为的：Electron / Chrome 系应用的 AX 实现参差，经常拿不到 `AXValue`，
//! 此时优雅降级为 `context: None`。

use super::Selection;

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::{c_char, c_void};

    use crate::capture::context;
    use crate::capture::Selection;

    type CFTypeRef = *const c_void;
    type CFStringRef = *const c_void;
    type AXUIElementRef = *const c_void;
    type AXValueRef = *const c_void;

    const K_AX_ERROR_SUCCESS: i32 = 0;
    const K_AX_VALUE_TYPE_CF_RANGE: u32 = 4;
    const K_CF_STRING_ENCODING_UTF8: u32 = 0x0800_0100;
    /// 回退读取 `AXValue` 时的最大 UTF-16 长度（约 100K 字符），防止大文件/长网页整篇拷贝卡顿。
    const MAX_AX_VALUE_LEN: isize = 100_000;
    /// 用 `AXStringForRange` 按窗口拉取上下文时，选区两侧各多取的 UTF-16 code unit 数。
    const WINDOW_PADDING_U16: usize = 220;

    #[repr(C)]
    #[derive(Clone, Copy, Debug, Default)]
    struct CFRange {
        location: isize,
        length: isize,
    }

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXUIElementCreateSystemWide() -> AXUIElementRef;
        fn AXUIElementCreateApplication(pid: i32) -> AXUIElementRef;
        fn AXUIElementCopyAttributeValue(
            element: AXUIElementRef,
            attribute: CFStringRef,
            value: *mut CFTypeRef,
        ) -> i32;
        fn AXUIElementCopyParameterizedAttributeValue(
            element: AXUIElementRef,
            parameterized_attribute: CFStringRef,
            parameter: CFTypeRef,
            result: *mut CFTypeRef,
        ) -> i32;
        fn AXUIElementSetAttributeValue(
            element: AXUIElementRef,
            attribute: CFStringRef,
            value: CFTypeRef,
        ) -> i32;
        fn AXValueCreate(value_type: u32, value_ptr: *const c_void) -> AXValueRef;
        fn AXValueGetValue(value: AXValueRef, value_type: u32, value_ptr: *mut c_void) -> bool;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        static kCFBooleanTrue: CFTypeRef;
        fn CFRelease(cf: CFTypeRef);
        fn CFGetTypeID(cf: CFTypeRef) -> usize;
        fn CFStringGetTypeID() -> usize;
        fn CFStringCreateWithBytes(
            alloc: CFTypeRef,
            bytes: *const u8,
            num_bytes: isize,
            encoding: u32,
            is_external_representation: bool,
        ) -> CFStringRef;
        fn CFStringGetLength(the_string: CFStringRef) -> isize;
        fn CFStringGetMaximumSizeForEncoding(length: isize, encoding: u32) -> isize;
        fn CFStringGetCString(
            the_string: CFStringRef,
            buffer: *mut c_char,
            buffer_size: isize,
            encoding: u32,
        ) -> bool;
    }

    /// 自动释放 `CFTypeRef` 的 RAII 守卫，避免提前返回泄漏 CoreFoundation 对象。
    struct CfGuard(CFTypeRef);

    impl CfGuard {
        fn new(ptr: CFTypeRef) -> Option<Self> {
            if ptr.is_null() {
                None
            } else {
                Some(Self(ptr))
            }
        }

        fn as_ptr(&self) -> CFTypeRef {
            self.0
        }
    }

    impl Drop for CfGuard {
        fn drop(&mut self) {
            unsafe { CFRelease(self.0) };
        }
    }

    fn cf_string(s: &str) -> Option<CfGuard> {
        let ptr = unsafe {
            CFStringCreateWithBytes(
                std::ptr::null(),
                s.as_ptr(),
                s.len() as isize,
                K_CF_STRING_ENCODING_UTF8,
                false,
            )
        };
        CfGuard::new(ptr)
    }

    fn cf_to_string(cf: CFTypeRef, max_len: Option<isize>) -> Option<String> {
        if cf.is_null() {
            return None;
        }
        unsafe {
            if CFGetTypeID(cf) != CFStringGetTypeID() {
                return None;
            }
            let len = CFStringGetLength(cf);
            if len <= 0 {
                return Some(String::new());
            }
            if let Some(limit) = max_len {
                if len > limit {
                    return None;
                }
            }
            let max_bytes = CFStringGetMaximumSizeForEncoding(len, K_CF_STRING_ENCODING_UTF8) + 1;
            if max_bytes <= 1 {
                return None;
            }
            let mut buf = vec![0u8; max_bytes as usize];
            let ok = CFStringGetCString(
                cf,
                buf.as_mut_ptr() as *mut c_char,
                max_bytes,
                K_CF_STRING_ENCODING_UTF8,
            );
            if !ok {
                return None;
            }
            let nul_pos = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
            String::from_utf8(buf[..nul_pos].to_vec()).ok()
        }
    }

    fn copy_attr(element: AXUIElementRef, attr: &str) -> Option<CfGuard> {
        let key = cf_string(attr)?;
        let mut out: CFTypeRef = std::ptr::null();
        let err = unsafe { AXUIElementCopyAttributeValue(element, key.as_ptr(), &mut out) };
        if err != K_AX_ERROR_SUCCESS {
            return None;
        }
        CfGuard::new(out)
    }

    fn copy_string_attr(element: AXUIElementRef, attr: &str, max_len: Option<isize>) -> Option<String> {
        let val = copy_attr(element, attr)?;
        cf_to_string(val.as_ptr(), max_len)
    }

    /// 优先用 `AXStringForRange` 只拉取选区附近的局部文本，避免大文件整篇拷贝。
    fn copy_string_for_range(element: AXUIElementRef, loc: usize, len: usize) -> Option<String> {
        let range = CFRange {
            location: isize::try_from(loc).ok()?,
            length: isize::try_from(len).ok()?,
        };
        let param = CfGuard::new(unsafe {
            AXValueCreate(
                K_AX_VALUE_TYPE_CF_RANGE,
                (&range as *const CFRange).cast::<c_void>(),
            )
        })?;
        let key = cf_string("AXStringForRange")?;
        let mut out: CFTypeRef = std::ptr::null();
        let err = unsafe {
            AXUIElementCopyParameterizedAttributeValue(
                element,
                key.as_ptr(),
                param.as_ptr(),
                &mut out,
            )
        };
        if err != K_AX_ERROR_SUCCESS {
            return None;
        }
        let val = CfGuard::new(out)?;
        cf_to_string(val.as_ptr(), Some(MAX_AX_VALUE_LEN))
    }

    fn copy_range_attr(element: AXUIElementRef, attr: &str) -> Option<(usize, usize)> {
        let val = copy_attr(element, attr)?;
        let mut range = CFRange::default();
        let ok = unsafe {
            AXValueGetValue(
                val.as_ptr(),
                K_AX_VALUE_TYPE_CF_RANGE,
                (&mut range as *mut CFRange).cast::<c_void>(),
            )
        };
        if !ok || range.location < 0 || range.length <= 0 {
            return None;
        }
        Some((range.location as usize, range.length as usize))
    }

    /// Chrome / Electron 应用默认懒加载 AX 树，设置 `AXManualAccessibility = true`
    /// 可显著提高它们返回选中文本的成功率；不支持的应用会安全忽略。
    fn enable_manual_accessibility(pid: i32) {
        let Some(app_el) = CfGuard::new(unsafe { AXUIElementCreateApplication(pid) }) else {
            return;
        };
        if let Some(attr) = cf_string("AXManualAccessibility") {
            unsafe {
                let _ = AXUIElementSetAttributeValue(app_el.as_ptr(), attr.as_ptr(), kCFBooleanTrue);
            }
        }
    }

    pub fn capture(frontmost_pid: Option<i32>) -> Option<Selection> {
        if let Some(pid) = frontmost_pid {
            enable_manual_accessibility(pid);
        }

        let system = CfGuard::new(unsafe { AXUIElementCreateSystemWide() })?;
        let focused = copy_attr(system.as_ptr(), "AXFocusedUIElement")?;

        let selected_attr = copy_string_attr(focused.as_ptr(), "AXSelectedText", None)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let range = copy_range_attr(focused.as_ptr(), "AXSelectedTextRange");

        // 优先用 AXStringForRange 只取选区前后一个小窗口，既快又不怕大文档；
        // 应用不支持该参数化属性时，再回退到带长度上限的 AXValue。
        let window_and_rel = range.and_then(|(loc, len)| {
            let win_start = loc.saturating_sub(WINDOW_PADDING_U16);
            let rel_loc = loc - win_start;
            let win_len = rel_loc.saturating_add(len).saturating_add(WINDOW_PADDING_U16);
            if let Some(snippet) = copy_string_for_range(focused.as_ptr(), win_start, win_len) {
                return Some((snippet, rel_loc, len));
            }
            let full = copy_string_attr(focused.as_ptr(), "AXValue", Some(MAX_AX_VALUE_LEN))?;
            Some((full, loc, len))
        });

        let (text, context) = match (selected_attr, window_and_rel) {
            (Some(text), Some((buf, rel_loc, len))) => {
                let ctx = context::extract_context(&buf, rel_loc, len);
                (text, ctx)
            }
            (Some(text), None) => (text, None),
            (None, Some((buf, rel_loc, len))) => {
                let text = context::slice_utf16_range(&buf, rel_loc, len)?;
                let ctx = context::extract_context(&buf, rel_loc, len);
                (text, ctx)
            }
            _ => return None,
        };

        Some(Selection { text, context })
    }
}

pub fn capture(frontmost_pid: Option<i32>) -> Option<Selection> {
    #[cfg(target_os = "macos")]
    {
        imp::capture(frontmost_pid)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = frontmost_pid;
        None
    }
}
