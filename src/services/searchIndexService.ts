import { isClaudeInternalUserRecord } from "../chat/claudeTaskNotification";
import { CLAUDE_FORK_UNAVAILABLE, isClaudeForkHistorySignature, observeClaudeAgentFork } from "../sessions/claudeAgentFork";
import { ClaudeForkObservationIncompleteError } from "../sessions/claudeAgentHistory";
import { isClaudeVoiceCallRecord, readClaudeVoiceCallLegacyPresentation } from "../chat/claudeVoiceCall";
import { isClaudeCompactSummaryRecord } from "../chat/claudeCompactSummary";
import { extractClaudeProgress, isClaudeProgressId } from "../chat/claudeProgress";
import { readClaudeAdvisorEvents } from "../chat/claudeAdvisor";
import { isClaudeTranscriptNoticeId, isClaudeTranscriptNoticeRecord, readClaudeTranscriptNotice } from "../chat/claudeTranscriptNotice";
import { readCodexAnswerRestriction } from "../sessions/codexAnswerVisibility";
import { ClaudeQueuedInputTracker, isClaudeQueuedInputId } from "../chat/claudeQueuedInput";
import * as path from "node:path";
import { performance } from "node:perf_hooks";
import * as vscode from "vscode";
import { STORAGE_CONTRACT_FINGERPRINT } from "../generated/storageContractFingerprint";
import { SqliteCacheStore } from "../storage/sqliteCacheStore";
import { SqliteCacheError } from "../storage/sqliteRuntime";
import { SqliteSearchIndexService } from "./sqliteSearchIndexService";
import { extractClaudeTerminalOutput, getClaudeTerminalOutputText } from "../chat/claudeTerminalOutput";
import type { SearchIndexToolContent } from "../settings";
import type { HistoryIndex, SessionSummary, SessionSource } from "../sessions/sessionTypes";
import { SEARCH_INDEX_FILE_NAME } from "../storage/cacheFiles";
import { claudeChangeSearchText, readClaudeEditResults, readClaudeResultChanges } from "../sessions/claudeFileChanges";
import {
  formatJsonReadOrDropCorruptDebug,
  isFileNotFoundError,
} from "../storage/jsonStorage";
import { readSearchIndex, writeSearchIndex } from "../storage/searchIndexStorage";
import { packSearchMessages, type PackedSearchMessageReader } from "./packedSearchMessages";
import { createLegacySearchSnapshot, prepareLegacySearchSnapshot } from "./legacySearchIndexReader";
import type { SearchIndexPreparedSnapshot, SearchIndexReadSnapshot } from "./searchIndexReader";
import { normalizeWhitespace } from "../utils/textUtils";
import {
  buildAttachmentSearchText,
  detectClaudeMaterializedMessageRole,
  extractClaudeLocalCommandOutputContent,
  extractClaudeMessageContent,
  extractClaudeRequestInterruptionContent,
  extractCodexMessageContent,
  hasSuppressedInputAudioImageCandidate,
  isCodexProtocolContextContent,
  isCodexTurnAbortedContent,
  selectClaudeControlContent,
} from "../chat/chatAttachments";
import { createClaudePastedPromptResolver, type ClaudePastedPromptResolver } from "../chat/claudePastedPrompt";
import {
  CLAUDE_CROSS_SESSION_SEARCH_CHARS,
  extractClaudeCrossSessionMessage,
  isClaudeCrossSessionInboundRecord,
  projectClaudeCrossSessionBody,
} from "../chat/claudeCrossSessionMessage";
import { splitTrailingMemoryCitationBlock } from "../chat/memoryCitation";
import {
  extractCodexToolOutput,
  projectCodexStandaloneResponseItem,
} from "../chat/codexResponseItems";
import type { DebugLogger } from "./logger";
import {
  readSessionJsonlRecords,
  resolveCodexLogicalHistoryPlan,
  type CodexLogicalHistoryPlan,
} from "../sessions/codexHistoryBase";
import {
  CodexFileChangeEventDeduper,
  isSuccessfulCodexFileChangeEvent,
  readCodexFileChangeEvent,
} from "../sessions/codexFileChangeEvents";
import type { PerformanceProbe } from "../performance/performanceCounters";
import { isValidByteCount } from "../utils/formatBytes";
import {
  normalizeCodexCorrelationId,
  isCodexCompanionPageRecord,
  readCodexAsyncQuestionMessage,
  readCodexControlToolKind,
  readCodexRolloutRecordKind,
} from "../sessions/codexRolloutCompatibility";
import { antigravityReader } from "../antigravity/antigravityReader";
import { normalizeFsPathKey } from "../utils/fsUtils";
import { buildAntigravitySearch } from "../antigravity/antigravitySearch";
import { isAntigravityProgressId } from "../antigravity/antigravityIdentity";
import type { AntigravitySessionData } from "../antigravity/antigravityReaderTypes";

export type { SearchIndexPreparedSnapshot, SearchIndexReadSnapshot, SearchIndexScanReader } from "./searchIndexReader";

const SEARCH_INDEX_FILE_VERSION = 38;
const SEARCH_STAT_CONCURRENCY = 8;
const MAX_COMMAND_META_LENGTH = 1000;
const MAX_RECURSIVE_META_DEPTH = 5;

export type IndexedSearchRole = "user" | "assistant" | "developer" | "tool";

export interface IndexedSearchMessage {
  readonly inputId?: string;
  readonly progressId?: string;
  readonly progressKind?: "narration" | "thinking" | "queuedInput" | "pluginNote" | "subagentLaunches";
  readonly messageIndex: number;
  readonly role: IndexedSearchRole;
  readonly source: "message" | "toolArguments" | "toolOutput";
  readonly text: string;
}

export interface IndexedFileChangeHint {
  readonly messageIndex: number;
  readonly paths: readonly string[];
  readonly timestampIso?: string;
  readonly origin: "codexPatch" | "toolArguments" | "toolOutput";
  readonly hasDiffLikeContent: boolean;
}

export interface SearchIndexEntryV1 {
  readonly fsPath: string;
  readonly mtimeMs: number;
  readonly size: number;
  readonly historySignature?: string;
  readonly messages: readonly IndexedSearchMessage[];
  readonly fileChangeHints?: readonly IndexedFileChangeHint[];
}

export type SearchIndexEntryStamp = Omit<SearchIndexEntryV1, "messages" | "fileChangeHints">;

export interface SearchIndexContext {
  storageContractFingerprint: string;
  codexSessionsRoot: string;
  codexArchivedSessionsRoot: string;
  claudeSessionsRoot: string;
  antigravitySessionsRootsKey: string;
  includeCodex: boolean;
  includeCodexArchived: boolean;
  includeClaude: boolean;
  includeAntigravity: boolean;
  indexToolContent: SearchIndexToolContent;
}

export interface SearchIndexCacheContext {
  storageContractFingerprint?: string;
  codexSessionsRoot: string;
  codexArchivedSessionsRoot?: string;
  claudeSessionsRoot: string;
  antigravitySessionsRootsKey?: string;
  includeCodex: boolean;
  includeCodexArchived?: boolean;
  includeClaude: boolean;
  includeAntigravity?: boolean;
  indexToolContent?: SearchIndexToolContent;
}

interface SearchIndexFileV2 {
  version: typeof SEARCH_INDEX_FILE_VERSION;
  context: SearchIndexCacheContext;
  entries: Record<string, SearchIndexEntryV1>;
}

interface SearchIndexWorkingState {
  context: SearchIndexContext;
  entries: Map<string, SearchIndexEntryV1>;
  sharesPublishedEntries: boolean;
}

interface SearchIndexReadGeneration {
  readonly signature: SearchIndexReadSignature;
  readonly snapshot: SearchIndexReadSnapshot;
}

interface SearchIndexReadSignature {
  readonly version: typeof SEARCH_INDEX_FILE_VERSION;
  readonly context: SearchIndexContext;
  readonly readableKeys: readonly string[];
  readonly entryIdentities: readonly (object | null)[];
}

export interface SearchFileObservationOk {
  readonly kind: "ok";
  readonly mtimeMs: number;
  readonly size: number;
  readonly historyPlan?: CodexLogicalHistoryPlan;
  readonly historySignature?: string;
  readonly antigravityData?: AntigravitySessionData;
}

type SearchFileObservation =
  | SearchFileObservationOk
  | { readonly kind: "missing" }
  | { readonly kind: "transient"; readonly claudeFork?: true };

type SearchInitialFileObservation =
  | SearchFileObservation
  | { readonly kind: "unchanged" };

const SEARCH_FILE_MISSING = Object.freeze({ kind: "missing" } as const);
const SEARCH_FILE_TRANSIENT = Object.freeze({ kind: "transient" } as const);
const SEARCH_FORK_TRANSIENT = Object.freeze({ kind: "transient", claudeFork: true } as const);
const SEARCH_FILE_UNCHANGED = Object.freeze({ kind: "unchanged" } as const);

class SearchIndexObservationIncompleteError extends Error {
  constructor() {
    super("Search index input could not be observed completely.");
    this.name = "SearchIndexObservationIncompleteError";
  }
}

export interface SearchIndexEnsureParams {
  index: HistoryIndex;
  sessionInventory?: readonly SessionSummary[];
  codexSessionsRoot: string;
  codexArchivedSessionsRoot: string;
  claudeSessionsRoot: string;
  antigravitySessionsRoots?: readonly string[];
  includeCodex: boolean;
  includeCodexArchived: boolean;
  includeClaude: boolean;
  includeAntigravity?: boolean;
  indexToolContent: SearchIndexToolContent;
  token?: vscode.CancellationToken;
  progress?: vscode.Progress<{ message?: string; increment?: number }>;
  forceRebuild?: boolean;
  performanceProbe?: PerformanceProbe;
}

