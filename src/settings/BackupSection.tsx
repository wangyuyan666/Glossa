import { useRef, useState } from "react";

import * as api from "../lib/api";
import { useI18n } from "../lib/i18n";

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
  const { t } = useI18n();
  const [includeSecrets, setIncludeSecrets] = useState(true);
  const [replaceMode, setReplaceMode] = useState(false);
  const [pendingReplaceRaw, setPendingReplaceRaw] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const runExport = async () => {
    setPendingReplaceRaw(null);
    setStatus({ kind: "busy", message: t.exportPicking });
    try {
      const res = await api.exportBackup(includeSecrets);
      if (!res) {
        setStatus({ kind: "idle" });
        return;
      }
      setStatus({
        kind: "ok",
        path: res.path,
        message: t.exportSuccess(
          res.path,
          res.lookups,
          res.turns,
          res.wordFlags,
          res.includesSecrets,
        ),
      });
    } catch (e) {
      setStatus({ kind: "fail", message: t.exportFailed(String(e)) });
    }
  };

  const executeImport = async (raw: string, replace: boolean) => {
    setPendingReplaceRaw(null);
    setStatus({ kind: "busy", message: t.restoreBusy });
    try {
      const res = await api.importBackup(raw, replace);
      onRestored();
      setStatus({
        kind: "ok",
        message: t.restoreSuccess(
          res.lookups,
          res.turns,
          res.wordFlags,
          res.includesSecrets,
        ),
      });
    } catch (e) {
      setStatus({ kind: "fail", message: t.restoreFailed(String(e)) });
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
        message: t.restoreReplaceConfirmMsg(file.name),
      });
      return;
    }

    await executeImport(raw, false);
  };

  return (
    <section className="settings-card">
      <h2>{t.backupHeading}</h2>
      <p className="muted">{t.backupDesc}</p>

      <div className="settings-backup-block">
        <label className="settings-capture-toggle">
          <input
            type="checkbox"
            checked={includeSecrets}
            onChange={(e) => setIncludeSecrets(e.target.checked)}
          />
          <span>{t.includeSecrets}</span>
        </label>

        <div className="settings-backup-actions">
          <button
            type="button"
            className="primary"
            disabled={status.kind === "busy"}
            onClick={() => void runExport()}
          >
            {t.exportBackup}
          </button>
          {status.kind === "ok" && status.path && (
            <button
              type="button"
              onClick={() => void api.revealInFinder(status.path!)}
            >
              {t.revealInFinder}
            </button>
          )}
        </div>
      </div>

      <div className="settings-capture-divider" />

      <div className="settings-backup-block">
        <div className="settings-backup-modes" role="radiogroup" aria-label={t.restoreModeAria}>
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
            <span>{t.restoreMerge}</span>
          </label>
          <label className="settings-capture-toggle">
            <input
              type="radio"
              name="backup-mode"
              checked={replaceMode}
              onChange={() => setReplaceMode(true)}
            />
            <span>{t.restoreReplace}</span>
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
            {t.chooseBackupFile}
          </button>

          {pendingReplaceRaw && (
            <>
              <button
                type="button"
                className="danger"
                onClick={() => void executeImport(pendingReplaceRaw, true)}
              >
                {t.confirmReplace}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingReplaceRaw(null);
                  setStatus({ kind: "idle" });
                }}
              >
                {t.cancel}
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
