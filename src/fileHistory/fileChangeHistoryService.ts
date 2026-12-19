import { readClaudeAgentSnapshot, resolveClaudeAgentHistory } from "../sessions/claudeAgentHistory";
import { isClaudeVoiceCallRecord, readClaudeVoiceCallLegacyPresentation } from "../chat/claudeVoiceCall";
import * as fs from "node:fs";
import * as path from "node:path";
import { performance } from "node:perf_hooks";
import { readJsonlLines } from "../utils/sessionFileReader";
import * as vscode from "vscode";
import { extractClaudeTerminalOutput } from "../chat/claudeTerminalOutput";
import type {
  ChatPatchChangeType,
  ChatPatchEntry,
  ChatPatchHunk,
  ChatPatchRow,
} from "../chat/chatTypes";
import { t } from "../i18n";
import type { CodexHistoryViewerConfig } from "../settings";
import {
  buildClaudePatchBookmarkGroupId,
  buildCodexPatchBookmarkGroupId,
  resolveClaudeToolCallId,
} from "../services/bookmarkIdentity";
import {
  detectClaudeMaterializedMessageRole,
  extractClaudeLocalCommandOutputContent,
  extractClaudeMessageContent,
  extractClaudeRequestInterruptionContent,
  isCodexTurnAbortedContent,
  selectClaudeControlContent,
} from "../chat/chatAttachments";
import { createClaudePastedPromptResolver } from "../chat/claudePastedPrompt";
import { isClaudeInternalUserRecord } from "../chat/claudeTaskNotification";
import { extractCodexToolOutputText } from "../chat/codexResponseItems";
import type { ProjectAssociationStore } from "../services/projectAssociationStore";
import { mapAssociatedProjectPath, type ProjectPathMapping } from "../services/projectPathMapper";
import type { SearchIndexPreparedSnapshot, SearchIndexScanReader } from "../services/searchIndexService";
import { acquireSearchIndexReader } from "../services/searchIndexReader";
import type { HistoryIndex, SessionSource, SessionSummary } from "../sessions/sessionTypes";
import { readSessionJsonlRecords } from "../sessions/codexHistoryBase";
import { ClaudeFileChangeTracker } from "../sessions/claudeFileChanges";
import {
  CodexFileChangeEventDeduper,
  isSuccessfulCodexFileChangeEvent,
  readCodexFileChangeEvent,
} from "../sessions/codexFileChangeEvents";
import { formatYmdHmsInTimeZone, toYmdInTimeZone, ymdToString } from "../utils/dateUtils";
import { resolveDateTimeSettings } from "../utils/dateTimeSettings";
import { normalizeCacheKey } from "../utils/fsUtils";
import {
  normalizeWhitespace,
  singleLineSnippet,
} from "../utils/textUtils";
import type {
  FileChangeHistoryCandidate,
  FileChangeHistoryCard,
  FileChangeHistoryDiffStats,
  FileChangeHistoryLoadResult,
  FileChangeHistoryLoadStats,
  FileChangeHistoryMatchedSide,
  FileChangeHistoryOrigin,
  FileChangeHistoryTarget,
} from "./fileChangeHistoryTypes";
import { selectFileChangeHistoryWindow } from "./fileChangeHistoryNavigation";
import { antigravityReader } from "../antigravity/antigravityReader";
import { projectAntigravityChat } from "../antigravity/antigravityChatModel";
import { getAntigravityTargetFingerprint } from "../antigravity/antigravityIdentity";
import { buildBookmarkKeyFromTargetFingerprint } from "../services/bookmarkStore";

interface ParsedPatchEntry {
  entry: ChatPatchEntry;
  bookmarkGroupId?: string;
  messageIndex?: number;
  timestampIso?: string;
  bookmarkKey?: string;
}

interface ParsedSessionResult {
  cards: FileChangeHistoryCard[];
  diffStats: FileChangeHistoryDiffStats;
}

interface ParsedPatchEntriesResult {
  entries: ParsedPatchEntry[];
  diffStats: FileChangeHistoryDiffStats;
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

interface ClaudeToolCall {
  callId?: string;
  name?: string;
  input?: unknown;
}

interface ClaudeParsedContent {
  toolCalls: ClaudeToolCall[];
}

type PathMatch = { matched: true; side: FileChangeHistoryMatchedSide } | { matched: false };

function createDiffStats(): FileChangeHistoryDiffStats {
  return {
    codexPatchApplyEnd: 0,
    codexFileChangeCompleted: 0,
    codexApplyPatchParsed: 0,
    codexApplyPatchFailedSkipped: 0,
    codexDuplicatesSuppressed: 0,
    claudeEditParsed: 0,
    claudeMultiEditParsed: 0,
    claudeWriteParsed: 0,
    claudeBashParsed: 0,
    antigravityUnconfirmedParsed: 0,
    antigravityUnavailable: 0,
    noRenderableSkipped: 0,
  };
}

function createLoadStats(): FileChangeHistoryLoadStats {
  return {
    candidateScanned: 0,
    parsedSessions: 0,
    matchedSessions: 0,
    pendingConsumed: 0,
    cardsProduced: 0,
    diffStats: createDiffStats(),
  };
}

function cloneDiffStats(stats: FileChangeHistoryDiffStats): FileChangeHistoryDiffStats {
  return { ...stats };
}

function addDiffStats(target: FileChangeHistoryDiffStats, source: FileChangeHistoryDiffStats): void {
  target.codexPatchApplyEnd += source.codexPatchApplyEnd;
  target.codexFileChangeCompleted += source.codexFileChangeCompleted;
  target.codexApplyPatchParsed += source.codexApplyPatchParsed;
  target.codexApplyPatchFailedSkipped += source.codexApplyPatchFailedSkipped;
  target.codexDuplicatesSuppressed += source.codexDuplicatesSuppressed;
  target.claudeEditParsed += source.claudeEditParsed;
  target.claudeMultiEditParsed += source.claudeMultiEditParsed;
  target.claudeWriteParsed += source.claudeWriteParsed;
  target.claudeBashParsed += source.claudeBashParsed;
  target.antigravityUnconfirmedParsed += source.antigravityUnconfirmedParsed;
  target.antigravityUnavailable += source.antigravityUnavailable;
  target.noRenderableSkipped += source.noRenderableSkipped;
}

function addClaudeDiffStats(stats: FileChangeHistoryDiffStats, toolCall: ClaudeToolCall, count: number): void {
  if (count <= 0) return;
  const toolName = normalizeToolName(toolCall.name);
  if (toolName.includes("multiedit")) stats.claudeMultiEditParsed += count;
  else if (toolName.includes("edit")) stats.claudeEditParsed += count;
  else if (toolName.includes("write")) stats.claudeWriteParsed += count;
  else if (toolName === "bash") stats.claudeBashParsed += count;
}

export class FileChangeHistoryService {
  private readonly projectAssociationStore?: ProjectAssociationStore;

