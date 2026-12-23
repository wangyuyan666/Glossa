import { useCallback, useRef, useState } from "react";

import * as api from "../lib/api";
import { parsePartialJson } from "../lib/jsonish";
import { startStream } from "../lib/stream";
import type { ChatMessage, Explanation, LookupDetail } from "../lib/types";

export type Phase = "idle" | "explaining" | "ready" | "error";

/**
 * 把释义卡片压成一段自然语言，作为追问会话的第一条 assistant 消息。
 *
 * 三种输出分支都要覆盖，否则某类查询的追问会丢掉上文。
 */
export function explanationAsText(exp: Partial<Explanation>, fallback: string): string {
  const lines: string[] = [];
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const records = (value: unknown): Record<string, unknown>[] =>
    Array.isArray(value)
      ? value.filter(
          (item): item is Record<string, unknown> =>
            item !== null && typeof item === "object" && !Array.isArray(item),
        )
      : [];

  const mode =
    exp.mode === "word" || exp.mode === "sentence" || exp.mode === "translate"
      ? exp.mode
      : null;

  // 旧历史没有 mode，仍覆盖三套字段；新输出只采用明确分支，忽略模型误带的其他字段。
  if (mode !== "translate") {
    const grammarIssue = text(exp.grammar?.issue);
    if (grammarIssue) {
      const corrected = text(exp.grammar?.corrected);
      const fix = corrected ? `\nCorrected: ${corrected}` : "";
      lines.push(`Grammar issue: ${grammarIssue}${fix}`);
    }
  }

  if (!mode || mode === "word") {
    const word = text(exp.word);
    if (word) lines.push(`${word} ${text(exp.phonetic)} ${text(exp.pos)}`.trim());
    if (text(exp.senseHere)) lines.push(text(exp.senseHere));
    if (text(exp.why)) lines.push(text(exp.why));
    const collocations = Array.isArray(exp.collocations)
      ? exp.collocations.filter((item): item is string => typeof item === "string")
      : [];
    if (collocations.length) lines.push(`Collocations: ${collocations.join(", ")}`);
    if (exp.example && typeof exp.example === "object") {
      const exampleEn = text(exp.example.en);
      if (exampleEn) {
        const exampleZh = text(exp.example.zh);
        lines.push(exampleZh ? `Example: ${exampleEn} — ${exampleZh}` : `Example: ${exampleEn}`);
      }
    }
  }

  if (!mode || mode === "sentence") {
    if (text(exp.translation)) lines.push(`Translation: ${text(exp.translation)}`);
    if (text(exp.structure)) lines.push(text(exp.structure));
    const keyPoints = records(exp.keyPoints);
    if (keyPoints.length) {
      lines.push(keyPoints.map((point) => `${text(point.term)}: ${text(point.note)}`).join("\n"));
    }
  }

  if (!mode || mode === "translate") {
    if (text(exp.english)) lines.push(`English: ${text(exp.english)}`);
    const wordChoice = records(exp.wordChoice);
    if (wordChoice.length) {
      lines.push(wordChoice.map((point) => `${text(point.term)}: ${text(point.note)}`).join("\n"));
    }
    const alternatives = records(exp.alternatives);
    if (alternatives.length) {
      lines.push(
        `Alternatives: ${alternatives
          .map((alt) => {
            const when = text(alt.when);
            return `${text(alt.text)}${when ? ` (${when})` : ""}`;
          })
          .join("; ")}`,
      );
    }
  }

  if (!lines.length) return fallback;
  if (mode) lines.unshift(`Mode: ${mode}`);
  return lines.join("\n");
}

function lookupAsText(text: string, context: string | null): string {
  return context
    ? `Selected text: ${text}\n\nContext sentence: ${context}`
    : `Selected text: ${text}`;
}

