import { splitTextIntoLines } from "@/app/utils/textUtils";
import { filterMarkdownLines, splitMarkdownSegments, type MarkdownOptions } from "@/app/lib/translation/formats/markdown";

export interface MarkdownInspection {
  /** Number of segments (structured mode) or non-empty lines (raw mode) to translate */
  translatableCount: number;
  countKind: "segments" | "lines";
  frontmatterCount: number;
  multilineCodeCount: number;
  inlineCodeCount: number;
  latexCount: number;
  linkCount: number;
}

const ALL_PROTECTED_OPTIONS: MarkdownOptions = {
  translateFrontmatter: false,
  translateMultilineCode: false,
  translateLatex: false,
  translateLinkText: false,
};

/**
 * Inspect Markdown source to surface detected structure counts and the live
 * translatable workload. Uses a canonical all-protected scan for element counts
 * so structure badges remain accurate even when translation of an element is enabled.
 */
export function inspectMarkdownSource(
  sourceText: string,
  mdOptions: MarkdownOptions,
  effectiveRawMode: boolean,
): MarkdownInspection | null {
  if (!sourceText.trim()) return null;

  const lines = splitTextIntoLines(sourceText);
  const scan = filterMarkdownLines(lines, ALL_PROTECTED_OPTIONS);

  const frontmatterCount = Object.keys(scan.frontmatterPlaceholders).length;

  let multilineCodeCount = 0;
  let inlineCodeCount = 0;
  for (const key of Object.keys(scan.codePlaceholders)) {
    if (key.startsWith("<<<MULTILINE_CODE_")) multilineCodeCount++;
    else if (key.startsWith("<<<CODE_")) inlineCodeCount++;
  }

  const latexCount =
    Object.keys(scan.latexBlockPlaceholders).length +
    Object.keys(scan.latexInlinePlaceholders).length;

  let linkCount = 0;
  for (const [key, value] of Object.entries(scan.linkPlaceholders)) {
    if (
      key.startsWith("<<<LINK_") &&
      !key.startsWith("<<<LINK_PRE_") &&
      !key.startsWith("<<<LINK_SUF_") &&
      !value.startsWith("![")
    ) {
      linkCount++;
    }
  }

  let translatableCount = 0;
  let countKind: "segments" | "lines" = "segments";

  if (effectiveRawMode) {
    countKind = "lines";
    translatableCount = lines.filter((line) => line.trim().length > 0).length;
  } else {
    const allProtected =
      !mdOptions.translateFrontmatter &&
      !mdOptions.translateMultilineCode &&
      !mdOptions.translateLatex &&
      !mdOptions.translateLinkText;
    const active = allProtected ? scan : filterMarkdownLines(lines, mdOptions);
    translatableCount = splitMarkdownSegments(active.contentLines, active.sourceLineNumbers).textsToTranslate.length;
  }

  return {
    translatableCount,
    countKind,
    frontmatterCount,
    multilineCodeCount,
    inlineCodeCount,
    latexCount,
    linkCount,
  };
}
