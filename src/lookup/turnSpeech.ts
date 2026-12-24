/**
 * 追问回答的朗读文本处理：
 * 1. `stripMarkdown`：朗读整条回答前剥除 Markdown 语法符号，避免合成音念出符号。
 * 2. `extractSpeakableEnglish`：从单条列表项/段落中提取可独立朗读的英文例句（自动剥离尾部中文译文）。
 */

const CJK_RE = /[\u4e00-\u9fff]/;

/** 剥除常见 Markdown 标记，保留干净的可朗读纯文本。 */
export function stripMarkdown(md: string): string {
  return md
    .replace(/\r\n/g, "\n")
    // 代码块去掉围栏，保留内容
    .replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, "$1")
    // 链接 [text](url) -> text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    // 行内代码 / 加粗 / 斜体 / 删除线
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    // 标题、引用与列表前缀
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * 判断一条段落/列表项文本是否以英文例句为主；若是，返回剥离尾部中文译文后的英文句子。
 *
 * 典型命中形态：
 * - "The hospital investigated the doctor for improper conduct."
 * - "The hospital investigated the doctor. （医院对医生展开了调查。）"
 * - "The hospital investigated the doctor.\n医院对医生展开了调查。"
 * - "The hospital investigated the doctor. — 医院对医生展开了调查。"
 */
export function extractSpeakableEnglish(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;

  // 若分多行且首行是纯英文、后续行含中文，取首行英文。
  const lines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  let candidate = lines[0] ?? "";
  if (lines.length > 1 && !CJK_RE.test(candidate)) {
    // 保留连续的纯英文行，遇到中文译文行停止。
    const enLines: string[] = [];
    for (const line of lines) {
      if (CJK_RE.test(line)) break;
      enLines.push(line);
    }
    candidate = enLines.join(" ");
  } else {
    candidate = text;
  }

  // 剥离尾部括号中文译文：(...) / （...）
  candidate = candidate
    .replace(/\s*[（(][^()（）]*[\u4e00-\u9fff][^()（）]*[）)]\s*$/u, "")
    // 剥离尾部破折号/竖线引导的中文译文
    .replace(/\s*[—–\-|｜/／]\s*[^\n]*[\u4e00-\u9fff][^\n]*$/u, "")
    .trim();

  // 去掉首尾成对引号
  candidate = candidate.replace(/^["“'‘]+|["”'’]+$/g, "").trim();

  if (!candidate || CJK_RE.test(candidate)) return null;

  const words = candidate.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) ?? [];
  if (words.length < 3 || candidate.length < 12) return null;

  return candidate;
}
