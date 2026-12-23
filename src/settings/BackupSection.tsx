import { useRef, useState } from "react";

import * as api from "../lib/api";

interface Props {
  /** 恢复成功后通知设置页重新从磁盘加载最新配置 */
  onRestored: () => void;
}

type Status =
  | { kind: "idle" }
  | { kind: "busy"; message: string }
  | { kind: "ok"; message: string; path?: string }
  | { kind: "fail"; message: string };

/**
 * 单文件 JSON 备份与恢复。
 *
 * 导出直接写入「下载」目录（支持在 Finder 中定位）；
 * 恢复使用原生文件选择器读入 `.json`，提供「合并」与「覆盖」两种模式。
 */
export function BackupSection({ onRestored }: Props) {
  const [includeSecrets, setIncludeSecrets] = useState(true);
  const [replaceMode, setReplaceMode] = useState(false);
  const [pendingReplaceRaw, setPendingReplaceRaw] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const runExport = async () => {
    setPendingReplaceRaw(null);
    setStatus({ kind: "busy", message: "等待选择保存位置…" });
    try {
      const res = await api.exportBackup(includeSecrets);
      if (!res) {
        setStatus({ kind: "idle" });
        return;
      }
      setStatus({
        kind: "ok",
        path: res.path,
        message: `备份已保存到 ${res.path}（含 ${res.lookups} 条记录、${res.turns} 条追问、${res.wordFlags} 个生词标记${res.includesSecrets ? "，包含密钥" : "，已脱敏"}）。`,
      });
    } catch (e) {
      setStatus({ kind: "fail", message: `导出失败：${e}` });
    }
  };

  const executeImport = async (raw: string, replace: boolean) => {
    setPendingReplaceRaw(null);
    setStatus({ kind: "busy", message: "正在恢复数据…" });
    try {
      const res = await api.importBackup(raw, replace);
      onRestored();
      setStatus({
        kind: "ok",
        message: `恢复完成：导入 ${res.lookups} 条历史、${res.turns} 条追问、${res.wordFlags} 个生词标记${res.includesSecrets ? "" : "（脱敏备份，已保留本机已有密钥）"}。`,
      });
    } catch (e) {
      setStatus({ kind: "fail", message: `恢复失败：${e}` });
    }
  };

  const onFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // 清空 value，允许用户连续选择同一个文件重试。
    e.target.value = "";
    if (!file) return;

    const raw = await file.text();
    if (replaceMode) {
      setPendingReplaceRaw(raw);
      setStatus({
        kind: "fail",
        message: `已选择「${file.name}」。覆盖模式会清空本机现有历史和生词记录，请确认是否继续。`,
      });
      return;
    }

    await executeImport(raw, false);
  };

  return (
    <section className="settings-card">
      <h2>备份与恢复</h2>
      <p className="muted">
        将所有模型配置、提示词模板、查询历史、追问对话和生词本导出为单个 JSON 文件，换机或重装时可一键恢复。
      </p>

      <div className="settings-backup-block">
        <label className="settings-capture-toggle">
          <input
            type="checkbox"
            checked={includeSecrets}
            onChange={(e) => setIncludeSecrets(e.target.checked)}
          />
          <span>导出时包含 API Key 与欧路 Token（分享配置时请取消勾选）</span>
        </label>

        <div className="settings-backup-actions">
          <button
            type="button"
            className="primary"
            disabled={status.kind === "busy"}
            onClick={() => void runExport()}
          >
            导出备份…
          </button>
          {status.kind === "ok" && status.path && (
            <button
              type="button"
              onClick={() => void api.revealInFinder(status.path!)}
            >
              在 Finder 中显示
            </button>
          )}
        </div>
      </div>

      <div className="settings-capture-divider" />

      <div className="settings-backup-block">
        <div className="settings-backup-modes" role="radiogroup" aria-label="恢复方式">
          <label className="settings-capture-toggle">
            <input
              type="radio"
              name="backup-mode"
              checked={!replaceMode}
              onChange={() => {
                setReplaceMode(false);
                setPendingReplaceRaw(null);
              }}
            />
            <span>合并导入（推荐：保留现有历史，合并备份记录）</span>
          </label>
          <label className="settings-capture-toggle">
            <input
              type="radio"
              name="backup-mode"
              checked={replaceMode}
              onChange={() => setReplaceMode(true)}
            />
            <span>覆盖恢复（清空当前历史与生词本后完整还原）</span>
          </label>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          style={{ display: "none" }}
          onChange={(e) => void onFileSelected(e)}
        />

        <div className="settings-backup-actions">
          <button
            type="button"
            disabled={status.kind === "busy"}
            onClick={() => fileInputRef.current?.click()}
          >
            选择备份文件恢复…
          </button>

          {pendingReplaceRaw && (
            <>
              <button
                type="button"
                className="danger"
                onClick={() => void executeImport(pendingReplaceRaw, true)}
              >
                确认覆盖恢复
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingReplaceRaw(null);
                  setStatus({ kind: "idle" });
                }}
              >
                取消
              </button>
            </>
          )}
        </div>
      </div>

      {status.kind !== "idle" && (
        <p className={`status status--${status.kind}`}>{status.message}</p>
      )}
    </section>
  );
}