// Maintains an incremental on-disk search index for session files.
export class SearchIndexService {
  private readonly cacheUri: vscode.Uri;
  private readonly logger?: DebugLogger;
  private loaded = false;
  private context: SearchIndexContext = {
    storageContractFingerprint: STORAGE_CONTRACT_FINGERPRINT,
    codexSessionsRoot: "",
    codexArchivedSessionsRoot: "",
    claudeSessionsRoot: "",
    antigravitySessionsRootsKey: "[]",
    includeCodex: true,
    includeCodexArchived: false,
    includeClaude: false,
    includeAntigravity: false,
    indexToolContent: "toolCallsAndOutputs",
  };
  private entries = new Map<string, SearchIndexEntryV1>();
  private readableKeys: ReadonlySet<string> = new Set();
  private readGeneration: SearchIndexReadGeneration | undefined;
  private readonly semanticIdentityByEntry = new WeakMap<SearchIndexEntryV1, object>();
  private operationQueue: Promise<void> = Promise.resolve();
  private readonly sqliteSearch?: SqliteSearchIndexService;

  constructor(globalStorageUri: vscode.Uri, logger?: DebugLogger, private readonly sqliteCache?: SqliteCacheStore) {
    this.cacheUri = vscode.Uri.joinPath(globalStorageUri, SEARCH_INDEX_FILE_NAME);
    this.logger = logger;
    this.sqliteSearch = sqliteCache ? new SqliteSearchIndexService(sqliteCache) : undefined;
  }

  public ensureUpToDate(params: SearchIndexEnsureParams): Promise<SearchIndexPreparedSnapshot> {
    const operation = this.operationQueue.then(
      () => this.prepareSearchIndex(params),
      () => this.prepareSearchIndex(params),
    );
    this.operationQueue = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  }

  private async prepareSearchIndex(params: SearchIndexEnsureParams): Promise<SearchIndexPreparedSnapshot> {
    if (this.sqliteSearch && await this.sqliteCache?.ready()) {
      try { return await this.sqliteSearch.ensureUpToDate(params); }
      catch (error) {
        if (params.forceRebuild || params.token?.isCancellationRequested || !this.canRetryWithLegacy(error)) throw error;
      }
    }
    const snapshot = await this.ensureUpToDateCore(params);
    const prepared = prepareLegacySearchSnapshot(snapshot, this.entries, this.readableKeys);
    return Object.freeze({ ...prepared, unavailableSources: Object.freeze(
      (params.sessionInventory ?? params.index.sessions).some(session =>
        session.source === "antigravity" && !this.readableKeys.has(session.cacheKey)) ? ["antigravity" as const] : [],
    ) });
  }

  public canRetryWithLegacy(error: unknown): boolean {
    return error instanceof SqliteCacheError && this.sqliteCache?.getStatus().backend === "legacy"
      && ["worker", "disposed", "io", "full", "corrupt", "invalidData", "resourceLimit", "schema"].includes(error.code);
  }

  private async ensureUpToDateCore(params: SearchIndexEnsureParams): Promise<SearchIndexReadSnapshot> {
    const totalStartedAt = nowMs();
    const { index, token, progress, forceRebuild, performanceProbe } = params;
    const sessions = params.sessionInventory ?? index.sessions;
    const historyInventory = index.historySources ?? sessions;
    let orphanRemoved = 0;
    let statMiss = 0;
    let missingRemoved = 0;
    let cacheHit = 0;
    let rebuilt = 0;
    let unstableSkipped = 0;
    let buildMs = 0;
    let writeMs = 0;

    const context: SearchIndexContext = {
      storageContractFingerprint: STORAGE_CONTRACT_FINGERPRINT,
      codexSessionsRoot: params.codexSessionsRoot,
      codexArchivedSessionsRoot: params.codexArchivedSessionsRoot,
      claudeSessionsRoot: params.claudeSessionsRoot,
      antigravitySessionsRootsKey: JSON.stringify((params.antigravitySessionsRoots ?? params.index.roots?.antigravitySessionsRoots ?? []).map(normalizeFsPathKey)),
      includeCodex: params.includeCodex,
      includeCodexArchived: params.includeCodexArchived,
      includeClaude: params.includeClaude,
      includeAntigravity: params.includeAntigravity === true,
      indexToolContent: params.indexToolContent,
    };
    throwIfCancelled(token);
    let workingState = await this.loadWorkingState(context, !!forceRebuild, performanceProbe, token);
    throwIfCancelled(token);

    let dirty = !!forceRebuild;
    const ensureWritableEntries = (): void => {
      if (!workingState.sharesPublishedEntries) return;
      performanceProbe?.add("mapMaterializationCount");
      workingState = {
        context: workingState.context,
        entries: new Map(workingState.entries),
        sharesPublishedEntries: false,
      };
    };

    const activeKeys = new Set(sessions.map((s) => s.cacheKey));
    const readableKeys = new Set(activeKeys);
    const orphanKeys = Array.from(workingState.entries.keys()).filter((key) => !activeKeys.has(key));
    if (orphanKeys.length > 0) {
      ensureWritableEntries();
      for (const key of orphanKeys) workingState.entries.delete(key);
      orphanRemoved = orphanKeys.length;
      dirty = true;
    }

    const total = sessions.length;
    performanceProbe?.add("sessionCount", total);
    const observations = await mapSearchWithConcurrency(
      sessions,
      SEARCH_STAT_CONCURRENCY,
      async (session) => {
        throwIfCancelled(token);
        // Native observations own full conversation DTOs; defer them until their projection slot.
        if (session.source === "antigravity") return undefined;
        const observation = await observeSearchFile(
          session,
          historyInventory,
          "initial",
          performanceProbe,
          workingState.entries.get(session.cacheKey),
          token,
        );
        throwIfCancelled(token);
        return observation;
      },
    );
    throwIfCancelled(token);
    const missingCandidates: SessionSummary[] = [];
    let hasUnretainedTransientObservation = false;
    for (let i = 0; i < total; i += 1) {
      throwIfCancelled(token);
      const session = sessions[i]!;
      progress?.report({ message: `index ${i + 1}/${total}` });

      let observed = observations[i] ?? await observeSearchFile(
        session, historyInventory, "initial", performanceProbe, workingState.entries.get(session.cacheKey), token,
      );
      throwIfCancelled(token);
      if (observed.kind === "unchanged") {
        cacheHit += 1;
        performanceProbe?.add("cacheHitCount");
        continue;
      }
      if (observed.kind === "missing") {
        statMiss += 1;
        performanceProbe?.setOutcome("partial");
        missingCandidates.push(session);
        continue;
      }
      if (observed.kind === "transient") {
        statMiss += 1;
        const previous = workingState.entries.get(session.cacheKey);
        const drop = session.source === "antigravity" || observed.claudeFork || isClaudeForkHistorySignature(previous?.historySignature);
        if (!drop && !previous) {
          hasUnretainedTransientObservation = true;
        }
        performanceProbe?.setOutcome("partial");
        if (drop) readableKeys.delete(session.cacheKey);
        continue;
      }

      const cached = workingState.entries.get(session.cacheKey);
      performanceProbe?.add("cacheMissCount");

      let input = observed;
      observed = releaseAntigravityObservationData(observed);
      let nextEntry: SearchIndexEntryV1 | undefined;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const buildStartedAt = nowMs();
        const indexed = await buildStableIndexedSession(session.fsPath, {
          claudeSessionsRoot: session.source === "claude" ? session.storage.rootPath : undefined,
          indexToolContent: context.indexToolContent,
          token,
          source: session.source,
          sessionInventory: historyInventory,
          historyPlan: input.historyPlan,
          antigravityData: input.antigravityData,
          performanceProbe,
        });
        input = releaseAntigravityObservationData(input);
        buildMs += elapsedMs(buildStartedAt);
        throwIfCancelled(token);
        if (!indexed) continue;
        let verified = await observeSearchFile(
          session,
          historyInventory,
          "postScan",
          performanceProbe,
          undefined,
          token,
        );
        throwIfCancelled(token);
        if (verified.kind === "transient") {
          if (session.source === "antigravity" || verified.claudeFork || isClaudeForkHistorySignature(input.historySignature) ||
              isClaudeForkHistorySignature(cached?.historySignature)) break;
          throw new SearchIndexObservationIncompleteError();
        }
        if (verified.kind === "ok" && areSameSearchFileObservation(input, verified)) {
          verified = releaseAntigravityObservationData(verified);
          nextEntry = await freezeSearchIndexEntry({
            fsPath: session.fsPath,
            mtimeMs: input.mtimeMs,
            size: input.size,
            ...(input.historySignature ? { historySignature: input.historySignature } : {}),
            messages: indexed.messages,
            fileChangeHints: indexed.fileChangeHints,
          }, token, performanceProbe);
          break;
        }
        if (attempt === 0 && verified.kind === "ok") {
          input = verified;
          verified = releaseAntigravityObservationData(verified);
          continue;
        }
        if (verified.kind === "ok") verified = releaseAntigravityObservationData(verified);
        break;
      }
      if (!nextEntry) {
        readableKeys.delete(session.cacheKey);
        unstableSkipped += 1;
        performanceProbe?.setOutcome("partial");
        continue;
      }
      const semanticReference = cached ?? (
        this.loaded && isSameContext(this.context, workingState.context)
          ? this.entries.get(session.cacheKey)
          : undefined
      );
      if (semanticReference && areSearchIndexEntriesSemanticallyEqual(semanticReference, nextEntry)) {
        this.semanticIdentityByEntry.set(
          nextEntry,
          getOrCreateSearchIndexEntrySemanticIdentity(semanticReference, this.semanticIdentityByEntry),
        );
      }
      ensureWritableEntries();
      workingState.entries.set(session.cacheKey, nextEntry);
      rebuilt += 1;
      performanceProbe?.add("cacheEntryRebuildCount");
      performanceProbe?.observeMemory();
      dirty = true;
    }

