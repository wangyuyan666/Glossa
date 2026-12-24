import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";

import * as api from "../lib/api";
import { setUiLanguage, useI18n } from "../lib/i18n";
import * as speech from "../lib/speech";
import type { ChainLookupMode, LookupPayload, UpdateInfo } from "../lib/types";
import { AskBox } from "../lookup/AskBox";
import { LookupView } from "../lookup/LookupView";
import { useLookup } from "../lookup/useLookup";
import { IconClose, IconGear, IconSearch } from "../ui/icons";
import { HistorySidebar, SidebarToggle, useHistory } from "./HistorySidebar";
import "../lookup/lookup.css";
import "./main.css";

const COLLAPSED_KEY = "glossa.sidebarCollapsed";

export function Main() {
  const { t } = useI18n();
  const lookup = useLookup();
  const history = useHistory();
  const { start } = lookup;

  const [input, setInput] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [configured, setConfigured] = useState(true);
  const [eudicConfigured, setEudicConfigured] = useState(false);
  const [chainLookupMode, setChainLookupMode] = useState<ChainLookupMode>("followUp");
  const [nativeLanguage, setNativeLanguage] = useState("中文");
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const queryInputRef = useRef<HTMLInputElement>(null);

  // 收起状态只是窗口布局偏好，没必要走后端 settings，放 localStorage 就够。
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem(COLLAPSED_KEY) === "1",
  );

  useEffect(() => {
    localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
  }, [collapsed]);

  // 主窗口全局快捷键：
  // - ⌘\ 开关侧栏
  // - ⌘, 打开设置（macOS 标配）
  // - ⌘L 聚焦顶部查询框
  // - Esc 隐藏主窗口并把焦点交回刚才取词的原应用
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        setCollapsed((v) => !v);
      } else if (e.metaKey && e.key === ",") {
        e.preventDefault();
        void api.openSettings();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "l") {
        e.preventDefault();
        queryInputRef.current?.focus();
        queryInputRef.current?.select();
      } else if (e.key === "Escape") {
        const active = document.activeElement;
        if (
          active instanceof HTMLInputElement ||
          active instanceof HTMLTextAreaElement
        ) {
          if (active.value.trim()) {
            active.blur();
            return;
          }
        }
        e.preventDefault();
        void api.dismissMain();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 设置窗口保存后不会通知过来，所以每次窗口重新获得焦点都重读一遍——
  // 从设置切回来就是这个时机。拿不到 focus 事件时退化成「重启后生效」，
  // 和加发音之前的行为一样，不会更糟。
  useEffect(() => {
    const apply = () => {
      void api.getSettings().then((s) => {
        setConfigured(s.fast !== null);
        setEudicConfigured(
          Boolean(s.eudic?.token?.trim() && s.eudic?.wordbookId?.trim()),
        );
        setChainLookupMode(s.chainLookupMode ?? "followUp");
        setNativeLanguage(s.nativeLanguage || "中文");
        setUiLanguage(s.uiLanguage ?? "system");
        speech.configure({
          voice: s.voice,
          rate: s.speechRate,
          dictAudio: s.dictAudioEnabled ?? true,
          accent: s.dictAccent ?? "us",
          engine: s.speechEngine ?? "system",
          edgeVoice: s.edgeVoice,
        });
      });
      // 嗓子列表用来兜「配置里那个嗓子已经被卸载了」，见 speech.speak。
      speech.loadVoices();
    };
    apply();
    window.addEventListener("focus", apply);
    const unlistenSettings = listen("settings-updated", apply);
    return () => {
      window.removeEventListener("focus", apply);
      void unlistenSettings.then((fn) => fn());
    };
  }, []);

  // 启动 3 秒后按设置决定是否静默检查一次 GitHub Releases 更新；断网或失败静默忽略。
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void api
        .getSettings()
        .then((s) => {
          if (s.autoCheckUpdate === false) return;
          return api.checkUpdate().then((info) => {
            if (info.hasUpdate) setUpdateInfo(info);
          });
        })
        .catch(() => {});
    }, 3000);
    return () => window.clearTimeout(timer);
  }, []);

  // 划词触发的查询。冷启动时事件可能早于本组件挂载，所以先主动取一次暂存的。
  useEffect(() => {
    void api.takePendingLookup().then((payload) => {
      if (payload) {
        setActiveId(null);
        start(payload.text, payload.context);
      }
    });

    const unlisten = listen<LookupPayload>("lookup", ({ payload }) => {
      setActiveId(null);
      start(payload.text, payload.context);
    });
    const unlistenFocus = listen("focus-query", () => {
      queryInputRef.current?.focus();
      queryInputRef.current?.select();
    });
    return () => {
      void unlisten.then((fn) => fn());
      void unlistenFocus.then((fn) => fn());
    };
  }, [start]);

  // 侧栏的刷新由后端的 history-updated 广播驱动，见 useHistory。

  const submit = () => {
    const text = input.trim();
    if (!text) return;
    setActiveId(null);
    lookup.start(text, null);
    setInput("");
  };

  const pick = (id: string) => {
    void api.historyGet(id).then((detail) => {
      if (!detail) return;
      setActiveId(id);
      lookup.restore(detail);
    });
  };

  const remove = (id: string) => {
    void api.historyDelete(id).then(() => {
      if (id === activeId) setActiveId(null);
      history.reload();
    });
  };

  const clear = () => {
    void api.historyClear().then(() => {
      setActiveId(null);
      history.reload();
    });
  };

  return (
    <div className={`app${collapsed ? " app--collapsed" : ""}`}>
      {!collapsed && (
        <HistorySidebar
          items={history.items}
          activeId={activeId}
          query={history.query}
          starredOnly={history.starredOnly}
          onQueryChange={history.setQuery}
          onStarredOnlyChange={history.setStarredOnly}
          onPick={pick}
          onDelete={remove}
          onClear={clear}
          onToggle={() => setCollapsed(true)}
        />
      )}

      <main className="workspace">
        {!configured && (
          <div className="banner">
            <span>{t.unconfiguredBanner}</span>
            <button type="button" onClick={() => void api.openSettings()}>
              {t.goToSettings}
            </button>
          </div>
        )}

        {updateInfo && (
          <div className="banner">
            <span>{t.updateAvailable(updateInfo.latestVersion)}</span>
            <a
              href={updateInfo.downloadUrl ?? updateInfo.releaseUrl}
              target="_blank"
              rel="noreferrer"
            >
              {t.downloadUpdate}
            </a>
            <button type="button" onClick={() => setUpdateInfo(null)}>
              {t.dismissBanner}
            </button>
          </div>
        )}

        <div className="workspace__query">
          {collapsed && <SidebarToggle collapsed onToggle={() => setCollapsed(false)} />}
          <div className="field">
            <IconSearch className="field__icon" />
            <input
              ref={queryInputRef}
              value={input}
              placeholder={t.queryPlaceholder}
              autoFocus
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) submit();
              }}
            />
            {input && (
              <button
                type="button"
                className="plain"
                title={t.clearInput}
                onClick={() => setInput("")}
              >
                <IconClose />
              </button>
            )}
          </div>
          <button type="button" className="primary" onClick={submit} disabled={!input.trim()}>
            {t.queryButton}
            <kbd>⏎</kbd>
          </button>
          <button type="button" onClick={() => void api.openSettings()}>
            <IconGear />
            {t.settingsButton}
          </button>
        </div>

        <div className="surface workspace__result">
          <LookupView
            lookup={lookup}
            eudicConfigured={eudicConfigured}
            onChainLookup={(text, ctx) => {
              if (chainLookupMode === "newLookup") {
                setActiveId(null);
                start(text, ctx);
              } else {
                const useEnglish =
                  nativeLanguage === "英文" || /^en/i.test(nativeLanguage.trim());
                const question = useEnglish
                  ? ctx
                    ? `Explain "${text}" as used in this sentence, including its nuance, and give 1-2 natural example sentences.`
                    : `Explain the collocation "${text}"—its meaning, common usage, and tone—with 1-2 natural example sentences.`
                  : ctx
                    ? `请详细解释「${text}」在这句话里的含义和用法，并举 1-2 个地道例句。`
                    : `请详细解释搭配「${text}」的含义、常见用法和语气，并举 1-2 个地道例句。`;
                lookup.ask(question);
              }
            }}
            idleHint={t.idleHint}
          />
        </div>

        <AskBox phase={lookup.phase} answering={lookup.answering} onAsk={lookup.ask} />
      </main>
    </div>
  );
}
