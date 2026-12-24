# AGENTS.md

给在本仓库工作的 AI agent 与新加入的人看的架构说明。用户视角的安装与配置见 [README.md](./README.md)。

## 这是什么

macOS 上的 LLM 英语学习工具：跨 app 划词 → 主窗口给释义 → 多轮追问 → 落进历史。

产品上的差异化只有一条：**结合上下文的释义**。词典给全部义项，本工具给"这句话里它是什么意思"。任何改动如果削弱这一点，方向就错了。

## 两阶段路线

| | 取词层 | 能拿到上下文 | 状态 |
| --- | --- | --- | --- |
| 阶段一 | PopClip → 本地 HTTP 端口 | 有辅助功能权限时顺手 AX 补全，否则无 | 已实现 |
| 阶段一补 | PopClip 扩展一键安装 | 同上 | 已实现 |
| 阶段二 | 全局快捷键 + Accessibility API 取词 | 是 | 已实现 |

两条取词路径**并存**，不互斥——PopClip 要点条上的图标，快捷键要按键，同一次选词不可能都触发。快捷键路径直接走 AX 优先 + `Cmd+C` 兜底；PopClip 路径在收到请求且未自带上下文时，若已有辅助功能权限，也会在唤起主窗口前静默调用 `capture::capture_context_for` 补全原句上下文（并校验选区/上下文包含目标词，避免焦点切走串句），无权限时优雅降级。两条路径统一产出 `LookupPayload { text, context }`，交由 `windows::present` 唤起主窗口，并记录触发前的前台应用 PID 供 `Esc` 退回。

## 阶段二：快捷键取词

```
src-tauri/src/capture/
  mod.rs         全局快捷键注册、前台 app 识别/恢复、AX 优先 + Cmd+C 兜底
  ax.rs          AXSelectedText + AXStringForRange（局部窗口优先）/ AXValue（限长回退）
  clipboard.rs   Cmd+C 兜底：独立 CGEventSource 发送，备份并还原原剪贴板
  permission.rs  AXIsProcessTrusted / AXIsProcessTrustedWithOptions + 跳系统设置面板
  context.rs     UTF-16 range 安全映射与句界前后文截取（纯函数，有单测）
```

默认快捷键 `⌘⇧E`（`CommandOrControl+Shift+E`），设置里可改。开关默认关闭，**打开时才申请辅助功能权限**——不打开就完全不碰权限。

实现中踩明白的要点：

- **AX 的 range 是 UTF-16 code unit 索引**，Rust `String` 是 UTF-8。必须按字符的 `len_utf16()` 映射到合法 UTF-8 字符边界（含 emoji 代理对对齐），绝不直接拿 range 当字节偏移切片。
- **上下文优先走 `AXStringForRange` 局部窗口**（选区前后各 220 个 UTF-16 code unit），不支持时再回退到带长度上限（100K）的 `AXValue`，避免大文件整篇拷贝卡顿；同时给目标 app 设 `AXManualAccessibility = true` 提高 Electron / Chrome 的命中率。
- **取词必须在唤起主窗口之前**，且前台 app 是 Glossa 自己时跳过。
- **后台线程调 Objective-C 必须包 `objc2::rc::autoreleasepool`**（`NSPasteboard` / `NSWorkspace` / `NSRunningApplication`），否则每次取词都会泄漏 autoreleased 对象。
- **`Cmd+C` 兜底必须用 `CGEventSourceCreate(kCGEventSourceStatePrivate)` 隔离事件源**，否则用户刚按完 `⌘⇧E` 还没松开 `Shift` 时会被物理修饰键污染成 `⌘⇧C`（Chrome 里会打开 DevTools）。
- **`RegisterEventHotKey`（经 `tauri-plugin-global-shortcut`）冲突时会失败**。`save_settings` 先校验并注册新快捷键，失败时恢复旧快捷键、不覆盖磁盘并在设置页明确报错。
- 权限只需要**辅助功能**一个（不需要输入监控）。

上下文能力是**尽力而为**：Electron / Chrome / PDF 等应用的 AX 实现参差，拿不到上下文或走 Cmd+C 兜底时降级成 `context: None`，提示词本来就分了两套。

## 目录