    throwIfCancelled(token);
    for (const session of missingCandidates) {
      const confirmed = await observeSearchFile(
        session,
        historyInventory,
        "postScan",
        performanceProbe,
        undefined,
        token,
      );
      throwIfCancelled(token);
      if (confirmed.kind === "ok") {
        readableKeys.delete(session.cacheKey);
        unstableSkipped += 1;
        performanceProbe?.setOutcome("partial");
        continue;
      }
      if (confirmed.kind === "transient") {
        const previous = workingState.entries.get(session.cacheKey);
        if (session.source === "antigravity" || confirmed.claudeFork || isClaudeForkHistorySignature(previous?.historySignature)) {
          readableKeys.delete(session.cacheKey);
        } else if (!previous) {
          hasUnretainedTransientObservation = true;
        }
        continue;
      }
      readableKeys.delete(session.cacheKey);
      if (workingState.entries.has(session.cacheKey)) {
        ensureWritableEntries();
        workingState.entries.delete(session.cacheKey);
        missingRemoved += 1;
        dirty = true;
      }
    }
    if (hasUnretainedTransientObservation) {
      throw new SearchIndexObservationIncompleteError();
    }
    if (dirty) {
      const writeStartedAt = nowMs();
      await this.save(workingState, () => throwIfCancelled(token), performanceProbe, token);
      writeMs = elapsedMs(writeStartedAt);
    }
    const readSnapshot = this.publishWorkingState(workingState, readableKeys, performanceProbe);

    this.logger?.debug(
      [
        "search.index ensure done",
        `totalMs=${elapsedMs(totalStartedAt)}`,
        `sessions=${total}`,
        `orphanRemoved=${orphanRemoved}`,
        `statMiss=${statMiss}`,
        `missingRemoved=${missingRemoved}`,
        `cacheHit=${cacheHit}`,
        `rebuilt=${rebuilt}`,
        `unstableSkipped=${unstableSkipped}`,
        `buildMs=${buildMs}`,
        `writeMs=${writeMs}`,
        `forceRebuild=${forceRebuild ? 1 : 0}`,
      ].join(" "),
    );
    return readSnapshot;
  }

  public getMessages(cacheKey: string): readonly IndexedSearchMessage[] | null {
    return this.entries.get(cacheKey)?.messages ?? null;
  }

  public getFileChangeHints(cacheKey: string): readonly IndexedFileChangeHint[] | null {
    return this.entries.get(cacheKey)?.fileChangeHints ?? null;
  }

  private async loadWorkingState(
    nextContext: SearchIndexContext,
    forceRebuild: boolean,
    performanceProbe?: PerformanceProbe,
    token?: vscode.CancellationToken,
  ): Promise<SearchIndexWorkingState> {
    const normalizedContext = normalizeContext(nextContext);
    if (forceRebuild) {
      performanceProbe?.add("mapMaterializationCount");
      return { context: normalizedContext, entries: new Map(), sharesPublishedEntries: false };
    }
    if (this.loaded) {
      if (!isSameContext(this.context, normalizedContext)) {
        performanceProbe?.add("mapMaterializationCount");
        return { context: normalizedContext, entries: new Map(), sharesPublishedEntries: false };
      }
      return { context: this.context, entries: this.entries, sharesPublishedEntries: true };
    }

    const raw = await this.readCacheFile(normalizedContext, performanceProbe, token);
    if (!isValidCacheFile(raw) || !isSameContext(raw.context, normalizedContext)) {
      performanceProbe?.add("mapMaterializationCount");
      return { context: normalizedContext, entries: new Map(), sharesPublishedEntries: false };
    }

    performanceProbe?.add("mapMaterializationCount");
    const entries = new Map<string, SearchIndexEntryV1>();
    for (const [key, entry] of Object.entries(raw.entries)) {
      entries.set(key, entry);
    }
    return {
      context: normalizeContext(raw.context),
      entries,
      sharesPublishedEntries: false,
    };
  }

  private async readCacheFile(
    expectedContext: SearchIndexContext,
    performanceProbe?: PerformanceProbe,
    token?: vscode.CancellationToken,
  ): Promise<unknown> {
    const outcome = await readSearchIndex(this.cacheUri, {
      performanceProbe,
      token,
      acceptHeader: (header) => isValidCacheHeader(header) && isSameContext(header.context, expectedContext),
      mapEntry: (entry) => isValidCacheEntry(entry) ? freezeSearchIndexEntry(entry, token, performanceProbe) : undefined,
    });
    const { result } = outcome;
    if (result.ok) return result.value;
    const debugMessage = formatJsonReadOrDropCorruptDebug("search.index readCache", outcome);
    if (debugMessage) this.logger?.debug(debugMessage);
    return null;
  }

  private publishWorkingState(
    state: SearchIndexWorkingState,
    readableKeys: ReadonlySet<string>,
    performanceProbe?: PerformanceProbe,
  ): SearchIndexReadSnapshot {
    const reusesPublishedState =
      this.loaded &&
      state.entries === this.entries &&
      isSameContext(this.context, state.context) &&
      areSameStringSets(this.readableKeys, readableKeys);
    if (reusesPublishedState && this.readGeneration) {
      performanceProbe?.add("snapshotReuseCount");
      return this.readGeneration.snapshot;
    }

    const signature = buildSearchIndexReadSignature(
      state.context,
      readableKeys,
      state.entries,
      this.semanticIdentityByEntry,
    );
    const previousGeneration = this.readGeneration;
    const canReuseSnapshot =
      previousGeneration !== undefined &&
      areSearchIndexReadSignaturesEqual(previousGeneration.signature, signature);

    this.context = state.context;
    this.entries = state.entries;
    this.readableKeys = readableKeys;
    this.loaded = true;

    if (canReuseSnapshot) {
      performanceProbe?.add("snapshotReuseCount");
      return previousGeneration.snapshot;
    }

    const snapshot = createSearchIndexReadSnapshot(performanceProbe);
    this.readGeneration = Object.freeze({
      signature,
      snapshot,
    });
    return snapshot;
  }

  private async save(
    state: SearchIndexWorkingState,
    beforeCommit: () => void,
    performanceProbe?: PerformanceProbe,
    token?: vscode.CancellationToken,
  ): Promise<void> {
    const payload = {
      version: SEARCH_INDEX_FILE_VERSION,
      context: state.context,
      entries: state.entries,
    };
    // Preserve the immutable working map while the storage layer emits bounded records.
    await writeSearchIndex(this.cacheUri, payload, { beforeCommit, performanceProbe, token });
  }
}

export async function mapSearchWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  const workerCount = Math.min(items.length, Math.max(1, Math.floor(concurrency)));
  let nextIndex = 0;
  let failed = false;
  let firstError: unknown;
  const workers = Array.from({ length: workerCount }, async () => {
    while (!failed) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      try {
        results[index] = await mapper(items[index]!, index);
      } catch (error) {
        if (!failed) firstError = error;
        failed = true;
      }
    }
  });
  await Promise.all(workers);
  if (failed) throw firstError;
  return results;
}

export async function observeSearchFile(
  session: SessionSummary,
  historyInventory: readonly SessionSummary[],
  phase: "initial" | "postScan",
  performanceProbe?: PerformanceProbe,
  unchangedEntry?: undefined,
  token?: vscode.CancellationToken,
): Promise<SearchFileObservation>;
export async function observeSearchFile(
  session: SessionSummary,
  historyInventory: readonly SessionSummary[],
  phase: "initial" | "postScan",
  performanceProbe: PerformanceProbe | undefined,
  unchangedEntry: SearchIndexEntryStamp | undefined,
  token?: vscode.CancellationToken,
): Promise<SearchInitialFileObservation>;
export async function observeSearchFile(
  session: SessionSummary,
  historyInventory: readonly SessionSummary[],
  phase: "initial" | "postScan",
  performanceProbe?: PerformanceProbe,
  unchangedEntry?: SearchIndexEntryStamp,
  token?: vscode.CancellationToken,
): Promise<SearchInitialFileObservation> {
  let stat: vscode.FileStat;
  try {
    performanceProbe?.add(phase === "initial" ? "statCount" : "postScanCheckCount");
    stat = await vscode.workspace.fs.stat(vscode.Uri.file(session.fsPath));
  } catch (error) {
    return isFileNotFoundError(error) ? SEARCH_FILE_MISSING : SEARCH_FILE_TRANSIENT;
  }
  if (
    (stat.type & vscode.FileType.File) === 0 ||
    !Number.isFinite(stat.mtime) ||
    !isValidByteCount(stat.size)
  ) {
    return SEARCH_FILE_TRANSIENT;
  }
  try {
    const antigravityData = session.source === "antigravity" ? await antigravityReader.readSession(session.fsPath, token) : undefined;
    const historyPlan =
      session.source === "codex" && session.meta.codexHistoryBase
        ? await resolveCodexLogicalHistoryPlan(session.fsPath, historyInventory)
        : undefined;
    const claudeFork = session.source === "claude" && session.meta.claudeAgent
      ? await observeClaudeAgentFork(session.fsPath, session.storage.rootPath, { token, cancellationErrorFactory: () => new vscode.CancellationError() })
      : undefined;
    if (claudeFork?.signature === CLAUDE_FORK_UNAVAILABLE) return SEARCH_FORK_TRANSIENT;
    const historySignature = antigravityData ? `antigravity:${antigravityData.digest}`
      : historyPlan ? buildHistoryPlanSignature(historyPlan) : claudeFork?.signature;
    if (
      unchangedEntry &&
      unchangedEntry.fsPath === session.fsPath &&
      unchangedEntry.mtimeMs === stat.mtime &&
      unchangedEntry.size === stat.size &&
      unchangedEntry.historySignature === historySignature
    ) {
      return SEARCH_FILE_UNCHANGED;
    }
    return {
      kind: "ok",
      mtimeMs: stat.mtime,
      size: stat.size,
      ...(historyPlan ? { historyPlan } : {}),
      ...(historySignature ? { historySignature } : {}),
      ...(antigravityData ? { antigravityData } : {}),
    };
  } catch {
    throwIfCancelled(token);
    return SEARCH_FILE_TRANSIENT;
  }
}

