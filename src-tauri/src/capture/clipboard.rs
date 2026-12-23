//! `Cmd+C` 剪贴板兜底取词。
//!
//! 当目标应用（如部分 Electron / Canvas / PDF 阅读器）不提供 AX 选区属性时，
//! 走这条兜底路径：备份旧剪贴板 → 发送 `Cmd+C` → 轮询读取新文本 → 还原旧剪贴板。
//! 剪贴板路径拿不到上下文，调用方将其包装为 `context: None`。

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::{c_char, c_void, CStr, CString};
    use std::thread;
    use std::time::Duration;

    use objc2::msg_send;
    use objc2::rc::autoreleasepool;
    use objc2::runtime::{AnyClass, AnyObject, Bool};

    type CGEventRef = *mut c_void;
    type CGEventSourceRef = *const c_void;

    /// macOS 虚拟键码：`C` 键。
    const K_VK_ANSI_C: u16 = 0x08;
    /// 仅设置 Command 修饰键，屏蔽用户尚未松开的 Shift/Option，避免误触发 `⌘⇧C`（如 Chrome DevTools）。
    const K_CG_EVENT_FLAG_MASK_COMMAND: u64 = 0x0010_0000;
    /// `kCGHIDEventTap = 0`
    const K_CG_HID_EVENT_TAP: u32 = 0;
    /// `kCGEventSourceStatePrivate = -1`：隔离当前物理键盘的修饰键状态。
    const K_CG_EVENT_SOURCE_STATE_PRIVATE: i32 = -1;

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn CGEventSourceCreate(state_id: i32) -> CGEventSourceRef;
        fn CGEventCreateKeyboardEvent(
            source: CGEventSourceRef,
            virtual_key: u16,
            key_down: bool,
        ) -> CGEventRef;
        fn CGEventSetFlags(event: CGEventRef, flags: u64);
        fn CGEventPost(tap: u32, event: CGEventRef);
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRelease(cf: *const c_void);
    }

    /// 一个剪贴板条目的所有 `(UTI 类型名, 原始字节)` 备份。
    type SavedItem = Vec<(String, Vec<u8>)>;

    unsafe fn nsstring_from_str(s: &str) -> *mut AnyObject {
        let Some(cls) = AnyClass::get(c"NSString") else {
            return std::ptr::null_mut();
        };
        let Ok(cstr) = CString::new(s) else {
            return std::ptr::null_mut();
        };
        msg_send![cls, stringWithUTF8String: cstr.as_ptr()]
    }

    unsafe fn nsstring_to_string(obj: *mut AnyObject) -> Option<String> {
        if obj.is_null() {
            return None;
        }
        let ptr: *const c_char = msg_send![obj, UTF8String];
        if ptr.is_null() {
            return None;
        }
        CStr::from_ptr(ptr).to_str().ok().map(str::to_string)
    }

    unsafe fn general_pasteboard() -> Option<*mut AnyObject> {
        let cls = AnyClass::get(c"NSPasteboard")?;
        let pb: *mut AnyObject = msg_send![cls, generalPasteboard];
        if pb.is_null() {
            None
        } else {
            Some(pb)
        }
    }

    unsafe fn snapshot_pasteboard(pb: *mut AnyObject) -> Vec<SavedItem> {
        let mut saved = Vec::new();
        let items: *mut AnyObject = msg_send![pb, pasteboardItems];
        if items.is_null() {
            return saved;
        }
        let item_count: usize = msg_send![items, count];
        for i in 0..item_count {
            let item: *mut AnyObject = msg_send![items, objectAtIndex: i];
            if item.is_null() {
                continue;
            }
            let types: *mut AnyObject = msg_send![item, types];
            if types.is_null() {
                continue;
            }
            let type_count: usize = msg_send![types, count];
            let mut entries = Vec::new();
            for j in 0..type_count {
                let uti_obj: *mut AnyObject = msg_send![types, objectAtIndex: j];
                let Some(uti) = nsstring_to_string(uti_obj) else {
                    continue;
                };
                let data: *mut AnyObject = msg_send![item, dataForType: uti_obj];
                if data.is_null() {
                    continue;
                }
                let len: usize = msg_send![data, length];
                let bytes_ptr: *const u8 = msg_send![data, bytes];
                let bytes = if len == 0 || bytes_ptr.is_null() {
                    Vec::new()
                } else {
                    std::slice::from_raw_parts(bytes_ptr, len).to_vec()
                };
                entries.push((uti, bytes));
            }
            if !entries.is_empty() {
                saved.push(entries);
            }
        }
        saved
    }

    unsafe fn restore_pasteboard(pb: *mut AnyObject, saved: &[SavedItem]) {
        let _: isize = msg_send![pb, clearContents];
        if saved.is_empty() {
            return;
        }
        let Some(item_cls) = AnyClass::get(c"NSPasteboardItem") else {
            return;
        };
        let Some(data_cls) = AnyClass::get(c"NSData") else {
            return;
        };
        let Some(arr_cls) = AnyClass::get(c"NSMutableArray") else {
            return;
        };

        let arr: *mut AnyObject = msg_send![arr_cls, arrayWithCapacity: saved.len()];
        if arr.is_null() {
            return;
        }

        for entries in saved {
            let item: *mut AnyObject = msg_send![item_cls, new];
            if item.is_null() {
                continue;
            }
            for (uti, bytes) in entries {
                let uti_obj = nsstring_from_str(uti);
                if uti_obj.is_null() {
                    continue;
                }
                let data: *mut AnyObject = msg_send![
                    data_cls,
                    dataWithBytes: bytes.as_ptr() as *const c_void,
                    length: bytes.len()
                ];
                if !data.is_null() {
                    let _: Bool = msg_send![item, setData: data, forType: uti_obj];
                }
            }
            let _: () = msg_send![arr, addObject: item];
            let _: () = msg_send![item, release];
        }

        let _: Bool = msg_send![pb, writeObjects: arr];
    }

    unsafe fn read_string(pb: *mut AnyObject) -> Option<String> {
        let uti = nsstring_from_str("public.utf8-plain-text");
        if uti.is_null() {
            return None;
        }
        let s: *mut AnyObject = msg_send![pb, stringForType: uti];
        nsstring_to_string(s)
            .map(|text| text.trim().to_string())
            .filter(|text| !text.is_empty())
    }

    fn send_cmd_c() {
        unsafe {
            let source = CGEventSourceCreate(K_CG_EVENT_SOURCE_STATE_PRIVATE);
            let down = CGEventCreateKeyboardEvent(source, K_VK_ANSI_C, true);
            if !down.is_null() {
                CGEventSetFlags(down, K_CG_EVENT_FLAG_MASK_COMMAND);
                CGEventPost(K_CG_HID_EVENT_TAP, down);
                CFRelease(down as *const c_void);
            }
            thread::sleep(Duration::from_millis(8));
            let up = CGEventCreateKeyboardEvent(source, K_VK_ANSI_C, false);
            if !up.is_null() {
                CGEventSetFlags(up, K_CG_EVENT_FLAG_MASK_COMMAND);
                CGEventPost(K_CG_HID_EVENT_TAP, up);
                CFRelease(up as *const c_void);
            }
            if !source.is_null() {
                CFRelease(source);
            }
        }
    }

    pub fn capture() -> Option<String> {
        autoreleasepool(|_| unsafe {
            let pb = general_pasteboard()?;
            let before_count: isize = msg_send![pb, changeCount];
            let backup = snapshot_pasteboard(pb);

            send_cmd_c();

            // 目标应用处理 Cmd+C 需要几十毫秒，短轮询最多等 180ms。
            let mut changed = false;
            for _ in 0..12 {
                thread::sleep(Duration::from_millis(15));
                let now_count: isize = msg_send![pb, changeCount];
                if now_count != before_count {
                    changed = true;
                    break;
                }
            }

            if !changed {
                return None;
            }

            let text = read_string(pb);
            restore_pasteboard(pb, &backup);
            text
        })
    }
}

pub fn capture() -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        imp::capture()
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}
