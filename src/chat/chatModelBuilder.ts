import { resolveClaudeAgentHistory } from "../sessions/claudeAgentHistory";
import { readClaudeMessageUuid } from "../services/claudeNativeBookmarkReader";
import { isClaudeInternalUserRecord, isClaudeTaskNotificationRecord, projectClaudeTaskNotification } from "./claudeTaskNotification";
import { isClaudeVoiceCallRecord, projectClaudeVoiceCall, readClaudeVoiceCallLegacyPresentation } from "./claudeVoiceCall";
import { applyClaudeNoticeBookmarkCompatibility, getVoiceBookmarkCompatibility, setClaudeNoticeBookmarkReadState,
  setVoiceBookmarkCompatibility, type ClaudeNoticeBookmarkBoundary } from "../services/bookmarkIdentity";
import type { ChatClaudeVoiceCallItem } from "./chatTypes";
import { extractClaudeSystemReminder } from "./claudeSystemReminder";
import { extractClaudeProgress } from "./claudeProgress";
import { hashCodexAnswerText, readCodexAnswerRestriction } from "../sessions/codexAnswerVisibility";
import { isClaudeAdvisorBlock, readClaudeAdvisorEvents } from "./claudeAdvisor";
import { isClaudeTranscriptNoticeRecord, readClaudeTranscriptNotice } from "./claudeTranscriptNotice";
import { ClaudeQueuedInputTracker } from "./claudeQueuedInput";
import { ClaudeQueuedTaskNotificationTracker } from "./claudeQueuedTaskNotification";
import * as path from "node:path";
import { stat } from "node:fs/promises";
import { extractClaudeTerminalOutput } from "./claudeTerminalOutput";
import type {
  ChatAttachment,
  ChatCreditBalance,
  ChatEnvironmentItem,
  ChatMessageItem,
  ChatMemoryCitation,
  ChatNoteItem,
  ChatPatchChangeType,
  ChatPatchEntry,
  ChatPatchGroupItem,
  ChatProtocolContextItem,
  ChatPatchHunk,
  ChatRateLimit,
  ChatRateLimitInvalidField,
  ChatRateLimits,
  ChatPatchRow,
  ChatRole,
  ChatSessionMeta,
  ChatSessionModel,
  ChatSystemEventItem,
  ChatTimelineItem,
  ChatTokenUsage,
  ChatToolExecution,
  ChatToolItem,
  ChatTurnStatus,
  ChatTurnSummary,
  ChatUsageItem,
} from "./chatTypes";
import type { ChatTurnTimelineMode, ImagesConfig } from "../settings";
import { tryReadSessionMeta } from "../sessions/sessionSummary";
import {
  isBoilerplateUserMessageText,
  isCodexEnvironmentContextText,
} from "../utils/textUtils";
import { buildToolPresentation } from "../tools/toolSemantics";
import { extractClaudeCompactUserText, isClaudeCompactSummaryRecord, isClaudeHumanTurnStart } from "./claudeCompactSummary";
import { buildClaudeSentFiles, updateClaudeSentFilesResult } from "./claudeSentFiles";
import {
  assignAttachmentIds,
  detectClaudeMaterializedMessageRole,
  extractClaudeLocalCommandOutputContent,
  extractClaudeMessageContent,
  extractClaudeRequestInterruptionContent,
  extractCodexCompactUserText,
  extractCodexMessageContent,
  extractCodexProtocolContextText,
  extractCodexSessionStartContextText,
  hasSuppressedInputAudioImageCandidate,
  isClaudeRequestReplayMetadataRecord,
  isCodexTurnAbortedContent,
  selectClaudeControlContent,
} from "./chatAttachments";
import { createClaudePastedPromptResolver, type ClaudePastedPromptResolver } from "./claudePastedPrompt";
import {
  extractClaudeCrossSessionMessage,
  isClaudeCrossSessionInboundRecord,
  projectClaudeCrossSessionBody,
} from "./claudeCrossSessionMessage";
import { normalizeMemoryCitationPayload, splitTrailingMemoryCitationBlock } from "./memoryCitation";
import {
  extractCodexToolOutput,
  extractCodexToolOutputText,
  projectCodexStandaloneResponseItem,
} from "./codexResponseItems";
import {
  buildClaudePatchBookmarkGroupId,
  buildCodexPatchBookmarkGroupId,
  setTimelineBookmarkIndexOffset,
  resolveClaudeToolCallId,
} from "../services/bookmarkIdentity";
import {
  createChatSourceActivityEvidence,
  observeChatSourceActivityRecord,
  type ChatSourceActivityEvidence,
} from "./liveActivity";
import type { SessionSummary } from "../sessions/sessionTypes";
import {
  readSessionJsonlRecords,
  type CodexLogicalHistoryPlan,
  type SessionJsonlRecord,
} from "../sessions/codexHistoryBase";
import {
  normalizeCodexCorrelationId,
  isCodexCompanionPageRecord,
  readCodexAsyncQuestionMessage,
  readCodexContextManagementKind,
  readCodexControlToolKind,
  readCodexRolloutRecordKind,
  readCodexTokenUsageRecord,
  type CodexControlToolKind,
  type CodexContextManagementKind,
  type CodexRolloutRecordKind,
} from "../sessions/codexRolloutCompatibility";
import { CodexQuestionReplyResolver } from "../sessions/codexQuestionReplies";
import { associateCodexQuestion, ClaudePendingQuestionTracker, CodexPendingQuestionTracker, type ChatPendingQuestion } from "./chatPendingQuestion";
import {
  CodexFileChangeEventDeduper,
  isSuccessfulCodexFileChangeEvent,
  readCodexFileChangeEvent,
  type CodexFileChangeEvent,
} from "../sessions/codexFileChangeEvents";
import type { PerformanceProbe } from "../performance/performanceCounters";
import { extractChatTokenUsage } from "./tokenUsage";
import { ClaudeFileChangeTracker, type ClaudeEditResult, type ClaudeFileChangeOperation } from "../sessions/claudeFileChanges";
import { buildAntigravityChatModel } from "../antigravity/antigravityChatModel";
import type { AntigravityCancellationToken } from "../antigravity/antigravityReaderTypes";

const CODEX_USAGE_PAIR_WINDOW_LINES = 64;
const MAX_PENDING_CODEX_USAGE_PAIRS = 64;

export interface ChatSessionModelBuildOptions {
  claudeSessionsRoot?: string;
  images?: ImagesConfig;
  includeDetails?: boolean;
  includeNotificationDetails?: boolean;
  includeAntigravityTurnFileChanges?: boolean;
  foregroundAntigravityRead?: AntigravityCancellationToken;
  turnTimelineMode?: ChatTurnTimelineMode;
  sessionInventory?: readonly SessionSummary[];
  historyPlan?: CodexLogicalHistoryPlan;
  exactHistoryLeafPath?: boolean;
  performanceProbe?: PerformanceProbe;
  onPendingQuestion?: (question: ChatPendingQuestion, verify?: () => Promise<boolean>) => void;
}

export interface ChatPatchEntryDetailTarget {
  entryId: string;
  callId?: string;
  path?: string;
  displayPath?: string;
  movePath?: string;
  moveDisplayPath?: string;
  changeType?: ChatPatchChangeType;
}

export interface ChatSessionModelWithActivityEvidence {
  model: ChatSessionModel;
  activityEvidence: ChatSourceActivityEvidence;
}

export interface ChatTimelineBuildResult {
  codexHasRollback?: boolean;
  items: ChatTimelineItem[];
  turns?: ChatTurnSummary[];
  activeTurnId?: string;
  latestTurnId?: string;
  activityEvidence?: ChatSourceActivityEvidence;
  hasClaudeNotice?: true;
  claudeNoticeBookmarkBoundary?: ClaudeNoticeBookmarkBoundary;
  claudeNoticeBookmarkReadState?: "stable" | "unavailable";
  pendingQuestion?: ChatPendingQuestion;
}

export interface ChatTimelineRecordInput extends Omit<SessionJsonlRecord, "value"> {
  readonly value: unknown;
  readonly codexRecordKind?: CodexRolloutRecordKind;
  readonly codexControlToolKind?: CodexControlToolKind;
  readonly codexContextManagementKind?: CodexContextManagementKind;
}

export interface ChatTimelineRecordAccumulator {
  accept(record: ChatTimelineRecordInput): void | Promise<boolean>;
  finalize(): ChatTimelineBuildResult;
}

// Parse a session JSONL and build a session-view model.
export async function buildChatSessionModel(
  fsPath: string,
  options: ChatSessionModelBuildOptions = {},
): Promise<ChatSessionModel> {
  return (await buildChatSessionModelInternal(fsPath, options, false)).model;
}

// Builds the same public model while retaining bounded source activity metadata for the live panel.
export async function buildChatSessionModelWithActivityEvidence(
  fsPath: string,
  options: ChatSessionModelBuildOptions = {},
): Promise<ChatSessionModelWithActivityEvidence> {
  return buildChatSessionModelInternal(fsPath, options, true);
}

async function buildChatSessionModelInternal(
  fsPath: string,
  options: ChatSessionModelBuildOptions,
  collectActivityEvidence: boolean,
): Promise<ChatSessionModelWithActivityEvidence> {
  if (path.extname(fsPath).toLowerCase() === ".db") return buildAntigravityChatModel(fsPath, options);
  const meta = await readSessionMeta(fsPath, options.performanceProbe);
  const source = meta.historySource ?? detectHistorySourceFromPath(fsPath);
  if (source === "antigravity") return buildAntigravityChatModel(fsPath, options);
  const timeline = await readTimelineItems(
    fsPath,
    source,
    meta,
    options,
    collectActivityEvidence,
  );
  const model: ChatSessionModel = {
    fsPath,
    meta,
    items: timeline.items,
    ...(timeline.codexHasRollback ? { codexHasRollback: true } : {}),
    ...(timeline.turns && timeline.turns.length > 0 ? { turns: timeline.turns } : {}),
    ...(timeline.activeTurnId ? { activeTurnId: timeline.activeTurnId } : {}),
    ...(timeline.latestTurnId ? { latestTurnId: timeline.latestTurnId } : {}),
  };
  if (timeline.claudeNoticeBookmarkReadState) setClaudeNoticeBookmarkReadState(model, timeline.claudeNoticeBookmarkReadState);
  if (timeline.pendingQuestion) options.onPendingQuestion?.(timeline.pendingQuestion);
  return {
    model,
    activityEvidence: timeline.activityEvidence ?? createChatSourceActivityEvidence(),
  };
}

export async function buildChatPatchEntryDetails(
  fsPath: string,
  target: ChatPatchEntryDetailTarget,
  sessionInventory?: readonly SessionSummary[],
  turnTimelineMode: ChatTurnTimelineMode = "off",
): Promise<ChatPatchEntry | null> {
  const entryId = typeof target.entryId === "string" ? target.entryId.trim() : "";
  if (!entryId) return null;

  if (path.extname(fsPath).toLowerCase() === ".db") {
    const { model } = await buildAntigravityChatModel(fsPath, { includeDetails: true, turnTimelineMode });
    for (const item of model.items) if (item.type === "patchGroup") {
      const entry = item.entries.find(value => value.id === entryId && (!target.callId || value.callId === target.callId));
      if (entry) return entry;
    }
    return null;
  }

  const meta = await readSessionMeta(fsPath);
  const source = meta.historySource ?? detectHistorySourceFromPath(fsPath);
  if (source === "antigravity") return null;
  return readPatchEntryDetails(
    fsPath,
    source,
    meta.cwd,
    { ...target, entryId },
    sessionInventory,
    turnTimelineMode,
  );
}

async function readSessionMeta(
  fsPath: string,
  performanceProbe?: PerformanceProbe,
): Promise<ChatSessionMeta> {
  const meta = await tryReadSessionMeta(fsPath, performanceProbe);
  if (!meta) return {};
  return {
    id: meta.id,
    timestampIso: meta.timestampIso,
    cwd: meta.cwd,
    originator: meta.originator,
    cliVersion: meta.cliVersion,
    modelProvider: meta.modelProvider,
    source: meta.source,
    historySource: meta.historySource,
  };
}

async function readTimelineItems(
  fsPath: string,
  source: "codex" | "claude",
  meta: ChatSessionMeta,
  options: ChatSessionModelBuildOptions,
  collectActivityEvidence: boolean,
): Promise<ChatTimelineBuildResult> {
  const readStamp = () => stat(fsPath).catch(() => undefined);
  const [before, accumulator, claudeProjection] = await Promise.all([
    source === "claude" ? readStamp() : undefined,
    createChatTimelineRecordAccumulator(fsPath, source, meta.cwd, options, collectActivityEvidence),
    source === "claude" ? resolveClaudeAgentHistory(fsPath, options) : undefined,
  ]);
  let codexHasRollback = false;
  const codexQuestion = options.onPendingQuestion && source === "codex" && options.historyPlan?.complete && meta.id
    ? new CodexPendingQuestionTracker(fsPath, meta.id) : undefined;
  const claudeQuestion = options.onPendingQuestion && source === "claude" && meta.id
    ? new ClaudePendingQuestionTracker(meta.id) : undefined;
  const readOptions = {
    claudeSessionsRoot: options.claudeSessionsRoot,
    ...(source === "claude" ? { claudeAgentProjection: claudeProjection } : {}),
    applyCodexRollbacks: true,
    onCodexRollback: () => { codexHasRollback = true; },
    sessionInventory: options.sessionInventory,
    plan: options.historyPlan,
    exactLeafPath: options.exactHistoryLeafPath,
    performanceProbe: options.performanceProbe,
  };
  const read = async (target: ChatTimelineRecordAccumulator, tracked: boolean): Promise<ChatTimelineBuildResult> => {
    for await (const record of readSessionJsonlRecords(fsPath, source,
      tracked ? readOptions : { ...readOptions, performanceProbe: undefined })) {
      if (tracked) {
        codexQuestion?.observe(record);
        claudeQuestion?.observe(record.value);
      }
      const pending = target.accept(record);
      if (pending) await pending;
    }
    return target.finalize();
  };
  const timeline = await read(accumulator, true);
  const pendingQuestion = codexQuestion?.snapshot(timeline.items) ?? claudeQuestion?.snapshot();
  const agentHistory = meta.historySource === "claude" ? claudeProjection : undefined;
  const inheritedContext: ChatProtocolContextItem | undefined = agentHistory && (agentHistory.context || agentHistory.partial)
    ? { type: "protocolContext", source: "claude", kind: "agentInherited", messageIndex: 0,
      text: agentHistory.context, partial: agentHistory.partial, truncated: agentHistory.contextTruncated }
    : undefined;
  if (inheritedContext) timeline.items.unshift(inheritedContext);
  if (timeline.hasClaudeNotice) {
    const unchanged = (value: Awaited<ReturnType<typeof readStamp>>): boolean => Boolean(before && value &&
      value.dev === before.dev && value.ino === before.ino && value.size === before.size &&
      value.mtimeMs === before.mtimeMs && value.ctimeMs === before.ctimeMs);
    let priorItems: ChatTimelineItem[] | undefined;
    if (unchanged(await readStamp())) {
      try {
        const prior = await createChatTimelineRecordAccumulator(fsPath, source, meta.cwd,
          { ...options, performanceProbe: undefined }, false, "legacyBookmarks");
        const projection = await read(prior, false);
        if (unchanged(await readStamp())) priorItems = projection.items;
      } catch {
        // A failed compatibility read withholds keys. The primary view has already loaded.
      }
    }
    if (priorItems && inheritedContext) priorItems.unshift(inheritedContext);
    applyClaudeNoticeBookmarkCompatibility(timeline.items, priorItems, timeline.claudeNoticeBookmarkBoundary);
    timeline.claudeNoticeBookmarkReadState = priorItems ? "stable" : "unavailable";
  }
  return { ...timeline, ...(codexHasRollback ? { codexHasRollback: true } : {}), ...(pendingQuestion ? { pendingQuestion } : {}) };
}

interface MatchedToolCall {
  readonly item: ChatToolItem;
  readonly hasDisplayableArguments: boolean;
}

