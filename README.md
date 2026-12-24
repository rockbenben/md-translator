<h1 align="center">
⚡️ Markdown Translator
</h1>
<p align="center">
    <em>Translate Markdown while protecting code, LaTeX and front matter</em>
</p>

<p align="center">
    <b>English</b> · <a href="./README.zh.md">简体中文</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <a href="https://tools.newzone.top/en/md-translator"><img src="https://img.shields.io/badge/Live%20Demo-md--translator-blue" alt="Live Demo"></a>
</p>

**MD Translator** is a free, open-source browser tool for translating Markdown documents and plain text into one or more languages. Preserve Markdown protects code, formulas, link destinations and front matter by default. It supports 130+ target languages (availability varies by service and model), multiple-file translation, local previews and file exports, and a [CLI](#command-line) for scripting. The tool is free to use; external translation services may charge for requests.

👉 **Try it online**: <https://tools.newzone.top/en/md-translator>

![MD Translator interface](./public/img/md-translator-en.webp "MD Translator interface")

## Quick Start

1. Open the [online tool](https://tools.newzone.top/en/md-translator). Paste Markdown or upload a file (`.md`, `.markdown`, `.txt`).
2. Check the protection chips under the input. Keep **Preserve Markdown** selected to protect syntax; click a chip to change what gets translated.
3. Set the source and target languages and choose a translation service. GTX and Edge need no API key; other services may need configuration.
4. Click **Translate**, then review **Preview**, **Compare**, or **Source** and export the result. To process multiple files, make sure **Single file mode** in **Advanced settings** is off before uploading.

## What Stays Intact

| Element | Syntax | Default |
| --- | --- | --- |
| Fenced code | ` ``` ` | Protected (toggle to translate) |
| Inline code | `` `code` `` | Protected |
| Inline & block LaTeX | `$formula$`, `$$formula$$` | Protected (toggle to translate) |
| Front matter | `---` YAML block | Protected (toggle to translate) |
| Link URLs & image paths | `[text](url)`, `![alt](path)` | Protected in Preserve Markdown mode |
| Link text | `[text](url)` | Translated (toggle to keep) |
| HTML / JSX / MDX components | `<span>`, `<br/>`, `<Alert>` | Tags protected, text between them translated |
| Headings, lists, tables, quotes | `#`, `-`, `1.`, `\| \|`, `>` | Markers protected, prose translated |
| Emphasis | `**bold**`, `_italic_`, `~~del~~` | Kept inline |

Supports common CommonMark and GFM structures (tables, task lists, strikethrough). MDX and Astro component tags are treated as opaque blocks. For anything the tokenizer over-protects — messy MDX, HTML, TXT, logs — flip **Ignore formatting** and the raw text is translated as-is.

## Key Features

- **Format-Preserving**: Front matter, code, LaTeX, links, image paths, headings, lists, blockquotes, and HTML/JSX become placeholders before translation and are restored afterwards. Four independent toggles decide what gets translated anyway.
- **Batch file upload** — batches save automatically and report how many source files succeeded or failed. If saving fails, use **Retry export** while the results are still available.
- **Single-file preview** — switch languages to review translations before saving. Turn on **Auto export** to save immediately and keep the preview.
- **ZIP export** — Translation batches save files separately by default. Turn on **Download as ZIP** to package multiple outputs. A single output saves directly. Large batches can span multiple ZIP files, and oversized outputs save separately. The export folder only controls where files are saved.
- **Retrying saves** — Use **Resume translation** to continue an interrupted translation. If only saving failed, use **Retry export** to save the pending output without translating again. Export includes the latest edits from the Source view.
- **Multi-language output** — export all translations of one document (e.g. `guide.zh.md`, `guide.fr.md`) or use the arrow in the preview to save just the current language.
- **Ignore Formatting**: Skip Markdown parsing entirely for plain text, HTML, logs, or MDX you want translated verbatim.
- **Glossary**: Specify preferred translations for product names, API terms, and character names — included in supported LLM prompts and checked against the output.
- **Context-Aware Translation** (LLM only): Send surrounding paragraphs with each batch for better coherence. Note that it runs in plain-text mode — see [below](#context-aware-translation-llm-only).
- **Text Extraction**: Strip Markdown syntax down to clean prose for summarization, NLP, or search indexing.
- **RTL Language Support**: Text direction auto-adjusts for Arabic, Hebrew, Urdu, and Persian.
- **Local Caching** (IndexedDB): Cached results can be reused in later runs, subject to browser storage quotas. In **Advanced settings**, **Clear cache** opens a confirmation with the estimated cache size; clearing preserves translation history and settings and cannot be undone.
- **Command Line**: `yarn cli` runs the same engine, parsers, and cache from a terminal — see [Command Line](#command-line).
- **Multi-Locale UI**: Powered by next-intl, with full UI translation across 19 languages.
- **Private by Design**: Parsing, settings, cache and file export are local to your browser. Translatable text and required credentials go to the selected service, via a relay if enabled.

## Translation APIs

Supports **9 traditional MT APIs** and **27 visible LLM providers and gateways**, plus two optional hidden subscription providers.

### Traditional APIs

| Service | Setup |
| --- | --- |
| DeepL, Google Translate, Azure Translate, Qwen-MT | Configure service credentials |
| DeepLX | Self-hosted or available public endpoint |
| TranslateGemma, MiLMMT | Local or compatible inference server |
| GTX, Edge | No API key |

See the [API guide](https://docs.newzone.top/en/guide/translation/api.html) and service documentation for current quotas and language coverage.

GTX and Edge need no configuration at all — they are the zero-setup defaults, and each is the other's fallback.

### LLM Providers

**DeepSeek**, **OpenAI**, **Claude**, **Gemini**, **Qwen AI Platform**, **Kimi (Moonshot)**, **Doubao (Volcengine)**, **Xiaomi MiMo**, **Zhipu GLM**, **MiniMax**, **StepFun**, **Baidu ERNIE (Qianfan)**, **Mistral**, **xAI (Grok)**, **Cohere**, and **YandexGPT (AI Studio)**.

### Gateways

**OpenRouter**, **OpenCode Console**, **OpenCode Go**, **TokenHub (Tencent)**, **Groq**, **Cerebras**, **SiliconFlow**, **Alibaba Bailian**, **Nvidia NIM**, **Azure OpenAI**, plus any **Custom (OpenAI-compatible)** endpoint (Ollama / LM Studio / vLLM / LiteLLM / Together AI / Fireworks AI etc.).

Providers walled off from browsers by CORS can be routed through an API relay. The built-in relay works out of the box; **Translation service settings → Relay address** points every relayed provider at your own deployment of the relay Worker instead.

LLM modes give you:

- **Best for**: technical documentation, API references, tutorials, mixed prose + code
- **Customization**: configure system / user prompts to lock in terminology and style
- **Temperature Control**: adjust randomness where supported (0–2 scale)
- **Thinking Mode**: supported thinking options vary by model and endpoint

## Context-Aware Translation (LLM only)

LLM modes can send surrounding lines as context for each batch, improving paragraph-level coherence and terminology consistency.

- **Concurrent lines** (normal mode): maximum lines translated in parallel, typically 20 by default.
- **Context lines**: target lines per context-aware batch, typically 50 by default, with surrounding reference lines added automatically.
- **Concurrent context batches**: maximum context-aware requests in parallel, typically 3 by default. Larger batches can improve coherence but increase token use; higher concurrency may trigger rate limits.

⚠️ **Context mode and placeholder protection are mutually exclusive.** Turning it on switches the run to plain-text mode — Markdown is no longer tokenized, so code fences and list indentation can drift. It is **off by default** for Markdown: leave it off for technical docs, turn it on for prose-heavy content where coherence matters more than structure.

## FAQ

**Which engine should I use for technical docs?** LLMs can be useful when terminology or context matters; conventional machine translation may suit straightforward prose. Compare language coverage, cost, latency and sample output.

**How are code blocks and formulas kept intact?** Placeholder protection: code fences, inline code, LaTeX, link URLs, image paths, and HTML/JSX tags are swapped for placeholders (e.g. `<<<MULTILINE_CODE_0>>>`) before translation, then restored verbatim. The engine never sees them, so no "please preserve the code" prompt is needed.

**Does it support GFM, MDX, or Astro?** Common Markdown and GFM structures (tables, task lists, strikethrough, fenced code) are supported. For MDX and Astro, component tags are opaque blocks while plain text between them is translated; paste MDX content (or rename a copy to `.md`) for upload; flip **Ignore formatting** for complex content when structural protection is not needed.

**How do I localize a whole VitePress / Docusaurus site?** Upload multiple Markdown files from your `docs/` directory. **Translate front matter** translates the entire metadata block, not just specific fields; review `slug`, `permalink`, dates and other metadata before publishing. Place exported files in the locale directories required by your documentation framework.

**How do I keep product and API names consistent?** Add a glossary. Supported LLM engines use glossary prompts and output checks to improve consistency; review results before publication.

**Is it private?** File parsing, output, settings and cache are handled in your browser. The translation request sends text and required credentials to the selected service; the built-in or custom relay also receives them when enabled. Translation cache uses IndexedDB.

See the [full FAQ in the docs](https://docs.newzone.top/en/guide/translation/md-translator/) for more.

## Command Line

`yarn cli` translates files headlessly over the **same** engine as the web app — same parsers, same retry and rate-limit handling, same cache keys. Configure the service once in the browser, choose **Back up with credentials**, and hand the JSON to the CLI; nothing has to be re-entered.

```bash
yarn install   # once

# Two Markdown files into Chinese on the free GTX API — no key, no config.
yarn cli -i docs/guide.md -i docs/api.md -t zh

# Two targets in one pass, using your exported keys/prompts/glossary.
yarn cli -i README.md -t ja -t ko -s ~/md-settings.json -o out/

# A local model — nothing leaves the machine.
yarn cli -i guide.mdx -t zh -m llm --url http://localhost:11434/v1 --model qwen3

# Translate front matter too, and keep link labels in the source language.
yarn cli -i post.md -t de -m deepseek --md-translate-frontmatter --md-no-link-text
```

Output lands beside the input (or in `-o <dir>`) as `guide.zh.md`.

| Option | Meaning |
| --- | --- |
| `-i, --input <file>` | Input file. Repeatable. |
| `-t, --to <lang>` | Target language. Repeatable. Default: settings file, else `zh`. |
| `-f, --from <lang>` | Source language. Default `auto`. |
| `-m, --method <id>` | Service id. Default `gtxFreeAPI`; `--list-methods` prints them all. |
| `-s, --settings <file>` | Settings JSON exported from the web UI (keys, prompts, glossary, retry…). |
| `-o, --out-dir <dir>` | Output directory. Default: next to each input. |
| `--api-key` · `--url` · `--model` | One-off overrides for the chosen service. |
| `--md-raw` | Translate raw lines instead of protecting code / links / LaTeX. |
| `--md-translate-frontmatter` · `--md-translate-code` · `--md-translate-latex` | Translate those parts (protected by default). |
| `--md-no-link-text` | Keep `[link text](url)` labels untranslated (translated by default). |
| `--context` · `--no-context` | Context-aware LLM batching. Off by default for Markdown; `--context` implies `--md-raw`. |
| `--no-cache` · `--cache-file <file>` | Cache control. Default `~/.translate-cli-cache.json`. |
| `--relay` · `--no-relay` | Route through the API relay. Off by default — Node has no CORS to work around. |
| `--format <fmt>` | Force a format instead of inferring it from the extension. |

Markdown is not the only input: the same command handles subtitles (`.srt`, `.ass`, `.ssa`, `.vtt`, `.lrc`, `.sbv` — timecodes stripped locally) and JSON locale files (`.json` — keys untouched, values translated). `yarn cli --list-formats` prints the mapping, `yarn cli --help` the full option list.

Runs are resumable: every translated line is cached, so re-running after a `Ctrl-C`, a rate-limit wall, or a handful of failed lines can reuse saved translations for matching cache keys.

Exit codes: `0` everything translated · `1` finished but some lines soft-failed (kept as source text in the output) or a file failed · `2` bad invocation · `130` cancelled.

## Run It Yourself

Node.js >= 24 and Yarn (or npm / pnpm).

```bash
git clone https://github.com/rockbenben/md-translator.git
cd md-translator

yarn install
yarn dev        # http://localhost:3000
yarn build      # production build
```

## Documentation & Deployment

For detailed configuration, API setup, and self-hosting instructions, see the **[Official Documentation](https://docs.newzone.top/en/guide/translation/md-translator/)**.

**Quick Deployment**: [Deploy Guide](https://docs.newzone.top/en/guide/translation/md-translator/deploy.html)

## Contributing

Contributions are welcome! Feel free to open issues and pull requests.

1. Fork the repo and create a feature branch
2. Run `yarn` and `yarn dev` locally
3. Add tests / docs when applicable
4. Submit a PR with a clear description