```
src-tauri/src/
  lib.rs          Tauri Builder、托盘菜单、全部 #[tauri::command]、流式事件的编排
  capture/        阶段二全局快捷键、AX 与剪贴板取词、上下文截取、权限与前台 app 恢复
  history.rs      查询历史、多轮追问与词级标记（SQLite）
  eudic.rs        欧路词典开放 API 生词本拉取与添加
  backup.rs       单文件 JSON 备份与恢复（macOS 原生 NSSavePanel + 脱敏导出）
  sync.rs         Cloudflare Workers 自动防抖同步、手动同步与远端删除/清空同步
  templates.rs    提示词模板：统一释义正文（英文）、变量渲染、静态检查
  prompts.rs      拼首轮用户消息、定义三类实测样例
  popclip.rs      PopClip 扩展的生成与安装（package 一键）
  config.rs       Settings 结构与磁盘读写（明文 JSON + 0600）与原生语种解析
  server.rs       本地取词监听（axum，只绑 127.0.0.1，收到 PopClip 请求时顺手 AX 补上下文）
  speech.rs       发音：`say` 子进程、嗓子列表、语速换算
  windows.rs      窗口显示、按需建/毁设置窗口、label 常量、LookupPayload
  first_mouse.rs  绕过 WKWebView 吞掉首次点击的上游 bug（objc runtime，macOS only）
  state.rs        跨命令共享状态（暂存查询、当前流句柄、自动同步防抖句柄）
  llm/
    mod.rs        LlmProvider trait、协议分派、端点拼接
    openai.rs     OpenAI 兼容协议
    anthropic.rs  Anthropic 协议

src/
  main.tsx        按 URL 的 ?w= 参数分流到两个窗口
  global.css      主题变量与基础控件样式（含 dark mode）
  lib/
    types.ts      与 Rust 侧一一对应的类型
    api.ts        invoke 的薄封装，所有后端调用都走这里
    i18n.ts       界面显示语言（system / en / zh）字典与 hook
    stream.ts     llm-stream 事件的单例监听与按 streamId 分发
    jsonish.ts    容错的增量 JSON 解析
    imeClick.ts   补回输入法组词时被吞掉的第一次点击（macOS）
    speech.ts     挑嗓子、记谁在念；播放本身在 Rust 侧
  lookup/         查词逻辑与 UI
    useLookup.ts  一次查询的完整状态机：流式释义 + 多轮追问 + 落库
    LookupView    释义卡片 + 对话的滚动区 + 快捷键（⌘D/⌘E/⌘R/⌘P）
    AskBox        追问输入框
    SpeakButton   朗读按钮，正文里跟在文本后面的小喇叭
  main/           主窗口：左历史栏（全部/生词本 + 二次确认删除）+ 右查词区
  settings/       设置窗口 UI（左侧分类导航）
    CaptureSection  取词与快捷键
    PromptSection   提示词模板的选用与管理
    TemplateEditor  单个模板的编辑 + 静态检查 + 实测
    SpeechSection   发音：嗓子、语速、试听
    EudicSection    欧路词典生词本配置
    SyncSection     Cloudflare Workers 云同步配置与手动同步
    BackupSection   单文件备份与恢复
  ui/
    icons.tsx     内联 SVG 图标（统一 16–17u 视觉框），两个窗口共用

worker/           自部署 Cloudflare Worker + D1 云同步服务端与响应式网页端（PWA）
  src/index.ts    /api/ping、/api/sync、/api/star、/api/delete、/api/clear、/api/history*
  src/pwa.ts      桌面同款「左历史 + 右详情」网页界面（含 Markdown 渲染与 ?token= 直达）
  schema.sql      D1 表结构
  wrangler.toml   Wrangler 部署配置
```

两个窗口共用一份构建产物，CSS 也是同一份：`settings.css` 里的类名带 `settings-`
前缀就是为此，不带前缀的通用类会和主窗口串。

## UI 尺寸与对齐规范

新增表单、按钮、输入框时统一使用 `src/global.css` 里定义的尺寸 Token，**不要手写零散像素或靠 `line-height` + 上下 `padding` 撑高度**：

| Token | 尺寸 | 适用范围 |
| --- | --- | --- |
| `--control-h-sm` | `28px` | 列表行内紧凑按钮（如模板列表里的编辑/删除） |
| `--control-h` | `34px` | 标准单行表单控件与常规按钮（设置页全部 `input`/`select`/按钮、侧栏搜索框、底栏保存/取消） |
| `--control-h-lg` | `36px` | 主工作区高频主控件（顶部查询栏输入与按钮、底部追问发送按钮） |

硬性约定：