export async function createChatTimelineRecordAccumulator(
  fsPath: string,
  source: "codex" | "claude",
  sessionCwd: string | undefined,
  options: ChatSessionModelBuildOptions,
  collectActivityEvidence = false,
  noticeMode: "current" | "legacyBookmarks" = "current",
): Promise<ChatTimelineRecordAccumulator> {
  const pastedPromptResolver = source === "claude" ? await createClaudePastedPromptResolver(fsPath) : undefined;

  const items: ChatTimelineItem[] = [];
  const toolByCallId = new Map<string, MatchedToolCall>();
  const suppressedCodexToolCallIds = new Set<string>();
  const seenCodexAsyncQuestionIds = new Set<string>();
  const codexQuestionReplyResolver = new CodexQuestionReplyResolver();
  const pendingPatchGroups = new Map<string, PendingPatchGroup>();
  const claudeChanges = new ClaudeFileChangeTracker<void>();
  const fileChangeDeduper = new CodexFileChangeEventDeduper(undefined, options.performanceProbe);
  const codexTurnMeta: ChatMessageModelMeta = {};
  const usageState: UsageBuildState = {};
  const environmentState: EnvironmentBuildState = {};
  const memoryCitationState: MemoryCitationBuildState = {};
  const suppressedAudioMessages = new Set<ChatMessageItem>();
  const suppressedCodexPageCards = new Set<ChatTimelineItem>();
  const interruptionState: InterruptionBuildState = {};
  const turnState: TurnBuildState | undefined = shouldBuildTurnTimeline(options) ? createTurnBuildState() : undefined;
  const claudeTurnState = source === "claude" && turnState ? createClaudeTurnBuildState(turnState) : undefined;
  const activityEvidence = collectActivityEvidence ? createChatSourceActivityEvidence() : undefined;
  const queuedInputs = new ClaudeQueuedInputTracker();
  const queuedNotifications = new ClaudeQueuedTaskNotificationTracker();
  const seenClaudeNotices = new Set<string>();
  let messageIndex = 0;
  let hasClaudeNotice: true | undefined;
  let firstAmbiguousBookmarkMessage: number | undefined;
  let earlierBookmarks: { items: Set<ChatTimelineItem>; patchGroups: Map<PendingPatchGroup, number> } | undefined;
  let finalizedResult: ChatTimelineBuildResult | undefined;
  let pendingVoice: { items: ChatTimelineItem[]; first: ChatClaudeVoiceCallItem; usageSourceId?: string; completionSourceId?: string } | undefined;

  const flushVoice = (next?: any): void => {
    if (!pendingVoice) return;
    const batch = pendingVoice;
    pendingVoice = undefined;
    const sameResponse = detectClaudeMessageRole(next) === "assistant" &&
      (batch.usageSourceId && getClaudeMessageId(next) === batch.usageSourceId ||
       batch.completionSourceId && getClaudeAssistantResponseId(next) === batch.completionSourceId);
    if (sameResponse) setVoiceBookmarkCompatibility(batch.first, {
      ...getVoiceBookmarkCompatibility(batch.first), ambiguousScope: batch.first.voiceCallId,
    });
    // Resolve placement only after the next real record has decided completion.
    for (const item of batch.items) {
      if ((item.type === "environment" || item.type === "claudeVoiceCall" || (item.type === "note" && item.claudeNotice)) &&
        turnState?.activeTurnId) item.turnId = turnState.activeTurnId;
      items.push(item);
    }
  };

  const queueVoice = async (obj: unknown, lineIndex: number): Promise<boolean> => {
    const voice = projectClaudeVoiceCall(obj, lineIndex)!;
    const legacy = await readClaudeVoiceCallLegacyPresentation(obj);
    const item: ChatClaudeVoiceCallItem = { type: "claudeVoiceCall", source: "claude", ...voice };
    // Old parsing completed the pending response before interpreting this control record.
    const legacyActiveTurnId = claudeTurnState?.pendingCompletion?.turnId === turnState?.activeTurnId
      ? undefined : turnState?.activeTurnId;
    const legacyTurnEffect = !!claudeTurnState && (legacy.startsTurn ||
      legacy.mayResumeTurn && !!turnState?.order.length ||
      legacy.changesTurn && (!!legacyActiveTurnId || !!claudeTurnState.pendingResumeTurnId));
    setVoiceBookmarkCompatibility(item, { legacyItemCount: legacy.itemCount,
      ...(legacy.messageIncrement ? { legacyTimestampIso: legacy.legacyTimestampIso ?? "" } : {}),
      ...(legacy.ambiguous || legacyTurnEffect ? { ambiguousScope: voice.voiceCallId } : {}) });
    pendingVoice ??= { items: [], first: item, usageSourceId: usageState.pendingClaudeUsage?.sourceId,
      completionSourceId: claudeTurnState?.pendingCompletion?.sourceId };
    appendEnvironmentSnapshotIfChanged(obj, pendingVoice.items, environmentState, () => messageIndex, () => undefined);
    if (legacy.messageIncrement) item.messageIndex = ++messageIndex;
    pendingVoice.items.push(item);
    return true;
  };

  const accept = (record: ChatTimelineRecordInput): void | Promise<boolean> => {
    if (finalizedResult) throw new Error("Chat timeline accumulator is already finalized.");
    const obj: any = record.value;
    const lineIndex = record.lineIndex;
    const hasProjectedCodexKind = Object.prototype.hasOwnProperty.call(record, "codexRecordKind");
    const codexRecordKind = source === "codex"
      ? record.codexRecordKind ?? readCodexRolloutRecordKind(obj)
      : undefined;
    const codexControlToolKind = source === "codex"
      ? hasProjectedCodexKind
        ? record.codexControlToolKind
        : readCodexControlToolKind(obj)
      : undefined;
    const codexContextManagementKind = source === "codex"
      ? hasProjectedCodexKind
        ? record.codexContextManagementKind
        : readCodexContextManagementKind(obj)
      : undefined;
    const codexResponseItemType = codexRecordKind === "response_item" && obj?.payload
      ? obj.payload.type
      : undefined;
    const codexResponseCallId = codexRecordKind === "response_item"
      ? normalizeCodexCorrelationId(obj?.payload?.call_id)
      : undefined;
    const isSuppressedCodexControlOutput =
      (codexResponseItemType === "function_call_output" || codexResponseItemType === "custom_tool_call_output") &&
      !!codexResponseCallId &&
      suppressedCodexToolCallIds.has(codexResponseCallId);

    if (activityEvidence && record.isLeaf) {
      observeChatSourceActivityRecord(activityEvidence, obj, record.physicalLineIndex);
    }

    if (source === "claude" && isClaudeRequestReplayMetadataRecord(obj)) return;
    if (source === "claude" && isClaudeVoiceCallRecord(obj)) return queueVoice(obj, lineIndex);
    const isClaudeNotice = source === "claude" && isClaudeTranscriptNoticeRecord(obj);
    if (isClaudeNotice && noticeMode === "current") {
      hasClaudeNotice = true;
      if ([obj.role, (obj.message as { role?: unknown } | undefined)?.role].some(role => role === "user" || role === "assistant")) {
        const textOnly = typeof getClaudeMessageContent(obj) === "string";
        if (firstAmbiguousBookmarkMessage === undefined) {
          firstAmbiguousBookmarkMessage = messageIndex + 1;
          if (textOnly) {
            earlierBookmarks = {
              items: new Set(items.filter(item => item.type === "tool" && !!item.callId?.trim() && !!item.timestampIso?.trim() &&
                typeof item.messageIndex === "number" && item.messageIndex > 0)),
              patchGroups: new Map([...pendingPatchGroups.values()]
                .filter(group => group.flushed && !!group.bookmarkGroupId &&
                  (!group.turnId || (group.turnId !== turnState?.activeTurnId && group.turnId !== claudeTurnState?.pendingResumeTurnId)))
                .map(group => [group, group.claudeOperations?.length ?? 0])),
            };
            if (claudeTurnState) claudeTurnState.bookmarkEditBoundary = { lineIndex, explicitTurnStarts: new Map() };
          }
        } else if (!textOnly) {
          earlierBookmarks = undefined;
          if (claudeTurnState) claudeTurnState.bookmarkEditBoundary = undefined;
        } else if (claudeTurnState?.bookmarkEditBoundary) {
          claudeTurnState.bookmarkEditBoundary.lineIndex = lineIndex;
        }
      }
      const notice = readClaudeTranscriptNotice(obj, seenClaudeNotices);
      if (notice) {
        const item: ChatNoteItem = { type: "note", title: "", claudeNotice: notice, timestampIso: notice.timestampIso };
        if (pendingVoice) pendingVoice.items.push(item);
        else {
          item.turnId = resolveClaudeControlTurnId(claudeTurnState);
          items.push(item);
        }
      }
      return;
    }

    if (source === "claude") {
      flushPendingClaudeUsageIfNeeded(obj, items, usageState);
      const completedTurnId = finalizePendingClaudeCompletionIfNeeded(obj, lineIndex, claudeTurnState);
      if (completedTurnId) {
        flushClaudeTurnPatchGroup(items, pendingPatchGroups, completedTurnId, turnState);
      }
      flushVoice(obj);
    }
    if (
      source !== "codex" ||
      (
        codexRecordKind !== "realtime_item" &&
        !codexControlToolKind &&
        !codexContextManagementKind &&
        !isSuppressedCodexControlOutput
      )
    ) {
      appendEnvironmentSnapshotIfChanged(obj, items, environmentState, () => messageIndex, () => turnState?.activeTurnId);
    }
    if (source === "codex" && updateCodexTurnMeta(obj, codexTurnMeta, turnState)) {
      return;
    }
    if (source === "codex" && codexRecordKind === "token_usage_record") {
      indexCodexDurableUsageRecord(
        obj,
        items,
        () => messageIndex,
        codexTurnMeta,
        usageState,
        turnState,
        lineIndex,
      );
      return;
    }
    if (source === "codex" && codexRecordKind === "realtime_item") return;
    if (source === "codex" && codexRecordKind === "response_item") {
      if (isCodexCompanionPageRecord(obj)) {
        // Reserve the old fallback bookmark position without extracting the hidden content.
        const position: ChatToolItem = { type: "tool", name: "" };
        items.push(position);
        suppressedCodexPageCards.add(position);
        observeCodexItemTurn(turnState, resolveCodexTurnIdForItem(obj, turnState), readTimestampIso(obj));
        return;
      }
      return indexCodexTimelineRecord(
        obj,
        items,
        toolByCallId,
        suppressedCodexToolCallIds,
        codexQuestionReplyResolver,
        pendingPatchGroups,
        () => (messageIndex += 1),
        () => messageIndex,
        codexTurnMeta,
        memoryCitationState,
        suppressedAudioMessages,
        interruptionState,
        turnState,
        sessionCwd,
        options,
        lineIndex,
        codexControlToolKind,
      );
    }
    if (source === "codex" && codexRecordKind === "event_msg") {
      indexCodexEventRecord(
        obj,
        items,
        toolByCallId,
        pendingPatchGroups,
        fileChangeDeduper,
        () => (messageIndex += 1),
        () => messageIndex,
        seenCodexAsyncQuestionIds,
        codexQuestionReplyResolver,
        codexTurnMeta,
        memoryCitationState,
        usageState,
        interruptionState,
        turnState,
        sessionCwd,
        options,
        lineIndex,
      );
      return;
    }
    if (source !== "claude") return;
    const queuedNotification = queuedNotifications.accept(obj, lineIndex, options.includeNotificationDetails === true);
    if (queuedNotification) {
      items.push({ type: "taskNotification", source: "claude", ...queuedNotification, timestampIso: readTimestampIso(obj) });
      return;
    }
    const queuedInput = queuedInputs.accept(obj, lineIndex);
    if (queuedInput) {
      items.push({ type: "claudeQueuedInput", source: "claude", ...queuedInput,
        timestampIso: readTimestampIso(obj), turnId: resolveClaudeControlTurnId(claudeTurnState) });
      return;
    }
    if (isClaudeNotice) return;
    const claudeRole = detectClaudeMessageRole(obj);
    if (!claudeRole) return;
    return indexClaudeTimelineRecord(
      obj,
      claudeRole,
      items,
      toolByCallId,
      pendingPatchGroups,
      () => (messageIndex += 1),
      () => messageIndex,
      usageState,
      claudeChanges,
      sessionCwd,
      options,
      lineIndex,
      pastedPromptResolver,
      claudeTurnState,
    );
  };

  const finalize = (): ChatTimelineBuildResult => {
    if (finalizedResult) return finalizedResult;
    if (source === "claude") finalizeClaudePatchGroups(items, pendingPatchGroups, sessionCwd, shouldIncludeDetails(options));
    if (earlierBookmarks) {
      const canKeepGroupedEdits = claudeTurnState?.bookmarkEditBoundary?.hasUnprovenEdit !== true;
      for (const [group, operationCount] of earlierBookmarks.patchGroups) {
        const item = group.itemIndex === undefined ? undefined : items[group.itemIndex];
        if ((!group.turnId || canKeepGroupedEdits) && (group.claudeOperations?.length ?? 0) === operationCount &&
          item?.type === "patchGroup" && item.bookmarkGroupId === group.bookmarkGroupId) {
          earlierBookmarks.items.add(item);
        }
      }
    }
    flushPendingClaudeUsage(items, usageState);
    const completedTurnId = finalizePendingClaudeCompletion(claudeTurnState);
    if (completedTurnId) {
      flushClaudeTurnPatchGroup(items, pendingPatchGroups, completedTurnId, turnState);
    }
    flushPendingPatchGroups(items, pendingPatchGroups, turnState);
    flushVoice();
    if (source === "claude") {
      // Failed and staged edits must not leave empty change cards behind.
      for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i]!;
        if (item.type === "claudeQueuedInput" && !queuedInputs.isVisible(item.inputId)) items.splice(i, 1);
        if (item.type === "taskNotification" && item.notificationId && !queuedNotifications.isVisible(item.notificationId)) items.splice(i, 1);
        if (item.type === "patchGroup" && !item.entries.length && !item.incomplete) items.splice(i, 1);
      }
    }
    removeSuppressedTimelineItems(items, suppressedAudioMessages, suppressedCodexPageCards);
    finalizeTimelineItems(items);
    const metadata = {
      ...(hasClaudeNotice ? { hasClaudeNotice } : {}),
      ...(firstAmbiguousBookmarkMessage !== undefined ? { claudeNoticeBookmarkBoundary: {
        firstAffectedMessage: firstAmbiguousBookmarkMessage, earlierItems: earlierBookmarks?.items,
      } } : {}),
      ...(activityEvidence ? { activityEvidence } : {}),
    };
    if (!turnState) {
      finalizedResult = { items, ...metadata };
      return finalizedResult;
    }
    const turnResult = finalizeTurns(items, turnState);
    finalizedResult = {
      items,
      ...(turnResult.turns.length > 0 ? { turns: turnResult.turns } : {}),
      ...(turnResult.activeTurnId ? { activeTurnId: turnResult.activeTurnId } : {}),
      ...(turnResult.latestTurnId ? { latestTurnId: turnResult.latestTurnId } : {}),
      ...metadata,
    };
    return finalizedResult;
  };

  return { accept, finalize };
}

async function readPatchEntryDetails(
  fsPath: string,
  source: "codex" | "claude",
  sessionCwd: string | undefined,
  target: ChatPatchEntryDetailTarget,
  sessionInventory: readonly SessionSummary[] | undefined,
  turnTimelineMode: ChatTurnTimelineMode,
): Promise<ChatPatchEntry | null> {
  const pastedPromptResolver = await createClaudePastedPromptResolver(fsPath);
  const pendingApplyPatchEntries = new Map<string, ChatPatchEntry[]>();
  const claudeChanges = new ClaudeFileChangeTracker<string>();
  const entriesByGroup = new Map<string, ChatPatchEntry[]>();
  const fileChangeDeduper = new CodexFileChangeEventDeduper();
  const groupClaudePatchesByTurn = source === "claude" && (turnTimelineMode === "basic" || turnTimelineMode === "live");
  const claudeDetailTurnState = groupClaudePatchesByTurn
    ? createClaudeTurnBuildState(createTurnBuildState())
    : undefined;
  let messageIndex = 0;

  const appendGroupEntries = (groupKey: string, entries: ChatPatchEntry[]): void => {
    if (entries.length === 0) return;
    const bucket = entriesByGroup.get(groupKey);
    if (bucket) bucket.push(...entries);
    else entriesByGroup.set(groupKey, [...entries]);
  };

  for await (const record of readSessionJsonlRecords(fsPath, source, { sessionInventory, applyCodexRollbacks: true })) {
    const obj = record.value;
    const lineIndex = record.lineIndex;

    if (source === "claude" && (isClaudeRequestReplayMetadataRecord(obj) || isClaudeTranscriptNoticeRecord(obj))) continue;
    if (source === "claude" && isClaudeVoiceCallRecord(obj)) {
      messageIndex += (await readClaudeVoiceCallLegacyPresentation(obj)).messageIncrement;
      continue;
    }

    if (source === "claude") finalizePendingClaudeCompletionIfNeeded(obj, lineIndex, claudeDetailTurnState);

    if (obj?.type === "response_item" && obj?.payload?.type === "message") {
      const role = obj?.payload?.role;
      if (role === "user" && isCodexTurnAbortedContent(obj?.payload?.content)) continue;
      if (role === "user" || role === "assistant") messageIndex += 1;
      continue;
    }

    const customApplyPatchInput = readCodexCustomApplyPatchInput(obj);
    if (customApplyPatchInput !== undefined) {
      const callId = typeof obj?.payload?.call_id === "string" ? obj.payload.call_id : `apply_patch:${lineIndex}`;
      const entries = buildCodexApplyPatchEntriesForDetailTarget(customApplyPatchInput, sessionCwd, callId, target);
      if (entries.length > 0) pendingApplyPatchEntries.set(callId, entries);
      continue;
    }

    if (obj?.type === "response_item" && isCodexToolCallOutput(obj?.payload?.type)) {
      const callId = typeof obj?.payload?.call_id === "string" ? obj.payload.call_id : undefined;
      const outputText = extractCodexToolOutputText(obj?.payload?.output) || undefined;
      if (callId && isApplyPatchFailureOutput(outputText)) pendingApplyPatchEntries.delete(callId);
      continue;
    }

    const fileChangeEvent = readCodexFileChangeEvent(obj);
    if (fileChangeEvent) {
      const rawOperationId = fileChangeEvent.operationId;
      const callId = rawOperationId ?? `patch:${lineIndex}`;
      const groupKey = buildPatchGroupKey(fileChangeEvent, lineIndex);
      if (rawOperationId) pendingApplyPatchEntries.delete(rawOperationId);
      if (!isSuccessfulCodexFileChangeEvent(fileChangeEvent)) continue;
      if (fileChangeDeduper.shouldSuppress(fileChangeEvent)) continue;
      appendGroupEntries(
        groupKey,
        buildCodexPatchEntriesForDetailTarget(fileChangeEvent.changes, sessionCwd, callId, target),
      );
      continue;
    }

    if (obj?.type === "event_msg") {
      continue;
    }

    const role = detectClaudeMessageRole(obj);
    if (!role) continue;
    if (isClaudeInternalUserRecord(obj)) {
      messageIndex += 1;
      continue;
    }
    const rawContent = getClaudeMessageContent(obj);
    const pastedPrompt = role === "user" ? await pastedPromptResolver?.resolve(obj, rawContent) : undefined;
    const controlContent = selectClaudeControlContent(rawContent, pastedPrompt);
    if (role === "user" && extractClaudeRequestInterruptionContent(controlContent, obj)) {
      const turnId = resolveClaudeControlTurnId(claudeDetailTurnState);
      markCodexTurnInterrupted(claudeDetailTurnState?.turnState, turnId, readTimestampIso(obj), {
        itemBacked: true,
        lineIndex,
      });
      if (claudeDetailTurnState) claudeDetailTurnState.pendingResumeTurnId = undefined;
      continue;
    }
    if (role === "user" && extractClaudeLocalCommandOutputContent(controlContent)) continue;
    if (extractClaudeTerminalOutput(obj, controlContent)) {
      messageIndex += 1;
      continue;
    }
    const parsed = parseClaudeMessageContent(rawContent);
    claudeChanges.acceptResults(obj);
    const extracted = await extractClaudeMessageContent(rawContent, sessionCwd, { enabled: false }, { role, pastedPrompt, record: obj });
    const compactUserText = role === "user" ? extractClaudeCompactUserText(obj, normalizeText(extracted.text), pastedPrompt) : null;
    const turnResolution = resolveClaudeRecordTurnId(
      obj,
      role,
      compactUserText,
      extracted.attachments,
      parsed.toolResults,
      lineIndex,
      claudeDetailTurnState,
    );
    const turnId = turnResolution.turnId;
    if (normalizeText(extracted.text) || extracted.attachments.length > 0) messageIndex += 1;
    for (let toolCallIndex = 0; toolCallIndex < parsed.toolCalls.length; toolCallIndex += 1) {
      const toolCall = parsed.toolCalls[toolCallIndex]!;
      const callId = resolveClaudeToolCallId(toolCall.callId, lineIndex, toolCallIndex);
      registerClaudeToolTurn(claudeDetailTurnState, toolCall.callId, turnId);
      const groupKey = turnId && groupClaudePatchesByTurn
        ? buildClaudeTurnPatchGroupKey(turnId)
        : buildClaudePatchBookmarkGroupId(toolCall.callId, lineIndex, toolCallIndex, messageIndex);
      claudeChanges.register(toolCall, callId, groupKey);
    }
    observeClaudeAssistantCompletion(obj, role, turnId, lineIndex, claudeDetailTurnState);
  }

  for (const [key, entries] of pendingApplyPatchEntries.entries()) {
    appendGroupEntries(`apply:${key}`, entries);
  }
  for (const operation of claudeChanges.operations) {
    const entries = operation.projection.entries.map(entry => formatClaudePatchEntry(entry, sessionCwd, true)).filter(entry =>
      groupClaudePatchesByTurn ? isTurnPatchDetailCandidate(entry, target) : isPatchEntryDetailCandidate(entry, target));
    appendGroupEntries(operation.context, entries);
  }
  if (source === "claude") {
    const requested = claudeChanges.operations.find(operation => operation.callId === target.callId || target.entryId.startsWith(`${operation.callId}:`));
    if (requested && !requested.projection.entries.some(entry => isTurnPatchDetailCandidate(entry, target))) return null;
  }
  finalizePendingClaudeCompletion(claudeDetailTurnState);
  return selectPatchEntryDetail(entriesByGroup, target, source, groupClaudePatchesByTurn);
}

function detectHistorySourceFromPath(fsPath: string): "codex" | "claude" {
  return path.basename(fsPath).toLowerCase().startsWith("rollout-") ? "codex" : "claude";
}

async function indexCodexTimelineRecord(
  obj: any,
  items: ChatTimelineItem[],
  toolByCallId: Map<string, MatchedToolCall>,
  suppressedToolCallIds: Set<string>,
  questionReplyResolver: CodexQuestionReplyResolver,
  pendingPatchGroups: Map<string, PendingPatchGroup>,
  nextMessageIndex: () => number,
  currentMessageIndex: () => number,
  codexTurnMeta: ChatMessageModelMeta,
  memoryCitationState: MemoryCitationBuildState,
  suppressedAudioMessages: Set<ChatMessageItem>,
  interruptionState: InterruptionBuildState,
  turnState: TurnBuildState | undefined,
  sessionCwd?: string,
  options: ChatSessionModelBuildOptions = {},
  lineIndex = 0,
  controlToolKind?: CodexControlToolKind,
): Promise<boolean> {
  if (obj?.type !== "response_item") return false;
  const payloadType = obj?.payload?.type;
  const turnId = resolveCodexTurnIdForItem(obj, turnState);

  if (payloadType === "message") {
    const role = obj?.payload?.role as ChatRole | undefined;
    if (role !== "developer" && role !== "user" && role !== "assistant") return true;
    if (role === "user") resetMemoryCitationState(memoryCitationState, false);
    const restricted = readCodexAnswerRestriction(obj);
    if (restricted?.kind === "message") {
      const citationTarget = { textHash: restricted.textHash, phase: normalizeCitationPhase(obj?.payload?.phase),
        turnId: turnId ?? memoryCitationState.activeTurnId };
      const pendingCitation = takePendingMemoryCitation(memoryCitationState, citationTarget);
      if (restricted.chatIndex || pendingCitation) {
        const timestampIso = readTimestampIso(obj);
        items.push({ type: "message", role: "assistant", messageIndex: nextMessageIndex(),
          ...(turnId ? { turnId } : {}), ...(timestampIso ? { timestampIso } : {}),
          ...toMessageModelMeta(codexTurnMeta), text: "", isContext: false, codexAnswerRestricted: true });
        memoryCitationState.closed = false;
        memoryCitationState.lastAssistant = { ...citationTarget, itemIndex: items.length - 1 };
        observeCodexItemTurn(turnState, turnId, timestampIso);
        closeCodexInterruptionWindow(interruptionState);
      }
      return true;
    }

    if (role === "user" && isCodexTurnAbortedContent(obj?.payload?.content)) {
      appendOrMergeCodexInterruption(items, interruptionState, buildCodexInterruptionFromRaw(obj, turnId));
      observeCodexItemTurn(turnState, turnId, readTimestampIso(obj));
      markCodexTurnInterrupted(turnState, turnId, readTimestampIso(obj), { itemBacked: true, lineIndex });
      return true;
    }

    const content = obj?.payload?.content;
    const protocolContextText =
      role === "user" ? extractCodexProtocolContextText(content) : null;
    const parsed = protocolContextText === null
      ? await extractCodexMessageContent(content, sessionCwd, toImageExtractionOptions(options.images), { role })
      : { text: protocolContextText, attachments: [] };
    let text = normalizeText(parsed.text);
    const attachments = parsed.attachments;
    let memoryCitation: ChatMemoryCitation | undefined;
    let hasRestrictedCitation = false;
    if (role === "assistant") {
      const split = splitTrailingMemoryCitationBlock(text);
      text = normalizeText(split.text);
      const pendingCitation = takePendingMemoryCitation(memoryCitationState, {
        text, phase: normalizeCitationPhase(obj?.payload?.phase), turnId: turnId ?? memoryCitationState.activeTurnId,
      });
      memoryCitation = split.memoryCitation ?? pendingCitation?.citation;
      hasRestrictedCitation = !memoryCitation && pendingCitation !== undefined;
    }
    const hadAudioImageCandidate = hasSuppressedInputAudioImageCandidate(content);
    const suppressedAudio = !text && attachments.length === 0 && !memoryCitation && !hasRestrictedCitation && hadAudioImageCandidate;
    const citationOnly = !text && attachments.length === 0 && hasRestrictedCitation;
    if (!text && attachments.length === 0 && !memoryCitation && !suppressedAudio && !citationOnly) return true;

    const sessionStartContextText =
      role === "user" &&
      !hasVisibleConversationMessage(items)
        ? extractCodexSessionStartContextText(content)
        : null;
    const ts = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
    const idx = role === "user" || role === "assistant" ? nextMessageIndex() : undefined;
    if (sessionStartContextText && typeof idx === "number") {
      items.push({
        type: "protocolContext",
        source: "codex",
        kind: "sessionStart",
        messageIndex: idx,
        timestampIso: ts,
        text: sessionStartContextText,
      });
      observeCodexItemTurn(turnState, turnId, ts);
      closeCodexInterruptionWindow(interruptionState);
      return true;
    }

    const compactUserText =
      role === "user" ? extractCodexCompactUserText(content, text) : null;
    const isBoilerplate = role === "assistant" ? false : isBoilerplateUserMessageText(text);
    const requestText = role === "user" ? compactUserText ?? text : undefined;
    // For user rows, treat only empty compact text as context.
    const isContext =
      role === "assistant"
        ? false
        : role === "user"
          ? protocolContextText !== null || (!compactUserText && attachments.length === 0 && !hadAudioImageCandidate)
          : isBoilerplate;

    assignAttachmentIds(attachments, typeof idx === "number" ? `m${idx}` : `item${items.length}`);

    const item: ChatMessageItem = {
      type: "message",
      role,
      messageIndex: idx,
      ...(turnId ? { turnId } : {}),
      timestampIso: ts,
      ...(role === "assistant" ? toMessageModelMeta(codexTurnMeta) : {}),
      text,
      requestText,
      ...(parsed.questionReplies ? {
        questionReplies: questionReplyResolver.resolve(parsed.questionReplies).map(({ question, answer, options, selectedOptionIndex }) => ({
          question,
          answer,
          ...(options ? { options } : {}),
          ...(selectedOptionIndex !== undefined ? { selectedOptionIndex } : {}),
        })),
      } : {}),
      ...(attachments.length > 0 ? { attachments } : {}),
      ...(memoryCitation ? { memoryCitation } : {}),
      ...(citationOnly ? { codexAnswerRestricted: true } : {}),
      ...(protocolContextText && isCodexEnvironmentContextText(protocolContextText) ? { isCodexEnvironmentContext: true } : {}),
      isContext,
    };
    items.push(item);
    if (suppressedAudio) suppressedAudioMessages.add(item);
    observeCodexItemTurn(turnState, turnId, ts);
    if (role === "assistant") rememberAssistantCitationTarget(memoryCitationState, item, items.length - 1,
      obj?.payload?.phase, turnId ?? memoryCitationState.activeTurnId);
    if (role === "user" || role === "assistant") closeCodexInterruptionWindow(interruptionState);
    return true;
  }

  if (payloadType === "function_call" || payloadType === "custom_tool_call") {
    if (controlToolKind) {
      const suppressedCallId = normalizeCodexCorrelationId(obj?.payload?.call_id);
      if (suppressedCallId) suppressedToolCallIds.add(suppressedCallId);
      return true;
    }
    const includeDetails = shouldIncludeDetails(options);
    const name = typeof obj?.payload?.name === "string" ? obj.payload.name : payloadType;
    const callId = typeof obj?.payload?.call_id === "string" ? obj.payload.call_id : undefined;
    const argumentsText = stringifyToolPayload(obj?.payload?.arguments ?? obj?.payload?.input);
    const hasDisplayableArguments = !includeDetails && hasUnnamedToolDetail(name, argumentsText);
    const ts = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
    const messageIndex = currentMessageIndex();

    const tool: ChatToolItem = {
      type: "tool",
      messageIndex,
      ...(turnId ? { turnId } : {}),
      timestampIso: ts,
      name,
      callId,
      ...(includeDetails && argumentsText ? { argumentsText } : {}),
      ...(!includeDetails && hasText(argumentsText) ? { detailsOmitted: true } : {}),
      ...(hasDisplayableArguments ? { hasDisplayableDetails: true } : {}),
    };
    if (!includeDetails) tool.presentation = buildToolPresentation({ ...tool, argumentsText });
    items.push(tool);
    observeCodexItemTurn(turnState, turnId, ts);
    if (callId) toolByCallId.set(callId, { item: tool, hasDisplayableArguments });

    const customApplyPatchInput = readCodexCustomApplyPatchInput(obj);
    if (customApplyPatchInput !== undefined) {
      const patchCallId = callId ?? `apply_patch:${lineIndex}`;
      const matchEntries = buildCodexApplyPatchEntries(customApplyPatchInput, sessionCwd, patchCallId, includeDetails);
      const entries = aggregateCodexTurnPatchEntries(matchEntries);
      if (entries.length > 0) {
        const applyGroupKey = buildApplyPatchPendingGroupKey(patchCallId, lineIndex);
        const group: PendingPatchGroup = {
          turnId,
          bookmarkGroupId: applyGroupKey,
          messageIndex: messageIndex > 0 ? messageIndex : undefined,
          firstTimestampIso: ts,
          lastTimestampIso: ts,
          entries,
          matchEntries,
          totalAdded: entries.reduce((sum, entry) => sum + entry.added, 0),
          totalRemoved: entries.reduce((sum, entry) => sum + entry.removed, 0),
        };
        items.push(toPatchGroupItem(group));
        observeCodexItemTurn(turnState, turnId, ts);
        pendingPatchGroups.set(applyGroupKey, {
          ...group,
          flushed: true,
          itemIndex: items.length - 1,
        });
      }
    }
    return true;
  }

  if (payloadType === "function_call_output" || payloadType === "custom_tool_call_output") {
    const suppressedCallId = normalizeCodexCorrelationId(obj?.payload?.call_id);
    if (suppressedCallId && suppressedToolCallIds.has(suppressedCallId)) return true;
    const callId = typeof obj?.payload?.call_id === "string" ? obj.payload.call_id : undefined;
    const extracted = await extractCodexToolOutput(
      obj?.payload?.output,
      sessionCwd,
      toImageExtractionOptions(options.images),
    );
    const outputText = extracted.text || undefined;
    assignAttachmentIds(extracted.attachments, `tool${lineIndex}`);
    const ts = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
    const fallbackName =
      payloadType === "custom_tool_call_output" && typeof obj?.payload?.name === "string" && obj.payload.name.trim()
        ? obj.payload.name.trim().slice(0, 256)
        : payloadType;
    const execution = extractToolExecutionFromText(outputText);
    if (callId && isApplyPatchFailureOutput(outputText)) {
      removePendingApplyPatchGroup(items, pendingPatchGroups, callId);
    }

    attachOrPushToolOutput(items, toolByCallId, {
      callId,
      outputText,
      fallbackMessageIndex: currentMessageIndex(),
      turnId,
      timestampIso: ts,
      fallbackName,
      includeDetails: shouldIncludeDetails(options),
      execution,
      attachments: extracted.attachments,
    });
    observeCodexItemTurn(turnState, turnId, ts);
    return true;
  }

  const standalone = await projectCodexStandaloneResponseItem(
    obj?.payload,
    toImageExtractionOptions(options.images),
  );
  if (standalone) {
    const includeDetails = shouldIncludeDetails(options);
    const ts = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
    assignAttachmentIds(standalone.attachments, `tool${lineIndex}`);
    const tool: ChatToolItem = {
      type: "tool",
      messageIndex: currentMessageIndex(),
      ...(turnId ? { turnId } : {}),
      timestampIso: ts,
      name: standalone.name,
      callId: standalone.callId,
      ...(includeDetails && standalone.argumentsText ? { argumentsText: standalone.argumentsText } : {}),
      ...(!includeDetails && hasText(standalone.argumentsText) ? { detailsOmitted: true } : {}),
      ...(!includeDetails && hasUnnamedToolDetail(standalone.name, standalone.argumentsText) ? { hasDisplayableDetails: true } : {}),
      ...(standalone.execution ? { execution: standalone.execution } : {}),
      ...(standalone.attachments.length > 0 ? { attachments: standalone.attachments } : {}),
    };
    if (!includeDetails) tool.presentation = buildToolPresentation({ ...tool, argumentsText: standalone.argumentsText });
    items.push(tool);
    observeCodexItemTurn(turnState, turnId, ts);
    return true;
  }

  return true;
}

