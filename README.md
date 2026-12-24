<div align="center">
  <img src="Glossa.png" alt="Glossa" width="120" />
  <h1>Glossa</h1>
  <p><em>看懂这句话里的这个词，而不是它的全部义项</em></p>
</div>

macOS 上的 LLM 英语学习工具。在任意 app 里划中不认识的词，主窗口给出**结合上下文**的释义，可以继续追问，查过的词留在历史与生词本里，并支持自动同步到 Cloudflare Workers 以便在手机上随时查阅。

和普通词典的区别在于上下文：词典给的是这个词的全部义项，Glossa 给的是「这句话里它是什么意思」。

支持**全局快捷键 + Accessibility API 原生取词**（可带出所在原句作为上下文），同时也支持 PopClip 扩展（若已授予辅助功能权限，PopClip 取词同样会自动补全所在原句上下文）。

## In English

Glossa is an LLM-powered English learning tool for macOS. Select an unfamiliar word in any app, press the capture shortcut (default `⌘⇧E`), and it explains what that word means **in that sentence** — not the dictionary's full list of senses. Ask follow-ups in the same window, star words into your vocabulary list, sync to Eudic or your own Cloudflare Worker for mobile access, and press `Esc` to return to the previous app.

Bring your own model: any OpenAI-compatible endpoint (OpenAI, DeepSeek, OpenRouter, Groq, Ollama, LM Studio…) or Anthropic. There is no backend of ours — requests go straight to the endpoint you configure. Note that keys/tokens are stored **in plaintext** JSON under `~/Library/Application Support/Glossa/`, chmod `0600`; see 安全说明 below before you paste in a key with a large quota.

The rest of this README is in Chinese.

## 环境要求