export function areSameSearchFileObservation(
  left: SearchFileObservationOk,
  right: SearchFileObservationOk,
): boolean {
  return left.mtimeMs === right.mtimeMs &&
    left.size === right.size &&
    left.historySignature === right.historySignature;
}

export function releaseAntigravityObservationData(observation: SearchFileObservationOk): SearchFileObservationOk {
  // Stamps outlive projection; full native DTOs must not remain in suspended loop frames.
  return observation.antigravityData ? { ...observation, antigravityData: undefined } : observation;
}

function createSearchIndexReadSnapshot(
  performanceProbe?: PerformanceProbe,
): SearchIndexReadSnapshot {
  // The immutable ticket, rather than the reusable semantic factory, owns the entry map.
  performanceProbe?.add("snapshotGenerationCount");
  return createLegacySearchSnapshot(entry => packedSearchIndexEntries.get(entry));
}

function buildSearchIndexReadSignature(
  context: SearchIndexContext,
  readableKeys: ReadonlySet<string>,
  entries: ReadonlyMap<string, SearchIndexEntryV1>,
  identityCache: WeakMap<SearchIndexEntryV1, object>,
): SearchIndexReadSignature {
  const sortedReadableKeys = Array.from(readableKeys).sort();
  const entryIdentities: Array<object | null> = [];
  for (const cacheKey of sortedReadableKeys) {
    const entry = entries.get(cacheKey);
    entryIdentities.push(entry
      ? getOrCreateSearchIndexEntrySemanticIdentity(entry, identityCache)
      : null);
  }
  return Object.freeze({
    version: SEARCH_INDEX_FILE_VERSION,
    context: Object.freeze({ ...context }),
    readableKeys: Object.freeze(sortedReadableKeys),
    entryIdentities: Object.freeze(entryIdentities),
  });
}

function areSearchIndexReadSignaturesEqual(
  left: SearchIndexReadSignature,
  right: SearchIndexReadSignature,
): boolean {
  if (left === right) return true;
  if (left.version !== right.version || !isSameContext(left.context, right.context)) return false;
  if (left.readableKeys.length !== right.readableKeys.length) return false;
  for (let index = 0; index < left.readableKeys.length; index += 1) {
    if (left.readableKeys[index] !== right.readableKeys[index]) return false;
    if (left.entryIdentities[index] !== right.entryIdentities[index]) return false;
  }
  return true;
}

function getOrCreateSearchIndexEntrySemanticIdentity(
  entry: SearchIndexEntryV1,
  identityCache: WeakMap<SearchIndexEntryV1, object>,
): object {
  const existing = identityCache.get(entry);
  if (existing) return existing;
  const identity = Object.freeze({});
  identityCache.set(entry, identity);
  return identity;
}

function areSearchIndexEntriesSemanticallyEqual(
  left: SearchIndexEntryV1,
  right: SearchIndexEntryV1,
): boolean {
  if (left === right) return true;
  if (!areIndexedSearchMessagesEqual(left.messages, right.messages)) return false;
  return areIndexedFileChangeHintsEqual(left.fileChangeHints, right.fileChangeHints);
}

function areIndexedSearchMessagesEqual(
  left: readonly IndexedSearchMessage[],
  right: readonly IndexedSearchMessage[],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((message, index) => {
    const candidate = right[index];
    return candidate?.messageIndex === message.messageIndex &&
      candidate.role === message.role &&
      candidate.source === message.source &&
      candidate.text === message.text && candidate.inputId === message.inputId && candidate.progressId === message.progressId &&
      candidate.progressKind === message.progressKind;
  });
}

function areIndexedFileChangeHintsEqual(
  left: readonly IndexedFileChangeHint[] | undefined,
  right: readonly IndexedFileChangeHint[] | undefined,
): boolean {
  if (left === right) return true;
  if (!left || !right || left.length !== right.length) return false;
  return left.every((hint, index) => {
    const candidate = right[index];
    if (
      candidate?.messageIndex !== hint.messageIndex ||
      candidate.timestampIso !== hint.timestampIso ||
      candidate.origin !== hint.origin ||
      candidate.hasDiffLikeContent !== hint.hasDiffLikeContent ||
      candidate.paths.length !== hint.paths.length
    ) {
      return false;
    }
    return hint.paths.every((value, pathIndex) => candidate.paths[pathIndex] === value);
  });
}

function areSameStringSets(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  if (left === right) return true;
  if (left.size !== right.size) return false;
  for (const value of left) {
    if (!right.has(value)) return false;
  }
  return true;
}

const packedSearchIndexEntries = new WeakMap<SearchIndexEntryV1, PackedSearchMessageReader>();

async function freezeSearchIndexEntry(
  entry: SearchIndexEntryV1,
  token?: vscode.CancellationToken,
  performanceProbe?: PerformanceProbe,
): Promise<SearchIndexEntryV1> {
  if (packedSearchIndexEntries.has(entry)) return entry;
  let lastYield = performance.now();
  const messages = await packSearchMessages(entry.messages, async () => {
    throwIfCancelled(token);
    if (performance.now() - lastYield < 8) return;
    await new Promise<void>((resolve) => setImmediate(resolve));
    performanceProbe?.add("cooperativeYieldCount");
    performanceProbe?.observeMemory();
    lastYield = performance.now();
    throwIfCancelled(token);
  });
  const fileChangeHints = entry.fileChangeHints
    ? Object.freeze(
        entry.fileChangeHints.map((hint) =>
          Object.freeze({
            messageIndex: hint.messageIndex,
            paths: Object.freeze(Array.from(hint.paths)),
            ...(hint.timestampIso ? { timestampIso: hint.timestampIso } : {}),
            origin: hint.origin,
            hasDiffLikeContent: hint.hasDiffLikeContent,
          }),
        ),
      )
    : undefined;
  const frozen = Object.freeze(Object.defineProperty({
    fsPath: entry.fsPath,
    mtimeMs: entry.mtimeMs,
    size: entry.size,
    ...(entry.historySignature ? { historySignature: entry.historySignature } : {}),
    ...(fileChangeHints ? { fileChangeHints } : {}),
  }, "messages", { enumerable: false, get: messages })) as SearchIndexEntryV1;
  packedSearchIndexEntries.set(frozen, messages);
  return frozen;
}

function throwIfCancelled(token?: vscode.CancellationToken): void {
  if (token?.isCancellationRequested) {
    throw new vscode.CancellationError();
  }
}

function nowMs(): number {
  return Date.now();
}

function elapsedMs(startedAt: number): number {
  return Math.max(0, nowMs() - startedAt);
}

function buildHistoryPlanSignature(plan: CodexLogicalHistoryPlan): string {
  return plan.signature;
}

export async function buildStableIndexedSession(fsPath: string, options: Parameters<typeof buildIndexedSession>[1]) {
  try {
    return await buildIndexedSession(fsPath, { ...options, requireStableClaudeFork: true });
  } catch (error) {
    if (error instanceof ClaudeForkObservationIncompleteError) return undefined;
    throw error;
  }
}

