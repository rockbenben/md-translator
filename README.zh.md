<h1 align="center">
⚡️ Markdown Translator
</h1>
<p align="center">
    <em>翻译 Markdown，默认保护代码、公式与 Front Matter</em>
</p>

<p align="center">
    <a href="./README.md">English</a> · <b>简体中文</b>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <a href="https://tools.newzone.top/zh/md-translator"><img src="https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C-md--translator-blue" alt="在线体验"></a>
</p>

**MD Translator** 是一款免费开源的浏览器端 Markdown 翻译工具，也支持纯文本。默认保护代码、公式、链接地址及 Front Matter，支持批量翻译、预览编辑和文件导出。可选择 130 多种目标语言，具体语种覆盖因服务和模型而异；如需脚本化处理，可使用[命令行工具](#命令行)。工具本身免费，第三方翻译服务可能收取接口调用费用。

👉 **在线体验**：<https://tools.newzone.top/zh/md-translator>

![MD Translator 界面](./public/img/md-translator-zh.webp "MD Translator 界面")

## 快速开始

1. 打开[在线工具](https://tools.newzone.top/zh/md-translator)，粘贴 Markdown 或上传文件（`.md`、`.markdown`、`.txt`）。
2. 核对输入区下方的结构芯片。选「保留 Markdown 格式」以保护结构，点击芯片可切换保护范围。
3. 选择源语言、目标语言和翻译服务。GTX 和 Edge 无需 API Key；其他服务可能需要配置。
4. 点击「开始翻译」，在「渲染预览」「原文对照」或「源码编辑」中检查译文后导出。批量翻译前，确保「高级设置」中的「单文件模式」已关闭，再上传多个文件。

## 哪些内容不会被动

| 元素 | 语法 | 默认行为 |
| --- | --- | --- |
| 代码块 | ` ``` ` | 保护（可开关翻译） |
| 行内代码 | `` `code` `` | 保护 |
| 行内与块级 LaTeX | `$formula$`、`$$formula$$` | 保护（可开关翻译） |
| Front Matter | `---` YAML 块 | 保护（可开关翻译） |
| 链接 URL 与图片路径 | `[text](url)`、`![alt](path)` | 保留 Markdown 格式时保护 |
| 链接文字 | `[text](url)` | 翻译（可开关保留） |
| HTML / JSX / MDX 组件 | `<span>`、`<br/>`、`<Alert>` | 标签保护，标签之间的文字照常翻译 |
| 标题、列表、表格、引用 | `#`、`-`、`1.`、`\| \|`、`>` | 标记保护，正文翻译 |
| 强调 | `**bold**`、`_italic_`、`~~del~~` | 内联保留 |

支持常见 CommonMark 与 GFM 结构（表格、任务列表、删除线）。MDX 与 Astro 组件标签按不透明块处理。遇到分词器保护过度的内容——杂乱的 MDX、HTML、TXT、日志——打开「忽略格式」即可按原始文本直译。

## 核心特性

- **格式保护**：Front Matter、代码、LaTeX、链接、图片路径、标题、列表、引用、HTML/JSX 在翻译前全部换成占位符，译完还原。四个独立开关决定哪些部分照样翻译。
- **批量上传**　多文件翻译自动保存，结束后可查看处理数量。保存失败时，可在结果保留期间点击「重试导出」。
- **单文件预览**　默认先预览，可切换语言核对译文。开启「自动导出」后会立即保存，仍可在预览中重新导出。
- **ZIP 导出**　翻译批处理默认逐个保存；开启「打包为 ZIP 下载」后，多份输出才打包。单份结果直接保存；大批量可按大小分卷，超大文件单独保存。导出目录只决定保存位置。
- **续译与补存**　翻译中断时点「继续翻译」。如果只是保存失败，点「重试导出」补存现有译文，不用重译。导出会使用源码视图中的最新修改。
- **多语言输出**　单篇文档可一次导出全部译文（如 `guide.zh.md`、`guide.fr.md`），也可在预览里点箭头只保存当前语言。
- **忽略格式**：完全跳过 Markdown 解析，用于纯文本、HTML、日志，或想逐字直译的复杂 MDX。
- **术语表**：为产品名、API 术语、人名设置首选译法；支持的 LLM 引擎通过提示词和输出校验辅助术语一致性。
- **上下文关联翻译**（仅 LLM）：每批携带前后段落，连贯性更好。注意它以纯文本模式运行，详见[下文](#上下文关联翻译仅-llm)。
- **文本提取**：剥离 Markdown 语法，导出干净正文，用于总结、NLP 或搜索索引。
- **RTL 语言支持**：自动识别并调整阿拉伯语、希伯来语、乌尔都语、波斯语的文字方向。
- **本地缓存**（IndexedDB）：复用已缓存的译文，容量受浏览器存储配额限制。在「高级设置」中点击「清除缓存」，确认框会显示估算缓存大小；清除保留翻译历史和全部设置，且不可撤销。
- **命令行**：`yarn cli` 在终端跑同一套引擎、解析器与缓存，详见[命令行](#命令行)。
- **多语言界面**：基于 next-intl，支持 19 种界面语言。
- **隐私优先**：解析、设置、缓存及文件导出在浏览器本地完成；待翻译文本及所需凭据会发送给所选服务，开启中转时也会经过中转。

## 翻译接口

支持 **9 种传统翻译 API** 和 **27 种默认可见的 LLM 与网关**，另有 2 个可选隐藏订阅服务。

### 传统翻译 API

| 接口 | 接入方式 |
| --- | --- |
| DeepL、Google Translate、Azure Translate、Qwen-MT | 配置服务凭据 |
| DeepLX | 自建或可用公共接口 |
| TranslateGemma、MiLMMT | 本地或兼容推理服务 |
| GTX、Edge | 无需 API Key |

实际服务额度和语言覆盖请以[接口指南](https://docs.newzone.top/guide/translation/api.html)及服务商说明为准。

GTX 与 Edge 完全免配置，是开箱即用的默认项，且互为备胎。

### AI 大模型

**DeepSeek**、**OpenAI**、**Claude**、**Gemini**、**Qwen AI Platform（千问 AI 平台）**、**Kimi（Moonshot）**、**Doubao 豆包**、**Xiaomi MiMo**、**Zhipu GLM**、**MiniMax**、**StepFun 阶跃星辰**、**Baidu ERNIE 文心（千帆）**、**Mistral**、**xAI (Grok)**、**Cohere**、**YandexGPT (AI Studio)**。

### 聚合网关

**OpenRouter**、**OpenCode Console**、**OpenCode Go**、**TokenHub（腾讯）**、**Groq**、**Cerebras**、**SiliconFlow**、**Alibaba Bailian（阿里云百炼）**、**Nvidia NIM**、**Azure OpenAI**，以及任意 **Custom (OpenAI-compatible)** 端点（Ollama / LM Studio / vLLM / LiteLLM / Together AI / Fireworks AI 等）。

被 CORS 挡住浏览器直连的服务可走 API 中转。内置中转开箱即用；**翻译服务设置 → 中转地址** 可把所有开了中转的服务一次性指向你自建的那份中转 Worker。

LLM 模式提供：

- **适用场景**：技术文档、API 参考、教程、正文与代码混排的内容
- **可定制**：支持配置 system / user prompt，锁定术语与风格
- **温度控制**：在支持的模型上调节随机性（0–2）
- **思考模式**：按模型及接口能力提供可用的思考选项

## 上下文关联翻译（仅 LLM）

LLM 模式可在每一批请求里携带前后文，提升段落连贯性与术语一致性。

- **并发行数**：普通模式同时翻译的最大行数，通常默认 20。
- **上下文行数**：每批待译行数，通常默认 50，系统另外自动附加前后参考原文。
- **上下文并发批数**：上下文模式下同时处理的请求批数，通常默认 3。增大每批行数可能提升连贯性，也会增加 token 消耗；并发过高可能触发限流。

⚠️ **上下文模式与占位符保护互斥。** 打开它，整轮翻译切到纯文本模式——Markdown 不再被分词保护，代码围栏与列表缩进可能错乱。Markdown 下它**默认关闭**：技术文档保持关闭，连贯性比结构更重要的长篇散文再打开。

## 常见问题

**技术文档该用哪个引擎？** 技术术语或上下文较复杂时可选大模型，普通正文也可采用机器翻译；建议按语种覆盖、成本、速度和样例译文选择。

**代码块和公式怎么保住的？** 占位符保护：代码围栏、行内代码、LaTeX、链接 URL、图片路径、HTML/JSX 标签在翻译前被换成占位符（如 `<<<MULTILINE_CODE_0>>>`），译完原样还原。引擎从头到尾看不到它们，所以不需要写「请保留代码」之类的提示词。

**支持 GFM、MDX、Astro 吗？** 支持常见 CommonMark 与 GFM 结构（表格、任务列表、删除线、围栏代码）。MDX 与 Astro 的组件标签按不透明块处理，标签之间的纯文本照常翻译；MDX 内容可直接粘贴，或把副本改为 `.md` 后上传；复杂 MDX 不需要结构保护时可打开「忽略格式」。

**怎么本地化整个 VitePress / Docusaurus 站点？** 批量上传 `docs/` 目录下的 Markdown 文件。开启「翻译 Front Matter」会翻译整块元数据，而非仅翻译特定字段；发布前检查 `slug`、`permalink`、日期等字段。将导出的文件放到文档框架要求的语言目录中。

**产品名、API 名怎么保持一致？** 用术语表。支持术语表的 LLM 引擎通过提示词和输出检查辅助统一译法，但仍应校对结果。

**隐私安全吗？** 文件解析、导出、设置与缓存由浏览器本地处理。请求会将待翻译文本及所需凭据发送给所选服务；启用内置或自建中转时，中转方同样会收到这些数据。翻译缓存使用 IndexedDB。

更多说明见 [官方文档完整 FAQ](https://docs.newzone.top/guide/translation/md-translator/)。

## 命令行

`yarn cli` 在终端里跑的是**同一套**引擎——同样的解析器、同样的重试与限流处理、同样的缓存键。在浏览器里配好服务后选择「备份配置（含凭据）」，把那份 JSON 交给 CLI 即可，无需重填任何配置。

```bash
yarn install   # 只需一次

# 两个 Markdown 文件翻成中文，走免费 GTX，无需 key、无需配置
yarn cli -i docs/guide.md -i docs/api.md -t zh

# 一次两种目标语言，复用导出的 key / 提示词 / 术语表
yarn cli -i README.md -t ja -t ko -s ~/md-settings.json -o out/

# 本地模型，数据不出本机
yarn cli -i guide.mdx -t zh -m llm --url http://localhost:11434/v1 --model qwen3

# 连 Front Matter 一起翻，但保留链接文字不译
yarn cli -i post.md -t de -m deepseek --md-translate-frontmatter --md-no-link-text
```

产物默认写在输入文件旁边（或 `-o <dir>`），命名为 `guide.zh.md`。

| 选项 | 说明 |
| --- | --- |
| `-i, --input <file>` | 输入文件，可重复 |
| `-t, --to <lang>` | 目标语言，可重复，默认取设置文件，否则 `zh` |
| `-f, --from <lang>` | 源语言，默认 `auto` |
| `-m, --method <id>` | 翻译服务，默认 `gtxFreeAPI`；`--list-methods` 列出全部 |
| `-s, --settings <file>` | 网页端导出的设置 JSON（密钥、提示词、术语表、重试参数等） |
| `-o, --out-dir <dir>` | 输出目录，默认与输入同目录 |
| `--api-key` · `--url` · `--model` | 针对当前服务的临时覆盖 |
| `--md-raw` | 按原始行翻译，不保护代码 / 链接 / LaTeX |
| `--md-translate-frontmatter` · `--md-translate-code` · `--md-translate-latex` | 连这些部分也翻译（默认保护） |
| `--md-no-link-text` | 保留 `[链接文字](url)` 不译（默认翻译） |
| `--context` · `--no-context` | 上下文关联批处理。Markdown 默认关闭；`--context` 会连带打开 `--md-raw` |
| `--no-cache` · `--cache-file <file>` | 缓存控制，默认 `~/.translate-cli-cache.json` |
| `--relay` · `--no-relay` | 是否走 API 中转。默认关闭——Node 端没有 CORS 需要绕 |
| `--format <fmt>` | 强制指定格式，不按扩展名推断 |

不止 Markdown：同一条命令也处理字幕（`.srt`、`.ass`、`.ssa`、`.vtt`、`.lrc`、`.sbv`，时间轴在本地剥离）和 JSON 多语言文件（`.json`，只译值不动键）。`yarn cli --list-formats` 查看格式映射，`yarn cli --help` 查看完整选项。

翻译可续跑：每一行译文都进缓存，`Ctrl-C` 中断、撞上限流、或只有少数几行失败后再跑一次，可复用缓存键相同的已译内容。

退出码：`0` 全部译完 · `1` 跑完但有行软失败（输出里保留原文）或有文件失败 · `2` 参数错误 · `130` 已取消。

## 自行部署

需要 Node.js >= 24 与 Yarn（或 npm / pnpm）。

```bash
git clone https://github.com/rockbenben/md-translator.git
cd md-translator

yarn install
yarn dev        # http://localhost:3000
yarn build      # 构建生产版本
```

## 文档与部署

详细配置、API 设置和自托管说明，请参阅 **[官方文档](https://docs.newzone.top/guide/translation/md-translator/)**。

**快速部署**：[部署指南](https://docs.newzone.top/guide/translation/md-translator/deploy.html)

## 参与贡献

欢迎通过 Issue 或 Pull Request 参与贡献！

1. Fork 本仓库并创建功能分支
2. 本地执行 `yarn` 与 `yarn dev`
3. 适当补充测试 / 文档
4. 提交 PR 并清晰描述变更