- **同行等高**：同一行并排的输入框、下拉框、文字按钮、纯图标按钮必须共用同一个高度 Token；纯图标按钮设为正方形（`width: var(--control-h); height: var(--control-h); padding: 0`）。
- **固定高度按钮用 `line-height: 1`**：上下 `padding` 置 0、只用左右 `padding` 控宽，避免实心按钮（`.primary`）与白底描边按钮因基线/行高产生视觉高差。
- **圆角一致**：大卡片用 `--radius-lg`（14px），主查询栏与内嵌子面板用 `--radius`（10px），标准表单控件与按钮用 `--radius-sm`（6px）；同一行内控件保持圆角一致。
- **多语言标签列宽**：设置页表单标签列统一走 `--settings-label-w`（中文 `100px`，`:root[lang="en"]` 下放宽至 `148px`），新增表单项勿写死 `90px`。
- **控件宽度按内容自适应，禁止短内容撑满整行**：下拉框（`.select-field`）默认按最长选项内容自适应宽度（`display: inline-flex; width: fit-content; min-width: 110px; justify-self: start`），仅在需要多行对齐的栅格列（如角色绑定 `.role__provider`）里才铺满列宽；短数字输入框（端口 `120px`、输出上限 `160px`）与快捷键录制按钮（`min-width: 88px`）同样按内容定宽左对齐，只有 URL / 路径 / 密钥等长文本输入才占满 `1fr`。
- **三种语言严格解耦**：界面显示语言（`uiLanguage`：`system` / `en` / `zh`，由 `i18n.ts` 与 Rust `UiLanguage::is_zh()` 覆盖前端、托盘菜单、保存对话框和窗口标题）、AI 解释语言（`nativeLanguage`）、提示词语言（内置模板固定英文）各司其职，新增界面文案须同时补齐 `i18n.ts` 中 `zh` 与 `en`。

## 提示词模板

`templates.rs`。当前可选两类（`explain` / `chat`）——用户想只改释义风格、保留默认对话，不该被迫连对话一起写。`explain` 在一次请求里自行判断 `word` / `sentence` / `translate`。旧版三类 kind 仍可反序列化，只为无损保留已有自定义模板和选择记录，不再参与真实请求。

**内置模板留在代码里，不写进 `settings.json`**，配置只记「当前选了哪个 id」。内置提示词以后还会改；把副本存进用户配置的话，升级后用户还在跑旧提示词，而且完全看不出来。`config::sanitize()` 在落盘前剔除内置副本、并把 `builtin` 标记强制置 false。

选中的模板被删掉、或指向了错误的 kind（比如把对话模板选进释义位置），都回落到内置——提示词是主流程的一环，任何情况下不能没有。

变量只有两个：`{{nativeLanguage}}`、`{{context}}`。**选中的内容不是变量**，它在 user message 里发，模板只负责「怎么解释」。未知变量渲染时原样保留而不是替换成空串——静默吞掉的话，用户拼错了只会觉得「模板好像没生效」。

**检测分两层，缺一不可**：

| | 能抓什么 | 抓不到什么 |
| --- | --- | --- |
| 静态检查（`templates::check`） | 拼错变量、漏写必需字段名、正文过长 | 模型是否真的照做 |
| 实测（`lib.rs` 的 `probe_template`） | **模型不听话**——自定义提示词最常见的失败方式 | — |

统一释义实测用 `prompts::probe_cases` 的短语、短句、中文三个固定样例各发一次请求，核对 `mode` 是否选对、对应分支字段是否齐全，并把原始输出展示给用户。对话仍只测一例。这不是锦上添花，是用户唯一的自查手段。

自定义提示词的固有代价：卡片渲染稳定是因为内置提示词经过调试，用户写的模板漏字段、或被模型忽略，卡片就会缺块。这不是能修的 bug。

## 三种释义模式

选中一整句时，输出必须是**整句翻译 + 难点**，不能退化成挑一个词解释。选中的内容不是英文时，那是「这句话英语怎么说」，不是「这是什么意思」。

真实请求始终使用 `TemplateKind::Explain`。Rust 不再按词数、标点或字符集预判，也不额外发一次分类请求；统一系统提示词要求模型先判断模式，并把 `mode` 作为 JSON 第一个字段输出：

| mode | 用途 | 分支字段 |
| --- | --- | --- |
| `word` | 英文单词、固定搭配、名词短语 | `grammar{issue,corrected}` `word` `phonetic` `pos` `senseHere` `why` `collocations[]` `example` |
| `sentence` | 英文完整话语、分句、短问句、口语、省略句 | `grammar{issue,corrected}` `translation` `structure` `keyPoints[{term,note}]` |
| `translate` | 主要不是英文，用户想知道地道英文怎么说 | `english` `wordChoice[{term,note}]` `alternatives[{text,when}]` |

