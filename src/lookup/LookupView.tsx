import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import * as api from "../lib/api";
import * as speech from "../lib/speech";
import {
  IconBookPlus,
  IconRefresh,
  IconSpinner,
  IconStar,
  IconStarFilled,
} from "../ui/icons";
import {
  detectedMode,
  ExplanationCard,
  hasRenderableExplanation,
} from "./ExplanationCard";
import { SpeakButton } from "./SpeakButton";
import { ThinkingNote } from "./ThinkingNote";
import type { useLookup } from "./useLookup";

/** 模式由统一释义模型返回；旧历史没有 mode 时由卡片字段回退推断。 */
const MODE_LABELS = {
  word: "单词 / 短语释义",
  sentence: "英文句子释义",
  translate: "译成英文",
} as const;

interface Props {
  lookup: ReturnType<typeof useLookup>;
  /** 是否已在设置中配置欧路词典（Token + 生词本 ID 均非空）。 */
  eudicConfigured?: boolean;
  /** 链式查词回调（点击搭配、难点、选词时触发）。 */
  onChainLookup?: (text: string, context: string | null) => void;
  /** 还没发起任何查询时显示的引导文案，两个窗口各说各的。 */
  idleHint: string;
}

/**
 * 释义卡片 + 追问对话的滚动区。
 *
 * 只负责渲染，状态全在 useLookup 里；输入框由各窗口自己摆，因为弹窗贴底、
 * 主窗口在顶部，位置不一样。
 */
/** 在原句中大小写不敏感地定位选中的词，拆成三段供高亮渲染。 */
function splitHighlight(context: string, word: string): [string, string, string] | null {
  const needle = word.trim();
  if (!needle) return null;
  const idx = context.toLowerCase().indexOf(needle.toLowerCase());
  if (idx < 0) return null;
  return [
    context.slice(0, idx),
    context.slice(idx, idx + needle.length),
    context.slice(idx + needle.length),
  ];
}

type EudicState =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "done" }
  | { kind: "error"; message: string };

