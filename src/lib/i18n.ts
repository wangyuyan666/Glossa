import { useSyncExternalStore } from "react";

import type { TemplateKind, UiLanguage } from "./types";

export type Locale = "zh" | "en";

/** 根据设置项与浏览器/系统语言解析最终界面语种：中文系走 zh，其余走 en。 */
export function resolveLocale(
  uiLanguage: UiLanguage,
  navLang: string = typeof navigator !== "undefined" ? navigator.language : "en",
): Locale {
  if (uiLanguage === "zh") return "zh";
  if (uiLanguage === "en") return "en";
  return navLang.toLowerCase().startsWith("zh") ? "zh" : "en";
}

let currentUiLanguage: UiLanguage = "system";
let currentLocale: Locale = resolveLocale("system");
const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

export function setUiLanguage(uiLanguage: UiLanguage) {
  currentUiLanguage = uiLanguage;
  const next = resolveLocale(uiLanguage);
  if (typeof document !== "undefined") {
    document.documentElement.lang = next === "zh" ? "zh-CN" : "en";
  }
  if (next !== currentLocale) {
    currentLocale = next;
    notify();
  }
}

export function getUiLanguage(): UiLanguage {
  return currentUiLanguage;
}

export function getLocale(): Locale {
  return currentLocale;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, getLocale);
}