export async function buildIndexedSession(
  fsPath: string,
  options: {
    claudeSessionsRoot?: string;
    requireStableClaudeFork?: boolean;
    indexToolContent: SearchIndexToolContent;
    token?: vscode.CancellationToken;
    source?: SessionSource;
    antigravityData?: AntigravitySessionData;
    sessionInventory?: readonly SessionSummary[];
    historyPlan?: CodexLogicalHistoryPlan;
    performanceProbe?: PerformanceProbe;
  },
): Promise<{ messages: IndexedSearchMessage[]; fileChangeHints: IndexedFileChangeHint[] }> {
  if (options.source === "antigravity" || path.extname(fsPath).toLowerCase() === ".db") {
    const data = options.antigravityData ?? await antigravityReader.readSession(fsPath, options.token);
    const locator = antigravityReader.locator(fsPath);
    throwIfCancelled(options.token);
    return buildAntigravitySearch(data, fsPath, locator.rootPath, options.indexToolContent);
  }
  const pastedPromptResolver = await createClaudePastedPromptResolver(fsPath);
  const state: BuildState = {
    messages: [],
    fileChangeHints: [],
    messageIndex: 0,
    toolAnchorByCallId: new Map(),
    suppressedCodexToolCallIds: new Set(),
    seenCodexAsyncQuestionIds: new Set(),
    fileChangeDeduper: new CodexFileChangeEventDeduper(undefined, options.performanceProbe),
    indexToolContent: options.indexToolContent,
    pastedPromptResolver,
    performanceProbe: options.performanceProbe,
  };

  const source = options.source ?? (path.basename(fsPath).toLowerCase().startsWith("rollout-") ? "codex" : "claude");
  const queuedInputs = new ClaudeQueuedInputTracker();
  const seenClaudeNotices = new Set<string>();
  for await (const record of readSessionJsonlRecords(fsPath, source, {
    claudeSessionsRoot: options.claudeSessionsRoot,
    requireStableClaudeFork: options.requireStableClaudeFork,
    applyCodexRollbacks: true,
    sessionInventory: options.sessionInventory,
    plan: options.historyPlan,
    token: options.token,
    cancellationErrorFactory: () => new vscode.CancellationError(),
    performanceProbe: options.performanceProbe,
  })) {
    throwIfCancelled(options.token);
    const obj = record.value;
    if (source === "claude" && !isClaudeVoiceCallRecord(obj)) {
      const input = queuedInputs.accept(obj, record.lineIndex);
      if (input) {
        state.messages.push({ messageIndex: Math.max(1, state.messageIndex), role: "user", source: "message",
          text: normalizeWhitespace(input.body), inputId: input.inputId });
        continue;
      }
      if (isClaudeTranscriptNoticeRecord(obj)) {
        const notice = readClaudeTranscriptNotice(obj, seenClaudeNotices);
        if (notice?.kind === "pluginNote") {
          state.messages.push({ messageIndex: Math.max(1, state.messageIndex), role: "assistant", source: "message",
            text: normalizeWhitespace(notice.body), progressId: notice.id, progressKind: "pluginNote" });
        }
        continue;
      }
    }
    if (await indexCodexRecord(obj, state)) continue;
    if (await indexClaudeRecord(obj, state, record.lineIndex)) continue;
  }

  return {
    messages: state.messages.filter((message) => !message.inputId || queuedInputs.isVisible(message.inputId)),
    fileChangeHints: dedupeFileChangeHints(state.fileChangeHints),
  };
}

interface BuildState {
  messages: IndexedSearchMessage[];
  fileChangeHints: IndexedFileChangeHint[];
  messageIndex: number;
  toolAnchorByCallId: Map<string, number>;
  suppressedCodexToolCallIds: Set<string>;
  seenCodexAsyncQuestionIds: Set<string>;
  fileChangeDeduper: CodexFileChangeEventDeduper;
  indexToolContent: SearchIndexToolContent;
  pastedPromptResolver?: ClaudePastedPromptResolver;
  performanceProbe?: PerformanceProbe;
}

async function indexCodexRecord(obj: any, state: BuildState): Promise<boolean> {
  const restricted = readCodexAnswerRestriction(obj);
  if (restricted?.kind === "message") {
    if (restricted.searchIndex) state.messageIndex += 1;
    return true;
  }
  if (restricted?.kind === "event") {
    const question = restricted.asyncQuestion;
    if (question && !state.seenCodexAsyncQuestionIds.has(question.itemId)) {
      state.seenCodexAsyncQuestionIds.add(question.itemId);
      if (question.hadText) state.messageIndex += 1;
    }
    return true;
  }
  if (obj?.type === "event_msg") {
    const asyncQuestion = obj?.payload?.type === "item_completed"
      ? readCodexAsyncQuestionMessage(obj)
      : undefined;
    if (asyncQuestion && !state.seenCodexAsyncQuestionIds.has(asyncQuestion.itemId)) {
      state.seenCodexAsyncQuestionIds.add(asyncQuestion.itemId);
      const text = normalizeWhitespace(asyncQuestion.text);
      if (text) {
        state.messageIndex += 1;
        state.messages.push({
          messageIndex: state.messageIndex,
          role: "assistant",
          source: "message",
          text,
        });
      }
    }
    const fileChangeEvent = readCodexFileChangeEvent(obj, state.performanceProbe);
    if (
      fileChangeEvent &&
      isSuccessfulCodexFileChangeEvent(fileChangeEvent, state.performanceProbe) &&
      !state.fileChangeDeduper.shouldSuppress(fileChangeEvent)
    ) {
      const anchor = Math.max(1, state.messageIndex);
      addFileChangeHint(state, {
        messageIndex: anchor,
        paths: extractCodexPatchChangePaths(fileChangeEvent.changes),
        timestampIso: fileChangeEvent.timestampIso,
        origin: "codexPatch",
        hasDiffLikeContent: true,
      });
    }
    return true;
  }

  if (obj?.type !== "response_item") {
    return readCodexRolloutRecordKind(obj) !== undefined;
  }
  if (isCodexCompanionPageRecord(obj)) return true;
  const payloadType = obj?.payload?.type;

  if (payloadType === "message") {
    const role = obj?.payload?.role;
    if (role !== "user" && role !== "assistant" && role !== "developer") return true;

    if (role === "user" && isCodexTurnAbortedContent(obj?.payload?.content)) return true;

    const suppressMessageText =
      role === "user" && isCodexProtocolContextContent(obj?.payload?.content);
    const extracted = await extractCodexMessageContent(obj?.payload?.content, undefined, { enabled: false }, { role });
    const messageText =
      role === "assistant" ? splitTrailingMemoryCitationBlock(extracted.text).text : extracted.text;
    const text = normalizeWhitespace(
      [messageText, buildAttachmentSearchText(extracted.attachments)].filter(Boolean).join("\n"),
    );
    if (!text && extracted.attachments.length === 0 && !suppressMessageText) {
      // Hidden audio keeps existing anchors without creating a search entry.
      if ((role === "user" || role === "assistant") && hasSuppressedInputAudioImageCandidate(obj?.payload?.content)) {
        state.messageIndex += 1;
      }
      return true;
    }

    if (role === "user" || role === "assistant") state.messageIndex += 1;
    const anchor = Math.max(1, state.messageIndex);
    if (text && !suppressMessageText) state.messages.push({ messageIndex: anchor, role, source: "message", text });
    return true;
  }

  if (payloadType === "function_call" || payloadType === "custom_tool_call") {
    if (readCodexControlToolKind(obj)) {
      const callId = normalizeCodexCorrelationId(obj?.payload?.call_id);
      if (callId) state.suppressedCodexToolCallIds.add(callId);
      return true;
    }
    const callId = typeof obj?.payload?.call_id === "string" ? obj.payload.call_id : "";
    const anchor = Math.max(1, state.messageIndex);
    if (callId) state.toolAnchorByCallId.set(callId, anchor);

    if (!shouldIndexToolCalls(state.indexToolContent)) return true;

    const name =
      typeof obj?.payload?.name === "string" && obj.payload.name.trim()
        ? obj.payload.name
        : payloadType === "custom_tool_call"
          ? "custom_tool_call"
          : "";
    const timestampIso = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
    const rawInput =
      payloadType === "custom_tool_call"
        ? getCustomToolInput(obj?.payload)
        : typeof obj?.payload?.arguments === "string"
          ? tryParseJson(obj.payload.arguments) ?? obj.payload.arguments
          : obj?.payload?.arguments;
    const argsText =
      payloadType === "custom_tool_call"
        ? buildCustomToolCallMetaText(obj?.payload)
        : typeof obj?.payload?.arguments === "string"
          ? normalizeWhitespace(obj.payload.arguments)
          : "";

    addFileChangeHint(state, {
      messageIndex: anchor,
      paths: collectFileChangeHintPaths(rawInput, name),
      timestampIso,
      origin: "toolArguments",
      hasDiffLikeContent: hasDiffLikeContent(rawInput),
    });

    if (name) {
      state.messages.push({
        messageIndex: anchor,
        role: "tool",
        source: "toolArguments",
        text: name,
      });
    }
    if (argsText) {
      state.messages.push({
        messageIndex: anchor,
        role: "tool",
        source: "toolArguments",
        text: argsText,
      });
    }
    return true;
  }

  if (payloadType === "function_call_output" || payloadType === "custom_tool_call_output") {
    const callId = typeof obj?.payload?.call_id === "string" ? obj.payload.call_id : "";
    if (state.suppressedCodexToolCallIds.size > 0) {
      const normalizedCallId = normalizeCodexCorrelationId(callId);
      if (normalizedCallId && state.suppressedCodexToolCallIds.has(normalizedCallId)) return true;
    }
    if (!shouldIndexToolOutputs(state.indexToolContent)) return true;

    const extracted = await extractCodexToolOutput(obj?.payload?.output, undefined, { enabled: false });
    const attachmentText = buildAttachmentSearchText(extracted.attachments);
    const outText =
      payloadType === "custom_tool_call_output"
        ? normalizeWhitespace([buildCustomToolOutputMetaText(obj?.payload), attachmentText].filter(Boolean).join("\n"))
        : normalizeWhitespace([extracted.text, attachmentText].filter(Boolean).join("\n"));
    const rawOutput = obj?.payload?.output;
    if (!outText) return true;

    const anchor =
      callId && state.toolAnchorByCallId.has(callId)
        ? state.toolAnchorByCallId.get(callId)!
        : Math.max(1, state.messageIndex);
    addFileChangeHint(state, {
      messageIndex: anchor,
      paths: collectFileChangeHintPaths(rawOutput, ""),
      timestampIso: typeof obj?.timestamp === "string" ? obj.timestamp : undefined,
      origin: "toolOutput",
      hasDiffLikeContent: hasDiffLikeContent(rawOutput),
    });
    state.messages.push({
      messageIndex: anchor,
      role: "tool",
      source: "toolOutput",
      text: outText,
    });
    return true;
  }

  const standalone = await projectCodexStandaloneResponseItem(obj?.payload, { enabled: false });
  if (standalone) {
    const anchor = Math.max(1, state.messageIndex);
    if (standalone.callId) state.toolAnchorByCallId.set(standalone.callId, anchor);
    if (!shouldIndexToolCalls(state.indexToolContent)) return true;

    const timestampIso = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
    const parsedArguments = standalone.argumentsText ? tryParseJson(standalone.argumentsText) : undefined;
    addFileChangeHint(state, {
      messageIndex: anchor,
      paths: collectFileChangeHintPaths(parsedArguments, standalone.name),
      timestampIso,
      origin: "toolArguments",
      hasDiffLikeContent: hasDiffLikeContent(parsedArguments),
    });
    state.messages.push({
      messageIndex: anchor,
      role: "tool",
      source: "toolArguments",
      text: standalone.name,
    });
    const argumentsText = normalizeWhitespace(standalone.argumentsText ?? "");
    if (argumentsText) {
      state.messages.push({
        messageIndex: anchor,
        role: "tool",
        source: "toolArguments",
        text: argumentsText,
      });
    }

    const attachmentText = shouldIndexToolOutputs(state.indexToolContent)
      ? buildAttachmentSearchText(standalone.attachments)
      : "";
    if (attachmentText) {
      state.messages.push({
        messageIndex: anchor,
        role: "tool",
        source: "toolOutput",
        text: attachmentText,
      });
    }
    return true;
  }

  return true;
}