- macOS
- Node.js 20+、Rust 1.85+
- [PopClip](https://www.popclip.app/)（可选）

## 运行

```bash
npm install
npm run tauri dev
```

首次启动没有任何模型配置，主窗口顶部会提示前往设置。

打包：

```bash
npm run tauri build
```

## 配置模型服务

设置窗口 → **模型与角色** → 添加服务。每个服务五个字段：

| 字段 | 说明 |
| --- | --- |
| 名称 | 自己认得就行 |
| 协议 | `OpenAI 兼容` 或 `Anthropic` |
| API Endpoint | 端点地址，结尾带不带 `/v1` 都能识别 |
| API Key | 明文保存，见[安全说明](#安全说明) |
| 输出上限 | 可选，留空默认 4000（含推理模型的思考 token） |

**协议怎么选**：

- `OpenAI 兼容` — OpenAI 官方、DeepSeek、硅基流动、OpenRouter、Groq、Ollama、LM Studio 等，走 `/chat/completions`
- `Anthropic` — Anthropic 官方及其兼容代理，走 `/v1/messages`

常见 base_url：

```
https://api.openai.com/v1
https://api.deepseek.com/v1
https://api.anthropic.com
http://127.0.0.1:11434/v1      # Ollama
http://127.0.0.1:1234/v1       # LM Studio
```

填好后点 **获取模型** 自动补全模型名（部分兼容端点没实现该接口，获取不到就手填），再点 **测试连接** 验证。

### 角色绑定

两个角色可以指向不同厂商：

- **释义** — 划词后出释义。走结构化输出，求快求便宜，用小模型即可
- **对话** — 追问时使用，求强

## 配置取词与快捷键

### 方式一：全局快捷键取词（推荐，支持上下文）

设置窗口 → **取词与快捷键** → 勾选「启用全局快捷键取词」→ 点底部「保存」。

- 开关默认关闭，**打开时才申请辅助功能权限**；若未授权，可点「打开系统设置」在「隐私与安全性 → 辅助功能」中勾选 Glossa。
- 默认快捷键 `⌘⇧E`，可在设置页点击录制自定义组合键；若与系统或其他应用冲突会明确报错。
- 在任意 app 里选中内容后按快捷键，Glossa 会通过 Accessibility API 读取选中文本与所在原句（不支持 AX 的应用自动降级为 `Cmd+C` 剪贴板取词并还原原剪贴板），唤起主窗口并在标题下方高亮展示原句；看完按 `Esc` 隐藏主窗口并切回原应用。

### 全局唤出 / 隐藏主窗口

设置窗口 → **取词与快捷键** → 勾选「启用全局唤出 / 隐藏主窗口快捷键」（默认 `⌘⇧G`，无需辅助功能权限），随时呼出主窗口并聚焦查询框；也可点击菜单栏状态栏图标操作。

### 方式二：PopClip 扩展

设置窗口 → **取词与快捷键** → 点「安装到 PopClip」。Glossa 会生成扩展并交给 PopClip，在它弹出的确认框里点安装即可。

安装后：在任意 app 里选中英文 → PopClip 条上点 Glossa 图标 → 主窗口唤起并开始查询。若已授予辅助功能权限，Glossa 收到 PopClip 请求时也会自动顺手读取所在原句作为上下文；无权限时自动降级为纯文本查询。

### 没反应的排查

1. Glossa 在跑吗——`curl http://127.0.0.1:8765/ping` 应返回 `Glossa`
2. 端口对得上吗——改过端口要重启 Glossa 并重新安装一次扩展
3. PopClip 里该扩展没被禁用吧

> 为什么用本地端口而不是 `glossa://` deep link：macOS 不支持运行时注册 URL scheme，deep link 只有装到 `/Applications` 的打包 .app 才能测，`tauri dev` 下没法调试。另外 PopClip 的 url action 会顺带打开浏览器标签页。

## 主窗口

只有主窗口和设置窗口两个界面（设置窗口按需创建、关闭即销毁，不占后台常驻内存）。划词触发时唤起的也是主窗口。

左边历史、右边查词：

- 顶部输入框直接敲单词或短语，回车查询。查询原文会回显在结果上方，多次查过的词会显示「第 N 次」角标
- **选中整句也可以**：会给整句翻译、句子结构，再点出几个影响理解的难点，而不是挑一个词解释
- **输入中文就是「这句话英语怎么说」**：给一个母语者真会说的版本，并解释**为什么用这些词**，再附一两个语气不同的说法
- **链式查询**：点击卡片里的常见搭配、语法难点或选词，默认在下方继续追问以保留当前语境（可在「通用与存储」改为新建独立查询）
- **生词本 & 欧路词典**：支持一键收藏进本地生词本（`⌘D`）或同步到欧路词典生词本（`⌘E`），左侧可按「全部 / 生词本」筛选
- 左侧按时间分组列出所有查过的词，点一条恢复**整个会话**——释义加当时的全部追问，不重新请求模型
- 悬停某条记录出现删除按钮（二次点击确认）；底部可清空全部

关掉主窗口后点 Dock 图标或状态栏图标可以唤回。

> 多桌面（Space）下要注意：划词时若主窗口在别的 Space，macOS 会把你**整个切换过去**。

## 发音与欧路词典

### 混合发音（词典真人 + Edge Neural TTS + 系统离线兜底）

释义卡片的原文、例句、中译英表达，以及**追问回答里的英文例句与整条回复**均支持点击小喇叭朗读（再点一下停止）：

- **单词 / 短词组（1–3 词）**：默认优先播放词典真人录音，支持在设置页切换**美音 (US) / 英音 (UK)** 并自动本地缓存，重复点击零延迟。
- **整句 / 例句 / 追问回复**：可在「设置 → 发音与词典」选择两种引擎：
  - **系统离线（macOS `say`）**：不联网、离线可用（自动避开 macOS 趣味怪声；若到「系统设置 → 辅助功能 → 朗读内容 → 管理声音 → 英语」下载 `Ava` / `Zoe` / `Evan` 高品质嗓音，听感更好）。
  - **Edge Neural TTS（免费在线）**：走微软神经网络语音（内置 Andrew / Ava / Aria / Emma / Brian / Sonia / Ryan / Natasha 等多款自然嗓音，支持中英混读），断网或接口异常时自动无缝回退到离线 `say`。
- **本地音频缓存**：词典与 Edge 音频统一缓存在 `~/Library/Application Support/Glossa/audio-cache/`，自动按 50 MB LRU 上限淘汰旧文件，设置页也可随时查看大小并一键清理。

### 欧路词典生词本

设置窗口 → **发音与词典** → 填入[欧路词典开放 API](https://my.eudic.net/OpenAPI/Authorization) 授权 Token → 点「获取生词本」选择目标词本并保存。之后在查词结果页点书本图标或按 `⌘E` 即可一键加入欧路词典生词本。

## 自定义提示词

设置窗口 → **提示词**。内置提示词采用英文编写，两类各自独立选用，改释义不必连对话一起改：

| 类型 | 用途 |
| --- | --- |
| 统一释义 | 模型在同一次请求里自行判断单词 / 短语、英文句子或译成英文，并输出对应卡片字段 |
| 追问对话 | 追问时用 |

内置模板不可修改、不可删除，但可以**复制为我的**再改。正文里可用两个变量：

| 变量 | 含义 |
| --- | --- |
| `{{nativeLanguage}}` | AI 解释语言，取「通用与存储 → 解释语言」的配置值 |
| `{{context}}` | 选中内容所在的原句；没有时是空串。通常不需要 |

选中的内容**不是**变量——它在用户消息里发，模板负责判断模式并组织回答。编辑器提供**静态检查**与**实测三类**（短语、短句、中文），改完务必实测一次。删掉正在用的模板会自动回落到内置。

## 多语言、备份与云同步

设置窗口 → **通用与存储**：

- **界面语言（Display Language）**：支持跟随系统 / 简体中文 / English，覆盖主窗口、设置窗口、原生托盘菜单与保存对话框。
- **解释语言（Explanation Language）**：仅控制 AI 释义与追问回复所使用的语言（中文 / 英文），与软件界面语言解耦。
- **备份与恢复**：可将全部设置、自定义模板、查询历史、追问对话和生词本导出为单个 JSON 文件（支持原生保存目录选择与脱敏导出），恢复时支持「合并导入」或「覆盖恢复」。
- **Cloudflare Workers 自动云同步与手机端查看**：自部署 `worker/`（Cloudflare Workers + D1）后填入 Worker 地址与 `SYNC_TOKEN`，桌面端每次新增查询、追问、收藏或删除都会在后台自动防抖同步到云端；手机浏览器打开 Worker 地址（也支持 `?token=xxx` 直达登录）即可按与桌面端一致的「左历史 + 右详情」体验随时翻看记录与生词本，并支持单词词典真人朗读与追问回复朗读/复制。部署步骤见 [worker/README.md](./worker/README.md)。

## 历史存在哪

```
~/Library/Application Support/Glossa/history.db
```

SQLite。这是**历史流水**不是词表：同一个词查两次记两条；收藏与欧路同步标记按规范化词条存在 `word_flags` 表中。

## 快捷键

| 键 | 作用 |
| --- | --- |
| `⌘⇧E`（默认，可自定义） | 全局跨应用划词查询（需在设置中开启） |
| `⌘⇧G`（默认，可自定义） | 全局唤出 / 隐藏主窗口（需在设置中开启） |
| `Esc` | 主窗口中隐藏并切回原应用；设置窗口中关闭设置窗口 |
| `Enter` | 查询 / 发送追问 |
| `⌘D` | 加入 / 移出生词本 |
| `⌘E` | 同步到欧路词典生词本 |
| `⌘R` | 重新生成释义 |
| `⌘P` | 朗读当前查询原文 / 英文表达 |
| `⌘L` | 聚焦顶部查询框 |
| `⌘K` | 聚焦侧栏历史搜索框 |
| `⌘\` | 展开 / 收起历史侧栏 |
| `⌘,` | 打开设置窗口 |
| `⌘S` | 设置窗口内保存配置 |

## 安全说明

API key、欧路词典 Token 与云同步 Token 均以**明文** JSON 保存在：

```
~/Library/Application Support/Glossa/settings.json
```

文件权限收紧到 `0600`（仅当前用户可读写），但明文落盘意味着：任何能读该文件的进程或用户都能拿到它们，文件也会进入 Time Machine 备份和任何目录同步。介意的话请为 Glossa 单独申请额度受限的 key。

设置界面里密钥默认以圆点显示，点右侧小眼睛可切换明文；导出备份时可取消勾选「包含密钥」生成脱敏副本。

## 已知限制

- 上下文能力依赖目标应用的 Accessibility 支持：部分 Electron / PDF / Canvas 应用拿不到整句时会降级为无上下文释义。
- 改取词端口后需重启 Glossa。
- Edge Neural TTS 依赖微软非官方在线接口，遇断网或接口变动时会自动回退到 macOS 离线 `say`。
- FSRS 复习、本地词典即时层与结果缓存尚未实现。

## 路线图

- ~~阶段一：PopClip 取词 + 统一三模式释义 + 多轮追问 + 历史记录 + 离线发音~~（已完成）
- ~~阶段二：全局快捷键 + Accessibility API 原生取词（带上下文）+ `Esc` 切回原应用~~（已完成）
- ~~生态与效率：生词本收藏 + 查词次数提示 + 欧路词典同步 + 链式查询 + 词典真人与 Edge Neural TTS 混合发音（含追问朗读与 50MB 缓存上限）+ 多语言界面 + 备份恢复 + Cloudflare Workers 自动云同步与移动端网页版~~（已完成）
- **接下来**：FSRS 复习（原句挖空）→ 本地词典即时层与结果缓存。

## 开发

```bash
npm run tauri dev     # 开发（前端热更新，Rust 改动会重编）
npm run build         # 前端类型检查 + 构建
npm test              # 前端单测（vitest）
npm run tauri build   # 打包 .app
cd src-tauri && cargo test
```

架构与目录约定见 [AGENTS.md](./AGENTS.md)。