const zh = {
  // ---- 主窗口 ----
  brandTagline: "英语学习 · 句子助手",
  unconfiguredBanner: "还没配置模型，查询无法进行。",
  goToSettings: "去设置",
  queryPlaceholder: "输入单词、短语或整句，回车查询",
  clearInput: "清空输入",
  queryButton: "查询",
  settingsButton: "设置",
  idleHint: "在上方输入要查的词或句子，或在其他 app 里划词后按取词快捷键 / 用 PopClip 触发。",

  // ---- 侧栏 ----
  expandSidebar: "展开侧栏",
  collapseSidebar: "收起侧栏",
  searchHistoryPlaceholder: "搜索历史记录",
  clearSearch: "清除搜索",
  filterLabel: "记录筛选",
  tabAll: "全部",
  tabVocab: "生词本",
  emptySearch: "没有匹配的记录",
  emptyVocab: "还没有收藏生词",
  emptyHistory: "还没有查询记录",
  deleteEntry: "删除这条记录",
  deleteEntryConfirm: "删除",
  deleteEntryConfirmTitle: "再次点击确认删除",
  clearHistory: "清空历史记录",
  confirmClear: "确认清空",
  cancel: "取消",
  justNow: "刚刚",
  minutesAgo: (n: number) => `${n} 分钟前`,
  hoursAgo: (n: number) => `${n} 小时前`,
  daysAgo: (n: number) => `${n} 天前`,
  today: "今天",
  yesterday: "昨天",
  thisWeek: "本周",

  // ---- 查词结果 & 卡片 ----
  modeWord: "单词 / 短语释义",
  modeSentence: "英文句子释义",
  modeTranslate: "译成英文",
  speakOriginal: "朗读原文 ⌘P",
  addStar: "加入生词本 ⌘D",
  removeStar: "移出生词本 ⌘D",
  addEudic: "添加到欧路词典生词本 ⌘E",
  addedEudic: "已添加到欧路词典生词本（点击或按 ⌘E 可再次同步）",
  regenerate: "重新生成 ⌘R",
  lookupCountBadge: (n: number) => `第 ${n} 次`,
  lookupCountTitle: (n: number) => `你在历史记录中一共查过 ${n} 次`,
  retry: "重试",
  openSettings: "打开设置",
  thinking: "思考中···",
  panelGrammar: "句子修正",
  panelTranslationZh: "中文翻译",
  panelParaphrase: "句意改写",
  panelStructure: "语法解析",
  panelEnglish: "英文表达",
  panelWordChoice: "选词解析",
  panelAlternatives: "其他说法",
  panelSenseHere: "这里的意思",
  panelExample: "例句",
  copied: "已复制",
  copyEnglish: "复制英文表达",
  copyAlternative: "复制该说法",
  speakEnglish: "朗读英文表达",
  speakExample: "朗读例句",
  speakReply: "朗读整条回复",
  copyReply: "复制回复",
  chainLookupTerm: (term: string) => `点击结合当前语境查询「${term}」`,
  chainLookupWord: (term: string) => `点击查询「${term}」`,
  chainLookupCollocation: (c: string) => `点击查询搭配「${c}」`,

  // ---- 追问框 ----
  askPlaceholderReady: "继续提问，深入学习…",
  askPlaceholderWaiting: "等释义出完再追问",
  send: "发送",
  askHint: "提示：按 Enter 发送，Shift + Enter 换行",

  // ---- 设置窗口 ----
  settingsWindowTitle: "Glossa 设置",
  settingsTitle: "设置",
  settingsNavAria: "设置分类",
  navModels: "模型与角色",
  navModelsDesc: "配置 LLM 服务端点，并为释义和追问分别指定模型",
  navCapture: "取词与快捷键",
  navCaptureDesc: "配置跨应用快捷键取词，或使用 PopClip 扩展",
  navPrompts: "提示词",
  navPromptsDesc: "定制释义与追问对话的系统提示词模板并实测效果",
  navSpeech: "发音与词典",
  navSpeechDesc: "选择离线朗读嗓音、语速，以及欧路词典生词本同步",
  navGeneral: "通用与存储",
  navGeneralDesc: "设置界面与 AI 释义语言、交互方式，管理备份与本地存储",
  navAbout: "关于",
  navAboutDesc: "",
  save: "保存",
  close: "关闭",
  saved: "已保存",
  saveFailed: (err: string) => `保存失败：${err}`,
  unsavedHint: "有未保存的更改（⌘S 保存）",

  // ---- 模型与角色 ----
  providersHeading: "模型服务",
  providersDesc:
    "配置 OpenAI 兼容或 Anthropic 服务，如 OpenAI、DeepSeek、OpenRouter、Groq、Ollama 等。",
  addProvider: "+ 添加服务",
  providerNamePlaceholder: "名称，如 OpenAI / DeepSeek / 本地 Ollama",
  remove: "删除",
  protocol: "协议",
  protocolOpenai: "OpenAI 兼容",
  protocolAnthropic: "Anthropic",
  apiEndpoint: "API Endpoint",
  apiKey: "API Key",
  hideSecret: "隐藏",
  showSecret: "显示明文",
  maxTokens: "输出上限",
  maxTokensPlaceholder: (n: number) => `${n}（默认）`,
  maxTokensNote: (n: number) =>
    `单次输出的 token 上限，含推理模型的思考部分。留空用 ${n}。端点撑得住更多时才往上调；填超过端点自身上限（常见是 4096）会直接报 400。`,
  testModel: "测试模型",
  testModelPlaceholder: "填一个该端点上的模型名",
  getModels: "获取模型",
  gettingModels: "获取中…",
  testConnection: "测试连接",
  testingConnection: "测试中…",
  noMatchingModels: "无匹配模型，可继续手动输入",
  modelsLoaded: (n: number) => `已获取 ${n} 个模型`,
  modelsEmpty: "未获取到模型。该端点可能不支持模型列表，请手动填写模型名。",
  modelsFailed: (e: string) => `获取模型失败：${e}。可手动填写模型名后继续测试。`,
  fillModelFirst: "请先填写模型名，再测试连接。",
  testSuccess: (reply: string) => `连接正常，模型回复：${reply}`,
  testFailed: (e: string) => `测试连接失败：${e}`,
  rolesHeading: "角色绑定",
  rolesDesc: "两个角色可以用不同厂商的模型。",
  roleFast: "释义",
  roleFastHint: "划词后出释义，求快求便宜",
  roleChat: "对话",
  roleChatHint: "追问时使用，求强",
  unconfigured: "未配置",
  unnamed: "(未命名)",
  modelNamePlaceholder: "模型名",

  // ---- 取词与快捷键 ----
  captureShortcutHeading: "全局快捷键取词",
  captureShortcutDesc:
    "在任意 app 里选中内容后按快捷键查词，并尽可能带出所在原句作为上下文；看完按 Esc 切回原应用。",
  enableCaptureShortcut: "启用全局快捷键取词（打开时申请辅助功能权限）",
  captureShortcutLabel: "取词快捷键",
  pressShortcut: "请按下组合键（Esc 取消）",
  resetDefault: "恢复默认",
  accessibilityLabel: "辅助功能权限",
  accessibilityGranted: "已授权",
  accessibilityDenied: "未授权（无法读取其他应用选区）",
  openSystemSettings: "打开系统设置",
  shortcutUnsaved: "快捷键设置尚未保存，请点底部「保存」后生效。",
  toggleShortcutHeading: "全局唤出主窗口",
  toggleShortcutDesc:
    "随时呼出主窗口并聚焦查询框（方便手动查词或中译英），再次按下或按 Esc 隐藏并切回原应用。无需辅助功能权限。",
  enableToggleShortcut: "启用全局唤出 / 隐藏主窗口快捷键",
  toggleShortcutLabel: "唤出快捷键",
  toggleUnsaved: "唤出快捷键尚未保存，请点底部「保存」后生效。",
  popclipHeading: "PopClip 扩展",
  popclipDesc:
    "选中英文后点 PopClip 条上的 Glossa 图标即可查询；若已授予辅助功能权限，会自动尝试带出所在原句作为上下文。",
  listenPort: "本地监听端口",
  portRestartHint: "改端口后需重启 Glossa，并重新安装一次 PopClip 扩展。",
  portDirtyHint: (port: number) =>
    `端口改成了 ${port} 但还没保存。先点下方「保存」，再安装扩展，否则装出来的还是旧端口。`,
  installPopclip: "安装到 PopClip",
  popclipOpened: "已交给 PopClip，在它弹出的确认框里点安装即可。",
  popclipNotDetectedInstall: (path: string) =>
    `未检测到 PopClip，扩展已生成在 ${path}，装好 PopClip 后双击它即可。`,
  popclipMissingPrefix: "未检测到 PopClip。它是收费软件，需先从",
  popclipMissingSuffix: "安装。",

  // ---- 提示词 ----
  promptsHeading: "提示词",
  promptsDesc:
    "统一释义模板在同一次请求里自行判断单词、句子或译成英文，不再按词数硬分流。内置模板不可修改、不可删除，但可以「复制为我的」再改。删掉正在用的模板会自动回落到内置。",
  legacyTemplatesWarn:
    "旧版单词、句子和翻译模板已停用但仍完整保留。它们只覆盖单一输出结构，不能安全自动合并为统一释义模板。",
  builtinOption: "内置",
  manageTemplates: "管理模板",
  builtinReadonlyTitle: "内置，不可修改",
  copyAsMine: "复制为我的",
  copyName: (name: string) => `${name} 副本`,
  builtinTemplateName: (kind: TemplateKind): string => {
    switch (kind) {
      case "explain":
        return "内置 · 统一释义";
      case "chat":
        return "内置 · 追问对话";
      case "word":
        return "旧版内置 · 单词释义";
      case "sentence":
        return "旧版内置 · 句子释义";
      case "translate":
        return "旧版内置 · 译成英文";
    }
  },
  edit: "编辑",
  collapse: "收起",
  templateNamePlaceholder: "模板名称",
  availableVariables: "可用变量",
  varNativeLanguage: "AI 释义语言，取「通用与存储 → 解释语言」的配置值",
  varContext: "选中内容所在的原句；没有时替换成空串。通常不需要——选中内容本身在用户消息里发",
  selectionNotVariable: "选中的内容不是变量——它在用户消息里发，模板只负责判断模式和组织回答。",
  probing: "实测中…",
  probeAllThree: "实测三类",
  probeOnce: "实测一次",
  probeExplainHint: "分别测试短语、短句和中文，验证模型会自行选对模式。",
  probeChatHint: "用固定样例真发请求。静态检查抓不到「模型不听你的」，只有实测能。",
  probePassed: "实测通过",
  probeFailed: "实测未通过",
  probeModeMismatch: (exp: string, act: string) => `模式不匹配：期望 ${exp}，实际 ${act}`,
  probeMissingFields: (f: string) => `缺少字段：${f}`,
  probeTypeErrors: (e: string) => `类型错误：${e}`,
  probeUnexpectedFields: (f: string) => `包含其他分支字段：${f}`,
  probeInvalidJson: "输出不是合法 JSON",
  templateKindLabel: (kind: TemplateKind): string => {
    switch (kind) {
      case "explain":
        return "统一释义";
      case "chat":
        return "追问对话";
      case "word":
        return "旧版 · 单词释义";
      case "sentence":
        return "旧版 · 句子释义";
      case "translate":
        return "旧版 · 译成英文";
    }
  },

  // ---- 发音与欧路 ----
  speechHeading: "发音",
  speechDesc: "单词和短词组可优先使用词典真人发音并本地缓存；整句、例句或离线时自动使用 macOS 系统语音合成。",
  dictAudioEnable: "单词 / 短词组优先使用词典真人发音（自动缓存，离线或整句回退系统嗓音）",
  dictAccentLabel: "词典口音",
  dictAccentUs: "美音 (US)",
  dictAccentUk: "英音 (UK)",
  previewWord: "试听单词",
  speechEngineLabel: "朗读引擎",
  speechEngineSystem: "系统离线（macOS say）",
  speechEngineEdge: "Edge Neural TTS（免费在线）",
  edgeVoiceLabel: "Edge 嗓音",
  edgeHint: "整句与例句走微软 Edge 神经网络语音并本地缓存，断网或异常时自动回退到系统离线嗓音。",
  voiceLabel: "系统嗓音",
  voiceAuto: "自动",
  voiceEnhanced: "增强",
  voicePremium: "高品质",
  rescanVoices: "重新扫描系统嗓音",
  previewVoice: "试听",
  speechRateLabel: "语速",
  audioCacheLabel: "音频缓存",
  audioCacheSummary: (files: number, size: string) =>
    files > 0 ? `${files} 个文件 · ${size}（自动上限 50 MB）` : "暂无缓存（自动上限 50 MB）",
  clearAudioCacheBtn: "清理缓存",
  audioCacheCleared: (files: number, size: string) => `已清理 ${files} 个音频缓存（释放 ${size}）。`,
  speakFailed: (e: string) => `朗读失败：${e}`,
  missingGoodVoice:
    "没找到高品质英语嗓音，现在念的是压缩版合成音，听感一般。到「系统设置 → 辅助功能 → 朗读内容 → 系统声音 → 管理声音 → 英语」下载 Ava、Zoe 或 Evan，装完点上面的刷新即可选到。",
  eudicHeading: "欧路词典",
  eudicDescPrefix: "配置后可在查词结果页一键将单词同步到欧路词典生词本。登录",
  eudicDescLink: "欧路词典开放 API",
  eudicDescSuffix: "即可获取授权 Token。",
  eudicTokenLabel: "授权 Token",
  eudicTokenPlaceholder: "例如 NIS xxxxx...",
  eudicWordbookLabel: "生词本",
  eudicCurrentId: (id: string) => `当前 ID：${id}`,
  eudicWordbookPlaceholder: "点击右侧获取生词本，或手动填 ID（默认生词本一般为 0）",
  fetchWordbooks: "获取生词本",
  eudicNeedToken: "请先填写授权 Token。",
  eudicFetching: "正在获取生词本列表…",
  eudicEmpty: "该账号下没有英语生词本。",
  eudicLoaded: (n: number) => `已获取 ${n} 个生词本，选择后点底部「保存」即可生效。`,
  eudicUnsaved: "欧路词典配置尚未保存，请点底部「保存」后生效。",

  // ---- 通用、备份与存储 ----
  langAndInteractionHeading: "语言与交互",
  uiLanguageLabel: "界面语言",
  uiLanguageSystem: "跟随系统",
  uiLanguageZh: "简体中文",
  uiLanguageEn: "English",
  uiLanguageHint: "控制软件界面按钮、菜单和标签的显示语言。",
  explainLanguageLabel: "解释语言",
  explainLanguageZh: "中文（英汉释义）",
  explainLanguageEn: "英文（英英释义）",
  explainLanguageHint: "仅控制 AI 释义与追问回复所使用的语言，不影响软件界面语言。",
  chainLookupLabel: "链式查询",
  chainLookupFollowUp: "在当前会话继续提问（默认）",
  chainLookupNew: "新建独立查询",
  chainLookupHint:
    "点击释义卡片里的常见搭配、语法难点或选词时，默认在下方继续追问以保留当前语境；也可改为发起全新查询。",

  syncHeading: "云同步（Cloudflare Workers）",
  syncDesc:
    "配置后，新增查询、追问、收藏或删除记录都会自动静默同步到自部署的 Cloudflare Worker + D1，方便在手机浏览器中随时查看。",
  syncUrlLabel: "Worker 地址",
  syncUrlPlaceholder: "例如 https://glossa-sync.your-subdomain.workers.dev",
  syncTokenLabel: "Sync Token",
  syncTokenPlaceholder: "部署时通过 wrangler secret put SYNC_TOKEN 设置的密钥",
  syncTestBtn: "测试连接",
  syncNowBtn: "立即同步",
  syncTesting: "正在连接 Worker…",
  syncRunning: "正在同步数据…",
  syncUnsaved: "云同步配置尚未保存，请先点底部「保存」再执行同步。",
  syncPingOk: (lookups: number, vocab: number, due: number) =>
    `连接正常：云端共有 ${lookups} 条记录、${vocab} 个生词、${due} 条待复习。`,
  syncOk: (uploaded: number, importedLookups: number, importedTurns: number, importedFlags: number) =>
    `同步完成：已上传 ${uploaded} 条记录，从云端合并 ${importedLookups} 条历史、${importedTurns} 条追问、${importedFlags} 个生词标记。`,
  syncFailed: (e: string) => `同步失败：${e}`,

  backupHeading: "备份与恢复",
  backupDesc:
    "将所有模型配置、提示词模板、查询历史、追问对话和生词本导出为单个 JSON 文件，换机或重装时可一键恢复。",
  includeSecrets: "导出时包含 API Key 与欧路 Token（分享配置时请取消勾选）",
  exportBackup: "导出备份…",
  revealInFinder: "在 Finder 中显示",
  exportPicking: "等待选择保存位置…",
  exportSuccess: (path: string, lookups: number, turns: number, flags: number, secrets: boolean) =>
    `备份已保存到 ${path}（含 ${lookups} 条记录、${turns} 条追问、${flags} 个生词标记${secrets ? "，包含密钥" : "，已脱敏"}）。`,
  exportFailed: (e: string) => `导出失败：${e}`,
  restoreModeAria: "恢复方式",
  restoreMerge: "合并导入（推荐：保留现有历史，合并备份记录）",
  restoreReplace: "覆盖恢复（清空当前历史与生词本后完整还原）",
  chooseBackupFile: "选择备份文件恢复…",
  confirmReplace: "确认覆盖恢复",
  restoreBusy: "正在恢复数据…",
  restoreReplaceConfirmMsg: (name: string) =>
    `已选择「${name}」。覆盖模式会清空本机现有历史和生词记录，请确认是否继续。`,
  restoreSuccess: (lookups: number, turns: number, flags: number, secrets: boolean) =>
    `恢复完成：导入 ${lookups} 条历史、${turns} 条追问、${flags} 个生词标记${secrets ? "" : "（脱敏备份，已保留本机已有密钥）"}。`,
  restoreFailed: (e: string) => `恢复失败：${e}`,

  storageHeading: "存储",
  configFileLabel: "配置文件",
  copyPath: "复制路径",
  copy: "复制",
  aboutHeading: "关于",
  aboutTagline: "看懂这句话里的这个词，而不是它的全部义项",
  updatesLabel: "检查更新",
  autoCheckUpdateLabel: "启动时自动检查更新",
  linksHeading: "相关链接",
  linkGithub: "GitHub 仓库",
  linkChangelog: "更新日志",
  linkIssues: "问题反馈",
  currentVersionLabel: "当前版本",
  checkUpdateBtn: "检查更新",
  checkingUpdate: "正在检查更新…",
  upToDate: (v: string) => `已是最新版本（v${v}）`,
  updateAvailable: (v: string) => `发现新版本 v${v}`,
  downloadUpdate: "下载安装包",
  viewRelease: "查看更新说明",
  checkUpdateFailed: (e: string) => `检查更新失败：${e}`,
  dismissBanner: "忽略",
};

