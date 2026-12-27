export interface SessionAnnotationContent {
  readonly tags: readonly string[];
  readonly note: string;
}

export function normalizeTagKey(value: string): string {
  return String(value ?? "").trim().toLowerCase();
}

// Keep automatic inheritance and user edits subject to the same tag rules.
export function normalizeSessionAnnotationTags(values: readonly unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const tag = String(raw ?? "").trim();
    if (!tag) continue;
    const key = normalizeTagKey(tag);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 12) break;
  }
  return out;
}

// Compare normalized content without treating timestamps or paths as edits.
export function isSameSessionAnnotationContent(
  current: SessionAnnotationContent | null | undefined,
  nextTags: readonly string[],
  nextNote: string,
): boolean {
  if (!current) return nextTags.length === 0 && nextNote.length === 0;
  return current.note === nextNote && current.tags.length === nextTags.length &&
    current.tags.every((tag, index) => normalizeTagKey(tag) === normalizeTagKey(nextTags[index]!));
}

export function mergeMovedSessionAnnotations(
  source: SessionAnnotationContent | null,
  destination: SessionAnnotationContent | null,
): SessionAnnotationContent | null {
  if (!destination) return source;
  if (!source) return destination;
  return { tags: normalizeSessionAnnotationTags([...destination.tags, ...source.tags]), note: destination.note };
}