  constructor(projectAssociationStore?: ProjectAssociationStore) {
    this.projectAssociationStore = projectAssociationStore;
  }

  public buildTarget(fileUri: vscode.Uri, workspaceFolder: vscode.WorkspaceFolder): FileChangeHistoryTarget {
    return {
      fsPath: path.normalize(fileUri.fsPath),
      workspaceRoot: path.normalize(workspaceFolder.uri.fsPath),
      workspaceName: workspaceFolder.name,
      fileName: path.basename(fileUri.fsPath),
    };
  }

  public async buildCandidates(params: {
    index: HistoryIndex;
    searchIndex: SearchIndexPreparedSnapshot;
    refreshSearchIndex: () => Promise<SearchIndexPreparedSnapshot>;
    canRetryWithLegacy?: (error: unknown) => boolean;
    target: FileChangeHistoryTarget;
    config: CodexHistoryViewerConfig;
    token?: vscode.CancellationToken;
    onUnavailableSources?: (sources: readonly import("../sessions/sessionTypes").SessionSource[]) => void;
  }): Promise<FileChangeHistoryCandidate[]> {
    const { index, target, config } = params;
    const checkpoint = createCandidateCheckpoint(params.token);
    await checkpoint();
    const projectPathMappings = this.getProjectPathMappings(target);
    let needles: readonly string[] | undefined;
    const getNeedles = async (): Promise<readonly string[]> =>
      needles ??= await buildSearchNeedles(target, projectPathMappings, checkpoint);

    const sessions: SessionSummary[] = [];
    for (const session of index.sessions) {
      await checkpoint();
      if (!isEnabledSource(session.source, config)) continue;
      if (!isSessionAllowedForWorkspace(session, target.workspaceRoot, projectPathMappings)) continue;
      sessions.push(session);
    }
    if (sessions.length === 0) return [];
    let initial = true;
    for (let cacheAttempt = 0; cacheAttempt < 2; cacheAttempt++) {
      const candidates: TimedFileChangeCandidate[] = [];
      try {
        const reader = await acquireSearchIndexReader(() => {
          if (!initial) return params.refreshSearchIndex();
          initial = false;
          return Promise.resolve(params.searchIndex);
        }, { cacheKeys: sessions.map(session => session.cacheKey), token: params.token });
        try {
          for (const session of sessions) {
            await checkpoint();
            // Index hits only rank candidates; raw session parsing remains the source of truth.
            const hintScore = await scoreFileChangeHints(reader, session, target, projectPathMappings, checkpoint);
            const fallbackScore = hintScore > 0 ? 0 : await scoreSearchMessages(reader, session, getNeedles, checkpoint);
            const matchScore = Math.max(hintScore, fallbackScore);
            candidates.push({ candidate: { session, matchScore }, sortTime: getSessionSortTime(session) });
          }
        } finally {
          await reader.dispose();
        }
        const sorted = await sortFileChangeCandidates(candidates, checkpoint);
        params.onUnavailableSources?.(reader.unavailableSources ?? []);
        return sorted;
      } catch (error) {
        throwIfCancelled(params.token);
        if (cacheAttempt === 0 && params.canRetryWithLegacy?.(error)) { initial = false; continue; }
        throw error;
      }
    }
    return [];
  }

  public async loadCards(params: {
    target: FileChangeHistoryTarget;
    candidates: readonly FileChangeHistoryCandidate[];
    nextCandidateIndex: number;
    pendingCards: readonly FileChangeHistoryCard[];
    limit: number;
    sessionInventory?: readonly SessionSummary[];
    origin?: FileChangeHistoryOrigin;
    token?: vscode.CancellationToken;
  }): Promise<FileChangeHistoryLoadResult> {
    const cards: FileChangeHistoryCard[] = [];
    let pendingCards = [...params.pendingCards];
    let nextCandidateIndex = Math.max(0, Math.floor(params.nextCandidateIndex));
    const limit = Math.max(1, Math.floor(params.limit));
    const stats = createLoadStats();
    const projectPathMappings = this.getProjectPathMappings(params.target);
    let revealCardId: string | undefined;

    throwIfCancelled(params.token);
    const consumed = Math.min(limit, pendingCards.length);
    cards.push(...pendingCards.slice(0, consumed));
    pendingCards = pendingCards.slice(consumed);
    stats.pendingConsumed = consumed;

    while (cards.length < limit && nextCandidateIndex < params.candidates.length) {
      throwIfCancelled(params.token);
      const candidate = params.candidates[nextCandidateIndex]!;
      nextCandidateIndex += 1;
      stats.candidateScanned += 1;
      const parsed = await this.parseSession(
        candidate.session,
        params.target,
        projectPathMappings,
        params.sessionInventory ?? params.candidates.map((item) => item.session),
        params.token,
      );
      stats.parsedSessions += 1;
      addDiffStats(stats.diffStats, parsed.diffStats);
      if (parsed.cards.length === 0) continue;
      stats.matchedSessions += 1;

      const selection = params.origin && normalizeCacheKey(candidate.session.fsPath) === normalizeCacheKey(params.origin.sessionFsPath)
        ? selectFileChangeHistoryWindow(parsed.cards, params.origin.entryId)
        : { cards: parsed.cards };
      revealCardId = selection.revealCardId ?? revealCardId;
      const remaining = limit - cards.length;
      cards.push(...selection.cards.slice(0, remaining));
      if (selection.cards.length > remaining) {
        pendingCards = selection.cards.slice(remaining).concat(pendingCards);
      }
    }

    const exhausted = nextCandidateIndex >= params.candidates.length && pendingCards.length === 0;
    stats.cardsProduced = cards.length;
    return { cards, revealCardId, nextCandidateIndex, pendingCards, exhausted, stats };
  }

