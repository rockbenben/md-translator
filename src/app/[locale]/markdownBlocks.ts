import { MAX_PREVIEW_TABLE_CELLS } from "@/app/lib/largeTextPolicy";
export type InlineNode =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "math"; text: string }
  | { type: "strong"; children: InlineNode[] }
  | { type: "em"; children: InlineNode[] }
  | { type: "del"; children: InlineNode[] }
  | { type: "link"; children: InlineNode[]; href: string; safe: boolean }
  | { type: "image"; alt: string; src: string };

export type TableAlignment = "left" | "center" | "right" | null;

export interface ListItemNode {
  checked: boolean | null;
  children: InlineNode[];
}

export type MarkdownBlock =
  | { type: "frontmatter"; entries: { key: string; value: string }[]; raw: string }
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; children: InlineNode[] }
  | { type: "code"; language: string; content: string }
  | { type: "math"; content: string }
  | { type: "blockquote"; blocks: MarkdownBlock[] }
  | { type: "list"; ordered: boolean; start: number; items: ListItemNode[] }
  | { type: "table"; headers: InlineNode[][]; alignments: TableAlignment[]; rows: InlineNode[][][] }
  | { type: "plain"; content: string }
  | { type: "hr" }
  | { type: "paragraph"; children: InlineNode[] };

const MAX_QUOTE_DEPTH = 4;

interface PreviewBudget {
  tableCellsRemaining: number;
}

/**
 * Validate link destinations before rendering clickable anchors.
 * Permits http:, https:, mailto:, fragment (#), and local relative paths (/, ./, ../).
 * Rejects javascript:, data:, vbscript:, and control-character obfuscation.
 */
export function isSafeHref(href: string): boolean {
  const trimmed = href.trim();
  if (!trimmed) return false;
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }

  if (
    trimmed.startsWith("#") ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../") ||
    (trimmed.startsWith("/") && !trimmed.startsWith("//"))
  ) {
    return true;
  }

  const normalized = trimmed.replace(/\s+/g, "").toLowerCase();
  return (
    normalized.startsWith("http://") ||
    normalized.startsWith("https://") ||
    normalized.startsWith("mailto:")
  );
}

/**
 * Parse URL destination inside `](...)`, allowing one level of balanced parentheses
 * (e.g. Wikipedia links) and stripping optional quoted title.
 */
function readDestination(text: string, openParenIdx: number): { url: string; closeParenIdx: number } | null {
  let depth = 0;
  let i = openParenIdx + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === "\n") return null;
    if (ch === "(") {
      depth++;
      if (depth > 1) return null;
    } else if (ch === ")") {
      if (depth === 0) {
        const rawInner = text.slice(openParenIdx + 1, i).trim();
        // Strip optional title `"..."` or `'...'` at the end
        const titleMatch = /^(<[^>]*>|[^\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?$/.exec(rawInner);
        const rawUrl = titleMatch ? titleMatch[1] : rawInner;
        const url = rawUrl.startsWith("<") && rawUrl.endsWith(">") ? rawUrl.slice(1, -1) : rawUrl;
        return { url, closeParenIdx: i };
      }
      depth--;
    }
    i++;
  }
  return null;
}

/** Cache both matches and unclosed brackets for later link and image attempts. */
function findClosingBracket(text: string, openIdx: number, matches: Map<number, number>): number {
  const cached = matches.get(openIdx);
  if (cached !== undefined) return cached;

  const openBrackets = [openIdx];
  let i = openIdx + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === "`") {
      let run = 0;
      while (i + run < text.length && text[i + run] === "`") run++;
      let j = i + run;
      let closed = -1;
      while (j < text.length) {
        if (text[j] !== "`") {
          j++;
          continue;
        }
        let m = 0;
        while (j + m < text.length && text[j + m] === "`") m++;
        if (m === run) {
          closed = j + m;
          break;
        }
        j += m;
      }
      i = closed !== -1 ? closed : i + run;
      continue;
    }
    if (ch === "[") {
      const close = matches.get(i);
      if (close === -1) break;
      if (close !== undefined) {
        i = close + 1;
        continue;
      }
      openBrackets.push(i);
    } else if (ch === "]") {
      matches.set(openBrackets.pop()!, i);
      if (openBrackets.length === 0) return i;
    }
    i++;
  }
  for (const bracket of openBrackets) matches.set(bracket, -1);
  return -1;
}

const isWordChar = (ch: string | undefined): boolean => Boolean(ch && /[a-zA-Z0-9_]/.test(ch));

