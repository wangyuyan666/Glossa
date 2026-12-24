import { isValidElement, useEffect, useRef, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import * as api from "../lib/api";
import { useI18n } from "../lib/i18n";
import * as speech from "../lib/speech";
import {
  IconBookPlus,
  IconCheckCircle,
  IconCopy,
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
import { extractSpeakableEnglish, stripMarkdown } from "./turnSpeech";
import type { useLookup } from "./useLookup";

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

/** 从 React children 递归提取纯文本，供判断是否挂载行内英文例句朗读按钮。 */
function extractNodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return "";
}

function hasParagraphChild(node: ReactNode): boolean {
  if (Array.isArray(node)) return node.some(hasParagraphChild);
  return isValidElement(node) && node.type === "p";
}

function AssistantTurn({
  content,
  streaming,
}: {
  content: string;
  streaming: boolean;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  const components: Components = {
    p({ children }) {
      const english = streaming
        ? null
        : extractSpeakableEnglish(extractNodeText(children));
      return (
        <p>
          {children}
          {english && <SpeakButton text={english} label={t.speakExample} />}
        </p>
      );
    },
    li({ children }) {
      // 松散列表里 li 会包着 p，避免和上面的 p 重复挂两个喇叭。
      const english =
        streaming || hasParagraphChild(children)
          ? null
          : extractSpeakableEnglish(extractNodeText(children));
      return (
        <li>
          {children}
          {english && <SpeakButton text={english} label={t.speakExample} />}
        </li>
      );
    },
  };

  const speakableAll = streaming ? "" : stripMarkdown(content);

  const copyAll = () => {
    void navigator.clipboard.writeText(content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    });
  };

  return (
    <div className="turn turn--assistant">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
      {!streaming && speakableAll && (
        <div className="turn__actions">
          <SpeakButton text={speakableAll} label={t.speakReply} />
          <button
            type="button"
            className={`speak${copied ? " speak--on" : ""}`}
            title={copied ? t.copied : t.copyReply}
            aria-label={copied ? t.copied : t.copyReply}
            onClick={copyAll}
          >
            {copied ? <IconCheckCircle /> : <IconCopy />}
          </button>
        </div>
      )}
    </div>
  );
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
  const { t } = useI18n();
  const modeLabels = {
    word: t.modeWord,
    sentence: t.modeSentence,
    translate: t.modeTranslate,
  } as const;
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
            <SpeakButton text={word} label={t.speakOriginal} />
          )}
          {phase === "ready" && (
            <>
              <button
                type="button"
                className={`speak${starred ? " speak--star" : ""}`}
                title={starred ? t.removeStar : t.addStar}
                aria-label={starred ? t.removeStar : t.addStar}
                aria-pressed={starred}
                onClick={toggleStar}
              >
                {starred ? <IconStarFilled /> : <IconStar />}
              </button>
              {eudicConfigured && eudicWord && (
                <button
                  type="button"
                  className={`speak${syncedToEudic ? " speak--ok" : ""}`}
                  title={syncedToEudic ? t.addedEudic : t.addEudic}
                  aria-label={syncedToEudic ? t.addedEudic : t.addEudic}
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
                title={t.regenerate}
                aria-label={t.regenerate}
                onClick={retry}
              >
                <IconRefresh />
              </button>
            </>
          )}
          {lookupCount >= 2 && (
            <span
              className="badge badge--count"
              title={t.lookupCountTitle(lookupCount)}
            >
              {t.lookupCountBadge(lookupCount)}
            </span>
          )}
          {/* mode 或独有字段还没到时不显示，避免流式开头先闪成默认 word。 */}
          {displayMode && <span className="badge">{modeLabels[displayMode]}</span>}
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
              {t.retry}
            </button>
            <button type="button" onClick={() => void api.openSettings()}>
              {t.openSettings}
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

      {turns.map((turn, i) =>
        turn.role === "user" ? (
          <div key={i} className="turn turn--user">
            <p>{turn.content}</p>
          </div>
        ) : (
          <AssistantTurn key={i} content={turn.content} streaming={false} />
        ),
      )}

      {answering !== null &&
        (answering ? (
          <AssistantTurn content={answering} streaming={true} />
        ) : (
          <div className="turn turn--assistant">
            {reasoning ? (
              <ThinkingNote text={reasoning} />
            ) : (
              <span className="dots">···</span>
            )}
          </div>
        ))}
    </div>
  );
}
