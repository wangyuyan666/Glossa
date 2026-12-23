import { useCallback, useEffect, useState } from "react";

import * as api from "../lib/api";
import {
  DEFAULT_CAPTURE_SHORTCUT,
  DEFAULT_TOGGLE_SHORTCUT,
  type Settings,
} from "../lib/types";

interface Props {
  shortcutEnabled: boolean;
  captureShortcut: string;
  toggleShortcutEnabled: boolean;
  toggleShortcut: string;
  savedShortcutEnabled: boolean | null;
  savedCaptureShortcut: string | null;
  savedToggleShortcutEnabled: boolean | null;
  savedToggleShortcut: string | null;
  /** 表单里当前的端口，可能还没保存 */
  port: number;
  /** 已落盘的端口。一键安装由 Rust 侧按落盘值生成 */
  savedPort: number | null;
  /** 保存操作的状态串，变化时触发重新拉取后端快捷键注册状态 */
  savedTick: string | null;
  onPatch: (fields: Partial<Settings>) => void;
}

type Status =
  | { kind: "idle" }
  | { kind: "ok"; message: string }
  | { kind: "fail"; message: string };

/** 把 Tauri 快捷键串格式化成 macOS 习惯的展示符号（如 CommandOrControl+Shift+E → ⌘⇧E）。 */
export function formatShortcut(raw: string): string {
  return raw
    .split("+")
    .map((part) => {
      switch (part.trim().toLowerCase()) {
        case "commandorcontrol":
        case "super":
        case "command":
        case "cmd":
          return "⌘";
        case "shift":
          return "⇧";
        case "alt":
        case "option":
          return "⌥";
        case "control":
        case "ctrl":
          return "⌃";
        case "space":
          return "Space";
        default:
          return part.trim().toUpperCase();
      }
    })
    .join("");
}

/** 把 KeyboardEvent 转成 Tauri global-shortcut 识别的快捷键串；不合法时返回 null。 */
export function shortcutFromKeyEvent(e: KeyboardEvent): string | null {
  const mods: string[] = [];
  if (e.metaKey) mods.push("CommandOrControl");
  if (e.ctrlKey) mods.push("Control");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  if (mods.length === 0) return null;

  // 忽略单独按下的修饰键。
  if (["Meta", "Control", "Alt", "Shift"].includes(e.key)) return null;

  let key: string | null = null;
  if (/^Key[A-Z]$/.test(e.code)) {
    key = e.code.slice(3);
  } else if (/^Digit[0-9]$/.test(e.code)) {
    key = e.code.slice(5);
  } else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.code)) {
    key = e.code;
  } else if (e.code === "Space") {
    key = "Space";
  }

  if (!key) return null;
  return [...mods, key].join("+");
}

/**
 * 取词配置。
 *
 * 两条路径并存：
 * 1. 全局快捷键 + Accessibility API（推荐，可拿到上下文）；
 * 2. PopClip 扩展（无需辅助功能权限，作为降级方案）。
 */