export function parseInlineNodes(text: string, depth = 0): InlineNode[] {
  if (!text) return [];
  if (depth > 6) return [{ type: "text", text }];

  const nodes: InlineNode[] = [];
  const closingBrackets = new Map<number, number>();
  let buffer = "";

  const flushBuffer = () => {
    if (buffer) {
      nodes.push({ type: "text", text: buffer });
      buffer = "";
    }
  };

  let i = 0;
  while (i < text.length) {
    const ch = text[i];

    // Escaped punctuation
    if (ch === "\\" && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!~$|<>]/.test(text[i + 1])) {
      buffer += text[i + 1];
      i += 2;
      continue;
    }

    // Inline code (CommonMark matching backtick run)
    if (ch === "`") {
      let n = 0;
      while (i + n < text.length && text[i + n] === "`") n++;
      let j = i + n;
      let closeStart = -1;
      while (j < text.length) {
        if (text[j] !== "`") {
          j++;
          continue;
        }
        let m = 0;
        while (j + m < text.length && text[j + m] === "`") m++;
        if (m === n) {
          closeStart = j;
          break;
        }
        j += m;
      }
      if (closeStart !== -1) {
        flushBuffer();
        let code = text.slice(i + n, closeStart);
        if (code.length >= 2 && code.startsWith(" ") && code.endsWith(" ") && code.trim().length > 0) {
          code = code.slice(1, -1);
        }
        nodes.push({ type: "code", text: code });
        i = closeStart + n;
        continue;
      }
      buffer += text.slice(i, i + n);
      i += n;
      continue;
    }

    // Inline LaTeX math ($...$), currency-safe
    if (ch === "$" && text[i + 1] !== "$") {
      const next = text[i + 1];
      if (next && !/\s/.test(next)) {
        let j = i + 1;
        let closeIdx = -1;
        while (j < text.length) {
          if (text[j] === "\\" && j + 1 < text.length) {
            j += 2;
            continue;
          }
          if (text[j] === "\n") break;
          if (text[j] === "$") {
            const prevChar = text[j - 1];
            const afterChar = text[j + 1];
            if (!/\s/.test(prevChar) && !(afterChar && /\d/.test(afterChar))) {
              closeIdx = j;
              break;
            }
          }
          j++;
        }
        if (closeIdx !== -1) {
          const mathBody = text.slice(i + 1, closeIdx);
          const looksLikeCurrency = /^[\s\d,.]+$/.test(mathBody) && !mathBody.includes("\\");
          if (!looksLikeCurrency) {
            flushBuffer();
            nodes.push({ type: "math", text: mathBody });
            i = closeIdx + 1;
            continue;
          }
        }
      }
    }

    // Image ![alt](src)
    if (ch === "!" && text[i + 1] === "[") {
      const closeBracket = findClosingBracket(text, i + 1, closingBrackets);
      if (closeBracket !== -1 && text[closeBracket + 1] === "(") {
        const dest = readDestination(text, closeBracket + 1);
        if (dest) {
          flushBuffer();
          nodes.push({
            type: "image",
            alt: text.slice(i + 2, closeBracket),
            src: dest.url,
          });
          i = dest.closeParenIdx + 1;
          continue;
        }
      }
    }

    // Link [label](href)
    if (ch === "[") {
      const closeBracket = findClosingBracket(text, i, closingBrackets);
      if (closeBracket !== -1 && text[closeBracket + 1] === "(") {
        const dest = readDestination(text, closeBracket + 1);
        if (dest) {
          flushBuffer();
          const label = text.slice(i + 1, closeBracket);
          nodes.push({
            type: "link",
            children: parseInlineNodes(label, depth + 1),
            href: dest.url,
            safe: isSafeHref(dest.url),
          });
          i = dest.closeParenIdx + 1;
          continue;
        }
      }
    }

    // Strikethrough ~~text~~
    if (ch === "~" && text[i + 1] === "~" && text[i + 2] && !/\s/.test(text[i + 2])) {
      const closeIdx = text.indexOf("~~", i + 2);
      if (closeIdx > i + 2 && !/\s/.test(text[closeIdx - 1])) {
        flushBuffer();
        nodes.push({ type: "del", children: parseInlineNodes(text.slice(i + 2, closeIdx), depth + 1) });
        i = closeIdx + 2;
        continue;
      }
    }

    // Strong (**text** or __text__)
    if ((ch === "*" && text[i + 1] === "*") || (ch === "_" && text[i + 1] === "_")) {
      const marker = ch + ch;
      if (text[i + 2] && !/\s/.test(text[i + 2])) {
        const closeIdx = text.indexOf(marker, i + 2);
        if (closeIdx > i + 2 && !/\s/.test(text[closeIdx - 1])) {
          flushBuffer();
          nodes.push({ type: "strong", children: parseInlineNodes(text.slice(i + 2, closeIdx), depth + 1) });
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // Emphasis (*text* or _text_)
    if (ch === "*" || ch === "_") {
      const validUnderscoreStart = ch === "*" || !isWordChar(text[i - 1]);
      if (validUnderscoreStart && text[i + 1] && text[i + 1] !== ch && !/\s/.test(text[i + 1])) {
        let j = i + 1;
        let closeIdx = -1;
        while (j < text.length) {
          if (text[j] === "\\" && j + 1 < text.length) {
            j += 2;
            continue;
          }
          if (text[j] === ch && text[j + 1] !== ch && text[j - 1] !== ch) {
            const validUnderscoreEnd = ch === "*" || !isWordChar(text[j + 1]);
            if (!/\s/.test(text[j - 1]) && validUnderscoreEnd) {
              closeIdx = j;
              break;
            }
          }
          j++;
        }
        if (closeIdx !== -1) {
          flushBuffer();
          nodes.push({ type: "em", children: parseInlineNodes(text.slice(i + 1, closeIdx), depth + 1) });
          i = closeIdx + 1;
          continue;
        }
      }
    }

    buffer += ch;
    i++;
  }

  flushBuffer();
  return nodes;
}

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING_RE = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*$/;
const HR_RE = /^ {0,3}(?:([-*_])\s*){3,}$/;
const QUOTE_RE = /^ {0,3}> ?(.*)$/;
const UL_ITEM_RE = /^ {0,3}[-*+]\s+(.*)$/;
const OL_ITEM_RE = /^ {0,3}(\d{1,9})[.)]\s+(.*)$/;
const TASK_PREFIX_RE = /^\[([ xX])\]\s+(.*)$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = "";
  let inCode = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "\\" && trimmed[i + 1] === "|") {
      current += "|";
      i++;
      continue;
    }
    if (ch === "`") inCode = !inCode;
    if (ch === "|" && !inCode) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseTableAlignments(sepLine: string): TableAlignment[] {
  return splitTableRow(sepLine).map((cell) => {
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    if (left) return "left";
    return null;
  });
}

