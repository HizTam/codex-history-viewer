import { readCodexFileChangeEvent } from "../sessions/codexFileChangeEvents";
import { createHash } from "node:crypto";
import type { ChatTimelineItem } from "../chat/chatTypes";

const timelineBookmarkIndexOffset = Symbol("timelineBookmarkIndexOffset");
const timelineBookmarkVoiceCompatibility = Symbol("timelineBookmarkVoiceCompatibility");
const timelineBookmarkCompatibility = Symbol("timelineBookmarkCompatibility");
const claudeNoticeBookmarkReadState = Symbol("claudeNoticeBookmarkReadState");
interface VoiceBookmarkCompatibility { readonly legacyItemCount?: 0 | 1; readonly ambiguousScope?: string; readonly legacyTimestampIso?: string }
type VoiceBookmarkMetadata = { [timelineBookmarkVoiceCompatibility]?: VoiceBookmarkCompatibility };
type TimelineBookmarkIndexOffsetMetadata = { [timelineBookmarkIndexOffset]?: unknown };
type BookmarkCompatibility =
  | { readonly kind: "legacy"; readonly index: number; readonly scope?: string }
  | { readonly kind: "separate" | "unavailable" };
type BookmarkCompatibilityMetadata = { [timelineBookmarkCompatibility]?: BookmarkCompatibility };
type ClaudeNoticeBookmarkReadState = "stable" | "unavailable";
type ClaudeNoticeBookmarkReadMetadata = { [claudeNoticeBookmarkReadState]?: ClaudeNoticeBookmarkReadState };

export interface ClaudeNoticeBookmarkBoundary {
  readonly firstAffectedMessage: number;
  readonly earlierItems?: ReadonlySet<ChatTimelineItem>;
}

export function setClaudeNoticeBookmarkReadState(model: object, state: ClaudeNoticeBookmarkReadState): void {
  Object.defineProperty(model, claudeNoticeBookmarkReadState, { value: state });
}

export function getClaudeNoticeBookmarkReadState(model: object): ClaudeNoticeBookmarkReadState | undefined {
  return (model as ClaudeNoticeBookmarkReadMetadata)[claudeNoticeBookmarkReadState];
}

// Enumerable symbols survive host projections but are excluded from Webview structured serialization.
export function setVoiceBookmarkCompatibility(item: object, metadata: VoiceBookmarkCompatibility): void {
  if (metadata.legacyItemCount !== undefined && metadata.legacyItemCount !== 0 && metadata.legacyItemCount !== 1 ||
      metadata.ambiguousScope !== undefined && !/^cv-[a-f0-9]{32}$/u.test(metadata.ambiguousScope) ||
      metadata.legacyTimestampIso !== undefined && typeof metadata.legacyTimestampIso !== "string") throw new TypeError("Invalid voice bookmark compatibility.");
  Object.defineProperty(item, timelineBookmarkVoiceCompatibility, { value: Object.freeze({ ...metadata }), enumerable: true, configurable: true });
}

export function getVoiceBookmarkCompatibility(item: object): VoiceBookmarkCompatibility | undefined {
  return (item as VoiceBookmarkMetadata)[timelineBookmarkVoiceCompatibility];
}