async function indexClaudeRecord(obj: any, state: BuildState, lineIndex: number): Promise<boolean> {
  if (isClaudeVoiceCallRecord(obj)) {
    state.messageIndex += (await readClaudeVoiceCallLegacyPresentation(obj)).messageIncrement;
    return true;
  }
  const role = detectClaudeMessageRole(obj);
  if (!role) return false;

  if (isClaudeCrossSessionInboundRecord(obj)) {
    state.messageIndex += 1;
    const crossSessionMessage = extractClaudeCrossSessionMessage(obj);
    if (crossSessionMessage) {
      const projected = projectClaudeCrossSessionBody(
        crossSessionMessage.body,
        CLAUDE_CROSS_SESSION_SEARCH_CHARS,
      );
      const text = normalizeWhitespace(`Cross-session message\n${projected.body}`);
      if (text) {
        state.messages.push({
          messageIndex: Math.max(1, state.messageIndex),
          role: "assistant",
          source: "message",
          text,
        });
      }
    }
    return true;
  }

  if (isClaudeInternalUserRecord(obj)) {
    state.messageIndex += 1;
    return true;
  }

  for (const progress of extractClaudeProgress(obj, lineIndex)) {
    if (progress.body && progress.kind !== "redactedThinking") state.messages.push({
      messageIndex: Math.max(1, state.messageIndex), role: "assistant", source: "message",
      text: normalizeWhitespace(progress.body), progressId: progress.progressId, progressKind: progress.kind,
    });
  }
  const rawContent = getClaudeMessageContent(obj);
  const pastedPrompt = role === "user" ? await state.pastedPromptResolver?.resolve(obj, rawContent) : undefined;
  const controlContent = selectClaudeControlContent(rawContent, pastedPrompt);
  if (role === "user" && extractClaudeRequestInterruptionContent(controlContent, obj)) return true;
  if (role === "user" && extractClaudeLocalCommandOutputContent(controlContent)) return true;
  const terminalOutput = extractClaudeTerminalOutput(obj, controlContent);
  if (terminalOutput) {
    state.messageIndex += 1;
    const text = normalizeWhitespace(getClaudeTerminalOutputText(terminalOutput));
    if (text && shouldIndexToolOutputs(state.indexToolContent)) {
      state.messages.push({ messageIndex: state.messageIndex, role: "tool", source: "toolOutput", text });
    }
    return true;
  }

  const parsed = parseClaudeMessageContent(rawContent);
  const extracted = await extractClaudeMessageContent(rawContent, undefined, { enabled: false }, { role, pastedPrompt, record: obj });
  const messageText = normalizeWhitespace([extracted.text, buildAttachmentSearchText(extracted.attachments)].filter(Boolean).join("\n"));
  if (messageText || extracted.attachments.length > 0) {
    state.messageIndex += 1;
    const anchor = Math.max(1, state.messageIndex);
    if (messageText && !isClaudeCompactSummaryRecord(obj)) {
      state.messages.push({ messageIndex: anchor, role, source: "message", text: messageText });
    }
  }

  const anchor = Math.max(1, state.messageIndex);
  const indexToolCalls = shouldIndexToolCalls(state.indexToolContent);
  const indexToolOutputs = shouldIndexToolOutputs(state.indexToolContent);
  const timestampIso = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;

  for (const toolCall of parsed.toolCalls) {
    const callId = toolCall.callId ?? "";
    if (callId) state.toolAnchorByCallId.set(callId, anchor);
    addFileChangeHint(state, {
      messageIndex: anchor,
      paths: collectFileChangeHintPaths(parseToolArgumentsForHints(toolCall.argumentsText), toolCall.name ?? ""),
      timestampIso,
      origin: "toolArguments",
      hasDiffLikeContent: hasDiffLikeContent(toolCall.argumentsText),
    });
    if (!indexToolCalls) continue;

    const name = normalizeWhitespace(toolCall.name ?? "");
    if (name) {
      state.messages.push({
        messageIndex: anchor,
        role: "tool",
        source: "toolArguments",
        text: name,
      });
    }

    const args = normalizeWhitespace(toolCall.argumentsText ?? "");
    if (args) {
      state.messages.push({
        messageIndex: anchor,
        role: "tool",
        source: "toolArguments",
        text: args,
      });
    }
  }

  if (indexToolCalls || indexToolOutputs) {
    for (const advisor of readClaudeAdvisorEvents(obj)) {
      if (advisor.status === "called" && indexToolCalls) {
        state.messages.push({ messageIndex: anchor, role: "tool", source: "toolArguments", text: "advisor" });
      } else if (advisor.text && indexToolOutputs) {
        state.messages.push({ messageIndex: anchor, role: "tool", source: "toolOutput", text: normalizeWhitespace(advisor.text) });
      }
    }
  }

  for (const result of readClaudeEditResults(obj)) {
    const projection = readClaudeResultChanges(result);
    const linkedAnchor = state.toolAnchorByCallId.get(result.callId) ?? anchor;
    addFileChangeHint(state, { messageIndex: linkedAnchor, paths: projection.entries.map(entry => entry.path),
      timestampIso, origin: "toolOutput", hasDiffLikeContent: projection.entries.length > 0 });
    if (indexToolOutputs) {
      const text = normalizeWhitespace(claudeChangeSearchText(projection.entries));
      if (text) state.messages.push({ messageIndex: linkedAnchor, role: "tool", source: "toolOutput", text });
    }
  }

  if (!indexToolOutputs) return true;

  for (const toolResult of parsed.toolResults) {
    const outText = normalizeWhitespace(toolResult.outputText ?? "");
    if (!outText) continue;
    const callId = toolResult.callId ?? "";
    const linkedAnchor =
      callId && state.toolAnchorByCallId.has(callId)
        ? state.toolAnchorByCallId.get(callId)!
        : anchor;
    addFileChangeHint(state, {
      messageIndex: linkedAnchor,
      paths: collectFileChangeHintPaths(outText, ""),
      timestampIso,
      origin: "toolOutput",
      hasDiffLikeContent: hasDiffLikeContent(outText),
    });
    state.messages.push({
      messageIndex: linkedAnchor,
      role: "tool",
      source: "toolOutput",
      text: outText,
    });
  }

  return true;
}

function parseClaudeMessageContent(content: unknown): {
  messageText: string;
  toolCalls: Array<{ callId?: string; name?: string; argumentsText?: string }>;
  toolResults: Array<{ callId?: string; outputText?: string }>;
} {
  if (typeof content === "string") {
    return { messageText: content, toolCalls: [], toolResults: [] };
  }
  const items = Array.isArray(content) ? content : content && typeof content === "object" ? [content] : null;
  if (!items) {
    return { messageText: "", toolCalls: [], toolResults: [] };
  }

  const messageTexts: string[] = [];
  const toolCalls: Array<{ callId?: string; name?: string; argumentsText?: string }> = [];
  const toolResults: Array<{ callId?: string; outputText?: string }> = [];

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
      toolCalls.push({ callId, name, argumentsText });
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
      toolResults.push({ callId, outputText });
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
    const parts: string[] = [];
    for (const item of content) {
      if (typeof item === "string") {
        parts.push(item);
        continue;
      }
      if (item && typeof item === "object") {
        const type = typeof (item as { type?: unknown }).type === "string" ? (item as { type: string }).type : "";
        if (type === "text" || type === "input_text" || type === "output_text") {
          const text = typeof (item as { text?: unknown }).text === "string" ? (item as { text: string }).text : "";
          if (text) parts.push(text);
          continue;
        }
        if (typeof (item as { text?: unknown }).text === "string") {
          parts.push((item as { text: string }).text);
          continue;
        }
      }
      parts.push(safeJsonStringify(item));
    }
    return parts.join("\n");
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

function buildCustomToolCallMetaText(payload: any): string {
  const name = typeof payload?.name === "string" ? payload.name : "";
  const input = getCustomToolInput(payload);
  const action = inferToolAction(name);
  const meta: CustomToolCallMeta = {
    commands: [],
    files: [],
    paths: [],
    sawDiffLikeText: false,
  };

  collectCustomToolCallMeta(input, meta, { depth: 0, key: "", action });
  const parts: string[] = [];
  if (action) parts.push(`action: ${action}`);
  if (meta.commands.length > 0) parts.push(`command: ${dedupeStrings(meta.commands).join(" | ")}`);
  if (meta.files.length > 0) parts.push(`files: ${dedupeStrings(meta.files).join(", ")}`);
  if (meta.paths.length > 0) parts.push(`paths: ${dedupeStrings(meta.paths).join(", ")}`);
  if (meta.sawDiffLikeText && meta.files.length === 0) parts.push("diff: omitted");
  return normalizeWhitespace(parts.join(" "));
}

function buildCustomToolOutputMetaText(payload: any): string {
  const fields = new Map<string, string>();
  collectExecutionMetaFields(payload?.output, fields, 0);
  collectExecutionMetaFields(payload, fields, 0);
  if (fields.size === 0) return "";

  const parts = ["tool_output: custom_tool_call_output"];
  for (const [key, value] of fields.entries()) parts.push(`${key}: ${value}`);
  return normalizeWhitespace(parts.join(" "));
}

interface CustomToolCallMeta {
  commands: string[];
  files: string[];
  paths: string[];
  sawDiffLikeText: boolean;
}

function addFileChangeHint(state: BuildState, hint: IndexedFileChangeHint): void {
  const paths = dedupeStrings(hint.paths.map((value) => cleanupDiffPath(value)).filter((value) => value.length > 0));
  if (paths.length === 0) return;
  state.fileChangeHints.push({
    messageIndex: Math.max(1, Math.floor(hint.messageIndex)),
    paths,
    ...(hint.timestampIso ? { timestampIso: hint.timestampIso } : {}),
    origin: hint.origin,
    hasDiffLikeContent: hint.hasDiffLikeContent,
  });
}

function extractCodexPatchChangePaths(changes: unknown): string[] {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) return [];
  const paths: string[] = [];
  for (const [rawPath, rawChange] of Object.entries(changes as Record<string, unknown>)) {
    addMetaValue(paths, rawPath);
    if (rawChange && typeof rawChange === "object") {
      const movePath = (rawChange as { move_path?: unknown }).move_path;
      if (typeof movePath === "string") addMetaValue(paths, movePath);
      const unifiedDiff = (rawChange as { unified_diff?: unknown }).unified_diff;
      if (typeof unifiedDiff === "string") {
        for (const filePath of extractPatchFilePaths(unifiedDiff)) addMetaValue(paths, filePath);
      }
    }
  }
  return dedupeStrings(paths);
}