type Dict = typeof zh;

const en: Dict = {
  // ---- Main window ----
  brandTagline: "Context-aware English assistant",
  unconfiguredBanner: "No model configured yet. Please configure a provider first.",
  goToSettings: "Settings",
  queryPlaceholder: "Type a word, phrase, or sentence and press Enter",
  clearInput: "Clear input",
  queryButton: "Look up",
  settingsButton: "Settings",
  idleHint:
    "Type a word or sentence above, or select text in any app and press your capture shortcut / PopClip.",

  // ---- Sidebar ----
  expandSidebar: "Show sidebar",
  collapseSidebar: "Hide sidebar",
  searchHistoryPlaceholder: "Search history",
  clearSearch: "Clear search",
  filterLabel: "Filter entries",
  tabAll: "All",
  tabVocab: "Vocab",
  emptySearch: "No matching entries",
  emptyVocab: "No starred words yet",
  emptyHistory: "No lookups yet",
  deleteEntry: "Delete entry",
  deleteEntryConfirm: "Delete",
  deleteEntryConfirmTitle: "Click again to confirm deletion",
  clearHistory: "Clear history",
  confirmClear: "Confirm clear",
  cancel: "Cancel",
  justNow: "Just now",
  minutesAgo: (n: number) => `${n}m ago`,
  hoursAgo: (n: number) => `${n}h ago`,
  daysAgo: (n: number) => `${n}d ago`,
  today: "Today",
  yesterday: "Yesterday",
  thisWeek: "This week",

  // ---- Lookup & Cards ----
  modeWord: "Word / Phrase",
  modeSentence: "Sentence",
  modeTranslate: "Translate to English",
  speakOriginal: "Speak ⌘P",
  addStar: "Add to vocabulary ⌘D",
  removeStar: "Remove from vocabulary ⌘D",
  addEudic: "Add to Eudic wordbook ⌘E",
  addedEudic: "Added to Eudic wordbook (click or press ⌘E to sync again)",
  regenerate: "Regenerate ⌘R",
  lookupCountBadge: (n: number) => `#${n}`,
  lookupCountTitle: (n: number) => `Looked up ${n} times in history`,
  retry: "Retry",
  openSettings: "Open Settings",
  thinking: "Thinking…",
  panelGrammar: "Grammar Fix",
  panelTranslationZh: "Translation",
  panelParaphrase: "Paraphrase",
  panelStructure: "Structure & Notes",
  panelEnglish: "Natural English",
  panelWordChoice: "Word Choice",
  panelAlternatives: "Alternatives",
  panelSenseHere: "Meaning in Context",
  panelExample: "Example",
  copied: "Copied",
  copyEnglish: "Copy English phrasing",
  copyAlternative: "Copy phrasing",
  speakEnglish: "Speak phrasing",
  speakExample: "Speak example",
  speakReply: "Speak reply",
  copyReply: "Copy reply",
  chainLookupTerm: (term: string) => `Look up "${term}" in this context`,
  chainLookupWord: (term: string) => `Look up "${term}"`,
  chainLookupCollocation: (c: string) => `Look up collocation "${c}"`,

  // ---- AskBox ----
  askPlaceholderReady: "Ask a follow-up question…",
  askPlaceholderWaiting: "Wait for the explanation to finish…",
  send: "Send",
  askHint: "Press Enter to send, Shift + Enter for a new line",

  // ---- Settings window ----
  settingsWindowTitle: "Glossa Settings",
  settingsTitle: "Settings",
  settingsNavAria: "Settings categories",
  navModels: "Models & Roles",
  navModelsDesc: "Configure LLM endpoints and assign models to explanation and follow-up chat",
  navCapture: "Capture & Shortcuts",
  navCaptureDesc: "Configure global capture/toggle shortcuts or the PopClip extension",
  navPrompts: "Prompts",
  navPromptsDesc: "Customize and probe system prompt templates for lookup and chat",
  navSpeech: "Speech & Dictionary",
  navSpeechDesc: "Choose offline speech voice, speed, and Eudic wordbook sync",
  navGeneral: "General & Storage",
  navGeneralDesc: "Configure display/explanation languages, backup & restore, and local storage",
  navAbout: "About",
  navAboutDesc: "",
  save: "Save",
  close: "Close",
  saved: "Saved",
  saveFailed: (err: string) => `Save failed: ${err}`,
  unsavedHint: "Unsaved changes (⌘S to save)",

  // ---- Models & Roles ----
  providersHeading: "Model Providers",
  providersDesc:
    "Configure OpenAI-compatible or Anthropic endpoints (OpenAI, DeepSeek, OpenRouter, Groq, Ollama, etc.).",
  addProvider: "+ Add Provider",
  providerNamePlaceholder: "Name, e.g. OpenAI / DeepSeek / Ollama",
  remove: "Delete",
  protocol: "Protocol",
  protocolOpenai: "OpenAI-compatible",
  protocolAnthropic: "Anthropic",
  apiEndpoint: "API Endpoint",
  apiKey: "API Key",
  hideSecret: "Hide",
  showSecret: "Show",
  maxTokens: "Max Tokens",
  maxTokensPlaceholder: (n: number) => `${n} (default)`,
  maxTokensNote: (n: number) =>
    `Max output tokens per request (including reasoning tokens). Leave blank for ${n}. Exceeding your endpoint's hard limit (often 4096) will return HTTP 400.`,
  testModel: "Test Model",
  testModelPlaceholder: "Enter a model name on this endpoint",
  getModels: "Fetch Models",
  gettingModels: "Fetching…",
  testConnection: "Test",
  testingConnection: "Testing…",
  noMatchingModels: "No matching models; you can type manually",
  modelsLoaded: (n: number) => `Fetched ${n} models`,
  modelsEmpty: "No models returned. This endpoint may not support listing; enter a model manually.",
  modelsFailed: (e: string) => `Failed to fetch models: ${e}. You can still enter a model manually.`,
  fillModelFirst: "Please enter a model name before testing.",
  testSuccess: (reply: string) => `Connected. Reply: ${reply}`,
  testFailed: (e: string) => `Connection failed: ${e}`,
  rolesHeading: "Role Bindings",
  rolesDesc: "Each role can use a different provider and model.",
  roleFast: "Lookup",
  roleFastHint: "Fast & affordable model for explanations",
  roleChat: "Follow-up",
  roleChatHint: "Stronger model for follow-up chat",
  unconfigured: "Not set",
  unnamed: "(Unnamed)",
  modelNamePlaceholder: "Model name",

  // ---- Capture & Shortcuts ----
  captureShortcutHeading: "Global Capture Shortcut",
  captureShortcutDesc:
    "Select text in any app and press the shortcut to look it up with surrounding context; press Esc to return to your app.",
  enableCaptureShortcut: "Enable global capture shortcut (requests Accessibility permission)",
  captureShortcutLabel: "Capture Shortcut",
  pressShortcut: "Press shortcut (Esc to cancel)",
  resetDefault: "Reset",
  accessibilityLabel: "Accessibility",
  accessibilityGranted: "Granted",
  accessibilityDenied: "Not granted (cannot read selection in other apps)",
  openSystemSettings: "Open System Settings",
  shortcutUnsaved: "Shortcut changes are unsaved. Click Save below to apply.",
  toggleShortcutHeading: "Global Toggle Window",
  toggleShortcutDesc:
    "Show Glossa and focus the search bar from anywhere; press again or hit Esc to hide. No Accessibility permission required.",
  enableToggleShortcut: "Enable global show / hide shortcut",
  toggleShortcutLabel: "Toggle Shortcut",
  toggleUnsaved: "Toggle shortcut is unsaved. Click Save below to apply.",
  popclipHeading: "PopClip Extension",
  popclipDesc:
    "Select text and click Glossa in PopClip to look it up. If Accessibility permission is granted, surrounding context is also captured automatically.",
  listenPort: "Local Port",
  portRestartHint: "Restart Glossa and reinstall the PopClip extension after changing the port.",
  portDirtyHint: (port: number) =>
    `Port changed to ${port} (unsaved). Click Save below before installing the extension.`,
  installPopclip: "Install to PopClip",
  popclipOpened: "Sent to PopClip. Confirm installation in the PopClip prompt.",
  popclipNotDetectedInstall: (path: string) =>
    `PopClip not detected. Extension saved at ${path} — double-click it after installing PopClip.`,
  popclipMissingPrefix: "PopClip not detected. Install it from",
  popclipMissingSuffix: "first.",

  // ---- Prompts ----
  promptsHeading: "Prompt Templates",
  promptsDesc:
    "The unified lookup template classifies word, sentence, or translation in a single request. Built-in templates are read-only—duplicate one to customize.",
  legacyTemplatesWarn:
    "Legacy word/sentence/translate templates are preserved for reference but no longer used in live lookups.",
  builtinOption: "Built-in",
  manageTemplates: "Manage Templates",
  builtinReadonlyTitle: "Built-in (read-only)",
  copyAsMine: "Duplicate",
  copyName: (name: string) => `${name} Copy`,
  builtinTemplateName: (kind: TemplateKind): string => {
    switch (kind) {
      case "explain":
        return "Built-in · Unified Lookup";
      case "chat":
        return "Built-in · Follow-up Chat";
      case "word":
        return "Legacy Built-in · Word";
      case "sentence":
        return "Legacy Built-in · Sentence";
      case "translate":
        return "Legacy Built-in · Translate";
    }
  },
  edit: "Edit",
  collapse: "Close",
  templateNamePlaceholder: "Template name",
  availableVariables: "Available variables",
  varNativeLanguage: "AI explanation language from General & Storage → Explanation Language",
  varContext: "Surrounding context sentence (empty if unavailable). Selected text is sent in the user message.",
  selectionNotVariable:
    "Selected text is not a variable—it is sent as the user message; the template defines rules and output format.",
  probing: "Probing…",
  probeAllThree: "Probe 3 Cases",
  probeOnce: "Probe",
  probeExplainHint: "Runs real requests for phrase, sentence, and Chinese to verify mode & schema.",
  probeChatHint: "Sends a real test request to verify model adherence.",
  probePassed: "Probe passed",
  probeFailed: "Probe failed",
  probeModeMismatch: (exp: string, act: string) => `Mode mismatch: expected ${exp}, got ${act}`,
  probeMissingFields: (f: string) => `Missing fields: ${f}`,
  probeTypeErrors: (e: string) => `Type errors: ${e}`,
  probeUnexpectedFields: (f: string) => `Unexpected fields: ${f}`,
  probeInvalidJson: "Output is not valid JSON",
  templateKindLabel: (kind: TemplateKind): string => {
    switch (kind) {
      case "explain":
        return "Unified Lookup";
      case "chat":
        return "Follow-up Chat";
      case "word":
        return "Legacy · Word";
      case "sentence":
        return "Legacy · Sentence";
      case "translate":
        return "Legacy · Translate";
    }
  },

  // ---- Speech & Eudic ----
  speechHeading: "Speech",
  speechDesc:
    "Words and short phrases can use real dictionary audio (cached locally); sentences, examples, and offline playback automatically use macOS speech synthesis.",
  dictAudioEnable:
    "Use real dictionary audio for words & short phrases (falls back to system voice offline or for sentences)",
  dictAccentLabel: "Accent",
  dictAccentUs: "US English",
  dictAccentUk: "UK English",
  previewWord: "Preview Word",
  speechEngineLabel: "Speech Engine",
  speechEngineSystem: "Offline System (macOS say)",
  speechEngineEdge: "Edge Neural TTS (Free Online)",
  edgeVoiceLabel: "Edge Voice",
  edgeHint:
    "Sentences and examples use Microsoft Edge Neural voices with local caching, automatically falling back to offline macOS say if unavailable.",
  voiceLabel: "System Voice",
  voiceAuto: "Auto",
  voiceEnhanced: "Enhanced",
  voicePremium: "Premium",
  rescanVoices: "Rescan system voices",
  previewVoice: "Preview",
  speechRateLabel: "Speed",
  audioCacheLabel: "Audio Cache",
  audioCacheSummary: (files: number, size: string) =>
    files > 0 ? `${files} files · ${size} (auto-capped at 50 MB)` : "Empty (auto-capped at 50 MB)",
  clearAudioCacheBtn: "Clear Cache",
  audioCacheCleared: (files: number, size: string) => `Cleared ${files} cached audio files (${size} freed).`,
  speakFailed: (e: string) => `Speech failed: ${e}`,
  missingGoodVoice:
    "No Enhanced/Premium English voice found. Download Ava, Zoe, or Evan in macOS System Settings → Accessibility → Spoken Content → Manage Voices, then click Refresh.",
  eudicHeading: "Eudic Dictionary",
  eudicDescPrefix: "Sync looked-up words to your Eudic wordbook in one click. Get your token from",
  eudicDescLink: "Eudic Open API",
  eudicDescSuffix: ".",
  eudicTokenLabel: "Auth Token",
  eudicTokenPlaceholder: "e.g. NIS xxxxx...",
  eudicWordbookLabel: "Wordbook",
  eudicCurrentId: (id: string) => `Current ID: ${id}`,
  eudicWordbookPlaceholder: "Click Fetch Wordbooks, or enter ID manually (default is usually 0)",
  fetchWordbooks: "Fetch Wordbooks",
  eudicNeedToken: "Please enter your authorization token first.",
  eudicFetching: "Fetching wordbooks…",
  eudicEmpty: "No English wordbooks found for this account.",
  eudicLoaded: (n: number) => `Loaded ${n} wordbooks. Pick one and click Save below.`,
  eudicUnsaved: "Eudic settings are unsaved. Click Save below to apply.",

  // ---- General, Backup & Storage ----
  langAndInteractionHeading: "Language & Behavior",
  uiLanguageLabel: "Display Language",
  uiLanguageSystem: "Follow System",
  uiLanguageZh: "简体中文",
  uiLanguageEn: "English",
  uiLanguageHint: "Controls the language of buttons, menus, and labels in Glossa.",
  explainLanguageLabel: "Explanation Language",
  explainLanguageZh: "Chinese (EN→ZH)",
  explainLanguageEn: "English (EN→EN)",
  explainLanguageHint:
    "Controls only the language AI uses for explanations and follow-ups (does not change app UI).",
  chainLookupLabel: "Chain Lookup",
  chainLookupFollowUp: "Continue in follow-up chat (default)",
  chainLookupNew: "Start a new lookup",
  chainLookupHint:
    "When clicking collocations, key points, or word choices on a card, ask in the current chat by default or open a fresh lookup.",

  syncHeading: "Cloud Sync (Cloudflare Workers)",
  syncDesc:
    "Once configured, lookups, follow-up chats, stars, and deletions automatically sync in the background to your Cloudflare Worker + D1 for mobile access.",
  syncUrlLabel: "Worker URL",
  syncUrlPlaceholder: "e.g. https://glossa-sync.your-subdomain.workers.dev",
  syncTokenLabel: "Sync Token",
  syncTokenPlaceholder: "Secret configured via wrangler secret put SYNC_TOKEN",
  syncTestBtn: "Test Connection",
  syncNowBtn: "Sync Now",
  syncTesting: "Connecting to Worker…",
  syncRunning: "Syncing data…",
  syncUnsaved: "Cloud sync settings are unsaved. Click Save below before syncing.",
  syncPingOk: (lookups: number, vocab: number, due: number) =>
    `Connected: ${lookups} lookups, ${vocab} vocab words, ${due} due for review in cloud.`,
  syncOk: (uploaded: number, importedLookups: number, importedTurns: number, importedFlags: number) =>
    `Synced: uploaded ${uploaded} lookups, merged ${importedLookups} lookups, ${importedTurns} turns, and ${importedFlags} word flags from cloud.`,
  syncFailed: (e: string) => `Sync failed: ${e}`,

  backupHeading: "Backup & Restore",
  backupDesc:
    "Export all settings, prompt templates, lookup history, follow-up chats, and vocabulary flags into a single JSON file.",
  includeSecrets: "Include API keys & Eudic token (uncheck when sharing config)",
  exportBackup: "Export Backup…",
  revealInFinder: "Reveal in Finder",
  exportPicking: "Waiting for save location…",
  exportSuccess: (path: string, lookups: number, turns: number, flags: number, secrets: boolean) =>
    `Saved to ${path} (${lookups} lookups, ${turns} chat turns, ${flags} word flags${secrets ? ", with secrets" : ", redacted"}).`,
  exportFailed: (e: string) => `Export failed: ${e}`,
  restoreModeAria: "Restore mode",
  restoreMerge: "Merge (recommended: keep existing history and merge backup)",
  restoreReplace: "Replace (clear current history & vocabulary before restoring)",
  chooseBackupFile: "Choose Backup File…",
  confirmReplace: "Confirm Replace",
  restoreBusy: "Restoring data…",
  restoreReplaceConfirmMsg: (name: string) =>
    `Selected "${name}". Replace mode will clear existing local history and vocabulary. Continue?`,
  restoreSuccess: (lookups: number, turns: number, flags: number, secrets: boolean) =>
    `Restored ${lookups} lookups, ${turns} chat turns, and ${flags} word flags${secrets ? "" : " (redacted backup; local secrets preserved)"}.`,
  restoreFailed: (e: string) => `Restore failed: ${e}`,

  storageHeading: "Storage",
  configFileLabel: "Config File",
  copyPath: "Copy path",
  copy: "Copy",
  aboutHeading: "About",
  aboutTagline: "Understand this word in this sentence, not every sense in the dictionary",
  updatesLabel: "Updates",
  autoCheckUpdateLabel: "Automatically check for updates",
  linksHeading: "Links",
  linkGithub: "GitHub Repository",
  linkChangelog: "Changelog",
  linkIssues: "Report an Issue",
  currentVersionLabel: "Version",
  checkUpdateBtn: "Check for Updates",
  checkingUpdate: "Checking for updates…",
  upToDate: (v: string) => `You're up to date (v${v})`,
  updateAvailable: (v: string) => `New version v${v} available`,
  downloadUpdate: "Download DMG",
  viewRelease: "Release Notes",
  checkUpdateFailed: (e: string) => `Update check failed: ${e}`,
  dismissBanner: "Dismiss",
};

const DICTS: Record<Locale, Dict> = { zh, en };

export function useI18n() {
  const locale = useLocale();
  return { locale, t: DICTS[locale] };
}