function indexCodexEventRecord(
  obj: any,
  items: ChatTimelineItem[],
  toolByCallId: Map<string, MatchedToolCall>,
  pendingPatchGroups: Map<string, PendingPatchGroup>,
  fileChangeDeduper: CodexFileChangeEventDeduper,
  nextMessageIndex: () => number,
  currentMessageIndex: () => number,
  seenAsyncQuestionIds: Set<string>,
  questionReplyResolver: CodexQuestionReplyResolver,
  codexTurnMeta: ChatMessageModelMeta,
  memoryCitationState: MemoryCitationBuildState,
  usageState: UsageBuildState,
  interruptionState: InterruptionBuildState,
  turnState: TurnBuildState | undefined,
  sessionCwd?: string,
  options: ChatSessionModelBuildOptions = {},
  lineIndex = 0,
): boolean {
  if (obj?.type !== "event_msg") return false;

  const payloadType = typeof obj?.payload?.type === "string" ? obj.payload.type : "";
  if (turnState && (payloadType === "task_started" || payloadType === "task_complete" || payloadType === "turn_aborted" || payloadType === "thread_rolled_back")) {
    const turnId = payloadType === "turn_aborted" ? resolveCodexTurnIdForItem(obj, turnState) : readCodexRecordTurnId(obj) ?? turnState.activeTurnId;
    const turn = turnId ? turnState.entries.get(turnId) : undefined;
    if (compareIsoTimestamps(readTimestampIso(obj), turn?.restartStartedAtIso) === -1) return true;
  }
  const payloadPhase = typeof obj?.payload?.phase === "string" ? obj.payload.phase : "";
  const restricted = readCodexAnswerRestriction(obj);
  const restrictedQuestion = restricted?.kind === "event" ? restricted.asyncQuestion : undefined;
  const asyncQuestion = restricted ? undefined : readCodexAsyncQuestionMessage(obj);
  const question = restrictedQuestion ?? asyncQuestion;
  if (question) {
    if (asyncQuestion) questionReplyResolver.observe(asyncQuestion);
    if (seenAsyncQuestionIds.has(question.itemId)) return true;
    const text = asyncQuestion ? normalizeText(asyncQuestion.text) : "";
    if (!text && !restrictedQuestion?.hadText) return true;
    seenAsyncQuestionIds.add(question.itemId);
    const timestampIso = readTimestampIso(obj);
    const turnId = normalizeCodexTurnId(question.turnId) ?? resolveCodexTurnIdForItem(obj, turnState);
    const item: ChatMessageItem = {
      type: "message",
      role: "assistant",
      messageIndex: nextMessageIndex(),
      ...(turnId ? { turnId } : {}),
      ...(timestampIso ? { timestampIso } : {}),
      ...toMessageModelMeta(codexTurnMeta),
      text,
      isContext: false,
      ...(restrictedQuestion ? { codexAnswerRestricted: true } : {}),
    };
    if (asyncQuestion && options.onPendingQuestion) associateCodexQuestion(item, asyncQuestion.itemId);
    items.push(item);
    observeCodexItemTurn(turnState, turnId, timestampIso);
    rememberAssistantCitationTarget(memoryCitationState, item, items.length - 1, payloadPhase,
      turnId ?? memoryCitationState.activeTurnId, restrictedQuestion?.textHash);
    closeCodexInterruptionWindow(interruptionState);
    return true;
  }
  if (payloadType === "turn_aborted") {
    resetMemoryCitationState(memoryCitationState, true);
    const turnId = resolveCodexTurnIdForItem(obj, turnState);
    appendOrMergeCodexInterruption(items, interruptionState, buildCodexInterruptionFromEvent(obj, turnId));
    observeCodexItemTurn(turnState, turnId, readTimestampIso(obj));
    markCodexTurnInterrupted(turnState, turnId, readTimestampIso(obj), { itemBacked: true, lineIndex });
    return true;
  }
  if (payloadType === "thread_rolled_back") {
    resetMemoryCitationState(memoryCitationState, true);
    const explicitTurnId = readCodexRecordTurnId(obj);
    const turnId = explicitTurnId ?? turnState?.activeTurnId;
    const rolledBack = mergeCodexRollbackIntoInterruption(items, interruptionState, obj, turnId);
    const effectiveTurnId = rolledBack?.turnId ?? turnId;
    if (rolledBack) observeCodexItemTurn(turnState, effectiveTurnId, readTimestampIso(obj));
    markCodexTurnRolledBack(turnState, effectiveTurnId, readTimestampIso(obj), {
      itemBacked: !!rolledBack,
      lineIndex,
      recordPending: !!explicitTurnId,
    });
    return true;
  }
  if (payloadType === "agent_message" && typeof obj?.payload?.message === "string" && !memoryCitationState.closed) {
    const memoryCitation = normalizeMemoryCitationPayload(obj?.payload?.memory_citation);
    const citationHash = restricted?.kind === "event" ? restricted.citationHash : undefined;
    const eventTurnId = readCodexRecordTurnId(obj) ?? memoryCitationState.activeTurnId;
    if ((memoryCitation || citationHash) && (!eventTurnId || !memoryCitationState.activeTurnId || eventTurnId === memoryCitationState.activeTurnId)) {
      const fact: MemoryCitationFact = {
        ...(citationHash ? { textHash: citationHash } : { text: normalizeText(splitTrailingMemoryCitationBlock(obj.payload.message).text) }),
        phase: normalizeCitationPhase(payloadPhase),
        turnId: eventTurnId,
        citation: memoryCitation,
      };
      if (!attachMemoryCitationToLastAssistant(items, memoryCitationState, fact, currentMessageIndex())) {
        memoryCitationState.pending = fact;
      }
    }
  }
  if (restricted) return true;
  if (payloadType === "task_complete") resetMemoryCitationState(memoryCitationState, true);

  if (payloadType === "token_count") {
    const turnId = resolveCodexUsageTurnId(obj, turnState, lineIndex);
    const usageItem = buildCodexUsageItem(
      obj,
      currentMessageIndex(),
      codexTurnMeta,
      turnId,
    );
    if (usageItem) {
      const pairedDurableUsage = consumePendingCodexDurableUsagePair(usageItem, usageState, lineIndex);
      if (pairedDurableUsage) {
        if (pairedDurableUsage.item) mergeLegacyUsageMetadata(pairedDurableUsage.item, usageItem);
      } else if (shouldAppendCodexUsage(usageItem, usageState)) {
        items.push(usageItem);
        observeCodexItemTurn(turnState, usageItem.turnId, usageItem.timestampIso);
      }
    }
    // Observe credits independently so metadata-only updates never add token usage.
    const turn = turnId ? turnState?.entries.get(turnId) : undefined;
    if (turn) {
      const creditBalance = extractCodexCreditBalance(obj?.payload?.rate_limits?.credits, obj?.timestamp);
      if (creditBalance) turn.creditBalance = creditBalance;
    }
    return true;
  }

  if (payloadType === "exec_command_end") {
    const callId = typeof obj?.payload?.call_id === "string" ? obj.payload.call_id : undefined;
    const execution = extractToolExecutionFromCodexEvent(obj?.payload);
    if (callId && execution) attachToolExecution(toolByCallId, callId, execution);
    return true;
  }

  const fileChangeEvent = readCodexFileChangeEvent(obj, options.performanceProbe);
  if (fileChangeEvent) {
    const key = buildPatchGroupKey(fileChangeEvent, lineIndex);
    const bookmarkGroupId = buildCodexPatchBookmarkGroupId(obj, lineIndex);
    const turnId = fileChangeEvent.turnId ?? resolveCodexTurnIdForItem(obj, turnState);
    const callId = fileChangeEvent.operationId;
    const patchCallId = callId ?? `patch:${lineIndex}`;
    const timestampIso = fileChangeEvent.timestampIso;
    const matchEntries = buildPatchEntries(
      fileChangeEvent.changes,
      sessionCwd,
      patchCallId,
      shouldIncludeDetails(options),
    );
    const entries = aggregateCodexTurnPatchEntries(matchEntries);
    const removedByCallId = callId ? removePendingApplyPatchGroup(items, pendingPatchGroups, callId) : false;
    if (!removedByCallId && matchEntries.length > 0) {
      removeMatchingPendingApplyPatchGroup(items, pendingPatchGroups, matchEntries, currentMessageIndex());
    }
    if (!isSuccessfulCodexFileChangeEvent(fileChangeEvent, options.performanceProbe)) return true;
    if (entries.length === 0) return true;
    if (fileChangeDeduper.shouldSuppress(fileChangeEvent)) return true;

    const existing = pendingPatchGroups.get(key);
    if (existing) {
      existing.lastTimestampIso = timestampIso ?? existing.lastTimestampIso;
      existing.matchEntries = [...(existing.matchEntries ?? existing.entries), ...matchEntries];
      existing.entries = aggregateCodexTurnPatchEntries(existing.matchEntries);
      existing.totalAdded = existing.entries.reduce((sum, entry) => sum + entry.added, 0);
      existing.totalRemoved = existing.entries.reduce((sum, entry) => sum + entry.removed, 0);
      return true;
    }

    pendingPatchGroups.set(key, {
      turnId,
      bookmarkGroupId,
      messageIndex: currentMessageIndex() > 0 ? currentMessageIndex() : undefined,
      firstTimestampIso: timestampIso,
      lastTimestampIso: timestampIso,
      entries: [...entries],
      matchEntries: [...matchEntries],
      totalAdded: entries.reduce((sum, entry) => sum + entry.added, 0),
      totalRemoved: entries.reduce((sum, entry) => sum + entry.removed, 0),
    });
    return true;
  }

  if (payloadType === "task_complete") {
    const explicitTurnId = readCodexRecordTurnId(obj);
    const turnId = explicitTurnId ?? turnState?.activeTurnId;
    const error: unknown = obj.payload?.error;
    const failed = typeof error === "object" && error !== null && !Array.isArray(error) &&
      "message" in error && typeof error.message === "string" && error.message.trim().length > 0;
    const completionResult = markCodexTurnCompleted(turnState, turnId, readTimestampIso(obj), {
      lineIndex,
      recordPending: !!explicitTurnId,
      status: failed ? "failed" : "completed",
    });
    if (!turnId) {
      flushPendingPatchGroups(items, pendingPatchGroups, turnState);
      return true;
    }
    const flushedCount = flushPendingPatchGroup(items, pendingPatchGroups, turnId, turnState);
    if (completionResult === "pending") {
      const materialized = turnState ? turnState.entries.get(turnId) : undefined;
      if (materialized && flushedCount > 0) {
        applyPendingTurnTerminalStatus(turnState!, materialized);
        if (turnState) {
          turnState.latestTurnId = materialized.id;
          clearCompletedLatestFallbackBlock(turnState);
        }
      } else if (turnState && explicitTurnId) {
        setCompletedLatestFallbackBlock(turnState, explicitTurnId, readTimestampIso(obj), lineIndex);
      }
    }
    return true;
  }

  if (payloadType === "task_started") {
    const turnId = readCodexRecordTurnId(obj);
    // Finalize any pending patch groups before the next turn begins.
    flushPendingPatchGroups(items, pendingPatchGroups, turnState);
    startCodexTurn(turnState, turnId, readTimestampIso(obj), lineIndex);
    resetMemoryCitationState(memoryCitationState, false);
    memoryCitationState.activeTurnId = turnId;
    return true;
  }

  return true;
}

async function indexClaudeTimelineRecord(
  obj: any,
  role: "user" | "assistant",
  items: ChatTimelineItem[],
  toolByCallId: Map<string, MatchedToolCall>,
  pendingPatchGroups: Map<string, PendingPatchGroup>,
  nextMessageIndex: () => number,
  currentMessageIndex: () => number,
  usageState: UsageBuildState,
  claudeChanges: ClaudeFileChangeTracker<void>,
  sessionCwd?: string,
  options: ChatSessionModelBuildOptions = {},
  lineIndex = 0,
  pastedPromptResolver?: ClaudePastedPromptResolver,
  claudeTurnState?: ClaudeTurnBuildState,
): Promise<boolean> {
  if (isClaudeCrossSessionInboundRecord(obj)) {
    const idx = nextMessageIndex();
    const crossSessionMessage = extractClaudeCrossSessionMessage(obj);
    if (crossSessionMessage) {
      const projected = projectClaudeCrossSessionBody(crossSessionMessage.body);
      const ts = readTimestampIso(obj);
      items.push({
        type: "crossSessionMessage",
        source: "claude",
        provenance: crossSessionMessage.provenance,
        messageIndex: idx,
        ...(ts ? { timestampIso: ts } : {}),
        ...(crossSessionMessage.senderName ? { senderName: crossSessionMessage.senderName } : {}),
        body: projected.body,
        ...(projected.truncated ? { truncated: true } : {}),
      });
    }
    return true;
  }

  if (isClaudeTaskNotificationRecord(obj)) {
    items.push({
      type: "taskNotification",
      source: "claude",
      messageIndex: nextMessageIndex(),
      timestampIso: readTimestampIso(obj),
      ...projectClaudeTaskNotification(obj, options.includeNotificationDetails === true),
    });
    return true;
  }

  const reminder = extractClaudeSystemReminder(obj);
  if (reminder) {
    items.push({
      type: "systemReminder",
      source: "claude",
      messageIndex: nextMessageIndex(),
      timestampIso: readTimestampIso(obj),
      ...reminder,
    });
    return true;
  }

  const rawContent = getClaudeMessageContent(obj);
  const pastedPrompt = role === "user" ? await pastedPromptResolver?.resolve(obj, rawContent) : undefined;
  const controlContent = selectClaudeControlContent(rawContent, pastedPrompt);
  const ts = readTimestampIso(obj);
  const interruption = role === "user" ? extractClaudeRequestInterruptionContent(controlContent, obj) : null;
  if (interruption) {
    const turnId = resolveClaudeControlTurnId(claudeTurnState);
    const item: ChatSystemEventItem = {
      type: "systemEvent",
      kind: "requestInterrupted",
      source: "claude",
      scope: interruption.scope,
      ...(interruption.reason ? { reason: interruption.reason } : {}),
      ...(ts ? { timestampIso: ts } : {}),
      ...(turnId ? { turnId } : {}),
    };
    items.push(item);
    observeCodexItemTurn(claudeTurnState?.turnState, turnId, ts);
    markCodexTurnInterrupted(claudeTurnState?.turnState, turnId, ts, { itemBacked: true, lineIndex });
    if (claudeTurnState) claudeTurnState.pendingResumeTurnId = undefined;
    if (turnId) flushClaudeTurnPatchGroup(items, pendingPatchGroups, turnId, claudeTurnState?.turnState);
    return true;
  }

  const localCommandOutput = role === "user" ? extractClaudeLocalCommandOutputContent(controlContent) : null;
  if (localCommandOutput) {
    const turnId = claudeTurnState?.turnState.activeTurnId;
    const item: ChatSystemEventItem = {
      type: "systemEvent",
      kind: "localCommandOutput",
      source: "claude",
      output: localCommandOutput.output,
      ...(ts ? { timestampIso: ts } : {}),
      ...(turnId ? { turnId } : {}),
    };
    items.push(item);
    observeCodexItemTurn(claudeTurnState?.turnState, turnId, ts);
    return true;
  }

  const terminalOutput = extractClaudeTerminalOutput(obj, controlContent);
  if (terminalOutput) {
    const turnId = claudeTurnState?.turnState.activeTurnId;
    items.push({
      type: "systemEvent",
      kind: "terminalOutput",
      source: "claude",
      messageIndex: nextMessageIndex(),
      ...terminalOutput,
      ...(ts ? { timestampIso: ts } : {}),
      ...(turnId ? { turnId } : {}),
    });
    observeCodexItemTurn(claudeTurnState?.turnState, turnId, ts);
    return true;
  }

  const parsed = parseClaudeMessageContent(rawContent);
  const extracted = await extractClaudeMessageContent(rawContent, sessionCwd, toImageExtractionOptions(options.images), {
    role,
    pastedPrompt,
    record: obj,
    includeNotificationDetails: options.includeNotificationDetails === true,
  });
  const attachments = extracted.attachments;
  const text = normalizeText(extracted.text);
  const compactUserText = role === "user" ? extractClaudeCompactUserText(obj, text, pastedPrompt) : null;
  const turnResolution = resolveClaudeRecordTurnId(
    obj,
    role,
    compactUserText,
    attachments,
    parsed.toolResults,
    lineIndex,
    claudeTurnState,
  );
  const turnId = turnResolution.turnId;
  if (turnResolution.previousActiveTurnId) {
    flushClaudeTurnPatchGroup(
      items,
      pendingPatchGroups,
      turnResolution.previousActiveTurnId,
      claudeTurnState?.turnState,
    );
  }

  // Progress has independent anchors; it must never renumber existing messages or diffs.
  const progress = role === "assistant" ? extractClaudeProgress(obj, lineIndex) : [];
  const advisorEvents = role === "assistant" ? readClaudeAdvisorEvents(obj) : [];
  const firstVisibleProgress = progress.findIndex((entry) => entry.body || entry.kind === "redactedThinking");
  const appendProgress = (entry: (typeof progress)[number], index: number): void => {
    const uuid = !text && attachments.length === 0 && index === firstVisibleProgress ? readClaudeMessageUuid(obj?.uuid) : undefined;
    items.push({ type: "claudeProgress", source: "claude", kind: entry.kind,
      progressId: entry.progressId, body: entry.body,
      ...(entry.durationMs !== undefined ? { durationMs: entry.durationMs } : {}),
      ...(ts ? { timestampIso: ts } : {}), ...(turnId ? { turnId } : {}),
      ...(uuid ? { claudeMessageUuid: uuid } : {}),
    });
    observeCodexItemTurn(claudeTurnState?.turnState, turnId, ts);
  };
  const firstTextBlock = (progress.length > 0 || advisorEvents.length > 0) && Array.isArray(rawContent)
    ? rawContent.findIndex((block: any) => typeof block?.text === "string" && block.text.trim() && !isClaudeAdvisorBlock(block)) : -1;
  const toolBlockIndexes = Array.isArray(rawContent)
    ? rawContent.flatMap((block: any, index: number) => block?.type === "tool_use" ? [index] : []) : [];
  const includeDetails = shouldIncludeDetails(options);
  let progressCursor = 0;
  let advisorCursor = 0;
  const appendAnnotationsThrough = (blockIndex: number): void => {
    while (true) {
      const progressEntry = progress[progressCursor];
      const advisorEntry = advisorEvents[advisorCursor];
      if (progressEntry && progressEntry.blockIndex <= blockIndex &&
        (!advisorEntry || progressEntry.blockIndex < advisorEntry.blockIndex)) {
        appendProgress(progressEntry, progressCursor++);
        continue;
      }
      if (!advisorEntry || advisorEntry.blockIndex > blockIndex) return;
      advisorCursor += 1;
      const { status, text: advice, truncated } = advisorEntry;
      // Advisor card identities are independent of tool call IDs and message numbering.
      items.push({
        type: "tool",
        name: "advisor",
        advisor: { id: `claude-advisor:${lineIndex}:${advisorEntry.blockIndex}`, status, ...(truncated ? { truncated } : {}) },
        ...(turnId ? { turnId } : {}),
        ...(ts ? { timestampIso: ts } : {}),
        messageIndex: currentMessageIndex(),
        ...(advice ? (includeDetails ? { outputText: advice } : { detailsOmitted: true }) : {}),
      });
      observeCodexItemTurn(claudeTurnState?.turnState, turnId, ts);
    }
  };

  let pendingMessage: ChatMessageItem | undefined;
  if (text || attachments.length > 0) {
    const requestText = role === "user" ? compactUserText ?? text : undefined;
    const isCompactSummary = role === "user" && isClaudeCompactSummaryRecord(obj);
    const isContext = role === "user" && (isCompactSummary || (!compactUserText && attachments.length === 0));
    const idx = nextMessageIndex();
    assignAttachmentIds(attachments, `m${idx}`);
    const modelMeta = role === "assistant" ? extractClaudeMessageModelMeta(obj) : {};
    const claudeMessageUuid = role === "assistant" ? readClaudeMessageUuid(obj?.uuid) : undefined;

    pendingMessage = {
      type: "message",
      role,
      messageIndex: idx,
      ...(turnId ? { turnId } : {}),
      timestampIso: ts,
      ...modelMeta,
      text,
      requestText,
      ...(claudeMessageUuid ? { claudeMessageUuid } : {}),
      ...(extracted.isTerminalInput === true ? { isTerminalInput: true as const } : {}),
      ...(isCompactSummary ? { isClaudeCompactSummary: true as const } : {}),
      ...(attachments.length > 0 ? { attachments } : {}),
      isContext,
    };
  }
  // Allocate the legacy message number first, but interleave progress-bearing records by block order.
  const appendMessageThrough = (blockIndex: number): void => {
    if (!pendingMessage || firstTextBlock > blockIndex) return;
    appendAnnotationsThrough(firstTextBlock);
    items.push(pendingMessage);
    pendingMessage = undefined;
    observeCodexItemTurn(claudeTurnState?.turnState, turnId, ts);
  };

  const normalizedResults = claudeChanges.acceptResults(obj);
  for (let toolCallIndex = 0; toolCallIndex < parsed.toolCalls.length; toolCallIndex += 1) {
    appendMessageThrough(toolBlockIndexes[toolCallIndex] ?? Number.POSITIVE_INFINITY);
    appendAnnotationsThrough(toolBlockIndexes[toolCallIndex] ?? Number.POSITIVE_INFINITY);
    const toolCall = parsed.toolCalls[toolCallIndex]!;
    const name = normalizeText(toolCall.name ?? "") || "tool_use";
    const callId = toolCall.callId;
    const argumentsText = toolCall.argumentsText ? normalizeText(toolCall.argumentsText) : undefined;
    const messageIndex = currentMessageIndex();
    const hasDisplayableArguments = !includeDetails && hasUnnamedToolDetail(name, argumentsText);
    const tool: ChatToolItem = {
      type: "tool",
      messageIndex,
      ...(turnId ? { turnId } : {}),
      timestampIso: ts,
      name,
      callId,
      ...buildClaudeSentFiles(name, argumentsText, callId || `line:${lineIndex}:tool:${toolCallIndex}`),
      ...(includeDetails && argumentsText ? { argumentsText } : {}),
      ...(!includeDetails && hasText(argumentsText) ? { detailsOmitted: true } : {}),
      ...(hasDisplayableArguments ? { hasDisplayableDetails: true } : {}),
    };
    if (!includeDetails) tool.presentation = buildToolPresentation({ ...tool, argumentsText });
    items.push(tool);
    if (callId) toolByCallId.set(callId, { item: tool, hasDisplayableArguments });
    registerClaudeToolTurn(claudeTurnState, callId, turnId);
    observeCodexItemTurn(claudeTurnState?.turnState, turnId, ts);

    const operation = claudeChanges.register(
      toolCall,
      resolveClaudeToolCallId(callId, lineIndex, toolCallIndex),
      undefined,
    );
    if (operation) {
      const boundary = claudeTurnState?.bookmarkEditBoundary;
      if (boundary) {
        const explicitStart = turnId ? boundary.explicitTurnStarts.get(turnId) : undefined;
        // A user tool result can resolve to another turn through an old call mapping.
        if (role !== "assistant" || explicitStart === undefined || explicitStart <= boundary.lineIndex) boundary.hasUnprovenEdit = true;
      }
      const bookmarkGroupId = buildClaudePatchBookmarkGroupId(callId, lineIndex, toolCallIndex, messageIndex);
      const grouped = !!turnId && !!claudeTurnState;
      const key = grouped ? buildClaudeTurnPatchGroupKey(turnId!) : `claude-call:${operation.callId}`;
      const group: PendingPatchGroup = pendingPatchGroups.get(key) ?? {
        ...(grouped ? { turnId } : {}), bookmarkGroupId,
        messageIndex: messageIndex > 0 ? messageIndex : undefined,
        firstTimestampIso: ts, entries: [], totalAdded: 0, totalRemoved: 0, claudeOperations: [],
      };
      group.claudeOperations!.push(operation);
      group.lastTimestampIso = maxIsoTimestamp(group.lastTimestampIso ?? group.firstTimestampIso, ts);
      pendingPatchGroups.set(key, group);
      if (!grouped) {
        group.flushed = true;
        group.itemIndex = items.length;
        items.push(toPatchGroupItem(group));
      }
    }
  }

  appendMessageThrough(Number.POSITIVE_INFINITY);

  for (const toolResult of parsed.toolResults) {
    const outputText = normalizeText(toolResult.outputText ?? "");
    const execution = buildClaudeToolExecution(obj, toolResult.isError, normalizedResults.find(result => result.callId === toolResult.callId));
    attachOrPushToolOutput(items, toolByCallId, {
      callId: toolResult.callId,
      outputText,
      fallbackMessageIndex: currentMessageIndex(),
      turnId,
      timestampIso: ts,
      fallbackName: "tool_result",
      includeDetails,
      execution,
    });
    observeCodexItemTurn(claudeTurnState?.turnState, turnId, ts);
  }

  appendAnnotationsThrough(Number.POSITIVE_INFINITY);

  if (role === "assistant") {
    const usageItem = buildClaudeUsageItem(obj, currentMessageIndex(), ts, turnId);
    if (usageItem) {
      usageState.pendingClaudeUsage = {
        sourceId: getClaudeMessageId(obj),
        item: usageItem,
      };
    }
  }
  observeClaudeAssistantCompletion(obj, role, turnId, lineIndex, claudeTurnState);

  return true;
}