  private async parseSession(
    session: SessionSummary,
    target: FileChangeHistoryTarget,
    projectPathMappings: readonly ProjectPathMapping[],
    sessionInventory: readonly SessionSummary[],
    token?: vscode.CancellationToken,
  ): Promise<ParsedSessionResult> {
    const parsed =
      session.source === "codex"
        ? await parseCodexSession(session, target, projectPathMappings, sessionInventory, token)
        : session.source === "antigravity" ? await parseAntigravitySession(session, target, projectPathMappings, token)
        : await parseClaudeSession(session, target, projectPathMappings, token);
    const renderableEntries = parsed.entries.filter((item) => hasRenderableDiff(item.entry) || (
      session.source === "claude" && !item.entry.incomplete && !item.entry.evidence
      && (item.entry.changeType === "create" || item.entry.changeType === "delete")
    ) || (
      session.source === "antigravity" && item.entry.evidence === "unconfirmed" && item.entry.detailsOmitted === true
    ));
    const diffStats = cloneDiffStats(parsed.diffStats);
    diffStats.noRenderableSkipped += parsed.entries.length - renderableEntries.length;
    const cards = renderableEntries.map((item, index) => toHistoryCard(session, target, projectPathMappings, item, index));
    cards.sort((a, b) => {
      const at = parseTimeMs(a.timestampIso);
      const bt = parseTimeMs(b.timestampIso);
      if (at !== bt) return at - bt;
      return a.id.localeCompare(b.id);
    });
    return { cards, diffStats };
  }