/** 一次查询的完整状态机：释义流式渲染 + 多轮追问 + 落库。 */
export function useLookup() {
  const [word, setWord] = useState<string | null>(null);
  const [context, setContext] = useState<string | null>(null);
  const [starred, setStarred] = useState(false);
  const [eudicSynced, setEudicSynced] = useState(false);
  const [lookupCount, setLookupCount] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);

  const [raw, setRaw] = useState("");
  const [explanation, setExplanation] = useState<Partial<Explanation> | null>(null);

  /**
   * 推理模型的思考增量。
   *
   * 推理模型在吐正文之前可能思考十几秒，这段时间里骨架屏一动不动，看起来像卡死。
   * 攒在这里给「思考中…」用，正文一到就不再展示——它不是答案。
   */
  const [reasoning, setReasoning] = useState("");

  /** 释义构成的会话种子（user + assistant 各一条），追问时拼在最前面。 */
  const [seed, setSeed] = useState<ChatMessage[]>([]);
  const [turns, setTurns] = useState<ChatMessage[]>([]);
  const [answering, setAnswering] = useState<string | null>(null);

  /** 当前查询在历史库里的 id，追问的每一轮都往它下面追加。 */
  const lookupIdRef = useRef<string | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);

  const reset = useCallback(() => {
    cancelRef.current?.();
    setError(null);
    setRaw("");
    setExplanation(null);
    setReasoning("");
    setSeed([]);
    setTurns([]);
    setAnswering(null);
  }, []);

  /** 发起一次新查询。 */
  const start = useCallback(
    (text: string, ctx: string | null) => {
      reset();
      setWord(text);
      setContext(ctx);
      setStarred(false);
      setEudicSynced(false);
      setLookupCount(0);
      setPhase("explaining");

      const lookupId = crypto.randomUUID();
      lookupIdRef.current = lookupId;

      // 查询刚开始时同步该词的已有次数、收藏与欧路状态，同一词再次查词立刻继承标记。
      void api
        .historyWordStatus(text)
        .then((status) => {
          if (lookupIdRef.current !== lookupId) return;
          setLookupCount(status.count + 1);
          setStarred(status.starred);
          setEudicSynced(status.eudicSynced);
        })
        .catch(() => {});

      let acc = "";
      cancelRef.current = startStream(
        (streamId) => api.explain(streamId, lookupId, text, ctx),
        {
          onDelta: (delta) => {
            acc += delta;
            setRaw(acc);
            const parsed = parsePartialJson<Explanation>(acc);
            if (parsed) setExplanation(parsed);
          },
          onReasoning: (delta) => setReasoning((prev) => prev + delta),
          onDone: () => {
            setReasoning("");
            const parsed = parsePartialJson<Explanation>(acc);
            if (parsed) setExplanation(parsed);
            setSeed([
              { role: "user", content: lookupAsText(text, ctx) },
              { role: "assistant", content: explanationAsText(parsed ?? {}, acc) },
            ]);
            setPhase("ready");
            void api
              .historyWordStatus(text)
              .then((status) => {
                if (lookupIdRef.current !== lookupId) return;
                setLookupCount(status.count);
                setStarred(status.starred);
                setEudicSynced(status.eudicSynced);
              })
              .catch(() => {});
          },
          onError: (message) => {
            setReasoning("");
            setError(message);
            setPhase("error");
          },
        },
      );
    },
    [reset],
  );

  /** 用当前词与上下文重新查一次（报错重试或重新生成）。 */
  const retry = useCallback(() => {
    if (!word) return;
    start(word, context);
  }, [word, context, start]);

  /** 按词切换生词本收藏状态（同一单词的所有历史条目同步更新）。 */
  const toggleStar = useCallback(() => {
    if (!word || phase !== "ready") return;
    const targetWord = word;
    const next = !starred;
    setStarred(next);
    void api.historySetStarred(targetWord, next).catch(() => {
      if (word === targetWord) setStarred(!next);
    });
  }, [phase, starred, word]);

  const markEudicSynced = useCallback(() => {
    setEudicSynced(true);
  }, []);

  /** 从历史里恢复一次查询，不重新请求 LLM。 */
  const restore = useCallback(
    (detail: LookupDetail) => {
      reset();
      setWord(detail.text);
      setContext(detail.context);
      setStarred(detail.starred);
      setEudicSynced(detail.eudicSynced);
      setLookupCount(0);
      lookupIdRef.current = detail.id;

      void api
        .historyWordStatus(detail.text)
        .then((status) => {
          if (lookupIdRef.current !== detail.id) return;
          setLookupCount(status.count);
          setStarred(status.starred);
          setEudicSynced(status.eudicSynced);
        })
        .catch(() => {});

      const parsed = parsePartialJson<Explanation>(detail.explanation);
      setRaw(detail.explanation);
      setExplanation(parsed);
      setSeed([
        { role: "user", content: lookupAsText(detail.text, detail.context) },
        {
          role: "assistant",
          content: explanationAsText(parsed ?? {}, detail.explanation),
        },
      ]);
      setTurns(detail.turns);
      setPhase("ready");
    },
    [reset],
  );

  const ask = useCallback(
    (question: string) => {
      const trimmed = question.trim();
      if (!trimmed || phase !== "ready" || answering !== null) return;

      const lookupId = lookupIdRef.current;
      const history: ChatMessage[] = [
        ...seed,
        ...turns,
        { role: "user", content: trimmed },
      ];
      setTurns((prev) => [...prev, { role: "user", content: trimmed }]);
      setAnswering("");
      setReasoning("");

      // 提问先落库：它和这条流的成败无关，流失败了问题本身也该留在历史里。
      if (lookupId) {
        void api.historyAppendTurn(lookupId, "user", trimmed).catch(() => {});
      }

      let acc = "";
      cancelRef.current?.();
      cancelRef.current = startStream((streamId) => api.chatTurn(streamId, history), {
        onDelta: (delta) => {
          acc += delta;
          setAnswering(acc);
        },
        onReasoning: (delta) => setReasoning((prev) => prev + delta),
        onDone: () => {
          setReasoning("");
          setTurns((prev) => [...prev, { role: "assistant", content: acc }]);
          setAnswering(null);
          if (lookupId) {
            void api.historyAppendTurn(lookupId, "assistant", acc).catch(() => {});
          }
        },
        onError: (message) => {
          setReasoning("");
          setTurns((prev) => [
            ...prev,
            { role: "assistant", content: `⚠️ ${message}` },
          ]);
          setAnswering(null);
        },
      });
    },
    [phase, answering, seed, turns],
  );

  return {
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
    start,
    retry,
    toggleStar,
    markEudicSynced,
    restore,
    ask,
  };
}
