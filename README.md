<div align="center">
  <img src="Glossa.png" alt="Glossa" width="120" />
  <h1>Glossa</h1>
  <p><em>看懂这句话里的这个词，而不是它的全部义项</em></p>
</div>

macOS 上的 LLM 英语学习工具。在任意 app 里划中不认识的词，主窗口给出**结合上下文**的释义，可以继续追问，查过的词留在历史里。

和普通词典的区别在于上下文：词典给的是这个词的全部义项，Glossa 给的是「这句话里它是什么意思」。

支持**全局快捷键 + Accessibility API 原生取词**（可带出所在原句作为上下文），同时也保留 PopClip 扩展作为无权限时的备选方案。

## In English

Glossa is an LLM-powered English learning tool for macOS. Select an unfamiliar word in any app, press the capture shortcut (default `⌘⇧E`), and it explains what that word means **in that sentence** — not the dictionary's full list of senses. Ask follow-ups in the same window, and press `Esc` to return to the previous app; everything you look up stays in your history.

Bring your own model: any OpenAI-compatible endpoint (OpenAI, DeepSeek, OpenRouter, Groq, Ollama, LM Studio…) or Anthropic. There is no backend of ours — requests go straight to the endpoint you configure. Note that keys are stored **in plaintext** JSON under `~/Library/Application Support/Glossa/`, chmod `0600`; see 安全说明 below before you paste in a key with a large quota.

The rest of this README is in Chinese.

## 环境要求