export function LookupView({
  lookup,
  eudicConfigured = false,
  onChainLookup,
  idleHint,
}: Props) {
  const {
    word,
    context,
    starred,
    eudicSynced,
    lookupCount,
    phase,
    error,
    raw,
    explanation,
    reasoning,
    turns,
    answering,
    retry,
    toggleStar,
    markEudicSynced,
  } = lookup;
  const bodyRef = useRef<HTMLDivElement>(null);
  const [eudicState, setEudicState] = useState<EudicState>({ kind: "idle" });
  const [translatedSynced, setTranslatedSynced] = useState(false);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight });
  }, [explanation, turns, answering]);

  /** mode 本身不是正文；至少有一块可见内容后才撤掉思考提示。 */
  const thinkingBeforeExplanation =
    phase === "explaining" && !hasRenderableExplanation(explanation);
  const displayMode = detectedMode(explanation);
  const highlighted = context && word ? splitHighlight(context, word) : null;

  // 中译英模式下添加生成的英文表达，其他模式添加查询原文。
  const eudicWord =
    displayMode === "translate"
      ? typeof explanation?.english === "string"
        ? explanation.english.trim()
        : ""
      : (word ?? "").trim();

  const isTranslateTarget =
    displayMode === "translate" &&
    Boolean(eudicWord) &&
    eudicWord.toLowerCase() !== (word ?? "").trim().toLowerCase();

  useEffect(() => {
    setEudicState({ kind: "idle" });
    setTranslatedSynced(false);
    if (!isTranslateTarget) return;
    let cancelled = false;
    void api
      .historyWordStatus(eudicWord)
      .then((status) => {
        if (!cancelled) setTranslatedSynced(status.eudicSynced);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [word, eudicWord, isTranslateTarget]);

  const syncedToEudic =
    eudicState.kind === "done" || (isTranslateTarget ? translatedSynced : eudicSynced);

  const addToEudic = async () => {
    if (!eudicWord || eudicState.kind === "busy") return;
    setEudicState({ kind: "busy" });
    try {
      await api.eudicAddWord(eudicWord);
      setEudicState({ kind: "done" });
      if (isTranslateTarget) setTranslatedSynced(true);
      else markEudicSynced();
    } catch (e) {
      setEudicState({ kind: "error", message: String(e) });
    }
  };

  // 结果页纯键盘流快捷键：⌘D 收藏、⌘E 加入欧路、⌘R 重新生成、⌘P 朗读原文。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      if (phase !== "ready") return;
      const key = e.key.toLowerCase();
      if (key === "d") {
        e.preventDefault();
        toggleStar();
      } else if (key === "e" && eudicConfigured && eudicWord) {
        e.preventDefault();
        void addToEudic();
      } else if (key === "r") {
        e.preventDefault();
        retry();
      } else if (key === "p") {
        const speakText =
          displayMode === "translate"
            ? eudicWord
            : displayMode === "word" || displayMode === "sentence"
              ? (word ?? "")
              : "";
        if (speakText) {
          e.preventDefault();
          void speech.speak(`shortcut:${speakText}`, speakText).catch(() => {});
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, toggleStar, retry, eudicConfigured, eudicWord, displayMode, word, eudicState.kind]);

  return (
    <div className="lookup" ref={bodyRef}>
      {phase === "idle" && <p className="lookup__hint">{idleHint}</p>}

      {/* 回显查询原文，当这一页的标题。划词进来的内容用户不一定记得自己选中了
          什么，句子模式下尤其需要对照着看。 */}
      {phase !== "idle" && word && (
        <header className="result__head">
          <h1 className="result__title">{word}</h1>
          {/* 单词和句子都是选中原文本身要念的；翻译模式的原文不是英文，念了没用。
              等 mode 到了再挂喇叭，免得先冒出来又缩回去。 */}
          {(displayMode === "word" || displayMode === "sentence") && (
            <SpeakButton text={word} label="朗读原文 ⌘P" />
          )}
          {phase === "ready" && (
            <>
              <button
                type="button"
                className={`speak${starred ? " speak--star" : ""}`}
                title={starred ? "移出生词本 ⌘D" : "加入生词本 ⌘D"}
                aria-label={starred ? "移出生词本" : "加入生词本"}
                aria-pressed={starred}
                onClick={toggleStar}
              >
                {starred ? <IconStarFilled /> : <IconStar />}
              </button>
              {eudicConfigured && eudicWord && (
                <button
                  type="button"
                  className={`speak${syncedToEudic ? " speak--ok" : ""}`}
                  title={
                    syncedToEudic
                      ? "已添加到欧路词典生词本（点击或按 ⌘E 可再次同步）"
                      : "添加到欧路词典生词本 ⌘E"
                  }
                  aria-label={
                    syncedToEudic
                      ? "已添加到欧路词典生词本"
                      : "添加到欧路词典生词本"
                  }
                  disabled={eudicState.kind === "busy"}
                  onClick={() => void addToEudic()}
                >
                  {eudicState.kind === "busy" ? (
                    <IconSpinner className="spin" />
                  ) : (
                    <IconBookPlus />
                  )}
                </button>
              )}
              <button
                type="button"
                className="speak"
                title="重新生成 ⌘R"
                aria-label="重新生成"
                onClick={retry}
              >
                <IconRefresh />
              </button>
            </>
          )}
          {lookupCount >= 2 && (
            <span
              className="badge badge--count"
              title={`你在历史记录中一共查过 ${lookupCount} 次`}
            >
              第 {lookupCount} 次
            </span>
          )}
          {/* mode 或独有字段还没到时不显示，避免流式开头先闪成默认 word。 */}
          {displayMode && <span className="badge">{MODE_LABELS[displayMode]}</span>}
        </header>
      )}

      {eudicState.kind === "error" && (
        <p className="lookup__eudic-error">{eudicState.message}</p>
      )}

      {phase !== "idle" && context && (
        <blockquote className="result__context">
          {highlighted ? (
            <>
              {highlighted[0]}
              <mark className="result__context-mark">{highlighted[1]}</mark>
              {highlighted[2]}
            </>
          ) : (
            context
          )}
        </blockquote>
      )}

      {phase === "error" && (
        <div className="lookup__error">
          <p>{error}</p>
          <div className="lookup__error-actions">
            <button type="button" className="primary" onClick={retry}>
              <IconRefresh />
              重试
            </button>
            <button type="button" onClick={() => void api.openSettings()}>
              打开设置
            </button>
          </div>
        </div>
      )}

      {/* 思考期间用它顶替骨架屏：同样是「在跑」的信号，但看得出跑到哪了。 */}
      {thinkingBeforeExplanation && reasoning ? (
        <ThinkingNote text={reasoning} />
      ) : (
        (phase === "explaining" || phase === "ready") && (
          <ExplanationCard
            explanation={explanation}
            streaming={phase === "explaining" || answering !== null}
            raw={raw}
            sourceText={word}
            onLookup={onChainLookup}
          />
        )
      )}

      {turns.map((turn, i) => (
        <div key={i} className={`turn turn--${turn.role}`}>
          {turn.role === "user" ? (
            <p>{turn.content}</p>
          ) : (
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{turn.content}</ReactMarkdown>
          )}
        </div>
      ))}

      {answering !== null && (
        <div className="turn turn--assistant">
          {answering ? (
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{answering}</ReactMarkdown>
          ) : reasoning ? (
            <ThinkingNote text={reasoning} />
          ) : (
            <span className="dots">···</span>
          )}
        </div>
      )}
    </div>
  );
}