function parseFrontmatterEntries(rawBody: string): { key: string; value: string }[] {
  const entries: { key: string; value: string }[] = [];
  for (const line of rawBody.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = /^([^:#][^:]*?)\s*:\s*(.*)$/.exec(trimmed);
    if (match) {
      entries.push({ key: match[1].trim(), value: match[2].trim().replace(/^["']|["']$/g, "") });
    }
  }
  return entries;
}

function isBlockStarter(lines: string[], index: number): boolean {
  const line = lines[index];
  if (!line.trim()) return true;
  if (FENCE_OPEN_RE.test(line)) return true;
  if (HEADING_RE.test(line)) return true;
  if (HR_RE.test(line)) return true;
  if (QUOTE_RE.test(line)) return true;
  if (UL_ITEM_RE.test(line) || OL_ITEM_RE.test(line)) return true;
  if (/^ {0,3}\$\$/.test(line)) return true;
  if (
    index + 1 < lines.length &&
    line.includes("|") &&
    TABLE_SEP_RE.test(lines[index + 1]) &&
    splitTableRow(line).length === splitTableRow(lines[index + 1]).length
  ) {
    return true;
  }
  return false;
}

/**
 * Parse a Markdown string into structural blocks suitable for XSS-safe React rendering.
 */
export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  return parseBlocks(markdown, 0, { tableCellsRemaining: MAX_PREVIEW_TABLE_CELLS });
}

function parseBlocks(markdown: string, depth: number, budget: PreviewBudget): MarkdownBlock[] {
  if (!markdown.trim()) return [];

  const normalized = markdown.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  // Frontmatter (only at document root)
  if (depth === 0 && lines[0]?.trim() === "---") {
    let endIdx = -1;
    for (let j = 1; j < lines.length; j++) {
      if (lines[j].trim() === "---") {
        endIdx = j;
        break;
      }
    }
    if (endIdx !== -1) {
      const bodyLines = lines.slice(1, endIdx);
      const firstNonEmpty = (bodyLines.find((l) => l.trim() !== "") ?? "").trim();
      if (/^["'\w-]+\s*:|^#/.test(firstNonEmpty)) {
        const raw = bodyLines.join("\n");
        blocks.push({
          type: "frontmatter",
          entries: parseFrontmatterEntries(raw),
          raw,
        });
        i = endIdx + 1;
      }
    }
  }

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = FENCE_OPEN_RE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const info = fenceMatch[2].trim();
      if (marker[0] === "`" && info.includes("`")) {
        // Not a valid info string for backtick fence; fall through to paragraph
      } else {
        const closeRe = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`);
        let end = i + 1;
        while (end < lines.length && !closeRe.test(lines[end])) end++;
        const content = lines.slice(i + 1, end).join("\n");
        blocks.push({
          type: "code",
          language: info.split(/\s+/)[0] || "",
          content,
        });
        i = end < lines.length ? end + 1 : end;
        continue;
      }
    }

    // Display math block $$...$$
    const mathTrimmed = line.trim();
    if (mathTrimmed.startsWith("$$")) {
      if (mathTrimmed.length > 4 && mathTrimmed.endsWith("$$")) {
        blocks.push({ type: "math", content: mathTrimmed.slice(2, -2).trim() });
        i++;
        continue;
      }
      if (mathTrimmed === "$$") {
        let end = i + 1;
        while (end < lines.length && lines[end].trim() !== "$$") end++;
        if (end < lines.length) {
          blocks.push({ type: "math", content: lines.slice(i + 1, end).join("\n").trim() });
          i = end + 1;
          continue;
        }
      }
    }

    // Horizontal rule (check before list since `---` or `* * *` could overlap)
    if (HR_RE.test(line)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    // Heading
    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      const rawText = (headingMatch[2] ?? "").replace(/\s+#+\s*$/, "");
      blocks.push({ type: "heading", level, children: parseInlineNodes(rawText) });
      i++;
      continue;
    }

    // Blockquote
    if (QUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const qm = QUOTE_RE.exec(lines[i]);
        if (!qm) break;
        quoteLines.push(qm[1]);
        i++;
      }
      if (depth < MAX_QUOTE_DEPTH) {
        blocks.push({ type: "blockquote", blocks: parseBlocks(quoteLines.join("\n"), depth + 1, budget) });
      } else {
        blocks.push({ type: "paragraph", children: parseInlineNodes(quoteLines.join(" ")) });
      }
      continue;
    }

    // GFM Table
    if (
      i + 1 < lines.length &&
      line.includes("|") &&
      TABLE_SEP_RE.test(lines[i + 1])
    ) {
      const headerCells = splitTableRow(line);
      const alignments = parseTableAlignments(lines[i + 1]);
      if (headerCells.length === alignments.length && headerCells.length > 0) {
        const bodyStart = i + 2;
        let tableEnd = bodyStart;
        while (tableEnd < lines.length && lines[tableEnd].trim() && lines[tableEnd].includes("|") && !FENCE_OPEN_RE.test(lines[tableEnd])) {
          tableEnd++;
        }

        const columns = headerCells.length;
        const rowsThatFit = Math.floor(budget.tableCellsRemaining / columns);
        let plainStart = i;
        if (rowsThatFit > 0) {
          // The header consumes one row of the shared preview budget.
          const renderedEnd = Math.min(tableEnd, bodyStart + rowsThatFit - 1);
          const rows = lines.slice(bodyStart, renderedEnd).map((row) => {
            const cells = splitTableRow(row);
            return Array.from({ length: columns }, (_, index) => parseInlineNodes(cells[index] ?? ""));
          });
          budget.tableCellsRemaining -= columns * (rows.length + 1);
          blocks.push({
            type: "table",
            headers: headerCells.map((cell) => parseInlineNodes(cell)),
            alignments,
            rows,
          });
          plainStart = renderedEnd;
        }
        if (plainStart < tableEnd) {
          blocks.push({ type: "plain", content: lines.slice(plainStart, tableEnd).join("\n") });
        }
        i = tableEnd;
        continue;
      }
    }

    // Lists (unordered or ordered)
    const ulMatch = UL_ITEM_RE.exec(line);
    const olMatch = !ulMatch ? OL_ITEM_RE.exec(line) : null;
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const start = olMatch ? Number(olMatch[1]) : 1;
      const items: ListItemNode[] = [];

      while (i < lines.length) {
        const m = ordered ? OL_ITEM_RE.exec(lines[i]) : UL_ITEM_RE.exec(lines[i]);
        if (!m) break;
        let itemText = ordered ? m[2] : m[1];
        i++;

        // Collect soft-wrapped continuation lines
        while (
          i < lines.length &&
          lines[i].trim() !== "" &&
          !isBlockStarter(lines, i)
        ) {
          itemText += ` ${lines[i].trim()}`;
          i++;
        }

        let checked: boolean | null = null;
        if (!ordered) {
          const taskMatch = TASK_PREFIX_RE.exec(itemText);
          if (taskMatch) {
            checked = taskMatch[1].toLowerCase() === "x";
            itemText = taskMatch[2];
          }
        }
        items.push({ checked, children: parseInlineNodes(itemText) });
      }

      blocks.push({ type: "list", ordered, start, items });
      continue;
    }

    // Paragraph
    const paraLines: string[] = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() !== "" && !isBlockStarter(lines, i)) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push({ type: "paragraph", children: parseInlineNodes(paraLines.join("\n")) });
  }

  return blocks;
}
