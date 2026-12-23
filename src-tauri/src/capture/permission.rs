//! macOS 辅助功能（Accessibility）权限查询、申请与跳转系统设置。
//!
//! 只需要辅助功能这一个权限（不需要输入监控）：快捷键由 `RegisterEventHotKey` 监听，
//! AX 读选区和 `CGEventPost` 发送 `Cmd+C` 兜底都只要求辅助功能权限。

use anyhow::Result;

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::c_void;
    use std::process::Command;

    use anyhow::{Context, Result};

    type CFTypeRef = *const c_void;
    type CFDictionaryRef = *const c_void;
    type CFStringRef = *const c_void;

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXIsProcessTrusted() -> bool;
        fn AXIsProcessTrustedWithOptions(options: CFDictionaryRef) -> bool;
        static kAXTrustedCheckOptionPrompt: CFStringRef;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        static kCFBooleanTrue: CFTypeRef;
        fn CFDictionaryCreate(
            allocator: CFTypeRef,
            keys: *const CFTypeRef,
            values: *const CFTypeRef,
            num_values: isize,
            key_callbacks: CFTypeRef,
            value_callbacks: CFTypeRef,
        ) -> CFDictionaryRef;
        fn CFRelease(cf: CFTypeRef);
    }

    pub fn is_trusted() -> bool {
        unsafe { AXIsProcessTrusted() }
    }

    pub fn request_trust() -> bool {
        unsafe {
            let keys = [kAXTrustedCheckOptionPrompt as CFTypeRef];
            let values = [kCFBooleanTrue];
            let options = CFDictionaryCreate(
                std::ptr::null(),
                keys.as_ptr(),
                values.as_ptr(),
                1,
                std::ptr::null(),
                std::ptr::null(),
            );
            if options.is_null() {
                return AXIsProcessTrusted();
            }
            let trusted = AXIsProcessTrustedWithOptions(options);
            CFRelease(options);
            trusted
        }
    }

    pub fn open_accessibility_settings() -> Result<()> {
        let status = Command::new("open")
            .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
            .status()
            .context("无法打开系统设置")?;
        if !status.success() {
            anyhow::bail!("打开系统设置失败（退出码 {:?}）", status.code());
        }
        Ok(())
    }
}

/// 静默检查当前进程是否有辅助功能权限，不弹窗。
pub fn is_trusted() -> bool {
    #[cfg(target_os = "macos")]
    {
        imp::is_trusted()
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}

/// 检查权限并在未授权时弹系统提示框。只在用户主动打开快捷键取词开关时调用。
pub fn request_trust() -> bool {
    #[cfg(target_os = "macos")]
    {
        imp::request_trust()
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}

/// 跳转到「系统设置 → 隐私与安全性 → 辅助功能」。
pub fn open_accessibility_settings() -> Result<()> {
    #[cfg(target_os = "macos")]
    {
        imp::open_accessibility_settings()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Ok(())
    }
}