interface ChatMessageModelMeta {
  model?: string;
  effort?: string;
}

type MemoryCitationText = { text: string } | { textHash: string };

type MemoryCitationMatch = MemoryCitationText & { phase?: string; turnId?: string };
type MemoryCitationFact = MemoryCitationMatch & { citation?: ChatMemoryCitation };

interface MemoryCitationBuildState {
  pending?: MemoryCitationFact;
  lastAssistant?: MemoryCitationMatch & { itemIndex: number };
  activeTurnId?: string;
  closed?: boolean;
}

interface UsageBuildState {
  lastCodexUsageSignature?: string;
  lastClaudeUsageSignature?: string;
  seenCodexDurableResponseIds?: Set<string>;
  pendingCodexDurableUsagePairs?: PendingCodexDurableUsagePair[];
  pendingClaudeUsage?: {
    sourceId?: string;
    item: ChatUsageItem;
  };
}

interface PendingCodexDurableUsagePair {
  readonly lineIndex: number;
  readonly signature: string;
  readonly usageSignature: string;
  readonly item?: ChatUsageItem;
}

interface EnvironmentBuildState {
  lastSignature?: string;
}

interface TurnBuildEntry {
  id: string;
  status: ChatTurnStatus;
  creditBalance?: ChatCreditBalance;
  startedAtIso?: string;
  startedLineIndex?: number;
  completedAtIso?: string;
  terminalAtIso?: string;
  terminalLineIndex?: number;
  updatedAtIso?: string;
  restartStartedAtIso?: string;
}

interface PendingTurnTerminalStatus {
  status: ChatTurnStatus;
  timestampIso?: string;
  lineIndex?: number;
}

interface CompletedLatestFallbackBlock {
  causeTurnId: string;
  lineIndex?: number;
  timestampIso?: string;
}

interface TurnBuildState {
  entries: Map<string, TurnBuildEntry>;
  order: string[];
  terminalStatusByTurnId: Map<string, PendingTurnTerminalStatus>;
  completedLatestFallbackBlock?: CompletedLatestFallbackBlock;
  activeTurnId?: string;
  latestTurnId?: string;
}

interface PendingClaudeTurnCompletion {
  turnId: string;
  sourceId?: string;
  timestampIso?: string;
  lineIndex?: number;
}

interface ClaudeTurnBuildState {
  turnState: TurnBuildState;
  usedTurnIds: Set<string>;
  toolTurnIdByCallId: Map<string, string>;
  fallbackSequence: number;
  pendingCompletion?: PendingClaudeTurnCompletion;
  pendingResumeTurnId?: string;
  bookmarkEditBoundary?: { lineIndex: number; explicitTurnStarts: Map<string, number>; hasUnprovenEdit?: true };
}

interface ClaudeTurnResolution {
  turnId?: string;
  previousActiveTurnId?: string;
}

interface InterruptionBuildState {
  pendingCodexInterruptionItemIndex?: number;
}

function createTurnBuildState(): TurnBuildState {
  return {
    entries: new Map<string, TurnBuildEntry>(),
    order: [],
    terminalStatusByTurnId: new Map<string, PendingTurnTerminalStatus>(),
  };
}

function createClaudeTurnBuildState(turnState: TurnBuildState): ClaudeTurnBuildState {
  return {
    turnState,
    usedTurnIds: new Set<string>(),
    toolTurnIdByCallId: new Map<string, string>(),
    fallbackSequence: 0,
  };
}

function resolveClaudeControlTurnId(state: ClaudeTurnBuildState | undefined): string | undefined {
  if (!state) return undefined;
  return normalizeCodexTurnId(state.turnState.activeTurnId);
}

function resolveClaudeRecordTurnId(
  obj: any,
  role: "user" | "assistant",
  compactUserText: string | null,
  attachments: readonly ChatAttachment[],
  toolResults: readonly { callId?: string }[],
  lineIndex: number,
  state: ClaudeTurnBuildState | undefined,
): ClaudeTurnResolution {
  if (!state || obj?.isSidechain === true) return {};
  const timestampIso = readTimestampIso(obj);

  if (role === "assistant") {
    const resumedTurnId = activatePendingClaudeTurnResume(state, timestampIso, lineIndex);
    return { turnId: resumedTurnId ?? state.turnState.activeTurnId };
  }

  if (isClaudeHumanTurnStart(obj, compactUserText, attachments, toolResults.length > 0)) {
    const previousActiveTurnId = state.turnState.activeTurnId;
    const turnId = allocateClaudeTurnId(obj?.uuid, lineIndex, state);
    state.pendingResumeTurnId = undefined;
    startCodexTurn(state.turnState, turnId, timestampIso, lineIndex);
    if (state.bookmarkEditBoundary && obj?.type === "user" && state.turnState.activeTurnId === turnId) {
      state.bookmarkEditBoundary.explicitTurnStarts.set(turnId, lineIndex);
    }
    return {
      turnId,
      ...(previousActiveTurnId && previousActiveTurnId !== turnId ? { previousActiveTurnId } : {}),
    };
  }

  const notificationTurnId = resolveClaudeNotificationTurnId(attachments, state, lineIndex);
  if (notificationTurnId) {
    stageClaudeTurnResumeIfNeeded(state, notificationTurnId);
    return { turnId: notificationTurnId };
  }

  const toolResultTurnId = resolveClaudeToolResultTurnId(toolResults, state);
  return { turnId: toolResultTurnId ?? state.turnState.activeTurnId };
}

function allocateClaudeTurnId(rawUuid: unknown, lineIndex: number, state: ClaudeTurnBuildState): string {
  const uuid = normalizeClaudeTurnUuid(rawUuid);
  const safeLineIndex = Number.isSafeInteger(lineIndex) && lineIndex >= 0 ? Math.floor(lineIndex) : 0;
  const base = uuid ? `claude:${uuid}` : `claude:line:${safeLineIndex}`;
  if (!state.usedTurnIds.has(base)) {
    state.usedTurnIds.add(base);
    return base;
  }

  do {
    state.fallbackSequence = state.fallbackSequence >= Number.MAX_SAFE_INTEGER ? 1 : state.fallbackSequence + 1;
    const candidate = `${base}:line:${safeLineIndex}:${state.fallbackSequence}`.slice(0, 256);
    if (!state.usedTurnIds.has(candidate)) {
      state.usedTurnIds.add(candidate);
      return candidate;
    }
  } while (state.fallbackSequence < Number.MAX_SAFE_INTEGER);

  const fallback = `claude:fallback:${safeLineIndex}`;
  state.usedTurnIds.add(fallback);
  return fallback;
}

function normalizeClaudeTurnUuid(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(trimmed)) return undefined;
  return trimmed.toLowerCase();
}

function normalizeClaudeCorrelationId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 512 || /[\u0000-\u001f\u007f]/u.test(trimmed)) return undefined;
  return trimmed;
}

function registerClaudeToolTurn(
  state: ClaudeTurnBuildState | undefined,
  rawCallId: unknown,
  turnId: string | undefined,
): void {
  if (!state || !turnId) return;
  const callId = normalizeClaudeCorrelationId(rawCallId);
  if (callId) state.toolTurnIdByCallId.set(callId, turnId);
}

function resolveClaudeNotificationTurnId(
  attachments: readonly ChatAttachment[],
  state: ClaudeTurnBuildState,
  lineIndex: number,
): string | undefined {
  let hasNotification = false;
  for (const attachment of attachments) {
    if (attachment.type !== "notification") continue;
    hasNotification = true;
    // Even a currently unmapped call may have belonged to an older turn in 3.0.0.
    if (state.bookmarkEditBoundary) state.bookmarkEditBoundary.lineIndex = lineIndex;
    const toolUseId = normalizeClaudeCorrelationId(attachment.toolUseId);
    const mappedTurnId = toolUseId ? state.toolTurnIdByCallId.get(toolUseId) : undefined;
    if (mappedTurnId) return mappedTurnId;
  }
  return hasNotification ? state.turnState.activeTurnId ?? state.turnState.latestTurnId : undefined;
}

function resolveClaudeToolResultTurnId(
  toolResults: readonly { callId?: string }[],
  state: ClaudeTurnBuildState,
): string | undefined {
  for (const toolResult of toolResults) {
    const callId = normalizeClaudeCorrelationId(toolResult.callId);
    const mappedTurnId = callId ? state.toolTurnIdByCallId.get(callId) : undefined;
    if (mappedTurnId) return mappedTurnId;
  }
  return undefined;
}

function stageClaudeTurnResumeIfNeeded(state: ClaudeTurnBuildState, turnId: string): void {
  const entry = state.turnState.entries.get(turnId);
  if (!entry) return;
  if (state.turnState.activeTurnId === turnId) return;
  if (entry.status !== "interrupted" && entry.status !== "rolledBack") state.pendingResumeTurnId = turnId;
}

function activatePendingClaudeTurnResume(
  state: ClaudeTurnBuildState,
  timestampIso: string | undefined,
  lineIndex: number,
): string | undefined {
  const turnId = state.pendingResumeTurnId;
  state.pendingResumeTurnId = undefined;
  if (!turnId) return undefined;
  const entry = state.turnState.entries.get(turnId);
  if (!entry || entry.status === "interrupted" || entry.status === "rolledBack") return undefined;

  if (entry.status === "completed") {
    entry.status = "incomplete";
    delete entry.completedAtIso;
    delete entry.terminalAtIso;
    delete entry.terminalLineIndex;
    state.turnState.terminalStatusByTurnId.delete(turnId);
  }
  setTurnUpdatedAt(entry, timestampIso);
  state.turnState.activeTurnId = turnId;
  state.turnState.latestTurnId = turnId;
  clearCompletedLatestFallbackBlock(state.turnState);
  if (typeof entry.startedLineIndex !== "number") setTurnStartedLineIndex(entry, lineIndex);
  return turnId;
}

function getClaudeAssistantResponseId(obj: any): string | undefined {
  return normalizeClaudeCorrelationId(obj?.message?.id ?? obj?.requestId);
}

function finalizePendingClaudeCompletionIfNeeded(
  obj: any,
  lineIndex: number,
  state: ClaudeTurnBuildState | undefined,
): string | undefined {
  const pending = state?.pendingCompletion;
  if (!state || !pending) return undefined;
  const role = detectClaudeMessageRole(obj);
  const sourceId = role === "assistant" ? getClaudeAssistantResponseId(obj) : undefined;
  if (sourceId && pending.sourceId && sourceId === pending.sourceId) {
    pending.timestampIso = maxIsoTimestamp(pending.timestampIso, readTimestampIso(obj));
    pending.lineIndex = maxLineIndex(pending.lineIndex, lineIndex);
    return undefined;
  }
  return finalizePendingClaudeCompletion(state);
}

function finalizePendingClaudeCompletion(state: ClaudeTurnBuildState | undefined): string | undefined {
  const pending = state?.pendingCompletion;
  if (!state || !pending) return undefined;
  state.pendingCompletion = undefined;
  markCodexTurnCompleted(state.turnState, pending.turnId, pending.timestampIso, {
    lineIndex: pending.lineIndex,
  });
  return pending.turnId;
}

function observeClaudeAssistantCompletion(
  obj: any,
  role: "user" | "assistant",
  turnId: string | undefined,
  lineIndex: number,
  state: ClaudeTurnBuildState | undefined,
): void {
  if (!state || role !== "assistant" || !turnId || obj?.isSidechain === true) return;
  if (obj?.message?.stop_reason !== "end_turn") return;
  const sourceId = getClaudeAssistantResponseId(obj);
  const timestampIso = readTimestampIso(obj);
  const pending = state.pendingCompletion;
  if (pending && pending.turnId === turnId && pending.sourceId && sourceId === pending.sourceId) {
    pending.timestampIso = maxIsoTimestamp(pending.timestampIso, timestampIso);
    pending.lineIndex = maxLineIndex(pending.lineIndex, lineIndex);
    return;
  }
  state.pendingCompletion = {
    turnId,
    ...(sourceId ? { sourceId } : {}),
    ...(timestampIso ? { timestampIso } : {}),
    ...(Number.isSafeInteger(lineIndex) && lineIndex >= 0 ? { lineIndex: Math.floor(lineIndex) } : {}),
  };
}

function hasVisibleConversationMessage(items: readonly ChatTimelineItem[]): boolean {
  return items.some(
    (item) =>
      item.type === "message" &&
      (item.role === "assistant" || (item.role === "user" && item.isContext !== true)),
  );
}

function readCodexRecordTurnId(obj: any): string | undefined {
  return normalizeCodexTurnId(obj?.payload?.turn_id ?? obj?.payload?.turnId ?? obj?.turn_id ?? obj?.turnId);
}

function normalizeCodexTurnId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const cleaned = trimmed.replace(/[\u0000-\u001f\u007f]/gu, "");
  return cleaned ? cleaned.slice(0, 256) : undefined;
}

function resolveCodexTurnIdForItem(obj: any, state: TurnBuildState | undefined): string | undefined {
  if (!state) return undefined;
  return readCodexRecordTurnId(obj) ?? state.activeTurnId;
}

function resolveCodexUsageTurnId(
  obj: any,
  state: TurnBuildState | undefined,
  lineIndex?: number,
): string | undefined {
  // Keep durable/legacy pairing independent from the optional turn-timeline presentation state.
  const explicitTurnId = readCodexRecordTurnId(obj);
  if (explicitTurnId) return explicitTurnId;
  if (!state) return undefined;
  if (state.activeTurnId) return state.activeTurnId;
  if (isCompletedLatestFallbackBlocked(state, lineIndex)) return undefined;
  const latestTurnId = state.latestTurnId;
  const latestTurn = latestTurnId ? state.entries.get(latestTurnId) : undefined;
  return latestTurn && latestTurn.status === "completed" ? latestTurn.id : undefined;
}

function setCompletedLatestFallbackBlock(
  state: TurnBuildState | undefined,
  causeTurnId: string | undefined,
  timestampIso: string | undefined,
  lineIndex?: number,
): void {
  if (!state || !causeTurnId) return;
  state.completedLatestFallbackBlock = {
    causeTurnId,
    ...(typeof lineIndex === "number" && Number.isFinite(lineIndex) ? { lineIndex } : {}),
    ...(timestampIso ? { timestampIso } : {}),
  };
}

function clearCompletedLatestFallbackBlock(state: TurnBuildState | undefined): void {
  if (!state) return;
  state.completedLatestFallbackBlock = undefined;
}

function clearCompletedLatestFallbackBlockForCause(state: TurnBuildState | undefined, causeTurnId: string | undefined): void {
  if (!state) return;
  const normalizedCauseTurnId = normalizeCodexTurnId(causeTurnId);
  const blockCauseTurnId = normalizeCodexTurnId(state.completedLatestFallbackBlock?.causeTurnId);
  if (!normalizedCauseTurnId || !blockCauseTurnId || normalizedCauseTurnId !== blockCauseTurnId) return;
  state.completedLatestFallbackBlock = undefined;
}

function isCompletedLatestFallbackBlocked(state: TurnBuildState, lineIndex?: number): boolean {
  const block = state.completedLatestFallbackBlock;
  if (!block) return false;
  if (typeof block.lineIndex === "number" && typeof lineIndex === "number" && lineIndex < block.lineIndex) return false;
  return true;
}

function ensureCodexTurn(state: TurnBuildState, turnId: string | undefined, fallbackStatus: ChatTurnStatus): TurnBuildEntry | null {
  if (!turnId) return null;
  const existing = state.entries.get(turnId);
  if (existing) return existing;

  const entry: TurnBuildEntry = {
    id: turnId,
    status: fallbackStatus,
  };
  state.entries.set(turnId, entry);
  state.order.push(turnId);
  return entry;
}

function setTurnUpdatedAt(entry: TurnBuildEntry, timestampIso: string | undefined): void {
  if (!timestampIso) return;
  entry.updatedAtIso = maxIsoTimestamp(entry.updatedAtIso, timestampIso);
}

function getTurnTerminalStatusPriority(status: ChatTurnStatus | undefined): number {
  if (status === "rolledBack") return 4;
  if (status === "interrupted") return 3;
  if (status === "failed") return 2;
  if (status === "completed") return 1;
  return 0;
}

function applyTurnTerminalStatus(
  entry: TurnBuildEntry,
  status: ChatTurnStatus,
  timestampIso: string | undefined,
  lineIndex?: number,
): void {
  const priority = getTurnTerminalStatusPriority(status);
  if (priority > 0 && priority >= getTurnTerminalStatusPriority(entry.status)) {
    if (status === "failed" && entry.status !== "failed") entry.completedAtIso = timestampIso;
    else if ((status === "completed" || status === "failed") && !entry.completedAtIso) entry.completedAtIso = timestampIso;
    entry.status = status;
    entry.terminalAtIso = maxIsoTimestamp(entry.terminalAtIso, timestampIso);
    setTurnTerminalLineIndex(entry, lineIndex);
  }
  setTurnUpdatedAt(entry, timestampIso);
}

function applyTurnSummaryTerminalStatus(
  summary: ChatTurnSummary,
  status: ChatTurnStatus,
  timestampIso: string | undefined,
): void {
  const priority = getTurnTerminalStatusPriority(status);
  if (priority > 0 && priority >= getTurnTerminalStatusPriority(summary.status)) {
    if (status === "failed" && summary.status !== "failed") summary.completedAtIso = timestampIso;
    else if ((status === "completed" || status === "failed") && !summary.completedAtIso) summary.completedAtIso = timestampIso;
    summary.status = status;
  }
  if (timestampIso) summary.updatedAtIso = maxIsoTimestamp(summary.updatedAtIso, timestampIso);
}

