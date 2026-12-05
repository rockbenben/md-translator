import { diffArrays } from "diff";

/** Apply recovered lines only where the corresponding source span survived the user's edits. */
export function mergeReviewedMarkdown(base: string, recovered: string, draft: string) {
  if (base === draft) return { text: recovered, conflicts: false };
  if (base === recovered || draft === recovered) return { text: draft, conflicts: false };
  const before = base.split("\n");
  const after = recovered.split("\n");
  const edited = draft.split("\n");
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
  if (before.length === after.length) {
    for (let i = 0; i < before.length; i++) {
      if (before[i] === after[i]) continue;
      const pos = positions.get(i);
      if (pos === undefined) conflicts = true;
      else edited[pos] = after[i];
    }
    return { text: edited.join("\n"), conflicts };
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
    if (pos > cursor) merged.push(edited.slice(cursor, pos).join("\n"));
    if (replacement.length) merged.push(replacement.join("\n"));
    cursor = pos + original - start;
  }
  if (cursor < edited.length) merged.push(edited.slice(cursor).join("\n"));
  return { text: merged.join("\n"), conflicts };
}
