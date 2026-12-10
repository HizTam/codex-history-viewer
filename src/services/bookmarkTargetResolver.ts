import type { SessionSummary } from "../sessions/sessionTypes";
import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { resolveCodexLogicalHistoryPlan } from "../sessions/codexHistoryBase";
import { buildChatSessionModel } from "../chat/chatModelBuilder";
import type { ChatTimelineItem } from "../chat/chatTypes";
import { buildBookmarkKey, buildBookmarkKeyFromTargetFingerprint, type BookmarkTarget, type BookmarkTargetKind } from "./bookmarkStore";
import { collectTimelineBookmarkPositions, getClaudeBookmarkMatchKey, getClaudeNoticeBookmarkReadState,
  getTimelineBookmarkCompatibility, getTimelineBookmarkIndexOffset, getVoiceBookmarkCompatibility } from "./bookmarkIdentity";
import { t } from "../i18n";
import { getAntigravityTargetFingerprint } from "../antigravity/antigravityIdentity";
import { antigravityReader } from "../antigravity/antigravityReader";
import { projectAntigravityChat } from "../antigravity/antigravityChatModel";

// Presentation-only cards must not shift the fallback identities of existing bookmark targets.
export function createTimelineBookmarkTargetBuilder(
  sessionFsPath: string,
  sessionCacheKey: string,
  items: readonly ChatTimelineItem[],
): (item: ChatTimelineItem) => BookmarkTarget | null {
  const { indexes, scope } = collectTimelineBookmarkPositions(items);
  return (item) => {
    const itemIndex = indexes.get(item) ?? 0;
    const offset = getTimelineBookmarkIndexOffset(item);
    // Apply the offset only to the fallback identity, preserving titles and enumeration.
    const fallbackItemIndex = offset <= Number.MAX_SAFE_INTEGER - itemIndex ? itemIndex + offset : itemIndex;
    const compatibility = getTimelineBookmarkCompatibility(item);
    if (compatibility?.kind === "unavailable") return null;
    return buildTimelineBookmarkTarget(sessionFsPath, sessionCacheKey, item, itemIndex,
      compatibility?.kind === "legacy" ? compatibility.index : fallbackItemIndex,
      compatibility?.kind === "legacy" ? compatibility.scope : scope,
      compatibility?.kind === "separate");
  };
}

export interface SessionBookmarkTargetScan {
  targets: BookmarkTarget[];
  stable: boolean;
}

export function buildTimelineBookmarkTarget(
  sessionFsPath: string,
  sessionCacheKey: string,
  item: ChatTimelineItem,
  itemIndex: number,
  fallbackItemIndex: number = itemIndex,
  fallbackScope?: string,
  separateKey = false,
): BookmarkTarget | null {
  if (!item || typeof item !== "object") return null;
  // Timing-only thinking must not create invisible bookmark targets.
  if ((item.type === "claudeProgress" || item.type === "antigravityProgress") && item.kind === "thinking" && !item.body.trim()) return null;
  if (item.type === "antigravityProgress" && item.kind === "subagentLaunches" && !getAntigravityTargetFingerprint(item)) return null;
  const kind = getBookmarkTargetKind(item);
  if (!kind) return null;
  const legacyTimestamp = item.type === "claudeVoiceCall" && item.messageIndex !== undefined
    ? getVoiceBookmarkCompatibility(item)?.legacyTimestampIso : undefined;
  const timestampIso = legacyTimestamp ?? (typeof item.timestampIso === "string" ? item.timestampIso.trim() : "");
  const rawMessageIndex = "messageIndex" in item ? item.messageIndex : undefined;
  const messageIndex =
    typeof rawMessageIndex === "number" && Number.isFinite(rawMessageIndex)
      ? Math.max(0, Math.floor(rawMessageIndex))
      : undefined;
  const fallbackId = getBookmarkFallbackId(item, fallbackItemIndex, fallbackScope);
  const groupId = getBookmarkGroupId(item);
  const native = getAntigravityTargetFingerprint(item);
  const key = native ? buildBookmarkKeyFromTargetFingerprint(sessionCacheKey, native.kind, native.targetHash)
    : separateKey ? buildBookmarkKeyFromTargetFingerprint(sessionCacheKey, kind,
      createHash("sha256").update(JSON.stringify([kind, groupId, messageIndex, timestampIso, fallbackId]), "utf8").digest("hex"))
    : buildBookmarkKey({ sessionCacheKey, kind, groupId, messageIndex, timestampIso, fallbackId });
  if (!key) return null;
  return {
    key,
    sessionFsPath,
    sessionCacheKey,
    kind,
    ...(groupId ? { groupId } : {}),
    title: getBookmarkTitle(item, itemIndex),
    ...(messageIndex !== undefined ? { messageIndex } : {}),
    ...(timestampIso ? { timestampIso } : {}),
  };
}