function recordPendingTurnTerminalStatus(
  state: TurnBuildState,
  turnId: string | undefined,
  status: ChatTurnStatus,
  timestampIso: string | undefined,
  lineIndex?: number,
): void {
  if (!turnId) return;
  const current = state.terminalStatusByTurnId.get(turnId);
  if (current && getTurnTerminalStatusPriority(current.status) > getTurnTerminalStatusPriority(status)) return;
  const nextLineIndex = maxLineIndex(current?.lineIndex, lineIndex);
  state.terminalStatusByTurnId.set(turnId, {
    status,
    timestampIso: current && current.status === status ? maxIsoTimestamp(current.timestampIso, timestampIso) : timestampIso,
    ...(typeof nextLineIndex === "number" ? { lineIndex: nextLineIndex } : {}),
  });
}

function applyPendingTurnTerminalStatus(state: TurnBuildState, entry: TurnBuildEntry): void {
  const pending = state.terminalStatusByTurnId.get(entry.id);
  if (!pending) return;
  applyTurnTerminalStatus(entry, pending.status, pending.timestampIso, pending.lineIndex);
}

function observeCodexItemTurn(
  state: TurnBuildState | undefined,
  turnId: string | undefined,
  timestampIso: string | undefined,
): TurnBuildEntry | null {
  if (!state || !turnId) return null;
  const entry = ensureCodexTurn(state, turnId, "unknown");
  if (!entry) return null;
  applyPendingTurnTerminalStatus(state, entry);
  setTurnUpdatedAt(entry, timestampIso);
  state.latestTurnId = entry.id;
  clearCompletedLatestFallbackBlockForCause(state, entry.id);
  return entry;
}

function startCodexTurn(
  state: TurnBuildState | undefined,
  turnId: string | undefined,
  timestampIso: string | undefined,
  lineIndex?: number,
): void {
  if (!state) return;
  if (!turnId) {
    state.activeTurnId = undefined;
    clearCompletedLatestFallbackBlock(state);
    return;
  }
  const entry = ensureCodexTurn(state, turnId, "incomplete");
  if (!entry) return;
  const pending = state.terminalStatusByTurnId.get(entry.id);
  if (pending?.status === "failed") applyPendingTurnTerminalStatus(state, entry);
  const isTerminal = getTurnTerminalStatusPriority(entry.status) > 0;
  const terminalReferenceIso = entry.terminalAtIso ?? entry.completedAtIso ?? entry.updatedAtIso ?? entry.startedAtIso;
  const timestampComparison = compareIsoTimestamps(timestampIso, terminalReferenceIso);
  const canRestart =
    !isTerminal ||
    timestampComparison === 1 ||
    (timestampComparison === null && isLineIndexClearlyNewer(lineIndex, entry.terminalLineIndex));
  if (!canRestart) {
    if (state.activeTurnId === entry.id) state.activeTurnId = undefined;
    return;
  }

  if (isTerminal || compareIsoTimestamps(timestampIso, pending?.timestampIso) === 1) {
    entry.restartStartedAtIso = maxIsoTimestamp(entry.restartStartedAtIso, timestampIso);
  }
  entry.status = "incomplete";
  entry.startedAtIso = timestampIso ?? entry.startedAtIso;
  setTurnStartedLineIndex(entry, lineIndex);
  delete entry.completedAtIso;
  delete entry.terminalAtIso;
  delete entry.terminalLineIndex;
  state.terminalStatusByTurnId.delete(entry.id);
  setTurnUpdatedAt(entry, timestampIso);
  state.activeTurnId = entry.id;
  state.latestTurnId = entry.id;
  clearCompletedLatestFallbackBlock(state);
}

function observeCodexContextTurn(state: TurnBuildState | undefined, turnId: string | undefined, timestampIso: string | undefined): void {
  if (!state) return;
  if (!turnId || state.activeTurnId !== turnId) return;
  const entry = state.entries.get(turnId);
  if (!entry || entry.status !== "incomplete") return;
  setTurnUpdatedAt(entry, timestampIso);
}

type TurnTerminalUpdateResult = "updated" | "pending" | "ignoredNoTurnId" | "ignoredUnknown";

function markCodexTurnCompleted(
  state: TurnBuildState | undefined,
  turnId: string | undefined,
  timestampIso: string | undefined,
  options: { lineIndex?: number; recordPending?: boolean; status?: "completed" | "failed" } = {},
): TurnTerminalUpdateResult {
  if (!state) return "ignoredNoTurnId";
  if (!turnId) return "ignoredNoTurnId";
  const status = options.status ?? "completed";
  const entry = state.entries.get(turnId);
  if (!entry) {
    if (options.recordPending === true) {
      recordPendingTurnTerminalStatus(state, turnId, status, timestampIso, options.lineIndex);
      setCompletedLatestFallbackBlock(state, turnId, timestampIso, options.lineIndex);
      if (state.activeTurnId === turnId) state.activeTurnId = undefined;
      return "pending";
    }
    if (state.activeTurnId === turnId) state.activeTurnId = undefined;
    return "ignoredUnknown";
  }
  applyTurnTerminalStatus(entry, status, timestampIso, options.lineIndex);
  if (state.activeTurnId === entry.id) state.activeTurnId = undefined;
  state.latestTurnId = entry.id;
  clearCompletedLatestFallbackBlock(state);
  return "updated";
}

function markCodexTurnInterrupted(
  state: TurnBuildState | undefined,
  turnId: string | undefined,
  timestampIso: string | undefined,
  options: { itemBacked?: boolean; lineIndex?: number } = {},
): void {
  if (!state) return;
  if (!turnId) return;
  const entry = state.entries.get(turnId);
  if (!entry) {
    if (options.itemBacked === true) {
      recordPendingTurnTerminalStatus(state, turnId, "interrupted", timestampIso, options.lineIndex);
      setCompletedLatestFallbackBlock(state, turnId, timestampIso, options.lineIndex);
    }
    if (state.activeTurnId === turnId) state.activeTurnId = undefined;
    return;
  }
  applyTurnTerminalStatus(entry, "interrupted", timestampIso, options.lineIndex);
  if (state.activeTurnId === entry.id) state.activeTurnId = undefined;
  state.latestTurnId = entry.id;
  clearCompletedLatestFallbackBlock(state);
}

function markCodexTurnRolledBack(
  state: TurnBuildState | undefined,
  turnId: string | undefined,
  timestampIso: string | undefined,
  options: { itemBacked?: boolean; lineIndex?: number; recordPending?: boolean } = {},
): void {
  if (!state) return;
  if (!turnId) return;
  const entry = state.entries.get(turnId);
  if (!entry) {
    if (options.itemBacked === true || options.recordPending === true) {
      recordPendingTurnTerminalStatus(state, turnId, "rolledBack", timestampIso, options.lineIndex);
      setCompletedLatestFallbackBlock(state, turnId, timestampIso, options.lineIndex);
    }
    if (state.activeTurnId === turnId) state.activeTurnId = undefined;
    return;
  }
  applyTurnTerminalStatus(entry, "rolledBack", timestampIso, options.lineIndex);
  if (state.activeTurnId === entry.id) state.activeTurnId = undefined;
  state.latestTurnId = entry.id;
  clearCompletedLatestFallbackBlock(state);
}

function finalizeTurns(
  items: ChatTimelineItem[],
  state: TurnBuildState,
): { turns: ChatTurnSummary[]; activeTurnId?: string; latestTurnId?: string } {
  for (const item of items) {
    const turnId = getTimelineItemTurnId(item);
    if (turnId && isMeaningfulTurnTimelineItem(item)) ensureCodexTurn(state, turnId, "unknown");
  }

  const summariesById = new Map<string, ChatTurnSummary>();
  for (const [turnIndex, turnId] of state.order.entries()) {
    const entry = state.entries.get(turnId);
    if (!entry) continue;
    summariesById.set(turnId, {
      id: entry.id,
      sequenceNumber: turnIndex + 1,
      status: entry.status,
      ...(entry.creditBalance ? { creditBalance: entry.creditBalance } : {}),
      ...(entry.startedAtIso ? { startedAtIso: entry.startedAtIso } : {}),
      ...(entry.completedAtIso ? { completedAtIso: entry.completedAtIso } : {}),
      ...(entry.updatedAtIso ? { updatedAtIso: entry.updatedAtIso } : {}),
      itemCount: 0,
      messageCount: 0,
      toolCount: 0,
      patchGroupCount: 0,
      patchEntryCount: 0,
      usageRecordCount: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      systemEventCount: 0,
    });
  }

  for (const [itemIndex, item] of items.entries()) {
    const turnId = getTimelineItemTurnId(item);
    if (!turnId) continue;
    const summary = summariesById.get(turnId);
    if (!summary) continue;
    const meaningful = isMeaningfulTurnTimelineItem(item);
    if (!meaningful) continue;

    if (typeof summary.firstItemIndex !== "number") summary.firstItemIndex = itemIndex;
    summary.lastItemIndex = itemIndex;
    summary.itemCount += 1;
    summary.updatedAtIso = maxIsoTimestamp(summary.updatedAtIso, item.timestampIso);

    if (item.type === "message") {
      summary.messageCount += 1;
      if (typeof item.messageIndex === "number") {
        if (typeof summary.firstMessageIndex !== "number") summary.firstMessageIndex = item.messageIndex;
        summary.lastMessageIndex = item.messageIndex;
      }
    } else if (item.type === "tool" && !item.advisor) {
      summary.toolCount += 1;
    } else if (item.type === "patchGroup") {
      summary.patchGroupCount += 1;
      summary.patchEntryCount += Math.max(0, item.entryCount || item.entries?.length || 0);
    } else if (item.type === "usage") {
      summary.usageRecordCount += 1;
      addTurnTokenUsage(summary, item.usage);
    } else if (item.type === "systemEvent") {
      summary.systemEventCount += 1;
    }
  }

  for (const [turnId, pending] of state.terminalStatusByTurnId.entries()) {
    const summary = summariesById.get(turnId);
    if (!summary || summary.itemCount <= 0) continue;
    applyTurnSummaryTerminalStatus(summary, pending.status, pending.timestampIso);
  }

  const candidateActiveTurnId =
    state.activeTurnId && summariesById.get(state.activeTurnId) ? normalizeCodexTurnId(state.activeTurnId) : undefined;
  const visibleTurns = state.order
    .map((turnId) => summariesById.get(turnId))
    .filter(
      (summary): summary is ChatTurnSummary =>
        !!summary &&
        (summary.itemCount > 0 || (!!candidateActiveTurnId && summary.id === candidateActiveTurnId)),
    );
  const activeTurnId =
    candidateActiveTurnId && visibleTurns.some((summary) => summary.id === candidateActiveTurnId)
      ? candidateActiveTurnId
      : undefined;
  const latestTurn = visibleTurns
    .filter((summary) => summary.itemCount > 0)
    .reduce<ChatTurnSummary | undefined>((latest, summary) => {
      if (!latest) return summary;
      const latestIndex = typeof latest.lastItemIndex === "number" ? latest.lastItemIndex : -1;
      const summaryIndex = typeof summary.lastItemIndex === "number" ? summary.lastItemIndex : -1;
      return summaryIndex >= latestIndex ? summary : latest;
    }, undefined);
  return {
    turns: visibleTurns,
    ...(activeTurnId ? { activeTurnId } : {}),
    ...(latestTurn ? { latestTurnId: latestTurn.id } : {}),
  };
}

function getTimelineItemTurnId(item: ChatTimelineItem | undefined): string | undefined {
  if (!item || typeof item !== "object") return undefined;
  if (!("turnId" in item)) return undefined;
  return normalizeCodexTurnId((item as { turnId?: unknown }).turnId);
}

function isMeaningfulTurnTimelineItem(item: ChatTimelineItem | undefined): boolean {
  if (!item || typeof item !== "object") return false;
  return (
    item.type === "message" ||
    item.type === "claudeProgress" ||
    item.type === "tool" ||
    item.type === "patchGroup" ||
    item.type === "usage" ||
    item.type === "systemEvent"
  );
}

function addTurnTokenUsage(summary: ChatTurnSummary, usage: ChatTokenUsage | undefined): void {
  if (!usage) return;
  const inputTokens = normalizeTokenTotal(usage.inputTokens);
  const outputTokens = normalizeTokenTotal(usage.outputTokens);
  const totalTokens = normalizeTokenTotal(usage.totalTokens);
  if (typeof inputTokens === "number") summary.inputTokens += inputTokens;
  if (typeof outputTokens === "number") summary.outputTokens += outputTokens;
  if (typeof totalTokens === "number") {
    summary.totalTokens += totalTokens;
    return;
  }
  if (typeof inputTokens === "number" || typeof outputTokens === "number") {
    summary.totalTokens += (inputTokens ?? 0) + (outputTokens ?? 0);
  }
}

function normalizeTokenTotal(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.floor(value));
}

function maxIsoTimestamp(current: string | undefined, next: string | undefined): string | undefined {
  if (!current) return next;
  if (!next) return current;
  const currentMs = Date.parse(current);
  const nextMs = Date.parse(next);
  if (!Number.isFinite(currentMs)) return next;
  if (!Number.isFinite(nextMs)) return current;
  return nextMs > currentMs ? next : current;
}

function compareIsoTimestamps(candidate: string | undefined, reference: string | undefined): -1 | 0 | 1 | null {
  if (!candidate || !reference) return null;
  const candidateMs = Date.parse(candidate);
  const referenceMs = Date.parse(reference);
  if (!Number.isFinite(candidateMs) || !Number.isFinite(referenceMs)) return null;
  if (candidateMs > referenceMs) return 1;
  if (candidateMs < referenceMs) return -1;
  return 0;
}

function maxLineIndex(current: number | undefined, next: number | undefined): number | undefined {
  const currentSafe = typeof current === "number" && Number.isFinite(current) ? Math.max(0, Math.floor(current)) : undefined;
  const nextSafe = typeof next === "number" && Number.isFinite(next) ? Math.max(0, Math.floor(next)) : undefined;
  if (currentSafe === undefined) return nextSafe;
  if (nextSafe === undefined) return currentSafe;
  return Math.max(currentSafe, nextSafe);
}

function setTurnStartedLineIndex(entry: TurnBuildEntry, lineIndex: number | undefined): void {
  const next = maxLineIndex(entry.startedLineIndex, lineIndex);
  if (typeof next === "number") entry.startedLineIndex = next;
}

function setTurnTerminalLineIndex(entry: TurnBuildEntry, lineIndex: number | undefined): void {
  const next = maxLineIndex(entry.terminalLineIndex, lineIndex);
  if (typeof next === "number") entry.terminalLineIndex = next;
}

function isLineIndexClearlyNewer(candidate: number | undefined, reference: number | undefined): boolean {
  if (typeof candidate !== "number" || typeof reference !== "number") return false;
  if (!Number.isFinite(candidate) || !Number.isFinite(reference)) return false;
  return Math.floor(candidate) > Math.floor(reference);
}

function closeCodexInterruptionWindow(state: InterruptionBuildState): void {
  state.pendingCodexInterruptionItemIndex = undefined;
}

function buildCodexInterruptionFromRaw(obj: any, fallbackTurnId?: string): ChatSystemEventItem {
  return {
    type: "systemEvent",
    kind: "requestInterrupted",
    source: "codex",
    scope: "request",
    timestampIso: readTimestampIso(obj),
    ...(fallbackTurnId ? { turnId: fallbackTurnId } : {}),
  };
}

function buildCodexInterruptionFromEvent(obj: any, fallbackTurnId?: string): ChatSystemEventItem {
  const reason = typeof obj?.payload?.reason === "string" ? obj.payload.reason.trim() : "";
  const turnId = readCodexRecordTurnId(obj) ?? fallbackTurnId;
  const durationMs = normalizeOptionalNonNegativeSafeInteger(obj?.payload?.duration_ms);
  return {
    type: "systemEvent",
    kind: "requestInterrupted",
    source: "codex",
    scope: "request",
    timestampIso: readTimestampIso(obj),
    ...(reason ? { reason } : {}),
    ...(typeof durationMs === "number" ? { durationMs } : {}),
    ...(turnId ? { turnId } : {}),
  };
}

function appendOrMergeCodexInterruption(
  items: ChatTimelineItem[],
  state: InterruptionBuildState,
  next: ChatSystemEventItem,
): void {
  const pending = getPendingCodexInterruption(items, state);
  if (pending && canMergeCodexInterruption(pending, next)) {
    mergeSystemEventItem(pending, next);
    return;
  }
  items.push(next);
  state.pendingCodexInterruptionItemIndex = items.length - 1;
}

function mergeCodexRollbackIntoInterruption(
  items: ChatTimelineItem[],
  state: InterruptionBuildState,
  obj: any,
  fallbackTurnId?: string,
): ChatSystemEventItem | null {
  if (state.pendingCodexInterruptionItemIndex !== items.length - 1) return null;
  const pending = getPendingCodexInterruption(items, state);
  if (!pending) return null;
  if (!canMergeCodexRollback(pending, obj, fallbackTurnId)) return null;
  pending.rolledBack = true;
  if (!pending.turnId && fallbackTurnId) pending.turnId = fallbackTurnId;
  const rolledBackTurns = readFirstNonNegativeSafeInteger([
    obj?.payload?.rolled_back_turns,
    obj?.payload?.rolledBackTurns,
    obj?.payload?.turn_count,
    obj?.payload?.turns,
  ]);
  if (typeof rolledBackTurns === "number") pending.rolledBackTurns = rolledBackTurns;
  return pending;
}

function getPendingCodexInterruption(
  items: ChatTimelineItem[],
  state: InterruptionBuildState,
): ChatSystemEventItem | null {
  const index = state.pendingCodexInterruptionItemIndex;
  if (typeof index !== "number" || index < 0 || index >= items.length) return null;
  const item = items[index];
  return item?.type === "systemEvent" && item.kind === "requestInterrupted" && item.source === "codex" ? item : null;
}

function canMergeCodexInterruption(current: ChatSystemEventItem, next: ChatSystemEventItem): boolean {
  const currentTurnId = typeof current.turnId === "string" ? current.turnId.trim() : "";
  const nextTurnId = typeof next.turnId === "string" ? next.turnId.trim() : "";
  return !currentTurnId || !nextTurnId || currentTurnId === nextTurnId;
}

function canMergeCodexRollback(current: ChatSystemEventItem, obj: any, fallbackTurnId?: string): boolean {
  const currentTurnId = typeof current.turnId === "string" ? current.turnId.trim() : "";
  const rollbackTurnId = readCodexRecordTurnId(obj) ?? fallbackTurnId ?? "";
  return !currentTurnId || !rollbackTurnId || currentTurnId === rollbackTurnId;
}

function mergeSystemEventItem(target: ChatSystemEventItem, source: ChatSystemEventItem): void {
  if (!target.timestampIso && source.timestampIso) target.timestampIso = source.timestampIso;
  if (!target.reason && source.reason) target.reason = source.reason;
  if (typeof target.durationMs !== "number" && typeof source.durationMs === "number") target.durationMs = source.durationMs;
  if (!target.turnId && source.turnId) target.turnId = source.turnId;
  if (!target.scope && source.scope) target.scope = source.scope;
  if (source.rolledBack === true) target.rolledBack = true;
  if (typeof target.rolledBackTurns !== "number" && typeof source.rolledBackTurns === "number") {
    target.rolledBackTurns = source.rolledBackTurns;
  }
}

function readTimestampIso(obj: any): string | undefined {
  const timestamp =
    typeof obj?.timestamp === "string"
      ? obj.timestamp.trim()
      : typeof obj?.payload?.timestamp === "string"
        ? obj.payload.timestamp.trim()
        : typeof obj?.message?.timestamp === "string"
          ? obj.message.timestamp.trim()
          : "";
  return timestamp || undefined;
}

function normalizeCitationPhase(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 && value.length <= 64 ? value : undefined;
}

function citationMessagesMatch(left: MemoryCitationMatch, right: MemoryCitationMatch): boolean {
  if ((left.phase && right.phase && left.phase !== right.phase) ||
    (left.turnId && right.turnId && left.turnId !== right.turnId)) return false;
  if ("text" in left && "text" in right) return left.text === right.text;
  const hash = (value: MemoryCitationText): string => "textHash" in value ? value.textHash : hashCodexAnswerText(value.text);
  return hash(left) === hash(right);
}

function resetMemoryCitationState(state: MemoryCitationBuildState, closed: boolean): void {
  state.pending = undefined;
  state.lastAssistant = undefined;
  state.closed = closed;
}

function rememberAssistantCitationTarget(
  state: MemoryCitationBuildState, item: ChatMessageItem, itemIndex: number, phase: unknown, turnId?: string, textHash?: string,
): void {
  state.closed = false;
  state.lastAssistant = { itemIndex, ...(textHash ? { textHash } : { text: item.text }), phase: normalizeCitationPhase(phase), turnId };
}

function takePendingMemoryCitation(
  state: MemoryCitationBuildState, target: MemoryCitationMatch,
): MemoryCitationFact | undefined {
  const pending = state.pending;
  // A pending event may match the next response, but must never drift to a later message.
  state.pending = undefined;
  return pending && citationMessagesMatch(pending, target) ? pending : undefined;
}

function attachMemoryCitationToLastAssistant(
  items: ChatTimelineItem[],
  state: MemoryCitationBuildState,
  fact: MemoryCitationFact,
  currentMessageIndex: number,
): boolean {
  const target = state.lastAssistant;
  if (!target || !citationMessagesMatch(target, fact)) return false;
  const index = target.itemIndex;
  if (typeof index !== "number" || index < 0 || index >= items.length) return false;
  const item = items[index];
  if (!item || item.type !== "message" || item.role !== "assistant") return false;
  if (item.messageIndex !== currentMessageIndex) return false;
  if (!item.codexAnswerRestricted && fact.citation) item.memoryCitation ??= fact.citation;
  state.pending = undefined;
  return true;
}

function updateCodexTurnMeta(obj: any, meta: ChatMessageModelMeta, turnState: TurnBuildState | undefined): boolean {
  if (obj?.type !== "turn_context" || !obj?.payload || typeof obj.payload !== "object") return false;

  const model = normalizeModelMetaValue(obj.payload.model);
  const effort = normalizeModelMetaValue(obj.payload.effort);
  const turnId = readCodexRecordTurnId(obj);
  meta.model = model;
  meta.effort = effort;
  observeCodexContextTurn(turnState, turnId, readTimestampIso(obj));
  return true;
}

function toMessageModelMeta(meta: ChatMessageModelMeta): ChatMessageModelMeta {
  return {
    ...(meta.model ? { model: meta.model } : {}),
    ...(meta.effort ? { effort: meta.effort } : {}),
  };
}

function extractClaudeMessageModelMeta(obj: any): ChatMessageModelMeta {
  const model = normalizeModelMetaValue(obj?.message?.model ?? obj?.model);
  return model ? { model } : {};
}

function normalizeModelMetaValue(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 80) : undefined;
}

function appendEnvironmentSnapshotIfChanged(
  obj: any,
  items: ChatTimelineItem[],
  state: EnvironmentBuildState,
  currentMessageIndex: () => number,
  currentTurnId: () => string | undefined,
): void {
  const snapshot = extractEnvironmentSnapshot(obj);
  if (!snapshot) return;

  const signature = buildEnvironmentSignature(snapshot);
  if (!signature || signature === state.lastSignature) return;
  state.lastSignature = signature;
  items.push({
    type: "environment",
    messageIndex: currentMessageIndex() > 0 ? currentMessageIndex() : undefined,
    ...(currentTurnId() ? { turnId: currentTurnId() } : {}),
    ...snapshot,
  });
}