function collectFileChangeHintPaths(value: unknown, toolName: string): string[] {
  const meta: CustomToolCallMeta = {
    commands: [],
    files: [],
    paths: [],
    sawDiffLikeText: false,
  };
  collectCustomToolCallMeta(value, meta, { depth: 0, key: "", action: inferToolAction(toolName) });
  return dedupeStrings([...meta.files, ...meta.paths]);
}

function parseToolArgumentsForHints(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return tryParseJson(value) ?? value;
}

function hasDiffLikeContent(value: unknown): boolean {
  if (typeof value === "string") {
    return /^\s*(?:\*\*\*|diff --git|--- |\+\+\+ |@@ )/mu.test(value);
  }
  if (Array.isArray(value)) return value.some((item) => hasDiffLikeContent(item));
  if (!value || typeof value !== "object") return false;
  for (const item of Object.values(value as Record<string, unknown>)) {
    if (hasDiffLikeContent(item)) return true;
  }
  return false;
}

function dedupeFileChangeHints(hints: IndexedFileChangeHint[]): IndexedFileChangeHint[] {
  const seen = new Set<string>();
  const out: IndexedFileChangeHint[] = [];
  for (const hint of hints) {
    const key = [
      hint.messageIndex,
      hint.origin,
      hint.timestampIso ?? "",
      hint.hasDiffLikeContent ? "1" : "0",
      hint.paths.map((value) => value.toLowerCase()).sort().join("\u0000"),
    ].join("\u0001");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(hint);
  }
  return out;
}

function getCustomToolInput(payload: any): unknown {
  if (payload && typeof payload === "object" && "input" in payload) return payload.input;
  if (!payload || typeof payload !== "object" || !("arguments" in payload)) return undefined;
  const rawArgs = payload.arguments;
  if (typeof rawArgs !== "string") return rawArgs;
  const parsed = tryParseJson(rawArgs);
  return parsed === undefined ? rawArgs : parsed;
}

function collectCustomToolCallMeta(
  value: unknown,
  meta: CustomToolCallMeta,
  context: { depth: number; key: string; action?: string },
): void {
  if (context.depth > MAX_RECURSIVE_META_DEPTH || value === undefined || value === null) return;
  const key = normalizeMetaKey(context.key);

  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    const text = normalizeMetaScalar(value);
    if (!text || looksLikeDataUri(text)) return;

    if (isCommandKey(key) || (!key && context.action === "run")) {
      addMetaValue(meta.commands, normalizeCommandMeta(text));
      return;
    }
    if (isFilePathKey(key)) {
      addMetaValue(meta.files, text);
      return;
    }
    if (isDirectoryPathKey(key)) {
      addMetaValue(meta.paths, text);
      return;
    }

    const diffPaths = extractPatchFilePaths(text);
    if (diffPaths.length > 0) {
      meta.sawDiffLikeText = true;
      for (const filePath of diffPaths) addMetaValue(meta.files, filePath);
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      collectCustomToolCallMeta(item, meta, { ...context, depth: context.depth + 1 });
    }
    return;
  }

  if (typeof value === "object") {
    for (const [childKey, childValue] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveMetaKey(childKey)) continue;
      collectCustomToolCallMeta(childValue, meta, {
        depth: context.depth + 1,
        key: childKey,
        action: context.action,
      });
    }
  }
}

function collectExecutionMetaFields(value: unknown, fields: Map<string, string>, depth: number): void {
  if (depth > MAX_RECURSIVE_META_DEPTH || value === undefined || value === null) return;
  if (typeof value === "string") {
    const parsed = tryParseJson(value);
    if (parsed !== undefined) collectExecutionMetaFields(parsed, fields, depth + 1);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectExecutionMetaFields(item, fields, depth + 1);
    return;
  }
  if (typeof value !== "object") return;

  for (const [rawKey, rawValue] of Object.entries(value as Record<string, unknown>)) {
    const key = normalizeMetaKey(rawKey);
    if (isSensitiveMetaKey(rawKey)) continue;
    const targetKey = normalizeExecutionMetaKey(key);
    if (targetKey && isExecutionMetaScalar(rawValue)) {
      const valueText = normalizeExecutionMetaValue(targetKey, rawValue);
      if (valueText) fields.set(targetKey, valueText);
      continue;
    }
    collectExecutionMetaFields(rawValue, fields, depth + 1);
  }
}

function inferToolAction(name: string): string | undefined {
  const normalized = normalizeToolNameForMeta(name);
  if (!normalized) return undefined;
  if (/(?:applypatch|patch|edit|write|replace|insert|delete|rename|move|multiedit)/u.test(normalized)) return "edit";
  if (/(?:shell|command|exec|bash|powershell|python|npm|run)/u.test(normalized)) return "run";
  if (/(?:search|grep|ripgrep|rg|find)/u.test(normalized)) return "search";
  if (/(?:read|open|cat|view|list|ls)/u.test(normalized)) return "read";
  return undefined;
}

function extractPatchFilePaths(text: string): string[] {
  if (!/^\s*(?:\*\*\*|diff --git|--- |\+\+\+ )/mu.test(text)) return [];

  const out: string[] = [];
  for (const line of text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n")) {
    const patchHeader = /^\*\*\* (?:Add|Update|Delete) File:\s*(.+)$/u.exec(line);
    if (patchHeader) {
      addMetaValue(out, cleanupDiffPath(patchHeader[1] ?? ""));
      continue;
    }

    const moveHeader = /^\*\*\* Move to:\s*(.+)$/u.exec(line);
    if (moveHeader) {
      addMetaValue(out, cleanupDiffPath(moveHeader[1] ?? ""));
      continue;
    }

    const gitHeader = /^diff --git\s+a\/(.+?)\s+b\/(.+)$/u.exec(line);
    if (gitHeader) {
      addMetaValue(out, cleanupDiffPath(gitHeader[1] ?? ""));
      addMetaValue(out, cleanupDiffPath(gitHeader[2] ?? ""));
      continue;
    }

    const sideHeader = /^(?:---|\+\+\+)\s+(.+)$/u.exec(line);
    if (sideHeader) addMetaValue(out, cleanupDiffPath(sideHeader[1] ?? ""));
  }
  return dedupeStrings(out);
}

function cleanupDiffPath(value: string): string {
  let text = normalizeMetaScalar(value).replace(/^"|"$/g, "");
  const tabIndex = text.indexOf("\t");
  if (tabIndex >= 0) text = text.slice(0, tabIndex).trim();
  if (text.startsWith("a/") || text.startsWith("b/")) text = text.slice(2);
  return text === "/dev/null" ? "" : text;
}

function normalizeCommandMeta(value: string): string {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= MAX_COMMAND_META_LENGTH) return text;
  return `${text.slice(0, MAX_COMMAND_META_LENGTH - 3)}...`;
}

function normalizeMetaScalar(value: string | number | boolean): string {
  return String(value).replace(/\s+/g, " ").trim();
}

function normalizeMetaKey(value: string): string {
  return String(value ?? "").replace(/[^A-Za-z0-9]/g, "").toLowerCase();
}

function normalizeToolNameForMeta(value: string): string {
  return String(value ?? "").replace(/[^A-Za-z0-9]/g, "").toLowerCase();
}

function normalizeExecutionMetaKey(key: string): string | null {
  if (key === "status" || key === "state") return "status";
  if (key === "exitcode" || key === "exitstatus") return "exitCode";
  if (key === "durationms" || key === "elapsedms") return "durationMs";
  if (key === "success" || key === "ok") return "success";
  if (key === "error" || key === "iserror") return "error";
  return null;
}