统一模板只统一**入口和分类**，没有把三套字段强行合成一个大对象。模型选定 mode 后只输出对应分支，不补另外两套键。否则 `word` / `phonetic` / `pos` 仍会逼模型从整句或中文里硬挑一个词，重现「问整句却只解释一个词」的 bug。

分类要看语言结构和意图，不看长度：`Himan, what's your name` 即使只有四词、没有句末标点，也应是 `sentence`。拼写或语法错误也不能让完整话语退化为 `word`。

翻译模式重点是 `wordChoice`（**为什么用这些词**），不是译文本身。`alternatives` 给语域/语气不同的备选。翻译模式没有 `grammar`：原文本来就不是英文。

`grammar` 排在英文两种分支前面，没毛病时两个子字段都是空串、卡片不渲染。它不用于判断 mode。

前端 `ExplanationCard` 优先使用合法 `mode`；旧历史没有该字段时，继续按独有字段回退推断（`english` → translate，`translation` → sentence，`senseHere` 等 → word）。流式期间只有 grammar 到达时不显示模式角标，避免先闪成默认 word。

`history.rs` 的 `extract_sense` 仍按 `senseHere` → `translation` → `english` 回退，因此 SQLite 无需迁移，新旧记录都能显示侧栏摘要。

## 发音

播放在 Rust 侧调 `say`（`speech.rs`），前端只挑嗓子、记谁在念（`lib/speech.ts` + `SpeakButton`）。嗓子和语速可配：`config.rs` 的 `voice: Option<String>` 与 `speech_rate: f32`，设置页在 `SpeechSection`。

四个落点：标题栏念选中原文（`word` / `sentence` 两种模式），例句念 `example.en`，翻译模式念 `english`。句子模式的中文译文和翻译模式的中文原文都不给喇叭。

### 为什么不用 webview 的 `speechSynthesis`

第一版就是那么写的，**推倒重来过一次，别再退回去**。WebKit 只认老式注册的那套嗓子：

| | `say -v '?'` | webview 的 `getVoices()` |
| --- | --- | --- |
| `Ava (Premium)` | 有 | **没有** |
| `Eddy (English (US))` | 有 | 显示成 `Eddy`，括号被剥掉 |
| 各 locale 的默认嗓 | 各一条 | **各两条**，同名重复 |

用户在「系统设置 → 辅助功能 → 朗读内容 → 管理声音」下载的 Premium / Enhanced 嗓子，webview 一条都看不到——而那正是听感好的一档，预装的 compact 版就是用户会抱怨「难听」的那个。括号被剥掉还导致同名重复，前端连唯一标识都拿不到（`key` 和 `value` 都撞）。刷新、重启都救不了，不是缓存问题。

代价是每次朗读多一次进程启动（约 100ms），以及只有 macOS——这个 app 本来也只有 macOS。

### 坑

- **合成音的单词发音不如词典的真人录音准。** 真人录音得拉第三方词典接口，实测有道 `dict.youdao.com/dictvoice` 单词和短词组能出音频，**整句直接 500**（`I have got this` 就挂），撑不起主路径，只能当单词模式的加分项。要上在线 TTS（OpenAI `/v1/audio/speech`）的话播放管道已经在这儿了，换的只是音频来源。
- **`say -v '?'` 不能按列切。** 名字里有空格和括号（`Bad News`、`Eddy (English (US))`），列宽也不固定。可靠锚点只有「`#` 之前最后一个空白分隔词是语言」，且语言列必然含 `_`。
- **文本走 stdin 不走参数**：不经过 shell、没有注入面、不受 argv 长度限制，而且以 `-` 开头的选中内容不会被 `say` 当成选项。stdin 记得 drop，否则 `say` 一直等输入不退出。
- **`say` 是独立进程**，app 退出时必须掐（`RunEvent::Exit` 里调 `speech::shutdown`），否则窗口都关了声音还在念。
- **子进程要按「代」记账。** `Speaking { generation, child }`：新的一条会换掉旧的，旧那条的 `speak` 任务得认出「已经不是自己了」立刻收工，否则它会一直等到别人念完才 resolve，前端的喇叭图标就熄错时候。
- **静默失败是最坏的。** `say -v` 遇到不认识的嗓音直接非零退出，不看退出码的话用户点了没声音，分不清是嗓音没了还是 app 坏了。所以 `Poll::Failed` 会变成 `Err` 冒到设置页。用户主动停走的是另一条分支（句柄已从 slot 摘走），不会被算成失败。
- **配置存的是嗓子名不是索引。** 列表随系统装卸变动，索引会错位到别人身上。前端 `speak` 前过一遍 `pickVoice`：认得出就用，认不出自动换一个——让「卸载了一个嗓子」变成音色变了，而不是发音整个坏掉。
- **音质档位只能从名字后缀认**（`voiceTier`，`(Premium)`=2 / `(Enhanced)`=1）。macOS 改了命名就退回 0，挑法和加档位之前一样。注意 `Eddy (English (US))` 那种括号是地区不是档位，**正则要锚在结尾**。
- **不能直接取第一个 `lang` 匹配的嗓子**：装了几十个，混着 Bad News、Zarvox 这种趣味音。`pickVoice` 按「用户指定 → 音质档位 → 同语言 → 同语族」挑，同档位按名字定序保证每次挑的是同一个。纯函数，有单测。
- **`voiceSnapshot()` 必须返回同一个数组引用。** 它喂给 `useSyncExternalStore`，每次现算一个新数组会被判定成「快照一直在变」，直接死循环。
- 装完新嗓子列表不会自己变，设置页下拉旁边有手动刷新（`loadVoices(true)`）。排查「装了却选不到」先跑 `say -v '?'` 分清是系统没装还是列表旧了。
- 流式期间正文还在长，卡片里的喇叭 `disabled`——念半句比没得念更糟。标题栏那个不受影响，选中原文一开始就是完整的。
- 设置改完没有事件广播到主窗口，`Main` 在 `window` 每次 `focus` 时重读一遍配置。从设置切回来就是这个时机；拿不到 focus 事件就退化成重启生效。