export function CaptureSection({
  shortcutEnabled,
  captureShortcut,
  toggleShortcutEnabled,
  toggleShortcut,
  savedShortcutEnabled,
  savedCaptureShortcut,
  savedToggleShortcutEnabled,
  savedToggleShortcut,
  port,
  savedPort,
  savedTick,
  onPatch,
}: Props) {
  const [trusted, setTrusted] = useState<boolean | null>(null);
  const [recordingTarget, setRecordingTarget] = useState<"capture" | "toggle" | null>(null);
  const [hotkeyErr, setHotkeyErr] = useState<string | null>(null);

  const [hasPopclip, setHasPopclip] = useState<boolean | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  const refreshAccess = useCallback(() => {
    void api.accessibilityTrusted().then(setTrusted).catch(() => {});
    void api.shortcutError().then(setHotkeyErr).catch(() => {});
  }, []);

  const refreshPopclip = useCallback(() => {
    void api.popclipInstalled().then(setHasPopclip);
  }, []);

  useEffect(() => {
    refreshAccess();
    window.addEventListener("focus", refreshAccess);
    return () => window.removeEventListener("focus", refreshAccess);
  }, [refreshAccess, savedTick]);

  // savedPort 变了说明刚保存过，重新探测一次 PopClip。
  useEffect(refreshPopclip, [refreshPopclip, savedPort]);

  useEffect(() => {
    if (!recordingTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecordingTarget(null);
        return;
      }
      const parsed = shortcutFromKeyEvent(e);
      if (parsed) {
        onPatch(
          recordingTarget === "capture"
            ? { captureShortcut: parsed }
            : { toggleShortcut: parsed },
        );
        setRecordingTarget(null);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingTarget, onPatch]);

  const toggleCapture = async (enabled: boolean) => {
    onPatch({ shortcutEnabled: enabled });
    // 只在用户主动打开开关时才触碰辅助功能权限；不打开就完全不申请。
    if (enabled) {
      const ok = await api.requestAccessibilityPermission().catch(() => false);
      setTrusted(ok);
    }
  };

  const portDirty = savedPort !== null && savedPort !== port;
  const shortcutDirty =
    savedShortcutEnabled !== null &&
    (savedShortcutEnabled !== shortcutEnabled ||
      savedCaptureShortcut !== captureShortcut);
  const toggleDirty =
    savedToggleShortcutEnabled !== null &&
    (savedToggleShortcutEnabled !== toggleShortcutEnabled ||
      savedToggleShortcut !== toggleShortcut);

  const install = async () => {
    try {
      const outcome = await api.installPopclipExtension();
      setStatus(
        outcome.opened
          ? {
              kind: "ok",
              message: "已交给 PopClip，在它弹出的确认框里点安装即可。",
            }
          : {
              kind: "fail",
              message: `未检测到 PopClip，扩展已生成在 ${outcome.path}，装好 PopClip 后双击它即可。`,
            },
      );
      setHasPopclip(outcome.opened);
    } catch (e) {
      setStatus({ kind: "fail", message: String(e) });
    }
  };

  return (
    <>
      <section className="settings-card">
        <h2>全局快捷键取词</h2>
        <p className="muted">
          在任意 app 里选中内容后按快捷键查词，并尽可能带出所在原句作为上下文；看完按 Esc 切回原应用。
        </p>

        <label className="settings-capture-toggle">
          <input
            type="checkbox"
            checked={shortcutEnabled}
            onChange={(e) => void toggleCapture(e.target.checked)}
          />
          <span>启用全局快捷键取词（打开时申请辅助功能权限）</span>
        </label>

        {shortcutEnabled && (
          <div className="settings-capture-box">
            <div className="settings-capture-row">
              <span className="settings-capture-label">取词快捷键</span>
              <button
                type="button"
                className={`settings-shortcut-btn${recordingTarget === "capture" ? " is-recording" : ""}`}
                onClick={() =>
                  setRecordingTarget((v) => (v === "capture" ? null : "capture"))
                }
              >
                {recordingTarget === "capture"
                  ? "请按下组合键（Esc 取消）"
                  : formatShortcut(captureShortcut)}
              </button>
              {captureShortcut !== DEFAULT_CAPTURE_SHORTCUT && (
                <button
                  type="button"
                  onClick={() => {
                    setRecordingTarget(null);
                    onPatch({ captureShortcut: DEFAULT_CAPTURE_SHORTCUT });
                  }}
                >
                  恢复默认
                </button>
              )}
            </div>

            <div className="settings-capture-row">
              <span className="settings-capture-label">辅助功能权限</span>
              {trusted ? (
                <span className="status status--ok">已授权</span>
              ) : (
                <>
                  <span className="status status--fail">未授权（无法读取其他应用选区）</span>
                  <button
                    type="button"
                    onClick={() => void api.openAccessibilitySettings()}
                  >
                    打开系统设置
                  </button>
                </>
              )}
            </div>

            {shortcutDirty && (
              <p className="status status--fail">
                快捷键设置尚未保存，请点底部「保存」后生效。
              </p>
            )}

            {hotkeyErr && <p className="status status--fail">{hotkeyErr}</p>}
          </div>
        )}
      </section>

      <section className="settings-card">
        <h2>全局唤出主窗口</h2>
        <p className="muted">
          随时呼出主窗口并聚焦查询框（方便手动查词或中译英），再次按下或按 Esc 隐藏并切回原应用。无需辅助功能权限。
        </p>

        <label className="settings-capture-toggle">
          <input
            type="checkbox"
            checked={toggleShortcutEnabled}
            onChange={(e) => onPatch({ toggleShortcutEnabled: e.target.checked })}
          />
          <span>启用全局唤出 / 隐藏主窗口快捷键</span>
        </label>

        {toggleShortcutEnabled && (
          <div className="settings-capture-box">
            <div className="settings-capture-row">
              <span className="settings-capture-label">唤出快捷键</span>
              <button
                type="button"
                className={`settings-shortcut-btn${recordingTarget === "toggle" ? " is-recording" : ""}`}
                onClick={() =>
                  setRecordingTarget((v) => (v === "toggle" ? null : "toggle"))
                }
              >
                {recordingTarget === "toggle"
                  ? "请按下组合键（Esc 取消）"
                  : formatShortcut(toggleShortcut)}
              </button>
              {toggleShortcut !== DEFAULT_TOGGLE_SHORTCUT && (
                <button
                  type="button"
                  onClick={() => {
                    setRecordingTarget(null);
                    onPatch({ toggleShortcut: DEFAULT_TOGGLE_SHORTCUT });
                  }}
                >
                  恢复默认
                </button>
              )}
            </div>

            {toggleDirty && (
              <p className="status status--fail">
                唤出快捷键尚未保存，请点底部「保存」后生效。
              </p>
            )}

            {hotkeyErr && !shortcutEnabled && (
              <p className="status status--fail">{hotkeyErr}</p>
            )}
          </div>
        )}
      </section>

      <section className="settings-card">
        <h2>PopClip 扩展（备选）</h2>
        <p className="muted">
          无需辅助功能权限，选中英文后点 PopClip 条上的 Glossa 图标查询（拿不到上下文）。
        </p>

        <label className="inline">
          本地监听端口
          <input
            type="number"
            value={port}
            onChange={(e) => onPatch({ port: Number(e.target.value) || 8765 })}
          />
        </label>
        <p className="muted">改端口后需重启 Glossa，并重新安装一次 PopClip 扩展。</p>

        {portDirty && (
          <p className="status status--fail">
            端口改成了 {port} 但还没保存。先点下方「保存」，再安装扩展，否则装出来的还是旧端口。
          </p>
        )}

        <button type="button" onClick={() => void install()}>
          安装到 PopClip
        </button>

        {hasPopclip === false && status.kind === "idle" && (
          <p className="status status--fail">
            未检测到 PopClip。它是收费软件，需先从{" "}
            <a href="https://www.popclip.app/" target="_blank" rel="noreferrer">
              popclip.app
            </a>{" "}
            安装。
          </p>
        )}

        {status.kind !== "idle" && (
          <p className={`status status--${status.kind}`}>{status.message}</p>
        )}
      </section>
    </>
  );
}