export async function scanSessionBookmarkTargets(
  session: SessionSummary,
  sessionInventory?: readonly SessionSummary[],
): Promise<SessionBookmarkTargetScan> {
  if (session.source === "antigravity") {
    try {
      const data = await antigravityReader.readSession(session.fsPath);
      const { model } = projectAntigravityChat(data, session.fsPath, session.storage.rootPath, { includeDetails: false });
      const verified = await antigravityReader.readSession(session.fsPath);
      if (data.digest !== verified.digest) return { targets: [], stable: false };
      return { targets: model.items.map(createTimelineBookmarkTargetBuilder(session.fsPath, session.cacheKey, model.items)).filter((value): value is BookmarkTarget => value !== null), stable: true };
    } catch { return { targets: [], stable: false }; }
  }
  try {
    const before = await stat(session.fsPath);
    const historyPlan = session.source === "codex" && session.meta.codexHistoryBase && sessionInventory
      ? await resolveCodexLogicalHistoryPlan(session.fsPath, sessionInventory)
      : undefined;
    const options = {
      includeDetails: false,
      sessionInventory,
      historyPlan,
      claudeSessionsRoot: session.source === "claude" ? session.storage.rootPath : undefined,
    };
    const model = await buildChatSessionModel(session.fsPath, options);
    const readState = getClaudeNoticeBookmarkReadState(model);
    if (readState === "unavailable") return { targets: [], stable: false };
    let groupedItems: readonly ChatTimelineItem[] | undefined;
    // Basic and Live use the same patch grouping; a backup can contain either layout.
    if (readState === "stable") {
      const grouped = await buildChatSessionModel(session.fsPath, { ...options, turnTimelineMode: "basic" });
      if (getClaudeNoticeBookmarkReadState(grouped) !== "stable") return { targets: [], stable: false };
      groupedItems = grouped.items;
    }
    const after = await stat(session.fsPath);
    if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size ||
      before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) {
      return { targets: [], stable: false };
    }
    if (historyPlan && sessionInventory) {
      const currentPlan = await resolveCodexLogicalHistoryPlan(session.fsPath, sessionInventory);
      if (currentPlan.signature !== historyPlan.signature) {
        return { targets: [], stable: false };
      }
    }
    const targets = groupedItems
      ? reconcileClaudeBookmarkTargets(session, model.items, groupedItems)
      : model.items
        .map(createTimelineBookmarkTargetBuilder(session.fsPath, session.cacheKey, model.items))
        .filter((target): target is BookmarkTarget => target !== null);
    return { targets, stable: true };
  } catch {
    return { targets: [], stable: false };
  }
}

function reconcileClaudeBookmarkTargets(
  session: SessionSummary,
  standalone: readonly ChatTimelineItem[],
  grouped: readonly ChatTimelineItem[],
): BookmarkTarget[] {
  const mark = (target: BookmarkTarget, item: ChatTimelineItem): string => {
    const identity = item.type === "patchGroup" && target.groupId && getTimelineBookmarkCompatibility(item)?.kind !== "separate"
      ? target.groupId : getClaudeBookmarkMatchKey(item);
    return JSON.stringify([target.key, identity]);
  };
  const targets: BookmarkTarget[] = [];
  const seen = new Map<string, number>();
  const standaloneTarget = createTimelineBookmarkTargetBuilder(session.fsPath, session.cacheKey, standalone);
  for (const item of standalone) {
    const target = standaloneTarget(item);
    if (!target) continue;
    targets.push(target);
    const entry = mark(target, item);
    seen.set(entry, (seen.get(entry) ?? 0) + 1);
  }
  const groupedTarget = createTimelineBookmarkTargetBuilder(session.fsPath, session.cacheKey, grouped);
  for (const item of grouped) {
    const target = groupedTarget(item);
    if (!target) continue;
    const entry = mark(target, item);
    const remaining = seen.get(entry) ?? 0;
    // Duplicates within either layout still make a backup fingerprint ambiguous.
    if (remaining > 0) seen.set(entry, remaining - 1);
    else targets.push(target);
  }
  return targets;
}