// Keep removed-card offsets in memory and preserve them through ordinary object spreads.
export function setTimelineBookmarkIndexOffset(item: object, offset: number): void {
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new RangeError("Timeline bookmark index offset must be a non-negative safe integer.");
  }
  Object.defineProperty(item, timelineBookmarkIndexOffset, {
    value: offset,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

export function getTimelineBookmarkIndexOffset(item: object): number {
  if (!item || typeof item !== "object") return 0;
  const offset = (item as TimelineBookmarkIndexOffsetMetadata)[timelineBookmarkIndexOffset];
  return typeof offset === "number" && Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
}

export function copyTimelineBookmarkIdentity<T extends object>(source: object, target: T): T {
  const offset = getTimelineBookmarkIndexOffset(source);
  if (offset > 0) setTimelineBookmarkIndexOffset(target, offset);
  const compatibility = getTimelineBookmarkCompatibility(source);
  if (compatibility) setTimelineBookmarkCompatibility(target, compatibility);
  return target;
}

export function getTimelineBookmarkCompatibility(item: object): BookmarkCompatibility | undefined {
  return (item as BookmarkCompatibilityMetadata)[timelineBookmarkCompatibility];
}

function setTimelineBookmarkCompatibility(item: object, compatibility: BookmarkCompatibility): void {
  Object.defineProperty(item, timelineBookmarkCompatibility, { value: compatibility, enumerable: true, configurable: true });
}

export function collectTimelineBookmarkPositions(items: readonly ChatTimelineItem[]) {
  const messagesByIndex = new Map<number, ChatTimelineItem>();
  if (items.some(item => item.type === "claudeProgress" || (item.type === "tool" && item.advisor))) {
    for (const item of items) {
      if (item.type === "message" && item.role === "assistant" && item.messageIndex !== undefined) messagesByIndex.set(item.messageIndex, item);
    }
  }
  const indexes = new Map<ChatTimelineItem, number>();
  const scope = items.map(getVoiceBookmarkCompatibility).find(value => value?.ambiguousScope)?.ambiguousScope;
  let index = 0;
  const remember = (item: ChatTimelineItem): void => {
    if (!indexes.has(item)) indexes.set(item, index++);
  };
  // Legacy Claude records placed merged text before their tools.
  for (const item of items) {
    if (item.type === "claudeVoiceCall") {
      indexes.set(item, index);
      index += getVoiceBookmarkCompatibility(item)?.legacyItemCount ?? 0;
      continue;
    }
    if (item.type === "claudeProgress" || item.type === "claudeQueuedInput" ||
      (item.type === "tool" && item.advisor) || (item.type === "taskNotification" && item.notificationId) ||
      (item.type === "note" && item.claudeNotice)) continue;
    const message = "messageIndex" in item && item.messageIndex !== undefined ? messagesByIndex.get(item.messageIndex) : undefined;
    if (message) remember(message);
    remember(item);
  }
  return { indexes, scope };
}

// The prior projection is used only to attest identities; its cards never leave the host.
export function applyClaudeNoticeBookmarkCompatibility(
  items: readonly ChatTimelineItem[],
  legacyItems?: readonly ChatTimelineItem[],
  boundary?: ClaudeNoticeBookmarkBoundary,
): void {
  if (!legacyItems) {
    for (const item of items) setTimelineBookmarkCompatibility(item, { kind: "unavailable" });
    return;
  }
  const legacy = collectTimelineBookmarkPositions(legacyItems);
  const legacyByKey = new Map<string, ChatTimelineItem | undefined>();
  for (const item of legacyItems) {
    const key = getClaudeBookmarkMatchKey(item);
    if (key) legacyByKey.set(key, legacyByKey.has(key) ? undefined : item);
  }
  const keys = items.map(getClaudeBookmarkMatchKey);
  const currentCounts = new Map<string, number>();
  for (const key of keys) if (key) currentCounts.set(key, (currentCounts.get(key) ?? 0) + 1);
  for (const [index, item] of items.entries()) {
    const key = keys[index];
    if (!key) continue;
    const prior = currentCounts.get(key) === 1 ? legacyByKey.get(key) : undefined;
    const ambiguous = boundary && !canKeepEarlierClaudeBookmark(item, boundary);
    if (!prior || ambiguous) {
      setTimelineBookmarkCompatibility(item, { kind: "separate" });
      continue;
    }
    const position = legacy.indexes.get(prior) ?? 0;
    const offset = getTimelineBookmarkIndexOffset(prior);
    setTimelineBookmarkCompatibility(item, {
      kind: "legacy",
      index: offset <= Number.MAX_SAFE_INTEGER - position ? position + offset : position,
      ...(legacy.scope ? { scope: legacy.scope } : {}),
    });
  }
}

function canKeepEarlierClaudeBookmark(item: ChatTimelineItem, boundary: ClaudeNoticeBookmarkBoundary): boolean {
  if (item.type === "message") return item.messageIndex !== undefined && item.messageIndex < boundary.firstAffectedMessage;
  return boundary.earlierItems?.has(item) === true;
}

export function getClaudeBookmarkMatchKey(item: ChatTimelineItem): string | undefined {
  const position = ["messageIndex" in item ? item.messageIndex : undefined, item.timestampIso];
  const digest = (identity: unknown): string =>
    createHash("sha256").update(JSON.stringify([item.type, position, identity]), "utf8").digest("hex");
  switch (item.type) {
    case "message": return digest([item.role, item.claudeMessageUuid, item.text, item.attachments]);
    case "claudeProgress": return digest(item.progressId);
    case "claudeQueuedInput": return digest(item.inputId);
    case "claudeVoiceCall": return digest(item.voiceCallId);
    case "tool": return digest([item.callId, item.name, item.advisor?.id, item.argumentsText, item.outputText, item.presentation]);
    case "usage": return digest([item.model, item.usage, item.totalUsage, item.stopReason]);
    case "environment": return digest([item.cwd, item.gitBranch, item.gitCommit, item.gitDirty]);
    case "patchGroup": return digest([item.bookmarkGroupId, item.entryCount, item.incomplete, item.entries]);
    case "note": return item.claudeNotice ? undefined : digest([item.title, item.text]);
    default: return undefined;
  }
}

// Builds stable cross-view IDs for bookmark targets that originate from JSONL records.
export function buildCodexPatchBookmarkGroupId(obj: unknown, fallbackIndex?: number): string {
  const event = readCodexFileChangeEvent(obj);
  const turnId = event?.turnId;
  if (turnId) return `turn:${turnId}`;

  const callId = event?.operationId;
  if (callId) return `call:${callId}`;

  const timestampIso = event?.timestampIso;
  if (timestampIso) return `ts:${timestampIso}`;

  const index = normalizePositiveIndex(fallbackIndex);
  return index > 0 ? `line:${index}` : "patch";
}

export function resolveClaudeToolCallId(callId: unknown, lineIndex: number, toolCallIndex: number): string {
  const normalized = readTrimmedString(callId);
  if (normalized) return normalized;
  return `fallback:line:${normalizeNonNegativeIndex(lineIndex)}:tool:${normalizeNonNegativeIndex(toolCallIndex)}`;
}

export function buildClaudePatchBookmarkGroupId(
  callId: unknown,
  lineIndex: number,
  toolCallIndex: number,
  messageIndex: number,
): string {
  return `claude:${resolveClaudeToolCallId(callId, lineIndex, toolCallIndex)}:${normalizeNonNegativeIndex(messageIndex)}`;
}

function readTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizePositiveIndex(value: unknown): number {
  const index = normalizeNonNegativeIndex(value);
  return index > 0 ? index : 0;
}

function normalizeNonNegativeIndex(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}