## 两个窗口

| label | 用途 | 生命周期 |
| --- | --- | --- |
| `main` | 主窗口：左历史栏 + 右查词区。启动即开，划词也唤它 | 启动预建，关闭只 `hide()` 不销毁 |
| `settings` | 设置 | **按需创建，关闭即销毁**（省去常驻 WKWebView 与 `AutoFill` 进程） |

曾经有第三个 `popup` 窗口（无边框、定位到光标旁）。删掉了：划词直接唤主窗口，界面收敛成两个。**别再加回来**——如果要做轻量浮层，先想清楚它和主窗口的分工，以及跨 Space 时 `set_focus` 会切换桌面这件事。

`main` 窗口启动时建好、平时隐藏，关闭按钮只 `hide()` 不销毁（`lib.rs` 的 `on_window_event`），因此 `RunEvent::Reopen` 必须处理——不然主窗口关掉后点 Dock 图标就再也打不开了。`settings` 窗口通过 `windows::show_settings` 按需创建（命令 `open_settings` 必须是 `async`，避免在 macOS 上建窗死锁），点关闭或取消直接销毁释放内存。

应用必须保持**单实例**，`tauri-plugin-single-instance` 要放在 plugin 列表最前面。这里不只是一般的桌面应用习惯：本 app 占固定 127.0.0.1 端口。没有单实例时，第二个 `tauri dev` 进程会出现「端口绑定失败但窗口照开」的半残状态，两套一模一样的窗口并存，点到哪套和终端日志完全对不上。第二次启动现在只唤回已有主窗口。

### 首次点击

NSWindow 默认 `acceptsFirstMouse: NO`：app 不在前台时，落到窗口上的第一次点击被系统吃掉、只用来激活 app，**不派发给 WKWebView**，React 的 onClick 根本不触发。症状是任何控件第一下都没反应、点第二下才行，最容易被误认成设置按钮的 bug——实际上和按钮无关，而且很难往窗口配置上想。

**`tauri.conf.json` 里的 `acceptFirstMouse: true` 治不了这个。** 别以为配上就完事了（这个仓库犯过一次，还把结论写进了文档）：

- tao 给窗口 content view 覆写了 `acceptsFirstMouse:` 恒返回 YES；
- wry 给 `WryWebView`（WKWebView 的子类）也覆写了，按配置返回其内部 ivar；
- 实测 AppKit 问的就是 `WryWebView`，但单靠配置时它仍吞第一次点击。这是上游已有的「按窗口怎么显示，行为时好时坏」问题，不是 React 事件问题。