function extractEnvironmentSnapshot(obj: any): Omit<ChatEnvironmentItem, "type" | "messageIndex"> | null {
  if (!obj || typeof obj !== "object") return null;

  if (obj.type === "session_meta" && obj.payload && typeof obj.payload === "object") {
    const git = obj.payload.git && typeof obj.payload.git === "object" ? obj.payload.git : {};
    return buildEnvironmentSnapshot({
      timestampIso: obj.timestamp,
      cwd: obj.payload.cwd,
      gitBranch: (git as Record<string, unknown>).branch,
      gitCommit:
        (git as Record<string, unknown>).commit_hash ??
        (git as Record<string, unknown>).commitHash ??
        (git as Record<string, unknown>).commit,
      gitDirty:
        (git as Record<string, unknown>).dirty ??
        (git as Record<string, unknown>).is_dirty ??
        (git as Record<string, unknown>).has_uncommitted_changes,
    });
  }

  return buildEnvironmentSnapshot({
    timestampIso: obj.timestamp,
    cwd: obj.cwd,
    gitBranch: obj.gitBranch ?? obj.git_branch,
    gitCommit: obj.gitCommit ?? obj.git_commit ?? obj.commit,
    gitDirty: obj.gitDirty ?? obj.git_dirty,
  });
}

function buildEnvironmentSnapshot(params: {
  timestampIso?: unknown;
  cwd?: unknown;
  gitBranch?: unknown;
  gitCommit?: unknown;
  gitDirty?: unknown;
}): Omit<ChatEnvironmentItem, "type" | "messageIndex"> | null {
  const cwd = normalizeEnvironmentText(params.cwd, 260);
  const gitBranch = normalizeEnvironmentText(params.gitBranch, 120);
  const gitCommit = normalizeGitCommit(params.gitCommit);
  const gitDirty = typeof params.gitDirty === "boolean" ? params.gitDirty : undefined;
  if (!gitBranch && !gitCommit && typeof gitDirty !== "boolean") return null;

  const timestampIso = normalizeTimestampIso(params.timestampIso);
  return {
    ...(timestampIso ? { timestampIso } : {}),
    ...(cwd ? { cwd } : {}),
    ...(gitBranch ? { gitBranch } : {}),
    ...(gitCommit ? { gitCommit } : {}),
    ...(typeof gitDirty === "boolean" ? { gitDirty } : {}),
  };
}

function buildEnvironmentSignature(item: Omit<ChatEnvironmentItem, "type" | "messageIndex">): string {
  return JSON.stringify({
    cwd: normalizeEnvironmentSignaturePath(item.cwd),
    gitBranch: item.gitBranch,
    gitCommit: item.gitCommit,
    gitDirty: item.gitDirty,
  });
}

function normalizeEnvironmentSignaturePath(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.replace(/\\/g, "/").toLowerCase() : undefined;
}

function normalizeEnvironmentText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : undefined;
}

function normalizeGitCommit(value: unknown): string | undefined {
  const text = normalizeEnvironmentText(value, 80);
  if (!text) return undefined;
  return /^[0-9a-f]{7,64}$/iu.test(text) ? text : text.slice(0, 80);
}

function normalizeTimestampIso(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return Number.isFinite(Date.parse(trimmed)) ? trimmed : undefined;
}

function flushPendingClaudeUsageIfNeeded(obj: any, items: ChatTimelineItem[], state: UsageBuildState): void {
  const pending = state.pendingClaudeUsage;
  if (!pending) return;

  const role = detectClaudeMessageRole(obj);
  const sourceId = getClaudeMessageId(obj);
  if (role === "assistant" && sourceId && sourceId === pending.sourceId) return;

  flushPendingClaudeUsage(items, state);
}

function flushPendingClaudeUsage(items: ChatTimelineItem[], state: UsageBuildState): void {
  const pending = state.pendingClaudeUsage;
  if (!pending) return;
  const signature = buildUsageSignature(pending.item);
  if (signature !== state.lastClaudeUsageSignature) {
    items.push(pending.item);
    state.lastClaudeUsageSignature = signature;
  }
  state.pendingClaudeUsage = undefined;
}

function indexCodexDurableUsageRecord(
  obj: unknown,
  items: ChatTimelineItem[],
  currentMessageIndex: () => number,
  meta: ChatMessageModelMeta,
  state: UsageBuildState,
  turnState: TurnBuildState | undefined,
  lineIndex: number,
): boolean {
  const record = readCodexTokenUsageRecord(obj);
  if (!record) return false;
  const usage = extractChatTokenUsage(record.usage);
  if (!usage) return true;
  const totalUsage = extractChatTokenUsage(record.threadTokenUsage);
  const turnId = normalizeCodexTurnId(record.turnId) ?? resolveCodexTurnIdForItem(obj, turnState);
  const timestampIso = readTimestampIso(obj);
  const item: ChatUsageItem = {
    type: "usage",
    messageIndex: currentMessageIndex() > 0 ? currentMessageIndex() : undefined,
    ...(turnId ? { turnId } : {}),
    ...(timestampIso ? { timestampIso } : {}),
    ...toMessageModelMeta(meta),
    usage,
    ...(totalUsage ? { totalUsage } : {}),
  };

  const seenResponseIds = state.seenCodexDurableResponseIds ?? new Set<string>();
  state.seenCodexDurableResponseIds = seenResponseIds;
  const duplicate = seenResponseIds.has(record.responseId);
  if (!duplicate) {
    seenResponseIds.add(record.responseId);
    items.push(item);
    observeCodexItemTurn(turnState, turnId, timestampIso);
  }
  enqueuePendingCodexDurableUsagePair(state, {
    lineIndex,
    signature: buildCodexUsagePairSignature(item),
    usageSignature: buildCodexUsageOnlySignature(item),
    ...(!duplicate ? { item } : {}),
  });
  return true;
}

function buildCodexUsageItem(
  obj: any,
  messageIndex: number,
  meta: ChatMessageModelMeta,
  turnId?: string,
): ChatUsageItem | null {
  const info = obj?.payload?.info;
  if (!info || typeof info !== "object") return null;

  const usage = extractChatTokenUsage(info.last_token_usage);
  if (!usage) return null;

  const totalUsage = extractChatTokenUsage(info.total_token_usage);
  const modelContextWindow = normalizeOptionalInteger(info.model_context_window);
  const rateLimits = extractRateLimits(obj?.payload?.rate_limits);
  const timestampIso = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
  return {
    type: "usage",
    messageIndex: messageIndex > 0 ? messageIndex : undefined,
    ...(turnId ? { turnId } : {}),
    timestampIso,
    ...toMessageModelMeta(meta),
    usage,
    ...(totalUsage ? { totalUsage } : {}),
    ...(typeof modelContextWindow === "number" ? { modelContextWindow } : {}),
    ...(rateLimits ? { rateLimits } : {}),
  };
}

function shouldAppendCodexUsage(item: ChatUsageItem, state: UsageBuildState): boolean {
  const signature = buildUsageSignature(item);
  if (signature === state.lastCodexUsageSignature) return false;
  state.lastCodexUsageSignature = signature;
  return true;
}

function enqueuePendingCodexDurableUsagePair(
  state: UsageBuildState,
  pair: PendingCodexDurableUsagePair,
): void {
  const pending = state.pendingCodexDurableUsagePairs ?? [];
  state.pendingCodexDurableUsagePairs = pending;
  prunePendingCodexDurableUsagePairs(pending, pair.lineIndex);
  if (pending.length >= MAX_PENDING_CODEX_USAGE_PAIRS) pending.shift();
  pending.push(pair);
}

function consumePendingCodexDurableUsagePair(
  legacyItem: ChatUsageItem,
  state: UsageBuildState,
  lineIndex: number,
): PendingCodexDurableUsagePair | undefined {
  const pending = state.pendingCodexDurableUsagePairs;
  if (!pending || pending.length === 0) return undefined;
  prunePendingCodexDurableUsagePairs(pending, lineIndex);
  const signature = buildCodexUsagePairSignature(legacyItem);
  const matchIndex = pending.findIndex((candidate) => candidate.signature === signature);
  if (matchIndex >= 0) {
    const [matched] = pending.splice(matchIndex, 1);
    return matched;
  }
  if (legacyItem.turnId) return undefined;

  const usageSignature = buildCodexUsageOnlySignature(legacyItem);
  let fallbackMatchIndex = -1;
  for (let index = 0; index < pending.length; index += 1) {
    if (pending[index]!.usageSignature !== usageSignature) continue;
    if (fallbackMatchIndex >= 0) return undefined;
    fallbackMatchIndex = index;
  }
  if (fallbackMatchIndex < 0) return undefined;
  const [matched] = pending.splice(fallbackMatchIndex, 1);
  return matched;
}

function prunePendingCodexDurableUsagePairs(
  pending: PendingCodexDurableUsagePair[],
  lineIndex: number,
): void {
  while (
    pending.length > 0 &&
    lineIndex - pending[0]!.lineIndex > CODEX_USAGE_PAIR_WINDOW_LINES
  ) {
    pending.shift();
  }
}

function buildCodexUsagePairSignature(item: ChatUsageItem): string {
  return JSON.stringify({
    turnId: item.turnId,
    usage: item.usage,
  });
}

function buildCodexUsageOnlySignature(item: ChatUsageItem): string {
  return JSON.stringify(item.usage);
}

function mergeLegacyUsageMetadata(target: ChatUsageItem, legacy: ChatUsageItem): void {
  if (legacy.timestampIso) target.timestampIso = legacy.timestampIso;
  if (typeof legacy.modelContextWindow === "number") target.modelContextWindow = legacy.modelContextWindow;
  if (legacy.rateLimits) target.rateLimits = legacy.rateLimits;
}

function buildUsageSignature(item: ChatUsageItem): string {
  return JSON.stringify({
    messageIndex: item.messageIndex,
    model: item.model,
    effort: item.effort,
    usage: item.usage,
    totalUsage: item.totalUsage,
    stopReason: item.stopReason,
    rateLimits: item.rateLimits,
  });
}

function buildClaudeUsageItem(
  obj: any,
  messageIndex: number,
  timestampIso?: string,
  turnId?: string,
): ChatUsageItem | null {
  const rawUsage = obj?.message?.usage;
  if (!rawUsage || typeof rawUsage !== "object") return null;

  const usage = extractChatTokenUsage(rawUsage);
  if (!usage) return null;

  const modelMeta = extractClaudeMessageModelMeta(obj);
  const serviceTier = normalizeModelMetaValue(rawUsage.service_tier);
  const speed = normalizeModelMetaValue(rawUsage.speed);
  const stopReason = normalizeModelMetaValue(obj?.message?.stop_reason);
  return {
    type: "usage",
    messageIndex: messageIndex > 0 ? messageIndex : undefined,
    ...(turnId ? { turnId } : {}),
    timestampIso,
    ...modelMeta,
    usage,
    ...(serviceTier ? { serviceTier } : {}),
    ...(speed ? { speed } : {}),
    ...(stopReason ? { stopReason } : {}),
  };
}

function extractCodexCreditBalance(value: unknown, timestampIso: unknown): ChatCreditBalance | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  if (typeof raw.has_credits !== "boolean" || raw.unlimited !== false ||
    typeof raw.balance !== "string" || raw.balance.length > 128) return undefined;
  const match = /^(\d+)(?:\.(\d+))?$/u.exec(raw.balance);
  if (!match || match[0] !== raw.balance) return undefined;
  // Round decimal strings directly instead of crossing a binary floating-point boundary.
  const remaining = Number(match[1]) + (match[2] && match[2][0] >= "5" ? 1 : 0);
  if (!Number.isSafeInteger(remaining) || remaining < 0) return undefined;
  const recordedAtIso = typeof timestampIso === "string" && timestampIso.length <= 128
    ? normalizeTimestampIso(timestampIso) : undefined;
  return { remaining, ...(recordedAtIso ? { recordedAtIso } : {}) };
}

function normalizeOptionalInteger(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const n = Math.max(0, Math.floor(value));
  return Number.isSafeInteger(n) ? n : undefined;
}

function normalizeOptionalNonNegativeSafeInteger(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const n = Math.floor(value);
  return n >= 0 && Number.isSafeInteger(n) ? n : undefined;
}

function readFirstNonNegativeSafeInteger(values: readonly unknown[]): number | undefined {
  for (const value of values) {
    const candidate = parseIntegerCandidate(value);
    const normalized = normalizeOptionalNonNegativeSafeInteger(candidate);
    if (typeof normalized === "number") return normalized;
  }
  return undefined;
}

function parseIntegerCandidate(value: unknown): number | undefined {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!/^\d+$/u.test(trimmed)) return undefined;
  return Number(trimmed);
}

function extractRateLimits(value: unknown): ChatRateLimits | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const invalidFields: ChatRateLimitInvalidField[] = [];
  const primary = extractRateLimit(raw.primary, "primary", invalidFields);
  const secondary = extractRateLimit(raw.secondary, "secondary", invalidFields);
  const limitId = normalizeModelMetaValue(raw.limit_id);
  const limitName = normalizeModelMetaValue(raw.limit_name);
  const planType = normalizeModelMetaValue(raw.plan_type);
  const reachedType = normalizeModelMetaValue(raw.rate_limit_reached_type);
  const limits: ChatRateLimits = {
    ...(primary ? { primary } : {}),
    ...(secondary ? { secondary } : {}),
    ...(limitId ? { limitId } : {}),
    ...(limitName ? { limitName } : {}),
    ...(planType ? { planType } : {}),
    ...(reachedType ? { reachedType } : {}),
    ...(invalidFields.length > 0 ? { invalidFields } : {}),
  };
  return Object.keys(limits).length > 0 ? limits : undefined;
}

function extractRateLimit(
  value: unknown,
  scope: "primary" | "secondary",
  invalidFields: ChatRateLimitInvalidField[],
): ChatRateLimit | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const limit: ChatRateLimit = {};
  for (const [key, rawKey] of [
    ["usedPercent", "used_percent"],
    ["windowMinutes", "window_minutes"],
    ["resetsAt", "resets_at"],
    ["resetsInSeconds", "resets_in_seconds"],
  ] as const) {
    if (!(rawKey in raw)) continue;
    const rawValue = raw[rawKey];
    const valid =
      key === "usedPercent"
        ? typeof rawValue === "number" &&
          Number.isFinite(rawValue) &&
          rawValue >= 0 &&
          rawValue <= Number.MAX_SAFE_INTEGER
        : typeof rawValue === "number" && Number.isSafeInteger(rawValue) && rawValue >= 0;
    if (valid) {
      limit[key] = rawValue as number;
    } else {
      invalidFields.push(`${scope}.${key}` as ChatRateLimitInvalidField);
    }
  }
  return Object.keys(limit).length > 0 ? limit : undefined;
}

function getClaudeMessageId(obj: any): string | undefined {
  return normalizeModelMetaValue(obj?.message?.id ?? obj?.requestId ?? obj?.uuid);
}

function stringifyToolPayload(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value === undefined || value === null) return undefined;
  return safeJsonStringify(value);
}

function attachToolExecution(
  toolByCallId: Map<string, MatchedToolCall>,
  callId: string,
  execution: ChatToolExecution,
): void {
  const tool = toolByCallId.get(callId)?.item;
  if (!tool) return;
  mergeToolExecutionIntoItem(tool, execution);
}

function mergeToolExecutionIntoItem(tool: ChatToolItem, execution: ChatToolExecution | null | undefined): void {
  if (!execution || Object.keys(execution).length === 0) return;
  tool.execution = mergeToolExecution(tool.execution, execution);
}

function mergeToolExecution(
  current: ChatToolExecution | undefined,
  next: ChatToolExecution,
): ChatToolExecution {
  return {
    ...(current ?? {}),
    ...next,
    ...(typeof next.exitCode === "number" ? { exitCode: next.exitCode } : {}),
    ...(typeof next.durationMs === "number" ? { durationMs: next.durationMs } : {}),
  };
}

function buildClaudeToolExecution(obj: any, isError?: boolean, normalized?: ClaudeEditResult): ChatToolExecution | undefined {
  const result = obj?.toolUseResult;
  const interrupted = result && typeof result === "object" && (result as Record<string, unknown>).interrupted === true;
  const errorText = isError ? normalizeToolMetaText(result) : undefined;
  const execution: ChatToolExecution = {
    status: normalized?.state ?? (interrupted ? "interrupted" : isError === true ? "error" : "success"),
    ...(errorText ? { error: errorText } : {}),
  };
  return execution;
}

function extractToolExecutionFromCodexEvent(payload: unknown): ChatToolExecution | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const raw = payload as Record<string, unknown>;
  const duration = raw.duration;
  const durationMs =
    duration && typeof duration === "object"
      ? durationPartsToMs((duration as Record<string, unknown>).secs, (duration as Record<string, unknown>).nanos)
      : undefined;
  const execution: ChatToolExecution = {
    ...toOptionalExecutionStatus(raw.status),
    ...toOptionalExitCode(raw.exit_code ?? raw.exitCode ?? raw.code),
    ...(typeof durationMs === "number" ? { durationMs } : {}),
  };
  return Object.keys(execution).length > 0 ? execution : undefined;
}

