import { diffArrays } from "diff";

/** Apply recovered lines only where the corresponding source span survived the user's edits. */
export function mergeReviewedMarkdown(base: string, recovered: string, draft: string) {
  return mergeSpans(base, recovered, draft, "\n");
}

function mergeSpans(
  base: string, recovered: string, draft: string, separator: "\n" | "",
): { text: string; conflicts: boolean } {
  if (base === draft) return { text: recovered, conflicts: false };
  if (base === recovered || draft === recovered) return { text: draft, conflicts: false };
  const split = (text: string) => separator ? text.split(separator) : text.match(/[\p{L}\p{M}\p{N}_]+|\s+|./gu) ?? [];
  const before = split(base);
  const after = split(recovered);
  const edited = split(draft);
  const options = { timeout: 150 };
  const changes = diffArrays(before, edited, options);
  if (!changes) return { text: draft, conflicts: true };

  const positions = new Map<number, number>();
  let original = 0;
  let current = 0;
  for (const change of changes) {
    if (change.added) current += change.count;
    else if (change.removed) original += change.count;
    else for (let i = 0; i < change.count; i++) positions.set(original++, current++);
  }

  positions.set(-1, -1);
  positions.set(before.length, edited.length);

  let conflicts = false;
  if (separator && before.length === after.length) {
    const result = edited.slice();
    let start = 0;
    let target = 0;
    for (let end = 0; end <= before.length; end++) {
      const pos = positions.get(end);
      if (pos === undefined) continue;
      // Ignore shifted duplicate matches that also occupy their original slot.
      if (before.length === edited.length && pos !== end &&
          (before[end] === edited[end] || before[pos] === edited[pos])) continue;
      // Between unchanged anchors, only pair lines when the draft hasn't reflowed.
      for (let i = start; i < end; i++) {
        if (before[i] === after[i]) continue;
        if (end - start !== pos - target) {
          conflicts = true;
          continue;
        }
        // Inline code can separate a reviewed segment and a failed segment on one line.
        const index = target + i - start;
        const line = mergeSpans(before[i], after[i], edited[index], "");
        result[index] = line.text;
        conflicts ||= line.conflicts;
      }
      if (end < before.length) result[pos] = after[end];
      start = end + 1;
      target = pos + 1;
    }
    return { text: result.join("\n"), conflicts };
  }

  // A provider may return several physical lines for a recovered Markdown segment.
  const recovery = diffArrays(before, after, options);
  if (!recovery) return { text: draft, conflicts: true };
  const merged: string[] = [];
  let cursor = 0;
  original = 0;
  for (let i = 0; i < recovery.length;) {
    const part = recovery[i];
    if (!part.added && !part.removed) { original += part.count; i++; continue; }
    const start = original;
    let replacement: string[] = [];
    while (i < recovery.length && (recovery[i].added || recovery[i].removed)) {
      const delta = recovery[i++];
      if (delta.removed) original += delta.count;
      else replacement = delta.value;
    }
    const pos = positions.get(start);
    // An insertion needs adjacent anchors. A replacement needs its entire original span.
    let untouched = pos !== undefined;
    if (pos !== undefined) {
      for (let j = Math.min(start, original - 1); j < original; j++) {
        if (positions.get(j) !== pos + j - start) untouched = false;
      }
    }
    if (!untouched || pos === undefined) {
      conflicts = true;
      continue;
    }
    if (pos > cursor) merged.push(edited.slice(cursor, pos).join(separator));
    if (replacement.length) merged.push(replacement.join(separator));
    cursor = pos + original - start;
  }
  if (cursor < edited.length) merged.push(edited.slice(cursor).join(separator));
  return { text: merged.join(separator), conflicts };
}
