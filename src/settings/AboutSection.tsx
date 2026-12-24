import { useEffect, useState } from "react";

import * as api from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { Settings, UpdateInfo } from "../lib/types";
import {
  IconExternalLink,
  IconGlobe,
  IconInfo,
  IconSparkles,
} from "../ui/icons";

interface Props {
  autoCheckUpdate: boolean;
  onPatch: (fields: Partial<Settings>) => void;
}

type Status =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "ok"; info: UpdateInfo }
  | { kind: "fail"; message: string };

const REPO_URL = "https://github.com/wangyuyan666/Glossa";

/**
 * 独立的「关于」页面：居中展示应用图标与版本号、分组式更新检测/自动检查开关，以及常用链接。
 */
export function AboutSection({ autoCheckUpdate, onPatch }: Props) {
  const { t } = useI18n();
  const [version, setVersion] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  useEffect(() => {
    void api.appVersion().then(setVersion).catch(() => {});
  }, []);

  const check = async () => {
    setStatus({ kind: "busy" });
    try {
      const info = await api.checkUpdate();
      setVersion(info.currentVersion);
      setStatus({ kind: "ok", info });
    } catch (e) {
      setStatus({ kind: "fail", message: String(e) });
    }
  };

  return (
    <div className="settings-about">
      <div className="settings-about__hero">
        <img
          className="settings-about__logo"
          src="/glossa-logo.png"
          alt="Glossa"
        />
        <h3 className="settings-about__name">Glossa</h3>
        <p className="settings-about__version">
          {version ? `v${version}` : "—"}
        </p>
        <p className="settings-about__tagline">{t.aboutTagline}</p>
      </div>

      <div className="settings-about__group">
        <div className="settings-about__row">
          <span className="settings-about__label">{t.updatesLabel}</span>
          <button
            type="button"
            disabled={status.kind === "busy"}
            onClick={() => void check()}
          >
            {status.kind === "busy" ? t.checkingUpdate : t.checkUpdateBtn}
          </button>
        </div>

        {status.kind === "ok" && !status.info.hasUpdate && (
          <div className="settings-about__status">
            <span className="status status--ok">
              {t.upToDate(status.info.currentVersion)}
            </span>
          </div>
        )}

        {status.kind === "ok" && status.info.hasUpdate && (
          <div className="settings-about__status">
            <span className="status status--ok">
              {t.updateAvailable(status.info.latestVersion)}
            </span>
            <div className="settings-about__status-links">
              {status.info.downloadUrl && (
                <a
                  href={status.info.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t.downloadUpdate}
                </a>
              )}
              <a
                href={status.info.releaseUrl}
                target="_blank"
                rel="noreferrer"
              >
                {t.viewRelease}
              </a>
            </div>
          </div>
        )}

        {status.kind === "fail" && (
          <div className="settings-about__status">
            <span className="status status--fail">
              {t.checkUpdateFailed(status.message)}
            </span>
          </div>
        )}

        <label className="settings-about__row settings-about__row--toggle">
          <span className="settings-about__label">{t.autoCheckUpdateLabel}</span>
          <span className="settings-switch">
            <input
              type="checkbox"
              checked={autoCheckUpdate}
              onChange={(e) => onPatch({ autoCheckUpdate: e.target.checked })}
            />
            <span className="settings-switch__track" />
          </span>
        </label>
      </div>

      <div className="settings-about__section">
        <h3 className="settings-about__heading">{t.linksHeading}</h3>
        <div className="settings-about__group">
          <a
            className="settings-about__link"
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
          >
            <IconGlobe className="settings-about__link-icon" />
            <span>{t.linkGithub}</span>
            <IconExternalLink className="settings-about__link-arrow" />
          </a>
          <a
            className="settings-about__link"
            href={`${REPO_URL}/releases`}
            target="_blank"
            rel="noreferrer"
          >
            <IconSparkles className="settings-about__link-icon" />
            <span>{t.linkChangelog}</span>
            <IconExternalLink className="settings-about__link-arrow" />
          </a>
          <a
            className="settings-about__link"
            href={`${REPO_URL}/issues`}
            target="_blank"
            rel="noreferrer"
          >
            <IconInfo className="settings-about__link-icon" />
            <span>{t.linkIssues}</span>
            <IconExternalLink className="settings-about__link-arrow" />
          </a>
        </div>
      </div>
    </div>
  );
}