function extractToolExecutionFromText(outputText: unknown): ChatToolExecution | undefined {
  if (typeof outputText !== "string" || outputText.trim().length === 0) return undefined;
  const trimmed = outputText.trim();
  const parsed = parseJsonObject(trimmed);
  const metadata = parsed?.metadata && typeof parsed.metadata === "object" ? parsed.metadata as Record<string, unknown> : null;
  const source = metadata ?? parsed;

  const execution: ChatToolExecution = {};
  if (source) {
    Object.assign(
      execution,
      toOptionalExecutionStatus(source.status),
      toOptionalExitCode(source.exit_code ?? source.exitCode ?? source.code),
      toOptionalDurationMs(source.duration_ms ?? source.durationMs),
      toOptionalDurationSeconds(source.duration_seconds ?? source.durationSeconds),
    );
  }

  const plainExit = outputText.match(/\bExit code:\s*(-?\d+)\b/u);
  if (plainExit && typeof execution.exitCode !== "number") execution.exitCode = Number(plainExit[1]);

  const plainWallTime = outputText.match(/\bWall time:\s*([0-9]+(?:\.[0-9]+)?)\s*seconds\b/iu);
  if (plainWallTime && typeof execution.durationMs !== "number") {
    execution.durationMs = Math.round(Number(plainWallTime[1]) * 1000);
  }

  const timedOut = outputText.match(/\bcommand timed out after\s+(\d+)\s+milliseconds\b/iu);
  if (timedOut) {
    execution.status = "timeout";
    if (typeof execution.durationMs !== "number") execution.durationMs = Number(timedOut[1]);
  }

  return Object.keys(execution).length > 0 ? execution : undefined;
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  if (!text.startsWith("{") || !text.endsWith("}")) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function toOptionalExecutionStatus(value: unknown): Pick<ChatToolExecution, "status"> | {} {
  const status = normalizeToolMetaText(value);
  return status ? { status } : {};
}

function toOptionalExitCode(value: unknown): Pick<ChatToolExecution, "exitCode"> | {} {
  const n = normalizeIntegerLike(value);
  return typeof n === "number" ? { exitCode: n } : {};
}

function toOptionalDurationMs(value: unknown): Pick<ChatToolExecution, "durationMs"> | {} {
  const n = normalizeNonNegativeNumberLike(value);
  return typeof n === "number" ? { durationMs: Math.round(n) } : {};
}

function toOptionalDurationSeconds(value: unknown): Pick<ChatToolExecution, "durationMs"> | {} {
  const n = normalizeNonNegativeNumberLike(value);
  return typeof n === "number" ? { durationMs: Math.round(n * 1000) } : {};
}

function durationPartsToMs(secs: unknown, nanos: unknown): number | undefined {
  const secValue = normalizeNonNegativeNumberLike(secs) ?? 0;
  const nanoValue = normalizeNonNegativeNumberLike(nanos) ?? 0;
  const ms = Math.round(secValue * 1000 + nanoValue / 1_000_000);
  return Number.isSafeInteger(ms) ? ms : undefined;
}

function normalizeIntegerLike(value: unknown): number | undefined {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^-?\d+$/u.test(value.trim())
        ? Number(value.trim())
        : NaN;
  if (!Number.isFinite(n)) return undefined;
  const int = Math.trunc(n);
  return Number.isSafeInteger(int) ? int : undefined;
}

function normalizeNonNegativeNumberLike(value: unknown): number | undefined {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^[0-9]+(?:\.[0-9]+)?$/u.test(value.trim())
        ? Number(value.trim())
        : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function normalizeToolMetaText(value: unknown): string | undefined {
  if (typeof value === "string") {
    const text = value.trim().replace(/\s+/gu, " ");
    return text ? text.slice(0, 160) : undefined;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
}

function attachOrPushToolOutput(
  items: ChatTimelineItem[],
  toolByCallId: Map<string, MatchedToolCall>,
  params: {
    callId?: string;
    outputText?: string;
    fallbackMessageIndex?: number;
    turnId?: string;
    timestampIso?: string;
    fallbackName: string;
    includeDetails: boolean;
    execution?: ChatToolExecution;
    attachments?: ChatAttachment[];
  },
): void {
  const {
    callId,
    outputText,
    fallbackMessageIndex,
    turnId,
    timestampIso,
    fallbackName,
    includeDetails,
    execution,
    attachments = [],
  } = params;
  const matched = callId ? toolByCallId.get(callId) : undefined;
  if (matched) {
    const tool = matched.item;
    if (includeDetails) tool.outputText = outputText;
    else {
      if (hasText(outputText)) tool.detailsOmitted = true;
      // Full mode replaces the output for this call, so only the latest output counts toward the notice.
      if (matched.hasDisplayableArguments || hasUnnamedToolDetail(tool.name, outputText)) tool.hasDisplayableDetails = true;
      else delete tool.hasDisplayableDetails;
    }
    if (attachments.length > 0) tool.attachments = [...(tool.attachments ?? []), ...attachments];
    mergeToolExecutionIntoItem(tool, execution ?? extractToolExecutionFromText(outputText));
    updateClaudeSentFilesResult(tool, outputText,
      ["error", "failed", "interrupted", "cancelled"].includes(tool.execution?.status ?? ""));
    if (!tool.timestampIso) tool.timestampIso = timestampIso;
    if (typeof tool.messageIndex !== "number" && typeof fallbackMessageIndex === "number") {
      tool.messageIndex = fallbackMessageIndex;
    }
    if (!tool.turnId && turnId) tool.turnId = turnId;
    return;
  }

  const resolvedExecution = execution ?? extractToolExecutionFromText(outputText);
  const tool: ChatToolItem = {
    type: "tool",
    messageIndex: fallbackMessageIndex,
    ...(turnId ? { turnId } : {}),
    timestampIso,
    name: fallbackName,
    callId,
    ...(includeDetails && outputText ? { outputText } : {}),
    ...(!includeDetails && hasText(outputText) ? { detailsOmitted: true } : {}),
    ...(!includeDetails && hasUnnamedToolDetail(fallbackName, outputText) ? { hasDisplayableDetails: true } : {}),
    ...(resolvedExecution ? { execution: resolvedExecution } : {}),
    ...(attachments.length > 0 ? { attachments } : {}),
  };
  if (!includeDetails) tool.presentation = buildToolPresentation(tool);
  items.push(tool);
}

function removeSuppressedTimelineItems(
  items: ChatTimelineItem[],
  suppressedAudio: Set<ChatMessageItem>,
  suppressedPageCards: Set<ChatTimelineItem>,
): void {
  if (suppressedAudio.size === 0 && suppressedPageCards.size === 0) return;
  let writeIndex = 0;
  let removed = 0;
  for (const item of items) {
    // Late citations keep their original message and bookmark positions.
    if (suppressedPageCards.has(item) || (item.type === "message" && suppressedAudio.has(item) && !item.text &&
      !item.attachments?.length && !item.memoryCitation)) {
      removed += 1;
      continue;
    }
    if (removed > 0) setTimelineBookmarkIndexOffset(item, removed);
    items[writeIndex++] = item;
  }
  items.length = writeIndex;
  suppressedAudio.clear();
  suppressedPageCards.clear();
}

function finalizeTimelineItems(items: ChatTimelineItem[]): void {
  for (const item of items) {
    if (item.type !== "tool" || item.advisor) continue;
    if (item.execution?.status !== "staged" && item.execution?.status !== "unconfirmed") {
      mergeToolExecutionIntoItem(item, extractToolExecutionFromText(item.outputText));
    }
    if (item.presentation) continue;
    item.presentation = buildToolPresentation(item);
  }
}

function shouldIncludeDetails(options: ChatSessionModelBuildOptions): boolean {
  return options.includeDetails !== false;
}

function shouldBuildTurnTimeline(options: ChatSessionModelBuildOptions): boolean {
  return options.turnTimelineMode === "basic" || options.turnTimelineMode === "live";
}

function toImageExtractionOptions(images?: ImagesConfig): { enabled: boolean; maxBytes: number } {
  const maxSizeMB = Number(images?.maxSizeMB);
  const safeMaxSizeMB = Number.isFinite(maxSizeMB) && maxSizeMB > 0 ? Math.min(100, Math.floor(maxSizeMB)) : 20;
  return {
    enabled: images?.enabled ?? true,
    maxBytes: safeMaxSizeMB * 1024 * 1024,
  };
}

interface PendingPatchGroup {
  incomplete?: boolean;
  claudeOperations?: ClaudeFileChangeOperation<void>[];
  turnId?: string;
  bookmarkGroupId?: string;
  messageIndex?: number;
  firstTimestampIso?: string;
  lastTimestampIso?: string;
  entries: ChatPatchEntry[];
  matchEntries?: ChatPatchEntry[];
  totalAdded: number;
  totalRemoved: number;
  flushed?: boolean;
  itemIndex?: number;
}

interface ApplyPatchFileAccumulator {
  path: string;
  movePath?: string;
  changeType: ChatPatchChangeType;
  added: number;
  removed: number;
  hunks: ChatPatchHunk[];
  currentHunk: ChatPatchHunk | null;
  rightLine: number;
  pendingDeletes: string[];
  pendingAdds: string[];
}

function flushPendingPatchGroup(
  items: ChatTimelineItem[],
  pendingPatchGroups: Map<string, PendingPatchGroup>,
  turnId: string,
  turnState?: TurnBuildState,
): number {
  const normalizedTurnId = normalizeCodexTurnId(turnId);
  if (!normalizedTurnId) return 0;
  let flushedCount = 0;
  for (const [key, group] of Array.from(pendingPatchGroups.entries())) {
    if (normalizeCodexTurnId(group.turnId) !== normalizedTurnId) continue;
    if (!group.flushed) {
      const item = toPatchGroupItem(group);
      items.push(item);
      observeCodexItemTurn(turnState, item.turnId, item.timestampIso);
      flushedCount += 1;
    }
    pendingPatchGroups.delete(key);
  }
  return flushedCount;
}

function flushPendingPatchGroups(
  items: ChatTimelineItem[],
  pendingPatchGroups: Map<string, PendingPatchGroup>,
  turnState?: TurnBuildState,
): void {
  for (const [key, group] of pendingPatchGroups.entries()) {
    if (!group.flushed) {
      const item = toPatchGroupItem(group);
      items.push(item);
      observeCodexItemTurn(turnState, item.turnId, item.timestampIso);
    }
    pendingPatchGroups.delete(key);
  }
}

function toPatchGroupItem(group: PendingPatchGroup): ChatPatchGroupItem {
  return {
    type: "patchGroup",
    ...(group.incomplete ? { incomplete: true } : {}),
    messageIndex: group.messageIndex,
    timestampIso: group.lastTimestampIso ?? group.firstTimestampIso,
    turnId: group.turnId,
    bookmarkGroupId: group.bookmarkGroupId,
    entryCount: group.entries.length,
    totalAdded: group.totalAdded,
    totalRemoved: group.totalRemoved,
    entries: group.entries,
  };
}

function buildClaudeTurnPatchGroupKey(turnId: string): string {
  return `claude-turn:${turnId}`;
}

function finalizeClaudePatchGroups(
  items: ChatTimelineItem[],
  pendingPatchGroups: Map<string, PendingPatchGroup>,
  sessionCwd: string | undefined,
  includeDetails: boolean,
): void {
  for (const group of pendingPatchGroups.values()) {
    if (!group.claudeOperations) continue;
    group.entries = [];
    group.totalAdded = 0;
    group.totalRemoved = 0;
    group.incomplete = group.claudeOperations.some(operation => operation.projection.incomplete);
    const entryIndexByPath = new Map<string, number>();
    for (const operation of group.claudeOperations) {
      for (const raw of operation.projection.entries) {
        const entry = formatClaudePatchEntry(raw, sessionCwd, includeDetails);
        const aggregatePath = group.turnId ? getCodexPatchAggregatePath(entry) : undefined;
        const key = aggregatePath ? `${aggregatePath}\u0000${entry.evidence ?? "confirmed"}\u0000${!!entry.incomplete}` : undefined;
        const existingIndex = key ? entryIndexByPath.get(key) : undefined;
        if (existingIndex !== undefined) mergePatchEntryInto(group.entries[existingIndex]!, entry);
        else {
          group.entries.push(clonePatchEntry(entry));
          if (key) entryIndexByPath.set(key, group.entries.length - 1);
        }
        group.totalAdded = addPatchLineCounts(group.totalAdded, entry.added);
        group.totalRemoved = addPatchLineCounts(group.totalRemoved, entry.removed);
      }
    }
    if (group.flushed && typeof group.itemIndex === "number" && items[group.itemIndex]?.type === "patchGroup") {
      items[group.itemIndex] = toPatchGroupItem(group);
    }
  }
}

function formatClaudePatchEntry(entry: ChatPatchEntry, sessionCwd: string | undefined, includeDetails: boolean): ChatPatchEntry {
  return { ...entry, displayPath: formatPatchDisplayPath(entry.path, sessionCwd),
    ...(!includeDetails ? { detailsOmitted: true } : {}), hunks: includeDetails ? entry.hunks : [] };
}

function flushClaudeTurnPatchGroup(
  items: ChatTimelineItem[],
  pendingPatchGroups: Map<string, PendingPatchGroup>,
  turnId: string,
  turnState?: TurnBuildState,
): boolean {
  const group = pendingPatchGroups.get(buildClaudeTurnPatchGroupKey(turnId));
  if (!group || group.flushed) return false;
  const item = toPatchGroupItem(group);
  group.flushed = true;
  group.itemIndex = items.length;
  items.push(item);
  observeCodexItemTurn(turnState, item.turnId, item.timestampIso);
  return true;
}

function buildPatchGroupKey(event: CodexFileChangeEvent, fallbackIndex?: number): string {
  const turnId = event.turnId ?? "";
  if (turnId) return turnId;
  const callId = event.operationId ?? "";
  if (callId) return `call:${callId}`;
  const timestampIso = event.timestampIso ?? "";
  if (timestampIso) return `ts:${timestampIso}`;
  return typeof fallbackIndex === "number" && Number.isFinite(fallbackIndex) && fallbackIndex > 0
    ? `line:${Math.floor(fallbackIndex)}`
    : "patch";
}

function buildApplyPatchPendingGroupKey(callId: string | undefined, fallbackIndex: number): string {
  const normalizedCallId = typeof callId === "string" ? callId.trim() : "";
  return normalizedCallId ? `apply:${normalizedCallId}` : `apply:${fallbackIndex}`;
}

function removePendingApplyPatchGroup(
  items: ChatTimelineItem[],
  pendingPatchGroups: Map<string, PendingPatchGroup>,
  callId: string,
): boolean {
  const key = buildApplyPatchPendingGroupKey(callId, 0);
  const group = pendingPatchGroups.get(key);
  if (!group) return false;
  removePendingPatchGroupByKey(items, pendingPatchGroups, key, group);
  return true;
}

function removeMatchingPendingApplyPatchGroup(
  items: ChatTimelineItem[],
  pendingPatchGroups: Map<string, PendingPatchGroup>,
  entries: ChatPatchEntry[],
  messageIndex: number,
): boolean {
  const targetSignature = buildPatchEntriesSignature(entries);
  if (!targetSignature) return false;

  let fallback: { key: string; group: PendingPatchGroup } | undefined;
  for (const [key, group] of pendingPatchGroups.entries()) {
    if (!key.startsWith("apply:")) continue;
    if (buildPatchEntriesSignature(group.matchEntries ?? group.entries) !== targetSignature) continue;
    if (messageIndex > 0 && group.messageIndex === messageIndex) {
      removePendingPatchGroupByKey(items, pendingPatchGroups, key, group);
      return true;
    }
    fallback = { key, group };
  }

  if (!fallback) return false;
  removePendingPatchGroupByKey(items, pendingPatchGroups, fallback.key, fallback.group);
  return true;
}

function removePendingPatchGroupByKey(
  items: ChatTimelineItem[],
  pendingPatchGroups: Map<string, PendingPatchGroup>,
  key: string,
  group: PendingPatchGroup,
): void {
  if (group.flushed && typeof group.itemIndex === "number") {
    removeFlushedPatchGroupItem(items, pendingPatchGroups, group);
  }
  pendingPatchGroups.delete(key);
}

function removeFlushedPatchGroupItem(
  items: ChatTimelineItem[],
  pendingPatchGroups: Map<string, PendingPatchGroup>,
  group: PendingPatchGroup,
): void {
  const preferredIndex = group.itemIndex;
  const removeAt = (index: number): void => {
    items.splice(index, 1);
    for (const pending of pendingPatchGroups.values()) {
      if (!pending.flushed || typeof pending.itemIndex !== "number" || pending.itemIndex <= index) continue;
      pending.itemIndex -= 1;
    }
  };

  if (
    typeof preferredIndex === "number" &&
    items[preferredIndex]?.type === "patchGroup" &&
    (items[preferredIndex] as ChatPatchGroupItem).entries === group.entries
  ) {
    removeAt(preferredIndex);
    return;
  }

  const fallbackIndex = items.findIndex(
    (item) => item.type === "patchGroup" && (item as ChatPatchGroupItem).entries === group.entries,
  );
  if (fallbackIndex >= 0) removeAt(fallbackIndex);
}

function aggregateCodexTurnPatchEntries(entries: readonly ChatPatchEntry[]): ChatPatchEntry[] {
  const out: ChatPatchEntry[] = [];
  const aggregateByPath = new Map<string, CodexPatchPathAggregate>();

  for (const entry of entries) {
    const aggregateKey = getCodexPatchAggregatePath(entry);
    if (aggregateKey) {
      const aggregate = aggregateByPath.get(aggregateKey);
      if (aggregate) {
        const merged = mergeCodexTurnPatchEntry(aggregate, entry);
        out[aggregate.index] = merged;
        continue;
      }
    }

    const cloned = clonePatchEntry(entry);
    out.push(cloned);
    if (aggregateKey) {
      aggregateByPath.set(aggregateKey, createCodexPatchPathAggregate(out.length - 1, cloned));
    }
  }

  return out;
}

interface CodexPatchPathAggregate {
  index: number;
  entry: ChatPatchEntry;
  createdLineCount?: number;
  createdLines?: string[];
}

function createCodexPatchPathAggregate(index: number, entry: ChatPatchEntry): CodexPatchPathAggregate {
  const aggregate: CodexPatchPathAggregate = { index, entry };
  if (!isCodexCreateAnchor(entry)) return aggregate;

  aggregate.createdLineCount = entry.added;
  if (entry.detailsOmitted !== true) {
    const lines = extractCreatedFileLines(entry);
    if (lines) aggregate.createdLines = lines;
  }
  return aggregate;
}

function mergeCodexTurnPatchEntry(
  aggregate: CodexPatchPathAggregate,
  next: ChatPatchEntry,
): ChatPatchEntry {
  const base = aggregate.entry;
  const operationMerged = mergePatchEntry(base, next);
  const currentLineCount = aggregate.createdLineCount;
  if (
    currentLineCount === undefined ||
    next.changeType !== "update" ||
    !!next.movePath ||
    !!next.moveDisplayPath
  ) {
    aggregate.createdLineCount = undefined;
    aggregate.createdLines = undefined;
    aggregate.entry = operationMerged;
    return operationMerged;
  }

  if (!isSafePatchLineCount(next.added) || !isSafePatchLineCount(next.removed)) {
    aggregate.createdLineCount = undefined;
    aggregate.createdLines = undefined;
    aggregate.entry = operationMerged;
    return operationMerged;
  }

  const nextLineCount = currentLineCount + next.added - next.removed;
  if (!Number.isSafeInteger(nextLineCount) || nextLineCount < 0) {
    aggregate.createdLineCount = undefined;
    aggregate.createdLines = undefined;
    aggregate.entry = operationMerged;
    return operationMerged;
  }

  let hunks = operationMerged.hunks;
  if (aggregate.createdLines) {
    const updatedLines = applyPatchHunksToKnownLines(aggregate.createdLines, next.hunks);
    if (!updatedLines || updatedLines.length !== nextLineCount) {
      aggregate.createdLines = undefined;
    } else {
      aggregate.createdLines = updatedLines;
      hunks = buildCreatedFileNetHunks(updatedLines);
    }
  }

  const merged: ChatPatchEntry = {
    ...operationMerged,
    added: nextLineCount,
    removed: 0,
    hunks,
  };
  aggregate.createdLineCount = nextLineCount;
  aggregate.entry = merged;
  return merged;
}

function isCodexCreateAnchor(entry: ChatPatchEntry): boolean {
  return (
    entry.changeType === "create" &&
    !entry.movePath &&
    !entry.moveDisplayPath &&
    isSafePatchLineCount(entry.added) &&
    entry.removed === 0
  );
}

function normalizePatchLineCount(value: number): number {
  return isSafePatchLineCount(value) ? value : 0;
}

function isSafePatchLineCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function extractCreatedFileLines(entry: ChatPatchEntry): string[] | null {
  const rows = entry.hunks.flatMap((hunk) => hunk.rows);
  if (rows.length !== normalizePatchLineCount(entry.added)) return null;
  if (rows.some((row) => row.kind !== "add")) return null;
  return rows.map((row) => row.rightText);
}

function applyPatchHunksToKnownLines(currentLines: readonly string[], hunks: readonly ChatPatchHunk[]): string[] | null {
  if (hunks.length === 0) return null;
  const updated: string[] = [];
  let originalCursor = 0;

  for (const hunk of hunks) {
    const range = parsePatchRangeHeader(hunk.header);
    if (!range) return null;

    const oldLines: string[] = [];
    const newLines: string[] = [];
    for (const row of hunk.rows) {
      if (row.kind === "context" || row.kind === "modify" || row.kind === "delete") oldLines.push(row.leftText);
      if (row.kind === "context" || row.kind === "modify" || row.kind === "add") newLines.push(row.rightText);
    }
    if (oldLines.length !== range.leftCount || newLines.length !== range.rightCount) return null;

    const originalStart = range.leftCount === 0 ? range.leftStart : range.leftStart - 1;
    const updatedStart = range.rightCount === 0 ? range.rightStart : range.rightStart - 1;
    if (
      !Number.isSafeInteger(originalStart) ||
      !Number.isSafeInteger(updatedStart) ||
      originalStart < originalCursor ||
      originalStart > currentLines.length
    ) {
      return null;
    }
    appendPatchLineRange(updated, currentLines, originalCursor, originalStart);
    if (updated.length !== updatedStart || originalStart + oldLines.length > currentLines.length) return null;
    for (let index = 0; index < oldLines.length; index += 1) {
      if (currentLines[originalStart + index] !== oldLines[index]) return null;
    }

    appendPatchLineRange(updated, newLines, 0, newLines.length);
    originalCursor = originalStart + oldLines.length;
  }
  appendPatchLineRange(updated, currentLines, originalCursor, currentLines.length);
  return updated;
}

function appendPatchLineRange(
  target: string[],
  source: readonly string[],
  start: number,
  end: number,
): void {
  for (let index = start; index < end; index += 1) target.push(source[index]!);
}

function buildCreatedFileNetHunks(lines: readonly string[]): ChatPatchHunk[] {
  if (lines.length === 0) return [];
  return [{
    header: `@@ -0,0 +1,${lines.length} @@`,
    rows: lines.map((line, index) => ({
      kind: "add",
      leftText: "",
      rightLine: index + 1,
      rightText: line,
    })),
  }];
}

function parsePatchRangeHeader(header: string): {
  leftStart: number;
  leftCount: number;
  rightStart: number;
  rightCount: number;
} | null {
  const match = header.match(/^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/u);
  if (!match) return null;
  const leftStart = Number(match[1]);
  const leftCount = match[2] === undefined ? 1 : Number(match[2]);
  const rightStart = Number(match[3]);
  const rightCount = match[4] === undefined ? 1 : Number(match[4]);
  if (![leftStart, leftCount, rightStart, rightCount].every(Number.isSafeInteger)) return null;
  return { leftStart, leftCount, rightStart, rightCount };
}

function aggregateClaudeTurnPatchEntries(entries: readonly ChatPatchEntry[]): ChatPatchEntry[] {
  const out: ChatPatchEntry[] = [];
  const entryIndexByPath = new Map<string, number>();

  for (const entry of entries) {
    const aggregatePath = getCodexPatchAggregatePath(entry);
    const aggregateKey = aggregatePath ? `${aggregatePath}\u0000${entry.evidence ?? "confirmed"}\u0000${!!entry.incomplete}` : "";
    if (aggregateKey) {
      const existingIndex = entryIndexByPath.get(aggregateKey);
      if (existingIndex !== undefined) {
        mergePatchEntryInto(out[existingIndex]!, entry);
        continue;
      }
    }

    out.push(clonePatchEntry(entry));
    if (aggregateKey) entryIndexByPath.set(aggregateKey, out.length - 1);
  }

  return out;
}

function mergeRepeatedPatchUpdates(entries: readonly ChatPatchEntry[]): ChatPatchEntry[] {
  const out: ChatPatchEntry[] = [];
  const updateIndexByPath = new Map<string, number>();

  for (const entry of entries) {
    const aggregateKey = getCodexPatchAggregatePath(entry);
    const canMerge = entry.changeType === "update" && !entry.movePath && !entry.moveDisplayPath;
    if (canMerge && aggregateKey) {
      const existingIndex = updateIndexByPath.get(aggregateKey);
      if (existingIndex !== undefined) {
        out[existingIndex] = mergePatchEntry(out[existingIndex]!, entry);
        continue;
      }
    }

    out.push(clonePatchEntry(entry));
    if (!aggregateKey) continue;
    if (canMerge) updateIndexByPath.set(aggregateKey, out.length - 1);
    else updateIndexByPath.delete(aggregateKey);
  }
  return out;
}

function mergePatchEntry(base: ChatPatchEntry, next: ChatPatchEntry): ChatPatchEntry {
  return {
    ...base,
    added: addPatchLineCounts(base.added, next.added),
    removed: addPatchLineCounts(base.removed, next.removed),
    detailsOmitted: base.detailsOmitted === true || next.detailsOmitted === true ? true : undefined,
    hunks: [...(base.hunks ?? []), ...(next.hunks ?? [])],
  };
}

function mergePatchEntryInto(base: ChatPatchEntry, next: ChatPatchEntry): void {
  base.added = addPatchLineCounts(base.added, next.added);
  base.removed = addPatchLineCounts(base.removed, next.removed);
  if (base.detailsOmitted === true || next.detailsOmitted === true) base.detailsOmitted = true;
  for (const hunk of next.hunks) base.hunks.push(hunk);
}

function addPatchLineCounts(left: number, right: number): number {
  const safeLeft = normalizePatchLineCount(left);
  const safeRight = normalizePatchLineCount(right);
  return safeLeft > Number.MAX_SAFE_INTEGER - safeRight
    ? Number.MAX_SAFE_INTEGER
    : safeLeft + safeRight;
}

function clonePatchEntry(entry: ChatPatchEntry): ChatPatchEntry {
  return {
    ...entry,
    hunks: [...(entry.hunks ?? [])],
  };
}

function getCodexPatchAggregatePath(entry: ChatPatchEntry): string {
  const raw = entry.movePath || entry.moveDisplayPath || entry.path || entry.displayPath;
  return normalizeCodexPatchAggregatePath(raw);
}

function buildPatchEntries(
  changes: unknown,
  sessionCwd?: string,
  callId?: string,
  includeDetails = true,
): ChatPatchEntry[] {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) return [];

  const entries: ChatPatchEntry[] = [];
  let index = 0;
  for (const [rawPath, rawChange] of Object.entries(changes as Record<string, unknown>)) {
    const change = rawChange && typeof rawChange === "object" ? (rawChange as Record<string, unknown>) : {};
    const changeType = normalizePatchChangeType(change.type);
    const movePath = typeof change.move_path === "string" ? change.move_path : undefined;
    const unifiedDiff = typeof change.unified_diff === "string" ? change.unified_diff : "";
    const content = typeof change.content === "string" ? change.content : undefined;
    const parsed = parseCodexPatchApplyEndChange(changeType, unifiedDiff, content, includeDetails);
    const displayPath = formatPatchDisplayPath(rawPath, sessionCwd);
    const moveDisplayPath = movePath ? formatPatchDisplayPath(movePath, sessionCwd) : undefined;

    entries.push({
      id: `${callId ?? "patch"}:${index}`,
      callId,
      path: rawPath,
      displayPath,
      movePath,
      moveDisplayPath,
      changeType,
      added: parsed.added,
      removed: parsed.removed,
      ...(!includeDetails && parsed.hasDetails ? { detailsOmitted: true } : {}),
      hunks: parsed.hunks,
    });
    index += 1;
  }
  return entries;
}

function readCodexCustomApplyPatchInput(obj: any): string | undefined {
  if (obj?.type !== "response_item" || obj?.payload?.type !== "custom_tool_call") return undefined;
  if (normalizePatchToolName(obj?.payload?.name) !== "applypatch") return undefined;
  return typeof obj?.payload?.input === "string" ? obj.payload.input : undefined;
}

function buildCodexApplyPatchEntries(
  patchText: string,
  sessionCwd: string | undefined,
  callId: string,
  includeDetails: boolean,
): ChatPatchEntry[] {
  const lines = String(patchText ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const entries: ChatPatchEntry[] = [];
  let current: ApplyPatchFileAccumulator | null = null;
  let index = 0;

  const flush = (): void => {
    if (!current) return;
    flushApplyPatchPendingRows(current);
    if (hasRenderableApplyPatch(current)) {
      entries.push({
        id: `${callId}:apply:${index}`,
        callId,
        path: current.path,
        displayPath: formatPatchDisplayPath(current.path, sessionCwd),
        movePath: current.movePath,
        moveDisplayPath: current.movePath ? formatPatchDisplayPath(current.movePath, sessionCwd) : undefined,
        changeType: current.changeType,
        added: current.added,
        removed: current.removed,
        ...(!includeDetails ? { detailsOmitted: true } : {}),
        hunks: includeDetails ? current.hunks : [],
      });
      index += 1;
    }
    current = null;
  };

  for (const line of lines) {
    if (line === "*** Begin Patch" || line === "*** End Patch") continue;
    if (line.startsWith("*** Add File: ")) {
      flush();
      current = createApplyPatchFileAccumulator(line.slice("*** Add File: ".length), "create");
      if (includeDetails) {
        current.currentHunk = { header: "@@ -0,0 +1 @@", rows: [] };
        current.hunks.push(current.currentHunk);
      }
      continue;
    }
    if (line.startsWith("*** Update File: ")) {
      flush();
      current = createApplyPatchFileAccumulator(line.slice("*** Update File: ".length), "update");
      continue;
    }
    if (line.startsWith("*** Delete File: ")) {
      flush();
      current = createApplyPatchFileAccumulator(line.slice("*** Delete File: ".length), "delete");
      continue;
    }
    if (!current) continue;

    if (line.startsWith("*** Move to: ")) {
      current.movePath = line.slice("*** Move to: ".length).trim();
      current.changeType = "move";
      continue;
    }
    if (line === "*** End of File") continue;
    if (line.startsWith("*** ")) continue;

    if (line.startsWith("@@")) {
      flushApplyPatchPendingRows(current);
      if (includeDetails) {
        current.currentHunk = { header: line, rows: [] };
        current.hunks.push(current.currentHunk);
      }
      continue;
    }

    appendApplyPatchChangeLine(current, line, includeDetails);
  }
  flush();
  return entries;
}

function buildCodexPatchEntriesForDetailTarget(
  changes: unknown,
  sessionCwd: string | undefined,
  callId: string,
  target: ChatPatchEntryDetailTarget,
): ChatPatchEntry[] {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) return [];

  const entries: ChatPatchEntry[] = [];
  let index = 0;
  for (const [rawPath, rawChange] of Object.entries(changes as Record<string, unknown>)) {
    const change = rawChange && typeof rawChange === "object" ? (rawChange as Record<string, unknown>) : {};
    const changeType = normalizePatchChangeType(change.type);
    const movePath = typeof change.move_path === "string" ? change.move_path : undefined;
    const displayPath = formatPatchDisplayPath(rawPath, sessionCwd);
    const moveDisplayPath = movePath ? formatPatchDisplayPath(movePath, sessionCwd) : undefined;
    const id = `${callId ?? "patch"}:${index}`;
    const candidate = {
      id,
      callId,
      path: rawPath,
      displayPath,
      movePath,
      moveDisplayPath,
      changeType,
    };
    if (isTurnPatchDetailCandidate(candidate, target)) {
      const unifiedDiff = typeof change.unified_diff === "string" ? change.unified_diff : "";
      const content = typeof change.content === "string" ? change.content : undefined;
      const parsed = parseCodexPatchApplyEndChange(changeType, unifiedDiff, content, true);
      entries.push({
        ...candidate,
        added: parsed.added,
        removed: parsed.removed,
        hunks: parsed.hunks,
      });
    }
    index += 1;
  }
  return entries;
}

function buildCodexApplyPatchEntriesForDetailTarget(
  patchText: string,
  sessionCwd: string | undefined,
  callId: string,
  target: ChatPatchEntryDetailTarget,
): ChatPatchEntry[] {
  const lines = String(patchText ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const entries: ChatPatchEntry[] = [];
  let current: ApplyPatchFileAccumulator | null = null;
  let includeCurrentDetails = false;
  let index = 0;

  const refreshCurrentDetailsFlag = (): void => {
    if (!current) return;
    includeCurrentDetails = isTurnPatchDetailCandidate(
      {
        id: `${callId}:apply:${index}`,
        callId,
        path: current.path,
        displayPath: formatPatchDisplayPath(current.path, sessionCwd),
        movePath: current.movePath,
        moveDisplayPath: current.movePath ? formatPatchDisplayPath(current.movePath, sessionCwd) : undefined,
        changeType: current.changeType,
      },
      target,
    );
    if (includeCurrentDetails && !current.currentHunk && current.hunks.length === 0) {
      current.currentHunk = {
        header: current.changeType === "create" ? "@@ -0,0 +1 @@" : "@@",
        rows: [],
      };
      current.hunks.push(current.currentHunk);
    }
  };

  const flush = (): void => {
    if (!current) return;
    flushApplyPatchPendingRows(current);
    if (hasRenderableApplyPatch(current)) {
      if (includeCurrentDetails) {
        entries.push({
          id: `${callId}:apply:${index}`,
          callId,
          path: current.path,
          displayPath: formatPatchDisplayPath(current.path, sessionCwd),
          movePath: current.movePath,
          moveDisplayPath: current.movePath ? formatPatchDisplayPath(current.movePath, sessionCwd) : undefined,
          changeType: current.changeType,
          added: current.added,
          removed: current.removed,
          hunks: current.hunks,
        });
      }
      index += 1;
    }
    current = null;
    includeCurrentDetails = false;
  };

  for (const line of lines) {
    if (line === "*** Begin Patch" || line === "*** End Patch") continue;
    if (line.startsWith("*** Add File: ")) {
      flush();
      current = createApplyPatchFileAccumulator(line.slice("*** Add File: ".length), "create");
      refreshCurrentDetailsFlag();
      continue;
    }
    if (line.startsWith("*** Update File: ")) {
      flush();
      current = createApplyPatchFileAccumulator(line.slice("*** Update File: ".length), "update");
      refreshCurrentDetailsFlag();
      continue;
    }
    if (line.startsWith("*** Delete File: ")) {
      flush();
      current = createApplyPatchFileAccumulator(line.slice("*** Delete File: ".length), "delete");
      refreshCurrentDetailsFlag();
      continue;
    }
    if (!current) continue;

    if (line.startsWith("*** Move to: ")) {
      current.movePath = line.slice("*** Move to: ".length).trim();
      current.changeType = "move";
      refreshCurrentDetailsFlag();
      continue;
    }
    if (line === "*** End of File") continue;
    if (line.startsWith("*** ")) continue;

    if (line.startsWith("@@")) {
      flushApplyPatchPendingRows(current);
      if (includeCurrentDetails) {
        current.currentHunk = { header: line, rows: [] };
        current.hunks.push(current.currentHunk);
      }
      continue;
    }

    appendApplyPatchChangeLine(current, line, includeCurrentDetails);
  }
  flush();
  return entries;
}

function isCodexToolCallOutput(payloadType: unknown): boolean {
  return payloadType === "function_call_output" || payloadType === "custom_tool_call_output";
}

function isApplyPatchFailureOutput(outputText: string | undefined): boolean {
  const text = String(outputText ?? "").trim().toLowerCase();
  if (!text) return false;
  return (
    text.includes("apply_patch verification failed") ||
    text.includes("apply_patch failed") ||
    text.includes("failed to apply patch") ||
    text.includes("failed to find expected lines") ||
    text.includes("invalid context")
  );
}

function buildPatchEntriesSignature(entries: ChatPatchEntry[]): string {
  if (entries.length === 0) return "";
  return entries.map(buildPatchEntrySignature).sort().join("\n");
}

function selectPatchEntryDetail(
  entriesByGroup: Map<string, ChatPatchEntry[]>,
  target: ChatPatchEntryDetailTarget,
  source: "codex" | "claude",
  groupClaudePatchesByTurn = false,
): ChatPatchEntry | null {
  let fallback: ChatPatchEntry | null = null;
  for (const entries of entriesByGroup.values()) {
    const merged = source === "codex"
      ? aggregateCodexTurnPatchEntries(entries)
      : groupClaudePatchesByTurn
        ? aggregateClaudeTurnPatchEntries(entries)
        : mergeRepeatedPatchUpdates(entries);
    const exact = merged.find((entry) => entry.id === target.entryId);
    if (exact) return toLoadedPatchEntryDetail(exact);
    if (!fallback) {
      const candidate = merged.find((entry) =>
        source === "codex" || groupClaudePatchesByTurn
          ? isTurnPatchDetailCandidate(entry, target)
          : isPatchEntryDetailCandidate(entry, target),
      );
      if (candidate) fallback = candidate;
    }
  }
  return fallback ? toLoadedPatchEntryDetail(fallback) : null;
}

function toLoadedPatchEntryDetail(entry: ChatPatchEntry): ChatPatchEntry {
  const loaded = clonePatchEntry(entry);
  delete loaded.detailsOmitted;
  return loaded;
}

function isPatchEntryDetailCandidate(
  entry: Pick<
    ChatPatchEntry,
    "id" | "callId" | "path" | "displayPath" | "movePath" | "moveDisplayPath" | "changeType"
  >,
  target: ChatPatchEntryDetailTarget,
): boolean {
  if (entry.id && entry.id === target.entryId) return true;
  if (target.changeType && entry.changeType !== target.changeType) return false;

  const targetPaths = getPatchDetailTargetPaths(target);
  if (targetPaths.size === 0) return false;
  const entryPaths = [
    entry.path,
    entry.displayPath,
    entry.movePath,
    entry.moveDisplayPath,
  ]
    .map((value) => normalizePatchSignaturePath(value))
    .filter((value) => value.length > 0);
  return entryPaths.some((value) => targetPaths.has(value));
}

function isTurnPatchDetailCandidate(
  entry: Pick<
    ChatPatchEntry,
    "id" | "callId" | "path" | "displayPath" | "movePath" | "moveDisplayPath" | "changeType"
  >,
  target: ChatPatchEntryDetailTarget,
): boolean {
  if (entry.id && entry.id === target.entryId) return true;
  const targetPaths = new Set(
    [target.path, target.displayPath, target.movePath, target.moveDisplayPath]
      .map((value) => normalizeCodexPatchAggregatePath(value))
      .filter((value) => value.length > 0),
  );
  if (targetPaths.size === 0) return false;
  const entryPaths = [
    entry.path,
    entry.displayPath,
    entry.movePath,
    entry.moveDisplayPath,
  ]
    .map((value) => normalizeCodexPatchAggregatePath(value))
    .filter((value) => value.length > 0);
  return entryPaths.some((value) => targetPaths.has(value));
}

function getPatchDetailTargetPaths(target: ChatPatchEntryDetailTarget): Set<string> {
  const values = [target.path, target.displayPath, target.movePath, target.moveDisplayPath]
    .map((value) => normalizePatchSignaturePath(value))
    .filter((value) => value.length > 0);
  return new Set(values);
}

function buildPatchEntrySignature(entry: ChatPatchEntry): string {
  return [
    normalizePatchSignaturePath(entry.path || entry.displayPath),
    normalizePatchSignaturePath(entry.movePath || entry.moveDisplayPath || ""),
    entry.changeType || "unknown",
    String(entry.added || 0),
    String(entry.removed || 0),
  ].join("\u0001");
}

function normalizePatchSignaturePath(value: string | undefined): string {
  let text = String(value ?? "").trim().replace(/^"|"$/g, "");
  const tabIndex = text.indexOf("\t");
  if (tabIndex >= 0) text = text.slice(0, tabIndex).trim();
  if (text.startsWith("a/") || text.startsWith("b/")) text = text.slice(2);
  // An absent path must not become "." and match every other absent path.
  if (!text || text === "/dev/null") return "";
  return path.normalize(text).replace(/\\/g, "/");
}

function normalizeCodexPatchAggregatePath(value: string | undefined): string {
  const normalized = normalizePatchSignaturePath(value);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function createApplyPatchFileAccumulator(filePath: string, changeType: ChatPatchChangeType): ApplyPatchFileAccumulator {
  return {
    path: filePath.trim(),
    changeType,
    added: 0,
    removed: 0,
    hunks: [],
    currentHunk: null,
    rightLine: 1,
    pendingDeletes: [],
    pendingAdds: [],
  };
}

function hasRenderableApplyPatch(acc: ApplyPatchFileAccumulator): boolean {
  if ((acc.added || 0) > 0 || (acc.removed || 0) > 0) return true;
  if (acc.changeType === "delete" || !!acc.movePath) return true;
  return acc.hunks.some((hunk) => hunk.rows.length > 0);
}

function appendApplyPatchChangeLine(
  acc: ApplyPatchFileAccumulator,
  line: string,
  includeDetails: boolean,
): void {
  if (includeDetails && !acc.currentHunk) {
    acc.currentHunk = { header: "@@", rows: [] };
    acc.hunks.push(acc.currentHunk);
  }

  if (acc.changeType === "create") {
    if (!line.startsWith("+")) return;
    if (includeDetails && acc.currentHunk) {
      acc.currentHunk.rows.push({
        kind: "add",
        leftText: "",
        rightLine: acc.rightLine,
        rightText: line.slice(1),
      });
    }
    acc.rightLine += 1;
    acc.added += 1;
    return;
  }

  const marker = line[0];
  const text = line.slice(1);
  if (marker === " ") {
    flushApplyPatchPendingRows(acc);
    if (includeDetails && acc.currentHunk) {
      acc.currentHunk.rows.push({
        kind: "context",
        leftText: text,
        rightText: text,
      });
    }
    return;
  }
  if (marker === "-") {
    if (includeDetails) acc.pendingDeletes.push(text);
    acc.removed += 1;
    return;
  }
  if (marker === "+") {
    if (includeDetails) acc.pendingAdds.push(text);
    acc.added += 1;
  }
}

function flushApplyPatchPendingRows(acc: ApplyPatchFileAccumulator): void {
  const hunk = acc.currentHunk;
  if (!hunk || (acc.pendingDeletes.length === 0 && acc.pendingAdds.length === 0)) return;
  const count = Math.max(acc.pendingDeletes.length, acc.pendingAdds.length);
  for (let i = 0; i < count; i += 1) {
    const leftText = acc.pendingDeletes[i];
    const rightText = acc.pendingAdds[i];
    hunk.rows.push({
      kind: leftText !== undefined && rightText !== undefined ? "modify" : leftText !== undefined ? "delete" : "add",
      leftText: leftText ?? "",
      rightText: rightText ?? "",
    });
  }
  acc.pendingDeletes = [];
  acc.pendingAdds = [];
}

function splitPatchContentLines(value: string): string[] {
  const normalized = String(value ?? "").replace(/^\uFEFF/u, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!normalized) return [];
  const lines = normalized.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function normalizePatchToolName(value: unknown): string {
  return String(value ?? "").replace(/[^A-Za-z0-9]/g, "").toLowerCase();
}

function parseCodexPatchApplyEndChange(
  changeType: ChatPatchChangeType,
  unifiedDiff: string,
  content: string | undefined,
  includeDetails: boolean,
): { added: number; removed: number; hunks: ChatPatchHunk[]; hasDetails: boolean } {
  if (hasText(unifiedDiff)) {
    return {
      ...parseUnifiedDiff(unifiedDiff, includeDetails),
      hasDetails: true,
    };
  }

  if (content === undefined || (changeType !== "create" && changeType !== "delete")) {
    return { added: 0, removed: 0, hunks: [], hasDetails: false };
  }

  const lines = splitPatchContentLines(content);
  const isCreate = changeType === "create";
  const hunk: ChatPatchHunk = {
    header: isCreate ? `@@ -0,0 +1,${lines.length} @@` : `@@ -1,${lines.length} +0,0 @@`,
    rows: includeDetails
      ? lines.map((line, index) =>
          isCreate
            ? {
                kind: "add",
                leftText: "",
                rightLine: index + 1,
                rightText: line,
              }
            : {
                kind: "delete",
                leftLine: index + 1,
                leftText: line,
                rightText: "",
              },
        )
      : [],
  };

  return {
    added: isCreate ? lines.length : 0,
    removed: isCreate ? 0 : lines.length,
    hunks: includeDetails && lines.length > 0 ? [hunk] : [],
    hasDetails: lines.length > 0,
  };
}

function parseUnifiedDiff(
  diffText: string,
  includeDetails = true,
): { added: number; removed: number; hunks: ChatPatchHunk[] } {
  const lines = String(diffText ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const hunks: ChatPatchHunk[] = [];
  let added = 0;
  let removed = 0;

  let currentHunk: ChatPatchHunk | null = null;
  let currentLeftLine = 0;
  let currentRightLine = 0;
  let pendingDeletes: Array<{ line: number; text: string }> = [];
  let pendingAdds: Array<{ line: number; text: string }> = [];

  const flushPendingRows = (): void => {
    if (!currentHunk || (pendingDeletes.length === 0 && pendingAdds.length === 0)) return;
    if (!includeDetails) {
      pendingDeletes = [];
      pendingAdds = [];
      return;
    }
    const count = Math.max(pendingDeletes.length, pendingAdds.length);
    for (let i = 0; i < count; i += 1) {
      const left = pendingDeletes[i];
      const right = pendingAdds[i];
      const kind = left && right ? "modify" : left ? "delete" : "add";
      currentHunk.rows.push({
        kind,
        leftLine: left?.line,
        leftText: left?.text ?? "",
        rightLine: right?.line,
        rightText: right?.text ?? "",
      });
    }
    pendingDeletes = [];
    pendingAdds = [];
  };

  for (const rawLine of lines) {
    if (rawLine.startsWith("@@")) {
      flushPendingRows();
      const parsedHeader = parsePatchHeader(rawLine);
      currentLeftLine = parsedHeader?.leftStart ?? 0;
      currentRightLine = parsedHeader?.rightStart ?? 0;
      currentHunk = { header: rawLine, rows: [] };
      if (includeDetails) hunks.push(currentHunk);
      continue;
    }
    if (!currentHunk) continue;
    if (!rawLine) continue;
    if (rawLine.startsWith("\\")) continue;

    const marker = rawLine[0];
    const text = rawLine.slice(1);
    if (marker === " ") {
      flushPendingRows();
      if (includeDetails) {
        currentHunk.rows.push({
          kind: "context",
          leftLine: currentLeftLine,
          leftText: text,
          rightLine: currentRightLine,
          rightText: text,
        });
      }
      currentLeftLine += 1;
      currentRightLine += 1;
      continue;
    }
    if (marker === "-") {
      removed += 1;
      pendingDeletes.push({ line: currentLeftLine, text });
      currentLeftLine += 1;
      continue;
    }
    if (marker === "+") {
      added += 1;
      pendingAdds.push({ line: currentRightLine, text });
      currentRightLine += 1;
      continue;
    }
  }

  flushPendingRows();
  return { added, removed, hunks };
}

function parsePatchHeader(header: string): { leftStart: number; rightStart: number } | null {
  const match = header.match(/^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/u);
  if (!match) return null;
  return {
    leftStart: Number(match[1]),
    rightStart: Number(match[2]),
  };
}

function normalizePatchChangeType(value: unknown): ChatPatchChangeType {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (normalized === "add") return "create";
  if (normalized === "remove") return "delete";
  if (
    normalized === "create" ||
    normalized === "delete" ||
    normalized === "move" ||
    normalized === "rename" ||
    normalized === "update"
  ) {
    return normalized;
  }
  return "unknown";
}

function formatPatchDisplayPath(fsPath: string, sessionCwd?: string): string {
  const normalizedPath = path.normalize(String(fsPath ?? "").trim());
  if (!normalizedPath) return "";
  if (!sessionCwd) return normalizedPath;

  try {
    const relativePath = path.relative(sessionCwd, normalizedPath);
    if (relativePath && !relativePath.startsWith("..") && !path.isAbsolute(relativePath)) {
      return relativePath;
    }
  } catch {
    // Fall back to the original path when relative formatting fails.
  }
  return normalizedPath;
}

function parseClaudeMessageContent(content: unknown): {
  messageText: string;
  toolCalls: Array<{ callId?: string; name?: string; argumentsText?: string; input?: unknown }>;
  toolResults: Array<{ callId?: string; outputText?: string; isError?: boolean }>;
} {
  if (typeof content === "string") {
    return { messageText: content, toolCalls: [], toolResults: [] };
  }
  const items = Array.isArray(content) ? content : content && typeof content === "object" ? [content] : null;
  if (!items) {
    return { messageText: "", toolCalls: [], toolResults: [] };
  }

  const messageTexts: string[] = [];
  const toolCalls: Array<{ callId?: string; name?: string; argumentsText?: string; input?: unknown }> = [];
  const toolResults: Array<{ callId?: string; outputText?: string; isError?: boolean }> = [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const type = typeof (item as { type?: unknown }).type === "string" ? (item as { type: string }).type : "";

    if (type === "text" || type === "input_text" || type === "output_text") {
      const text = typeof (item as { text?: unknown }).text === "string" ? (item as { text: string }).text : "";
      if (text) messageTexts.push(text);
      continue;
    }

    if (type === "tool_use") {
      const callId =
        typeof (item as { id?: unknown }).id === "string"
          ? (item as { id: string }).id
          : typeof (item as { tool_use_id?: unknown }).tool_use_id === "string"
            ? (item as { tool_use_id: string }).tool_use_id
            : undefined;
      const name = typeof (item as { name?: unknown }).name === "string" ? (item as { name: string }).name : undefined;
      const input = (item as { input?: unknown }).input;
      const argumentsText =
        typeof input === "string" ? input : input !== undefined ? safeJsonStringify(input) : undefined;
      toolCalls.push({ callId, name, argumentsText, input });
      continue;
    }

    if (type === "tool_result") {
      const callId =
        typeof (item as { tool_use_id?: unknown }).tool_use_id === "string"
          ? (item as { tool_use_id: string }).tool_use_id
          : typeof (item as { id?: unknown }).id === "string"
            ? (item as { id: string }).id
            : undefined;
      const outputText = extractClaudeToolResultText((item as { content?: unknown }).content);
      const isError = (item as { is_error?: unknown }).is_error === true;
      toolResults.push({ callId, outputText, ...(isError ? { isError } : {}) });
      continue;
    }

    if (typeof (item as { text?: unknown }).text === "string") {
      messageTexts.push((item as { text: string }).text);
    }
  }

  return {
    messageText: messageTexts.join(""),
    toolCalls,
    toolResults,
  };
}

function detectClaudeMessageRole(obj: any): "user" | "assistant" | null {
  return detectClaudeMaterializedMessageRole(obj);
}

function getClaudeMessageContent(obj: any): unknown {
  if (obj?.message && typeof obj.message === "object" && "content" in obj.message) {
    return (obj.message as { content?: unknown }).content;
  }
  if (obj && typeof obj === "object" && "content" in obj) return (obj as { content?: unknown }).content;
  return undefined;
}

function extractClaudeToolResultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const texts: string[] = [];
    for (const item of content) {
      if (typeof item === "string") {
        texts.push(item);
        continue;
      }
      if (item && typeof item === "object") {
        const type = typeof (item as { type?: unknown }).type === "string" ? (item as { type: string }).type : "";
        if (type === "text" || type === "input_text" || type === "output_text") {
          const text = typeof (item as { text?: unknown }).text === "string" ? (item as { text: string }).text : "";
          if (text) texts.push(text);
          continue;
        }
        if (typeof (item as { text?: unknown }).text === "string") {
          texts.push((item as { text: string }).text);
          continue;
        }
      }
      texts.push(safeJsonStringify(item));
    }
    return texts.join("\n");
  }
  if (content === undefined) return "";
  return safeJsonStringify(content);
}

function safeJsonStringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function normalizeText(s: string): string {
  return s.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

function hasText(value: unknown): boolean {
  return typeof value === "string" && value.length > 0;
}

export function hasUnnamedToolDetail(name: string, value: unknown): boolean {
  return !/\S/u.test(name) && typeof value === "string" && /\S/u.test(value);
}