  private getProjectPathMappings(target: FileChangeHistoryTarget): ProjectPathMapping[] {
    const store = this.projectAssociationStore;
    if (!store || store.isEmpty()) return [];
    return store.getRelocationSourcesForTargetCwd(target.workspaceRoot).map((source) => ({
      sourceCwd: source.sourceCwd,
      targetCwd: target.workspaceRoot,
    }));
  }
}

async function parseAntigravitySession(session: SessionSummary, target: FileChangeHistoryTarget, mappings: readonly ProjectPathMapping[], token?: vscode.CancellationToken): Promise<ParsedPatchEntriesResult> {
  const diffStats = createDiffStats(), entries: ParsedPatchEntry[] = [];
  try {
    const data = await antigravityReader.readSession(session.fsPath, token);
    throwIfCancelled(token);
    const { model } = projectAntigravityChat(data, session.fsPath, session.storage.rootPath, { includeDetails: true, images: { enabled: false, maxSizeMB: 1, thumbnailSize: "small" } });
    for (const item of model.items) {
      throwIfCancelled(token);
      if (item.type !== "patchGroup") continue;
      const fingerprint = getAntigravityTargetFingerprint(item);
      const bookmarkKey = fingerprint ? buildBookmarkKeyFromTargetFingerprint(session.cacheKey, fingerprint.kind, fingerprint.targetHash) : undefined;
      for (const entry of item.entries) {
        if (!matchPatchPaths(entry.path, entry.movePath, session.meta.cwd, target, mappings).matched) continue;
        entries.push({ entry, bookmarkGroupId: item.bookmarkGroupId, messageIndex: item.messageIndex, timestampIso: item.timestampIso, bookmarkKey });
        diffStats.antigravityUnconfirmedParsed++;
      }
    }
  } catch {
    throwIfCancelled(token);
    diffStats.antigravityUnavailable++;
  }
  return { entries, diffStats };
}

async function parseCodexSession(
  session: SessionSummary,
  target: FileChangeHistoryTarget,
  projectPathMappings: readonly ProjectPathMapping[],
  sessionInventory: readonly SessionSummary[],
  token?: vscode.CancellationToken,
): Promise<ParsedPatchEntriesResult> {
  const out: ParsedPatchEntry[] = [];
  const diffStats = createDiffStats();
  let messageIndex = 0;
  const pendingApplyPatchEntries = new Map<string, ParsedPatchEntry[]>();
  const mergeStateByGroup = new Map<string, Map<string, number>>();
  const fileChangeDeduper = new CodexFileChangeEventDeduper();

  for await (const record of readSessionJsonlRecords(session.fsPath, "codex", {
    applyCodexRollbacks: true,
    sessionInventory,
    token,
    cancellationErrorFactory: () => new vscode.CancellationError(),
  })) {
    throwIfCancelled(token);
    const obj = record.value;
    const lineIndex = record.lineIndex;

    if (obj?.type === "response_item" && obj?.payload?.type === "message") {
      const role = obj?.payload?.role;
      if (role === "user" && isCodexTurnAbortedContent(obj?.payload?.content)) continue;
      if (role === "user" || role === "assistant") messageIndex += 1;
      continue;
    }

    const customApplyPatchInput = readCodexCustomApplyPatchInput(obj);
    if (customApplyPatchInput !== undefined) {
      const callId = typeof obj?.payload?.call_id === "string" ? obj.payload.call_id : `apply_patch:${lineIndex}`;
      const timestampIso = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
      const entries = buildCodexApplyPatchEntries(customApplyPatchInput, session.meta.cwd, target, projectPathMappings, callId);
      if (entries.length > 0) {
        diffStats.codexApplyPatchParsed += entries.length;
        const bookmarkGroupId = `apply:${callId}`;
        pendingApplyPatchEntries.set(
          callId,
          entries.map((entry) => ({
            entry,
            bookmarkGroupId,
            messageIndex: messageIndex > 0 ? messageIndex : undefined,
            timestampIso: timestampIso ?? session.lastActivityAtIso ?? session.startedAtIso ?? session.meta.timestampIso,
          })),
        );
      }
      continue;
    }

    if (obj?.type === "response_item" && isCodexToolCallOutput(obj?.payload?.type)) {
      const callId = typeof obj?.payload?.call_id === "string" ? obj.payload.call_id : undefined;
      const outputText = extractCodexToolOutputText(obj?.payload?.output) || undefined;
      if (callId && isApplyPatchFailureOutput(outputText)) {
        diffStats.codexApplyPatchFailedSkipped += pendingApplyPatchEntries.get(callId)?.length ?? 0;
        pendingApplyPatchEntries.delete(callId);
      }
      continue;
    }

    const fileChangeEvent = readCodexFileChangeEvent(obj);
    if (!fileChangeEvent) continue;
    const rawOperationId = fileChangeEvent.operationId;
    const callId = rawOperationId ?? `patch:${lineIndex}`;
    const groupKey = buildCodexPatchBookmarkGroupId(obj, lineIndex);
    const timestampIso = fileChangeEvent.timestampIso;
    const entries = buildCodexPatchEntries(fileChangeEvent.changes, session.meta.cwd, target, projectPathMappings, callId);
    const removedByCallIdCount = rawOperationId ? pendingApplyPatchEntries.get(rawOperationId)?.length ?? 0 : 0;
    const removedByCallId = rawOperationId ? pendingApplyPatchEntries.delete(rawOperationId) : false;
    if (removedByCallId) diffStats.codexDuplicatesSuppressed += removedByCallIdCount;
    if (!removedByCallId && entries.length > 0) {
      diffStats.codexDuplicatesSuppressed += removeMatchingPendingApplyPatchEntries(
        pendingApplyPatchEntries,
        entries,
        messageIndex > 0 ? messageIndex : undefined,
      );
    }
    if (!isSuccessfulCodexFileChangeEvent(fileChangeEvent)) continue;
    if (fileChangeDeduper.shouldSuppress(fileChangeEvent)) {
      diffStats.codexDuplicatesSuppressed += entries.length;
      continue;
    }
    if (fileChangeEvent.source === "patchApplyEnd") diffStats.codexPatchApplyEnd += entries.length;
    else diffStats.codexFileChangeCompleted += entries.length;
    for (const entry of entries) {
      const merged = appendMergedParsedPatchEntry(
        out,
        {
          entry,
          bookmarkGroupId: groupKey,
          messageIndex: messageIndex > 0 ? messageIndex : undefined,
          timestampIso: timestampIso ?? session.lastActivityAtIso ?? session.startedAtIso ?? session.meta.timestampIso,
        },
        groupKey,
        mergeStateByGroup,
      );
      if (merged) diffStats.codexDuplicatesSuppressed += 1;
    }
  }

  for (const [key, entries] of pendingApplyPatchEntries.entries()) {
    for (const parsed of entries) {
      const merged = appendMergedParsedPatchEntry(out, parsed, `apply:${key}`, mergeStateByGroup);
      if (merged) diffStats.codexDuplicatesSuppressed += 1;
    }
  }
  return { entries: out, diffStats };
}

async function parseClaudeSession(
  session: SessionSummary,
  target: FileChangeHistoryTarget,
  projectPathMappings: readonly ProjectPathMapping[],
  token?: vscode.CancellationToken,
): Promise<ParsedPatchEntriesResult> {
  const out: ParsedPatchEntry[] = [];
  const diffStats = createDiffStats();
  const changes = new ClaudeFileChangeTracker<{ bookmarkGroupId: string; messageIndex?: number; timestampIso?: string; name?: string }>();
  throwIfCancelled(token);
  const pastedPromptResolver = await createClaudePastedPromptResolver(session.fsPath);
  throwIfCancelled(token);
  const cancellationErrorFactory = () => new vscode.CancellationError();
  const agentProjection = await resolveClaudeAgentHistory(session.fsPath, { token, cancellationErrorFactory, claudeSessionsRoot: session.storage.rootPath });
  const snapshot = agentProjection?.snapshot;
  const stream = snapshot ? undefined : fs.createReadStream(session.fsPath, { encoding: "utf8" });
  const lines = snapshot ? readClaudeAgentSnapshot(snapshot) : readJsonlLines(stream!, { token, cancellationErrorFactory });
  let messageIndex = 0;
  let lineIndex = 0;

  try {
    for await (const line of lines) {
      throwIfCancelled(token);
      lineIndex += 1;
      if (agentProjection && !agentProjection.ownLines.has(lineIndex)) continue;
      if (!line) continue;

      const obj = parseJsonLine(line);
      if (!obj) continue;
      if (isClaudeVoiceCallRecord(obj)) {
        messageIndex += (await readClaudeVoiceCallLegacyPresentation(obj)).messageIncrement;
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
      if (role === "user" && extractClaudeRequestInterruptionContent(controlContent, obj)) continue;
      if (role === "user" && extractClaudeLocalCommandOutputContent(controlContent)) continue;
      if (extractClaudeTerminalOutput(obj, controlContent)) {
        messageIndex += 1;
        continue;
      }
      const parsed = parseClaudeMessageContent(rawContent);
      changes.acceptResults(obj);
      // Count the same visible text and attachments as Chat without loading image payloads.
      throwIfCancelled(token);
      const extracted = await extractClaudeMessageContent(rawContent, session.meta.cwd, { enabled: false }, { role, pastedPrompt, record: obj });
      throwIfCancelled(token);
      if (extracted.text.trim() || extracted.attachments.length > 0) messageIndex += 1;
      const timestampIso = resolveClaudeDiffTimestamp(obj, session);

      for (let toolCallIndex = 0; toolCallIndex < parsed.toolCalls.length; toolCallIndex += 1) {
        const toolCall = parsed.toolCalls[toolCallIndex]!;
        const callId = resolveClaudeToolCallId(toolCall.callId, lineIndex, toolCallIndex);
        const bookmarkGroupId = buildClaudePatchBookmarkGroupId(toolCall.callId, lineIndex, toolCallIndex, messageIndex);
        changes.register(toolCall, callId, { bookmarkGroupId, messageIndex: messageIndex > 0 ? messageIndex : undefined, timestampIso, name: toolCall.name });
      }
    }
  } finally {
    stream?.close();
  }

  for (const operation of changes.operations) {
    throwIfCancelled(token);
    const entries = operation.projection.entries.filter(entry => matchPatchPaths(entry.path, undefined, session.meta.cwd, target, projectPathMappings).matched);
    addClaudeDiffStats(diffStats, { name: operation.context.name }, entries.length);
    for (const entry of entries) out.push({ ...operation.context,
      entry: { ...entry, displayPath: formatPatchDisplayPath(entry.path, session.meta.cwd, target.workspaceRoot, projectPathMappings) } });
  }
  return { entries: out, diffStats };
}

function buildCodexPatchEntries(
  changes: unknown,
  sessionCwd: string | undefined,
  target: FileChangeHistoryTarget,
  projectPathMappings: readonly ProjectPathMapping[],
  callId: string,
): ChatPatchEntry[] {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) return [];
  const entries: ChatPatchEntry[] = [];
  let index = 0;
  for (const [rawPath, rawChange] of Object.entries(changes as Record<string, unknown>)) {
    const change = rawChange && typeof rawChange === "object" ? (rawChange as Record<string, unknown>) : {};
    const movePath = typeof change.move_path === "string" ? change.move_path : undefined;
    const match = matchPatchPaths(rawPath, movePath, sessionCwd, target, projectPathMappings);
    if (!match.matched) {
      index += 1;
      continue;
    }

    const unifiedDiff = typeof change.unified_diff === "string" ? change.unified_diff : "";
    const content = typeof change.content === "string" ? change.content : undefined;
    const changeType = normalizePatchChangeType(change.type);
    const parsed = parseCodexPatchApplyEndChange(changeType, unifiedDiff, content);
    const id = `${callId}:${index}`;
    entries.push({
      id,
      callId,
      path: rawPath,
      displayPath: formatPatchDisplayPath(rawPath, sessionCwd, target.workspaceRoot, projectPathMappings),
      movePath,
      moveDisplayPath: movePath ? formatPatchDisplayPath(movePath, sessionCwd, target.workspaceRoot, projectPathMappings) : undefined,
      changeType,
      added: parsed.added,
      removed: parsed.removed,
      hunks: parsed.hunks,
    });
    index += 1;
  }
  return entries;
}

function readCodexCustomApplyPatchInput(obj: any): string | undefined {
  if (obj?.type !== "response_item" || obj?.payload?.type !== "custom_tool_call") return undefined;
  if (normalizeToolName(obj?.payload?.name) !== "applypatch") return undefined;
  return typeof obj?.payload?.input === "string" ? obj.payload.input : undefined;
}

function buildCodexApplyPatchEntries(
  patchText: string,
  sessionCwd: string | undefined,
  target: FileChangeHistoryTarget,
  projectPathMappings: readonly ProjectPathMapping[],
  callId: string,
): ChatPatchEntry[] {
  const lines = String(patchText ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const entries: ChatPatchEntry[] = [];
  let current: ApplyPatchFileAccumulator | null = null;
  let index = 0;

  const flush = (): void => {
    if (!current) return;
    flushApplyPatchPendingRows(current);
    const match = matchPatchPaths(current.path, current.movePath, sessionCwd, target, projectPathMappings);
    if (match.matched && hasRenderableApplyPatch(current)) {
      entries.push({
        id: `${callId}:apply:${index}`,
        callId,
        path: current.path,
        displayPath: formatPatchDisplayPath(current.path, sessionCwd, target.workspaceRoot, projectPathMappings),
        movePath: current.movePath,
        moveDisplayPath: current.movePath
          ? formatPatchDisplayPath(current.movePath, sessionCwd, target.workspaceRoot, projectPathMappings)
          : undefined,
        changeType: current.changeType,
        added: current.added,
        removed: current.removed,
        hunks: current.hunks,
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
      current.currentHunk = { header: "@@ -0,0 +1 @@", rows: [] };
      current.hunks.push(current.currentHunk);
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
      current.currentHunk = { header: line, rows: [] };
      current.hunks.push(current.currentHunk);
      continue;
    }

    appendApplyPatchChangeLine(current, line);
  }
  flush();
  return entries;
}

function removeMatchingPendingApplyPatchEntries(
  pendingApplyPatchEntries: Map<string, ParsedPatchEntry[]>,
  entries: ChatPatchEntry[],
  messageIndex?: number,
): number {
  const targetSignature = buildPatchEntriesSignature(entries);
  if (!targetSignature) return 0;

  let fallbackKey: string | undefined;
  let fallbackCount = 0;
  for (const [key, pending] of pendingApplyPatchEntries.entries()) {
    if (buildPatchEntriesSignature(pending.map((item) => item.entry)) !== targetSignature) continue;
    if (messageIndex && pending.some((item) => item.messageIndex === messageIndex)) {
      pendingApplyPatchEntries.delete(key);
      return pending.length;
    }
    fallbackKey = key;
    fallbackCount = pending.length;
  }

  if (!fallbackKey) return 0;
  pendingApplyPatchEntries.delete(fallbackKey);
  return fallbackCount;
}

function appendMergedParsedPatchEntry(
  out: ParsedPatchEntry[],
  parsed: ParsedPatchEntry,
  groupKey: string,
  mergeStateByGroup: Map<string, Map<string, number>>,
): boolean {
  const entry = parsed.entry;
  const resetKey = getCodexPatchMergePath(entry);
  const canMerge = entry.changeType === "update" && !entry.movePath && !entry.moveDisplayPath;
  let mergeState = mergeStateByGroup.get(groupKey);
  if (!mergeState) {
    mergeState = new Map<string, number>();
    mergeStateByGroup.set(groupKey, mergeState);
  }

  if (canMerge && resetKey) {
    const existingIndex = mergeState.get(resetKey);
    if (existingIndex !== undefined) {
      out[existingIndex] = mergeParsedPatchEntry(out[existingIndex]!, parsed);
      return true;
    }
  }

  out.push(cloneParsedPatchEntry(parsed));
  if (!resetKey) return false;
  if (canMerge) mergeState.set(resetKey, out.length - 1);
  else mergeState.delete(resetKey);
  return false;
}

function mergeParsedPatchEntry(base: ParsedPatchEntry, next: ParsedPatchEntry): ParsedPatchEntry {
  return {
    ...base,
    bookmarkGroupId: next.bookmarkGroupId ?? base.bookmarkGroupId,
    timestampIso: next.timestampIso ?? base.timestampIso,
    entry: mergePatchEntry(base.entry, next.entry),
  };
}

function cloneParsedPatchEntry(parsed: ParsedPatchEntry): ParsedPatchEntry {
  return {
    ...parsed,
    entry: clonePatchEntry(parsed.entry),
  };
}

function mergePatchEntry(base: ChatPatchEntry, next: ChatPatchEntry): ChatPatchEntry {
  return {
    ...base,
    added: (base.added || 0) + (next.added || 0),
    removed: (base.removed || 0) + (next.removed || 0),
    detailsOmitted: base.detailsOmitted === true || next.detailsOmitted === true ? true : undefined,
    hunks: [...(base.hunks ?? []), ...(next.hunks ?? [])],
  };
}

function clonePatchEntry(entry: ChatPatchEntry): ChatPatchEntry {
  return {
    ...entry,
    hunks: [...(entry.hunks ?? [])],
  };
}

function getCodexPatchMergePath(entry: ChatPatchEntry): string {
  const raw = entry.movePath || entry.moveDisplayPath || entry.path || entry.displayPath;
  return normalizePatchSignaturePath(raw).toLowerCase();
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
  if (text === "/dev/null") return "";
  return path.normalize(text).replace(/\\/g, "/");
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
  return acc.hunks.some((hunk) => hunk.rows.length > 0);
}

function appendApplyPatchChangeLine(acc: ApplyPatchFileAccumulator, line: string): void {
  if (!acc.currentHunk) {
    acc.currentHunk = { header: "@@", rows: [] };
    acc.hunks.push(acc.currentHunk);
  }

  if (acc.changeType === "create") {
    if (!line.startsWith("+")) return;
    acc.currentHunk.rows.push({
      kind: "add",
      leftText: "",
      rightLine: acc.rightLine,
      rightText: line.slice(1),
    });
    acc.rightLine += 1;
    acc.added += 1;
    return;
  }

  const marker = line[0];
  const text = line.slice(1);
  if (marker === " ") {
    flushApplyPatchPendingRows(acc);
    acc.currentHunk.rows.push({
      kind: "context",
      leftText: text,
      rightText: text,
    });
    return;
  }
  if (marker === "-") {
    acc.pendingDeletes.push(text);
    acc.removed += 1;
    return;
  }
  if (marker === "+") {
    acc.pendingAdds.push(text);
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

function toHistoryCard(
  session: SessionSummary,
  target: FileChangeHistoryTarget,
  projectPathMappings: readonly ProjectPathMapping[],
  parsed: ParsedPatchEntry,
  index: number,
): FileChangeHistoryCard {
  const entry = parsed.entry;
  const timestampIso = parsed.timestampIso;
  const dateInfo = formatCardDate(timestampIso);
  const matched = matchPatchPaths(entry.path, entry.movePath, session.meta.cwd, target, projectPathMappings);
  const side = matched.matched ? matched.side : "path";
  const sourceLabel = getSourceLabel(session.source);
  const id = `fch-${hashString(
    [session.cacheKey, parsed.messageIndex ?? "", timestampIso ?? "", entry.id, index].join("\u0000"),
  )}`;
  return {
    id,
    source: session.source,
    sourceLabel,
    sessionFsPath: session.fsPath,
    sessionCacheKey: session.cacheKey,
    ...resolveSessionTitle(session, sourceLabel, timestampIso),
    sessionCwd: session.meta.cwd,
    bookmarkGroupId: parsed.bookmarkGroupId,
    messageIndex: parsed.messageIndex,
    timestampIso,
    localDate: dateInfo.localDate,
    dateTimeLabel: dateInfo.dateTimeLabel,
    ...(dateInfo.unknownDate ? { unknownDate: true as const } : {}),
    changeType: entry.changeType,
    matchedSide: side,
    path: entry.path,
    displayPath: entry.displayPath,
    movePath: entry.movePath,
    moveDisplayPath: entry.moveDisplayPath,
    added: entry.added,
    removed: entry.removed,
    bookmarkKey: parsed.bookmarkKey,
    entry,
  };
}

interface TimedFileChangeCandidate {
  readonly candidate: FileChangeHistoryCandidate;
  readonly sortTime: number;
}

function createCandidateCheckpoint(token?: vscode.CancellationToken): () => Promise<void> {
  let lastYield = performance.now();
  return async () => {
    throwIfCancelled(token);
    if (performance.now() - lastYield < 8) return;
    await new Promise<void>(resolve => setImmediate(resolve));
    lastYield = performance.now();
    throwIfCancelled(token);
  };
}

async function sortFileChangeCandidates(
  values: TimedFileChangeCandidate[],
  checkpoint: () => Promise<void>,
): Promise<FileChangeHistoryCandidate[]> {
  const compare = (a: TimedFileChangeCandidate, b: TimedFileChangeCandidate): number => {
    if (a.sortTime !== b.sortTime) return a.sortTime - b.sortTime;
    if (a.candidate.matchScore !== b.candidate.matchScore) return b.candidate.matchScore - a.candidate.matchScore;
    return a.candidate.session.fsPath.localeCompare(b.candidate.session.fsPath);
  };
  // Bound native sorting, then merge stably without blocking cancellation for the whole inventory.
  const runSize = 256;
  for (let start = 0; start < values.length; start += runSize) {
    await checkpoint();
    const run = values.slice(start, start + runSize).sort(compare);
    for (let offset = 0; offset < run.length; offset++) {
      await checkpoint();
      values[start + offset] = run[offset]!;
    }
  }
  let scratch = new Array<TimedFileChangeCandidate>(values.length);
  for (let width = runSize; width < values.length; width *= 2) {
    for (let start = 0; start < values.length; start += width * 2) {
      let left = start;
      const middle = Math.min(start + width, values.length);
      let right = middle;
      const end = Math.min(start + width * 2, values.length);
      for (let output = start; output < end; output++) {
        await checkpoint();
        scratch[output] = left < middle && (right >= end || compare(values[left]!, values[right]!) <= 0)
          ? values[left++]!
          : values[right++]!;
      }
    }
    [values, scratch] = [scratch, values];
  }
  const candidates: FileChangeHistoryCandidate[] = [];
  for (const value of values) {
    await checkpoint();
    candidates.push(value.candidate);
  }
  await checkpoint();
  return candidates;
}

async function scoreFileChangeHints(
  reader: SearchIndexScanReader,
  session: SessionSummary,
  target: FileChangeHistoryTarget,
  projectPathMappings: readonly ProjectPathMapping[],
  checkpoint: () => Promise<void>,
): Promise<number> {
  const hints = await reader.getFileChangeHints(session.cacheKey) ?? [];
  let score = 0;
  for (const hint of hints) {
    await checkpoint();
    for (const hintPath of hint.paths) {
      await checkpoint();
      if (!matchesPathCandidate(hintPath, session.meta.cwd, target, projectPathMappings)) continue;
      score = Math.max(score, hint.origin === "codexPatch" ? 100 : hint.hasDiffLikeContent ? 80 : 40);
    }
  }
  return score;
}

async function scoreSearchMessages(
  reader: SearchIndexScanReader,
  session: SessionSummary,
  getNeedles: () => Promise<readonly string[]>,
  checkpoint: () => Promise<void>,
): Promise<number> {
  const texts = reader.iterateToolTexts(session.cacheKey, checkpoint);
  for await (const text of texts) {
    await checkpoint();
    if (text.length === 0) continue;
    const needles = await getNeedles();
    // Keep whole-message Unicode case conversion, including context-sensitive final sigma.
    const haystack = text.toLowerCase();
    await checkpoint();
    for (const needle of needles) {
      await checkpoint();
      if (needle.length > 0 && haystack.includes(needle)) {
        await checkpoint();
        return 20;
      }
    }
  }
  await checkpoint();
  return 0;
}

async function buildSearchNeedles(
  target: FileChangeHistoryTarget,
  projectPathMappings: readonly ProjectPathMapping[],
  checkpoint: () => Promise<void>,
): Promise<string[]> {
  const needles: string[] = [];
  const seen = new Set<string>();
  const addValue = async (value: string): Promise<void> => {
    await checkpoint();
    const text = String(value ?? "").trim();
    if (!text) return;
    // Stream the original variant order instead of retaining the quadratic intermediate list.
    for (const variant of [text, text.replace(/\\/g, "/"), text.replace(/\//g, "\\")]) {
      await checkpoint();
      const normalized = variant.toLowerCase().trim();
      if (!normalized) continue;
      const key = normalized.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      needles.push(normalized);
    }
  };
  const relative = safeRelativePath(target.workspaceRoot, target.fsPath);
  for (const value of [target.fsPath, relative, path.basename(target.fsPath)]) await addValue(value);

  for (const sourcePath of await buildAssociatedTargetPaths(target.fsPath, projectPathMappings, checkpoint)) {
    await addValue(sourcePath);
    for (const mapping of projectPathMappings) {
      await checkpoint();
      if (!isPathInsideOrEqual(sourcePath, mapping.sourceCwd)) continue;
      await addValue(safeRelativePath(mapping.sourceCwd, sourcePath));
    }
  }

  await checkpoint();
  return needles;
}

async function buildAssociatedTargetPaths(
  targetPath: string,
  projectPathMappings: readonly ProjectPathMapping[],
  checkpoint: () => Promise<void>,
): Promise<string[]> {
  const out: string[] = [];
  const seen = new Set<string>();
  const normalizedTargetPath = path.normalize(targetPath);
  for (const mapping of projectPathMappings) {
    await checkpoint();
    const sourceCwd = String(mapping.sourceCwd ?? "").trim();
    const targetCwd = String(mapping.targetCwd ?? "").trim();
    if (!sourceCwd || !targetCwd) continue;
    if (!isPathInsideOrEqual(normalizedTargetPath, targetCwd)) continue;
    const rel = safeRelativePath(targetCwd, normalizedTargetPath);
    const sourcePath = (rel ? path.join(sourceCwd, rel) : sourceCwd).trim();
    const key = sourcePath.toLowerCase();
    if (!sourcePath || seen.has(key)) continue;
    seen.add(key);
    out.push(sourcePath);
  }
  await checkpoint();
  return out;
}

function isEnabledSource(source: SessionSource, config: CodexHistoryViewerConfig): boolean {
  return source === "codex" ? config.enableCodexSource || config.enableCodexArchivedSessions : source === "antigravity" ? config.enableAntigravitySource === true : config.enableClaudeSource;
}

function isSessionAllowedForWorkspace(
  session: SessionSummary,
  workspaceRoot: string,
  projectPathMappings: readonly ProjectPathMapping[],
): boolean {
  const cwd = typeof session.meta.cwd === "string" ? session.meta.cwd.trim() : "";
  if (!cwd) return true;
  if (isPathInsideOrEqual(cwd, workspaceRoot) || isPathInsideOrEqual(workspaceRoot, cwd)) return true;
  return projectPathMappings.some(
    (mapping) => isPathInsideOrEqual(cwd, mapping.sourceCwd) || isPathInsideOrEqual(mapping.sourceCwd, cwd),
  );
}

function matchPatchPaths(
  rawPath: string | undefined,
  movePath: string | undefined,
  sessionCwd: string | undefined,
  target: FileChangeHistoryTarget,
  projectPathMappings: readonly ProjectPathMapping[],
): PathMatch {
  const pathMatches = rawPath ? matchesPathCandidate(rawPath, sessionCwd, target, projectPathMappings) : false;
  const moveMatches = movePath ? matchesPathCandidate(movePath, sessionCwd, target, projectPathMappings) : false;
  if (pathMatches && moveMatches) return { matched: true, side: "both" };
  if (pathMatches) return { matched: true, side: "path" };
  if (moveMatches) return { matched: true, side: "movePath" };
  return { matched: false };
}

function matchesPathCandidate(
  rawPath: string,
  sessionCwd: string | undefined,
  target: FileChangeHistoryTarget,
  projectPathMappings: readonly ProjectPathMapping[],
): boolean {
  const targetKey = normalizePathForCompare(target.fsPath);
  for (const candidate of resolvePathCandidates(rawPath, sessionCwd, target.workspaceRoot, projectPathMappings)) {
    if (normalizePathForCompare(candidate) === targetKey) return true;
  }
  return false;
}

function resolvePathCandidates(
  rawPath: string,
  sessionCwd: string | undefined,
  workspaceRoot: string,
  projectPathMappings: readonly ProjectPathMapping[],
): string[] {
  const cleaned = cleanupDiffPath(rawPath);
  if (!cleaned) return [];
  const values: string[] = [];
  if (path.isAbsolute(cleaned)) {
    values.push(path.normalize(cleaned));
  } else {
    if (sessionCwd) values.push(path.resolve(sessionCwd, cleaned));
    values.push(path.resolve(workspaceRoot, cleaned));
  }
  const mappedValues = values
    .map((value) => mapAssociatedProjectPath(value, projectPathMappings)?.fsPath)
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .map((value) => path.normalize(value));
  values.push(...mappedValues);
  return dedupeStrings(values);
}

function cleanupDiffPath(value: string): string {
  let text = String(value ?? "").trim().replace(/^"|"$/g, "");
  const tabIndex = text.indexOf("\t");
  if (tabIndex >= 0) text = text.slice(0, tabIndex).trim();
  if (text.startsWith("a/") || text.startsWith("b/")) text = text.slice(2);
  return text === "/dev/null" ? "" : text;
}

function formatPatchDisplayPath(
  rawPath: string,
  sessionCwd: string | undefined,
  workspaceRoot: string,
  projectPathMappings: readonly ProjectPathMapping[],
): string {
  const candidates = resolvePathCandidates(rawPath, sessionCwd, workspaceRoot, projectPathMappings);
  for (const candidate of candidates) {
    const rel = safeRelativePath(workspaceRoot, candidate);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) return rel;
  }
  if (sessionCwd && path.isAbsolute(rawPath)) {
    const rel = safeRelativePath(sessionCwd, rawPath);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) return rel;
  }
  return path.normalize(rawPath);
}

function parseCodexPatchApplyEndChange(
  changeType: ChatPatchChangeType,
  unifiedDiff: string,
  content: string | undefined,
): { added: number; removed: number; hunks: ChatPatchHunk[] } {
  if (unifiedDiff.length > 0) return parseUnifiedDiff(unifiedDiff);
  if (content === undefined || (changeType !== "create" && changeType !== "delete")) {
    return { added: 0, removed: 0, hunks: [] };
  }

  const lines = splitContentLines(content);
  const isCreate = changeType === "create";
  const hunk: ChatPatchHunk = {
    header: isCreate ? `@@ -0,0 +1,${lines.length} @@` : `@@ -1,${lines.length} +0,0 @@`,
    rows: lines.map((line, index) =>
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
    ),
  };

  return {
    added: isCreate ? lines.length : 0,
    removed: isCreate ? 0 : lines.length,
    hunks: lines.length > 0 ? [hunk] : [],
  };
}

function parseUnifiedDiff(diffText: string): { added: number; removed: number; hunks: ChatPatchHunk[] } {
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
    const count = Math.max(pendingDeletes.length, pendingAdds.length);
    for (let i = 0; i < count; i += 1) {
      const left = pendingDeletes[i];
      const right = pendingAdds[i];
      currentHunk.rows.push({
        kind: left && right ? "modify" : left ? "delete" : "add",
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
      hunks.push(currentHunk);
      continue;
    }
    if (!currentHunk || !rawLine || rawLine.startsWith("\\")) continue;
    const marker = rawLine[0];
    const text = rawLine.slice(1);
    if (marker === " ") {
      flushPendingRows();
      currentHunk.rows.push({
        kind: "context",
        leftLine: currentLeftLine,
        leftText: text,
        rightLine: currentRightLine,
        rightText: text,
      });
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
    }
  }

  flushPendingRows();
  return { added, removed, hunks };
}

function parsePatchHeader(header: string): { leftStart: number; rightStart: number } | null {
  const match = header.match(/^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/u);
  if (!match) return null;
  return { leftStart: Number(match[1]), rightStart: Number(match[2]) };
}

function parseClaudeMessageContent(content: unknown): ClaudeParsedContent {
  const items = Array.isArray(content) ? content : content && typeof content === "object" ? [content] : null;
  if (!items) return { toolCalls: [] };

  const toolCalls: ClaudeToolCall[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const type = typeof obj.type === "string" ? obj.type : "";
    if (type === "tool_use") {
      toolCalls.push({
        callId: typeof obj.id === "string" ? obj.id : typeof obj.tool_use_id === "string" ? obj.tool_use_id : undefined,
        name: typeof obj.name === "string" ? obj.name : undefined,
        input: obj.input,
      });
    }
  }
  return { toolCalls };
}

function getClaudeMessageContent(obj: any): unknown {
  if (obj?.message && typeof obj.message === "object" && "content" in obj.message) return obj.message.content;
  if (obj && typeof obj === "object" && "content" in obj) return obj.content;
  return undefined;
}

function detectClaudeMessageRole(obj: any): "user" | "assistant" | null {
  return detectClaudeMaterializedMessageRole(obj);
}

function resolveClaudeDiffTimestamp(obj: any, session: SessionSummary): string | undefined {
  if (typeof obj?.timestamp === "string") return obj.timestamp;
  if (typeof obj?.message?.timestamp === "string") return obj.message.timestamp;
  return session.lastActivityAtIso ?? session.startedAtIso ?? session.meta.timestampIso;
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

function hasRenderableDiff(entry: ChatPatchEntry): boolean {
  if ((entry.added || 0) > 0 || (entry.removed || 0) > 0) return true;
  return Array.isArray(entry.hunks) && entry.hunks.some((hunk) => Array.isArray(hunk.rows) && hunk.rows.length > 0);
}

function countAddedRows(hunk: ChatPatchHunk): number {
  return hunk.rows.filter((row) => row.kind === "add" || row.kind === "modify").length;
}

function countRemovedRows(hunk: ChatPatchHunk): number {
  return hunk.rows.filter((row) => row.kind === "delete" || row.kind === "modify").length;
}

function splitContentLines(value: string): string[] {
  const normalized = String(value ?? "").replace(/^\uFEFF/u, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!normalized) return [];
  const lines = normalized.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function normalizeToolName(value: unknown): string {
  return String(value ?? "").replace(/[^A-Za-z0-9]/g, "").toLowerCase();
}

function formatCardDate(timestampIso: string | undefined): { localDate: string; dateTimeLabel: string; unknownDate?: true } {
  const date = timestampIso ? new Date(timestampIso) : null;
  if (!date || !Number.isFinite(date.getTime())) {
    return {
      localDate: t("fileChangeHistory.unknownDate"),
      dateTimeLabel: t("fileChangeHistory.unknownDate"),
      unknownDate: true,
    };
  }
  const timeZone = resolveDateTimeSettings().timeZone;
  return {
    localDate: ymdToString(toYmdInTimeZone(date, timeZone)),
    dateTimeLabel: formatYmdHmsInTimeZone(date, timeZone),
  };
}

function resolveSessionTitle(session: SessionSummary, sourceLabel: string, timestampIso: string | undefined): Pick<FileChangeHistoryCard, "sessionTitle" | "sessionTitleFallback"> {
  const first =
    session.displayTitle?.trim() ||
    session.customTitle?.trim() ||
    session.nativeTitle?.trim() ||
    session.previewMessages.map((message) => message.text).find((text) => text.trim().length > 0)?.trim();
  if (first) return { sessionTitle: singleLineSnippet(first, 120) };

  const dateInfo = formatCardDate(timestampIso);
  const dateLabel = dateInfo.localDate;
  if (dateLabel && !dateInfo.unknownDate) {
    return { sessionTitle: t("fileChangeHistory.sessionTitleWithDate", sourceLabel, dateLabel), sessionTitleFallback: { source: sourceLabel, date: dateLabel } };
  }
  return { sessionTitle: t("fileChangeHistory.untitledSession"), sessionTitleFallback: { source: sourceLabel } };
}

function getSourceLabel(source: SessionSource): string {
  return source === "codex" ? "Codex" : source === "antigravity" ? "Antigravity" : "Claude Code";
}

function getSessionSortTime(session: SessionSummary): number {
  return parseTimeMs(session.startedAtIso ?? session.lastActivityAtIso ?? session.meta.timestampIso);
}

function parseTimeMs(value: string | undefined): number {
  if (!value) return Number.MAX_SAFE_INTEGER;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : Number.MAX_SAFE_INTEGER;
}

function parseJsonLine(line: string): any | null {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function safeRelativePath(from: string, to: string): string {
  try {
    return path.relative(from, to);
  } catch {
    return "";
  }
}

function isPathInsideOrEqual(child: string, parent: string): boolean {
  const rel = safeRelativePath(path.normalize(parent), path.normalize(child));
  return rel === "" || (!!rel && !rel.startsWith("..") && !path.isAbsolute(rel));
}

function normalizePathForCompare(fsPath: string): string {
  return normalizeCacheKey(path.normalize(fsPath));
}

function dedupeStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const text = String(value ?? "").trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

function hashString(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function throwIfCancelled(token?: vscode.CancellationToken): void {
  if (token?.isCancellationRequested) throw new vscode.CancellationError();
}
