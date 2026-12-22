import { inspectMarkdownSource } from "./markdownInspector";

export function run({ source, options, raw }: { source: string; options: Parameters<typeof inspectMarkdownSource>[1]; raw: boolean }) {
  return source ? inspectMarkdownSource(source, options, raw) : null;
}