function getBookmarkTargetKind(item: ChatTimelineItem): BookmarkTargetKind | "" {
  if (item.type === "claudeVoiceCall") return item.messageIndex !== undefined ? "message" : "note";
  if (item.type === "antigravityProgress") return "note";
  if (item.type === "claudeQueuedInput") return "note";
  if (item.type === "claudeProgress") return "note";
  if (item.type === "message") return "message";
  if (item.type === "patchGroup") return "patchGroup";
  if (item.type === "tool") return "tool";
  if (item.type === "usage") return "usage";
  if (item.type === "environment") return "environment";
  if (item.type === "note" && !item.claudeNotice) return "note";
  return "";
}

function getBookmarkFallbackId(item: ChatTimelineItem, itemIndex: number, fallbackScope?: string): string {
  const prefix = fallbackScope ? `${fallbackScope}:` : "";
  if (item.type === "claudeVoiceCall" && item.messageIndex === undefined) return item.voiceCallId;
  if (item.type === "claudeQueuedInput") return item.inputId;
  if (item.type === "claudeProgress") return item.progressId;
  if (item.type === "patchGroup") {
    const turnId = typeof item.turnId === "string" ? item.turnId.trim() : "";
    if (turnId) return turnId;
  }
  if (item.type === "tool") {
    if (item.advisor) return item.advisor.id;
    const callId = typeof item.callId === "string" ? item.callId.trim() : "";
    if (callId) return callId;
  }
  if (item.type === "note") {
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (title) return `${prefix}${itemIndex}:${title}`;
  }
  return `${prefix}item:${itemIndex}`;
}

function getBookmarkGroupId(item: ChatTimelineItem): string | undefined {
  if (item.type !== "patchGroup") return undefined;
  const explicitGroupId = typeof item.bookmarkGroupId === "string" ? item.bookmarkGroupId.trim() : "";
  if (explicitGroupId) return explicitGroupId;
  const turnId = typeof item.turnId === "string" ? item.turnId.trim() : "";
  return turnId ? `turn:${turnId}` : undefined;
}

function getBookmarkTitle(item: ChatTimelineItem, itemIndex: number): string {
  if (item.type === "claudeVoiceCall") return t("chat.claudeVoiceCall.title");
  if (item.type === "antigravityProgress") return item.kind === "subagentLaunches"
    ? t("chat.antigravityProgress.subagentLaunches", item.launchCount ?? 0) : t(`chat.antigravityProgress.${item.kind}`);
  if (item.type === "claudeQueuedInput") return t("chat.claudeQueuedInput");
  if (item.type === "claudeProgress") return t(`chat.claudeProgress.${item.kind}`);
  if (item.type === "message") {
    const role = item.role === "user" || item.role === "assistant" || item.role === "developer" ? item.role : "message";
    return typeof item.messageIndex === "number" ? `${role} #${item.messageIndex}` : role;
  }
  if (item.type === "patchGroup") return `diff #${itemIndex + 1}`;
  if (item.type === "tool") return item.advisor ? t("chat.claudeAdvisor.title") : item.name || `tool #${itemIndex + 1}`;
  if (item.type === "usage") return `usage #${itemIndex + 1}`;
  if (item.type === "environment") return `environment #${itemIndex + 1}`;
  if (item.type === "note") return item.title || `note #${itemIndex + 1}`;
  return `card #${itemIndex + 1}`;
}
