import { filterMarkdownLines, PLACEHOLDER_REPLACE_REGEX } from "@/app/lib/translation/formats/markdown";
import { splitTextIntoLines } from "@/app/utils/textUtils";

export function run({ source, options }: { source: string; options: Parameters<typeof filterMarkdownLines>[1] }) {
  const { contentLines } = filterMarkdownLines(splitTextIntoLines(source), options);
  const tagged = contentLines.join("\n");
  return { tagged, extracted: tagged.replace(PLACEHOLDER_REPLACE_REGEX, "").replace(/\*\*(.*?)\*\*/g, "$1") };
}
