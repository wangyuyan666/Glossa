import { useState } from "react";

import * as api from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { EudicConfig, EudicWordbook, Settings } from "../lib/types";
import { IconChevronDown, IconEye, IconEyeOff, IconRefresh } from "../ui/icons";

interface Props {
  eudic: EudicConfig;
  savedEudic: EudicConfig | null;
  onPatch: (fields: Partial<Settings>) => void;
}

type Status =
  | { kind: "idle" }
  | { kind: "busy"; message: string }
  | { kind: "ok"; message: string }
  | { kind: "fail"; message: string };

/**
 * 欧路词典生词本同步配置。
 *
 * 授权 Token 从欧路词典开放 API 页面获取（通常以 `NIS ` 开头），点「获取生词本」
 * 即可直接拉取账号下的英语生词本列表，无需手动查 JSON 填 ID。
 */
export function EudicSection({ eudic, savedEudic, onPatch }: Props) {
  const { t } = useI18n();
  const [showToken, setShowToken] = useState(false);
  const [books, setBooks] = useState<EudicWordbook[]>([]);
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  const update = (fields: Partial<EudicConfig>) => {
    onPatch({ eudic: { ...eudic, ...fields } });
  };

  const fetchWordbooks = async () => {
    const token = eudic.token.trim();
    if (!token) {
      setStatus({ kind: "fail", message: t.eudicNeedToken });
      return;
    }

    setStatus({ kind: "busy", message: t.eudicFetching });
    try {
      const list = await api.eudicListWordbooks(token);
      setBooks(list);
      if (list.length === 0) {
        setStatus({ kind: "fail", message: t.eudicEmpty });
        return;
      }
      // 尚未选生词本时默认帮用户选中第一个，省一次点击。
      if (!eudic.wordbookId.trim()) {
        update({ wordbookId: list[0].id });
      }
      setStatus({
        kind: "ok",
        message: t.eudicLoaded(list.length),
      });
    } catch (e) {
      setStatus({ kind: "fail", message: String(e) });
    }
  };

  const dirty =
    savedEudic !== null &&
    (savedEudic.token !== eudic.token || savedEudic.wordbookId !== eudic.wordbookId);

  const selectedBookInList = books.some((b) => b.id === eudic.wordbookId);

  return (
    <section className="settings-card">
      <h2>{t.eudicHeading}</h2>
      <p className="muted">
        {t.eudicDescPrefix}{" "}
        <a
          href="https://my.eudic.net/OpenAPI/Authorization"
          target="_blank"
          rel="noreferrer"
        >
          {t.eudicDescLink}
        </a>{" "}
        {t.eudicDescSuffix}
      </p>

      <label className="inline inline--wide">
        {t.eudicTokenLabel}
        <span className="key-field">
          <input
            type={showToken ? "text" : "password"}
            value={eudic.token}
            placeholder={t.eudicTokenPlaceholder}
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

      <label className="inline inline--wide">
        {t.eudicWordbookLabel}
        <span className="voice-field">
          {books.length > 0 ? (
            <span className="select-field">
              <select
                value={eudic.wordbookId}
                onChange={(e) => update({ wordbookId: e.target.value })}
              >
                {!selectedBookInList && eudic.wordbookId && (
                  <option value={eudic.wordbookId}>
                    {t.eudicCurrentId(eudic.wordbookId)}
                  </option>
                )}
                {books.map((book) => (
                  <option key={book.id} value={book.id}>
                    {book.name} (ID: {book.id})
                  </option>
                ))}
              </select>
              <IconChevronDown className="select-field__arrow" />
            </span>
          ) : (
            <input
              style={{ flex: 1, minWidth: 0 }}
              value={eudic.wordbookId}
              placeholder={t.eudicWordbookPlaceholder}
              spellCheck={false}
              onChange={(e) => update({ wordbookId: e.target.value })}
            />
          )}
          <button
            type="button"
            disabled={status.kind === "busy"}
            onClick={() => void fetchWordbooks()}
          >
            <IconRefresh />
            {t.fetchWordbooks}
          </button>
        </span>
      </label>

      {dirty && <p className="status status--fail">{t.eudicUnsaved}</p>}

      {status.kind !== "idle" && (
        <p className={`status status--${status.kind}`}>{status.message}</p>
      )}
    </section>
  );
}