上游还开着：[wry#637](https://github.com/tauri-apps/wry/issues/637)、[tauri#6781](https://github.com/tauri-apps/tauri/issues/6781)、[tauri#4316](https://github.com/tauri-apps/tauri/issues/4316)，wry 0.56 也没修。

真正干活的是 `first_mouse.rs`：遍历 webview 的 NSView 子树，按公开类关系找到 `WKWebView` 实例，用 objc runtime 把它所属的 `WryWebView` 类的 `acceptsFirstMouse:` 换成恒 YES。启动时在 `setup` 主线程里对两个窗口**同步补完再 show**——顺序不能反：先显示再用 `run_on_main_thread` 异步排队，用户点得快就能赶在补丁前，第一次仍被吞。后续每次 `show()` / `present()` 再做防御性重补；类方法替换幂等。

- 不依赖 WebKit 私有子视图名；若 macOS / wry 改了宿主层级就**静默失效**、退回点两下的老行为，不会崩。配置里的 `acceptFirstMouse` 保留着，上游修好后两边指向同一行为。
- 代价是激活那一下的点击会真生效（手正好落在「清空历史」上就真清了），对划词工具这笔账划算。

**验证只能用真实的 `CGEventPost` 点击**，AppleScript 的 `click at` 走 AX、绕过整个 first-mouse 行为，测不出来。而 `CGEventPost` 要求**发事件的进程**（终端 / IDE）有辅助功能权限，没授权的话事件被系统静默丢弃、看起来像「修了没用」——先点一下标题栏自检工具是否真在发事件。没权限就退回手点，同时用 `CGWindowListCopyWindowInfo` 拉窗口栈看设置窗口（780x620）是在第几次点击后出现的，这比肉眼判断可靠。

### 输入法吞掉的那一下（和上面是两回事）

「第一下没反应」有**两个**独立成因，只修一个仍然会被报 bug。上面那个是 app 未激活；这个是 app 已经在前台、输入法处于组词态：

拼音还没上屏时，落到 webview 上的第一次 mousedown 被输入法拿去结束组词，**不转发**给 WKWebView。web 层只收到一个孤儿 `mouseup`，浏览器不会凭 mouseup 合成 click，React 的 onClick 于是不触发。实测（Rime / 鼠鬚管）第一下的完整事件序列只有：

```
compositionend  →  mouseup(button[设置])          ← 没有 pointerdown / mousedown / click
```

第二下才是 `pointerdown → mousedown → mouseup → click`。**两个窗口的所有控件都中招**，不止设置齿轮：设置页里「输入框打完字直接点保存」是同一个坑。

治法在 `src/lib/imeClick.ts`，`main.tsx` 里对两个窗口统一装：前面没有配对 mousedown 的孤儿 mouseup，就是被吞掉的那一下，给它补一个 click（浏览器自己补了就不重复派发；落点是文本框时顺手 `focus()`，还原原生的 mousedown → 聚焦 → click 顺序）。

复现要三件事同时成立，缺一个就复现不出来、白查半天：

- 输入法真的在组词（有 marked text），只是「输入框有焦点」不够；
- 打字必须用 `CGEvent` 真键码，**AppleScript 的 `keystroke` 绕过输入法**，根本不会组词；
- 输入源要显式选定（`TISSelectInputSource`），macOS 会按窗口记住输入源，手动切过就不可信了。

划词的载荷经 `windows::present()` 送到主窗口。冷启动时事件可能早于 React 挂载，所以 `state.rs` 里留了一份暂存，`Main` 挂载时主动 `takePendingLookup()` 兜一次。

流式事件用 `app.emit()` **广播**，前端按 `streamId` 分发。

## 历史存储

`history.rs`，SQLite 在 `~/Library/Application Support/Glossa/history.db`。

选 SQLite 不选 JSON 是为了路线图：生词本 + FSRS 复习要按到期时间查、按熟练度排序，那必须有真正的存储层。

```sql
lookups(id, text, context, explanation, created_at)
turns(id, lookup_id → lookups.id ON DELETE CASCADE, seq, role, content)
word_flags(norm_text PRIMARY KEY, starred, eudic_synced, updated_at)
```

- `explanation` 存**释义的原始 JSON 字符串**，不拆字段。前端恢复历史时仍走 `parsePartialJson`，和流式路径共用同一套渲染——模型输出被截断的旧记录也能正常显示。
- 级联删除依赖 `PRAGMA foreign_keys = ON`，这句在 `migrate()` 里，别删。
- 这是**历史流水**不是词表：同一个词查两次记两条。去重是生词本的事。

**落库时机**：

| | 谁写 | 何时 |
| --- | --- | --- |
| 释义 | Rust（`spawn_stream`） | 流成功结束时。全文本来就在 Rust 手里，不用让前端传回来 |
| 追问的提问 | 前端 | 发起请求**前**。它和流的成败无关，流挂了问题也该留着 |
| 追问的回答 | 前端 | 流成功结束后 |

`lookupId` 由前端生成并传给 `explain`，追问用同一个 id 往 `turns` 追加，所以一条历史点开就是完整会话。

落库失败只记日志，不影响用户看到释义。

## PopClip 扩展的安装形式

只走 package 形式：`.popclipext` 目录 + 里面的 `Config.yaml`，`open` 该目录后 PopClip 弹确认框。注意 package **不要**带 `#popclip` 头行，那是另一种（snippet）形式的识别标志。

`Config.yaml` 带 `identifier: com.github.glossa`，PopClip 据此认出是同一个扩展——改端口后重装会覆盖，而不是多出一个重复图标。

`open` 之前先探测 PopClip 是否存在，否则 macOS 会弹「没有可打开此文件的应用」这种让人摸不着头脑的错误。

## 关键约定

**API key 不进 webview。** 所有 LLM HTTP 调用都在 Rust 侧完成，前端只通过 `invoke` 触发、通过事件收增量。`test_provider` / `list_models` 是例外——它们由设置页传入完整 `Provider`（含 key），因为此时 key 本来就是用户正在这个表单里输入的。

**明文存 key 是用户明确选择的方案**，不是疏漏。文件权限收紧到 0600，README 里有安全说明。不要擅自改回 Keychain。

**改 `APP_DIR_NAME` 就是断用户的配置。** 数据目录名（`config.rs` 的 `APP_DIR_NAME`）不只是历史，settings.json 里还有 API key——换个名字对已装用户等于配置全丢。真要改名，得先加一层把旧目录 rename 过来的迁移，且必须排在 `config::load` 和 `History::open` 之前调（`lib.rs` 的 `setup`），否则新目录先被创建出来，迁移条件不成立。别直接换常量。

**结构化输出不用 `response_format` / tool use。** 多数 OpenAI 兼容端点（Ollama、LM Studio、各类中转）不支持或行为不一致。释义靠提示词约束 JSON，前端 `jsonish.ts` 做容错增量解析。这是跨协议唯一稳的做法，改用原生结构化输出会让一半端点挂掉。

**用本地端口而不是 `glossa://` deep link。** macOS 不支持运行时注册 URL scheme，deep link 只有装到 `/Applications` 的打包 .app 才能测，`tauri dev` 下无法调试。另外 PopClip 的 url action 会顺带打开浏览器标签页，所以片段用的是 shell script action。

**主窗口常驻不销毁，设置窗口按需建毁。** 主窗口关闭按钮只 `hide()`（`lib.rs` 的 `on_window_event`），保证划词响应瞬时；设置窗口关闭直接销毁，平时不占用第二个 WKWebView 渲染进程。

## 云同步（Cloudflare Workers + D1）

`src-tauri/src/sync.rs` + `worker/`：

- **自动防抖同步**：本地新增释义、追加追问、切换收藏、欧路同步、恢复备份后，调用 `sync::schedule_auto_sync` 延迟 1.5 秒合并为一次后台 `POST /api/sync` 双向合并；未配置 `worker_url` / `token` 时静默跳过。
- **删除/清空同步**：本地 `history_delete` / `history_clear` 分别触发 `POST /api/delete` / `POST /api/clear`，避免删除的记录下次合并时从云端复活。
- **网页端（`worker/src/pwa.ts`）**：自包含零构建单页，复用桌面端「左历史 + 右详情」样式与色标卡片，移动端自适应为原生列表→详情切换并支持系统返回手势、`?token=` 直达登录及 Markdown 追问渲染。

## 加一个新的 LLM 协议

1. `src-tauri/src/llm/` 下新建 `xxx.rs`，实现 `LlmProvider` 的 `stream` 与 `list_models`
2. `config.rs` 的 `Protocol` 枚举加分支
3. `llm/mod.rs` 的 `stream` / `list_models` 分派函数加分支
4. `src/lib/types.ts` 的 `Protocol`、`PROTOCOL_LABELS`、`PROTOCOL_DEFAULT_BASE_URL` 同步

前端其余部分不需要改。

`endpoint()` 会容忍 base_url 结尾带不带 `/v1`，新协议实现里直接用它拼路径。

## 流式的数据流

```
前端 startStream(streamId) ──invoke──> explain / chat_turn
                                          │ spawn 后台任务
                                          ▼
                              llm::stream ──mpsc──> forwarder
                                                        │ emit("llm-stream")
                                                        ▼
                        stream.ts 按 streamId 分发 ──> onDelta / onDone / onError
```

- 命令**立即返回**，不等流跑完；成功与否都通过事件告知。
- 发起新流会 `abort` 上一条（`state::replace_stream`），避免两股增量交错渲染。
- `llm::stream` 返回时 `tx` 被丢弃，forwarder 随之自然结束——不要给它加显式的终止信号。

### 推理模型

`Delta` 分 `Text` 与 `Reasoning` 两个变体，别合成一个：思考内容混进正文，`parsePartialJson` 拿到的就是一大段自然语言。

- **思考 token 也算 completion token**。上限原来是 800，`deepseek-v4-flash` 光思考就写满 800、`finish_reason: "length"`、正文零字符——落库落进一条空释义，界面一片空白且**不报错**。现在默认 4000（实测最坏 692，余量 ~6 倍）。
- 上限是 **provider 级设置**（`Provider::max_tokens`，界面上「输出上限」），常量只是默认值。它是端点能力不是全局偏好：支持 64K 输出的 reasoner 和上限 4096 的中转要的值正相反。**默认值别往 4096 以上调**——那是相当一部分端点的输出硬上限，超了直接 HTTP 400，症状是「换个 provider 就全查不出来」。要更大让用户自己在该 provider 上填。
- 低于 `MIN_MAX_TOKENS`（256）的值当没填：输入框清空会送来 0，照用的话思考还没写完就截断，正文永远是空的。
- openai 协议思考在 `delta.reasoning_content`（此时 `delta.content` 是 `null`）；anthropic 协议在 `content_block_delta` 的 `delta.thinking`。
- **只认 `content` 会漏掉整个思考流**，长思考期间界面完全没动静，看起来像卡死。前端 `ThinkingNote` 就是给这段时间用的，正文一到就撤掉。
- 两道兜底都要留着：`openai.rs` 在「没有正文 + `finish_reason == "length"`」时报错；`spawn_stream` 在 `full` 为空时发 `Error` 而不是 `Done`，且**不落库**。静默的空卡片是最难排查的失败方式。
- 收流的地方（`collect_text`、forwarder）**必须收到 channel 关闭为止**，且要匹配全部变体。写成 `while let Some(Delta::Text(t))` 的话，第一个思考增量就会让循环提前退出。

## 开发

```bash
npm run tauri dev             # 前端热更新；Rust 改动触发重编重启
npm run build                 # 前端类型检查 + 构建
npm test                      # vitest
cd src-tauri && cargo test
```

现有测试重点覆盖这些真机上难复现或容易静默回归的逻辑：

- `config.rs` — 旧提示词 kind 与设置字段兼容，不能因一次 schema 升级把 provider / API key 整份回退为空。
- `templates.rs` / `prompts.rs` / `lib.rs` — 统一释义模板契约、三类 probe 的 mode 与字段校验。
- `history.rs` 的 `migrate()` — 含老库迁移（曾有过一个 `source` 列，记查询从弹窗还是主窗口发起；弹窗删掉后该列失去意义且是 NOT NULL，会让新的 INSERT 失败，所以必须真删）。
- `jsonish.ts` — 半截 JSON 的容错解析；`lookup/*.test.ts` — mode 回退与追问上下文覆盖。

不接真 key 也能验证两条协议：起一个 mock SSE 端点，把 provider 的 `baseUrl` 指过去即可。
`openai` 分支要 `data: {"choices":[{"delta":{"content":...}}]}` + `data: [DONE]`；
`anthropic` 分支要带 `event:` 名的 `content_block_delta` + `message_stop`。

手工触发一次查询（不装 PopClip 也能测）：

```bash
curl -X POST http://127.0.0.1:8765/lookup --data-urlencode "q=take on"
# 阶段二的上下文参数也已经能收：
curl -X POST http://127.0.0.1:8765/lookup \
  --data-urlencode "q=take on" \
  --data-urlencode "context=She had to take on more responsibility."
```

### 开发调试与 TCC 权限

- **纯逻辑走 `cargo test`**：UTF-16 range 切片、`context.rs` 的前后文截取都是纯函数，直接跑单测。
- **`tauri dev` 下通常也能直接测 AX**：当启动 `npm run tauri dev` 的终端 / IDE 本身已获得辅助功能权限时，macOS TCC 会把权限继承给子进程，开发期直接就能验证 AX 取词。
- **验证独立授权弹窗与持久化**时再测 `npm run tauri build` 产出的 `.app`（脱离终端独立启动）。若遇到旧条目「勾着但权限不生效」，在「系统设置 → 隐私与安全性 → 辅助功能」里删掉旧条目再重新添加即可。

## 尚未实现

复习（FSRS）、本地词典即时层、结果缓存。见 README 的路线图。