- macOS
- Node.js 20+、Rust 1.85+
- [PopClip](https://www.popclip.app/)（可选，作为无辅助功能权限时的降级取词方式）

## 运行

```bash
npm install
npm run tauri dev
```

首次启动没有任何模型配置，设置窗口会自动打开。

打包：

```bash
npm run tauri build
```

## 配置模型服务

设置窗口 → **模型服务** → 添加服务。每个服务四个字段：

| 字段 | 说明 |
| --- | --- |
| 名称 | 自己认得就行 |
| 协议 | `OpenAI 兼容` 或 `Anthropic` |
| API Endpoint | 端点地址，结尾带不带 `/v1` 都能识别 |
| API Key | 明文保存，见[安全说明](#安全说明) |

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

## 配置取词

### 方式一：全局快捷键取词（推荐，支持上下文）

设置窗口 → **取词** → 勾选「启用全局快捷键取词」→ 点底部「保存」。

- 开关默认关闭，**打开时才申请辅助功能权限**；若未授权，可点「打开系统设置」在「隐私与安全性 → 辅助功能」中勾选 Glossa。
- 默认快捷键 `⌘⇧E`，可在设置页点击录制自定义组合键；若与系统或其他应用冲突会明确报错。
- 在任意 app 里选中内容后按快捷键，Glossa 会通过 Accessibility API 读取选中文本与所在原句（不支持 AX 的应用自动降级为 `Cmd+C` 剪贴板取词并还原原剪贴板），唤起主窗口并在标题下方高亮展示原句；看完按 `Esc` 隐藏主窗口并切回原应用。

### 方式二：PopClip 扩展（备选）

设置窗口 → **取词** → 点「安装到 PopClip」。Glossa 会生成扩展并交给 PopClip，在它弹出的确认框里点安装即可。

安装后：在任意 app 里选中英文 → PopClip 条上点 Glossa 图标 → 主窗口唤起并开始查询（PopClip 路径拿不到上下文）。

### 没反应的排查

1. Glossa 在跑吗——`curl http://127.0.0.1:8765/ping` 应返回 `Glossa`
2. 端口对得上吗——改过端口要重启 Glossa 并重新安装一次扩展
3. PopClip 里该扩展没被禁用吧

> 为什么用本地端口而不是 `glossa://` deep link：macOS 不支持运行时注册 URL scheme，deep link 只有装到 `/Applications` 的打包 .app 才能测，`tauri dev` 下没法调试。另外 PopClip 的 url action 会顺带打开浏览器标签页。

## 主窗口

只有主窗口和设置窗口两个界面。划词触发时唤起的也是主窗口，不再有独立弹窗。

左边历史、右边查词：

- 顶部输入框直接敲单词或短语，回车查询。查询原文会回显在结果上方
- **选中整句也可以**：会给整句翻译、句子结构，再点出几个影响理解的难点，而不是挑一个词解释
- **输入中文就是「这句话英语怎么说」**：给一个母语者真会说的版本，并解释**为什么用这些词**，再附一两个语气不同的说法
- 左侧列出所有查过的词，倒序。点一条恢复**整个会话**——释义加当时的全部追问，不重新请求模型
- 搜索框按词模糊匹配
- 悬停某条记录出现删除按钮；底部可清空全部

关掉主窗口后点 Dock 图标可以唤回。

> 多桌面（Space）下要注意：划词时若主窗口在别的 Space，macOS 会把你**整个切换过去**。

## 发音

释义里跟着文本的小喇叭点一下就念，再点一下停。四处可点：结果顶部的原文（单词和句子）、单词模式的例句、中译英模式的英文表达。中文不给喇叭。

用的是 macOS 自带的语音合成，不联网、离线可用。

**默认音质一般，值得先花几分钟改善**：macOS 预装的是压缩版合成音（Samantha 那一档）。到「系统设置 → 辅助功能 → 朗读内容 → 系统声音 → 管理声音 → 英语」下载 **Ava**、**Zoe** 或 **Evan**（标着「高品质」的那些，每个几百 MB），装完在设置窗口 → **发音** 里点一下刷新就能选到，听感差一整代。

设置窗口 → **发音** 还可以：

- 挑嗓子。留「自动」的话优先用高品质、其次增强的那些
- 调语速，0.5×–1.5×。学英语常用 0.8× 上下
- 试听，放的是当前选的这套，不必先保存

改完保存，切回主窗口即生效。

## 自定义提示词

设置窗口 → **提示词**。两类各自独立选用，改释义不必连对话一起改：

| 类型 | 用途 |
| --- | --- |
| 统一释义 | 模型在同一次请求里自行判断单词 / 短语、英文句子或译成英文，并输出对应卡片字段 |
| 追问对话 | 追问时用 |

旧版曾按词数和标点在本地选择三份释义模板，短句容易被误判成短语。新版不再预判，也不会多发一次分类请求。旧版自定义模板会继续保留在配置里，但不会自动套到统一释义上——单分支模板缺少另外两类字段，强行迁移会让卡片缺块。

内置模板不可修改、不可删除，但可以**复制为我的**再改——没人愿意从空白开始写提示词。

正文里可用两个变量：

| 变量 | 含义 |
| --- | --- |
| `{{nativeLanguage}}` | 解释语言，取「通用」里配的值 |
| `{{context}}` | 选中内容所在的原句；没有时是空串。通常不需要 |

选中的内容**不是**变量——它在用户消息里发，模板负责判断模式并组织回答。

### 改坏了怎么办

释义的 `mode` 与 JSON 字段是承重的：模板漏掉 `mode`，或漏掉 `senseHere` 这类分支字段，卡片就会选错类型或缺块。所以编辑器里有两层检查：

- **静态检查**自动跑，抓拼错的变量、漏写的模式或字段名
- **实测三类**分别用短语、短句和中文真发请求，检查模型是否选择正确模式、是否给齐对应字段，并展示原始输出

静态检查只能防拼写错误，**「模型不听你的」只有实测能发现**——那是自定义提示词最常见的失败方式。改完务必实测一次。

删掉正在用的模板会自动回落到内置，不会把功能弄坏。

## 历史存在哪

```
~/Library/Application Support/Glossa/history.db
```

SQLite。这是**历史流水**不是词表：同一个词查两次记两条。

## 快捷键

| 键 | 作用 |
| --- | --- |
| `⌘⇧E`（默认，可自定义） | 全局跨应用划词查询（需在设置中开启） |
| `Esc` | 隐藏主窗口并切回触发取词前的原应用 |
| `Enter` | 查询 / 发送追问 |
| `⌘L` | 聚焦顶部查询框 |
| `⌘K` | 聚焦侧栏历史搜索框 |
| `⌘\` | 展开 / 收起历史侧栏 |
| `⌘,` | 打开设置窗口 |

## 安全说明

API key 以**明文** JSON 保存在：

```
~/Library/Application Support/Glossa/settings.json
```

文件权限收紧到 `0600`（仅当前用户可读写），但明文落盘意味着：任何能读该文件的进程或用户都能拿到 key，文件也会进入 Time Machine 备份和任何目录同步。介意的话请为 Glossa 单独申请一个额度受限的 key。

设置界面里 key 默认以圆点显示，点右侧小眼睛可切换明文。

## 已知限制

- 上下文能力依赖目标应用的 Accessibility 支持：部分 Electron / PDF / Canvas 应用拿不到整句时会降级为无上下文释义；PopClip 路径也拿不到上下文。
- 改取词端口后需重启 Glossa。
- 发音是系统合成音，单词的读法不如词典的真人录音准。
- 生词本、复习（FSRS）、本地词典即时层与结果缓存尚未实现。

## 路线图

- ~~阶段一：PopClip 取词 + 统一三模式释义 + 多轮追问 + 历史记录 + 离线发音~~（已完成）
- ~~阶段二：全局快捷键 + Accessibility API 原生取词（带上下文）+ `Esc` 切回原应用~~（已完成）
- **接下来**：生词本（收藏）+ 历史查词次数提示 → FSRS 复习（考原句填空，不是孤立单词）→ 本地词典做即时层、结果缓存。

## 开发

```bash
npm run tauri dev     # 开发（前端热更新，Rust 改动会重编）
npm run build         # 前端类型检查 + 构建
npm test              # 前端单测（vitest）
npm run tauri build   # 打包 .app
cd src-tauri && cargo test
```

架构与目录约定见 [AGENTS.md](./AGENTS.md)。
