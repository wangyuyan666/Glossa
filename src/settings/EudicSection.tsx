import { useState } from "react";

import * as api from "../lib/api";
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
  const [showToken, setShowToken] = useState(false);
  const [books, setBooks] = useState<EudicWordbook[]>([]);
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  const update = (fields: Partial<EudicConfig>) => {
    onPatch({ eudic: { ...eudic, ...fields } });
  };

  const fetchWordbooks = async () => {
    const token = eudic.token.trim();
    if (!token) {
      setStatus({ kind: "fail", message: "请先填写授权 Token。" });
      return;
    }

    setStatus({ kind: "busy", message: "正在获取生词本列表…" });
    try {
      const list = await api.eudicListWordbooks(token);
      setBooks(list);
      if (list.length === 0) {
        setStatus({ kind: "fail", message: "该账号下没有英语生词本。" });
        return;
      }
      // 尚未选生词本时默认帮用户选中第一个，省一次点击。
      if (!eudic.wordbookId.trim()) {
        update({ wordbookId: list[0].id });
      }
      setStatus({
        kind: "ok",
        message: `已获取 ${list.length} 个生词本，选择后点底部「保存」即可生效。`,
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
      <h2>欧路词典</h2>
      <p className="muted">
        配置后可在查词结果页一键将单词同步到欧路词典生词本。登录{" "}
        <a
          href="https://my.eudic.net/OpenAPI/Authorization"
          target="_blank"
          rel="noreferrer"
        >
          欧路词典开放 API
        </a>{" "}
        即可获取授权 Token。
      </p>

      <label className="inline inline--wide">
        授权 Token
        <span className="key-field">
          <input
            type={showToken ? "text" : "password"}
            value={eudic.token}
            placeholder="例如 NIS xxxxx..."
            spellCheck={false}
            onChange={(e) => update({ token: e.target.value })}
          />
          <button
            type="button"
            className="key-field__eye"
            title={showToken ? "隐藏 Token" : "显示 Token"}
            aria-label={showToken ? "隐藏 Token" : "显示 Token"}
            onClick={() => setShowToken((v) => !v)}
          >
            {showToken ? <IconEyeOff /> : <IconEye />}
          </button>
        </span>
      </label>

      <label className="inline inline--wide">
        生词本
        <span className="voice-field">
          {books.length > 0 ? (
            <span className="select-field">
              <select
                value={eudic.wordbookId}
                onChange={(e) => update({ wordbookId: e.target.value })}
              >
                {!selectedBookInList && eudic.wordbookId && (
                  <option value={eudic.wordbookId}>
                    当前 ID：{eudic.wordbookId}
                  </option>
                )}
                {books.map((book) => (
                  <option key={book.id} value={book.id}>
                    {book.name}（ID: {book.id}）
                  </option>
                ))}
              </select>
              <IconChevronDown className="select-field__arrow" />
            </span>
          ) : (
            <input
              style={{ flex: 1, minWidth: 0 }}
              value={eudic.wordbookId}
              placeholder="点击右侧获取生词本，或手动填 ID（默认生词本一般为 0）"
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
            获取生词本
          </button>
        </span>
      </label>

      {dirty && (
        <p className="status status--fail">
          欧路词典配置尚未保存，请点底部「保存」后生效。
        </p>
      )}

      {status.kind !== "idle" && (
        <p className={`status status--${status.kind}`}>{status.message}</p>
      )}
    </section>
  );
}