function normalizeExecutionMetaValue(key: string, value: string | number | boolean): string {
  if (key === "error") {
    if (value === false || value === "false" || value === "") return "";
    return value === true ? "true" : "true";
  }
  const text = normalizeMetaScalar(value);
  return looksLikeDataUri(text) ? "" : normalizeCommandMeta(text);
}

function isCommandKey(key: string): boolean {
  return key === "command" || key === "cmd" || key === "script" || key === "commandline" || key === "shellcommand";
}

function isFilePathKey(key: string): boolean {
  return (
    key === "path" ||
    key === "paths" ||
    key === "file" ||
    key === "files" ||
    key === "filepath" ||
    key === "filepaths" ||
    key === "filename" ||
    key === "targetfile" ||
    key === "targetpath"
  );
}

function isDirectoryPathKey(key: string): boolean {
  return key === "cwd" || key === "workdir" || key === "workdirectory" || key === "workingdirectory";
}

function isSensitiveMetaKey(key: string): boolean {
  const normalized = normalizeMetaKey(key);
  return /(?:secret|token|apikey|password|credential|authorization|authheader)/u.test(normalized);
}

function isExecutionMetaScalar(value: unknown): value is string | number | boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

function looksLikeDataUri(value: string): boolean {
  return /^data:[^,]+,/iu.test(value);
}

function addMetaValue(target: string[], value: string): void {
  const text = normalizeMetaScalar(value);
  if (!text || looksLikeDataUri(text)) return;
  target.push(text);
}

function dedupeStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

function tryParseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function shouldIndexToolCalls(mode: SearchIndexToolContent): boolean {
  return mode === "toolCalls" || mode === "toolCallsAndOutputs";
}

function shouldIndexToolOutputs(mode: SearchIndexToolContent): boolean {
  return mode === "toolCallsAndOutputs";
}

function isValidCacheHeader(value: unknown): value is Pick<SearchIndexFileV2, "version" | "context"> {
  if (!value || typeof value !== "object") return false;
  const obj = value as any;
  if (obj.version !== SEARCH_INDEX_FILE_VERSION) return false;
  if (!obj.context || typeof obj.context !== "object") return false;
  if (obj.context.storageContractFingerprint !== STORAGE_CONTRACT_FINGERPRINT) return false;
  if (typeof obj.context.codexSessionsRoot !== "string") return false;
  if (obj.context.codexArchivedSessionsRoot !== undefined && typeof obj.context.codexArchivedSessionsRoot !== "string") {
    return false;
  }
  if (typeof obj.context.claudeSessionsRoot !== "string") return false;
  if (obj.context.antigravitySessionsRootsKey !== undefined && typeof obj.context.antigravitySessionsRootsKey !== "string") return false;
  if (obj.context.includeAntigravity !== undefined && typeof obj.context.includeAntigravity !== "boolean") return false;
  if (typeof obj.context.includeCodex !== "boolean") return false;
  if (obj.context.includeCodexArchived !== undefined && typeof obj.context.includeCodexArchived !== "boolean") {
    return false;
  }
  if (typeof obj.context.includeClaude !== "boolean") return false;
  if (obj.context.indexToolContent !== undefined && !isSearchIndexToolContent(obj.context.indexToolContent)) return false;
  return true;
}

function isValidCacheFile(value: unknown): value is SearchIndexFileV2 {
  if (!isValidCacheHeader(value)) return false;
  const obj = value as SearchIndexFileV2;
  if (!obj.entries || typeof obj.entries !== "object") return false;

  for (const [key, entry] of Object.entries(obj.entries as Record<string, unknown>)) {
    if (!isValidCacheEntry(entry)) return false;
    if (typeof key !== "string" || key.length === 0) return false;
  }
  return true;
}

export function normalizeContext(context: SearchIndexCacheContext): SearchIndexContext {
  return {
    storageContractFingerprint: context.storageContractFingerprint ?? "",
    codexSessionsRoot: normalizePathKey(context.codexSessionsRoot),
    codexArchivedSessionsRoot: normalizePathKey(context.codexArchivedSessionsRoot ?? ""),
    claudeSessionsRoot: normalizePathKey(context.claudeSessionsRoot),
    antigravitySessionsRootsKey: context.antigravitySessionsRootsKey ?? "[]",
    includeCodex: !!context.includeCodex,
    includeCodexArchived: !!context.includeCodexArchived,
    includeClaude: !!context.includeClaude,
    includeAntigravity: context.includeAntigravity === true,
    indexToolContent: normalizeSearchIndexToolContent(context.indexToolContent),
  };
}

function isSameContext(left: SearchIndexCacheContext, right: SearchIndexCacheContext): boolean {
  const a = normalizeContext(left);
  const b = normalizeContext(right);
  return (
    a.storageContractFingerprint === b.storageContractFingerprint &&
    a.codexSessionsRoot === b.codexSessionsRoot &&
    a.codexArchivedSessionsRoot === b.codexArchivedSessionsRoot &&
    a.claudeSessionsRoot === b.claudeSessionsRoot &&
    a.antigravitySessionsRootsKey === b.antigravitySessionsRootsKey &&
    a.includeCodex === b.includeCodex &&
    a.includeCodexArchived === b.includeCodexArchived &&
    a.includeClaude === b.includeClaude &&
    a.includeAntigravity === b.includeAntigravity &&
    a.indexToolContent === b.indexToolContent
  );
}

function normalizeSearchIndexToolContent(value: unknown): SearchIndexToolContent {
  return isSearchIndexToolContent(value) ? value : "toolCallsAndOutputs";
}

function isSearchIndexToolContent(value: unknown): value is SearchIndexToolContent {
  return value === "conversationOnly" || value === "toolCalls" || value === "toolCallsAndOutputs";
}

function normalizePathKey(fsPath: string): string {
  const normalized = path.normalize(String(fsPath ?? "").trim());
  return normalized.toLowerCase();
}

export function isValidSearchIndexStamp(value: unknown): value is SearchIndexEntryStamp {
  if (!value || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  return typeof obj.fsPath === "string" && typeof obj.mtimeMs === "number" && Number.isFinite(obj.mtimeMs)
    && typeof obj.size === "number" && Number.isFinite(obj.size)
    && (obj.historySignature === undefined || (typeof obj.historySignature === "string"
      && obj.historySignature.length > 0 && obj.historySignature.length <= 256 && !/[\u0000-\u001f\u007f]/u.test(obj.historySignature)));
}

export function isValidCacheEntry(value: unknown): value is SearchIndexEntryV1 {
  if (!value || typeof value !== "object") return false;
  if (packedSearchIndexEntries.has(value as SearchIndexEntryV1)) return true;
  const obj = value as any;
  if (typeof obj.fsPath !== "string") return false;
  if (typeof obj.mtimeMs !== "number" || !Number.isFinite(obj.mtimeMs)) return false;
  if (typeof obj.size !== "number" || !Number.isFinite(obj.size)) return false;
  if (
    obj.historySignature !== undefined &&
    (
      typeof obj.historySignature !== "string" ||
      obj.historySignature.length === 0 ||
      obj.historySignature.length > 256 ||
      /[\u0000-\u001f\u007f]/u.test(obj.historySignature)
    )
  ) return false;
  if (!Array.isArray(obj.messages)) return false;
  for (const m of obj.messages) if (!isValidIndexedSearchMessage(m)) return false;
  if (obj.fileChangeHints !== undefined) {
    if (!Array.isArray(obj.fileChangeHints)) return false;
    for (const hint of obj.fileChangeHints) {
      if (!hint || typeof hint !== "object") return false;
      const h = hint as any;
      if (typeof h.messageIndex !== "number" || !Number.isFinite(h.messageIndex)) return false;
      if (!Array.isArray(h.paths) || h.paths.some((p: unknown) => typeof p !== "string")) return false;
      if (h.timestampIso !== undefined && typeof h.timestampIso !== "string") return false;
      if (h.origin !== "codexPatch" && h.origin !== "toolArguments" && h.origin !== "toolOutput") return false;
      if (typeof h.hasDiffLikeContent !== "boolean") return false;
    }
  }
  return true;
}

export function isValidIndexedSearchMessage(m: unknown): m is IndexedSearchMessage {
  if (!m || typeof m !== "object") return false;
  if (typeof (m as any).messageIndex !== "number" || !Number.isFinite((m as any).messageIndex)) return false;
  const role = (m as any).role;
  if (role !== "user" && role !== "assistant" && role !== "developer" && role !== "tool") return false;
  const source = (m as any).source;
  if (source !== "message" && source !== "toolArguments" && source !== "toolOutput") return false;
  if (typeof (m as any).text !== "string") return false;
  const progressId = (m as any).progressId;
  const progressKind = (m as any).progressKind;
  const inputId = (m as any).inputId;
  if (inputId !== undefined && (!isClaudeQueuedInputId(inputId) || role !== "user" || source !== "message" ||
      progressId !== undefined || progressKind !== undefined)) return false;
  if (progressId !== undefined) {
    if (isClaudeTranscriptNoticeId(progressId)) return source === "message" && role === "assistant" && progressKind === "pluginNote";
    const native = isAntigravityProgressId(progressId);
    if ((!native && !isClaudeProgressId(progressId)) || source !== "message" ||
      (native ? (progressKind !== "thinking" && progressKind !== "subagentLaunches" || role !== "assistant") && (progressKind !== "queuedInput" || role !== "user")
        : (progressKind !== "narration" && progressKind !== "thinking") || role !== "assistant")) return false;
  } else if (progressKind !== undefined) return false;
  return true;
}
