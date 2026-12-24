import { useState } from "react";

import * as api from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { Settings, SyncConfig } from "../lib/types";
import { IconEye, IconEyeOff, IconRefresh } from "../ui/icons";

interface Props {
  sync: SyncConfig;
  savedSync: SyncConfig | null;
  onPatch: (fields: Partial<Settings>) => void;
}

type Status =
  | { kind: "idle" }
  | { kind: "busy"; message: string }
  | { kind: "ok"; message: string }
  | { kind: "fail"; message: string };

/**
 * Cloudflare Workers + D1 云同步配置与手动同步触发器。
 */
export function SyncSection({ sync, savedSync, onPatch }: Props) {
  const { t } = useI18n();
  const [showToken, setShowToken] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  const update = (fields: Partial<SyncConfig>) => {
    onPatch({ sync: { ...sync, ...fields } });
  };

  const dirty =
    savedSync !== null &&
    (savedSync.workerUrl !== sync.workerUrl || savedSync.token !== sync.token);

  const hasSavedConfig =
    !!savedSync &&
    savedSync.workerUrl.trim().length > 0 &&
    savedSync.token.trim().length > 0;

  const runTest = async () => {
    setStatus({ kind: "busy", message: t.syncTesting });
    try {
      const res = await api.syncTest(sync.workerUrl, sync.token);
      setStatus({
        kind: "ok",
        message: t.syncPingOk(res.lookups, res.vocab, res.due),
      });
    } catch (e) {
      setStatus({ kind: "fail", message: t.syncFailed(String(e)) });
    }
  };

  const runSync = async () => {
    setStatus({ kind: "busy", message: t.syncRunning });
    try {
      const res = await api.syncNow();
      setStatus({
        kind: "ok",
        message: t.syncOk(
          res.uploadedLookups,
          res.importedLookups,
          res.importedTurns,
          res.importedFlags,
        ),
      });
    } catch (e) {
      setStatus({ kind: "fail", message: t.syncFailed(String(e)) });
    }
  };

  return (
    <section className="settings-card">
      <h2>{t.syncHeading}</h2>
      <p className="muted">{t.syncDesc}</p>

      <label className="inline inline--wide">
        {t.syncUrlLabel}
        <input
          value={sync.workerUrl}
          placeholder={t.syncUrlPlaceholder}
          spellCheck={false}
          onChange={(e) => update({ workerUrl: e.target.value })}
        />
      </label>

      <label className="inline inline--wide">
        {t.syncTokenLabel}
        <span className="key-field">
          <input
            type={showToken ? "text" : "password"}
            value={sync.token}
            placeholder={t.syncTokenPlaceholder}
            spellCheck={false}
            onChange={(e) => update({ token: e.target.value })}
          />
          <button
            type="button"
            className="key-field__eye"
            title={showToken ? t.hideSecret : t.showSecret}
            aria-label={showToken ? t.hideSecret : t.showSecret}
            onClick={() => setShowToken((v) => !v)}
          >
            {showToken ? <IconEyeOff /> : <IconEye />}
          </button>
        </span>
      </label>

      <div className="settings-backup-actions">
        <button
          type="button"
          disabled={status.kind === "busy"}
          onClick={() => void runTest()}
        >
          {t.syncTestBtn}
        </button>
        <button
          type="button"
          className="primary"
          disabled={status.kind === "busy" || dirty || !hasSavedConfig}
          onClick={() => void runSync()}
        >
          <IconRefresh />
          {t.syncNowBtn}
        </button>
      </div>

      {dirty && <p className="status status--fail">{t.syncUnsaved}</p>}

      {status.kind !== "idle" && (
        <p className={`status status--${status.kind}`}>{status.message}</p>
      )}
    </section>
  );
}
