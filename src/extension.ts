import { normalizeHistoryViewMode } from "./types/historyViewMode";
import { UI_COMMAND_ALIASES } from "./generated/uiCommandAliases";
import { isClaudeProgressId } from "./chat/claudeProgress";
import { isClaudeTranscriptNoticeId } from "./chat/claudeTranscriptNotice";
import { isAntigravityProgressId } from "./antigravity/antigravityIdentity";
import { antigravityReader } from "./antigravity/antigravityReader";
import {
  captureAntigravitySourceScope,
  hasAntigravitySessionPermission,
  isAntigravitySourceScopeCurrent,
  isAntigravitySourceScopeEnvironmentCurrent,
  isAntigravitySourceScopeTargetCurrent,
} from "./antigravity/antigravitySessionScope";
import { isClaudeQueuedInputId } from "./chat/claudeQueuedInput";
import * as path from "node:path";
import * as fs from "node:fs/promises";
import { isSourceInventoryComplete } from "./sessions/sourceInventory";
import { exportSessionMetadata } from "./ui/sessionMetadataTransfer";
import { showExportFormatDialog } from "./ui/exportFormatDialog";
import { AntigravityHandoffActions } from "./antigravity/antigravityHandoffActions";
import * as vscode from "vscode";
import { SqliteCacheStore } from "./storage/sqliteCacheStore";
import { getExtensionVersion } from "./extensionVersion";
import { resolveHistoryStartupState, resolvePinnedStartupState, type ProjectDisplayMode } from "./types/viewStartupState";
import { isCompressedSessionFile, resolveSessionFilePath, uncompressedSessionPath } from "./utils/sessionFileReader";
import { resolveUiLanguage, t } from "./i18n";
import { getConfig, type CodexHistoryViewerConfig } from "./settings";
import {
  HistoryInventoryIncompleteError,
  HistoryService,
  isHistoryOperationSupersededError,
  type HistoryRefreshResult,
  type HistoryRebuildSnapshot,
} from "./services/historyService";
import type { ArchiveLocationFilter, HistoryIndex, SessionSourceFilter, SessionSummary } from "./sessions/sessionTypes";
import { PinnedTreeDataProvider, type PinnedSortMode } from "./tree/pinnedTree";
import {
  HistoryTreeDataProvider,
  buildProjectLabel,
  type HistoryRevealIdentity,
  type HistorySortOrder,
  type HistoryViewMode,
} from "./tree/historyTree";
import { SearchTreeDataProvider } from "./tree/searchTree";
import { promptHistorySortOrder, promptPinnedSortMode, promptViewPresentation } from "./ui/viewOptionsPicker";
import { TranscriptContentProvider } from "./transcript/transcriptProvider";
import { CODEX_TRANSCRIPT_THREAD_COMMAND } from "./sessions/codexHistoryThreadLink";
import { TranscriptDocumentLinkProvider } from "./transcript/transcriptDocumentLinkProvider";
import { renderResumeContext } from "./transcript/resumeRenderer";
import {
  archiveSessionToArchived,
  OfficialUnarchiveError,
  captureOfficialUnarchiveExecutable,
  captureOfficialUnarchiveSource,
  restoreArchivedSessionToActive,
} from "./services/restoreArchivedSessionService";
import { deleteSessionsViaOfficialProvider } from "./services/officialSessionDeletion";
import { PinStore, type PinEntry } from "./services/pinStore";
import { PinStateMemento } from "./services/pinStateMemento";
import { BookmarkStore } from "./services/bookmarkStore";
import { ClaudeNativeBookmarkReader, resolveClaudeNativeBookmarkDirectory } from "./services/claudeNativeBookmarkReader";
import {
  type HistorySearchIndexSnapshot,
  type HistorySearchRefreshState,
  type HistorySearchScopeSnapshot,
  type SearchRequest,
  createHistorySearchScopeSnapshot,
  runSearchFlow,
  waitForCurrentHistorySearchIndex,
} from "./services/searchService";
import { type IndexedSearchRole, SearchIndexService } from "./services/searchIndexService";
import { SearchExecutionCoordinator } from "./services/searchExecutionCoordinator";
import {
  GLOBAL_SEARCH_HISTORY_PROJECT_KEY,
  SearchHistoryStore,
  normalizeSearchHistoryProjectKey,
} from "./services/searchHistoryStore";
import { exportMaskedTranscripts, exportSessions } from "./services/importExportService";
import { type SearchPreset, SearchPresetStore } from "./services/searchPresetStore";
import { SessionAnnotationStore } from "./services/sessionAnnotationStore";
import { isSameSessionAnnotationContent, type SessionAnnotationContent } from "./services/sessionAnnotationContent";
import { HiddenSessionStore, type HiddenSessionEntry } from "./services/hiddenSessionStore";
import { SessionMetadataMutationCoordinator } from "./services/sessionMetadataMutationCoordinator";
import { createSessionMetadataBackup } from "./services/sessionMetadataBackupService";
import {
  getMaxCustomTitleLength,
  isCustomTitleTooLong,
  normalizeCustomTitle,
  SessionTitleOverrideStore,
  TITLE_OVERRIDE_KEY,
} from "./services/sessionTitleOverrideStore";
import {
  getMaxProjectAliasLength,
  isProjectAliasTooLong,
  normalizeProjectAlias,
  ProjectAliasStore,
} from "./services/projectAliasStore";
import {
  ProjectAssociationStore,
  type ProjectAssociation,
  type ProjectAssociationMode,
  type ProjectAssociationModeChangePreflight,
  type ProjectAssociationSetPreflight,
} from "./services/projectAssociationStore";
import { AutoRefreshService } from "./services/autoRefreshService";
import { ChatOpenPositionStore } from "./services/chatOpenPositionStore";
import { SessionReferenceRelocator } from "./services/sessionReferenceRelocator";
import { formatDebugFields, safeDebugBasename, sanitizeDebugError } from "./services/debugLogUtils";
import { type MetadataRestoreLocation, type MetadataRestoreScope, type UndoAction, type UndoCleanupReason, type UndoPostRefreshMode, UndoService } from "./services/undoService";
import { OutputChannelLogger } from "./services/logger";
import {
  type StorageStats,
  collectStorageStats,
  cleanupLegacyStorage,
  planLegacyStorageCleanup,
} from "./services/storageMaintenanceService";
import {
  type HandoffResult,
  type HandoffPathRewriteContext,
  type HandoffTarget,
  buildHandoffPrompt,
  cleanupHandoffs,
  createHandoff,
  isHandoffPathRewriteStale,
  readHandoffMetadata,
  selectCurrentHandoffLocation,
  canReuseHandoffFile,
  type HandoffLocation,
  type HandoffSelection,
} from "./services/handoffService";
import type { TreeNode } from "./tree/treeNodes";
import {
  DayNode,
  MissingPinnedNode,
  MonthNode,
  ProjectNode,
  RelatedGroupNode,
  SearchHitNode,
  SearchSessionNode,
  type SessionPageSearchSeed,
  YearNode,
  isSessionNode,
  getDateNodeSessions,
  sanitizeSessionSearchMatch,
} from "./tree/treeNodes";
import {
  ControlTreeDataProvider,
  StatusTreeDataProvider,
} from "./tree/utilityTrees";
import { ChatPanelManager } from "./chat/chatPanelManager";
import { FileChangeHistoryPanelManager } from "./fileHistory/fileChangeHistoryPanelManager";
import { FileChangeHistoryService } from "./fileHistory/fileChangeHistoryService";
import { SessionAnalysisCancelledError, SessionAnalysisIndexService } from "./analysis/sessionAnalysisIndexService";
import { HistoryInsightsPanelManager } from "./insights/historyInsightsPanelManager";
import { CodexRolloutMetadataInheritance } from "./services/codexRolloutMetadataInheritance";
import type { HistoryInsightsSnapshot } from "./insights/historyInsightsTypes";
import { SettingsPanelManager } from "./settingsPanel/settingsPanelManager";
import { ClaudeBranchNavigationService } from "./branchMap/claudeBranchNavigationService";
import { CodexForkNavigationService } from "./branchMap/codexForkNavigationService";
import { getDateScopeValue, isSameDateScope, sanitizeDateScope, type DateScope } from "./types/dateScope";
import {
  createHistoryFilterStateV3,
  historyDisplayTargetFromArchiveLocation,
  migrateHistoryDisplayTargetPreferenceFromV2,
  archiveLocationFromHistoryDisplayTarget,
  isHistoryDisplayTarget,
  HISTORY_FILTER_STATE_V3_KEY,
  parseHistoryFilterStateV3,
  resolveEffectiveHistoryDisplayTarget,
  type HistoryDisplayTarget,
  type HistoryCompressionFilter,
  isHistoryCompressionFilter,
  HISTORY_FILTER_STATE_V2_KEY,
  parseHistoryFilterStateV2,
  type HistoryFilterStateV3,
} from "./types/historyFilterState";
import {
  getSingleProjectSelectionCwd,
  isSameProjectSelection,
  MAX_PROJECT_SELECTION_GROUPS,
  projectSelectionFromCwds,
  reconcileProjectSelection,
  type ProjectSelection,
} from "./types/projectSelection";
import {
  resolveHistoryProjectFilterState,
  restoreHistoryProjectScopeState,
  type HistoryProjectScopePolicy,
  type ProjectScopeMode,
} from "./types/historyProjectScope";
import {
  buildHistoryInsightsFilterTransition,
  resolveHistoryInsightsDisplayTarget,
} from "./insights/historyInsightsFilterTransition";
import {
  getDateTimeSettingsKey,
  resolveDateTimeSettings,
  type DateTimeSettings,
} from "./utils/dateTimeSettings";
import { safeDisplayPath } from "./utils/textUtils";
import { formatBytesForUi } from "./utils/formatBytes";
import { normalizeCacheKey, normalizeFsPathKey, normalizeProjectKey } from "./utils/fsUtils";
import { findSameSessionHistorySource, findSessionHistorySource } from "./sessions/codexRolloutRevisions";
import { isOfficialDeletionCandidate } from "./sessions/sessionMutationPolicy";
import { MementoTransactionError, updateMementoTransaction } from "./storage/mementoTransaction";
import { CodexAgentRunsService } from "./agents/codexAgentRunsService";
import { SessionIconResolver } from "./ui/sessionIconResolver";
import { CliResumeProbeScheduler } from "./cliResume/cliResumeAvailability";
import { CliResumeCwdResolver } from "./cliResume/cliResumeCwd";
import { CliResumeService, type CliResumeTargetResolution } from "./cliResume/cliResumeService";
import { AntigravityResumeService } from "./antigravity/antigravityResume";
import { validateCliResumeSessionId } from "./cliResume/cliResumeValidation";
import { ResumeMethodStore } from "./services/resumeMethodStore";
import { MermaidPreferenceStore } from "./services/mermaidPreferenceStore";
import { resolveExtensionResumeSessionId } from "./resume/resumeSessionValidation";
import {
  OPEN_SESSION_FROM_TOOLTIP_COMMAND_ID,
  resolveSessionTooltipReferenceArgument,
  resolveUniqueSessionByTooltipReference,
} from "./tree/sessionTooltipCommand";

const SEARCH_ROLE_ORDER: IndexedSearchRole[] = ["user", "assistant", "developer", "tool"];
// Keep staged rollout internal until the feature behavior is validated with real session data.
const SESSION_ANALYSIS_FEATURES_ENABLED = true;

interface CoordinatedCacheRebuildInventory {
  readonly searchSnapshot: HistorySearchIndexSnapshot;
  readonly sessions: readonly SessionSummary[];
}

interface HistorySearchStartSnapshot {
  readonly config: CodexHistoryViewerConfig;
  readonly refreshState: HistorySearchRefreshState;
}

interface CacheMaintenanceProgressContext {
  readonly progress: vscode.Progress<{ message?: string; increment?: number }>;
  readonly token: vscode.CancellationToken;
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolveValue!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    resolveValue = resolve;
  });
  return Object.freeze({ promise, resolve: resolveValue });
}

interface ViewStartupLifecycle {
  historyPending: boolean;
  pinnedPending: boolean;
  disposed: boolean;
  settled: Deferred<void>;
}

// Always release startup waiters, including activation errors and disposal.
export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const startup: ViewStartupLifecycle = {
    historyPending: true,
    pinnedPending: true,
    disposed: false,
    settled: createDeferred<void>(),
  };
  context.subscriptions.push({ dispose: () => {
    startup.disposed = true;
    startup.historyPending = false;
    startup.pinnedPending = false;
    startup.settled.resolve(undefined);
  } });
  try {
    await activateExtension(context, startup);
  } finally {
    startup.settled.resolve(undefined);
  }
}

async function activateExtension(context: vscode.ExtensionContext, startup: ViewStartupLifecycle): Promise<void> {
  const config = getConfig();
  const cancelHistoryStartup = (): void => { startup.historyPending = false; };
  const cancelPinnedStartup = (): void => { startup.pinnedPending = false; };
  const HISTORY_FILTER_KEY = "codexHistoryViewer.historyFilter.v1";
  const HISTORY_VIEW_MODE_KEY = "codexHistoryViewer.historyViewMode.v1";
  const HISTORY_SORT_ORDER_KEY = "codexHistoryViewer.historySortOrder.v1";
  const HISTORY_PROJECT_FILTER_KEY = "codexHistoryViewer.historyProjectFilter.v1";
  const HISTORY_PROJECT_GROUPED_KEY = "codexHistoryViewer.historyProjectGrouped.v1";
  const HISTORY_PROJECT_DISPLAY_KEY = "codexHistoryViewer.historyProjectDisplay.v1";
  const HISTORY_PROJECT_SCOPE_KEY = "codexHistoryViewer.historyProjectScope.v1";
  const HISTORY_SOURCE_FILTER_KEY = "codexHistoryViewer.historySourceFilter.v1";
  const HISTORY_TAG_FILTER_KEY = "codexHistoryViewer.historyTagFilter.v1";
  const PINNED_FILTER_KEY = "codexHistoryViewer.pinnedFilter.v1";
  const PINNED_SOURCE_FILTER_KEY = "codexHistoryViewer.pinnedSourceFilter.v1";
  const PINNED_PROJECT_FILTER_KEY = "codexHistoryViewer.pinnedProjectFilter.v1";
  const PINNED_PROJECT_GROUPED_KEY = "codexHistoryViewer.pinnedProjectGrouped.v1";
  const PINNED_PROJECT_DISPLAY_KEY = "codexHistoryViewer.pinnedProjectDisplay.v1";
  const PINNED_PROJECT_SCOPE_KEY = "codexHistoryViewer.pinnedProjectScope.v1";
  const PINNED_ARCHIVE_LOCATION_FILTER_KEY = "codexHistoryViewer.pinnedArchiveLocationFilter.v1";
  const PINNED_DISPLAY_TARGET_PREFERENCE_KEY = "codexHistoryViewer.pinnedDisplayTargetPreference.v1";
  const PINNED_SORT_MODE_KEY = "codexHistoryViewer.pinnedSortMode.v1";
  const PINNED_TAG_FILTER_KEY = "codexHistoryViewer.pinnedTagFilter.v1";
  const LAST_SEARCH_REQUEST_KEY = "codexHistoryViewer.lastSearchRequest.v1";
  const ARCHIVE_LOCATION_FILTER_KEY = "codexHistoryViewer.archiveLocationFilter.v1";
  const HISTORY_DISPLAY_TARGET_PREFERENCE_KEY = "codexHistoryViewer.historyDisplayTargetPreference.v1";
  const LEGACY_SHOW_ARCHIVED_SESSIONS_KEY = "codexHistoryViewer.showArchivedSessions.v1";
  const SEARCH_DEFAULT_ROLES_CONFIG = "search.defaultRoles";
  const logger = new OutputChannelLogger();
  context.subscriptions.push(logger);
  const commitWorkspaceStateTransaction = async (
    writes: readonly { key: string; value: unknown }[],
  ): Promise<void> => {
    try {
      await updateMementoTransaction(context.workspaceState, writes);
    } catch (error) {
      if (error instanceof MementoTransactionError && error.rollbackFailed) {
        await vscode.window.showErrorMessage(t("history.filterState.rollbackFailed"));
      }
      throw error;
    }
  };
  let archiveLocationFilter: ArchiveLocationFilter = sanitizeArchiveLocationFilter(
    context.workspaceState.get(ARCHIVE_LOCATION_FILTER_KEY),
    context.workspaceState.get(LEGACY_SHOW_ARCHIVED_SESSIONS_KEY),
  );
  let historyDisplayTarget: HistoryDisplayTarget = historyDisplayTargetFromArchiveLocation(archiveLocationFilter);
  const pinnedArchiveLocationRaw = context.workspaceState.get(PINNED_ARCHIVE_LOCATION_FILTER_KEY);
  const pinnedArchiveLocationFilter = sanitizeArchiveLocationFilter(
    pinnedArchiveLocationRaw === undefined ? archiveLocationFilter : pinnedArchiveLocationRaw,
  );
  const pinnedDisplayTargetPreferenceRaw = context.workspaceState.get<unknown>(PINNED_DISPLAY_TARGET_PREFERENCE_KEY);
  let pinnedDisplayTarget: HistoryDisplayTarget = isHistoryDisplayTarget(pinnedDisplayTargetPreferenceRaw)
    ? pinnedDisplayTargetPreferenceRaw
    : historyDisplayTargetFromArchiveLocation(pinnedArchiveLocationFilter);
  if (pinnedArchiveLocationRaw === undefined || !isHistoryDisplayTarget(pinnedDisplayTargetPreferenceRaw)) {
    try {
      await commitWorkspaceStateTransaction([
        ...(pinnedArchiveLocationRaw === undefined
          ? [{ key: PINNED_ARCHIVE_LOCATION_FILTER_KEY, value: pinnedArchiveLocationFilter }]
          : []),
        ...(!isHistoryDisplayTarget(pinnedDisplayTargetPreferenceRaw)
          ? [{ key: PINNED_DISPLAY_TARGET_PREFERENCE_KEY, value: pinnedDisplayTarget }]
          : []),
      ]);
    } catch (error) {
      logger.debug(`pinned.displayTarget.migration failed error=${sanitizeDebugError(error)}`);
    }
  }
  const pinnedSortModeRaw = context.workspaceState.get(PINNED_SORT_MODE_KEY);
  let pinnedSortMode: PinnedSortMode = sanitizePinnedSortMode(pinnedSortModeRaw, config.historyDateBasis);
  if (isLegacyPinnedSortModeValue(pinnedSortModeRaw)) {
    try {
      await context.workspaceState.update(PINNED_SORT_MODE_KEY, pinnedSortMode);
    } catch (error) {
      logger.debug(`pinned.sortMode.migration failed error=${sanitizeDebugError(error)}`);
    }
  }

  const updateUiLanguageContext = (): void => {
    // Keep the UI language context up to date for menu visibility switching.
    // The value is fixed to "ja"/"en" because package.json `when` clauses depend on it.
    const lang = resolveUiLanguage();
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.uiLang", lang);
  };
  updateUiLanguageContext();
  void vscode.commands.executeCommand(
    "setContext",
    "codexHistoryViewer.sessionAnalysisFeaturesEnabled",
    SESSION_ANALYSIS_FEATURES_ENABLED,
  );
  const updateHandoffMenuContext = (): void => {
    const latestConfig = getConfig();
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.handoffEnabled", latestConfig.handoffEnabled);
    void vscode.commands.executeCommand(
      "setContext",
      "codexHistoryViewer.codexToClaudeHandoffEnabled",
      latestConfig.handoffEnabled && latestConfig.enableCodexSource && latestConfig.enableClaudeSource,
    );
  };
  updateHandoffMenuContext();
  const updateArchivedSessionsContext = (): void => {
    const latestConfig = getConfig();
    const effectiveDisplayTarget = resolveEffectiveHistoryDisplayTarget(
      historyDisplayTarget,
      historySourceFilter,
      latestConfig.enableCodexArchivedSessions,
    );
    const effectiveArchiveLocation = archiveLocationFromHistoryDisplayTarget(effectiveDisplayTarget);
    const showArchivedSessions = effectiveArchiveLocation !== "activeOnly";
    void vscode.commands.executeCommand(
      "setContext",
      "codexHistoryViewer.codexArchivedSessionsEnabled",
      latestConfig.enableCodexArchivedSessions,
    );
    void vscode.commands.executeCommand(
      "setContext",
      "codexHistoryViewer.codexSourceConfigured",
      latestConfig.enableCodexSource,
    );
    void vscode.commands.executeCommand(
      "setContext",
      "codexHistoryViewer.archiveLocationFilter",
      effectiveArchiveLocation,
    );
    void vscode.commands.executeCommand(
      "setContext",
      "codexHistoryViewer.showArchivedSessions",
      showArchivedSessions,
    );
    void vscode.commands.executeCommand(
      "setContext",
      "codexHistoryViewer.archivedOnly",
      effectiveArchiveLocation === "archivedOnly",
    );
    void vscode.commands.executeCommand(
      "setContext",
      "codexHistoryViewer.historyDisplayTarget",
      effectiveDisplayTarget,
    );
    void vscode.commands.executeCommand(
      "setContext",
      "codexHistoryViewer.pinnedArchiveLocationFilter",
      archiveLocationFromHistoryDisplayTarget(resolveEffectiveHistoryDisplayTarget(
        pinnedDisplayTarget,
        pinnedSourceFilter,
        latestConfig.enableCodexArchivedSessions,
      )),
    );
    void vscode.commands.executeCommand(
      "setContext",
      "codexHistoryViewer.pinnedDisplayTarget",
      resolveEffectiveHistoryDisplayTarget(
        pinnedDisplayTarget,
        pinnedSourceFilter,
        latestConfig.enableCodexArchivedSessions,
      ),
    );
  };
  const metadataMutationCoordinator = new SessionMetadataMutationCoordinator();
  type PendingSessionMove = { readonly oldFsPath: string; readonly newFsPath: string; readonly identityKey: string };
  const pendingSessionMoves = new Map<string, PendingSessionMove>();
  const isPendingSessionMove = (fsPath: string): boolean => pendingSessionMoves.has(normalizeCacheKey(fsPath));
  const globalState = new PinStateMemento(context.globalState, () => logger.debug("Could not repair session metadata in VS Code storage."));
  const pinStore = new PinStore(globalState, metadataMutationCoordinator);
  const bookmarkStore = new BookmarkStore(globalState, metadataMutationCoordinator);
  const nativeBookmarkDirectory = resolveClaudeNativeBookmarkDirectory(context.globalStorageUri);
  const annotationStore = new SessionAnnotationStore(globalState, metadataMutationCoordinator);
  const hiddenSessionStore = new HiddenSessionStore(globalState, metadataMutationCoordinator);
  const titleOverrideStore = new SessionTitleOverrideStore(globalState, metadataMutationCoordinator,
    () => globalState.hasConfirmedVersion(TITLE_OVERRIDE_KEY));
  const projectAliasStore = new ProjectAliasStore(globalState);
  const projectAssociationStore = new ProjectAssociationStore(globalState);
  const searchPresetStore = new SearchPresetStore(globalState);
  const searchHistoryStore = new SearchHistoryStore(context.workspaceState);
  void searchHistoryStore.discardLegacyHistory().catch((error) => {
    logger.debug(`searchHistory legacy discard failed error=${sanitizeDebugError(error)}`);
  });
  const chatOpenPositionStore = new ChatOpenPositionStore(globalState, metadataMutationCoordinator);
  const rolloutMetadataInheritance = new CodexRolloutMetadataInheritance(
    globalState, annotationStore, bookmarkStore, chatOpenPositionStore, metadataMutationCoordinator, logger,
  );
  let rolloutInheritanceFailureShown = false;
  let sessionReferenceReconciliationPending = false;
  const resumeMethodStore = new ResumeMethodStore(globalState);
  const mermaidPreferenceStore = new MermaidPreferenceStore(globalState);
  const sessionReferenceRelocator = new SessionReferenceRelocator(
    annotationStore,
    bookmarkStore,
    chatOpenPositionStore,
    hiddenSessionStore,
    logger,
    metadataMutationCoordinator,
  );
  // Keep the selected cache backend for this Extension Host's lifetime.
  const sqliteCache = new SqliteCacheStore(context.globalStorageUri, { enabled: config.enableSqliteCache === true });
  context.subscriptions.push(antigravityReader);
  context.subscriptions.push(sqliteCache);
  const historyService = new HistoryService(context.globalStorageUri, config, titleOverrideStore, logger, sqliteCache);
  const antigravityResumeService = new AntigravityResumeService(historyService);
  context.subscriptions.push(antigravityResumeService);
  const cliResumeProbeScheduler = new CliResumeProbeScheduler();
  let historyRefreshQueue: Promise<void> = Promise.resolve();
  const initialAuthoritativeHistoryRefreshSettled = createDeferred<void>();
  let authoritativeHistoryIndexConfig: CodexHistoryViewerConfig | null = null;
  let authoritativeHistoryInventoryGeneration: number | null = null;
  const markAuthoritativeHistoryIndex = (candidateConfig: CodexHistoryViewerConfig): void => {
    if (!historyService.isCurrentIndexForConfig(candidateConfig)) return;
    authoritativeHistoryIndexConfig = Object.freeze({ ...candidateConfig });
    authoritativeHistoryInventoryGeneration = historyService.getIndexInventoryGeneration();
  };
  const codexAgentRuns = new CodexAgentRunsService(historyService, logger);
  const sessionIconResolver = new SessionIconResolver(context.extensionUri);
  const sessionAnalysisIndex = new SessionAnalysisIndexService(context.globalStorageUri, logger, sqliteCache);
  const claudeBranchNavigation = new ClaudeBranchNavigationService(
    historyService,
    sessionAnalysisIndex,
    bookmarkStore,
    annotationStore,
  );
  const codexForkNavigation = new CodexForkNavigationService(historyService, {
    getPresentationState: (session, branchStart) => {
      const annotation = annotationStore.get(session.fsPath);
      const isBookmarked = bookmarkStore.getAll().some(
        (entry) =>
          entry.sessionCacheKey === session.cacheKey &&
          entry.kind === "message" &&
          entry.messageIndex === branchStart.chatMessageIndex,
      );
      return {
        isBookmarked,
        hasTags: Boolean(annotation?.tags.length),
        hasNote: Boolean(annotation?.note),
      };
    },
  });
  const searchIndexService = new SearchIndexService(context.globalStorageUri, logger, sqliteCache);
  const transcriptProvider = new TranscriptContentProvider(historyService, annotationStore, projectAssociationStore);
  const chatPanels = new ChatPanelManager(
    context.extensionUri,
    historyService,
    annotationStore,
    pinStore,
    projectAssociationStore,
    bookmarkStore,
    chatOpenPositionStore,
    searchHistoryStore,
    claudeBranchNavigation,
    codexForkNavigation,
    codexAgentRuns,
    sessionIconResolver,
    resumeMethodStore,
    mermaidPreferenceStore,
    async () => {
      await vscode.commands.executeCommand("codexHistoryViewer.refresh");
    },
    logger,
    initialAuthoritativeHistoryRefreshSettled.promise,
    nativeBookmarkDirectory
      ? new ClaudeNativeBookmarkReader(nativeBookmarkDirectory)
      : undefined,
    antigravityResumeService,
    isPendingSessionMove,
  );
  const fileChangeHistoryService = new FileChangeHistoryService(projectAssociationStore);
  const fileChangeHistoryPanels = new FileChangeHistoryPanelManager(
    context.extensionUri,
    historyService,
    searchIndexService,
    fileChangeHistoryService,
    projectAssociationStore,
    chatPanels,
    bookmarkStore,
    searchHistoryStore,
    logger,
    initialAuthoritativeHistoryRefreshSettled.promise,
    isPendingSessionMove,
  );
  const settingsPanel = new SettingsPanelManager(context, sqliteCache);
  chatPanels.setSearchHistoryPeerRefresh(() => fileChangeHistoryPanels.refreshSearchHistoryCandidates());
  chatPanels.registerMessageFoldCommands(context.subscriptions);
  if (config.webviewRestoreAfterReload) {
    chatPanels.registerSerializer(context.subscriptions);
    fileChangeHistoryPanels.registerSerializer(context.subscriptions);
    settingsPanel.registerSerializer(context.subscriptions);
  }
  context.subscriptions.push(
    pinStore,
    bookmarkStore,
    annotationStore,
    hiddenSessionStore,
    resumeMethodStore,
    cliResumeProbeScheduler,
    chatPanels,
    fileChangeHistoryPanels,
    settingsPanel,
  );
  context.subscriptions.push(
    vscode.workspace.onDidGrantWorkspaceTrust(() => {
      chatPanels.refreshResumePresentation();
    }),
  );
  let storageStats: StorageStats = {
    globalStorageBytes: 0,
    trashFileCount: 0,
    trashBytes: 0,
    handoffCount: 0,
    handoffBytes: 0,
  };
  let storageStatsRequest = 0;
  const refreshStorageStats = async (): Promise<StorageStats> => {
    const request = ++storageStatsRequest;
    const snapshot = await collectStorageStats(context.globalStorageUri);
    if (request === storageStatsRequest) storageStats = snapshot;
    return snapshot;
  };
  let lastSearchRequest: SearchRequest | null = sanitizeSearchRequest(context.workspaceState.get(LAST_SEARCH_REQUEST_KEY));
  let lastPublishedSearch: { queryInput: string; scope: HistoryFilterStateV3 } | undefined;
  const searchExecution = new SearchExecutionCoordinator();
  const getConfiguredDefaultSearchRoles = (): IndexedSearchRole[] => {
    const raw = vscode.workspace.getConfiguration("codexHistoryViewer").get<unknown>(SEARCH_DEFAULT_ROLES_CONFIG);
    return sanitizeIndexedSearchRoles(raw);
  };
  const persistLastSearchRequest = async (value: SearchRequest | null): Promise<void> => {
    // Persist the latest criteria so the search pane can rerun searches on refresh.
    lastSearchRequest = value;
    await context.workspaceState.update(LAST_SEARCH_REQUEST_KEY, value);
  };
  const undoService = new UndoService((canUndo) => {
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.canUndo", canUndo);
  });
  const relocateSessionReferences = (oldFsPath: string, newFsPath: string, movedIdentityKey?: string) => {
    const oldKey = normalizeCacheKey(oldFsPath), newKey = normalizeCacheKey(newFsPath);
    if (movedIdentityKey && oldKey !== newKey) {
      // The old tree row may remain visible until the next complete history refresh.
      for (const [key, move] of pendingSessionMoves) {
        if (move.identityKey === movedIdentityKey && normalizeCacheKey(move.newFsPath) === oldKey) {
          pendingSessionMoves.set(key, { ...move, newFsPath });
        }
      }
      pendingSessionMoves.set(oldKey, { oldFsPath, newFsPath, identityKey: movedIdentityKey });
    }
    return metadataMutationCoordinator.runExclusive(async () => {
      const knownMove = pendingSessionMoves.get(oldKey);
      if (oldKey === newKey || (!movedIdentityKey && knownMove && normalizeCacheKey(knownMove.newFsPath) === newKey)) {
        // Pin reconciliation can observe an official move that already rebased the Undo snapshots.
        return sessionReferenceRelocator.relocate(oldFsPath, newFsPath);
      }
      const source = annotationStore.get(oldFsPath);
      const destination = annotationStore.get(newFsPath);
      const result = await sessionReferenceRelocator.relocate(oldFsPath, newFsPath);
      undoService.relocateMetadataRestorePath(oldFsPath, newFsPath, { source, destination, failed: !!source && !result.annotations });
      return result;
    });
  };
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.canUndo", false);
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.hasSearchResults", false);
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.historyTagFiltered", false);
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.historyViewMode", "date");
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.historySortOrder", "createdDesc");
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.historyProjectDisplay", "list");
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.historyProjectScope", "all");
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedProjectDisplay", "list");
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedProjectScope", "all");
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedSortMode", pinnedSortMode);
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedSourceFilter", "all");
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedSourceFiltered", false);
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedSourceSwitchable", true);
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedFiltered", false);
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedTagFiltered", false);
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.sourceCodexEnabled", true);
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.sourceClaudeEnabled", true);
  void vscode.commands.executeCommand("setContext", "codexHistoryViewer.historySourceSwitchable", true);
  const historyViewModeRaw = context.workspaceState.get<unknown>(HISTORY_VIEW_MODE_KEY);
  let historyViewMode: HistoryViewMode = normalizeHistoryViewMode(historyViewModeRaw);
  const historySortOrderRaw = context.workspaceState.get(HISTORY_SORT_ORDER_KEY);
  let historySortOrderExplicit = isHistorySortOrderValue(historySortOrderRaw);
  let historySortOrder: HistorySortOrder = sanitizeHistorySortOrder(historySortOrderRaw, config.historyDateBasis);
  let historyFilter: DateScope = sanitizeDateScope(context.workspaceState.get(HISTORY_FILTER_KEY));
  let historyProjectCwd: string | null = sanitizeProjectCwd(context.workspaceState.get(HISTORY_PROJECT_FILTER_KEY));
  const historyProjectDisplayRaw = context.workspaceState.get(HISTORY_PROJECT_DISPLAY_KEY);
  const historyProjectScopeRaw = context.workspaceState.get(HISTORY_PROJECT_SCOPE_KEY);
  const historyLegacyGroupedRaw = context.workspaceState.get(HISTORY_PROJECT_GROUPED_KEY);
  let historyProjectDisplay: ProjectDisplayMode = sanitizeProjectDisplayMode(
    historyProjectDisplayRaw,
    historyLegacyGroupedRaw,
  );
  let historyProjectScope: ProjectScopeMode = sanitizeProjectScopeMode(historyProjectScopeRaw);
  const shouldClearHistoryProjectFilterForMigration =
    historyProjectDisplayRaw === undefined && sanitizeProjectGrouped(historyLegacyGroupedRaw) && historyProjectCwd !== null;
  if (shouldClearHistoryProjectFilterForMigration) historyProjectCwd = null;
  let historySourceFilter: SessionSourceFilter = resolveConstrainedHistorySourceFilter(
    sanitizeHistorySourceFilter(context.workspaceState.get(HISTORY_SOURCE_FILTER_KEY)),
    config,
  );
  let historyTagFilter: string[] = sanitizeTagFilter(context.workspaceState.get(HISTORY_TAG_FILTER_KEY));
  let historyCompressionFilter: HistoryCompressionFilter = "all";
  let hideCodexMetadataOnly = false;
  let pinnedFilter: DateScope = sanitizeDateScope(context.workspaceState.get(PINNED_FILTER_KEY));
  const pinnedSourceFilterRaw = context.workspaceState.get(PINNED_SOURCE_FILTER_KEY);
  let pinnedSourceFilter: SessionSourceFilter = resolveConstrainedHistorySourceFilter(
    sanitizeHistorySourceFilter(pinnedSourceFilterRaw === undefined ? historySourceFilter : pinnedSourceFilterRaw),
    config,
  );
  if (pinnedSourceFilterRaw === undefined) {
    try {
      await context.workspaceState.update(PINNED_SOURCE_FILTER_KEY, pinnedSourceFilter);
    } catch (error) {
      logger.debug(`pinned.sourceFilter.migration failed error=${sanitizeDebugError(error)}`);
    }
  }
  let pinnedTagFilter: string[] = sanitizeTagFilter(context.workspaceState.get(PINNED_TAG_FILTER_KEY));
  let pinnedProjectCwd: string | null = sanitizeProjectCwd(context.workspaceState.get(PINNED_PROJECT_FILTER_KEY));
  const pinnedProjectDisplayRaw = context.workspaceState.get(PINNED_PROJECT_DISPLAY_KEY);
  const pinnedProjectScopeRaw = context.workspaceState.get(PINNED_PROJECT_SCOPE_KEY);
  const pinnedLegacyGroupedRaw = context.workspaceState.get(PINNED_PROJECT_GROUPED_KEY);
  let pinnedProjectDisplay: ProjectDisplayMode = sanitizeProjectDisplayMode(
    pinnedProjectDisplayRaw,
    pinnedLegacyGroupedRaw,
  );
  let pinnedProjectScope: ProjectScopeMode = sanitizeProjectScopeMode(pinnedProjectScopeRaw);
  const shouldClearPinnedProjectFilterForMigration =
    pinnedProjectDisplayRaw === undefined && sanitizeProjectGrouped(pinnedLegacyGroupedRaw) && pinnedProjectCwd !== null;
  if (shouldClearPinnedProjectFilterForMigration) pinnedProjectCwd = null;
  const resolveHistoryProjectGroupKey = (cwd: string): string | null =>
    projectAssociationStore.getGroupCanonicalProjectKey(cwd) ?? normalizeProjectKey(cwd);
  const historyFilterStateV3Raw = context.workspaceState.get<unknown>(HISTORY_FILTER_STATE_V3_KEY);
  const historyFilterStateV2Raw = context.workspaceState.get<unknown>(HISTORY_FILTER_STATE_V2_KEY);
  // Only an absent key is a fresh workspace; explicit null is corrupt saved data.
  const historyFilterStateRaw = historyFilterStateV3Raw === undefined ? historyFilterStateV2Raw : historyFilterStateV3Raw;
  const displayTargetPreferenceRaw = context.workspaceState.get<unknown>(HISTORY_DISPLAY_TARGET_PREFERENCE_KEY);
  let historyFilterStateCorrupt = false;
  let historyFilterStateToPersist: HistoryFilterStateV3 | null = null;
  let historyDisplayTargetPreferenceToPersist = false;
  let historyProjectSelection: ProjectSelection;
  if (historyFilterStateRaw === undefined) {
    const legacyScopeCwd = historyProjectScope === "currentGroup"
      ? resolveCurrentWorkspaceFolder()?.uri.fsPath ?? null
      : null;
    const migratedProjects = projectSelectionFromCwds(
      historyProjectCwd,
      legacyScopeCwd,
      resolveHistoryProjectGroupKey,
    );
    const restoredProjectState = restoreHistoryProjectScopeState(
      historyProjectScope,
      migratedProjects,
      resolveCurrentHistoryProjectSelection(migratedProjects),
    );
    historyProjectSelection = restoredProjectState.projects;
    if (historyProjectScope !== restoredProjectState.scope) {
      historyProjectScope = restoredProjectState.scope;
    }
    historyProjectCwd = getSingleProjectSelectionCwd(historyProjectSelection);
    historyDisplayTarget = historyDisplayTargetFromArchiveLocation(archiveLocationFilter);
    const migrated = createHistoryFilterStateV3({
      date: historyFilter,
      projects: historyProjectSelection,
      source: historySourceFilter,
      tags: historyTagFilter,
      compression: historyCompressionFilter,
      displayTarget: resolveEffectiveHistoryDisplayTarget(
        historyDisplayTarget,
        historySourceFilter,
        config.enableCodexArchivedSessions,
      ),
    });
    historyFilterStateToPersist = migrated;
    historyDisplayTargetPreferenceToPersist = true;
  } else {
    const parsedV3 = historyFilterStateV3Raw === undefined
      ? null
      : parseHistoryFilterStateV3(historyFilterStateV3Raw);
    const parsedV2 = historyFilterStateV3Raw === undefined
      ? parseHistoryFilterStateV2(historyFilterStateV2Raw)
      : null;
    const parsed = parsedV3 ?? (parsedV2
      ? createHistoryFilterStateV3({
          date: parsedV2.date,
          projects: parsedV2.projects,
          source: parsedV2.source,
          tags: parsedV2.tags,
          displayTarget: migrateHistoryDisplayTargetPreferenceFromV2(parsedV2, archiveLocationFilter),
        })
      : null);
    if (!parsed) {
      historyFilterStateCorrupt = true;
      historyFilter = { kind: "all" };
      historyProjectSelection = { kind: "none" };
      historyProjectCwd = null;
      historyProjectScope = "all";
      historySourceFilter = resolveConstrainedHistorySourceFilter("all", config);
      historyTagFilter = [];
      historyDisplayTarget = "activeVisible";
      archiveLocationFilter = "activeOnly";
    } else {
      historyFilter = parsed.date;
      const reconciledProjects = reconcileProjectSelection(parsed.projects, resolveHistoryProjectGroupKey);
      const restoredProjectState = restoreHistoryProjectScopeState(
        historyProjectScope,
        reconciledProjects,
        resolveCurrentHistoryProjectSelection(reconciledProjects),
      );
      historyProjectSelection = restoredProjectState.projects;
      historyProjectCwd = getSingleProjectSelectionCwd(historyProjectSelection);
      if (historyProjectScope !== restoredProjectState.scope) {
        historyProjectScope = restoredProjectState.scope;
      }
      historySourceFilter = resolveConstrainedHistorySourceFilter(parsed.source, config);
      historyTagFilter = parsed.tags;
      historyCompressionFilter = parsed.compression ?? "all";
      hideCodexMetadataOnly = parsed.hideCodexMetadataOnly === true;
      historyDisplayTarget = isHistoryDisplayTarget(displayTargetPreferenceRaw)
        ? displayTargetPreferenceRaw
        : parsed.displayTarget;
      const effectiveDisplayTarget = resolveEffectiveHistoryDisplayTarget(
        historyDisplayTarget,
        historySourceFilter,
        config.enableCodexArchivedSessions,
      );
      archiveLocationFilter = archiveLocationFromHistoryDisplayTarget(historyDisplayTarget);
      if (!isHistoryDisplayTarget(displayTargetPreferenceRaw) || parsedV2 !== null) {
        historyDisplayTargetPreferenceToPersist = true;
      }
      if (
        !isSameProjectSelection(historyProjectSelection, parsed.projects) ||
        historySourceFilter !== parsed.source ||
        effectiveDisplayTarget !== parsed.displayTarget ||
        parsedV2 !== null
      ) {
        historyFilterStateToPersist = createHistoryFilterStateV3({
          date: historyFilter,
          projects: historyProjectSelection,
          source: historySourceFilter,
          tags: historyTagFilter,
          compression: historyCompressionFilter,
          hideCodexMetadataOnly,
          displayTarget: effectiveDisplayTarget,
        });
      }
    }
  }
  const shouldPersistArchiveLocation =
    historySourceFilter !== "claude" &&
    sanitizeArchiveLocationFilter(
      context.workspaceState.get(ARCHIVE_LOCATION_FILTER_KEY),
      context.workspaceState.get(LEGACY_SHOW_ARCHIVED_SESSIONS_KEY),
    ) !== archiveLocationFilter;
  // Defer migrations and defaults until the initial index can resolve currentGroup.
  updateArchivedSessionsContext();
  if (historyFilterStateCorrupt) {
    void vscode.window.showWarningMessage(t("history.filterState.invalid"));
  }
  const pinnedProvider = new PinnedTreeDataProvider(
    historyService,
    pinStore,
    annotationStore,
    hiddenSessionStore,
    projectAliasStore,
    projectAssociationStore,
    pinnedFilter,
    pinnedSourceFilter,
    pinnedTagFilter,
    resolveEffectiveHistoryDisplayTarget(
      pinnedDisplayTarget,
      pinnedSourceFilter,
      config.enableCodexArchivedSessions,
    ),
    pinnedProjectCwd,
    resolveProjectScopeCwd(pinnedProjectScope),
    pinnedProjectDisplay === "project",
    pinnedSortMode,
    codexAgentRuns,
    sessionIconResolver,
  );
  const historyProvider = new HistoryTreeDataProvider(
    historyService,
    pinStore,
    annotationStore,
    hiddenSessionStore,
    projectAliasStore,
    projectAssociationStore,
    historyViewMode,
    historySortOrder,
    historyFilter,
    null,
    null,
    historyProjectDisplay === "project",
    historySourceFilter,
    historyTagFilter,
    resolveEffectiveHistoryDisplayTarget(
      historyDisplayTarget,
      historySourceFilter,
      config.enableCodexArchivedSessions,
    ),
    codexAgentRuns,
    sessionIconResolver,
    historyProjectSelection,
  );
  historyProvider.setHideCodexMetadataOnly(hideCodexMetadataOnly);
  const searchProvider = new SearchTreeDataProvider(
    pinStore,
    annotationStore,
    projectAliasStore,
    projectAssociationStore,
    codexAgentRuns,
    sessionIconResolver,
    hiddenSessionStore,
  );
  const historyInsightsPanels = new HistoryInsightsPanelManager(
    context.extensionUri,
    historyService,
    sessionAnalysisIndex,
    fileChangeHistoryPanels,
    projectAssociationStore,
    annotationStore,
    {
      waitForCurrentHistoryIndex: async (isRequestCurrent, requireAuthoritative, requiredSources) => {
        if (!requireAuthoritative) {
          const snapshot = await waitForCurrentHistorySearchIndex({
            refreshState: Object.freeze({ queue: historyRefreshQueue }),
            config: Object.freeze({ ...getConfig() }),
            historyService,
            isRequestCurrent,
          });
          if (!snapshot) return null;
          return Object.freeze({
            config: snapshot.config,
            sessions: snapshot.sessions,
            historySources: Object.freeze(Array.from(
              snapshot.index.historySources ?? snapshot.sessions,
            )),
          });
        }
        await initialAuthoritativeHistoryRefreshSettled.promise;
        if (!isRequestCurrent()) return null;
        const refreshState = Object.freeze({ queue: historyRefreshQueue });
        const currentConfig = Object.freeze({ ...getConfig() });
        await refreshState.queue;
        if (!isRequestCurrent() || !historyService.isCurrentIndexForConfig(currentConfig)) return null;
        if (requiredSources) {
          const index = historyService.getIndex();
          if (!requiredSources.every(source => isSourceInventoryComplete(index.sourceInventoryStates, source, currentConfig))) return null;
          return Object.freeze({ config: currentConfig, sessions: Object.freeze(Array.from(index.sessions)), historySources: Object.freeze(Array.from(index.historySources ?? index.sessions)) });
        }
        const authoritativeConfig = authoritativeHistoryIndexConfig;
        const authoritativeInventoryGeneration = authoritativeHistoryInventoryGeneration;
        const currentInventoryGeneration = historyService.getIndexInventoryGeneration();
        if (
          !authoritativeConfig ||
          authoritativeInventoryGeneration === null ||
          authoritativeInventoryGeneration !== currentInventoryGeneration ||
          !historyService.isCurrentIndexForConfig(authoritativeConfig) ||
          !historyService.isCurrentIndexForConfig(currentConfig)
        ) {
          return null;
        }
        const index = historyService.getIndex();
        return Object.freeze({
          config: currentConfig,
          sessions: Object.freeze(Array.from(index.sessions)),
          historySources: Object.freeze(Array.from(index.historySources ?? index.sessions)),
        });
      },
      getCurrentSnapshot: () =>
        historyProvider.createInsightsSnapshot(getDateTimeSettingsKey(resolveDateTimeSettings())),
      prepareFilters: async (snapshot, filters) => {
        const config = getConfig();
        const nextDisplayTarget = resolveHistoryInsightsDisplayTarget(filters, config.enableCodexArchivedSessions);
        if (!nextDisplayTarget) return null;
        const nextTags = sanitizeTagFilter(filters.tags);
        // Preserve the opened snapshot's scope even if History filters changed afterwards.
        const transition = buildHistoryInsightsFilterTransition({
          ...filters, tags: nextTags, compression: snapshot.descriptor.compression ?? "all",
        }, nextDisplayTarget);
        const condition = transition.condition;
        const historyState = transition.historyState;
        const nextSnapshot = historyProvider.createInsightsSnapshot(
          getDateTimeSettingsKey(resolveDateTimeSettings()),
          condition,
        );
        return {
          snapshot: nextSnapshot,
          ...(historyState
            ? {
                commitHistory: async (): Promise<void> => {
                  await applyHistoryFilterState(historyState, {
                    persist: true,
                    rerunSearch: true,
                    projectScopePolicy: "explicitSelection",
                  });
                },
              }
            : {}),
        };
      },
      getProjectDisplayName: (projectCwd) => {
        const displayCwd = projectAssociationStore.getDisplayCwd(projectCwd) ?? projectCwd;
        return projectAliasStore.getAliasByCwd(displayCwd) ?? buildProjectLabel(displayCwd);
      },
      getCurrentProjectCwd: () => resolveCurrentWorkspaceFolder()?.uri.fsPath ?? null,
      showDayInHistory: async (snapshot, ymd) => {
        await applyHistoryFilterState({
          compression: snapshot.descriptor.compression ?? "all",
          date: { kind: "day", ymd },
          projects: snapshot.descriptor.projects,
          source: snapshot.descriptor.source,
          tags: snapshot.descriptor.tags,
          displayTarget: snapshot.descriptor.displayTarget,
        }, { persist: true, rerunSearch: false, projectScopePolicy: "explicitSelection" });
        await vscode.commands.executeCommand("codexHistoryViewer.historyView.focus");
      },
      showProjectInHistory: async (snapshot, projectKey) => {
        const projectCwd = resolveInsightsProjectCwd(snapshot, projectKey, historyService.getIndex().sessions);
        if (!projectCwd) return;
        await applyHistoryFilterState({
          compression: snapshot.descriptor.compression ?? "all",
          date: snapshot.descriptor.date,
          projects: projectSelectionFromCwds(projectCwd, null, resolveHistoryProjectGroupKey),
          source: snapshot.descriptor.source,
          tags: snapshot.descriptor.tags,
          displayTarget: snapshot.descriptor.displayTarget,
        }, { persist: true, rerunSearch: false, projectScopePolicy: "explicitSelection" });
        await vscode.commands.executeCommand("codexHistoryViewer.historyView.focus");
      },
      searchProject: async (snapshot, projectKey) => {
        const projectCwd = resolveInsightsProjectCwd(snapshot, projectKey, historyService.getIndex().sessions);
        if (!projectCwd) return;
        await applyHistoryFilterState({
          compression: snapshot.descriptor.compression ?? "all",
          date: snapshot.descriptor.date,
          projects: projectSelectionFromCwds(projectCwd, null, resolveHistoryProjectGroupKey),
          source: snapshot.descriptor.source,
          tags: snapshot.descriptor.tags,
          displayTarget: snapshot.descriptor.displayTarget,
        }, { persist: true, rerunSearch: false, projectScopePolicy: "explicitSelection" });
        await rerunVisibleSearch();
        await vscode.commands.executeCommand("codexHistoryViewer.searchView.focus");
      },
      openSession: async (session) => {
        await chatPanels.openSessionPreferExisting(session, {
          fallbackKind: "session",
          promoteReusable: true,
        });
      },
    },
    context.workspaceState,
    logger,
  );
  if (config.webviewRestoreAfterReload) {
    historyInsightsPanels.registerSerializer(context.subscriptions);
  }
  let lastHistoryRefreshAt: number | null = null;

  const resolveEffectiveArchiveLocationFilter = (): ArchiveLocationFilter =>
    archiveLocationFromHistoryDisplayTarget(resolveEffectiveHistoryDisplayTarget(
      historyDisplayTarget,
      historySourceFilter,
      getConfig().enableCodexArchivedSessions,
    ));

  const resolveEffectiveHistoryDisplayTargetValue = (): HistoryDisplayTarget =>
    resolveEffectiveHistoryDisplayTarget(
      historyDisplayTarget,
      historySourceFilter,
      getConfig().enableCodexArchivedSessions,
    );

  const resolveEffectivePinnedDisplayTargetValue = (): HistoryDisplayTarget =>
    resolveEffectiveHistoryDisplayTarget(
      pinnedDisplayTarget,
      pinnedSourceFilter,
      getConfig().enableCodexArchivedSessions,
    );

  const syncArchiveLocationFilterToProviders = (): void => {
    historyProvider.setDisplayTarget(resolveEffectiveHistoryDisplayTargetValue());
    historyProvider.setCompressionFilter(historyCompressionFilter);
    historyProvider.setHideCodexMetadataOnly(hideCodexMetadataOnly);
    pinnedProvider.setDisplayTarget(resolveEffectivePinnedDisplayTargetValue());
  };

  const syncProjectScopeFiltersToProviders = (): void => {
    if (!startup.pinnedPending && !resolveCurrentWorkspaceFolder() && pinnedProjectScope === "currentGroup") {
      // Serialize normalization with project commands and the startup transaction.
      void enqueuePinnedFilterTransition(async () => {
        if (startup.disposed || resolveCurrentWorkspaceFolder() || pinnedProjectScope !== "currentGroup") return;
        await commitWorkspaceStateTransaction([{ key: PINNED_PROJECT_SCOPE_KEY, value: "all" }]);
        if (startup.disposed) return;
        pinnedProjectScope = "all";
        pinnedProvider.setProjectScopeFilter(null);
        updatePinnedViewDescription();
      }).catch((error) => {
        logger.debug(`pinned.projectScope.normalize failed error=${sanitizeDebugError(error)}`);
        if (!startup.disposed) void vscode.window.showErrorMessage(t("viewOptions.failed"));
      });
    }
    historyProvider.setProjectSelection(historyProjectSelection);
    pinnedProvider.setProjectScopeFilter(resolveProjectScopeCwd(pinnedProjectScope));
  };

  const isCodexSourceEnabled = (sourceFilter: SessionSourceFilter): boolean =>
    sourceFilter === "all" || sourceFilter === "codex";

  const isClaudeSourceEnabled = (sourceFilter: SessionSourceFilter): boolean =>
    sourceFilter === "all" || sourceFilter === "claude";

  const constrainHistorySourceFilter = (sourceFilter: SessionSourceFilter): SessionSourceFilter =>
    resolveConstrainedHistorySourceFilter(sourceFilter, getConfig());

  const isHistorySourceSwitchable = (): boolean => resolveLockedHistorySource(getConfig()) === null;

  const getHistorySourceOptionsForPrompt = (): SessionSourceFilter[] => {
    const cfg = getConfig();
    const locked = resolveLockedHistorySource(cfg);
    if (locked) return [locked];
    const out: SessionSourceFilter[] = ["all"];
    if (cfg.enableCodexSource || cfg.enableCodexArchivedSessions) out.push("codex");
    if (cfg.enableClaudeSource) out.push("claude");
    if (cfg.enableAntigravitySource) out.push("antigravity");
    return out;
  };

  const buildSourceFilterSummary = (sourceFilter: SessionSourceFilter = historySourceFilter): string => {
    if (sourceFilter === "all") return "";
    const sourceLabel =
      sourceFilter === "codex" ? t("history.filter.source.codex") : sourceFilter === "antigravity" ? t("history.filter.source.antigravity") : t("history.filter.source.claude");
    return t("history.filter.sourceLabel", sourceLabel);
  };

  const buildHistoryDisplayTargetSummary = (): string => {
    const value = resolveEffectiveHistoryDisplayTargetValue();
    if (value === "activeVisible") return "";
    return t("historyDisplayTarget.summary", getHistoryDisplayTargetLabel(value));
  };

  const buildPinnedDisplayTargetSummary = (): string => {
    const value = resolveEffectivePinnedDisplayTargetValue();
    if (value === "activeVisible") return "";
    return t("historyDisplayTarget.summary", getHistoryDisplayTargetLabel(value));
  };

  const getProjectDisplayName = (projectCwd: string | null | undefined, maxPathLength = 60): string => {
    const displayCwd =
      typeof projectCwd === "string" && projectCwd.trim() && !projectAssociationStore.isEmpty()
        ? (projectAssociationStore.getDisplayCwd(projectCwd) ?? projectCwd)
        : projectCwd;
    const alias = projectAliasStore.getAliasByCwd(displayCwd);
    if (alias) return alias;
    return safeDisplayPath(String(displayCwd ?? ""), maxPathLength);
  };

  const getCanonicalProjectKey = (projectCwd: string): string | null =>
    projectAssociationStore.isEmpty()
      ? normalizeProjectKey(projectCwd)
      : (projectAssociationStore.getCanonicalProjectKey(projectCwd) ?? normalizeProjectKey(projectCwd));

  function resolveProjectScopeCwd(scope: ProjectScopeMode): string | null {
    if (scope !== "currentGroup") return null;
    const workspaceFolder = resolveCurrentWorkspaceFolder();
    if (!workspaceFolder) return null;
    const rawScopeCwd = resolveCurrentProjectFilterCwd(historyService.getIndex(), workspaceFolder.uri.fsPath);
    if (!rawScopeCwd || projectAssociationStore.isEmpty()) return rawScopeCwd;
    const canonicalKey = projectAssociationStore.getCanonicalProjectKey(rawScopeCwd);
    if (!canonicalKey) return rawScopeCwd;
    return (
      projectAssociationStore.getRepresentativeTargetCwd(canonicalKey) ??
      projectAssociationStore.getDisplayCwd(rawScopeCwd) ??
      rawScopeCwd
    );
  }

  function resolveCurrentHistoryProjectSelection(
    fallbackProjects?: ProjectSelection,
  ): ProjectSelection | null {
    const workspaceFolder = resolveCurrentWorkspaceFolder();
    if (!workspaceFolder) return null;
    const currentScopeCwd = resolveProjectScopeCwd("currentGroup");
    if (!currentScopeCwd) return null;
    const selection = projectSelectionFromCwds(currentScopeCwd, null, resolveHistoryProjectGroupKey);
    if (
      historyService.getIndex().sessions.length === 0 &&
      fallbackProjects?.kind === "groups" &&
      fallbackProjects.groups.length === 1
    ) {
      const fallbackCwd = fallbackProjects.groups[0]!.representativeCwd;
      const fallbackKey = normalizePathForPrefixMatch(fallbackCwd);
      const workspaceKey = normalizePathForPrefixMatch(workspaceFolder.uri.fsPath);
      if (
        fallbackKey &&
        workspaceKey &&
        (
          isSameOrDescendantPath(fallbackKey, workspaceKey) ||
          isSameOrDescendantPath(workspaceKey, fallbackKey)
        )
      ) {
        return fallbackProjects;
      }
    }
    return selection.kind === "groups" && selection.groups.length === 1 ? selection : null;
  }

  const resolveSearchHistoryProjectKeyFromCwd = (projectCwd: string | null | undefined): string => {
    const raw = typeof projectCwd === "string" ? projectCwd.trim() : "";
    if (!raw) return GLOBAL_SEARCH_HISTORY_PROJECT_KEY;
    return normalizeSearchHistoryProjectKey(getCanonicalProjectKey(raw) ?? normalizeProjectKey(raw));
  };

  const resolveSearchHistoryProjectKeyForSelection = (selection: ProjectSelection): string => {
    const selectedCwd = getSingleProjectSelectionCwd(selection);
    if (selectedCwd) return resolveSearchHistoryProjectKeyFromCwd(selectedCwd);
    if (selection.kind === "groups") return GLOBAL_SEARCH_HISTORY_PROJECT_KEY;
    const workspaceFolder = resolveCurrentWorkspaceFolder();
    if (workspaceFolder) return resolveSearchHistoryProjectKeyFromCwd(workspaceFolder.uri.fsPath);
    return GLOBAL_SEARCH_HISTORY_PROJECT_KEY;
  };
  const resolveSearchHistoryProjectKeyForSearch = (): string =>
    resolveSearchHistoryProjectKeyForSelection(historyProjectSelection);

  const buildHistoryViewStateSummary = (): string => {
    const parts: string[] = [];
    if (historyProjectDisplay === "project") parts.push(t("history.project.display.summary.project"));
    if (historyProjectScope === "currentGroup") parts.push(t("history.project.scope.summary.currentGroup"));
    return parts.join(" / ");
  };

  const buildHistoryFilterSummary = (includeMetadataOnlyFilter: boolean): string => {
    const parts: string[] = [];
    const dateValue = getDateScopeValue(historyFilter);
    if (dateValue) parts.push(dateValue);
    if (historyProjectScope !== "currentGroup") {
      if (historyProjectSelection.kind === "none") {
        parts.push(t("historyInsights.filterProjectsNone"));
      } else if (historyProjectSelection.kind === "groups") {
        parts.push(historyProjectSelection.groups.length === 1
          ? t("history.filter.projectLabel", getProjectDisplayName(historyProjectSelection.groups[0]!.representativeCwd, 60))
          : t("historyInsights.filterProjectGroupCount", historyProjectSelection.groups.length));
      }
    }
    const sourceSummary = buildSourceFilterSummary();
    if (sourceSummary) parts.push(sourceSummary);
    const displayTargetSummary = buildHistoryDisplayTargetSummary();
    if (displayTargetSummary) parts.push(displayTargetSummary);
    if (historyTagFilter.length > 0) parts.push(t("tree.filter.tags", historyTagFilter.map((tag) => `#${tag}`).join(", ")));
    if (historyCompressionFilter !== "all") parts.push(t(`history.filter.compression.${historyCompressionFilter}`));
    if (includeMetadataOnlyFilter && hideCodexMetadataOnly) parts.push(t("history.filter.metadataOnly"));
    return parts.join(" / ");
  };

  const resolvePinnedEntrySource = (
    fsPath: string,
    cfg: CodexHistoryViewerConfig,
  ): SessionSummary["source"] | null => {
    const session = historyService.findByFsPath(fsPath);
    if (session) return session.source;

    if (isPathInsideRoot(fsPath, cfg.sessionsRoot)) return "codex";
    if (isPathInsideRoot(fsPath, cfg.codexArchivedSessionsRoot)) return "codex";
    if (isPathInsideRoot(fsPath, cfg.claudeSessionsRoot)) return "claude";
    if ((cfg.antigravitySessionsRoots ?? []).some(root => isPathInsideRoot(fsPath, root)) && path.extname(fsPath).toLowerCase() === ".db") return "antigravity";

    const base = path.basename(fsPath).toLowerCase();
    if (base.startsWith("rollout-")) return "codex";
    if (base.endsWith(".jsonl")) return "claude";
    return null;
  };

  const isSourceEnabledInConfig = (
    source: SessionSummary["source"] | null,
    cfg: CodexHistoryViewerConfig,
  ): boolean => {
    if (source === "codex") return cfg.enableCodexSource || cfg.enableCodexArchivedSessions;
    if (source === "claude") return cfg.enableClaudeSource;
    if (source === "antigravity") return cfg.enableAntigravitySource === true;
    return false;
  };

  const isArchivedPinEntry = (pin: PinEntry, cfg: CodexHistoryViewerConfig): boolean => {
    if (pin.archiveState === "archived") return true;
    if (pin.rootKind === "codexArchivedSessions") return true;
    return isPathInsideRoot(pin.fsPath, cfg.codexArchivedSessionsRoot);
  };

  const isPinVisibleInStatus = (pin: PinEntry, cfg: CodexHistoryViewerConfig): boolean => {
    if (isArchivedPinEntry(pin, cfg) && !cfg.enableCodexArchivedSessions) return false;
    if (isCompressedSessionFile(pin.fsPath) && !cfg.enableCodexCompressedSessions) return false;
    const source = pin.source ?? resolvePinnedEntrySource(pin.fsPath, cfg);
    return isSourceEnabledInConfig(source, cfg);
  };

  const countEnabledPins = (cfg: CodexHistoryViewerConfig): { pinCount: number; missingPinCount: number } => {
    const pins = pinStore.getAll();
    let pinCount = 0;
    let missingPinCount = 0;

    for (const p of pins) {
      if (!isPinVisibleInStatus(p, cfg)) continue;
      pinCount += 1;
      const source = p.source ?? resolvePinnedEntrySource(p.fsPath, cfg), states = historyService.getIndex().sourceInventoryStates;
      if (!historyService.findByFsPath(p.fsPath) && source && isSourceInventoryComplete(states, source, cfg)
        && states[source].allowedRoots.some(root => isPathInsideRoot(p.fsPath, root))) missingPinCount += 1;
    }

    return { pinCount, missingPinCount };
  };

  const controlProvider = new ControlTreeDataProvider(context.extensionUri);
  const resolveStatusCurrentProjectCwd = (): string | null => {
    if (historyProjectCwd) return historyProjectCwd;
    const folder = resolveCurrentWorkspaceFolder();
    return folder?.uri.fsPath ?? null;
  };
  const resolveStatusCurrentSearchRoles = (): IndexedSearchRole[] => {
    // The status pane displays the currently configured default search roles.
    return getConfiguredDefaultSearchRoles();
  };
  const statusProvider = new StatusTreeDataProvider(() => {
    const cfg = getConfig();
    const sessions = historyService.getIndex().sessions;
    const codexSessionCount = sessions.filter((s) => s.source === "codex" && s.storage.archiveState === "active").length;
    const codexArchivedSessionCount = sessions.filter((s) => s.source === "codex" && s.storage.archiveState === "archived").length;
    const claudeSessionCount = sessions.filter((s) => s.source === "claude").length;
    const pinCounters = countEnabledPins(cfg);

    return {
      enableCodexSource: cfg.enableCodexSource,
      enableCodexArchivedSessions: cfg.enableCodexArchivedSessions,
      enableClaudeSource: cfg.enableClaudeSource,
      enableAntigravitySource: cfg.enableAntigravitySource,
      codexSessionCount,
      codexArchivedSessionCount,
      claudeSessionCount,
      antigravitySessionCount: sessions.filter(session => session.source === "antigravity").length,
      antigravityInventoryStatus: historyService.getIndex().sourceInventoryStates.antigravity.status,
      pinCount: pinCounters.pinCount,
      missingPinCount: pinCounters.missingPinCount,
      presetCount: searchPresetStore.getAll().length,
      totalTagCount: annotationStore.listTagStats().length,
      storageBytes: storageStats.globalStorageBytes,
      trashCount: storageStats.trashFileCount,
      handoffCount: storageStats.handoffCount,
      handoffBytes: storageStats.handoffBytes,
      searchHitCount: searchProvider.root ? searchProvider.visibleTotalHits : 0,
      currentSearchRoles: resolveStatusCurrentSearchRoles(),
      currentHistoryTagFilter: historyTagFilter,
      filterSummary: buildHistoryFilterSummary(true),
      currentProjectCwd: resolveStatusCurrentProjectCwd(),
      currentProjectLabel: getProjectDisplayName(resolveStatusCurrentProjectCwd(), 64),
      codexSessionsRoot: cfg.sessionsRoot,
      codexArchivedSessionsRoot: cfg.codexArchivedSessionsRoot,
      claudeSessionsRoot: cfg.claudeSessionsRoot,
      antigravitySessionsRoots: cfg.antigravitySessionsRoots,
      lastRefreshAt: lastHistoryRefreshAt,
      extensionVersion: getExtensionVersion(context.extension.packageJSON),
    };
  });
  // Provide a virtual document for the session transcript.
  context.subscriptions.push(
    transcriptProvider,
    vscode.workspace.registerTextDocumentContentProvider(transcriptProvider.scheme, transcriptProvider),
    vscode.languages.registerDocumentLinkProvider(
      { scheme: transcriptProvider.scheme },
      new TranscriptDocumentLinkProvider(transcriptProvider.scheme, projectAssociationStore,
        document => transcriptProvider.getCurrentPresentation(document)),
    ),
    vscode.commands.registerCommand(CODEX_TRANSCRIPT_THREAD_COMMAND, (request: unknown) => transcriptProvider.openCodexThreadFromDocument(request)),
    vscode.workspace.onDidCloseTextDocument((document) => {
      transcriptProvider.releaseDocument(document.uri);
    }),
  );

  const URI_LIST_MIME = "text/uri-list";
  const PROJECT_ASSOCIATION_DND_MIME = "application/vnd.codex-history-viewer.project-association+json";
  const OPEN_MULTI_LIMIT = 10;
  const MAX_DND_ITEMS = 500;
  const RESUME_MAX_MESSAGES = 20;
  const RESUME_MAX_CHARS = 25_000;
  const OPENAI_CODEX_EXTENSION_ID = "openai.chatgpt";
  const OPENAI_CODEX_CUSTOM_EDITOR_VIEW_TYPE = "chatgpt.conversationEditor";
  const OPENAI_CODEX_URI_SCHEME = "openai-codex";
  const OPENAI_CODEX_URI_AUTHORITY = "route";
  const CLAUDE_CODE_EXTENSION_ID = "anthropic.claude-code";
  const CLAUDE_CODE_OPEN_COMMAND = "claude-vscode.editor.open";

  const dedupeFsPaths = (fsPaths: readonly string[]): string[] => {
    // Deduplicate paths (normalize Windows case differences).
    const byKey = new Map<string, string>();
    for (const p of fsPaths) {
      const fsPath = typeof p === "string" ? p.trim() : "";
      if (!fsPath) continue;
      const key = normalizeCacheKey(fsPath);
      if (!byKey.has(key)) byKey.set(key, fsPath);
    }
    return Array.from(byKey.values());
  };

  const collectSessionFsPaths = (targets: readonly unknown[]): string[] => {
    const fsPaths: string[] = [];
    for (const t of targets) {
      if (isSessionNode(t)) fsPaths.push(t.session.fsPath);
    }
    return dedupeFsPaths(fsPaths);
  };

  const collectUnpinFsPaths = (targets: readonly unknown[]): string[] => {
    const fsPaths: string[] = [];
    for (const t of targets) {
      if (isSessionNode(t)) fsPaths.push(t.session.fsPath);
      else if (t instanceof MissingPinnedNode) fsPaths.push(t.fsPath);
    }
    return dedupeFsPaths(fsPaths);
  };

  const collectSessionsFromTargets = (targets: readonly unknown[], visibleDateGroups = false): SessionSummary[] => {
    const byKey = new Map<string, SessionSummary>();
    const push = (session: SessionSummary): void => {
      byKey.set(normalizeCacheKey(session.fsPath), session);
    };
    const pushMany = (sessions: Iterable<SessionSummary>): void => {
      const locationFilter = resolveEffectiveArchiveLocationFilter();
      for (const session of sessions) {
        if (matchesArchiveLocationFilter(session, locationFilter)) push(session);
      }
    };

    const index = historyService.getIndex();
    for (const t of targets) {
      if (isSessionNode(t)) {
        push(t.session);
        continue;
      }
      if (t instanceof DayNode || t instanceof MonthNode || t instanceof YearNode) {
        if (visibleDateGroups) historyProvider.getVisibleDateGroupSessions(index, t).forEach(push);
        else pushMany(getDateNodeSessions(index, t));
      }
    }
    return Array.from(byKey.values());
  };

  const findCurrentMetadataSession = (requested: SessionSummary): SessionSummary | undefined =>
    isPendingSessionMove(requested.fsPath) ? undefined : findSameSessionHistorySource(historyService.getIndex(), requested);

  const pinCurrentSessions = (sessions: readonly SessionSummary[], scope?: MetadataRestoreScope) => metadataMutationCoordinator.runExclusive(async () => {
    const current = sessions.map(findCurrentMetadataSession).filter((session): session is SessionSummary => session !== undefined);
    const result = await pinStore.pinSessions(current);
    if (scope) undoService.captureMetadataRestoreSnapshots(scope, result.added);
    return { ...result, skipped: result.skipped + sessions.length - current.length };
  });

  const buildUriList = (fsPaths: readonly string[]): string => {
    // CRLF is recommended as the separator for text/uri-list.
    return fsPaths.map((p) => vscode.Uri.file(p).toString()).join("\r\n");
  };

  type ProjectAssociationDragPayload = {
    version: 1;
    sourceCwd: string;
    sourceKind: "project" | "relatedGroup";
    sourceLabel?: string;
  };

  const resolveProjectAssociationDndTarget = (target: unknown): ProjectNode | RelatedGroupNode | null => {
    if (historyProvider.isStartupElement(target) || !(target instanceof ProjectNode || target instanceof RelatedGroupNode)) return null;
    return target.cwd ? target : null;
  };

  const buildProjectAssociationDragPayload = (
    source: readonly unknown[],
  ): ProjectAssociationDragPayload | null => {
    if (source.length !== 1) return null;
    const target = resolveProjectAssociationDndTarget(source[0]);
    if (!target?.cwd) return null;
    return {
      version: 1,
      sourceCwd: target.cwd,
      sourceKind: target instanceof RelatedGroupNode ? "relatedGroup" : "project",
      sourceLabel: target.label,
    };
  };

  const parseProjectAssociationDragPayload = async (
    dataTransfer: vscode.DataTransfer,
  ): Promise<ProjectAssociationDragPayload | null> => {
    const item = dataTransfer.get(PROJECT_ASSOCIATION_DND_MIME);
    if (!item) return null;

    let raw = "";
    try {
      raw = await item.asString();
    } catch {
      return null;
    }

    try {
      const parsed = JSON.parse(String(raw || ""));
      const sourceCwd = typeof parsed?.sourceCwd === "string" ? parsed.sourceCwd.trim() : "";
      const sourceKind =
        parsed?.sourceKind === "relatedGroup" ? "relatedGroup" : parsed?.sourceKind === "project" ? "project" : null;
      if (parsed?.version !== 1 || !sourceCwd || !sourceKind) return null;
      return {
        version: 1,
        sourceCwd,
        sourceKind,
        sourceLabel: typeof parsed.sourceLabel === "string" ? parsed.sourceLabel.trim() : undefined,
      };
    } catch {
      return null;
    }
  };

  const parseUriListToFsPaths = async (dataTransfer: vscode.DataTransfer): Promise<string[]> => {
    const item = dataTransfer.get(URI_LIST_MIME);
    if (!item) return [];

    let raw = "";
    try {
      raw = await item.asString();
    } catch {
      return [];
    }

    const lines = String(raw ?? "")
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith("#"));

    const fsPaths: string[] = [];
    for (const line of lines.slice(0, MAX_DND_ITEMS)) {
      try {
        const uri = vscode.Uri.parse(line);
        if (uri.scheme !== "file") continue;
        if (!uri.fsPath) continue;
        fsPaths.push(uri.fsPath);
      } catch {
        // Ignore lines we cannot parse.
      }
    }
    return dedupeFsPaths(fsPaths);
  };

  const historyDragController: vscode.TreeDragAndDropController<TreeNode> = {
    dragMimeTypes: [URI_LIST_MIME, PROJECT_ASSOCIATION_DND_MIME],
    dropMimeTypes: [PROJECT_ASSOCIATION_DND_MIME],
    handleDrag: (source, dataTransfer) => {
      const projectPayload = buildProjectAssociationDragPayload(source);
      if (projectPayload) {
        dataTransfer.set(PROJECT_ASSOCIATION_DND_MIME, new vscode.DataTransferItem(JSON.stringify(projectPayload)));
        return;
      }

      // Assume source contains all selected items when dragging with multi-selection.
      const fsPaths = collectSessionFsPaths(source);
      if (fsPaths.length === 0) return;
      dataTransfer.set(URI_LIST_MIME, new vscode.DataTransferItem(buildUriList(fsPaths)));
    },
    handleDrop: async (target, dataTransfer) => {
      const dropTarget = resolveProjectAssociationDndTarget(target);
      if (!dropTarget?.cwd) return;

      const payload = await parseProjectAssociationDragPayload(dataTransfer);
      if (!payload?.sourceCwd) return;

      const sourceCwd = payload.sourceCwd.trim();
      const targetCwd = dropTarget.cwd.trim();
      await applyProjectAssociationSet(sourceCwd, targetCwd, t("undo.label.projectAssociationSet"));
    },
  };

  const searchDragController: vscode.TreeDragAndDropController<TreeNode> = {
    dragMimeTypes: [URI_LIST_MIME],
    dropMimeTypes: [],
    handleDrag: (source, dataTransfer) => {
      const fsPaths = collectSessionFsPaths(source);
      if (fsPaths.length === 0) return;
      dataTransfer.set(URI_LIST_MIME, new vscode.DataTransferItem(buildUriList(fsPaths)));
    },
  };

  const pinnedDropController: vscode.TreeDragAndDropController<TreeNode> = {
    dragMimeTypes: [],
    dropMimeTypes: [URI_LIST_MIME],
    handleDrop: async (_target, dataTransfer) => {
      const fsPaths = await parseUriListToFsPaths(dataTransfer);
      if (fsPaths.length === 0) return;

      // Only allow pinning sessions present in the history index (prevents mixing in external drag-and-drop items).
      const byKey = new Map<string, SessionSummary>();
      for (const fsPath of fsPaths) {
        const session = historyService.findByFsPath(fsPath);
        if (!session) continue;
        byKey.set(normalizeCacheKey(session.fsPath), session);
      }
      const sessions = Array.from(byKey.values());
      if (sessions.length === 0) return;

      const { pinned, skipped } = await pinCurrentSessions(sessions);
      refreshViews();

      if (pinned === 1 && skipped === 0) {
        void vscode.window.showInformationMessage(t("app.pinDone"));
      } else if (pinned > 0) {
        void vscode.window.showInformationMessage(t("app.pinDoneMulti", pinned, skipped));
      } else {
        void vscode.window.showInformationMessage(t("app.pinDoneNoop"));
      }
    },
  };

  // Create tree views (enable canSelectMany for multi-delete).
  const controlView = vscode.window.createTreeView("codexHistoryViewer.controlView", {
    treeDataProvider: controlProvider,
  });
  const statusView = vscode.window.createTreeView("codexHistoryViewer.statusView", {
    treeDataProvider: statusProvider,
  });
  const pinnedView = vscode.window.createTreeView("codexHistoryViewer.pinnedView", {
    treeDataProvider: pinnedProvider,
    canSelectMany: true,
    dragAndDropController: pinnedDropController,
  });
  const historyView = vscode.window.createTreeView("codexHistoryViewer.historyView", {
    treeDataProvider: historyProvider,
    canSelectMany: true,
    dragAndDropController: historyDragController,
  });
  const searchView = vscode.window.createTreeView("codexHistoryViewer.searchView", {
    treeDataProvider: searchProvider,
    canSelectMany: true,
    dragAndDropController: searchDragController,
  });
  let autoRefreshService: AutoRefreshService | null = null;

  context.subscriptions.push(
    controlView,
    statusView,
    pinnedView,
    historyView,
    searchView,
    historyInsightsPanels,
  );

  // Ensure the global storage directory exists before cache/index operations.
  await vscode.workspace.fs.createDirectory(context.globalStorageUri);

  const ensureAlwaysShowHeaderActions = async (): Promise<void> => {
    // Enable VS Code setting to always show header actions (top-right view icons).
    // Keep the extension running even if updating the setting fails.
    const wbCfg = vscode.workspace.getConfiguration();
    const current = wbCfg.get<boolean>("workbench.view.alwaysShowHeaderActions") ?? false;
    if (current) return;

    try {
      await wbCfg.update("workbench.view.alwaysShowHeaderActions", true, vscode.ConfigurationTarget.Global);
    } catch {
      // Ignore failures when updating settings (permissions/environment differences).
    }
  };

  const updateViewTitles = (): void => {
    controlView.title = t("runtime.view.control");
    statusView.title = t("runtime.view.status");
    pinnedView.title = t("runtime.view.pinned");
    historyView.title = t("runtime.view.history");
    searchView.title = t("runtime.view.search");
  };

  const updateHistoryViewDescription = (): void => {
    const viewStateSummary = buildHistoryViewStateSummary();
    const filterSummary = buildHistoryFilterSummary(true);
    historyView.description = [
      viewStateSummary,
      filterSummary ? t("history.filter.active", filterSummary) : "",
    ].filter(Boolean).join("  ");
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.historyFiltered", filterSummary.length > 0);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.historyTagFiltered", historyTagFilter.length > 0);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.historyViewMode", historyViewMode);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.historySortOrder", historySortOrder);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.historyCompressionFilter", historyCompressionFilter);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.hideCodexMetadataOnly", hideCodexMetadataOnly);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.codexCompressedSessionsEnabled", getConfig().enableCodexCompressedSessions === true);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.historyProjectDisplay", historyProjectDisplay);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.historyProjectScope", historyProjectScope);
    const sourceConfig = getConfig();
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.availableSourceCodex", sourceConfig.enableCodexSource || sourceConfig.enableCodexArchivedSessions);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.availableSourceClaude", sourceConfig.enableClaudeSource);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.availableSourceAntigravity", sourceConfig.enableAntigravitySource === true);
    void vscode.commands.executeCommand(
      "setContext",
      "codexHistoryViewer.sourceCodexEnabled",
      isCodexSourceEnabled(historySourceFilter),
    );
    void vscode.commands.executeCommand(
      "setContext",
      "codexHistoryViewer.sourceClaudeEnabled",
      isClaudeSourceEnabled(historySourceFilter),
    );
    void vscode.commands.executeCommand(
      "setContext",
      "codexHistoryViewer.historySourceFiltered",
      historySourceFilter !== "all",
    );
    void vscode.commands.executeCommand(
      "setContext",
      "codexHistoryViewer.historySourceFilter",
      historySourceFilter,
    );
    void vscode.commands.executeCommand(
      "setContext",
      "codexHistoryViewer.historySourceSwitchable",
      isHistorySourceSwitchable(),
    );
  };

  const buildPinnedViewStateSummary = (): string => {
    const parts: string[] = [];
    if (pinnedProjectDisplay === "project") parts.push(t("pinned.project.display.summary.project"));
    if (pinnedProjectScope === "currentGroup") parts.push(t("pinned.project.scope.summary.currentGroup"));
    return parts.join(" / ");
  };

  const buildPinnedFilterSummary = (): string => {
    const parts: string[] = [];
    const dateValue = getDateScopeValue(pinnedFilter);
    if (dateValue) parts.push(dateValue);
    if (pinnedProjectCwd) parts.push(t("pinned.filter.projectLabel", getProjectDisplayName(pinnedProjectCwd, 60)));
    const sourceSummary = buildSourceFilterSummary(pinnedSourceFilter);
    if (sourceSummary) parts.push(sourceSummary);
    const displayTargetSummary = buildPinnedDisplayTargetSummary();
    if (displayTargetSummary) parts.push(displayTargetSummary);
    if (pinnedTagFilter.length > 0) {
      parts.push(t("tree.filter.tags", pinnedTagFilter.map((tag) => `#${tag}`).join(", ")));
    }
    return parts.join(" / ");
  };

  const isPinnedFiltered = (): boolean =>
    !!getDateScopeValue(pinnedFilter) ||
    !!pinnedProjectCwd ||
    pinnedSourceFilter !== "all" ||
    resolveEffectivePinnedDisplayTargetValue() !== "activeVisible" ||
    pinnedTagFilter.length > 0;

  const updatePinnedViewDescription = (): void => {
    const viewStateSummary = buildPinnedViewStateSummary();
    const filterSummary = buildPinnedFilterSummary();
    pinnedView.description = [viewStateSummary, filterSummary].filter(Boolean).join(" / ");
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedFiltered", isPinnedFiltered());
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedTagFiltered", pinnedTagFilter.length > 0);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedProjectDisplay", pinnedProjectDisplay);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedProjectScope", pinnedProjectScope);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedSortMode", pinnedSortMode);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedSourceFilter", pinnedSourceFilter);
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedSourceFiltered", pinnedSourceFilter !== "all");
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.pinnedSourceSwitchable", isHistorySourceSwitchable());
  };

  const buildSearchFilterSummary = (): string => {
    const parts: string[] = [];
    if (historyProjectScope === "currentGroup") parts.push(t("history.project.scope.summary.currentGroup"));
    const filterSummary = buildHistoryFilterSummary(false);
    if (filterSummary) parts.push(t("history.filter.active", filterSummary));
    return parts.join("  ");
  };

  const updateSearchViewDescription = (): void => {
    searchView.description = buildSearchFilterSummary();
  };

  const isSameTagFilter = (left: readonly string[], right: readonly string[]): boolean => {
    if (left.length !== right.length) return false;
    const rightKeys = new Set(right.map((tag) => tag.toLowerCase()));
    for (const tag of left) {
      if (!rightKeys.has(tag.toLowerCase())) return false;
    }
    return true;
  };

  const captureHistoryRevealIdentity = (): HistoryRevealIdentity | null =>
    historyProvider.createRevealIdentity(historyView.selection[0]);

  const revealHistorySelection = async (identity: HistoryRevealIdentity | null): Promise<void> => {
    if (!identity) return;
    const target = historyProvider.resolveRevealTarget(identity);
    if (!target) return;
    try {
      await historyView.reveal(target, { select: true, focus: false, expand: true });
    } catch (error) {
      logger.debug(`history.revealSelection failed error=${sanitizeDebugError(error)}`);
    }
  };

  type PinnedFilterState = {
    date: DateScope;
    projectCwd: string | null;
    source: SessionSourceFilter;
    tags: readonly string[];
    displayTarget: HistoryDisplayTarget;
  };
  let pinnedFilterTransitionQueue: Promise<void> = Promise.resolve();
  const enqueuePinnedFilterTransition = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = pinnedFilterTransitionQueue.then(operation, operation);
    pinnedFilterTransitionQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };

  const applyPinnedFilters = (
    next: PinnedFilterState | (() => PinnedFilterState),
    opts: { persist: boolean },
  ): Promise<boolean> => enqueuePinnedFilterTransition(async () => {
    if (startup.disposed) return false;
    const requested = typeof next === "function" ? next() : next;
    const nextFilter = sanitizeDateScope(requested.date);
    const nextProjectCwd = sanitizeProjectCwd(requested.projectCwd);
    const nextSource = constrainHistorySourceFilter(requested.source);
    const nextTags = sanitizeTagFilter(requested.tags);
    const nextDisplayTarget = isHistoryDisplayTarget(requested.displayTarget)
      ? requested.displayTarget
      : "activeVisible";
    const nextEffectiveDisplayTarget = resolveEffectiveHistoryDisplayTarget(
      nextDisplayTarget,
      nextSource,
      getConfig().enableCodexArchivedSessions,
    );
    const changed =
      !isSameDateScope(pinnedFilter, nextFilter) ||
      pinnedProjectCwd !== nextProjectCwd ||
      pinnedSourceFilter !== nextSource ||
      !isSameTagFilter(pinnedTagFilter, nextTags) ||
      pinnedDisplayTarget !== nextDisplayTarget ||
      resolveEffectivePinnedDisplayTargetValue() !== nextEffectiveDisplayTarget;
    if (!changed) {
      updatePinnedViewDescription();
      return false;
    }

    if (opts.persist) {
      await commitWorkspaceStateTransaction([
        { key: PINNED_FILTER_KEY, value: nextFilter },
        { key: PINNED_PROJECT_FILTER_KEY, value: nextProjectCwd ?? "" },
        { key: PINNED_SOURCE_FILTER_KEY, value: nextSource },
        { key: PINNED_TAG_FILTER_KEY, value: nextTags },
        { key: PINNED_DISPLAY_TARGET_PREFERENCE_KEY, value: nextDisplayTarget },
        {
          key: PINNED_ARCHIVE_LOCATION_FILTER_KEY,
          value: archiveLocationFromHistoryDisplayTarget(nextDisplayTarget),
        },
      ]);
    }

    if (startup.disposed) return false;
    pinnedFilter = nextFilter;
    pinnedProjectCwd = nextProjectCwd;
    pinnedSourceFilter = nextSource;
    pinnedTagFilter = nextTags;
    pinnedDisplayTarget = nextDisplayTarget;
    pinnedProvider.setFilters(
      pinnedFilter,
      pinnedProjectCwd,
      resolveProjectScopeCwd(pinnedProjectScope),
      pinnedSourceFilter,
      pinnedTagFilter,
      nextEffectiveDisplayTarget,
    );
    pinnedProvider.setProjectGrouped(pinnedProjectDisplay === "project");
    pinnedProvider.refresh();
    updateArchivedSessionsContext();
    updatePinnedViewDescription();
    statusProvider.refresh();
    return true;
  });

  const applyPinnedTagFilter = (nextTags: readonly string[], opts: { persist: boolean }): Promise<boolean> =>
    applyPinnedFilters(() => ({
      date: pinnedFilter,
      projectCwd: pinnedProjectCwd,
      source: pinnedSourceFilter,
      tags: nextTags,
      displayTarget: pinnedDisplayTarget,
    }), opts);

  const applyPinnedSourceFilter = (nextSource: SessionSourceFilter, opts: { persist: boolean }): Promise<boolean> =>
    applyPinnedFilters(() => ({
      date: pinnedFilter,
      projectCwd: pinnedProjectCwd,
      source: nextSource,
      tags: pinnedTagFilter,
      displayTarget: pinnedDisplayTarget,
    }), opts);

  const applyPinnedProjectState = async (
    next:
      | { projectCwd?: string | null; display?: ProjectDisplayMode; scope?: ProjectScopeMode }
      | (() => { projectCwd?: string | null; display?: ProjectDisplayMode; scope?: ProjectScopeMode }),
    opts: { persist: boolean },
  ): Promise<void> => {
    cancelPinnedStartup();
    return enqueuePinnedFilterTransition(async () => {
      if (startup.disposed) return;
      const requested = typeof next === "function" ? next() : next;
      if (requested.scope === "currentGroup" && !resolveProjectScopeCwd("currentGroup")) return;
      const projectCwd = "projectCwd" in requested ? sanitizeProjectCwd(requested.projectCwd) : pinnedProjectCwd;
      const display = requested.display ? sanitizeProjectDisplayMode(requested.display) : pinnedProjectDisplay;
      const scope = requested.scope ? sanitizeProjectScopeMode(requested.scope) : pinnedProjectScope;
      const writes = [
        ...(projectCwd !== pinnedProjectCwd ? [{ key: PINNED_PROJECT_FILTER_KEY, value: projectCwd ?? "" }] : []),
        ...(display !== pinnedProjectDisplay ? [{ key: PINNED_PROJECT_DISPLAY_KEY, value: display }] : []),
        ...(scope !== pinnedProjectScope ? [{ key: PINNED_PROJECT_SCOPE_KEY, value: scope }] : []),
      ];
      if (!writes.length) return;
      if (opts.persist) await commitWorkspaceStateTransaction(writes);
      if (startup.disposed) return;
      pinnedProjectCwd = projectCwd;
      pinnedProjectDisplay = display;
      pinnedProjectScope = scope;
      pinnedProvider.setProjectFilter(pinnedProjectCwd);
      pinnedProvider.setProjectScopeFilter(resolveProjectScopeCwd(pinnedProjectScope));
      pinnedProvider.setProjectGrouped(pinnedProjectDisplay === "project");
      pinnedProvider.refresh();
      updatePinnedViewDescription();
      statusProvider.refresh();
    });
  };

  const applyPinnedSortMode = async (nextMode: PinnedSortMode, opts: { persist: boolean }): Promise<void> => {
    const normalized = sanitizePinnedSortMode(nextMode, getConfig().historyDateBasis);
    if (pinnedSortMode === normalized) return;

    pinnedSortMode = normalized;
    pinnedProvider.setSortMode(pinnedSortMode);
    pinnedProvider.refresh();
    updatePinnedViewDescription();
    statusProvider.refresh();
    if (opts.persist) {
      await context.workspaceState.update(PINNED_SORT_MODE_KEY, pinnedSortMode);
    }
  };

  const clearPinnedFilters = (opts: { persist: boolean }): Promise<boolean> => {
    cancelPinnedStartup();
    return applyPinnedFilters({
      date: { kind: "all" },
      projectCwd: null,
      source: "all",
      tags: [],
      displayTarget: "activeVisible",
    }, opts);
  };

  const applyHistoryViewMode = async (
    nextMode: HistoryViewMode | (() => HistoryViewMode),
    opts: { persist: boolean },
  ): Promise<void> => {
    cancelHistoryStartup();
    return enqueueHistoryStateTransition(async () => {
      const normalized = normalizeHistoryViewMode(typeof nextMode === "function" ? nextMode() : nextMode);
      if (startup.disposed || historyViewMode === normalized) return;
      if (opts.persist) await commitWorkspaceStateTransaction([{ key: HISTORY_VIEW_MODE_KEY, value: normalized }]);
      if (startup.disposed) return;
      const revealIdentity = captureHistoryRevealIdentity();
      historyViewMode = normalized;
      historyProvider.setViewMode(historyViewMode);
      historyProvider.refresh();
      updateHistoryViewDescription();
      await revealHistorySelection(revealIdentity);
    });
  };

  const applyHistorySortOrder = async (nextOrder: HistorySortOrder, opts: { persist: boolean }): Promise<void> => {
    const normalized = sanitizeHistorySortOrder(nextOrder, getConfig().historyDateBasis);
    if (historySortOrder === normalized && historySortOrderExplicit) return;

    const revealIdentity = captureHistoryRevealIdentity();
    historySortOrder = normalized;
    historySortOrderExplicit = true;
    historyProvider.setSortOrder(historySortOrder);
    historyProvider.refresh();
    updateHistoryViewDescription();
    statusProvider.refresh();
    await revealHistorySelection(revealIdentity);
    if (opts.persist) {
      await context.workspaceState.update(HISTORY_SORT_ORDER_KEY, historySortOrder);
    }
  };

  let historyStateTransitionQueue: Promise<void> = Promise.resolve();
  let historyStateTransitionRevision = 0;
  let historyFilterSearchAbortEpoch = 0;
  const appendHistoryStateTransition = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = historyStateTransitionQueue.then(operation, operation);
    historyStateTransitionQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
  const enqueueHistoryStateTransition = <T>(
    operation: (rerunAbortEpoch: number) => Promise<T>,
  ): Promise<T> => {
    const rerunAbortEpoch = historyFilterSearchAbortEpoch;
    historyStateTransitionRevision += 1;
    return appendHistoryStateTransition(() => operation(rerunAbortEpoch));
  };
  let historyFilterSearchRerunRequestRevision = 0;
  let historyFilterSearchRerunHandledRevision = 0;
  let historyFilterSearchRerunScheduled = false;
  const scheduleHistoryFilterSearchRerun = (
    expectedAbortEpoch = historyFilterSearchAbortEpoch,
  ): void => {
    if (expectedAbortEpoch !== historyFilterSearchAbortEpoch) return;
    historyFilterSearchRerunRequestRevision += 1;
    if (historyFilterSearchRerunScheduled) return;
    historyFilterSearchRerunScheduled = true;

    const appendDrain = (): void => {
      const scheduledRevision = historyStateTransitionRevision;
      void appendHistoryStateTransition(async () => {
        if (scheduledRevision !== historyStateTransitionRevision) {
          appendDrain();
          return;
        }
        historyFilterSearchRerunScheduled = false;
        if (historyFilterSearchRerunHandledRevision >= historyFilterSearchRerunRequestRevision) return;
        historyFilterSearchRerunHandledRevision = historyFilterSearchRerunRequestRevision;
        void rerunVisibleSearch().catch((error) => {
          logger.debug(`history.filter search rerun failed error=${sanitizeDebugError(error)}`);
        });
      });
    };

    appendDrain();
  };

  const applyHistoryProjectState = (
    next:
      | { projectCwd?: string | null; display?: ProjectDisplayMode; scope?: ProjectScopeMode }
      | (() => { projectCwd?: string | null; display?: ProjectDisplayMode; scope?: ProjectScopeMode }),
    opts: { persist: boolean; rerunSearch?: boolean },
  ): Promise<void> => {
    cancelHistoryStartup();
    return enqueueHistoryStateTransition(async (rerunAbortEpoch) => {
      if (startup.disposed) return;
      const requested = typeof next === "function" ? next() : next;
      const previousProjects = historyProjectSelection;
      const previousProjectScope = historyProjectScope;
      const previousProjectDisplay = historyProjectDisplay;
      let nextProjectCwd = historyProjectCwd;
      let nextProjectSelection = historyProjectSelection;
      let nextProjectScope = historyProjectScope;
      let nextProjectDisplay = historyProjectDisplay;
      if ("projectCwd" in requested) {
        nextProjectCwd = sanitizeProjectCwd(requested.projectCwd);
        nextProjectSelection = projectSelectionFromCwds(nextProjectCwd, null, resolveHistoryProjectGroupKey);
        nextProjectScope = "all";
      }
      if (requested.display) nextProjectDisplay = sanitizeProjectDisplayMode(requested.display);
      if (requested.scope === "currentGroup") {
        const currentCwd = resolveProjectScopeCwd("currentGroup");
        if (!currentCwd) return;
        nextProjectSelection = projectSelectionFromCwds(currentCwd, null, resolveHistoryProjectGroupKey);
        nextProjectCwd = getSingleProjectSelectionCwd(nextProjectSelection);
        nextProjectScope = "currentGroup";
      } else if (
        requested.scope === "all" &&
        previousProjectScope === "currentGroup" &&
        !("projectCwd" in requested)
      ) {
        nextProjectSelection = { kind: "all" };
        nextProjectCwd = null;
        nextProjectScope = "all";
      }
      const projectsChanged = !isSameProjectSelection(previousProjects, nextProjectSelection);
      const scopeChanged = previousProjectScope !== nextProjectScope;
      const displayChanged = previousProjectDisplay !== nextProjectDisplay;
      if (!projectsChanged && !scopeChanged && !displayChanged) return;
      if (opts.persist) {
        await commitWorkspaceStateTransaction([
          ...(projectsChanged
            ? [{
                key: HISTORY_FILTER_STATE_V3_KEY,
                value: createHistoryFilterStateV3({
                  date: historyFilter,
                  projects: nextProjectSelection,
                  source: historySourceFilter,
                  tags: historyTagFilter,
                  compression: historyCompressionFilter,
                  hideCodexMetadataOnly,
                  displayTarget: resolveEffectiveHistoryDisplayTargetValue(),
                }),
              }]
            : []),
          ...(displayChanged
            ? [{ key: HISTORY_PROJECT_DISPLAY_KEY, value: nextProjectDisplay }]
            : []),
          ...(scopeChanged
            ? [{ key: HISTORY_PROJECT_SCOPE_KEY, value: nextProjectScope }]
            : []),
        ]);
      }
      if (startup.disposed) return;
      const revealIdentity = captureHistoryRevealIdentity();
      historyProjectCwd = nextProjectCwd;
      historyProjectSelection = nextProjectSelection;
      historyProjectScope = nextProjectScope;
      historyProjectDisplay = nextProjectDisplay;
      const rerunSearch =
        opts.rerunSearch !== false &&
        (projectsChanged || scopeChanged);
      if (rerunSearch) scheduleHistoryFilterSearchRerun(rerunAbortEpoch);
      await refreshCommittedHistoryFilterState(revealIdentity);
    });
  };

  const projectCommittedHistoryFilterState = async (
    revealIdentity: HistoryRevealIdentity | null,
  ): Promise<void> => {
    historyProvider.setFilterState(
      historyFilter,
      historyProjectSelection,
      historySourceFilter,
      historyTagFilter,
      resolveEffectiveHistoryDisplayTargetValue(),
    );
    historyProvider.setCompressionFilter(historyCompressionFilter);
    historyProvider.setProjectGrouped(historyProjectDisplay === "project");
    syncArchiveLocationFilterToProviders();
    historyProvider.refresh();
    updateArchivedSessionsContext();
    updateHistoryViewDescription();
    updateSearchViewDescription();
    statusProvider.refresh();
    await revealHistorySelection(revealIdentity);
  };

  const refreshCommittedHistoryFilterState = async (
    revealIdentity: HistoryRevealIdentity | null,
  ): Promise<void> => {
    try {
      await projectCommittedHistoryFilterState(revealIdentity);
    } catch (error) {
      logger.debug(`history.filter refresh failed error=${sanitizeDebugError(error)}`);
      void (async () => {
        const retryAction = t("history.filterState.refreshRetry");
        const choice = await vscode.window.showWarningMessage(t("history.filterState.refreshFailed"), retryAction);
        if (choice === retryAction) {
          await projectCommittedHistoryFilterState(captureHistoryRevealIdentity());
        }
      })().catch((retryError) => {
        logger.debug(`history.filter refresh retry failed error=${sanitizeDebugError(retryError)}`);
        void vscode.window.showErrorMessage(t("history.filterState.refreshRetryFailed"));
      });
    }
  };

  const commitHistoryFilterState = async (
    state: HistoryFilterStateV3,
    nextDisplayTarget: HistoryDisplayTarget,
    nextProjectScope: ProjectScopeMode,
  ): Promise<void> => {
    await commitWorkspaceStateTransaction([
      { key: HISTORY_FILTER_STATE_V3_KEY, value: state },
      { key: HISTORY_DISPLAY_TARGET_PREFERENCE_KEY, value: nextDisplayTarget },
      { key: ARCHIVE_LOCATION_FILTER_KEY, value: archiveLocationFromHistoryDisplayTarget(nextDisplayTarget) },
      ...(historyProjectScope === nextProjectScope
        ? []
        : [{ key: HISTORY_PROJECT_SCOPE_KEY, value: nextProjectScope }]),
    ]);
  };

  const applyHistoryFilterState = (
    next:
      | {
          date: DateScope;
          projects: ProjectSelection;
          source: SessionSourceFilter;
          tags: readonly string[];
          archiveLocation?: ArchiveLocationFilter;
          displayTarget?: HistoryDisplayTarget;
          compression?: HistoryCompressionFilter;
          hideCodexMetadataOnly?: boolean;
        }
      | (() => {
          date: DateScope;
          projects: ProjectSelection;
          source: SessionSourceFilter;
          tags: readonly string[];
          archiveLocation?: ArchiveLocationFilter;
          displayTarget?: HistoryDisplayTarget;
          compression?: HistoryCompressionFilter;
          hideCodexMetadataOnly?: boolean;
        }),
    opts: { persist: boolean; rerunSearch?: boolean; projectScopePolicy: HistoryProjectScopePolicy },
  ): Promise<boolean> => {
    if (opts.projectScopePolicy !== "preserve") cancelHistoryStartup();
    return enqueueHistoryStateTransition(async (rerunAbortEpoch) => {
      if (startup.disposed) return false;
      const requested = typeof next === "function" ? next() : next;
      const nextDate = sanitizeDateScope(requested.date);
      const reconciledProjects = reconcileProjectSelection(requested.projects, resolveHistoryProjectGroupKey);
      const nextProjectState = resolveHistoryProjectFilterState(
        historyProjectScope,
        reconciledProjects,
        resolveCurrentHistoryProjectSelection(historyProjectSelection),
        opts.projectScopePolicy,
      );
      const nextProjects = nextProjectState.projects;
      const nextProjectScope = nextProjectState.scope;
      const nextSource = constrainHistorySourceFilter(requested.source);
      const nextTags = sanitizeTagFilter(requested.tags);
      const nextCompression = requested.compression ?? historyCompressionFilter;
      const nextHideCodexMetadataOnly = requested.hideCodexMetadataOnly ?? hideCodexMetadataOnly;
      const requestedDisplayTarget = requested.displayTarget ?? historyDisplayTargetFromArchiveLocation(
        sanitizeArchiveLocationFilter(requested.archiveLocation),
      );
      const nextDisplayTarget = resolveEffectiveHistoryDisplayTarget(
        requestedDisplayTarget,
        nextSource,
        getConfig().enableCodexArchivedSessions,
      );
      const changed =
        !isSameDateScope(historyFilter, nextDate) ||
        !isSameProjectSelection(historyProjectSelection, nextProjects) ||
        historyProjectScope !== nextProjectScope ||
        historySourceFilter !== nextSource ||
        !isSameTagFilter(historyTagFilter, nextTags) ||
        historyCompressionFilter !== nextCompression ||
        hideCodexMetadataOnly !== nextHideCodexMetadataOnly ||
        resolveEffectiveHistoryDisplayTargetValue() !== nextDisplayTarget ||
        historyDisplayTarget !== requestedDisplayTarget;
      const persisted = createHistoryFilterStateV3({
        date: nextDate,
        projects: nextProjects,
        source: nextSource,
        tags: nextTags,
        compression: nextCompression,
        hideCodexMetadataOnly: nextHideCodexMetadataOnly,
        displayTarget: nextDisplayTarget,
      });
      if (!changed) return false;
      if (opts.persist) {
        await commitHistoryFilterState(persisted, requestedDisplayTarget, nextProjectScope);
      }

      if (startup.disposed) return false;
      const revealIdentity = captureHistoryRevealIdentity();
      historyFilter = nextDate;
      historyProjectSelection = nextProjects;
      historyProjectCwd = getSingleProjectSelectionCwd(historyProjectSelection);
      historyProjectScope = nextProjectScope;
      historySourceFilter = nextSource;
      historyTagFilter = nextTags;
      historyCompressionFilter = nextCompression;
      hideCodexMetadataOnly = nextHideCodexMetadataOnly;
      historyDisplayTarget = requestedDisplayTarget;
      archiveLocationFilter = archiveLocationFromHistoryDisplayTarget(historyDisplayTarget);
      if (opts.rerunSearch !== false) scheduleHistoryFilterSearchRerun(rerunAbortEpoch);
      await refreshCommittedHistoryFilterState(revealIdentity);
      return true;
    });
  };

  type HistoryFilterPatch = {
    compression?: HistoryCompressionFilter;
    hideCodexMetadataOnly?: boolean;
    date?: DateScope;
    projects?: ProjectSelection;
    source?: SessionSourceFilter;
    tags?: readonly string[];
    displayTarget?: HistoryDisplayTarget;
  };
  type CurrentHistoryFilterState = {
    compression: HistoryCompressionFilter;
    hideCodexMetadataOnly: boolean;
    date: DateScope;
    projects: ProjectSelection;
    source: SessionSourceFilter;
    tags: readonly string[];
    displayTarget: HistoryDisplayTarget;
  };

  const applyHistoryFilters = (
    next: HistoryFilterPatch | ((current: CurrentHistoryFilterState) => HistoryFilterPatch),
    opts: { persist: boolean; rerunSearch?: boolean; projectScopePolicy?: HistoryProjectScopePolicy },
  ): Promise<boolean> => {
    const projectScopePolicy = opts.projectScopePolicy ?? "preserve";
    return applyHistoryFilterState(() => {
      const current = {
        compression: historyCompressionFilter,
        hideCodexMetadataOnly,
        date: historyFilter,
        projects: historyProjectSelection,
        source: historySourceFilter,
        tags: historyTagFilter,
        displayTarget: historyDisplayTarget,
      };
      const requested = typeof next === "function" ? next(current) : next;
      const nextSource = constrainHistorySourceFilter(requested.source ?? current.source);
      return {
        date: requested.date ?? current.date,
        compression: requested.compression ?? current.compression,
        hideCodexMetadataOnly: requested.hideCodexMetadataOnly ?? current.hideCodexMetadataOnly,
        projects: projectScopePolicy === "explicitSelection"
          ? requested.projects ?? current.projects
          : current.projects,
        source: nextSource,
        tags: requested.tags ?? current.tags,
        displayTarget: requested.displayTarget ?? current.displayTarget,
      };
    }, {
      ...opts,
      projectScopePolicy,
    });
  };

  const resolveSourceFilterFromEnabledStates = (codexEnabled: boolean, claudeEnabled: boolean): SessionSourceFilter => {
    if (codexEnabled && claudeEnabled) return "all";
    if (codexEnabled) return "codex";
    if (claudeEnabled) return "claude";
    // Keep at least one source visible to avoid an empty-state trap.
    return "all";
  };

  const toggleHistorySource = async (source: "codex" | "claude"): Promise<void> => {
    await applyHistoryFilters((current) => {
      const choices = getHistorySourceOptionsForPrompt();
      if (choices[0] !== "all" || !choices.includes(source)) return {};
      if (choices.length === 3) {
        const other = choices.find(choice => choice !== "all" && choice !== source);
        return { source: current.source === "all" ? other : "all" };
      }
      // The saved filter supports all sources or one source. Preserve the legacy toggles with three enabled.
      const codexEnabledNow = isCodexSourceEnabled(current.source);
      const claudeEnabledNow = isClaudeSourceEnabled(current.source);
      const codexEnabledNext = source === "codex" ? !codexEnabledNow : codexEnabledNow;
      const claudeEnabledNext = source === "claude" ? !claudeEnabledNow : claudeEnabledNow;
      return { source: resolveSourceFilterFromEnabledStates(codexEnabledNext, claudeEnabledNext) };
    }, { persist: true });
  };

  const cycleHistorySourceFilter = async (): Promise<void> => {
    await applyHistoryFilters(current => {
      const choices = getHistorySourceOptionsForPrompt();
      return { source: choices[(choices.indexOf(current.source) + 1) % choices.length] ?? "all" };
    }, { persist: true });
  };

  const cyclePinnedSourceFilter = async (): Promise<void> => {
    const choices = getHistorySourceOptionsForPrompt();
    const nextSource = choices[(choices.indexOf(pinnedSourceFilter) + 1) % choices.length] ?? "all";
    await applyPinnedSourceFilter(nextSource, { persist: true });
  };

  syncProjectScopeFiltersToProviders();
  updateViewTitles();
  updatePinnedViewDescription();
  updateHistoryViewDescription();
  updateSearchViewDescription();
  await ensureAlwaysShowHeaderActions();

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.copyStatusPath", async (value?: unknown) => {
      const text =
        typeof value === "string"
          ? value.trim()
          : value && typeof value === "object" && typeof (value as { copyValue?: unknown }).copyValue === "string"
            ? String((value as { copyValue: string }).copyValue).trim()
            : "";
      if (!text) return false;

      try {
        await vscode.env.clipboard.writeText(text);
        void vscode.window.showInformationMessage(t("app.copyStatusPathDone"));
        return true;
      } catch {
        void vscode.window.showErrorMessage(t("app.copyStatusPathFailed"));
        return false;
      }
    }),
  );

  const promptSearchIndexRebuild = (): void => {
    const rebuildNow = t("search.indexToolContent.rebuildNow");
    const later = t("search.indexToolContent.later");
    void vscode.window
      .showInformationMessage(t("search.indexToolContent.changed"), rebuildNow, later)
      .then((choice) => {
        if (choice === rebuildNow) void vscode.commands.executeCommand("codexHistoryViewer.rebuildSearchIndex");
      });
  };

  let historyConfigurationRefreshGeneration = 0;
  let pendingHistoryConfigurationRefreshGeneration: number | null = null;
  let failedHistoryConfigurationRefreshGeneration: number | null = null;
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("codexHistoryViewer.chat.middleClickMessageFolding") ||
          e.affectsConfiguration("codexHistoryViewer.chat.codeBlock")) {
        chatPanels.refreshDisplayOptions();
      }
      if (e.affectsConfiguration("codexHistoryViewer.chat.codeBlock.wordWrap")) {
        fileChangeHistoryPanels.refreshWordWrap();
      }
      const uiLanguageChanged = e.affectsConfiguration("codexHistoryViewer.ui.language");
      const headerActionsChanged = e.affectsConfiguration("codexHistoryViewer.ui.alwaysShowHeaderActions");
      const timeGuideChanged = e.affectsConfiguration("codexHistoryViewer.ui.timeGuide.enabled");
      const nativeBookmarksChanged = e.affectsConfiguration("codexHistoryViewer.claude.nativeBookmarks.enabled");
      const searchDefaultRolesChanged = e.affectsConfiguration("codexHistoryViewer.search.defaultRoles");
      const searchIndexToolContentChanged = e.affectsConfiguration("codexHistoryViewer.search.indexToolContent");
      const fileChangeHistoryExplorerContextMenuChanged = e.affectsConfiguration(
        "codexHistoryViewer.fileChangeHistory.explorerContextMenu.enabled",
      );
      const sourcesEnabledChanged = e.affectsConfiguration("codexHistoryViewer.sources.enabled");
      const handoffEnabledChanged = e.affectsConfiguration("codexHistoryViewer.handoff.enabled");
      const sessionsRootChanged =
        e.affectsConfiguration("codexHistoryViewer.sessionsRoot") ||
        e.affectsConfiguration("codexHistoryViewer.codex.archivedSessionsRoot") ||
        e.affectsConfiguration("codexHistoryViewer.codex.archivedSessions.root") ||
        e.affectsConfiguration("codexHistoryViewer.codex.archivedSessions.enabled") ||
        e.affectsConfiguration("codexHistoryViewer.codex.compressedSessions.enabled") ||
        e.affectsConfiguration("codexHistoryViewer.claude.sessionsRoot") ||
        e.affectsConfiguration("codexHistoryViewer.claudeSessionsRoot") ||
        e.affectsConfiguration("codexHistoryViewer.antigravity.sessionsRoot");
      const historyDateBasisChanged = e.affectsConfiguration("codexHistoryViewer.history.dateBasis");
      const historyTitleSourceChanged = e.affectsConfiguration("codexHistoryViewer.history.titleSource");
      const sessionRowDisplayChanged =
        e.affectsConfiguration("codexHistoryViewer.sessionRow.showTimestamp") ||
        e.affectsConfiguration("codexHistoryViewer.sessionRow.showProject");
      const previewOpenOnSelectionChanged = e.affectsConfiguration("codexHistoryViewer.preview.openOnSelection");
      const previewMaxMessagesChanged = e.affectsConfiguration("codexHistoryViewer.preview.maxMessages");
      const previewTooltipModeChanged = e.affectsConfiguration("codexHistoryViewer.preview.tooltipMode");
      const autoRefreshChanged = e.affectsConfiguration("codexHistoryViewer.autoRefresh");
      const chatOpenPositionChanged = e.affectsConfiguration("codexHistoryViewer.chat.openPosition");
      const chatPerformanceModeChanged = e.affectsConfiguration("codexHistoryViewer.chat.performanceMode");
      const chatTurnTimelineModeChanged = e.affectsConfiguration("codexHistoryViewer.chat.turnTimeline.mode");
      const chatTurnQuotaWindowsChanged = e.affectsConfiguration("codexHistoryViewer.chat.turnQuota.windows");
      const toolDisplayModeChanged = e.affectsConfiguration("codexHistoryViewer.chat.toolDisplayMode");
      const userLongMessageFoldingChanged = e.affectsConfiguration("codexHistoryViewer.chat.userLongMessageFolding");
      const assistantLongMessageFoldingChanged = e.affectsConfiguration(
        "codexHistoryViewer.chat.assistantLongMessageFolding",
      );
      const legacyLongMessageFoldingChanged = e.affectsConfiguration("codexHistoryViewer.chat.longMessageFolding");
      const longMessageFoldingChanged =
        userLongMessageFoldingChanged || assistantLongMessageFoldingChanged || legacyLongMessageFoldingChanged;
      const imagesChanged = e.affectsConfiguration("codexHistoryViewer.images");
      const branchNavigationChanged = e.affectsConfiguration("codexHistoryViewer.branchNavigation.enabled");
      const agentRunsChanged = e.affectsConfiguration("codexHistoryViewer.agentRuns.enabled");
      const resumeMethodChanged =
        e.affectsConfiguration("codexHistoryViewer.resume.codexMethod") ||
        e.affectsConfiguration("codexHistoryViewer.resume.claudeMethod");
      if (
        !uiLanguageChanged &&
        !headerActionsChanged &&
        !timeGuideChanged &&
        !nativeBookmarksChanged &&
        !searchDefaultRolesChanged &&
        !searchIndexToolContentChanged &&
        !fileChangeHistoryExplorerContextMenuChanged &&
        !sourcesEnabledChanged &&
        !handoffEnabledChanged &&
        !sessionsRootChanged &&
        !historyDateBasisChanged &&
        !historyTitleSourceChanged &&
        !sessionRowDisplayChanged &&
        !previewOpenOnSelectionChanged &&
        !previewMaxMessagesChanged &&
        !previewTooltipModeChanged &&
        !autoRefreshChanged &&
        !chatOpenPositionChanged &&
        !chatPerformanceModeChanged &&
        !chatTurnTimelineModeChanged &&
        !chatTurnQuotaWindowsChanged &&
        !toolDisplayModeChanged &&
        !longMessageFoldingChanged &&
        !imagesChanged &&
        !branchNavigationChanged &&
        !agentRunsChanged &&
        !resumeMethodChanged
      ) {
        return;
      }

      const historyIndexConfigChanged =
        sourcesEnabledChanged ||
        sessionsRootChanged ||
        historyDateBasisChanged ||
        historyTitleSourceChanged ||
        previewMaxMessagesChanged;
      const configurationRefreshGeneration = historyIndexConfigChanged
        ? ++historyConfigurationRefreshGeneration
        : historyConfigurationRefreshGeneration;
      if (historyIndexConfigChanged) {
        authoritativeHistoryIndexConfig = null;
        authoritativeHistoryInventoryGeneration = null;
        pendingHistoryConfigurationRefreshGeneration = configurationRefreshGeneration;
        failedHistoryConfigurationRefreshGeneration = null;
      }
      if (historyIndexConfigChanged) historyService.updateConfig(getConfig());
      if (historyIndexConfigChanged && getConfig().agentRunsEnabled) {
        codexAgentRuns.setPresentationEnabled(false);
        chatPanels.setCodexAgentRunsLoading(true);
        refreshViews();
        chatPanels.refreshCodexAgentRuns();
      }

      const historySourceConstraint = sourcesEnabledChanged
        ? applyHistoryFilters(
            (current) => ({ source: constrainHistorySourceFilter(current.source) }),
            { persist: true, rerunSearch: false },
          )
        : null;
      const pinnedSourceConstraint = sourcesEnabledChanged
        ? applyPinnedSourceFilter(constrainHistorySourceFilter(pinnedSourceFilter), { persist: true })
        : null;

      if (historyDateBasisChanged && !historySortOrderExplicit) {
        historySortOrder = defaultHistorySortOrder(getConfig().historyDateBasis);
        historyProvider.setSortOrder(historySortOrder);
      }

      if (uiLanguageChanged) updateUiLanguageContext();
      if (sourcesEnabledChanged || handoffEnabledChanged) updateHandoffMenuContext();
      if (sourcesEnabledChanged || sessionsRootChanged) {
        syncArchiveLocationFilterToProviders();
        historyProvider.refresh();
        pinnedProvider.refresh();
        updateArchivedSessionsContext();
      }
      updateViewTitles();
      updatePinnedViewDescription();
      updateHistoryViewDescription();
      updateSearchViewDescription();
      const autoRefreshConfig = getConfig();
      void autoRefreshService?.configure(autoRefreshConfig, computeAutoRefreshConsumerVisible(), vscode.window.state.focused);
      if (autoRefreshChanged && autoRefreshConfig.autoRefresh.enabled) chatPanels.flushPendingAutoRefreshPanels();
      if (chatTurnTimelineModeChanged || toolDisplayModeChanged || longMessageFoldingChanged || imagesChanged) chatPanels.refreshPanels();
      else chatPanels.refreshI18n();
      if (nativeBookmarksChanged || timeGuideChanged || sourcesEnabledChanged) chatPanels.refreshNativeBookmarks();
      if (uiLanguageChanged || resumeMethodChanged) chatPanels.refreshResumePresentation();
      if (branchNavigationChanged) {
        chatPanels.refreshBranchNavigation();
      }
      if (agentRunsChanged) {
        runCodexAgentRunsConfigurationChange("configuration");
      }
      if (uiLanguageChanged || timeGuideChanged) fileChangeHistoryPanels.refreshI18n();
      if (uiLanguageChanged) {
        historyInsightsPanels.refreshI18n();
      }
      if (searchIndexToolContentChanged) fileChangeHistoryPanels.notifySettingsChanged("indexToolContent");
      if (sourcesEnabledChanged || sessionsRootChanged) fileChangeHistoryPanels.notifySettingsChanged("sources");
      void ensureAlwaysShowHeaderActions();
      if (searchIndexToolContentChanged) promptSearchIndexRebuild();

      // UI language changes only need view rerendering; history cache depends on time zone, not UI language.
      if (
        !uiLanguageChanged &&
        !sourcesEnabledChanged &&
        !sessionsRootChanged &&
        !historyDateBasisChanged &&
        !historyTitleSourceChanged &&
        !previewMaxMessagesChanged
      ) {
        refreshViews();
        controlProvider.refresh();
        return;
      }

      if (
        uiLanguageChanged &&
        !sourcesEnabledChanged &&
        !sessionsRootChanged &&
        !historyDateBasisChanged &&
        !historyTitleSourceChanged &&
        !previewMaxMessagesChanged
      ) {
        refreshViews();
        controlProvider.refresh();
        chatPanels.refreshTitles();
        return;
      }

      const normalizedHistorySourceConstraint = historySourceConstraint || pinnedSourceConstraint
        ? Promise.all([
            historySourceConstraint ?? Promise.resolve(false),
            pinnedSourceConstraint ?? Promise.resolve(false),
          ]).catch((error) => {
            logger.debug(
              `history.configurationSourceConstraint retrying error=${sanitizeDebugError(error)}`,
            );
          })
        : undefined;
      const configurationHistoryRefresh = refreshHistoryIndexWithResult(false, normalizedHistorySourceConstraint);
      const configurationRefresh = vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: t("app.loadingHistory") },
        async () => {
          const result = await configurationHistoryRefresh;
          if (configurationRefreshGeneration !== historyConfigurationRefreshGeneration) return;
          refreshViews({ clearSearch: true, reloadProjectAssociations: true });
          controlProvider.refresh();
          chatPanels.refreshTitles();
          if (!result.coreInventoryComplete) throw new HistoryInventoryIncompleteError();
          failedHistoryConfigurationRefreshGeneration = null;
          pendingHistoryConfigurationRefreshGeneration = null;
        },
      );
      void configurationRefresh.then(
        () => undefined,
        (error) => {
          const isCurrent = configurationRefreshGeneration === historyConfigurationRefreshGeneration;
          logger.debug(
            `history.configurationRefresh failed current=${isCurrent ? 1 : 0} error=${sanitizeDebugError(error)}`,
          );
          if (!isCurrent) return;
          failedHistoryConfigurationRefreshGeneration = configurationRefreshGeneration;
          pendingHistoryConfigurationRefreshGeneration = null;
          settleAgentRunsAfterHistoryRefreshFailure(true);
          const notification = vscode.window.showErrorMessage(t("app.historyRefreshAfterSettingsFailed"));
          void notification.then(
            () => undefined,
            (notificationError) => {
              logger.debug(
                `history.configurationRefresh notification failed error=${sanitizeDebugError(notificationError)}`,
              );
            },
          );
        },
      );
    }),
  );

  const openReusableSessionFromElement = async (element: unknown): Promise<void> => {
    if (!isSessionNode(element)) return;
    const pageSearchSeed = resolvePageSearchSeed(element);
    const reveal = resolveRevealIndex(element, pageSearchSeed);
    await chatPanels.openSessionPreferExisting(element.session, {
      fallbackKind: "reusable",
      revealMessageIndex: reveal,
      pageSearchSeed,
      preserveFocus: true,
    });
  };

  // Open a reusable session tab on selection (if enabled).
  const tryOpenPreview = async (element: unknown): Promise<void> => {
    const latestConfig = getConfig();
    if (!latestConfig.previewOpenOnSelection) return;
    await openReusableSessionFromElement(element);
  };

  const collectSessionSelection = (
    targets: readonly unknown[],
  ): { sessions: SessionSummary[]; invalidCount: number } => {
    const byKey = new Map<string, SessionSummary>();
    let invalidCount = 0;
    for (const target of targets) {
      if (!isSessionNode(target)) {
        invalidCount += 1;
        continue;
      }
      const session = target.session;
      const key = normalizeCacheKey(session.fsPath);
      if (!byKey.has(key)) byKey.set(key, session);
    }
    return { sessions: Array.from(byKey.values()), invalidCount };
  };

  // Track the last interacted view, since multiple views can be visible at the same time.
  let lastSelectionSource: "pinned" | "history" | "search" | null = null;
  context.subscriptions.push(
    pinnedView.onDidChangeSelection((e) => {
      lastSelectionSource = "pinned";
      void tryOpenPreview(e.selection[0]);
    }),
  );
  context.subscriptions.push(
    historyView.onDidChangeSelection((e) => {
      lastSelectionSource = "history";
      void tryOpenPreview(e.selection[0]);
    }),
  );
  context.subscriptions.push(
    searchView.onDidChangeSelection((e) => {
      lastSelectionSource = "search";
      void tryOpenPreview(e.selection[0]);
    }),
  );
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(() => {
      statusProvider.refresh();
    }),
  );
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      statusProvider.refresh();
      void reloadProjectAssociationCacheForRefresh().then(
        () => refreshViews(),
        (error) => {
          logger.debug(`history.workspace project state refresh failed error=${sanitizeDebugError(error)}`);
          refreshViews();
        },
      );
    }),
  );

  const resolveRawActiveSelection = (): readonly unknown[] => {
    // Prefer selection from the last interacted view to avoid bulk actions on the wrong view.
    if (lastSelectionSource === "pinned" && pinnedView.selection.length > 0) return pinnedView.selection;
    if (lastSelectionSource === "history" && historyView.selection.length > 0) return historyView.selection;
    if (lastSelectionSource === "search" && searchView.selection.length > 0) return searchView.selection;

    // Fallback when last interaction cannot be determined.
    if (pinnedView.selection.length > 0) return pinnedView.selection;
    if (historyView.selection.length > 0) return historyView.selection;
    if (searchView.selection.length > 0) return searchView.selection;
    return [];
  };

  const resolveActiveSelection = (): readonly unknown[] => {
    const selected = resolveRawActiveSelection();
    return selected.some(node => historyProvider.isStartupElement(node)) ? [] : selected;
  };

  const resolveSelectionForElement = (element: unknown): readonly unknown[] | null => {
    // To avoid accidental actions from context menus/inline actions, prefer selection from the view the element belongs to.
    if (pinnedView.selection.includes(element as never)) return pinnedView.selection;
    if (historyView.selection.includes(element as never)) return historyView.selection;
    if (searchView.selection.includes(element as never)) return searchView.selection;
    return null;
  };

  const resolveTargets = (element?: unknown): readonly unknown[] => {
    // When invoked from a context menu, element is provided.
    // If there is multi-selection, apply the same operation to the whole selection.
    if (element === undefined) return resolveActiveSelection();
    const selection = resolveSelectionForElement(element);
    const targets = selection && selection.length > 1 ? selection : [element];
    return targets.some(node => historyProvider.isStartupElement(node)) ? [] : targets;
  };

  const collectOpenTargets = (
    targets: readonly unknown[],
  ): Array<{ session: SessionSummary; revealMessageIndex?: number; pageSearchSeed?: SessionPageSearchSeed }> => {
    // Deduplicate open targets by session while preserving each row's seed-derived reveal target.
    const byKey = new Map<string, { session: SessionSummary; revealMessageIndex?: number; pageSearchSeed?: SessionPageSearchSeed }>();
    for (const t of targets) {
      if (!isSessionNode(t)) continue;
      const s = t.session;
      const key = normalizeCacheKey(s.fsPath);
      if (byKey.has(key)) continue;
      const pageSearchSeed = resolvePageSearchSeed(t);
      byKey.set(key, {
        session: s,
        revealMessageIndex: resolveRevealIndex(t, pageSearchSeed),
        pageSearchSeed,
      });
    }
    return Array.from(byKey.values());
  };

  const hasDirectFsPathArg = (value: unknown): boolean =>
    !!value &&
    typeof value === "object" &&
    !isSessionNode(value) &&
    typeof (value as { fsPath?: unknown }).fsPath === "string";

  const validateSessionCommandFsPath = (value: unknown): string | undefined => {
    if (
      typeof value !== "string" ||
      value.length === 0 ||
      value.length > 4_096 ||
      !path.isAbsolute(value) ||
      /[\u0000-\u001f\u007f]/u.test(value)
    ) {
      return undefined;
    }
    return value;
  };

  const resolveUniqueSessionByFsPath = (value: unknown): SessionSummary | undefined => {
    const fsPath = validateSessionCommandFsPath(value);
    if (!fsPath) return undefined;
    const key = normalizeCacheKey(fsPath);
    const matches = historyService.getIndex().sessions.filter(
      (session) => normalizeCacheKey(session.fsPath) === key,
    );
    return matches.length === 1 ? matches[0] : undefined;
  };

  const resolveSingleSessionTarget = (elementOrArgs?: unknown): SessionSummary | undefined => {
    if (hasDirectFsPathArg(elementOrArgs)) {
      const fsPath = validateSessionCommandFsPath((elementOrArgs as { fsPath?: unknown }).fsPath);
      if (!fsPath) return undefined;
      const session = resolveSessionFromElementOrFsPath(historyService, elementOrArgs);
      return session ? resolveUniqueSessionByFsPath(session.fsPath) : undefined;
    }
    if (isSessionNode(elementOrArgs)) {
      return resolveUniqueSessionByFsPath(elementOrArgs.session.fsPath);
    }
    if (elementOrArgs !== undefined) return undefined;

    const selection = resolveActiveSelection();
    if (selection.length > 0) {
      if (selection.length !== 1 || !isSessionNode(selection[0])) return undefined;
      return resolveUniqueSessionByFsPath(selection[0].session.fsPath);
    }
    return resolveSessionFromElementOrActive(historyService, transcriptProvider.scheme);
  };

  const resolveSingleSessionInfoTarget = (elementOrArgs?: unknown): SessionSummary | undefined => {
    let candidate: unknown;
    if (elementOrArgs === undefined) {
      const selection = resolveActiveSelection();
      if (selection.length !== 1) return undefined;
      candidate = selection[0];
    } else {
      if (!isSessionNode(elementOrArgs)) return undefined;
      candidate = elementOrArgs;
    }

    if (!isSessionNode(candidate)) return undefined;
    const session = resolveUniqueSessionByFsPath(candidate.session.fsPath);
    if (session?.source === "antigravity" &&
        (session.identityKey !== candidate.session.identityKey ||
          !hasAntigravitySessionPermission(getConfig(), historyService.getIndex(), session))) return undefined;
    return session;
  };

  const resolveSingleCliResumeTarget = (elementOrArgs?: unknown): CliResumeTargetResolution => {
    if (elementOrArgs === undefined) {
      const selection = resolveActiveSelection();
      if (selection.length === 0) return { status: "none" };
      if (selection.length !== 1) return { status: "multiple" };
      const selected = selection[0];
      if (!isSessionNode(selected)) return { status: "invalid" };
      const session = resolveUniqueSessionByFsPath(selected.session.fsPath);
      return session ? { status: "resolved", session } : { status: "invalid" };
    }

    if (isSessionNode(elementOrArgs)) {
      const session = resolveUniqueSessionByFsPath(elementOrArgs.session.fsPath);
      return session ? { status: "resolved", session } : { status: "invalid" };
    }

    if (!elementOrArgs || typeof elementOrArgs !== "object") return { status: "invalid" };
    const fsPath = validateSessionCommandFsPath((elementOrArgs as { fsPath?: unknown }).fsPath);
    if (!fsPath) return { status: "invalid" };
    const session = resolveUniqueSessionByFsPath(fsPath);
    return session ? { status: "resolved", session } : { status: "invalid" };
  };

  const cliResumeCwdResolver = new CliResumeCwdResolver(cliResumeProbeScheduler, projectAssociationStore);
  const cliResumeService = new CliResumeService(
    historyService,
    cliResumeProbeScheduler,
    cliResumeCwdResolver,
    resolveSingleCliResumeTarget,
  );

  const resolveMoveCommandTargets = (
    elementOrArgs?: unknown,
  ): { sessions: SessionSummary[]; invalidCount: number; direct: boolean } => {
    if (hasDirectFsPathArg(elementOrArgs)) {
      const session = resolveSessionFromElementOrFsPath(historyService, elementOrArgs);
      return { sessions: session ? [session] : [], invalidCount: session ? 0 : 1, direct: true };
    }

    const targets = resolveTargets(elementOrArgs);
    if (targets.length > 0) {
      const selected = collectSessionSelection(targets);
      return { sessions: selected.sessions, invalidCount: selected.invalidCount, direct: false };
    }

    const fallback = resolveSessionFromElementOrActive(historyService, transcriptProvider.scheme, elementOrArgs);
    return { sessions: fallback ? [fallback] : [], invalidCount: fallback ? 0 : 1, direct: false };
  };

  const resolveCodexConversationId = (session: SessionSummary): string | null => {
    return resolveExtensionResumeSessionId(session, "codex");
  };

  const buildCodexConversationUri = (conversationId: string): vscode.Uri =>
    // URI format accepted by the Codex custom editor.
    vscode.Uri.from({
      scheme: OPENAI_CODEX_URI_SCHEME,
      authority: OPENAI_CODEX_URI_AUTHORITY,
      path: `/local/${conversationId}`,
    });

  const openSessionInOpenAiCodex = async (session: SessionSummary): Promise<boolean> => {
    const conversationId = resolveCodexConversationId(session);
    if (!conversationId) {
      void vscode.window.showErrorMessage(t("app.resumeSessionInCodexNoSessionId"));
      return false;
    }

    // Show a clear message when the target extension is not installed.
    const codexExtension = vscode.extensions.getExtension(OPENAI_CODEX_EXTENSION_ID);
    if (!codexExtension) {
      void vscode.window.showErrorMessage(t("app.resumeSessionInCodexMissingExtension"));
      return false;
    }

    try {
      await codexExtension.activate();
    } catch {
      void vscode.window.showErrorMessage(t("app.resumeSessionInCodexFailed"));
      return false;
    }

    const resumeTarget = getConfig().resumeOpenTarget;
    if (resumeTarget === "panel") {
      const conversationUri = buildCodexConversationUri(conversationId);
      try {
        await vscode.commands.executeCommand(
          "vscode.openWith",
          conversationUri,
          OPENAI_CODEX_CUSTOM_EDITOR_VIEW_TYPE,
          { preview: false, preserveFocus: false },
        );
        return true;
      } catch {
        void vscode.window.showErrorMessage(t("app.resumeSessionInCodexFailed"));
        return false;
      }
    }

    // Default behavior: resume in the sidebar via onUri deep link.
    try {
      const deepLink = vscode.Uri.parse(`${vscode.env.uriScheme}://${OPENAI_CODEX_EXTENSION_ID}/local/${conversationId}`);
      const opened = await vscode.env.openExternal(deepLink);
      if (opened) return true;
    } catch {
      // Failures are reported by the common error path below.
    }

    void vscode.window.showErrorMessage(t("app.resumeSessionInCodexFailed"));
    return false;
  };

  const resolveClaudeSessionId = (session: SessionSummary): string | null => {
    return resolveExtensionResumeSessionId(session, "claude");
  };

  const openSessionInClaudeCode = async (session: SessionSummary): Promise<boolean> => {
    if (session.source !== "claude") {
      void vscode.window.showErrorMessage(t("app.resumeSessionInClaudeWrongSource"));
      return false;
    }

    const sessionId = resolveClaudeSessionId(session);
    if (!sessionId) {
      void vscode.window.showErrorMessage(t("app.resumeSessionInClaudeNoSessionId"));
      return false;
    }

    const claudeExtension = vscode.extensions.getExtension(CLAUDE_CODE_EXTENSION_ID);
    if (!claudeExtension) {
      void vscode.window.showErrorMessage(t("app.resumeSessionInClaudeMissingExtension"));
      return false;
    }

    try {
      await claudeExtension.activate();
      await vscode.commands.executeCommand(CLAUDE_CODE_OPEN_COMMAND, sessionId);
      return true;
    } catch {
      void vscode.window.showErrorMessage(t("app.resumeSessionInClaudeFailed"));
      return false;
    }
  };

  const sourceDisplayLabel = (source: "codex" | "claude"): string =>
    source === "claude" ? t("history.filter.source.claude") : t("history.filter.source.codex");

  const resolveDefaultHandoffTargetForSource = (source: SessionSummary["source"]): HandoffTarget =>
    source === "claude" ? "codex" : "claude";

  const ensureCodexToClaudeHandoffReady = (session: SessionSummary): boolean => {
    if (!getConfig().handoffEnabled) {
      void vscode.window.showErrorMessage(t("handoff.disabled"));
      return false;
    }

    if (session.source !== "codex") {
      void vscode.window.showErrorMessage(
        t("handoff.wrongSource", sourceDisplayLabel("codex"), sourceDisplayLabel("claude")),
      );
      return false;
    }
    return true;
  };

  const openHandoffInClaude = async (handoff: HandoffResult): Promise<boolean> => {
    const claudeExtension = vscode.extensions.getExtension(CLAUDE_CODE_EXTENSION_ID);
    if (!claudeExtension) return false;

    try {
      await claudeExtension.activate();
      const commands = new Set(await vscode.commands.getCommands(true));
      if (!commands.has(CLAUDE_CODE_OPEN_COMMAND) || !await canReuseHandoffFile(context.globalStorageUri, handoff)) return false;
      await vscode.commands.executeCommand(CLAUDE_CODE_OPEN_COMMAND, undefined, handoff.promptText);
      return true;
    } catch {
      return false;
    }
  };

  const openHandoffDocument = async (location: HandoffLocation): Promise<boolean> => {
    try {
      if (!await canReuseHandoffFile(context.globalStorageUri, location)) throw new Error("Handoff is unavailable.");
      await vscode.window.showTextDocument(location.handoffUri, { preview: false });
      return true;
    } catch {
      void vscode.window.showErrorMessage(t("handoff.openFileFailed"));
      return false;
    }
  };

  const copyHandoffPrompt = async (handoff: HandoffResult): Promise<boolean> => {
    try {
      if (!await canReuseHandoffFile(context.globalStorageUri, handoff)) return false;
      await vscode.env.clipboard.writeText(handoff.promptText);
      return true;
    } catch {
      return false;
    }
  };

  const copyHandoffPath = async (handoff: HandoffResult): Promise<boolean> => {
    try {
      if (!await canReuseHandoffFile(context.globalStorageUri, handoff)) return false;
      await vscode.env.clipboard.writeText(handoff.handoffPath);
      return true;
    } catch {
      return false;
    }
  };

  const showHandoffActions = async (message: string, handoff: HandoffResult): Promise<void> => {
    const openAction = t("handoff.action.openFile");
    const copyPromptAction = t("handoff.action.copyPrompt");
    const copyPathAction = t("handoff.action.copyPath");
    const choice = await vscode.window.showInformationMessage(
      message,
      openAction,
      copyPromptAction,
      copyPathAction,
    );
    if (choice === openAction) {
      await openHandoffDocument(handoff);
      return;
    }
    if (choice === copyPromptAction) {
      if (await copyHandoffPrompt(handoff)) {
        void vscode.window.showInformationMessage(t("handoff.copyPromptDone"));
      } else {
        void vscode.window.showErrorMessage(t("handoff.copyPromptFailed"));
      }
      return;
    }
    if (choice === copyPathAction) {
      if (await copyHandoffPath(handoff)) {
        void vscode.window.showInformationMessage(t("handoff.copyPathDone"));
      } else {
        void vscode.window.showErrorMessage(t("handoff.copyPathFailed"));
      }
    }
  };

  const showHandoffPromptCopied = async (message: string, handoff: HandoffResult): Promise<void> => {
    const openAction = t("handoff.action.openFile");
    const choice = await vscode.window.showInformationMessage(message, openAction);
    if (choice === openAction) await openHandoffDocument(handoff);
  };

  const resolveSourceSessionsRootForHandoff = (
    session: SessionSummary,
    cfg: CodexHistoryViewerConfig,
  ): string => session.source === "antigravity" ? session.storage.rootPath : session.source === "claude" ? cfg.claudeSessionsRoot : cfg.sessionsRoot;

  const isProjectKeyInside = (candidateKey: string, parentKey: string): boolean => {
    if (!candidateKey || !parentKey) return false;
    if (candidateKey === parentKey) return true;
    if (parentKey === "/" || /^[a-z]:\/$/i.test(parentKey)) return candidateKey.startsWith(parentKey);
    return candidateKey.startsWith(`${parentKey}/`);
  };

  const buildHandoffPathRewriteMappings = (
    recordedCwd: string,
    displayCwd: string,
    relocationSources: readonly ProjectAssociation[],
  ): HandoffPathRewriteContext["mappings"] => {
    const recordedKey = normalizeProjectKey(recordedCwd);
    const mappings: { sourceCwd: string; targetCwd: string }[] = [];
    const seen = new Set<string>();
    const addMapping = (sourceCwd: string, targetCwd: string): void => {
      const sourceKey = normalizeProjectKey(sourceCwd);
      const targetKey = normalizeProjectKey(targetCwd);
      if (!sourceKey || !targetKey || sourceKey === targetKey) return;
      const key = `${sourceKey}\n${targetKey}`;
      if (seen.has(key)) return;
      seen.add(key);
      mappings.push({ sourceCwd, targetCwd });
    };

    addMapping(recordedCwd, displayCwd);
    for (const entry of relocationSources) {
      const sourceKey = normalizeProjectKey(entry.sourceCwd);
      if (!isProjectKeyInside(sourceKey, recordedKey)) continue;
      addMapping(entry.sourceCwd, entry.targetCwd);
    }
    return mappings;
  };

  const buildHandoffPathRewriteContext = (session: SessionSummary): HandoffPathRewriteContext => {
    const recordedCwd = typeof session.meta.cwd === "string" ? session.meta.cwd.trim() : "";
    if (!recordedCwd) return { mode: "recorded", recordedCwd: null, displayCwd: null, mappings: [] };

    const association = projectAssociationStore.getBySourceCwd(recordedCwd);
    const displayCwd = projectAssociationStore.getDisplayCwd(recordedCwd);
    if (
      association?.mode !== "relocate" ||
      !displayCwd ||
      normalizeProjectKey(recordedCwd) === normalizeProjectKey(displayCwd)
    ) {
      return { mode: "recorded", recordedCwd, displayCwd: recordedCwd, mappings: [] };
    }

    const relocationSources = projectAssociationStore.getRelocationSourcesForTargetCwd(displayCwd);
    const mappings = buildHandoffPathRewriteMappings(recordedCwd, displayCwd, relocationSources);
    return {
      mode: "relocated",
      recordedCwd,
      displayCwd,
      mappings,
    };
  };

  const isExistingHandoffStale = async (
    metadataUri: vscode.Uri,
    pathRewrite: HandoffPathRewriteContext,
  ): Promise<boolean> => {
    const metadata = await readHandoffMetadata(metadataUri);
    return isHandoffPathRewriteStale(metadata, pathRewrite);
  };

  const buildExistingHandoffResult = (
    session: SessionSummary,
    target: HandoffTarget,
    location: HandoffLocation,
  ): HandoffResult => ({
    directoryUri: location.directoryUri,
    handoffUri: location.handoffUri,
    metadataUri: location.metadataUri,
    handoffPath: location.handoffPath,
    promptText: buildHandoffPrompt(location.handoffPath),
    source: session.source,
    target,
    createdAtIso: new Date().toISOString(),
  });

  const confirmExistingHandoffReuse = async (stale: boolean): Promise<"reuse" | "recreate" | "cancel"> => {
    const reuseAction = t("handoff.action.useExistingFile");
    const recreateAction = t("handoff.action.recreateFile");
    const choice = stale
      ? await vscode.window.showWarningMessage(t("handoff.staleConfirm"), recreateAction, reuseAction)
      : await vscode.window.showInformationMessage(t("handoff.existingConfirm"), reuseAction, recreateAction);
    if (choice === reuseAction) return "reuse";
    if (choice === recreateAction) return "recreate";
    return "cancel";
  };

  const confirmStaleHandoffOpen = async (): Promise<"recreate" | "openExisting" | "cancel"> => {
    const recreateAction = t("handoff.action.recreateAndOpenFile");
    const openExistingAction = t("handoff.action.openExistingFile");
    const choice = await vscode.window.showWarningMessage(t("handoff.staleOpenConfirm"), recreateAction, openExistingAction);
    if (choice === recreateAction) return "recreate";
    if (choice === openExistingAction) return "openExisting";
    return "cancel";
  };

  const selectHandoffSafely = async (options: Parameters<typeof selectCurrentHandoffLocation>[0]): Promise<HandoffSelection | undefined> => {
    try { return await selectCurrentHandoffLocation(options); }
    catch {
      void vscode.window.showErrorMessage(t("handoff.createFailed"));
      return undefined;
    }
  };

  const prepareHandoff = async (
    session: SessionSummary,
    target: HandoffTarget,
    options?: { existing?: "confirm" | "reuse"; selection?: HandoffSelection },
  ): Promise<HandoffResult | null> => {
    const latestConfig = getConfig();
    const sourceSessionsRoot = resolveSourceSessionsRootForHandoff(session, latestConfig);
    const selection = options?.selection ?? await selectHandoffSafely({
      globalStorageUri: context.globalStorageUri,
      session,
      sourceSessionsRoot,
      target,
    });
    if (!selection) return null;
    const { location } = selection;
    const pathRewrite = buildHandoffPathRewriteContext(session);

    if (await canReuseHandoffFile(context.globalStorageUri, location)) {
      const stale = await isExistingHandoffStale(location.metadataUri, pathRewrite);
      if (options?.existing === "reuse" && !stale && await canReuseHandoffFile(context.globalStorageUri, location)) return buildExistingHandoffResult(session, target, location);
      const choice = options?.existing === "reuse" ? "recreate" : await confirmExistingHandoffReuse(stale);
      if (choice === "cancel") return null;
      if (choice === "reuse" && await canReuseHandoffFile(context.globalStorageUri, location)) return buildExistingHandoffResult(session, target, location);
    }

    try {
      return await createHandoff({
        globalStorageUri: context.globalStorageUri,
        session,
        target,
        sourceSessionsRoot,
        pathRewrite,
        selection,
        sessionInventory:
          historyService.getIndex().historySources ?? historyService.getIndex().sessions,
      });
    } catch {
      void vscode.window.showErrorMessage(t("handoff.createFailed"));
      return null;
    }
  };

  const refreshHandoffStorageState = async (): Promise<void> => {
    await refreshStorageStats();
    statusProvider.refresh();
  };
  const nativeHandoffActions = new AntigravityHandoffActions({
    globalStorageUri: context.globalStorageUri, history: historyService,
    sourceRoot: session => resolveSourceSessionsRootForHandoff(session, getConfig()), pathRewrite: buildHandoffPathRewriteContext, refreshStorage: refreshHandoffStorageState,
  });
  context.subscriptions.push(nativeHandoffActions);

  const openSessionHandoff = async (elementOrArgs?: unknown): Promise<boolean> => {
    const session = resolveSingleSessionTarget(elementOrArgs);
    if (!session) return false;
    if (session.source === "antigravity") return nativeHandoffActions.run(session, null, "open");
    if (!getConfig().handoffEnabled) {
      void vscode.window.showErrorMessage(t("handoff.disabled"));
      return false;
    }

    const latestConfig = getConfig();
    const selection = await selectHandoffSafely({
      globalStorageUri: context.globalStorageUri,
      session,
      sourceSessionsRoot: resolveSourceSessionsRootForHandoff(session, latestConfig),
    });
    if (!selection) return false;
    const { location } = selection;
    const target = resolveDefaultHandoffTargetForSource(session.source);
    const pathRewrite = buildHandoffPathRewriteContext(session);
    if (!await canReuseHandoffFile(context.globalStorageUri, location)) {
      const createAction = t("handoff.action.createFile");
      const choice = await vscode.window.showInformationMessage(t("handoff.sessionMissing"), createAction);
      if (choice !== createAction) return false;

      const handoff = await prepareHandoff(session, target, { existing: "reuse", selection });
      if (!handoff) return false;
      await refreshHandoffStorageState();
      return openHandoffDocument(handoff);
    }

    if (await isExistingHandoffStale(location.metadataUri, pathRewrite)) {
      const choice = await confirmStaleHandoffOpen();
      if (choice === "cancel") return false;
      if (choice === "recreate") {
        const handoff = await prepareHandoff(session, target, { existing: "reuse", selection });
        if (!handoff) return false;
        await refreshHandoffStorageState();
        return openHandoffDocument(handoff);
      }
    }

    return openHandoffDocument(location);
  };

  const copyHandoffPromptToClipboard = async (elementOrArgs?: unknown): Promise<boolean> => {
    const session = resolveSingleSessionTarget(elementOrArgs);
    if (!session) return false;
    if (session.source === "antigravity") return nativeHandoffActions.run(session, null, "copyPrompt");
    if (!getConfig().handoffEnabled) {
      void vscode.window.showErrorMessage(t("handoff.disabled"));
      return false;
    }

    const target = resolveDefaultHandoffTargetForSource(session.source);
    const latestConfig = getConfig();
    const selection = await selectHandoffSafely({
      globalStorageUri: context.globalStorageUri,
      session,
      sourceSessionsRoot: resolveSourceSessionsRootForHandoff(session, latestConfig),
      target,
    });
    if (!selection) return false;
    const existed = await canReuseHandoffFile(context.globalStorageUri, selection.location);
    const handoff = await prepareHandoff(session, target, { existing: "reuse", selection });
    if (!handoff) return false;
    await refreshHandoffStorageState();

    if (await copyHandoffPrompt(handoff)) {
      await showHandoffPromptCopied(t(existed ? "handoff.copyPromptDone" : "handoff.copyPromptCreatedDone"), handoff);
      return true;
    }

    void vscode.window.showErrorMessage(t("handoff.copyPromptFailed"));
    return false;
  };

  const copyHandoffPathToClipboard = async (elementOrArgs?: unknown): Promise<boolean> => {
    const session = resolveSingleSessionTarget(elementOrArgs);
    if (!session || session.storage.archiveState !== "active") return false;
    if (session.source === "antigravity") return nativeHandoffActions.run(session, null, "copyPath");
    if (!getConfig().handoffEnabled) {
      void vscode.window.showErrorMessage(t("handoff.disabled"));
      return false;
    }

    const target = resolveDefaultHandoffTargetForSource(session.source);
    const latestConfig = getConfig();
    const selection = await selectHandoffSafely({
      globalStorageUri: context.globalStorageUri,
      session,
      sourceSessionsRoot: resolveSourceSessionsRootForHandoff(session, latestConfig),
      target,
    });
    if (!selection) return false;
    const { location } = selection;
    const existed = await canReuseHandoffFile(context.globalStorageUri, location);
    let reusable = existed && !await isExistingHandoffStale(location.metadataUri, buildHandoffPathRewriteContext(session));
    let handoff = await prepareHandoff(session, target, { existing: "reuse", selection });
    if (!handoff) return false;
    if (!await canReuseHandoffFile(context.globalStorageUri, handoff)) {
      reusable = false;
      handoff = await prepareHandoff(session, target, { existing: "reuse", selection });
      if (!handoff || !await canReuseHandoffFile(context.globalStorageUri, handoff)) return false;
    }
    if (!reusable) await refreshHandoffStorageState();

    try {
      if (!(await copyHandoffPath(handoff))) {
        void vscode.window.showErrorMessage(t("handoff.copyPathFailed"));
        return false;
      }
      await showHandoffPromptCopied(t(reusable ? "handoff.copyPathDone" : "handoff.copyPathCreatedDone"), handoff);
      return true;
    } catch {
      void vscode.window.showErrorMessage(t("handoff.copyPathFailed"));
      return false;
    }
  };

  const createHandoffFileForSession = async (elementOrArgs?: unknown): Promise<boolean> => {
    const session = resolveSingleSessionTarget(elementOrArgs);
    if (!session) return false;
    if (session.source === "antigravity") return nativeHandoffActions.run(session, null, "create");
    if (!getConfig().handoffEnabled) {
      void vscode.window.showErrorMessage(t("handoff.disabled"));
      return false;
    }

    const target = resolveDefaultHandoffTargetForSource(session.source);
    const handoff = await prepareHandoff(session, target);
    if (!handoff) return false;
    await refreshHandoffStorageState();
    await showHandoffActions(t("handoff.fileReady"), handoff);
    return true;
  };

  const runHandoffToClaude = async (elementOrArgs: unknown): Promise<boolean> => {
    const session = resolveSingleSessionTarget(elementOrArgs);
    if (!session) return false;
    if (session.source === "antigravity") return nativeHandoffActions.run(session, "claude", "dispatch");
    if (!ensureCodexToClaudeHandoffReady(session)) return false;

    const handoff = await prepareHandoff(session, "claude");
    if (!handoff) return false;
    await refreshHandoffStorageState();

    const opened = await openHandoffInClaude(handoff);
    await showHandoffActions(opened ? t("handoff.claudeOpened") : t("handoff.claudeFallback"), handoff);
    return true;
  };

  const normalizeTags = (values: readonly string[]): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const value of values) {
      const tag = String(value ?? "").trim();
      if (!tag) continue;
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(tag);
      if (out.length >= 12) break;
    }
    return out;
  };

  const setHasSearchResultsContext = (value: boolean): void => {
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.hasSearchResults", value);
  };

  const updateHasSearchPresetsContext = (): void => {
    void vscode.commands.executeCommand("setContext", "codexHistoryViewer.hasSearchPresets", searchPresetStore.getAll().length > 0);
  };

  updateHasSearchPresetsContext();

  let cacheMaintenanceQueue: Promise<void> = Promise.resolve();
  let codexAgentRunsActivationGeneration = 0;
  let codexAgentMetadataPartialWarningShown = false;

  const activateCodexAgentRunsPresentation = (): void => {
    codexAgentRuns.setPresentationEnabled(true);
    if (!codexAgentRuns.isPresentationEnabled()) {
      throw new Error("Codex agent graph activation was superseded.");
    }
  };

  const notifyCodexAgentMetadataPartial = (failed: number): void => {
    if (failed <= 0 || codexAgentMetadataPartialWarningShown) return;
    codexAgentMetadataPartialWarningShown = true;
    void vscode.window.showWarningMessage(t("codexAgentRuns.metadataPartial"));
  };

  const hasSameCodexAgentRunsInventoryConfig = (
    left: CodexHistoryViewerConfig,
    right: CodexHistoryViewerConfig,
  ): boolean =>
    left.sessionsRoot === right.sessionsRoot &&
    left.codexArchivedSessionsRoot === right.codexArchivedSessionsRoot &&
    left.claudeSessionsRoot === right.claudeSessionsRoot &&
    left.enableCodexSource === right.enableCodexSource &&
    left.enableCodexArchivedSessions === right.enableCodexArchivedSessions &&
    (left.enableCodexCompressedSessions === true) === (right.enableCodexCompressedSessions === true) &&
    left.enableClaudeSource === right.enableClaudeSource;

  const hasSameHistoryIndexConfig = (
    left: CodexHistoryViewerConfig,
    right: CodexHistoryViewerConfig,
  ): boolean =>
    hasSameCodexAgentRunsInventoryConfig(left, right) &&
    (left.enableAntigravitySource === true) === (right.enableAntigravitySource === true) &&
    JSON.stringify(left.antigravitySessionsRoots ?? []) === JSON.stringify(right.antigravitySessionsRoots ?? []) &&
    left.previewMaxMessages === right.previewMaxMessages &&
    left.historyDateBasis === right.historyDateBasis &&
    left.historyTitleSource === right.historyTitleSource;

  const ensureCodexAgentMetadataForCurrentConfig = async (
    activationGeneration: number,
    showProgress: boolean,
  ): Promise<void> => {
    if (!getConfig().agentRunsEnabled || historyService.hasCompleteCodexAgentMetadata()) return;
    const run = async (progress?: vscode.Progress<{ message?: string; increment?: number }>): Promise<void> => {
      const result = await historyService.ensureCodexAgentMetadata({
        shouldApply: () =>
          activationGeneration === codexAgentRunsActivationGeneration && getConfig().agentRunsEnabled,
        onProgress: (completed, total) => {
          if (total > 0) progress?.report({ message: `${completed} / ${total}` });
        },
      });
      if (result.cancelled) return;
      notifyCodexAgentMetadataPartial(result.failed);
    };
    if (showProgress) {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: t("codexAgentRuns.preparingMetadata") },
        run,
      );
    } else {
      await run();
    }
  };

  const handleCodexAgentRunsConfigurationChange = async (): Promise<void> => {
    const activationGeneration = ++codexAgentRunsActivationGeneration;
    const activationConfig = getConfig();
    const historyConfigurationGeneration = historyConfigurationRefreshGeneration;
    const isCurrentActivationRequest = (): boolean => {
      const currentConfig = getConfig();
      return (
        activationGeneration === codexAgentRunsActivationGeneration &&
        historyConfigurationGeneration === historyConfigurationRefreshGeneration &&
        activationConfig.agentRunsEnabled &&
        currentConfig.agentRunsEnabled &&
        hasSameCodexAgentRunsInventoryConfig(activationConfig, currentConfig)
      );
    };
    const getHistoryConfigurationRefreshState = (): "stale" | "pending" | "failed" | "ready" => {
      if (historyConfigurationGeneration !== historyConfigurationRefreshGeneration) return "stale";
      if (pendingHistoryConfigurationRefreshGeneration !== null) return "pending";
      if (failedHistoryConfigurationRefreshGeneration === historyConfigurationGeneration) return "failed";
      return "ready";
    };
    const isCurrentActivation = (): boolean =>
      isCurrentActivationRequest() && getHistoryConfigurationRefreshState() === "ready";
    historyService.updateConfig(activationConfig);
    if (!activationConfig.agentRunsEnabled) {
      codexAgentRuns.setPresentationEnabled(false);
      chatPanels.setCodexAgentRunsLoading(false);
      codexAgentRuns.invalidate();
      refreshViews();
      chatPanels.refreshCodexAgentRuns();
      return;
    }
    const initialHistoryConfigurationRefreshState = getHistoryConfigurationRefreshState();
    if (initialHistoryConfigurationRefreshState === "pending") {
      codexAgentRuns.setPresentationEnabled(false);
      chatPanels.setCodexAgentRunsLoading(true);
      refreshViews();
      chatPanels.refreshCodexAgentRuns();
      return;
    }
    if (initialHistoryConfigurationRefreshState === "stale") return;
    const requiresHistoryRefresh =
      initialHistoryConfigurationRefreshState === "failed" ||
      !historyService.isCurrentIndexForConfig(activationConfig);
    const indexReadyAtStart = !requiresHistoryRefresh;
    const requiresBackfill =
      indexReadyAtStart && !historyService.hasCompleteCodexAgentMetadata();
    let preparationFailed = false;
    try {
      if (indexReadyAtStart && !requiresBackfill) {
        activateCodexAgentRunsPresentation();
      } else {
        codexAgentRuns.setPresentationEnabled(false);
      }
      chatPanels.setCodexAgentRunsLoading(!indexReadyAtStart || requiresBackfill);
      let queued: Promise<void>;
      if (requiresHistoryRefresh) {
        queued = refreshHistoryIndexWithResult(false).then(result => {
          if (!result.coreInventoryComplete) throw new HistoryInventoryIncompleteError();
        });
      } else {
        queued = historyRefreshQueue.then(
          () => ensureCodexAgentMetadataForCurrentConfig(activationGeneration, requiresBackfill),
          () => ensureCodexAgentMetadataForCurrentConfig(activationGeneration, requiresBackfill),
        );
        historyRefreshQueue = queued.catch(() => undefined);
      }
      await queued;
      if (
        !requiresHistoryRefresh &&
        isCurrentActivation() &&
        historyService.isCurrentIndexForConfig(activationConfig)
      ) {
        activateCodexAgentRunsPresentation();
      }
    } catch (error) {
      preparationFailed = true;
      logger.debug(`codexAgentRuns activation failed error=${sanitizeDebugError(error)}`);
      if (isCurrentActivationRequest()) {
        codexAgentRuns.setPresentationEnabled(false);
        codexAgentRuns.invalidate();
        refreshViews();
        chatPanels.handleCodexAgentRunsLoadFailure();
        void vscode.window.showErrorMessage(t("codexAgentRuns.loadFailed"));
      }
    } finally {
      if (isCurrentActivationRequest()) {
        if (preparationFailed) {
          chatPanels.setCodexAgentRunsLoading(false);
        } else if (requiresHistoryRefresh) {
          refreshViews();
          chatPanels.refreshCodexAgentRuns();
        } else if (!requiresHistoryRefresh) {
          const historyConfigurationRefreshState = getHistoryConfigurationRefreshState();
          if (historyConfigurationRefreshState === "failed") {
            codexAgentRuns.setPresentationEnabled(false);
            codexAgentRuns.invalidate();
            refreshViews();
            chatPanels.handleCodexAgentRunsLoadFailure();
            chatPanels.setCodexAgentRunsLoading(false);
          } else if (historyConfigurationRefreshState === "pending") {
            codexAgentRuns.setPresentationEnabled(false);
            chatPanels.setCodexAgentRunsLoading(true);
            refreshViews();
            chatPanels.refreshCodexAgentRuns();
          } else if (
            isCurrentActivation() &&
            historyService.isCurrentIndexForConfig(activationConfig) &&
            codexAgentRuns.isPresentationEnabled()
          ) {
            chatPanels.setCodexAgentRunsLoading(false);
            refreshViews();
            chatPanels.refreshCodexAgentRuns();
          } else {
            codexAgentRuns.setPresentationEnabled(false);
            chatPanels.setCodexAgentRunsLoading(true);
            refreshViews();
            chatPanels.refreshCodexAgentRuns();
          }
        }
      }
    }
  };
  const runCodexAgentRunsConfigurationChange = (scope: string): void => {
    void handleCodexAgentRunsConfigurationChange().then(
      () => undefined,
      (error) => {
        logger.debug(`codexAgentRuns.${scope} failed error=${sanitizeDebugError(error)}`);
        try {
          if (!getConfig().agentRunsEnabled) return;
          codexAgentRuns.setPresentationEnabled(false);
          codexAgentRuns.invalidate();
          refreshViews();
          chatPanels.handleCodexAgentRunsLoadFailure();
          chatPanels.setCodexAgentRunsLoading(false);
        } catch (settlementError) {
          logger.debug(
            `codexAgentRuns.${scope} settlement failed error=${sanitizeDebugError(settlementError)}`,
          );
        }
      },
    );
  };

  const isCurrentAgentRunsHistoryIndex = (
    config: CodexHistoryViewerConfig,
    activationGeneration: number,
  ): boolean => {
    const currentConfig = getConfig();
    return (
      config.agentRunsEnabled &&
      activationGeneration === codexAgentRunsActivationGeneration &&
      currentConfig.agentRunsEnabled &&
      hasSameCodexAgentRunsInventoryConfig(config, currentConfig) &&
      historyService.isCurrentIndexForConfig(config)
    );
  };

  const transitionAgentRunsToMatchingIndexLoading = (
    config: CodexHistoryViewerConfig,
    activationGeneration: number,
  ): boolean => {
    const currentConfig = getConfig();
    if (
      !config.agentRunsEnabled ||
      activationGeneration !== codexAgentRunsActivationGeneration ||
      !currentConfig.agentRunsEnabled ||
      (
        hasSameCodexAgentRunsInventoryConfig(config, currentConfig) &&
        historyService.isCurrentIndexForConfig(currentConfig)
      )
    ) {
      return false;
    }
    codexAgentRuns.setPresentationEnabled(false);
    chatPanels.setCodexAgentRunsLoading(true);
    refreshViews();
    chatPanels.refreshCodexAgentRuns();
    return true;
  };

  const discardStaleAgentRunsRefresh = (
    config: CodexHistoryViewerConfig,
    activationGeneration: number,
  ): void => {
    if (transitionAgentRunsToMatchingIndexLoading(config, activationGeneration)) return;
    codexAgentRuns.invalidate();
    chatPanels.refreshCodexAgentRuns();
  };

  const isPendingMoveAbsent = async (move: PendingSessionMove, index: HistoryIndex): Promise<boolean> => {
    const roots = index.sourceInventoryStates.codex.allowedRoots;
    const original = uncompressedSessionPath(move.oldFsPath), destination = uncompressedSessionPath(move.newFsPath);
    if (!roots.some(root => isPathInsideRoot(original, root)) || !roots.some(root => isPathInsideRoot(destination, root)) ||
        (index.historySources ?? index.sessions).some(session => session.source === "codex" && session.identityKey === move.identityKey)) {
      return false;
    }
    const missing = await Promise.all([original, `${original}.zst`, destination, `${destination}.zst`].map(async fsPath => {
      try {
        await fs.lstat(fsPath);
        return false;
      } catch (error) {
        return (error as NodeJS.ErrnoException).code === "ENOENT";
      }
    }));
    return missing.every(Boolean);
  };

  const finalizeAdoptedHistoryIndex = async (
    config: CodexHistoryViewerConfig,
    activationGeneration: number,
    options: { refreshStorage: boolean; refreshResult?: HistoryRefreshResult; deferSessionReferenceReconciliation?: boolean;
      scannedSessionMoves?: ReadonlyMap<string, PendingSessionMove> },
  ): Promise<number> => {
    if (options.refreshResult && !options.refreshResult.coreInventoryComplete) return activationGeneration;
    const indexGenerationBeforeAgentFinalization = historyService.getIndexGeneration();
    if (isCurrentAgentRunsHistoryIndex(config, activationGeneration)) {
      try {
        if (!historyService.hasCompleteCodexAgentMetadata()) {
          await ensureCodexAgentMetadataForCurrentConfig(activationGeneration, false);
        }
        if (!isCurrentAgentRunsHistoryIndex(config, activationGeneration)) {
          discardStaleAgentRunsRefresh(config, activationGeneration);
        } else {
          activateCodexAgentRunsPresentation();
          chatPanels.setCodexAgentRunsLoading(false);
          chatPanels.refreshCodexAgentRuns();
        }
      } catch (error) {
        logger.debug(`codexAgentRuns refresh activation failed error=${sanitizeDebugError(error)}`);
        codexAgentRuns.setPresentationEnabled(false);
        if (isCurrentAgentRunsHistoryIndex(config, activationGeneration)) {
          chatPanels.setCodexAgentRunsLoading(false);
          chatPanels.handleCodexAgentRunsLoadFailure();
          void vscode.window.showErrorMessage(t("codexAgentRuns.loadFailed"));
        } else {
          discardStaleAgentRunsRefresh(config, activationGeneration);
        }
      }
    } else {
      discardStaleAgentRunsRefresh(config, activationGeneration);
    }
    if (!historyService.isCurrentIndexForConfig(config)) return activationGeneration;
    historyInsightsPanels.refreshCodexRolloutMainlines();
    fileChangeHistoryPanels.refreshCodexRolloutMainlines();
    const inheritanceIndex = historyService.getIndex();
    const inheritedMetadata = options.deferSessionReferenceReconciliation ? undefined :
      await rolloutMetadataInheritance.reconcile(inheritanceIndex, () =>
        historyService.getIndex() === inheritanceIndex && historyService.isCurrentIndexForConfig(config));
    if (inheritedMetadata?.failed && !rolloutInheritanceFailureShown) {
      rolloutInheritanceFailureShown = true;
      void vscode.window.showErrorMessage(t("app.codexRolloutInheritanceFailed"));
    } else if (inheritedMetadata && !inheritedMetadata.pending) {
      rolloutInheritanceFailureShown = false;
    }
    if (!historyService.isCurrentIndexForConfig(config)) return activationGeneration;
    const reconcileDeferred = !options.deferSessionReferenceReconciliation && sessionReferenceReconciliationPending &&
      options.refreshResult?.inventoryComplete !== false;
    const scannedSessionMoves = options.scannedSessionMoves;
    const reconcileMoves = !!scannedSessionMoves?.size && options.refreshResult?.coreInventoryComplete === true &&
      isSourceInventoryComplete(options.refreshResult.sourceInventoryStates, "codex", config);
    const sessionStateChanged = !options.refreshResult || reconcileDeferred || reconcileMoves ||
      inheritedMetadata?.changed ||
      options.refreshResult.presentationChanged ||
      options.refreshResult.inventoryChanged ||
      historyService.getIndexGeneration() !== indexGenerationBeforeAgentFinalization;
    if (!sessionStateChanged) {
      lastHistoryRefreshAt = Date.now();
      return activationGeneration;
    }
    if (!options.deferSessionReferenceReconciliation) {
      await metadataMutationCoordinator.runExclusive(async () => {
        const index = historyService.getIndex();
        const reconciledPins = await pinStore.reconcile(index);
        for (const move of reconciledPins.moves) {
          await relocateSessionReferences(move.oldFsPath, move.newFsPath);
        }
        if (reconcileMoves && scannedSessionMoves && index === historyService.getIndex() &&
            historyService.isCurrentIndexForConfig(config)) {
          const pinKeys = new Set(pinStore.getAll().map(pin => pin.cacheKey));
          for (const [key, move] of scannedSessionMoves) {
            if (pendingSessionMoves.get(key) !== move) continue;
            const settled = !pinKeys.has(key) || !!findSessionHistorySource(index, key) || await isPendingMoveAbsent(move, index);
            if (settled && pendingSessionMoves.get(key) === move && index === historyService.getIndex() &&
                hasSameHistoryIndexConfig(config, getConfig()) && historyService.isCurrentIndexForConfig(config)) {
              pendingSessionMoves.delete(key);
            }
          }
        }
      });
      await hiddenSessionStore.reconcile(historyService.getIndex());
      if (!historyService.isCurrentIndexForConfig(config)) return activationGeneration;
      await chatPanels.closeMissingPanels();
      if (!historyService.isCurrentIndexForConfig(config)) return activationGeneration;
      if (reconcileDeferred && !inheritedMetadata?.pending && !inheritedMetadata?.failed) {
        sessionReferenceReconciliationPending = false;
      }
    }
    chatPanels.refreshCodexRolloutNotices();
    if (getConfig().branchNavigationEnabled) {
      chatPanels.refreshBranchNavigation();
    }
    if (options.refreshStorage) await refreshStorageStats();
    lastHistoryRefreshAt = Date.now();
    return activationGeneration;
  };

  const performHistoryIndexRefresh = async (
    forceRebuildCache: boolean,
  ): Promise<{ config: CodexHistoryViewerConfig; activationGeneration: number; refreshResult: HistoryRefreshResult }> => {
    const latestConfig = getConfig();
    const agentRunsActivationGeneration = codexAgentRunsActivationGeneration;
    historyService.updateConfig(latestConfig);
    await applyHistoryFilterState(
      () => {
        const constrainedSource = resolveConstrainedHistorySourceFilter(historySourceFilter, latestConfig);
        return {
          date: historyFilter,
          projects: historyProjectSelection,
          source: constrainedSource,
          tags: historyTagFilter,
          displayTarget: historyDisplayTarget,
        };
      },
      { persist: true, rerunSearch: false, projectScopePolicy: "preserve" },
    );
    const constrainedPinnedSource = resolveConstrainedHistorySourceFilter(pinnedSourceFilter, latestConfig);
    if (constrainedPinnedSource !== pinnedSourceFilter) {
      await applyPinnedSourceFilter(constrainedPinnedSource, { persist: true });
    } else {
      pinnedProvider.setDisplayTarget(resolveEffectivePinnedDisplayTargetValue());
      updateArchivedSessionsContext();
    }
    if (!hasSameHistoryIndexConfig(latestConfig, getConfig())) {
      return {
        config: latestConfig,
        activationGeneration: agentRunsActivationGeneration,
        refreshResult: Object.freeze({
          presentationChanged: false,
          inventoryChanged: false,
          cacheChanged: false,
          cacheWrite: "skippedIncomplete",
          unstableFileCount: 0,
          inventoryComplete: false,
          coreInventoryComplete: false,
          sourceInventoryStates: historyService.getIndex().sourceInventoryStates,
          discoveryFailureCount: 0,
        }),
      };
    }
    let refreshResult: HistoryRefreshResult;
    const scannedSessionMoves = new Map(pendingSessionMoves);
    try {
      refreshResult = await historyService.refresh({
        forceRebuildCache,
        shouldStart: () => hasSameHistoryIndexConfig(latestConfig, getConfig()),
      });
      if (refreshResult.coreInventoryComplete) markAuthoritativeHistoryIndex(latestConfig);
    } catch (error) {
      transitionAgentRunsToMatchingIndexLoading(latestConfig, agentRunsActivationGeneration);
      throw error;
    }
    const indexGenerationBeforeFinalization = historyService.getIndexGeneration();
    const completedActivationGeneration = await finalizeAdoptedHistoryIndex(
      latestConfig,
      agentRunsActivationGeneration,
      { refreshStorage: true, refreshResult, scannedSessionMoves },
    );
    const completedRefreshResult = historyService.getIndexGeneration() === indexGenerationBeforeFinalization ||
        refreshResult.presentationChanged
      ? refreshResult
      : Object.freeze({ ...refreshResult, presentationChanged: true });
    return {
      config: latestConfig,
      activationGeneration: completedActivationGeneration,
      refreshResult: completedRefreshResult,
    };
  };
  const settleAgentRunsAfterHistoryRefreshFailure = (force = false): void => {
    const currentConfig = getConfig();
    if (
      !currentConfig.agentRunsEnabled ||
      (!force && historyService.isCurrentIndexForConfig(currentConfig))
    ) {
      return;
    }
    codexAgentRuns.setPresentationEnabled(false);
    refreshViews();
    chatPanels.handleCodexAgentRunsLoadFailure();
    chatPanels.setCodexAgentRunsLoading(false);
  };
  const performCurrentHistoryIndexRefresh = async (
    forceRebuildCache: boolean,
  ): Promise<HistoryRefreshResult> => {
    let retryCount = 0;
    for (;;) {
      let completed: Awaited<ReturnType<typeof performHistoryIndexRefresh>>;
      try {
        completed = await performHistoryIndexRefresh(forceRebuildCache);
      } catch (error) {
        if (!isHistoryOperationSupersededError(error)) {
          if (pendingHistoryConfigurationRefreshGeneration === null) {
            settleAgentRunsAfterHistoryRefreshFailure();
          }
          throw error;
        }
        retryCount += 1;
        logger.debug(`history.refresh superseded retry=${retryCount}`);
        continue;
      }
      if (
        completed.activationGeneration === codexAgentRunsActivationGeneration &&
        historyService.isCurrentIndexForConfig(getConfig())
      ) {
        return completed.refreshResult;
      }
      // An incomplete scan cannot authorize the previous index. Wait for the next refresh trigger.
      if (completed.activationGeneration === codexAgentRunsActivationGeneration &&
          !completed.refreshResult.coreInventoryComplete && hasSameHistoryIndexConfig(completed.config, getConfig())) {
        return completed.refreshResult;
      }
      retryCount += 1;
      logger.debug(`history.refresh staleAfterCompletion retry=${retryCount}`);
    }
  };

  const enqueueHistoryOperation = <T>(
    operation: () => Promise<T>,
    onSuccess?: (value: T) => void,
  ): Promise<T> => {
    const nextOperation = historyRefreshQueue.then(operation, operation);
    const completedOperation = nextOperation.then((value) => {
      onSuccess?.(value);
      return value;
    });
    historyRefreshQueue = completedOperation.then(
      () => undefined,
      () => undefined,
    );
    return completedOperation;
  };

  const refreshHistoryIndexWithResult = (
    forceRebuildCache: boolean,
    preparation?: PromiseLike<unknown>,
  ): Promise<HistoryRefreshResult> => {
    const refreshConfigurationGeneration = historyConfigurationRefreshGeneration;
    return enqueueHistoryOperation(
      async () => {
        if (preparation) await preparation;
        return performCurrentHistoryIndexRefresh(forceRebuildCache);
      },
      (result) => {
        if (
          result.coreInventoryComplete &&
          refreshConfigurationGeneration === historyConfigurationRefreshGeneration
        ) {
          failedHistoryConfigurationRefreshGeneration = null;
        }
      },
    );
  };
  const refreshHistoryIndex = (
    forceRebuildCache: boolean,
    preparation?: PromiseLike<unknown>,
  ): Promise<void> =>
    refreshHistoryIndexWithResult(forceRebuildCache, preparation).then(() => undefined);

  const rebuildHistorySnapshot = (
    config: CodexHistoryViewerConfig,
    dateTime: DateTimeSettings,
    agentRunsActivationGeneration: number,
    start: Promise<vscode.CancellationToken | null>,
    onRebuilt?: (snapshot: HistoryRebuildSnapshot) => void,
  ): Promise<HistoryRebuildSnapshot> =>
    enqueueHistoryOperation(async () => {
      const token = await start;
      if (!token) throw new vscode.CancellationError();
      if (token.isCancellationRequested) throw new vscode.CancellationError();
      if (hasSameHistoryIndexConfig(config, getConfig())) {
        historyService.updateConfig(config);
      }
      const generation = historyService.getIndexGeneration();
      let snapshot: HistoryRebuildSnapshot;
      try {
        snapshot = await historyService.rebuildSnapshot(config, token, dateTime);
      } catch (error) {
        if (historyService.getIndexGeneration() !== generation) {
          refreshHistoryPresentationViews();
          chatPanels.refreshResumePresentation();
          statusProvider.refresh();
          controlProvider.refresh();
        }
        throw error;
      }
      onRebuilt?.(snapshot);
      if (snapshot.adopted) {
        markAuthoritativeHistoryIndex(snapshot.config);
        await finalizeAdoptedHistoryIndex(
          snapshot.config,
          agentRunsActivationGeneration,
          { refreshStorage: false },
        );
      }
      return snapshot;
    });

  const enqueueCacheMaintenance = <T>(operation: () => Promise<T>): Promise<T> => {
    const nextMaintenance = cacheMaintenanceQueue.then(operation, operation);
    cacheMaintenanceQueue = nextMaintenance.then(
      () => undefined,
      () => undefined,
    );
    return nextMaintenance;
  };

  const getHistorySearchRefreshState = () => ({
    queue: historyRefreshQueue,
  });

  const captureHistorySearchStartSnapshot = (): HistorySearchStartSnapshot =>
    Object.freeze({
      config: Object.freeze({ ...getConfig() }),
      refreshState: Object.freeze(getHistorySearchRefreshState()),
    });

  const createCoordinatedCacheRebuildInventory = (
    historySnapshot: HistoryRebuildSnapshot,
  ): CoordinatedCacheRebuildInventory => {
    const searchSnapshot: HistorySearchIndexSnapshot = Object.freeze({
      config: historySnapshot.config,
      index: historySnapshot.index,
      sessions: historySnapshot.sessions,
    });
    return Object.freeze({
      searchSnapshot,
      sessions: historySnapshot.sessions,
    });
  };

  const rebuildSearchIndex = async (
    progress?: vscode.Progress<{ message?: string; increment?: number }>,
    token?: vscode.CancellationToken,
    inventory?: CoordinatedCacheRebuildInventory,
    snapshotPromise?: Promise<HistorySearchIndexSnapshot | null>,
    options: { refreshStorage?: boolean } = {},
  ): Promise<void> => {
    const snapshot = inventory?.searchSnapshot ?? (snapshotPromise ? await snapshotPromise : null);
    if (token?.isCancellationRequested) throw new vscode.CancellationError();
    if (!snapshot) throw new Error(t("search.error.historyUnavailable"));
    await searchIndexService.ensureUpToDate({
      index: snapshot.index,
      sessionInventory: inventory?.sessions ?? snapshot.sessions,
      codexSessionsRoot: snapshot.config.sessionsRoot,
      codexArchivedSessionsRoot: snapshot.config.codexArchivedSessionsRoot,
      claudeSessionsRoot: snapshot.config.claudeSessionsRoot,
      includeCodex: snapshot.config.enableCodexSource,
      includeCodexArchived: snapshot.config.enableCodexArchivedSessions,
      includeClaude: snapshot.config.enableClaudeSource,
      antigravitySessionsRoots: snapshot.config.antigravitySessionsRoots,
      includeAntigravity: snapshot.config.enableAntigravitySource,
      indexToolContent: snapshot.config.searchIndexToolContent,
      token,
      progress,
      forceRebuild: true,
    });
    if (token?.isCancellationRequested) throw new vscode.CancellationError();
    if (options.refreshStorage !== false) await refreshStorageStats();
    if (token?.isCancellationRequested) throw new vscode.CancellationError();
    statusProvider.refresh();
  };

  const reloadProjectAssociationCacheForRefresh = (
    options: { followCurrentGroup?: boolean } = {},
  ): Promise<boolean> =>
    enqueueHistoryStateTransition(async () => {
      const previousFingerprint = projectAssociationStore.getPresentationFingerprint();
      projectAssociationStore.invalidateCache();
      const reconciledProjects = reconcileProjectSelection(historyProjectSelection, resolveHistoryProjectGroupKey);
      const currentGroupProjects = resolveCurrentHistoryProjectSelection(
        options.followCurrentGroup ? undefined : reconciledProjects,
      );
      const nextProjectState = restoreHistoryProjectScopeState(
        historyProjectScope,
        reconciledProjects,
        currentGroupProjects,
        options,
      );
      const changed =
        !isSameProjectSelection(historyProjectSelection, nextProjectState.projects) ||
        historyProjectScope !== nextProjectState.scope;
      if (changed) {
        const persisted = createHistoryFilterStateV3({
          date: historyFilter,
          projects: nextProjectState.projects,
          source: historySourceFilter,
          tags: historyTagFilter,
          compression: historyCompressionFilter,
          hideCodexMetadataOnly,
          displayTarget: resolveEffectiveHistoryDisplayTargetValue(),
        });
        await commitHistoryFilterState(
          persisted,
          historyDisplayTarget,
          nextProjectState.scope,
        );
      }
      historyProjectSelection = nextProjectState.projects;
      historyProjectScope = nextProjectState.scope;
      historyProjectCwd = getSingleProjectSelectionCwd(historyProjectSelection);
      historyProvider.setProjectSelection(historyProjectSelection);
      updatePinnedViewDescription();
      updateHistoryViewDescription();
      updateSearchViewDescription();
      const nextFingerprint = projectAssociationStore.getPresentationFingerprint();
      return changed || !previousFingerprint || !nextFingerprint || previousFingerprint !== nextFingerprint;
    });

  const clearVisibleSearchResults = (): void => {
    searchProvider.clear();
    setHasSearchResultsContext(false);
  };

  const refreshViews = (options?: { clearSearch?: boolean; reloadProjectAssociations?: boolean }): void => {
    const clearSearchNow = options?.clearSearch === true && searchExecution.requestClearSearch();
    if (clearSearchNow) clearVisibleSearchResults();
    if (options?.reloadProjectAssociations) {
      void reloadProjectAssociationCacheForRefresh().then(
        () => {
          refreshViews();
          chatPanels.refreshProjectAssociations();
        },
        (error) => {
          logger.debug(`history.filterState.reconcile persist failed error=${sanitizeDebugError(error)}`);
          refreshViews();
          chatPanels.refreshProjectAssociations();
        },
      );
      return;
    }
    syncProjectScopeFiltersToProviders();
    pinnedProvider.refresh();
    historyProvider.refresh();
    if (!clearSearchNow) {
      searchProvider.refresh();
      setHasSearchResultsContext(searchProvider.root !== null);
    }
    statusProvider.refresh();
  };

  const refreshHistoryPresentationViews = (): void => {
    syncProjectScopeFiltersToProviders();
    pinnedProvider.refresh();
    historyProvider.refresh();
    searchProvider.refresh();
    setHasSearchResultsContext(searchProvider.root !== null);
  };

  const applyArchiveLocationFilter = (
    nextArchiveLocation:
      | ArchiveLocationFilter
      | ((current: ArchiveLocationFilter) => ArchiveLocationFilter),
    options: { persist: boolean; rerunSearch: boolean },
  ): Promise<boolean> => applyHistoryFilterState(() => ({
    date: historyFilter,
    projects: historyProjectSelection,
    source: historySourceFilter,
    tags: historyTagFilter,
    displayTarget: historyDisplayTargetFromArchiveLocation(sanitizeArchiveLocationFilter(
      typeof nextArchiveLocation === "function"
        ? nextArchiveLocation(archiveLocationFromHistoryDisplayTarget(historyDisplayTarget))
        : nextArchiveLocation,
    )),
  }), { ...options, projectScopePolicy: "preserve" });

  const applyHistoryDisplayTarget = (
    nextDisplayTarget: HistoryDisplayTarget | ((current: HistoryDisplayTarget) => HistoryDisplayTarget),
    options: { persist: boolean; rerunSearch: boolean },
  ): Promise<boolean> => applyHistoryFilterState(() => ({
    date: historyFilter,
    projects: historyProjectSelection,
    source: historySourceFilter,
    tags: historyTagFilter,
    displayTarget: typeof nextDisplayTarget === "function"
      ? nextDisplayTarget(historyDisplayTarget)
      : nextDisplayTarget,
  }), { ...options, projectScopePolicy: "preserve" });

  const applyPinnedDisplayTarget = (
    nextDisplayTarget: HistoryDisplayTarget | ((current: HistoryDisplayTarget) => HistoryDisplayTarget),
    options: { persist: boolean },
  ): Promise<boolean> => enqueuePinnedFilterTransition(async () => {
    const currentEffective = resolveEffectivePinnedDisplayTargetValue();
    const requested = typeof nextDisplayTarget === "function"
      ? nextDisplayTarget(currentEffective)
      : nextDisplayTarget;
    const nextValue = isHistoryDisplayTarget(requested) ? requested : "activeVisible";
    const nextEffective = resolveEffectiveHistoryDisplayTarget(
      nextValue,
      pinnedSourceFilter,
      getConfig().enableCodexArchivedSessions,
    );
    if (pinnedDisplayTarget === nextValue && currentEffective === nextEffective) return false;

    if (options.persist) {
      await commitWorkspaceStateTransaction([
        { key: PINNED_DISPLAY_TARGET_PREFERENCE_KEY, value: nextValue },
        {
          key: PINNED_ARCHIVE_LOCATION_FILTER_KEY,
          value: archiveLocationFromHistoryDisplayTarget(nextValue),
        },
      ]);
    }

    pinnedDisplayTarget = nextValue;
    pinnedProvider.setDisplayTarget(nextEffective);
    pinnedProvider.refresh();
    updateArchivedSessionsContext();
    updatePinnedViewDescription();
    statusProvider.refresh();
    return true;
  });

  const applyArchivedSessionsVisibility = async (
    nextShowArchivedSessions: boolean,
    options: { persist: boolean },
  ): Promise<boolean> =>
    applyArchiveLocationFilter(nextShowArchivedSessions ? "all" : "activeOnly", {
      persist: options.persist,
      rerunSearch: true,
    });

  const computeAutoRefreshConsumerVisible = (): boolean =>
    historyView.visible || chatPanels.hasOpenAutoRefreshConsumer();

  autoRefreshService = new AutoRefreshService(
    async (changedFsPaths) => {
      const refreshResult = await refreshHistoryIndexWithResult(false);
      const associationPresentationChanged = await reloadProjectAssociationCacheForRefresh();
      if (refreshResult.presentationChanged || associationPresentationChanged) {
        refreshHistoryPresentationViews();
      }
      if (refreshResult.presentationChanged) chatPanels.refreshTitles();
      if (associationPresentationChanged) chatPanels.refreshProjectAssociations();
      statusProvider.refresh();
      chatPanels.refreshAutoRefreshPanels(changedFsPaths);
    },
    () => chatPanels.getAutoRefreshSessionFsPaths(),
    logger,
  );
  context.subscriptions.push(
    autoRefreshService,
    historyView.onDidChangeVisibility((e) => {
      autoRefreshService?.setVisible(computeAutoRefreshConsumerVisible());
    }),
    chatPanels.onDidChangeAutoRefreshConsumerVisibility(() => {
      autoRefreshService?.setVisible(computeAutoRefreshConsumerVisible());
    }),
    vscode.window.onDidChangeWindowState((e) => {
      autoRefreshService?.setFocused(e.focused);
      if (e.focused) chatPanels.flushPendingAutoRefreshPanels();
    }),
  );

  const pushUndoAction = (
    label: string,
    undo: () => Promise<void>,
    cleanup?: (reason: UndoCleanupReason) => Promise<void> | void,
    options?: { postUndoRefresh?: UndoPostRefreshMode },
  ): UndoAction => {
    const action = { label, undo, cleanup, postUndoRefresh: options?.postUndoRefresh };
    undoService.push(action);
    return action;
  };

  const metadataPathsStillTracked = (scope: MetadataRestoreScope, fsPath: string): boolean =>
    !scope.removedKeys.has(normalizeCacheKey(fsPath));
  type MetadataRestoreTarget<T> = { entry: T; location: MetadataRestoreLocation };
  const pushMetadataRestoreUndo = <T extends { fsPath: string }>(
    scope: MetadataRestoreScope,
    label: string,
    entries: readonly T[],
    restore: (current: MetadataRestoreTarget<T>[]) => Promise<number | void>,
    afterRestore?: () => Promise<void> | void,
    postUndoRefresh?: UndoPostRefreshMode,
  ): UndoAction | undefined => {
    const release = undoService.keepMetadataRestoreScope(scope, entries.map(entry => normalizeCacheKey(entry.fsPath)));
    if (!release) return undefined;
    const action: UndoAction = {
      label,
      metadataScope: scope,
      cleanup: release,
      postUndoRefresh,
      async undo() {
        try {
          const count = await metadataMutationCoordinator.runExclusive(async () => {
            const current = entries.flatMap(entry => {
              const location = undoService.resolveMetadataRestoreLocation(scope, entry.fsPath);
              return location ? [{ entry, location }] : [];
            });
            if (current.length === 0) return 0;
            return (await restore(current)) ?? current.length;
          });
          if (count === 0) return null;
          await afterRestore?.();
          if (count < entries.length) return t("undo.label.metadataPartial", count, entries.length);
        } finally {
          release();
        }
      },
    };
    undoService.push(action);
    return action;
  };

  const undoLastAction = async (expected?: UndoAction): Promise<void> => {
    const action = await undoService.undoLast(expected);
    if (!action) {
      if (expected) {
        void vscode.window.showInformationMessage(t("undo.offerExpired"));
      } else if (undoService.isBlockedByPermanentDeletion()) {
        void vscode.window.showInformationMessage(t("undo.permanentDeletion"));
      } else {
        void vscode.window.showInformationMessage(t("undo.none"));
      }
      return;
    }
    if (action.postUndoRefresh !== "none") {
      await refreshHistoryIndex(false);
      refreshViews({ clearSearch: true, reloadProjectAssociations: true });
    }
    void vscode.window.showInformationMessage(t("undo.done", action.label));
  };

  const restorePins = async (targets: MetadataRestoreTarget<PinEntry>[]): Promise<number> => {
    const index = historyService.getIndex();
    const existing = new Map(pinStore.getAll().map(pin => [pin.cacheKey, pin]));
    const restored = new Set<string>();
    const pending: PinEntry[] = [];
    for (const { entry, location } of targets) {
      if (restored.has(location.cacheKey)) continue;
      const moved = entry.fsPath !== location.fsPath;
      const current = moved ? findSessionHistorySource(index, location.cacheKey) : undefined;
      if (current && ((entry.identityKey && entry.identityKey !== current.identityKey) ||
        (entry.source && entry.source !== current.source))) continue;
      const pinned = existing.get(location.cacheKey);
      if (pinned && ((entry.identityKey && pinned.identityKey && entry.identityKey !== pinned.identityKey) ||
        (entry.source && pinned.source && entry.source !== pinned.source))) continue;
      if (!pinned) {
        pending.push(moved ? { ...entry, fsPath: current?.fsPath ?? location.fsPath, cacheKey: location.cacheKey,
          archiveState: current?.storage.archiveState, rootKind: current?.storage.rootKind } : entry);
      }
      restored.add(location.cacheKey);
    }
    if (pending.length > 0) await pinStore.restore(pending);
    return restored.size;
  };

  const offerUndo = (message: string, expected: UndoAction): void => {
    const undoChoice = t("undo.action");
    void vscode.window.showInformationMessage(message, undoChoice).then(async (picked) => {
      if (picked !== undoChoice) return;
      await undoLastAction(expected);
    });
  };

  const offerHistoryReloadHint = (): void => {
    void vscode.window.showInformationMessage(t("app.historyReloadHint"));
  };

  const resolveAnnotationTargets = (element?: unknown): SessionSummary[] => {
    // Prefer explicit fsPath arguments (from webview actions) over tree selections.
    if (
      element &&
      typeof element === "object" &&
      !isSessionNode(element) &&
      "fsPath" in element
    ) {
      const fsPath = validateSessionCommandFsPath(element.fsPath);
      // Annotations belong to the displayed physical history, including retained revisions.
      const direct = fsPath ? findSessionHistorySource(historyService.getIndex(), normalizeCacheKey(fsPath)) : undefined;
      return direct ? [direct] : [];
    }
    return collectSessionsFromTargets(resolveTargets(element));
  };

  const annotationContentAt = (fsPath: string): SessionAnnotationContent | null => {
    const annotation = annotationStore.get(fsPath);
    return annotation && { tags: annotation.tags, note: annotation.note };
  };

  type AnnotationRestoreEntry = { fsPath: string; session?: Pick<SessionSummary, "source" | "identityKey"> };
  const restoreAnnotations = async (targets: readonly MetadataRestoreTarget<AnnotationRestoreEntry>[]): Promise<number> => {
    const available: MetadataRestoreTarget<AnnotationRestoreEntry>[] = [];
    const unavailablePaths: string[] = [];
    for (const target of targets) {
      const { entry, location: { fsPath, cacheKey, annotation } } = target;
      if (!annotation || annotation.unavailable) continue;
      if (entry.session) {
        if (!(await resolveSessionFilePath(fsPath).catch(() => undefined))) {
          unavailablePaths.push(fsPath);
          continue;
        }
        const index = historyService.getIndex();
        if (isPendingSessionMove(fsPath) || (findSessionHistorySource(index, cacheKey) &&
            !findSameSessionHistorySource(index, { ...entry.session, fsPath }))) continue;
      }
      available.push(target);
    }
    // A full-store write would republish an annotation awaiting another window's deletion cleanup.
    if (unavailablePaths.some(fsPath => annotationContentAt(fsPath) !== null)) return 0;

    const restored = new Set<string>();
    for (const { entry, location } of available) {
      const { annotation, fsPath, cacheKey } = location;
      if (!annotation || restored.has(cacheKey)) continue;
      if (entry.session || annotation.moved) {
        const current = annotationContentAt(fsPath);
        if (isSameSessionAnnotationContent(current, annotation.before?.tags ?? [], annotation.before?.note ?? "")) {
          restored.add(cacheKey);
          continue;
        }
        if (!isSameSessionAnnotationContent(current, annotation.after?.tags ?? [], annotation.after?.note ?? "")) continue;
      }
      if (annotation.before) await annotationStore.set(fsPath, annotation.before);
      else await annotationStore.remove(fsPath);
      restored.add(cacheKey);
    }
    if (restored.size > 0) refreshViews();
    return restored.size;
  };

  const mutateCurrentAnnotations = (
    scope: MetadataRestoreScope,
    sessions: readonly SessionSummary[],
    mutate: (current: readonly SessionSummary[]) => Promise<unknown>,
  ) => metadataMutationCoordinator.runExclusive(async () => {
    const current = sessions.map(findCurrentMetadataSession).filter((session): session is SessionSummary =>
      session !== undefined && metadataPathsStillTracked(scope, session.fsPath));
    const previous = new Map(current.map(session => [session.cacheKey, annotationContentAt(session.fsPath)]));
    if (current.length) await mutate(current);
    const changed = current.flatMap(session => {
      const before = previous.get(session.cacheKey) ?? null;
      const after = annotationContentAt(session.fsPath);
      if (isSameSessionAnnotationContent(before, after?.tags ?? [], after?.note ?? "")) return [];
      const { fsPath, source, identityKey } = session;
      return [{ fsPath, session: { source, identityKey }, annotation: { before, after } }];
    });
    undoService.captureMetadataRestoreSnapshots(scope, changed);
    return changed;
  });

  const changeGlobalAnnotationTags = (
    scope: MetadataRestoreScope,
    updateTags: (tags: readonly string[]) => string[],
  ) =>
    metadataMutationCoordinator.runExclusive(async () => {
      const changed: Array<{ fsPath: string; annotation: { before: SessionAnnotationContent; after: SessionAnnotationContent | null } }> = [];
      for (const annotation of annotationStore.getAll()) {
        if (!metadataPathsStillTracked(scope, annotation.fsPath)) continue;
        const tags = updateTags(annotation.tags);
        if (isSameSessionAnnotationContent(annotation, tags, annotation.note)) continue;
        await annotationStore.set(annotation.fsPath, { tags, note: annotation.note });
        const before = { tags: annotation.tags, note: annotation.note };
        changed.push({ fsPath: annotation.fsPath, annotation: { before, after: annotationContentAt(annotation.fsPath) } });
      }
      undoService.captureMetadataRestoreSnapshots(scope, changed);
      return changed;
    });

  const refreshAfterTitleOverrideChange = async (): Promise<void> => {
    await refreshHistoryIndex(false);
    refreshViews();
    chatPanels.refreshTitles();
  };

  const refreshAfterProjectAliasChange = (): void => {
    updatePinnedViewDescription();
    updateHistoryViewDescription();
    updateSearchViewDescription();
    refreshViews();
  };

  const captureCurrentHistorySearchScope = (): HistorySearchScopeSnapshot =>
    createHistorySearchScopeSnapshot({
      compression: historyCompressionFilter,
      date: historyFilter,
      projects: historyProjectSelection,
      source: historySourceFilter,
      tags: historyTagFilter,
      displayTarget: resolveEffectiveHistoryDisplayTargetValue(),
      defaultRoleFilter: getConfiguredDefaultSearchRoles(),
      searchHistoryProjectKey: resolveSearchHistoryProjectKeyForSearch(),
    });

  const executeSearch = async (request?: SearchRequest, reservedGeneration?: number): Promise<boolean> => {
    const searchGeneration = reservedGeneration ?? searchExecution.beginSearch();
    // Startup may enqueue its project condition only after the initial index arrives.
    await startup.settled.promise;
    if (startup.disposed || !searchExecution.isCurrent(searchGeneration)) return false;
    // Earlier filter intents must commit before this search captures its scope.
    await historyStateTransitionQueue;
    if (startup.disposed || !searchExecution.isCurrent(searchGeneration)) return false;
    historyFilterSearchRerunHandledRevision = historyFilterSearchRerunRequestRevision;
    const isCurrentSearchGeneration = (): boolean => !startup.disposed && searchExecution.isCurrent(searchGeneration);
    const config: CodexHistoryViewerConfig = Object.freeze({ ...getConfig() });
    const refreshState = getHistorySearchRefreshState();
    const searchScope = captureCurrentHistorySearchScope();
    const getSearchCanonicalProjectKey = projectAssociationStore.createCanonicalProjectKeyResolver();
    const searchProjectDisplayNames = new Map<string, string>();
    if (searchScope.projects.kind === "groups") {
      for (const group of searchScope.projects.groups) {
        searchProjectDisplayNames.set(
          normalizeProjectKey(group.representativeCwd),
          getProjectDisplayName(group.representativeCwd, 50),
        );
      }
    }
    const getSearchProjectDisplayName = (projectCwd: string): string =>
      searchProjectDisplayNames.get(normalizeProjectKey(projectCwd)) ?? safeDisplayPath(projectCwd, 50);
    let published = false;
    try {
      const snapshot = await waitForCurrentHistorySearchIndex({
        refreshState,
        config,
        historyService,
        isRequestCurrent: isCurrentSearchGeneration,
      });
      if (!snapshot) {
        if (isCurrentSearchGeneration()) {
          void vscode.window.showErrorMessage(t("search.error.historyUnavailable"));
        }
        return false;
      }
      const results = await runSearchFlow(
        snapshot.index,
        snapshot.config,
        searchIndexService,
        annotationStore,
        searchScope.date,
        null,
        searchScope.source,
        {
          request,
          defaultRoleFilter: searchScope.defaultRoleFilter,
          tagFilter: searchScope.tags,
          displayTargetFilter: searchScope.displayTarget,
          compressionFilter: searchScope.compression,
          hiddenSessionStore,
          projectSelection: searchScope.projects,
          getProjectDisplayName: getSearchProjectDisplayName,
          getCanonicalProjectKey: getSearchCanonicalProjectKey,
          isRequestCurrent: isCurrentSearchGeneration,
          sessionInventory: snapshot.sessions,
          getCurrentHistoryIndex: () => historyService.getIndex(),
        },
      );
      if (!results || !isCurrentSearchGeneration() || results.isCurrent?.() === false) return false;

      const savedHistory = await searchHistoryStore.save({
        projectKey: searchScope.searchHistoryProjectKey,
        queryInput: results.request.queryInput,
      });
      if (!isCurrentSearchGeneration() || results.isCurrent?.() === false) return false;
      if (savedHistory) {
        chatPanels.refreshSearchHistoryCandidates();
        fileChangeHistoryPanels.refreshSearchHistoryCandidates();
      }
      await persistLastSearchRequest(results.request);
      if (!isCurrentSearchGeneration() || results.isCurrent?.() === false) return false;
      searchProvider.setResults(results);
      lastPublishedSearch = {
        queryInput: results.request.queryInput,
        scope: createHistoryFilterStateV3({ ...searchScope, tags: [...searchScope.tags] }),
      };
      published = true;
      setHasSearchResultsContext(true);
      statusProvider.refresh();
      await searchView.reveal(results.root, { focus: true, expand: true, select: true });
      return true;
    } finally {
      settleSearch(searchGeneration, published);
    }
  };

  const settleSearch = (searchGeneration: number, published: boolean): void => {
    const ownedAtFinish = searchExecution.isCurrent(searchGeneration);
    const settlement = searchExecution.finishSearch(searchGeneration, published);
    if (startup.disposed) return;
    if (ownedAtFinish && !published) {
      historyFilterSearchAbortEpoch += 1;
      historyFilterSearchRerunHandledRevision = historyFilterSearchRerunRequestRevision;
    }
    if (settlement.clearSearch) {
      clearVisibleSearchResults();
      statusProvider.refresh();
    }
    if (settlement.rerunAutomatically && lastSearchRequest) {
      scheduleHistoryFilterSearchRerun();
    }
  };

  const rerunVisibleSearch = async (): Promise<void> => {
    if (startup.disposed) return;
    if (searchExecution.requestAutomaticRerun() === "deferred") return;
    if (searchProvider.root && lastSearchRequest) {
      await executeSearch(lastSearchRequest);
      return;
    }
    searchProvider.refresh();
    setHasSearchResultsContext(searchProvider.root !== null);
  };

  type SearchHistoryQuickPickItem =
    | (vscode.QuickPickItem & { action: "manual"; queryInput: string })
    | (vscode.QuickPickItem & { action: "history"; entry: ReturnType<SearchHistoryStore["getAll"]>[number] });

  const createSearchHistoryItem = (
    entry: ReturnType<SearchHistoryStore["getAll"]>[number],
    removeButton: vscode.QuickInputButton,
  ): SearchHistoryQuickPickItem => ({
    action: "history",
    label: entry.queryInput,
    buttons: [removeButton],
    entry,
  });

  const runSearchHistoryEntry = async (entry: ReturnType<SearchHistoryStore["getAll"]>[number]): Promise<boolean> =>
    executeSearch({
      queryInput: entry.queryInput,
      roleFilter: getConfiguredDefaultSearchRoles(),
    });

  const promptSearchQuickPick = async (): Promise<void> => {
    const picked = await new Promise<SearchHistoryQuickPickItem | undefined>((resolve) => {
      const qp = vscode.window.createQuickPick<SearchHistoryQuickPickItem>();
      qp.title = t("searchHistory.quickPick.title");
      qp.placeholder = t("searchHistory.quickPick.placeholder");
      qp.matchOnDescription = true;
      qp.matchOnDetail = true;
      qp.canSelectMany = false;
      const removeButton: vscode.QuickInputButton = {
        iconPath: new vscode.ThemeIcon("trash"),
        tooltip: t("searchHistory.remove.button"),
      };

      const updateItems = (): void => {
        const query = qp.value.trim();
        const entries = searchHistoryStore.getAll(resolveSearchHistoryProjectKeyForSearch());
        const filtered = query
          ? entries.filter((entry) => entry.queryInput.toLowerCase().includes(query.toLowerCase()))
          : entries;
        const items: SearchHistoryQuickPickItem[] = [];
        if (query) {
          items.push({
            action: "manual",
            label: t("searchHistory.searchWithInput", query),
            description: t("searchHistory.manualDescription"),
            queryInput: query,
          });
        }
        items.push(...filtered.map((entry) => createSearchHistoryItem(entry, removeButton)));
        qp.items = items;
      };

      let done = false;
      const finish = (value: SearchHistoryQuickPickItem | undefined): void => {
        if (done) return;
        done = true;
        resolve(value);
        qp.dispose();
      };
      qp.onDidChangeValue(updateItems);
      qp.onDidTriggerItemButton((event) => {
        if (event.item.action !== "history") return;
        void removeSearchHistoryEntry(event.item.entry.projectKey, event.item.entry).then(updateItems);
      });
      qp.onDidAccept(() => {
        const active = qp.activeItems[0];
        if (active) {
          finish(active);
          return;
        }
        const query = qp.value.trim();
        finish(query ? { action: "manual", label: t("searchHistory.searchWithInput", query), queryInput: query } : undefined);
      });
      qp.onDidHide(() => finish(undefined));
      updateItems();
      qp.show();
    });

    if (!picked) return;
    if (picked.action === "history") {
      await runSearchHistoryEntry(picked.entry);
      return;
    }
    await executeSearch({
      queryInput: picked.queryInput,
      roleFilter: getConfiguredDefaultSearchRoles(),
    });
  };

  const removeSearchHistoryEntry = async (
    projectKey: string,
    entry: ReturnType<SearchHistoryStore["getAll"]>[number],
  ): Promise<boolean> => {
    const removed = await searchHistoryStore.remove(projectKey, entry.queryInput);
    if (removed) {
      chatPanels.refreshSearchHistoryCandidates();
      fileChangeHistoryPanels.refreshSearchHistoryCandidates();
      void vscode.window.showInformationMessage(t("searchHistory.remove.done", entry.queryInput));
    }
    return removed;
  };

  const clearSearchHistory = async (): Promise<boolean> => {
    const projectKey = resolveSearchHistoryProjectKeyForSearch();
    const entries = searchHistoryStore.getAll(projectKey);
    if (entries.length === 0) {
      void vscode.window.showInformationMessage(t("searchHistory.empty"));
      return false;
    }
    const choice = await vscode.window.showWarningMessage(
      t("searchHistory.clear.confirm", entries.length),
      { modal: true },
      { title: t("searchHistory.clear.button"), id: "clear" },
    );
    if (choice?.id !== "clear") return false;
    await searchHistoryStore.clear(projectKey);
    chatPanels.refreshSearchHistoryCandidates();
    fileChangeHistoryPanels.refreshSearchHistoryCandidates();
    void vscode.window.showInformationMessage(t("searchHistory.clear.done"));
    return true;
  };

  const applyProjectAssociationConsumers = (rerunAbortEpoch: number): void => {
    updatePinnedViewDescription();
    updateHistoryViewDescription();
    updateSearchViewDescription();
    refreshViews();
    statusProvider.refresh();
    chatPanels.refreshProjectAssociations();
    fileChangeHistoryPanels.notifySettingsChanged("association");
    scheduleHistoryFilterSearchRerun(rerunAbortEpoch);
  };

  const refreshProjectAssociationConsumers = async (rerunAbortEpoch: number): Promise<void> => {
    try {
      applyProjectAssociationConsumers(rerunAbortEpoch);
    } catch (error) {
      logger.debug(
        `projectAssociation.consumer refresh failed error=${sanitizeDebugError(error)}`,
      );
      void (async () => {
        const retryAction = t("history.filterState.refreshRetry");
        const choice = await vscode.window.showWarningMessage(
          t("history.filterState.refreshFailed"),
          retryAction,
        );
        if (choice !== retryAction) return;
        try {
          applyProjectAssociationConsumers(rerunAbortEpoch);
        } catch (retryError) {
          logger.debug(
            `projectAssociation.consumer refresh retry failed error=${sanitizeDebugError(retryError)}`,
          );
          void vscode.window.showErrorMessage(t("history.filterState.refreshRetryFailed"));
        }
      })().catch((notificationError) => {
        logger.debug(
          `projectAssociation.consumer refresh notification failed error=${sanitizeDebugError(notificationError)}`,
        );
      });
    }
  };

  const refreshAfterProjectAssociationChange = async (
    rollbackSnapshot?: readonly ProjectAssociation[],
  ): Promise<void> => {
    const rerunAbortEpoch = historyFilterSearchAbortEpoch;
    try {
      await reloadProjectAssociationCacheForRefresh({ followCurrentGroup: true });
    } catch (error) {
      if (!rollbackSnapshot) throw error;
      try {
        await projectAssociationStore.restoreSnapshot(rollbackSnapshot);
        await reloadProjectAssociationCacheForRefresh({ followCurrentGroup: true });
      } catch (rollbackError) {
        logger.debug(
          `projectAssociation.filterState rollback failed error=${sanitizeDebugError(rollbackError)}`,
        );
        void vscode.window.showErrorMessage(t("projectAssociation.filterStateRollbackFailed"));
        throw error;
      }
      await refreshProjectAssociationConsumers(rerunAbortEpoch);
      void vscode.window.showErrorMessage(t("projectAssociation.filterStateSaveFailed"));
      throw error;
    }
    await refreshProjectAssociationConsumers(rerunAbortEpoch);
  };

  const restoreProjectAssociationsAndRefresh = async (
    snapshot: readonly ProjectAssociation[],
  ): Promise<void> => {
    const rollbackSnapshot = projectAssociationStore.getAll();
    await projectAssociationStore.restoreSnapshot(snapshot);
    await refreshAfterProjectAssociationChange(rollbackSnapshot);
  };

  const removeSearchPreset = async (preset: SearchPreset): Promise<boolean> => {
    const deleted = await searchPresetStore.delete(preset.id);
    if (!deleted) return false;
    updateHasSearchPresetsContext();
    statusProvider.refresh();
    void vscode.window.showInformationMessage(t("savedSearches.deleted", preset.queryInput));
    return true;
  };

  type SearchPresetQuickPickItem = vscode.QuickPickItem & { preset: SearchPreset };

  const promptSearchPresetQuickPick = async (): Promise<void> => {
    const presets = searchPresetStore.getAll();
    if (presets.length === 0) {
      void vscode.window.showInformationMessage(t("savedSearches.noPresets"));
      return;
    }

    const picked = await new Promise<SearchPresetQuickPickItem | undefined>((resolve) => {
      const qp = vscode.window.createQuickPick<SearchPresetQuickPickItem>();
      qp.title = t("savedSearches.run.title");
      qp.canSelectMany = false;
      const deleteButton: vscode.QuickInputButton = {
        iconPath: new vscode.ThemeIcon("trash"),
        tooltip: t("savedSearches.delete.tooltip"),
      };

      const updateItems = (): void => {
        const query = qp.value.trim().toLowerCase();
        const nextPresets = searchPresetStore.getAll();
        qp.items = nextPresets
          .filter((preset) => !query || preset.queryInput.toLowerCase().includes(query))
          .map((preset) => ({
            label: preset.queryInput,
            description: preset.invalidScope ? t("savedSearches.scopeInvalid") :
              preset.scope ? t("savedSearches.withScope") : t("savedSearches.queryOnly"),
            detail: preset.scope ? describeSearchPresetScope(preset.scope) : undefined,
            buttons: [deleteButton],
            preset,
          }));
      };

      let done = false;
      const finish = (value: SearchPresetQuickPickItem | undefined): void => {
        if (done) return;
        done = true;
        resolve(value);
        qp.dispose();
      };

      qp.onDidChangeValue(updateItems);
      qp.onDidTriggerItemButton((event) => {
        void removeSearchPreset(event.item.preset).then(() => {
          updateItems();
          if (searchPresetStore.getAll().length === 0) finish(undefined);
        });
      });
      qp.onDidAccept(() => finish(qp.activeItems[0]));
      qp.onDidHide(() => finish(undefined));
      updateItems();
      qp.show();
    });

    if (!picked) return;
    await runSearchPresetById(picked.preset.id);
  };

  const runSearchPresetById = async (presetId: string): Promise<boolean> => {
    const id = presetId.trim();
    if (!id) return false;
    const preset = searchPresetStore.getAll().find((x) => x.id === id);
    if (!preset) {
      void vscode.window.showErrorMessage(t("app.searchPresetNotFound"));
      return false;
    }
    if (preset.invalidScope) {
      void vscode.window.showErrorMessage(t("savedSearches.scopeInvalid"));
      return false;
    }
    if (preset.scope) {
      const config = getConfig();
      const scope = preset.scope;
      if ((scope.compression === "compressed" && !config.enableCodexCompressedSessions) ||
        (scope.source === "codex" && !config.enableCodexSource && !config.enableCodexArchivedSessions) ||
        (scope.source === "claude" && !config.enableClaudeSource) ||
        resolveEffectiveHistoryDisplayTarget(scope.displayTarget, scope.source, config.enableCodexArchivedSessions) !== scope.displayTarget) {
        void vscode.window.showErrorMessage(t("savedSearches.scopeUnavailable"));
        return false;
      }
      const generation = searchExecution.beginSearch();
      try {
        await applyHistoryFilterState({ ...scope, compression: scope.compression ?? "all" }, { persist: true, rerunSearch: false, projectScopePolicy: "explicitSelection" });
        if (!searchExecution.isCurrent(generation)) return false;
        return await executeSearch({ queryInput: preset.queryInput, roleFilter: getConfiguredDefaultSearchRoles() }, generation);
      } catch {
        void vscode.window.showErrorMessage(t("savedSearches.scopeApplyFailed"));
        return false;
      } finally {
        // A failed scope commit must also settle deferred clear/rerun intents.
        settleSearch(generation, false);
      }
    }
    return executeSearch({
      queryInput: preset.queryInput,
      roleFilter: getConfiguredDefaultSearchRoles(),
    });
  };

  const describeSearchPresetScope = (scope: HistoryFilterStateV3): string => [
    scope.compression ? t(`history.filter.compression.${scope.compression}`) : undefined,
    getDateScopeValue(scope.date),
    buildSourceFilterSummary(scope.source),
    scope.projects.kind === "none" ? t("historyInsights.filterProjectsNone") :
      scope.projects.kind === "groups" ? scope.projects.groups.map(group => getProjectDisplayName(group.representativeCwd, 40)).join(", ") : undefined,
    scope.tags.length ? scope.tags.map(tag => `#${tag}`).join(" ") : undefined,
    getHistoryDisplayTargetLabel(scope.displayTarget),
  ].filter(Boolean).join(" · ");

  let codexSessionMoveInProgress = false;
  let deleteSessionsInProgress = false;

  const restoreArchivedSessions = async (
    sessions: readonly SessionSummary[],
  ): Promise<{ activeFsPath?: string; success: boolean }> => {
    if (sessions.length === 0) {
      void vscode.window.showInformationMessage(t("app.restoreArchivedUnsupported"));
      return { success: false };
    }
    if (sessions.some((session) => session.source !== "codex" || session.storage.archiveState !== "archived")) {
      void vscode.window.showInformationMessage(t("app.restoreArchivedUnsupported"));
      return { success: false };
    }
    const latestConfig = getConfig();
    const isCurrent = (): boolean => vscode.workspace.isTrusted && latestConfig.enableCodexSource &&
      latestConfig.enableCodexArchivedSessions && hasSameHistoryIndexConfig(latestConfig, getConfig());
    const isSelectedSessionCurrent = (session: SessionSummary): boolean => {
      const index = historyService.getIndex();
      const live = findSessionHistorySource(index, session.cacheKey);
      return isCurrent() && live?.identityKey === session.identityKey && live.source === "codex" &&
        isSourceInventoryComplete(index.sourceInventoryStates, "codex", latestConfig) &&
        live.storage.archiveState === "archived" && live.meta.id === session.meta.id &&
        normalizeFsPathKey(live.fsPath) === normalizeFsPathKey(session.fsPath) &&
        normalizeFsPathKey(live.storage.rootPath) === normalizeFsPathKey(latestConfig.codexArchivedSessionsRoot);
    };
    if (!sessions.every(isSelectedSessionCurrent)) {
      void vscode.window.showErrorMessage(t("app.restoreArchivedFailed"));
      return { success: false };
    }
    const confirmedSources: Awaited<ReturnType<typeof captureOfficialUnarchiveSource>>[] = [];
    let executable: Awaited<ReturnType<typeof captureOfficialUnarchiveExecutable>>;
    try {
      executable = await captureOfficialUnarchiveExecutable();
      for (let start = 0; start < sessions.length; start += 8) {
        const batch = sessions.slice(start, start + 8);
        if (!batch.every(isSelectedSessionCurrent)) throw new OfficialUnarchiveError(false);
        confirmedSources.push(...await Promise.all(batch.map(session => captureOfficialUnarchiveSource(session, latestConfig))));
      }
      if (!sessions.every(isSelectedSessionCurrent)) throw new OfficialUnarchiveError(false);
    } catch {
      void vscode.window.showErrorMessage(t("app.restoreArchivedFailed"));
      return { success: false };
    }

    const confirm = await vscode.window.showWarningMessage(
      sessions.length === 1 ? t("app.restoreArchivedConfirm") : t("app.restoreArchivedConfirmMulti", sessions.length),
      { modal: true },
      { title: t("app.restoreArchivedMove"), id: "restore" },
    );
    if (confirm?.id !== "restore") return { success: false };

    let restored = 0;
    let alreadyActive = 0;
    let failed = 0;
    let unconfirmed = 0;
    let cancelled = 0;
    let firstActiveFsPath: string | undefined;

    await vscode.window.withProgress(
      {
        location: sessions.length === 1 ? vscode.ProgressLocation.Window : vscode.ProgressLocation.Notification,
        title: sessions.length === 1 ? t("app.restoreArchivedProgress") : t("app.restoreArchivedProgressMulti", sessions.length),
        cancellable: sessions.length > 1,
      },
      async (progress, token) => {
        for (let i = 0; i < sessions.length; i += 1) {
          if (token.isCancellationRequested) {
            cancelled = sessions.length - i;
            break;
          }
          const session = sessions[i]!;
          if (sessions.length > 1) progress.report({ message: `${i + 1}/${sessions.length}` });
          try {
            if (!isSelectedSessionCurrent(session)) throw new OfficialUnarchiveError(false);
            const result = await restoreArchivedSessionToActive(session, historyService, latestConfig, {
              extensionVersion: getExtensionVersion(context.extension.packageJSON),
              isCurrent,
              isSelectionCurrent: () => isSelectedSessionCurrent(session),
              executable,
              confirmedSource: confirmedSources[i]!,
            });
            if (!isCurrent()) throw new OfficialUnarchiveError(result.kind === "restored");
            if (!firstActiveFsPath) firstActiveFsPath = result.activeFsPath;
            if (result.kind === "restored") {
              restored += 1;
              await relocateSessionReferences(result.archivedFsPath, result.activeFsPath, session.identityKey);
            } else {
              alreadyActive += 1;
            }
          } catch (error) {
            if (error instanceof OfficialUnarchiveError && error.requestSent) unconfirmed += 1;
            else failed += 1;
            logger.debug(
              formatDebugFields("restoreArchivedSession.failed", {
                error: sanitizeDebugError(error),
              }),
            );
          }
        }
      },
    );

    let refreshed = false;
    try {
      const result = await refreshHistoryIndexWithResult(false);
      refreshed = result.coreInventoryComplete;
      refreshViews({ clearSearch: true, reloadProjectAssociations: true });
      if (refreshed) offerHistoryReloadHint();
    } catch {
      // A refresh failure must not hide the operation result.
    }
    if (!refreshed) void vscode.window.showWarningMessage(t("app.restoreArchivedRefreshFailed"));
    if (unconfirmed > 0) void vscode.window.showWarningMessage(t("app.restoreArchivedUnconfirmed", unconfirmed));

    if (sessions.length === 1) {
      if (restored > 0) {
        void vscode.window.showInformationMessage(t("app.restoreArchivedDone"));
      } else if (alreadyActive > 0) {
        void vscode.window.showInformationMessage(t("app.restoreArchivedAlreadyActive"));
      } else if (failed > 0) {
        void vscode.window.showErrorMessage(t("app.restoreArchivedFailed"));
      }
    } else if (failed > 0 || unconfirmed > 0 || cancelled > 0 || alreadyActive > 0) {
      void vscode.window.showInformationMessage(
        t("app.restoreArchivedPartialMulti", restored, alreadyActive, failed, unconfirmed, cancelled),
      );
    } else {
      void vscode.window.showInformationMessage(t("app.restoreArchivedDoneMulti", restored));
    }

    return {
      activeFsPath: refreshed && isCurrent() ? firstActiveFsPath : undefined,
      success: restored > 0 || alreadyActive > 0,
    };
  };

  const archiveSessions = async (sessions: readonly SessionSummary[]): Promise<{ archivedFsPath?: string; success: boolean }> => {
    if (sessions.length === 0) {
      void vscode.window.showInformationMessage(t("app.archiveSessionUnsupported"));
      return { success: false };
    }
    if (sessions.some((session) => session.source !== "codex" || session.storage.archiveState !== "active")) {
      void vscode.window.showInformationMessage(t("app.archiveSessionUnsupported"));
      return { success: false };
    }

    const latestConfig = getConfig();
    if (!latestConfig.enableCodexArchivedSessions) {
      void vscode.window.showInformationMessage(t("app.archiveSessionUnavailable"));
      return { success: false };
    }

    const confirm = await vscode.window.showWarningMessage(
      sessions.length === 1 ? t("app.archiveSessionConfirm") : t("app.archiveSessionConfirmMulti", sessions.length),
      { modal: true },
      { title: t("app.archiveSessionMove"), id: "archive" },
    );
    if (confirm?.id !== "archive") return { success: false };

    let archived = 0;
    let alreadyArchived = 0;
    let failed = 0;
    let cancelled = 0;
    let firstArchivedFsPath: string | undefined;

    await vscode.window.withProgress(
      {
        location: sessions.length === 1 ? vscode.ProgressLocation.Window : vscode.ProgressLocation.Notification,
        title: sessions.length === 1 ? t("app.archiveSessionProgress") : t("app.archiveSessionProgressMulti", sessions.length),
        cancellable: sessions.length > 1,
      },
      async (progress, token) => {
        for (let i = 0; i < sessions.length; i += 1) {
          if (token.isCancellationRequested) {
            cancelled = sessions.length - i;
            break;
          }
          const session = sessions[i]!;
          if (sessions.length > 1) progress.report({ message: `${i + 1}/${sessions.length}` });
          try {
            const result = await archiveSessionToArchived(session, latestConfig, {
              extensionVersion: getExtensionVersion(context.extension.packageJSON),
              logger,
            });
            if (!firstArchivedFsPath) firstArchivedFsPath = result.archivedFsPath;
            if (result.kind === "archived") {
              archived += 1;
              await relocateSessionReferences(result.activeFsPath, result.archivedFsPath, session.identityKey);
            } else {
              alreadyArchived += 1;
            }
          } catch (error) {
            failed += 1;
            logger.debug(
              formatDebugFields("archiveSession.failed", {
                error: sanitizeDebugError(error),
              }),
            );
          }
        }
      },
    );

    await refreshHistoryIndex(false);
    refreshViews({ clearSearch: true, reloadProjectAssociations: true });
    offerHistoryReloadHint();

    if (sessions.length === 1) {
      if (archived > 0) {
        void vscode.window.showInformationMessage(t("app.archiveSessionDone"));
      } else if (alreadyArchived > 0) {
        void vscode.window.showInformationMessage(t("app.archiveSessionAlreadyArchived"));
      } else if (failed > 0) {
        void vscode.window.showErrorMessage(t("app.archiveSessionFailed"));
      }
    } else if (failed > 0 || cancelled > 0 || alreadyArchived > 0) {
      void vscode.window.showInformationMessage(
        t("app.archiveSessionPartialMulti", archived, alreadyArchived, failed, cancelled),
      );
    } else {
      void vscode.window.showInformationMessage(t("app.archiveSessionDoneMulti", archived));
    }

    return { archivedFsPath: firstArchivedFsPath, success: archived > 0 || alreadyArchived > 0 };
  };

  // Register commands (palette + context menus).
  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.refresh", async () => {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: t("app.loadingHistory") },
        async () => refreshHistoryIndex(false),
      );
      refreshViews({ clearSearch: true, reloadProjectAssociations: true });
      controlProvider.refresh();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.refreshPinned", async () => {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: t("app.loadingPinned") },
        async () => refreshHistoryIndex(false),
      );
      await reloadProjectAssociationCacheForRefresh();
      syncProjectScopeFiltersToProviders();
      pinnedProvider.refresh();
      statusProvider.refresh();
      chatPanels.refreshProjectAssociations();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.refreshHistoryPane", async () => {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: t("app.loadingHistoryPane") },
        async () => refreshHistoryIndex(false),
      );
      await reloadProjectAssociationCacheForRefresh();
      syncProjectScopeFiltersToProviders();
      historyProvider.refresh();
      statusProvider.refresh();
      chatPanels.refreshProjectAssociations();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.showHistoryLatestView", async () => {
      await applyHistoryViewMode("sessionsList", { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.showHistoryDateView", async () => {
      await applyHistoryViewMode("date", { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.toggleHistoryViewMode", async () => {
      await applyHistoryViewMode(() => historyViewMode === "sessionsList" ? "date" : "sessionsList", { persist: true });
    }),
  );

  const registerHistorySortCommand = (commandId: string, sortOrder: HistorySortOrder): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(commandId, async () => {
        await applyHistorySortOrder(sortOrder, { persist: true });
      }),
    );
  };

  registerHistorySortCommand("codexHistoryViewer.setHistorySortCreatedDesc", "createdDesc");
  registerHistorySortCommand("codexHistoryViewer.setHistorySortCreatedAsc", "createdAsc");
  registerHistorySortCommand("codexHistoryViewer.setHistorySortLastActivityDesc", "lastActivityDesc");
  registerHistorySortCommand("codexHistoryViewer.setHistorySortLastActivityAsc", "lastActivityAsc");
  registerHistorySortCommand("codexHistoryViewer.setHistorySortTitleAsc", "titleAsc");
  registerHistorySortCommand("codexHistoryViewer.setHistorySortTitleDesc", "titleDesc");
  registerHistorySortCommand("codexHistoryViewer.setHistorySortFileSizeDesc", "fileSizeDesc");
  registerHistorySortCommand("codexHistoryViewer.setHistorySortFileSizeAsc", "fileSizeAsc");

  const registerPinnedSortCommand = (commandId: string, sortMode: PinnedSortMode): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(commandId, async () => {
        await applyPinnedSortMode(sortMode, { persist: true });
      }),
    );
  };

  registerPinnedSortCommand("codexHistoryViewer.setPinnedSortPinnedAtDesc", "pinnedAtDesc");
  registerPinnedSortCommand("codexHistoryViewer.setPinnedSortPinnedAtAsc", "pinnedAtAsc");
  registerPinnedSortCommand("codexHistoryViewer.setPinnedSortCreatedDesc", "createdDesc");
  registerPinnedSortCommand("codexHistoryViewer.setPinnedSortCreatedAsc", "createdAsc");
  registerPinnedSortCommand("codexHistoryViewer.setPinnedSortLastActivityDesc", "lastActivityDesc");
  registerPinnedSortCommand("codexHistoryViewer.setPinnedSortLastActivityAsc", "lastActivityAsc");
  registerPinnedSortCommand("codexHistoryViewer.setPinnedSortTitleAsc", "titleAsc");
  registerPinnedSortCommand("codexHistoryViewer.setPinnedSortTitleDesc", "titleDesc");
  registerPinnedSortCommand("codexHistoryViewer.setPinnedSortFileSizeDesc", "fileSizeDesc");
  registerPinnedSortCommand("codexHistoryViewer.setPinnedSortFileSizeAsc", "fileSizeAsc");

  const registerViewOptionCommand = (commandId: string, action: () => Promise<void>): void => {
    context.subscriptions.push(vscode.commands.registerCommand(commandId, async () => {
      try {
        await action();
      } catch (error) {
        logger.debug(`view.options failed error=${sanitizeDebugError(error)}`);
        void vscode.window.showErrorMessage(t("viewOptions.failed"));
      }
    }));
  };

  registerViewOptionCommand("codexHistoryViewer.changeHistorySortOrder", async () => {
    const selected = await promptHistorySortOrder(historySortOrder);
    if (selected) await applyHistorySortOrder(selected, { persist: true });
  });
  registerViewOptionCommand("codexHistoryViewer.changePinnedSortMode", async () => {
    const selected = await promptPinnedSortMode(pinnedSortMode);
    if (selected) await applyPinnedSortMode(selected, { persist: true });
  });
  registerViewOptionCommand("codexHistoryViewer.configureHistoryView", async () => {
    const selected = await promptViewPresentation("history", {
      mode: historyViewMode, display: historyProjectDisplay, scope: historyProjectScope,
    });
    if (!selected) return;
    cancelHistoryStartup();
    if (selected.kind === "view") {
      await applyHistoryViewMode(selected.value, { persist: true });
      return;
    }
    if (selected.kind === "scope" && selected.value === "currentGroup" && !resolveCurrentWorkspaceFolder()) {
      void vscode.window.showInformationMessage(t("history.project.scope.noWorkspace"));
      return;
    }
    await applyHistoryProjectState({ [selected.kind]: selected.value }, { persist: true });
  });
  registerViewOptionCommand("codexHistoryViewer.configurePinnedView", async () => {
    const selected = await promptViewPresentation("pinned", {
      display: pinnedProjectDisplay, scope: pinnedProjectScope,
    });
    if (!selected || selected.kind === "view") return;
    cancelPinnedStartup();
    if (selected.kind === "scope" && selected.value === "currentGroup" && !resolveCurrentWorkspaceFolder()) {
      void vscode.window.showInformationMessage(t("pinned.project.scope.noWorkspace"));
      return;
    }
    await applyPinnedProjectState({ [selected.kind]: selected.value }, { persist: true });
  });

  const applyHistoryCompressionFilter = async (compression: HistoryCompressionFilter): Promise<void> => {
    // Recheck the current setting after a picker closes or a command is invoked directly.
    if (compression === "compressed" && !getConfig().enableCodexCompressedSessions) {
      void vscode.window.showInformationMessage(t("history.filter.compression.disabled"));
      return;
    }
    await applyHistoryFilters({ compression }, { persist: true });
  };
  for (const [suffix, compression] of [
    ["All", "all"], ["Compressed", "compressed"], ["Uncompressed", "uncompressed"],
  ] as const) {
    registerViewOptionCommand(`codexHistoryViewer.setHistoryCompression${suffix}`, async () => {
      await applyHistoryCompressionFilter(compression);
    });
  }

  const toggleHistoryMetadataOnlyFilter = async (): Promise<void> => {
    await applyHistoryFilters(
      current => ({ hideCodexMetadataOnly: !current.hideCodexMetadataOnly }),
      { persist: true, rerunSearch: false },
    );
  };
  registerViewOptionCommand("codexHistoryViewer.toggleHistoryMetadataOnlyFilter", toggleHistoryMetadataOnlyFilter);

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.refreshStatusPane", async () => {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: t("app.loadingStatus") },
        async () => refreshHistoryIndex(false),
      );
      await reloadProjectAssociationCacheForRefresh();
      statusProvider.refresh();
      chatPanels.refreshProjectAssociations();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.filterHistoryDisplayTarget", async () => {
      const canUseArchived = historySourceFilter !== "claude" && getConfig().enableCodexArchivedSessions;
      return applyHistoryDisplayTarget(
        nextHistoryDisplayTarget(resolveEffectiveHistoryDisplayTargetValue(), canUseArchived),
        {
          persist: true,
          rerunSearch: true,
        },
      );
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.filterArchiveLocation", async () => {
      return vscode.commands.executeCommand("codexHistoryViewer.filterHistoryDisplayTarget");
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.filterPinnedDisplayTarget", async () => {
      return applyPinnedDisplayTarget((current) => nextHistoryDisplayTarget(
        current,
        pinnedSourceFilter !== "claude" && getConfig().enableCodexArchivedSessions,
      ), { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.filterPinnedArchiveLocation", async () => {
      return vscode.commands.executeCommand("codexHistoryViewer.filterPinnedDisplayTarget");
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.rebuildCache", async () => {
      const action = t("app.rebuildCacheAction");
      const choice = await vscode.window.showWarningMessage(
        t("app.rebuildCacheConfirm"),
        { modal: true },
        action,
      );
      if (choice !== action) return;

      const rebuildConfig: CodexHistoryViewerConfig = Object.freeze({ ...getConfig() });
      const rebuildDateTime: DateTimeSettings = Object.freeze({ ...resolveDateTimeSettings() });
      const rebuildAgentRunsActivationGeneration = codexAgentRunsActivationGeneration;
      const historyRebuildState: {
        rebuilt: boolean;
        adoptedConfig: CodexHistoryViewerConfig | null;
      } = {
        rebuilt: false,
        adoptedConfig: null,
      };
      const historyStart = createDeferred<vscode.CancellationToken | null>();
      const historySnapshotPromise = rebuildHistorySnapshot(
        rebuildConfig,
        rebuildDateTime,
        rebuildAgentRunsActivationGeneration,
        historyStart.promise,
        (snapshot) => {
          historyRebuildState.rebuilt = true;
          historyRebuildState.adoptedConfig = snapshot.adopted ? snapshot.config : null;
        },
      );
      const maintenanceStart = createDeferred<CacheMaintenanceProgressContext | null>();
      let outcome: "success" | "cancelled" | "failed" = "success";
      const maintenancePromise = enqueueCacheMaintenance(async () => {
        const progressContext = await maintenanceStart.promise;
        if (!progressContext) {
          historyStart.resolve(null);
          await historySnapshotPromise.catch(() => undefined);
          return;
        }
        const { progress, token } = progressContext;
        historyStart.resolve(token);
        const historySnapshot = await historySnapshotPromise;
        if (token.isCancellationRequested) throw new vscode.CancellationError();
        const inventory = createCoordinatedCacheRebuildInventory(historySnapshot);
        await rebuildSearchIndex(
          progress,
          token,
          inventory,
          undefined,
          { refreshStorage: false },
        );
        if (token.isCancellationRequested) throw new vscode.CancellationError();
        if (!SESSION_ANALYSIS_FEATURES_ENABLED) return;
        await sessionAnalysisIndex.rebuildAll({
          sessions: inventory.sessions,
          activeSessions: inventory.sessions,
          historyInventory:
            historySnapshot.index.historySources ?? inventory.sessions,
          config: inventory.searchSnapshot.config,
          token,
          onProgress: (value) => {
            progress.report({ message: t(`analysis.progress.${value.phase}`) });
          },
        });
        if (token.isCancellationRequested) {
          throw new vscode.CancellationError();
        }
      });
      let progressStarted = false;
      try {
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: t("app.rebuildingCache"),
            cancellable: true,
          },
          async (progress, token) => {
            progressStarted = true;
            maintenanceStart.resolve(Object.freeze({ progress, token }));
            return maintenancePromise;
          },
        );
      } catch (error) {
        if (!progressStarted) {
          historyStart.resolve(null);
          maintenanceStart.resolve(null);
        }
        if (error instanceof vscode.CancellationError || error instanceof SessionAnalysisCancelledError) {
          outcome = "cancelled";
        } else {
          outcome = "failed";
          logger.debug(`cache rebuild failed error=${sanitizeDebugError(error)}`);
        }
      } finally {
        if (historyRebuildState.rebuilt) {
          try {
            await refreshStorageStats();
          } catch (error) {
            logger.debug(`cache rebuild storage refresh failed error=${sanitizeDebugError(error)}`);
          }
          if (
            historyRebuildState.adoptedConfig &&
            historyService.isCurrentIndexForConfig(historyRebuildState.adoptedConfig)
          ) {
            refreshViews({ clearSearch: true, reloadProjectAssociations: true });
          } else {
            statusProvider.refresh();
          }
          controlProvider.refresh();
        }
      }
      if (outcome === "success") {
        if (
          historyRebuildState.adoptedConfig &&
          historyService.isCurrentIndexForConfig(historyRebuildState.adoptedConfig)
        ) {
          if (SESSION_ANALYSIS_FEATURES_ENABLED) {
            historyInsightsPanels.refreshAnalysis();
          }
          chatPanels.invalidateBranchNavigation();
        }
        void vscode.window.showInformationMessage(t("app.rebuildCacheDone"));
      } else if (outcome === "cancelled") {
        void vscode.window.showInformationMessage(t("app.rebuildCacheCancelled"));
      } else {
        void vscode.window.showErrorMessage(t("app.rebuildCacheFailed"));
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.rebuildSearchIndex", async () => {
      const startSnapshot = captureHistorySearchStartSnapshot();
      const snapshotPromise = waitForCurrentHistorySearchIndex({
        refreshState: startSnapshot.refreshState,
        config: startSnapshot.config,
        historyService,
        isRequestCurrent: () => true,
      });
      const maintenanceStart = createDeferred<CacheMaintenanceProgressContext | null>();
      const maintenancePromise = enqueueCacheMaintenance(async () => {
        const progressContext = await maintenanceStart.promise;
        if (!progressContext) return;
        const { progress, token } = progressContext;
        await rebuildSearchIndex(progress, token, undefined, snapshotPromise);
      });
      let progressStarted = false;
      try {
        await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: t("app.rebuildingSearchIndex"), cancellable: true },
          async (progress, token) => {
            progressStarted = true;
            maintenanceStart.resolve(Object.freeze({ progress, token }));
            return maintenancePromise;
          },
        );
      } catch (error) {
        if (!progressStarted) maintenanceStart.resolve(null);
        throw error;
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.openStartupSession", async (element: unknown) => {
      if (historyView.selection.length > 1) return;
      const session = historyProvider.resolveStartupSelection(element);
      if (!session) {
        void vscode.window.showInformationMessage(t("app.openSessionFailed"));
        return;
      }
      const reusable = getConfig().previewOpenOnSelection;
      await chatPanels.openSessionPreferExisting(session, {
        fallbackKind: reusable ? "reusable" : "session",
        promoteReusable: !reusable,
        preserveFocus: reusable,
        startupSelection: () => Boolean(historyProvider.resolveStartupSelection(element)),
        isRequestCurrent: () => !startup.disposed,
      });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.openSessionReusable", async (element?: unknown) => {
      await openReusableSessionFromElement(element);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.openFileChangeHistory", async (uri?: unknown, origin?: unknown) => {
      const fileUri = uri instanceof vscode.Uri ? uri : undefined;
      await fileChangeHistoryPanels.openForUri(fileUri, origin);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.showHistoryInsights", async () => {
      if (!SESSION_ANALYSIS_FEATURES_ENABLED) {
        void vscode.window.showInformationMessage(t("analysis.featureDisabled"));
        return;
      }
      const snapshot = historyProvider.createInsightsSnapshot(getDateTimeSettingsKey(resolveDateTimeSettings()));
      await historyInsightsPanels.open(snapshot);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.openCodexAgentParent", async (element?: unknown) => {
      if (!getConfig().agentRunsEnabled) {
        void vscode.window.showInformationMessage(t("codexAgentRuns.disabled"));
        return;
      }
      const session = isSessionNode(element)
        ? element.session
        : resolveSessionFromElementOrFsPath(historyService, element);
      if (!session) return;
      await chatPanels.openCodexAgentParent(session);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.openSession", async (elementOrArgs?: unknown) => {
      const hasDirectFsPath =
        !!elementOrArgs &&
        typeof elementOrArgs === "object" &&
        !isSessionNode(elementOrArgs) &&
        typeof (elementOrArgs as { fsPath?: unknown }).fsPath === "string";
      if (hasDirectFsPath) {
        const session = resolveSessionFromElementOrFsPath(historyService, elementOrArgs);
        if (!session) return;
        const reveal = resolveRevealIndexFromArgs(elementOrArgs);
        const pageSearchSeed = resolvePageSearchSeed(elementOrArgs);
        await chatPanels.openSessionPreferExisting(session, {
          fallbackKind: "session",
          promoteReusable: true,
          revealMessageIndex: reveal,
          pageSearchSeed,
        });
        return;
      }

      const targets = resolveTargets(elementOrArgs);
      const openTargets = collectOpenTargets(targets);
      if (openTargets.length > 1) {
        const total = openTargets.length;
        const limited = openTargets.slice(0, OPEN_MULTI_LIMIT);
        const msg =
          total > OPEN_MULTI_LIMIT
            ? t("app.openMultiConfirmLimit", total, OPEN_MULTI_LIMIT)
            : t("app.openMultiConfirm", total);
        const choice = await vscode.window.showWarningMessage(msg, { modal: true }, { id: "confirm", title: t("common.ok") });
        if (choice?.id !== "confirm") return;
        for (const it of limited) {
          await chatPanels.openSessionPreferExisting(it.session, {
            fallbackKind: "session",
            promoteReusable: true,
            revealMessageIndex: it.revealMessageIndex,
            pageSearchSeed: it.pageSearchSeed,
          });
        }
        return;
      }

      if (openTargets.length === 1) {
        const it = openTargets[0]!;
        await chatPanels.openSessionPreferExisting(it.session, {
          fallbackKind: "session",
          promoteReusable: true,
          revealMessageIndex: it.revealMessageIndex,
          pageSearchSeed: it.pageSearchSeed,
        });
        return;
      }

      const session = resolveSessionFromElementOrActive(historyService, transcriptProvider.scheme, elementOrArgs);
      if (!session) return;
      const pageSearchSeed = resolvePageSearchSeed(elementOrArgs);
      const reveal = resolveRevealIndex(elementOrArgs, pageSearchSeed);
      await chatPanels.openSessionPreferExisting(session, {
        fallbackKind: "session",
        promoteReusable: true,
        revealMessageIndex: reveal,
        pageSearchSeed,
      });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(OPEN_SESSION_FROM_TOOLTIP_COMMAND_ID, async (args?: unknown) => {
      const sessionRef = resolveSessionTooltipReferenceArgument(args);
      if (!sessionRef) return;
      const session = resolveUniqueSessionByTooltipReference(historyService.getIndex().sessions, sessionRef);
      if (!session) return;
      await chatPanels.openSessionPreferExisting(session, {
        fallbackKind: "session",
        promoteReusable: true,
      });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.openSessionMarkdown", async (elementOrArgs?: unknown) => {
      // Switching from the session Webview passes args (fsPath), so do not prefer bulk-selection handling.
      const hasDirectFsPath =
        !!elementOrArgs &&
        typeof elementOrArgs === "object" &&
        !isSessionNode(elementOrArgs) &&
        typeof (elementOrArgs as { fsPath?: unknown }).fsPath === "string";
      if (hasDirectFsPath) {
        const session = resolveSessionFromElementOrFsPath(historyService, elementOrArgs);
        if (!session) return;
        const reveal = resolveRevealIndexFromArgs(elementOrArgs);
        await transcriptProvider.openSessionTranscript(session, { preview: false, revealMessageIndex: reveal });
        return;
      }

      const targets = resolveTargets(elementOrArgs);
      const openTargets = collectOpenTargets(targets);
      if (openTargets.length > 1) {
        const total = openTargets.length;
        const limited = openTargets.slice(0, OPEN_MULTI_LIMIT);
        const msg =
          total > OPEN_MULTI_LIMIT
            ? t("app.openMultiConfirmLimit", total, OPEN_MULTI_LIMIT)
            : t("app.openMultiConfirm", total);
        const choice = await vscode.window.showWarningMessage(msg, { modal: true }, { id: "confirm", title: t("common.ok") });
        if (choice?.id !== "confirm") return;
        for (const it of limited) {
          await transcriptProvider.openSessionTranscript(it.session, {
            preview: false,
            revealMessageIndex: it.revealMessageIndex,
          });
        }
        return;
      }

      if (openTargets.length === 1) {
        const it = openTargets[0]!;
        await transcriptProvider.openSessionTranscript(it.session, {
          preview: false,
          revealMessageIndex: it.revealMessageIndex,
        });
        return;
      }

      const session = resolveSessionFromElementOrActive(historyService, transcriptProvider.scheme, elementOrArgs);
      if (!session) return;
      const pageSearchSeed = resolvePageSearchSeed(elementOrArgs);
      const reveal = resolveRevealIndex(elementOrArgs, pageSearchSeed);
      await transcriptProvider.openSessionTranscript(session, { preview: false, revealMessageIndex: reveal });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.copyResumePrompt", async (elementOrArgs?: unknown) => {
      // Resolve exactly one target session from tree selection or webview args, then copy its prompt excerpt.
      const session = resolveSingleSessionTarget(elementOrArgs);
      if (!session) return false;

      try {
        const { timeZone } = resolveDateTimeSettings();
        const excerpt = await renderResumeContext(session.fsPath, {
          claudeSessionsRoot: session.source === "claude" ? session.storage.rootPath : undefined,
          timeZone,
          maxMessages: RESUME_MAX_MESSAGES,
          maxChars: RESUME_MAX_CHARS,
          includeContext: false,
          sessionInventory:
            historyService.getIndex().historySources ?? historyService.getIndex().sessions,
        });
        await vscode.env.clipboard.writeText(excerpt);
        void vscode.window.showInformationMessage(t("app.copyResumePromptDone"));
        return true;
      } catch {
        void vscode.window.showErrorMessage(t("app.copyResumePromptFailed"));
        return false;
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.copySessionId", async (elementOrArgs?: unknown) => {
      const session = resolveSingleSessionInfoTarget(elementOrArgs);
      if (!session) {
        void vscode.window.showErrorMessage(t("app.copySessionIdFailed"));
        return false;
      }
      const sessionId = validateCliResumeSessionId(session.meta.id, session.source);
      if (!sessionId) {
        void vscode.window.showErrorMessage(t("app.copySessionIdFailed"));
        return false;
      }
      try {
        await vscode.env.clipboard.writeText(sessionId);
        void vscode.window.showInformationMessage(t("app.copySessionIdDone"));
        return true;
      } catch {
        void vscode.window.showErrorMessage(t("app.copySessionIdFailed"));
        return false;
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.copySessionFilePath", async (elementOrArgs?: unknown) => {
      const session = resolveSingleSessionInfoTarget(elementOrArgs);
      if (!session) {
        void vscode.window.showErrorMessage(t("app.copySessionFilePathFailed"));
        return false;
      }
      try {
        await vscode.env.clipboard.writeText(session.fsPath);
        void vscode.window.showInformationMessage(t("app.copySessionFilePathDone"));
        return true;
      } catch {
        void vscode.window.showErrorMessage(t("app.copySessionFilePathFailed"));
        return false;
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.revealSessionFile", async (elementOrArgs?: unknown) => {
      const session = resolveSingleSessionInfoTarget(elementOrArgs);
      if (!session) {
        void vscode.window.showErrorMessage(t("app.revealSessionFileFailed"));
        return false;
      }
      try {
        const uri = vscode.Uri.file(session.fsPath);
        const stat = await vscode.workspace.fs.stat(uri);
        if ((stat.type & vscode.FileType.File) === 0) throw new Error();
        await vscode.commands.executeCommand("revealFileInOS", uri);
        return true;
      } catch {
        void vscode.window.showErrorMessage(t("app.revealSessionFileFailed"));
        return false;
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.resumeSessionInCodex", async (elementOrArgs?: unknown) => {
      const session = resolveSingleSessionTarget(elementOrArgs);
      if (!session) {
        void vscode.window.showErrorMessage(t("app.resumeSessionInCodexFailed"));
        return false;
      }
      if (session.storage.archiveState === "archived") {
        void vscode.window.showInformationMessage(t("app.resumeArchivedUseRestore"));
        return false;
      }

      const opened = await openSessionInOpenAiCodex(session);
      if (!opened) return false;

      void vscode.window.showInformationMessage(t("app.resumeSessionInCodexDone"));
      return true;
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.resumeSessionInClaude", async (elementOrArgs?: unknown) => {
      const session = resolveSingleSessionTarget(elementOrArgs);
      if (!session) return false;

      const opened = await openSessionInClaudeCode(session);
      if (!opened) return false;

      void vscode.window.showInformationMessage(t("app.resumeSessionInClaudeDone"));
      return true;
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.resumeSessionInCodexCli", async (elementOrArgs?: unknown) =>
      cliResumeService.prepare(elementOrArgs, "codex"),
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.resumeSessionInClaudeCli", async (elementOrArgs?: unknown) =>
      cliResumeService.prepare(elementOrArgs, "claude"),
    ),
  );

  context.subscriptions.push(vscode.commands.registerCommand("codexHistoryViewer.resumeSessionInAntigravityCli", async (elementOrArgs?: unknown) =>
    cliResumeService.prepare(elementOrArgs, "antigravity")));
  context.subscriptions.push(vscode.commands.registerCommand("codexHistoryViewer.resumeSessionInAntigravity", async (elementOrArgs?: unknown) => {
    const session = resolveSingleSessionTarget(elementOrArgs);
    if (!session) { void vscode.window.showErrorMessage(t("app.resumeSessionInAntigravityFailed")); return false; }
    return antigravityResumeService.resume(session);
  }));

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.handoffToClaude", async (elementOrArgs?: unknown) =>
      runHandoffToClaude(elementOrArgs),
    ),
  );
  context.subscriptions.push(vscode.commands.registerCommand("codexHistoryViewer.handoffToAntigravity", async (input?: unknown) => {
    const session = resolveSingleSessionTarget(input); return session && session.source !== "antigravity" ? nativeHandoffActions.run(session, "antigravity", "dispatch") : false;
  }));
  context.subscriptions.push(vscode.commands.registerCommand("codexHistoryViewer.handoffToCodex", async (input?: unknown) => {
    const session = resolveSingleSessionTarget(input); return session?.source === "antigravity" ? nativeHandoffActions.run(session, "codex", "dispatch") : false;
  }));

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.copyHandoffPrompt", copyHandoffPromptToClipboard),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.copyHandoffPath", copyHandoffPathToClipboard),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.createHandoffFile", createHandoffFileForSession),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.openSessionHandoff", openSessionHandoff),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.openSettings", () => {
      settingsPanel.open();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.searchConfigureDefaultRoles", async () => {
      const items = SEARCH_ROLE_ORDER.map((role) => ({ label: role, role }));
      const current = new Set(getConfiguredDefaultSearchRoles());
      const picked = await new Promise<readonly (typeof items)[number][] | undefined>((resolve) => {
        const qp = vscode.window.createQuickPick<(typeof items)[number]>();
        qp.title = t("search.roles.defaultTitle");
        qp.placeholder = t("search.roles.defaultPlaceholder");
        qp.canSelectMany = true;
        qp.items = items;
        qp.selectedItems = items.filter((it) => current.has(it.role));
        let done = false;
        const finish = (value: readonly (typeof items)[number][] | undefined): void => {
          if (done) return;
          done = true;
          resolve(value);
          qp.dispose();
        };
        qp.onDidAccept(() => finish(qp.selectedItems));
        qp.onDidHide(() => finish(undefined));
        qp.show();
      });
      if (!picked) return;

      const next = sanitizeIndexedSearchRoles(picked.map((x) => x.role));
      await vscode.workspace
        .getConfiguration("codexHistoryViewer")
        .update(SEARCH_DEFAULT_ROLES_CONFIG, next, vscode.ConfigurationTarget.Global);
      statusProvider.refresh();
      void vscode.window.showInformationMessage(t("search.roles.defaultUpdated", next.join(", ")));
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.search", async () => {
      await promptSearchQuickPick();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.searchRerun", async () => {
      if (lastSearchRequest) {
        await executeSearch(lastSearchRequest);
        return;
      }
      await promptSearchQuickPick();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.searchClearResults", async () => {
      if (!searchProvider.root) return;
      clearVisibleSearchResults();
      statusProvider.refresh();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.searchFilterByTag", async (tagArg?: unknown) => {
      const singleTag = typeof tagArg === "string" ? tagArg.trim() : "";
      const applySearchTagShortcut = async (
        nextTags: readonly string[] | ((currentTags: readonly string[]) => readonly string[]),
      ): Promise<void> => {
        const hadVisibleSearch = !!searchProvider.root;
        const changed = await applyHistoryFilters((current) => ({
          tags: sanitizeTagFilter(
            typeof nextTags === "function" ? nextTags(current.tags) : nextTags,
          ),
        }), { persist: true });
        if (!changed) return;
        if (!hadVisibleSearch) {
          void vscode.window.showInformationMessage(t("search.tagFilter.deferred"));
        }
      };

      if (singleTag) {
        await applySearchTagShortcut((currentTags) => {
          const normalizedCurrent = sanitizeTagFilter(currentTags);
          const isSameSingle =
            normalizedCurrent.length === 1 &&
            normalizedCurrent[0]!.toLowerCase() === singleTag.toLowerCase();
          return isSameSingle ? [] : [singleTag];
        });
        return;
      }

      const tagStats = annotationStore.listTagStats(historyService.getIndex());
      if (tagStats.length === 0) {
        void vscode.window.showInformationMessage(t("tag.noTagsAvailable"));
        return;
      }

      const items = tagStats.map((x) => ({
        label: `#${x.tag}`,
        description: `${x.count}`,
        tag: x.tag,
      }));

      const picked = await new Promise<readonly (typeof items)[number][] | undefined>((resolve) => {
        const qp = vscode.window.createQuickPick<(typeof items)[number]>();
        qp.title = t("search.tagFilter.title");
        qp.placeholder = t("search.tagFilter.placeholder");
        qp.canSelectMany = true;
        qp.items = items;
        const currentKeys = new Set(historyTagFilter.map((x) => x.toLowerCase()));
        qp.selectedItems = items.filter((x) => currentKeys.has(x.tag.toLowerCase()));
        let done = false;
        const finish = (value: readonly (typeof items)[number][] | undefined): void => {
          if (done) return;
          done = true;
          resolve(value);
          qp.dispose();
        };
        qp.onDidAccept(() => finish(qp.selectedItems));
        qp.onDidHide(() => finish(undefined));
        qp.show();
      });
      if (!picked) return;

      await applySearchTagShortcut(picked.map((x) => x.tag));
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.clearSearchTagFilter", async () => {
      const hadVisibleSearch = !!searchProvider.root;
      const changed = await applyHistoryFilters({ tags: [] }, { persist: true });
      if (changed && !hadVisibleSearch) {
        void vscode.window.showInformationMessage(t("search.tagFilter.deferred"));
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.filterPinned", async () => {
      const idx = historyService.getIndex();
      const change = await promptHistoryFilter(idx, {
        date: pinnedFilter,
        projectCwd: pinnedProjectCwd,
        source: pinnedSourceFilter,
        sourceOptions: getHistorySourceOptionsForPrompt(),
        displayTarget: resolveEffectivePinnedDisplayTargetValue(),
        tags: pinnedTagFilter,
        availableTags: annotationStore.listTagStats().map((x) => x.tag),
        getProjectDisplayName: (projectCwd) => getProjectDisplayName(projectCwd, 80),
        getCanonicalProjectKey,
        placeholder: t("pinned.filter.placeholder"),
        allDateLabel: t("pinned.filter.all"),
      });
      if (!change) return;
      if (change.kind === "project") cancelPinnedStartup();
      await applyPinnedFilters(() => ({
        date: change.kind === "date" ? change.date : pinnedFilter,
        projectCwd: change.kind === "project" ? change.projectCwd : pinnedProjectCwd,
        source: change.kind === "source" ? change.source : pinnedSourceFilter,
        displayTarget: change.kind === "displayTarget" ? change.displayTarget : pinnedDisplayTarget,
        tags: change.kind === "tags" ? change.tags : pinnedTagFilter,
      }), { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.filterPinnedByTag", async (tagArg?: unknown) => {
      const singleTag = typeof tagArg === "string" ? tagArg.trim() : "";
      if (singleTag) {
        const isSameSingle =
          pinnedTagFilter.length === 1 &&
          pinnedTagFilter[0]!.toLowerCase() === singleTag.toLowerCase();
        await applyPinnedTagFilter(isSameSingle ? [] : [singleTag], { persist: true });
        return;
      }

      const tagStats = annotationStore.listTagStats(historyService.getIndex());
      if (tagStats.length === 0) {
        void vscode.window.showInformationMessage(t("tag.noTagsAvailable"));
        return;
      }

      const items = tagStats.map((x) => ({
        label: `#${x.tag}`,
        description: `${x.count}`,
        tag: x.tag,
      }));

      const picked = await new Promise<readonly (typeof items)[number][] | undefined>((resolve) => {
        const qp = vscode.window.createQuickPick<(typeof items)[number]>();
        qp.title = t("pinned.tagFilter.title");
        qp.placeholder = t("pinned.tagFilter.placeholder");
        qp.canSelectMany = true;
        qp.items = items;
        const currentKeys = new Set(pinnedTagFilter.map((x) => x.toLowerCase()));
        qp.selectedItems = items.filter((x) => currentKeys.has(x.tag.toLowerCase()));
        let done = false;
        const finish = (value: readonly (typeof items)[number][] | undefined): void => {
          if (done) return;
          done = true;
          resolve(value);
          qp.dispose();
        };
        qp.onDidAccept(() => finish(qp.selectedItems));
        qp.onDidHide(() => finish(undefined));
        qp.show();
      });
      if (!picked) return;

      await applyPinnedTagFilter(picked.map((x) => x.tag), { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.clearPinnedTagFilter", async () => {
      if (pinnedTagFilter.length === 0) return;
      await applyPinnedTagFilter([], { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.clearPinnedFilter", async () => {
      await clearPinnedFilters({ persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.filterPinnedCurrentProject", async () => {
      const workspaceFolder = resolveCurrentWorkspaceFolder();
      if (!workspaceFolder) {
        void vscode.window.showInformationMessage(t("pinned.project.scope.noWorkspace"));
        await applyPinnedProjectState({ scope: "all" }, { persist: true });
        return;
      }

      await applyPinnedProjectState(
        () => ({ display: "list", scope: pinnedProjectScope === "currentGroup" ? "all" : "currentGroup" }),
        { persist: true },
      );
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.showPinnedProjectGrouped", async () => {
      await applyPinnedProjectState({ display: "project", scope: "all" }, { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.clearPinnedProjectMode", async () => {
      await applyPinnedProjectState({ projectCwd: null, display: "list", scope: "all" }, { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.togglePinnedProjectDisplay", async () => {
      await applyPinnedProjectState(
        () => ({ display: pinnedProjectDisplay === "project" ? "list" : "project" }),
        { persist: true },
      );
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.togglePinnedProjectScope", async () => {
      cancelPinnedStartup();
      if (pinnedProjectScope !== "currentGroup" && !resolveCurrentWorkspaceFolder()) {
        void vscode.window.showInformationMessage(t("pinned.project.scope.noWorkspace"));
        return;
      }
      await applyPinnedProjectState(() => ({ scope: pinnedProjectScope === "currentGroup" ? "all" : "currentGroup" }), { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.searchRunRecent", async () => {
      await promptSearchQuickPick();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.searchManageHistory", async () => {
      await promptSearchQuickPick();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.searchClearHistory", async () => {
      await clearSearchHistory();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.searchRunPreset", async () => {
      await promptSearchPresetQuickPick();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.searchSavePreset", async () => {
      if (!lastSearchRequest || !searchProvider.root) {
        void vscode.window.showInformationMessage(t("savedSearches.noRequestToSave"));
        return;
      }

      // Capture the published result before the picker can overlap another search.
      const published = lastPublishedSearch;
      const queryInput = published?.queryInput ?? lastSearchRequest.queryInput;
      const choice = await vscode.window.showQuickPick([
        { label: t("savedSearches.queryOnly"), withScope: false },
        ...(published ? [{ label: t("savedSearches.withScope"), detail: describeSearchPresetScope(published.scope), withScope: true }] : []),
      ], { title: t("savedSearches.save.title") });
      if (!choice) return;
      try {
        const saved = await searchPresetStore.save({ queryInput, ...(choice.withScope && published ? { scope: published.scope } : {}) });
        updateHasSearchPresetsContext();
        statusProvider.refresh();
        void vscode.window.showInformationMessage(t("savedSearches.saved", saved.queryInput));
      } catch {
        void vscode.window.showErrorMessage(t("savedSearches.saveFailed"));
      }
    }),
  );

  const metadataStores = {
    annotations: annotationStore,
    titles: titleOverrideStore,
    pins: pinStore,
    bookmarks: bookmarkStore,
    hidden: hiddenSessionStore,
  } as const;

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.exportSessions", async (element?: unknown) => {
      const targets = resolveTargets(element);
      const hasDateGroup = targets.some(target => target instanceof DayNode || target instanceof MonthNode || target instanceof YearNode);
      const sessions = collectSessionsFromTargets(targets, hasDateGroup);
      if (sessions.length === 0) {
        void vscode.window.showInformationMessage(t("export.noSessionsSelected"));
        return;
      }

      const selectionKey = (session: SessionSummary): string =>
        JSON.stringify([session.source, session.identityKey, normalizeFsPathKey(session.fsPath)]);
      const originalKeys = new Set(sessions.map(selectionKey));
      const collectCurrentDateSelection = () => collectSessionsFromTargets(targets, true)
        .map(findCurrentMetadataSession).filter((session): session is SessionSummary => session !== undefined);
      const sources = new Set(sessions.map(session => session.source));
      const exportScope = sources.has("antigravity") ? captureAntigravitySourceScope(getConfig(), historyService.getIndex(), sessions) : undefined;
      const isExportCurrent = (): boolean => {
        if (!exportScope) return true;
        const currentConfig = getConfig(), currentIndex = historyService.getIndex();
        return isAntigravitySourceScopeCurrent(exportScope, currentConfig, currentIndex) &&
          sessions.every(session => session.source !== "antigravity" || hasAntigravitySessionPermission(currentConfig, currentIndex, session));
      };
      if (!isExportCurrent()) {
        void vscode.window.showWarningMessage(t("export.selectionChanged"));
        return;
      }
      const mode = await showExportFormatDialog(sources);
      if (!mode) return;
      const selectionUnchanged = (): boolean => {
        if (!hasDateGroup) return true;
        const current = collectCurrentDateSelection();
        return current.length === originalKeys.size && current.every(session => originalKeys.has(selectionKey(session)));
      };
      if (!isExportCurrent() || !selectionUnchanged()) {
        void vscode.window.showWarningMessage(t("export.selectionChanged"));
        return;
      }
      const exportTargets = new Map(exportScope?.targets.map(target => [target.fsPath, target]));
      const isExportSessionCurrent = (session: SessionSummary): boolean => {
        if (session.source !== "antigravity") return true;
        const target = exportTargets.get(session.fsPath);
        if (!exportScope || !target) return false;
        const currentConfig = getConfig(), currentIndex = historyService.getIndex();
        return isAntigravitySourceScopeEnvironmentCurrent(exportScope, currentConfig, currentIndex) &&
          isAntigravitySourceScopeTargetCurrent(target, currentIndex) &&
          hasAntigravitySessionPermission(currentConfig, currentIndex, session);
      };
      const resolveSessionsAfterDestination = hasDateGroup ? () => {
        const index = historyService.getIndex();
        const selected = collectCurrentDateSelection().filter(session =>
          originalKeys.has(selectionKey(session)) && isExportSessionCurrent(session));
        return { index, inventory: index.historySources ?? index.sessions, sessions: selected };
      } : undefined;
      if (mode === "metadata") {
        await exportSessionMetadata(historyService.getIndex(), metadataStores, sessions, getExtensionVersion(context.extension.packageJSON),
          resolveSessionsAfterDestination);
        return;
      }

      const resolveOriginalTitles = (selected: readonly SessionSummary[]) => selected.map(session => session.source === "antigravity"
        ? { ...session, displayTitle: historyService.resolveCurrentDisplayTitle(session) }
        : session);
      const result =
        mode === "masked"
          ? await exportMaskedTranscripts({
              sessions,
              resolveSessionsAfterDestination,
              isCurrent: exportScope ? isExportSessionCurrent : undefined,
              sessionInventory:
                historyService.getIndex().historySources ?? historyService.getIndex().sessions,
            })
          : await exportSessions({
              sessions: resolveOriginalTitles(sessions),
              resolveSessionsAfterDestination: resolveSessionsAfterDestination && (() => {
                const { inventory, sessions: current } = resolveSessionsAfterDestination();
                return { inventory, sessions: resolveOriginalTitles(current) };
              }),
              isCurrent: exportScope ? isExportSessionCurrent : undefined,
              sessionInventory:
                historyService.getIndex().historySources ?? historyService.getIndex().sessions,
              codexSessionsRoot: getConfig().sessionsRoot,
              claudeSessionsRoot: getConfig().claudeSessionsRoot,
              createMetadata: (exportedSessions) =>
                createSessionMetadataBackup(historyService.getIndex(), {
                  annotations: annotationStore,
                  titles: titleOverrideStore,
                  pins: pinStore,
                  bookmarks: bookmarkStore,
                  hidden: hiddenSessionStore,
                }, exportedSessions, getExtensionVersion(context.extension.packageJSON)),
            });
      if (!result) return;

      void vscode.window.showInformationMessage(
        t("export.done", result.exported, result.failed, result.skipped),
      );
      if (mode === "raw" && result.metadataStatus === "failed") {
        void vscode.window.showWarningMessage(t("export.metadataFailed"));
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.cleanupMissingPins", () => undoService.withMetadataRestoreScope(async scope => {
      const candidates = pinStore.getAll().filter(pin => !historyService.findByFsPath(pin.fsPath));
      const canRemoveMissingPin = async (pin: PinEntry): Promise<boolean> => {
        const cfg = getConfig(), index = historyService.getIndex(), source = pin.source ?? resolvePinnedEntrySource(pin.fsPath, cfg);
        if (!source || isPendingSessionMove(pin.fsPath) || !isSourceInventoryComplete(index.sourceInventoryStates, source, cfg) || historyService.findByFsPath(pin.fsPath)
          || !index.sourceInventoryStates[source].allowedRoots.some(root => isPathInsideRoot(pin.fsPath, root))) return false;
        try { await fs.lstat(pin.fsPath); return false; }
        catch (error) {
          // Only confirmed absence in the same authoritative snapshot permits metadata removal.
          return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT" && historyService.getIndex() === index && hasSameHistoryIndexConfig(cfg, getConfig()));
        }
      };
      const missingPins: PinEntry[] = [];
      for (const pin of candidates) if (await canRemoveMissingPin(pin)) missingPins.push(pin);
      const skippedCount = candidates.length - missingPins.length;
      if (skippedCount) void vscode.window.showInformationMessage(t("pins.missingUnverifiedSkipped", skippedCount));
      const missingPaths = missingPins.map((pin) => pin.fsPath);
      if (missingPaths.length === 0) {
        void vscode.window.showInformationMessage(t("pins.noMissing"));
        return;
      }

      const choice = await vscode.window.showWarningMessage(
        t("pins.removeMissingConfirm", missingPaths.length),
        { modal: true },
        { id: "confirm", title: t("common.ok") },
      );
      if (choice?.id !== "confirm") return;
      const { unpinned, confirmedPins } = await metadataMutationCoordinator.runExclusive(async () => {
        const selected = new Map(missingPins.map(pin => [pin.cacheKey, pin]));
        const confirmedPins: PinEntry[] = [];
        for (const pin of pinStore.getAll()) {
          const original = selected.get(pin.cacheKey);
          if (original && original.pinnedAt === pin.pinnedAt && original.identityKey === pin.identityKey &&
              await canRemoveMissingPin(pin)) confirmedPins.push(pin);
        }
        const removablePins = confirmedPins.filter(pin => !isPendingSessionMove(pin.fsPath));
        const { unpinned } = await pinStore.unpinMany(removablePins.map(pin => pin.fsPath));
        undoService.captureMetadataRestoreSnapshots(scope, removablePins);
        return { unpinned, confirmedPins: removablePins };
      });
      refreshViews();
      if (unpinned > 0) {
        const undoAction = pushMetadataRestoreUndo(scope, t("undo.label.cleanupMissingPins", unpinned), confirmedPins,
          restorePins, () => refreshViews());
        const message = t("app.cleanupMissingPinsDone", unpinned);
        if (undoAction) offerUndo(message, undoAction);
        else void vscode.window.showInformationMessage(message);
      }
    })),
  );

  let legacyCleanupInProgress = false;
  const deleteLegacyData = async (): Promise<void> => {
    if (legacyCleanupInProgress) return;
    legacyCleanupInProgress = true;
    try {
      const plan = await planLegacyStorageCleanup(context.globalStorageUri);
      if (plan.entries.length === 0) {
        if (plan.unverified) void vscode.window.showWarningMessage(t("legacyCleanup.unavailable"));
        else void vscode.window.showInformationMessage(t("legacyCleanup.empty"));
        return;
      }
      const backups = plan.entries.filter(entry => entry.kind === "backup").length;
      const choice = await vscode.window.showWarningMessage(
        t("legacyCleanup.confirm", backups, plan.entries.length - backups),
        { modal: true, detail: t("legacyCleanup.detail") },
        { id: "delete", title: t("legacyCleanup.action") },
      );
      if (choice?.id !== "delete") return;

      const result = await cleanupLegacyStorage(context.globalStorageUri, plan);
      if (result.failed) void vscode.window.showWarningMessage(t("legacyCleanup.partial", result.removed, result.failed));
      else void vscode.window.showInformationMessage(t("legacyCleanup.removed", result.removed));
    } finally {
      try {
        await refreshStorageStats();
        statusProvider.refresh();
      } finally {
        legacyCleanupInProgress = false;
        settingsPanel.refreshLegacyCleanup();
      }
    }
  };
  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.deleteLegacyData", deleteLegacyData),
    vscode.commands.registerCommand("codexHistoryViewer.emptyTrash", deleteLegacyData),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.cleanupHandoffs", async () => {
      const { handoffCount, handoffBytes } = await refreshStorageStats();

      if (handoffCount === 0) {
        void vscode.window.showInformationMessage(t("handoff.cleanupEmpty"));
        return;
      }

      const choice = await vscode.window.showWarningMessage(
        t("handoff.cleanupConfirm", handoffCount, formatBytesForUi(handoffBytes)),
        { modal: true },
        { id: "confirm", title: t("common.ok") },
      );
      if (choice?.id !== "confirm") return;

      const result = await cleanupHandoffs(context.globalStorageUri, { mode: "all" });
      await refreshStorageStats();
      statusProvider.refresh();

      if (result.failedPaths.length > 0) {
        void vscode.window.showWarningMessage(
          t("handoff.cleanupPartialFailed", result.removedHandoffs, result.failedPaths.length),
        );
        return;
      }

      void vscode.window.showInformationMessage(t("handoff.cleanupRemoved", result.removedHandoffs));
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.undoLastAction", () => undoLastAction()),
  );

  const resolveCustomTitleSession = (element?: unknown): SessionSummary | undefined => {
    // Only commands without an explicit target may use the active transcript.
    if (element === undefined) {
      const doc = vscode.window.activeTextEditor?.document;
      if (doc?.uri.scheme !== transcriptProvider.scheme) return undefined;
      element = { fsPath: new URLSearchParams(doc.uri.query).get("fsPath") };
    }
    if (isSessionNode(element)) element = { fsPath: element.session.fsPath };
    if (!element || typeof element !== "object") return undefined;
    if (!("fsPath" in element)) {
      const session = resolveSessionFromElementOrFsPath(historyService, element);
      return session && !isPendingSessionMove(session.fsPath) ? session : undefined;
    }

    const fsPath = validateSessionCommandFsPath(element.fsPath);
    if (!fsPath || isPendingSessionMove(fsPath)) return undefined;
    const index = historyService.getIndex();
    const source = findSessionHistorySource(index, normalizeCacheKey(fsPath));
    const identityKey = resolveSessionIdentityKeyArgument(element);
    if (!source || ("identityKey" in element && identityKey !== source.identityKey)) return undefined;
    // Titles are shared by conversation, while the explicit physical path remains authoritative.
    const session = index.byIdentityKey.get(source.identityKey) ?? source;
    return isPendingSessionMove(session.fsPath) ? undefined : session;
  };

  const resolveMetadataTitleTarget = (session: SessionSummary, location: MetadataRestoreLocation): SessionSummary | undefined => {
    if (location.fsPath === session.fsPath) return session;
    const moved = { ...session, fsPath: location.fsPath, cacheKey: location.cacheKey };
    const index = historyService.getIndex();
    const indexed = findSessionHistorySource(index, location.cacheKey);
    if (indexed) return findSameSessionHistorySource(index, moved);
    // A confirmed Codex move can reach a location that is excluded from the current inventory.
    return session.source === "codex" && session.meta.id ? moved : undefined;
  };

  const clearCustomTitleForSession = async (session: SessionSummary, scope: MetadataRestoreScope): Promise<boolean> => {
    const result = await metadataMutationCoordinator.runExclusive(async () => {
      const location = undoService.resolveMetadataRestoreLocation(scope, session.fsPath);
      const current = location && resolveMetadataTitleTarget(session, location);
      if (!current) return undefined;
      const previousTitle = normalizeCustomTitle(titleOverrideStore.getTitle(current) ?? current.customTitle ?? "");
      const changed = await titleOverrideStore.clear(current);
      if (changed) undoService.captureMetadataRestoreSnapshots(scope, [current]);
      return { previousTitle, changed, current };
    });
    if (!result) return false;
    const { previousTitle, changed, current } = result;
    if (!changed) {
      logger.debug(
        formatDebugFields("customTitle clear noop", {
          session: safeDebugBasename(session.fsPath),
          hadTitle: !!previousTitle,
        }),
      );
      void vscode.window.showInformationMessage(t("customTitle.noChanges"));
      return false;
    }

    await refreshAfterTitleOverrideChange();
    logger.debug(
      formatDebugFields("customTitle clear done", {
        session: safeDebugBasename(session.fsPath),
        hadTitle: !!previousTitle,
      }),
    );
    const undoAction = previousTitle
      ? pushMetadataRestoreUndo(
        scope,
        t("undo.label.customTitleClear"),
        [current],
        async ([target]) => {
          const relocated = target && resolveMetadataTitleTarget(target.entry, target.location);
          if (!relocated) return 0;
          await titleOverrideStore.set(relocated, previousTitle);
        },
        async () => {
          await refreshAfterTitleOverrideChange();
          logger.debug(
            formatDebugFields("customTitle undoClear done", {
              session: safeDebugBasename(session.fsPath),
            }),
          );
        },
        "none",
      )
      : undefined;
    if (undoAction) {
      offerUndo(t("customTitle.cleared"), undoAction);
    } else {
      void vscode.window.showInformationMessage(t("customTitle.cleared"));
    }
    return true;
  };

  const setCustomTitleForSession = async (session: SessionSummary, scope: MetadataRestoreScope): Promise<boolean> => {
    const input = await vscode.window.showInputBox({
      title: t("customTitle.input.title"),
      prompt: t("customTitle.input.prompt"),
      value: session.customTitle ?? session.displayTitle,
      validateInput: (value) => {
        const normalized = normalizeCustomTitle(value);
        return isCustomTitleTooLong(normalized)
          ? t("customTitle.error.tooLong", getMaxCustomTitleLength())
          : undefined;
      },
    });
    if (input === undefined) return false;

    const nextTitle = normalizeCustomTitle(input);
    if (isCustomTitleTooLong(nextTitle)) {
      void vscode.window.showErrorMessage(t("customTitle.error.tooLong", getMaxCustomTitleLength()));
      return false;
    }

    const originalTitle = normalizeCustomTitle(session.originalTitle ?? session.displayTitle);
    if (!nextTitle || (originalTitle && nextTitle === originalTitle)) {
      return clearCustomTitleForSession(session, scope);
    }

    const result = await metadataMutationCoordinator.runExclusive(async () => {
      const location = undoService.resolveMetadataRestoreLocation(scope, session.fsPath);
      const current = location && resolveMetadataTitleTarget(session, location);
      if (!current) return undefined;
      const previousTitle = normalizeCustomTitle(titleOverrideStore.getTitle(current) ?? "");
      if (previousTitle === nextTitle) return { changed: false, hadTitle: true };
      await titleOverrideStore.set(current, nextTitle);
      return { changed: true, hadTitle: Boolean(previousTitle) };
    });
    if (!result) return false;
    if (!result.changed) {
      logger.debug(
        formatDebugFields("customTitle set noop", {
          session: safeDebugBasename(session.fsPath),
          hadTitle: result.hadTitle,
        }),
      );
      void vscode.window.showInformationMessage(t("customTitle.noChanges"));
      return false;
    }

    await refreshAfterTitleOverrideChange();
    logger.debug(
      formatDebugFields("customTitle set done", {
        session: safeDebugBasename(session.fsPath),
        hadTitle: result.hadTitle,
        length: nextTitle.length,
      }),
    );
    void vscode.window.showInformationMessage(t("customTitle.saved"));
    return true;
  };

  const manageCustomTitleForSession = async (session: SessionSummary, scope: MetadataRestoreScope): Promise<boolean> => {
    const items: Array<vscode.QuickPickItem & { action: "set" | "clear" }> = [
      {
        label: t("customTitle.action.set"),
        action: "set",
      },
    ];
    if (normalizeCustomTitle(session.customTitle ?? "")) {
      items.push({
        label: t("customTitle.action.clear"),
        description: t("customTitle.action.clear.description"),
        action: "clear",
      });
    }

    const picked = await vscode.window.showQuickPick(items, {
      title: t("customTitle.manage.title"),
      placeHolder: t("customTitle.manage.placeholder"),
    });
    if (!picked) return false;
    logger.debug(
      formatDebugFields("customTitle manage pick", {
        session: safeDebugBasename(session.fsPath),
        action: picked.action,
      }),
    );
    return picked.action === "clear" ? clearCustomTitleForSession(session, scope) : setCustomTitleForSession(session, scope);
  };

  type ProjectTreeTarget = ProjectNode | RelatedGroupNode;

  const resolveProjectAliasTarget = (element?: unknown): ProjectTreeTarget | null => {
    // Project alias commands require an explicit tree target to avoid guessing the wrong workspace.
    return !historyProvider.isStartupElement(element) && (element instanceof ProjectNode || element instanceof RelatedGroupNode) && element.cwd
      ? element : null;
  };

  const clearProjectAliasForProject = async (project: ProjectTreeTarget): Promise<boolean> => {
    const cwd = project.cwd;
    if (!cwd) {
      void vscode.window.showInformationMessage(t("projectAlias.noProjectSelected"));
      return false;
    }

    const previous = projectAliasStore.getByCwd(cwd);
    const changed = await projectAliasStore.clearByCwd(cwd);
    if (!changed) {
      void vscode.window.showInformationMessage(t("projectAlias.noChanges"));
      return false;
    }

    refreshAfterProjectAliasChange();
    logger.debug(
      formatDebugFields("projectAlias clear done", {
        project: safeDebugBasename(cwd),
        hadAlias: !!previous?.alias,
      }),
    );
    if (previous?.alias) {
      const undoAction = pushUndoAction(
        t("undo.label.projectAliasClear"),
        async () => {
          await projectAliasStore.set(cwd, previous.alias);
          refreshAfterProjectAliasChange();
        },
        undefined,
        { postUndoRefresh: "none" },
      );
      offerUndo(t("projectAlias.cleared"), undoAction);
    } else {
      void vscode.window.showInformationMessage(t("projectAlias.cleared"));
    }
    return true;
  };

  const setProjectAliasForProject = async (project: ProjectTreeTarget): Promise<boolean> => {
    const cwd = project.cwd;
    if (!cwd) {
      void vscode.window.showInformationMessage(t("projectAlias.noProjectSelected"));
      return false;
    }

    const currentAlias = normalizeProjectAlias(projectAliasStore.getAliasByCwd(cwd) ?? "");
    const fallbackLabel = normalizeProjectAlias(project.fallbackLabel || project.label);
    const input = await vscode.window.showInputBox({
      title: t("projectAlias.input.title"),
      prompt: t("projectAlias.input.prompt"),
      value: currentAlias || fallbackLabel,
      validateInput: (value) => {
        const normalized = normalizeProjectAlias(value);
        return isProjectAliasTooLong(normalized)
          ? t("projectAlias.error.tooLong", getMaxProjectAliasLength())
          : undefined;
      },
    });
    if (input === undefined) return false;

    const nextAlias = normalizeProjectAlias(input);
    if (isProjectAliasTooLong(nextAlias)) {
      void vscode.window.showErrorMessage(t("projectAlias.error.tooLong", getMaxProjectAliasLength()));
      return false;
    }

    if (!nextAlias || (fallbackLabel && nextAlias === fallbackLabel)) {
      return clearProjectAliasForProject(project);
    }
    if (currentAlias === nextAlias) {
      void vscode.window.showInformationMessage(t("projectAlias.noChanges"));
      return false;
    }

    await projectAliasStore.set(cwd, nextAlias);
    refreshAfterProjectAliasChange();
    logger.debug(
      formatDebugFields("projectAlias set done", {
        project: safeDebugBasename(cwd),
        hadAlias: !!currentAlias,
        length: nextAlias.length,
      }),
    );
    const undoAction = pushUndoAction(
      t("undo.label.projectAliasSet"),
      async () => {
        if (currentAlias) await projectAliasStore.set(cwd, currentAlias);
        else await projectAliasStore.clearByCwd(cwd);
        refreshAfterProjectAliasChange();
      },
      undefined,
      { postUndoRefresh: "none" },
    );
    offerUndo(t("projectAlias.saved"), undoAction);
    return true;
  };

  const manageProjectAliasForProject = async (project: ProjectTreeTarget): Promise<boolean> => {
    const items: Array<vscode.QuickPickItem & { action: "set" | "clear" }> = [
      {
        label: t("projectAlias.action.set"),
        action: "set",
      },
    ];
    if (projectAliasStore.getAliasByCwd(project.cwd)) {
      items.push({
        label: t("projectAlias.action.clear"),
        description: t("projectAlias.action.clear.description"),
        action: "clear",
      });
    }

    const picked = await vscode.window.showQuickPick(items, {
      title: t("projectAlias.manage.title"),
      placeHolder: t("projectAlias.manage.placeholder"),
    });
    if (!picked) return false;
    return picked.action === "clear" ? clearProjectAliasForProject(project) : setProjectAliasForProject(project);
  };

  const resolveProjectAssociationTarget = (element?: unknown): ProjectTreeTarget | null => {
    return !historyProvider.isStartupElement(element) && (element instanceof ProjectNode || element instanceof RelatedGroupNode) && element.cwd
      ? element : null;
  };

  const getProjectAssociationSessionCounts = (cwds: readonly string[]): { active: number; archived: number; total: number } => {
    const keys = new Set(cwds.map((cwd) => normalizeProjectKey(cwd)).filter((key) => key.length > 0));
    let active = 0;
    let archived = 0;
    for (const session of historyService.getIndex().sessions) {
      const cwd = typeof session.meta?.cwd === "string" ? session.meta.cwd.trim() : "";
      if (!cwd || !keys.has(normalizeProjectKey(cwd))) continue;
      if (session.storage.archiveState === "archived") archived += 1;
      else active += 1;
    }
    return { active, archived, total: active + archived };
  };

  const formatProjectAssociationModeLabel = (mode: ProjectAssociationMode): string => {
    return mode === "groupOnly" ? t("projectAssociation.mode.groupOnly") : t("projectAssociation.mode.relocate");
  };

  const formatProjectAssociationModeDescription = (mode: ProjectAssociationMode): string => {
    return mode === "groupOnly"
      ? t("projectAssociation.mode.groupOnly.description")
      : t("projectAssociation.mode.relocate.description");
  };

  const formatProjectAssociationModeNote = (mode: ProjectAssociationMode): string => {
    return mode === "groupOnly"
      ? t("projectAssociation.confirm.associateGroupOnlyNote")
      : t("projectAssociation.confirm.associateRelocateNote");
  };

  const pickProjectAssociationMode = async (
    defaultMode: ProjectAssociationMode = "relocate",
  ): Promise<ProjectAssociationMode | null> => {
    const items: Array<vscode.QuickPickItem & { mode: ProjectAssociationMode }> = ([
      "relocate",
      "groupOnly",
    ] as ProjectAssociationMode[]).map((mode) => ({
      label: formatProjectAssociationModeLabel(mode),
      description: formatProjectAssociationModeDescription(mode),
      picked: mode === defaultMode,
      mode,
    }));
    const picked = await vscode.window.showQuickPick(items, {
      title: t("projectAssociation.mode.title"),
      placeHolder: t("projectAssociation.mode.title"),
      matchOnDescription: true,
    });
    return picked?.mode ?? null;
  };

  const getImpactedAssociationSourceCwds = (sourceCwd: string): string[] => {
    const sourceKey = normalizeProjectKey(sourceCwd);
    const byKey = new Map<string, string>();
    if (sourceKey) byKey.set(sourceKey, sourceCwd);
    if (!sourceKey) return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));

    for (const association of projectAssociationStore.getDescendantSourcesForSourceCwd(sourceCwd)) {
      byKey.set(association.sourceKey, association.sourceCwd);
    }
    return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
  };

  const showProjectAssociationPreflightMessage = (result: Exclude<ProjectAssociationSetPreflight, "ok">): void => {
    if (result === "invalid") {
      void vscode.window.showInformationMessage(t("projectAssociation.noProjectSelected"));
      return;
    }
    if (result === "circular") {
      void vscode.window.showInformationMessage(t("projectAssociation.error.circular"));
      return;
    }
    if (result === "sameGroup") {
      void vscode.window.showInformationMessage(t("projectAssociation.error.sameGroup"));
      return;
    }
    if (result === "sameTarget") {
      void vscode.window.showInformationMessage(t("projectAssociation.error.sameTarget"));
      return;
    }
    void vscode.window.showInformationMessage(t("projectAssociation.noChanges"));
  };

  const showProjectAssociationModeChangePreflightMessage = (
    result: Exclude<ProjectAssociationModeChangePreflight, "ok">,
  ): void => {
    if (result === "invalid") {
      void vscode.window.showInformationMessage(t("projectAssociation.noProjectSelected"));
      return;
    }
    if (result === "noAssociation") {
      void vscode.window.showInformationMessage(t("projectAssociation.error.noAssociation"));
      return;
    }
    void vscode.window.showInformationMessage(t("projectAssociation.noChanges"));
  };

  const formatAssociationCountDetail = (cwds: readonly string[]): string => {
    const counts = getProjectAssociationSessionCounts(cwds);
    return t("projectAssociation.sessionCountBreakdown", counts.total, counts.active, counts.archived);
  };

  const formatCwdListPreview = (cwds: readonly string[]): string => {
    const max = 5;
    const shown = cwds.slice(0, max);
    const lines = shown.map((cwd) => `- ${cwd}`);
    if (cwds.length > max) lines.push(t("projectAssociation.tooltip.moreSources", cwds.length - max));
    return lines.join("\n");
  };

  const confirmProjectAssociation = async (
    sourceCwd: string,
    targetCwd: string,
    mode: ProjectAssociationMode,
  ): Promise<boolean> => {
    const impacted = getImpactedAssociationSourceCwds(sourceCwd);
    const countDetail = formatAssociationCountDetail(impacted);
    const sourcePreview = formatCwdListPreview(impacted);
    const message = t(
      "projectAssociation.confirm.associate",
      sourceCwd,
      targetCwd,
      formatProjectAssociationModeLabel(mode),
      countDetail,
      sourcePreview,
      formatProjectAssociationModeNote(mode),
    );
    const confirm = t("projectAssociation.button.associate");
    const picked = await vscode.window.showWarningMessage(message, { modal: true }, confirm);
    return picked === confirm;
  };

  const confirmProjectAssociationModeChange = async (
    association: ProjectAssociation,
    mode: ProjectAssociationMode,
  ): Promise<boolean> => {
    const impacted = getImpactedAssociationSourceCwds(association.sourceCwd);
    const countDetail = formatAssociationCountDetail(impacted);
    const sourcePreview = formatCwdListPreview(impacted);
    const message = t(
      "projectAssociation.confirm.changeMode",
      association.sourceCwd,
      association.targetCwd,
      formatProjectAssociationModeLabel(association.mode),
      formatProjectAssociationModeLabel(mode),
      countDetail,
      sourcePreview,
      formatProjectAssociationModeNote(mode),
    );
    const confirm = t("projectAssociation.button.changeMode");
    const picked = await vscode.window.showWarningMessage(message, { modal: true }, confirm);
    return picked === confirm;
  };

  const applyProjectAssociationSet = async (
    sourceCwd: string,
    targetCwd: string,
    undoLabel: string,
    defaultMode: ProjectAssociationMode = "relocate",
  ): Promise<boolean> => {
    const preflight = projectAssociationStore.evaluateSet(sourceCwd, targetCwd);
    if (preflight !== "ok") {
      showProjectAssociationPreflightMessage(preflight);
      return false;
    }
    const mode = await pickProjectAssociationMode(defaultMode);
    if (!mode) return false;
    if (!(await confirmProjectAssociation(sourceCwd, targetCwd, mode))) return false;

    const before = projectAssociationStore.getAll();
    const changed = await projectAssociationStore.set(sourceCwd, targetCwd, mode);
    if (!changed) {
      void vscode.window.showInformationMessage(t("projectAssociation.noChanges"));
      return false;
    }
    await refreshAfterProjectAssociationChange(before);
    const undoAction = pushUndoAction(
      undoLabel,
      async () => {
        await restoreProjectAssociationsAndRefresh(before);
      },
      undefined,
      { postUndoRefresh: "none" },
    );
    offerUndo(t("projectAssociation.saved"), undoAction);
    return true;
  };

  const pickWorkspaceFolderForProjectAssociation = async (): Promise<string | null> => {
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (folders.length === 0) {
      void vscode.window.showInformationMessage(t("projectAssociation.noWorkspace"));
      return null;
    }
    if (folders.length === 1) return folders[0]!.uri.fsPath;

    const active = resolveCurrentWorkspaceFolder();
    const items = folders
      .map((folder) => ({
        label: folder.name,
        description: folder.uri.fsPath,
        fsPath: folder.uri.fsPath,
        picked: active?.uri.fsPath === folder.uri.fsPath,
      }))
      .sort((a, b) => Number(b.picked) - Number(a.picked) || a.label.localeCompare(b.label));
    const picked = await vscode.window.showQuickPick(items, {
      title: t("projectAssociation.workspace.title"),
      placeHolder: t("projectAssociation.workspace.placeholder"),
    });
    return picked?.fsPath ?? null;
  };

  const buildProjectAssociationCandidates = (excludeCwds: readonly string[]): Array<vscode.QuickPickItem & { cwd: string }> => {
    const excludedKeys = new Set(excludeCwds.map((cwd) => getCanonicalProjectKey(cwd)).filter((key): key is string => !!key));
    const byKey = new Map<string, { cwd: string; count: number; latest: string }>();
    for (const session of historyService.getIndex().sessions) {
      const cwd = typeof session.meta?.cwd === "string" ? session.meta.cwd.trim() : "";
      if (!cwd) continue;
      const key = getCanonicalProjectKey(cwd) ?? normalizeProjectKey(cwd);
      if (!key || excludedKeys.has(key)) continue;
      const displayCwd = projectAssociationStore.getRepresentativeTargetCwd(key) ?? projectAssociationStore.getDisplayCwd(cwd) ?? cwd;
      const existing = byKey.get(key);
      if (existing) {
        existing.count += 1;
        if (normalizeProjectKey(displayCwd) === key) existing.cwd = displayCwd;
        continue;
      }
      byKey.set(key, { cwd: displayCwd, count: 1, latest: `${session.localDate} ${session.timeLabel}` });
    }
    return Array.from(byKey.values())
      .sort((a, b) => (a.latest < b.latest ? 1 : a.latest > b.latest ? -1 : a.cwd.localeCompare(b.cwd)))
      .map((entry) => ({
        label: getProjectDisplayName(entry.cwd, 80),
        description: t("projectAssociation.candidate.description", entry.count),
        detail: entry.cwd,
        cwd: entry.cwd,
      }));
  };

  const buildProjectAssociationProjectItems = (): Array<vscode.QuickPickItem & { project: ProjectNode }> => {
    const byKey = new Map<string, { cwd: string; count: number; latest: string }>();
    for (const session of historyService.getIndex().sessions) {
      const cwd = typeof session.meta?.cwd === "string" ? session.meta.cwd.trim() : "";
      if (!cwd) continue;
      const key = getCanonicalProjectKey(cwd) ?? normalizeProjectKey(cwd);
      if (!key) continue;
      const displayCwd = projectAssociationStore.getRepresentativeTargetCwd(key) ?? projectAssociationStore.getDisplayCwd(cwd) ?? cwd;
      const existing = byKey.get(key);
      if (existing) {
        existing.count += 1;
        if (normalizeProjectKey(displayCwd) === key) existing.cwd = displayCwd;
        continue;
      }
      byKey.set(key, { cwd: displayCwd, count: 1, latest: `${session.localDate} ${session.timeLabel}` });
    }

    for (const association of projectAssociationStore.getAll()) {
      const key = getCanonicalProjectKey(association.targetCwd) ?? association.targetKey;
      if (!key || byKey.has(key)) continue;
      const displayCwd = projectAssociationStore.getDisplayCwd(association.targetCwd) ?? association.targetCwd;
      byKey.set(key, { cwd: displayCwd, count: 0, latest: "" });
    }

    return Array.from(byKey.entries())
      .sort(([, a], [, b]) => (a.latest < b.latest ? 1 : a.latest > b.latest ? -1 : a.cwd.localeCompare(b.cwd)))
      .map(([key, entry]) => {
        const alias = projectAliasStore.getAliasByCwd(entry.cwd) ?? null;
        const label = getProjectDisplayName(entry.cwd, 80);
        const project = new ProjectNode({
          key,
          label,
          cwd: entry.cwd,
          alias,
          fallbackLabel: label,
          sessionCount: entry.count,
          latestLabel: entry.latest,
          description: t("projectAssociation.candidate.description", entry.count),
        });
        return {
          label,
          description: t("projectAssociation.candidate.description", entry.count),
          detail: entry.cwd,
          project,
        };
      });
  };

  const pickProjectAssociationProject = async (): Promise<ProjectNode | null> => {
    const items = buildProjectAssociationProjectItems();
    if (items.length === 0) {
      void vscode.window.showInformationMessage(t("projectAssociation.noCandidates"));
      return null;
    }
    const picked = await vscode.window.showQuickPick(items, {
      title: t("projectAssociation.pickProject.title"),
      placeHolder: t("projectAssociation.pickProject.placeholder"),
      matchOnDescription: true,
      matchOnDetail: true,
    });
    return picked?.project ?? null;
  };

  const associateProjectToWorkspace = async (project: ProjectTreeTarget): Promise<boolean> => {
    const sourceCwd = project.cwd;
    if (!sourceCwd) {
      void vscode.window.showInformationMessage(t("projectAssociation.noProjectSelected"));
      return false;
    }
    const targetCwd = await pickWorkspaceFolderForProjectAssociation();
    if (!targetCwd) return false;
    return applyProjectAssociationSet(sourceCwd, targetCwd, t("undo.label.projectAssociationSet"));
  };

  const associateProjectToAnotherProject = async (sourceCwd: string, targetHint?: string): Promise<boolean> => {
    const candidates = buildProjectAssociationCandidates([sourceCwd]);
    if (candidates.length === 0) {
      void vscode.window.showInformationMessage(t("projectAssociation.noCandidates"));
      return false;
    }
    const picked = await vscode.window.showQuickPick(candidates, {
      title: targetHint ? t("projectAssociation.pickSource.title") : t("projectAssociation.pickTarget.title"),
      placeHolder: targetHint
        ? t("projectAssociation.pickSource.placeholder", targetHint)
        : t("projectAssociation.pickTarget.placeholder"),
      matchOnDescription: true,
      matchOnDetail: true,
    });
    if (!picked) return false;
    return targetHint
      ? applyProjectAssociationSet(picked.cwd, sourceCwd, t("undo.label.projectAssociationSet"))
      : applyProjectAssociationSet(sourceCwd, picked.cwd, t("undo.label.projectAssociationSet"));
  };

  const clearProjectAssociationForProject = async (project: ProjectTreeTarget): Promise<boolean> => {
    const parentAssociation = project.parentAssociation;
    if (parentAssociation) {
      const before = projectAssociationStore.getAll();
      const detached = getImpactedAssociationSourceCwds(parentAssociation.sourceCwd);
      const confirm = t("projectAssociation.button.clear");
      const message = t(
        "projectAssociation.confirm.clear",
        parentAssociation.sourceCwd,
        parentAssociation.targetCwd,
        formatAssociationCountDetail(detached),
        detached.length,
      );
      if ((await vscode.window.showWarningMessage(message, { modal: true }, confirm)) !== confirm) return false;
      if (!(await projectAssociationStore.removeBySourceCwd(parentAssociation.sourceCwd))) return false;
      await refreshAfterProjectAssociationChange(before);
      const undoAction = pushUndoAction(
        t("undo.label.projectAssociationClear"),
        async () => {
          await restoreProjectAssociationsAndRefresh(before);
        },
        undefined,
        { postUndoRefresh: "none" },
      );
      offerUndo(t("projectAssociation.cleared"), undoAction);
      return true;
    }

    const targetCwd = project.cwd;
    if (!targetCwd) {
      void vscode.window.showInformationMessage(t("projectAssociation.noProjectSelected"));
      return false;
    }
    const sources = projectAssociationStore.getDirectSourcesForTargetCwd(targetCwd);
    if (sources.length === 0) {
      void vscode.window.showInformationMessage(t("projectAssociation.noChanges"));
      return false;
    }

    const allItem = {
      label: t("projectAssociation.action.clearAll"),
      description: t("projectAssociation.clearAll.description", sources.length),
      source: null as ProjectAssociation | null,
    };
    const sourceItems = sources.map((source) => ({
      label: source.sourceCwd,
      description: `${formatProjectAssociationModeLabel(source.mode)} - ${formatAssociationCountDetail(getImpactedAssociationSourceCwds(source.sourceCwd))}`,
      source,
    }));
    const picked = await vscode.window.showQuickPick([allItem, ...sourceItems], {
      title: t("projectAssociation.clear.title"),
      placeHolder: t("projectAssociation.clear.placeholder"),
      matchOnDescription: true,
      matchOnDetail: true,
    });
    if (!picked) return false;

    const before = projectAssociationStore.getAll();
    if (picked.source) {
      const confirm = t("projectAssociation.button.clear");
      const detached = getImpactedAssociationSourceCwds(picked.source.sourceCwd);
      const message = t(
        "projectAssociation.confirm.clear",
        picked.source.sourceCwd,
        targetCwd,
        formatAssociationCountDetail(detached),
        detached.length,
      );
      if ((await vscode.window.showWarningMessage(message, { modal: true }, confirm)) !== confirm) return false;
      if (!(await projectAssociationStore.removeBySourceCwd(picked.source.sourceCwd))) return false;
    } else {
      const confirm = t("projectAssociation.button.clear");
      const message = t("projectAssociation.confirm.clearAll", targetCwd, sources.length);
      if ((await vscode.window.showWarningMessage(message, { modal: true }, confirm)) !== confirm) return false;
      await projectAssociationStore.removeDirectSourcesForTargetCwd(targetCwd);
    }
    await refreshAfterProjectAssociationChange(before);
    const undoAction = pushUndoAction(
      picked.source
        ? t("undo.label.projectAssociationClear")
        : t("undo.label.projectAssociationClearAll"),
      async () => {
        await restoreProjectAssociationsAndRefresh(before);
      },
      undefined,
      { postUndoRefresh: "none" },
    );
    offerUndo(t("projectAssociation.cleared"), undoAction);
    return true;
  };

  const showProjectAssociationsForProject = async (project: ProjectTreeTarget): Promise<boolean> => {
    const directSources = projectAssociationStore.getDirectSourcesForTargetCwd(project.cwd);
    const subtreeSources = projectAssociationStore.getSourcesForTargetCwd(project.cwd);
    if (directSources.length === 0 && subtreeSources.length === 0) {
      void vscode.window.showInformationMessage(t("projectAssociation.noChanges"));
      return false;
    }
    const directKeys = new Set(directSources.map((source) => source.sourceKey));
    const nestedSources = subtreeSources.filter((source) => !directKeys.has(source.sourceKey));
    const lines = [t("projectAssociation.show.directHeader")];
    if (directSources.length === 0) lines.push(t("projectAssociation.show.none"));
    else lines.push(...directSources.map((source) => `${source.sourceCwd} (${formatProjectAssociationModeLabel(source.mode)})`));
    if (nestedSources.length > 0) {
      lines.push("", t("projectAssociation.show.subtreeHeader"));
      lines.push(...nestedSources.map((source) => `${source.sourceCwd} (${formatProjectAssociationModeLabel(source.mode)})`));
    }
    void vscode.window.showInformationMessage(
      t("projectAssociation.show.message", project.cwd ?? "", subtreeSources.length, lines.join("\n")),
    );
    return true;
  };

  const pickDirectAssociationSource = async (
    targetCwd: string,
    title: string,
    placeHolder: string,
  ): Promise<ProjectAssociation | null> => {
    const sources = projectAssociationStore.getDirectSourcesForTargetCwd(targetCwd);
    if (sources.length === 0) return null;
    if (sources.length === 1) return sources[0] ?? null;

    const items = sources.map((source) => ({
      label: source.sourceCwd,
      description: formatProjectAssociationModeLabel(source.mode),
      detail: formatAssociationCountDetail(getImpactedAssociationSourceCwds(source.sourceCwd)),
      source,
    }));
    const picked = await vscode.window.showQuickPick(items, {
      title,
      placeHolder,
      matchOnDescription: true,
      matchOnDetail: true,
    });
    return picked?.source ?? null;
  };

  const changeProjectAssociationModeForProject = async (project: ProjectTreeTarget): Promise<boolean> => {
    let association: ProjectAssociation | null = null;
    if (project.parentAssociation) {
      association = projectAssociationStore.getBySourceCwd(project.parentAssociation.sourceCwd);
    } else if (project.cwd) {
      association = await pickDirectAssociationSource(
        project.cwd,
        t("projectAssociation.changeMode.title"),
        t("projectAssociation.changeMode.placeholder"),
      );
    }

    if (!association) {
      void vscode.window.showInformationMessage(t("projectAssociation.error.noAssociation"));
      return false;
    }

    const defaultMode: ProjectAssociationMode = association.mode === "relocate" ? "groupOnly" : "relocate";
    const mode = await pickProjectAssociationMode(defaultMode);
    if (!mode) return false;

    const preflight = projectAssociationStore.evaluateModeChange(association.sourceCwd, mode);
    if (preflight !== "ok") {
      showProjectAssociationModeChangePreflightMessage(preflight);
      return false;
    }
    if (!(await confirmProjectAssociationModeChange(association, mode))) return false;

    const before = projectAssociationStore.getAll();
    const changed = await projectAssociationStore.changeMode(association.sourceCwd, mode);
    if (!changed) {
      void vscode.window.showInformationMessage(t("projectAssociation.noChanges"));
      return false;
    }
    await refreshAfterProjectAssociationChange(before);
    const undoAction = pushUndoAction(
      t("undo.label.projectAssociationChangeMode"),
      async () => {
        await restoreProjectAssociationsAndRefresh(before);
      },
      undefined,
      { postUndoRefresh: "none" },
    );
    offerUndo(t("projectAssociation.saved"), undoAction);
    return true;
  };

  const changeProjectAssociationTarget = async (project: ProjectTreeTarget): Promise<boolean> => {
    const sourceCwd = project.cwd;
    if (!sourceCwd) {
      void vscode.window.showInformationMessage(t("projectAssociation.noProjectSelected"));
      return false;
    }
    const candidates: Array<vscode.QuickPickItem & { action: "project"; cwd: string }> = buildProjectAssociationCandidates([
      sourceCwd,
    ]).map((item) => ({ ...item, action: "project" as const }));
    const workspaceItems: Array<vscode.QuickPickItem & { action: "workspace"; cwd: null }> =
      (vscode.workspace.workspaceFolders?.length ?? 0) > 0
        ? [{ label: t("projectAssociation.action.associateToWorkspace"), action: "workspace" as const, cwd: null }]
        : [];
    if (candidates.length === 0 && workspaceItems.length === 0) {
      void vscode.window.showInformationMessage(t("projectAssociation.noCandidates"));
      return false;
    }
    const picked = await vscode.window.showQuickPick([...workspaceItems, ...candidates], {
      title: t("projectAssociation.pickTarget.title"),
      placeHolder: t("projectAssociation.pickTarget.placeholder"),
      matchOnDescription: true,
      matchOnDetail: true,
    });
    if (!picked) return false;
    if (picked.action === "workspace") {
      const targetCwd = await pickWorkspaceFolderForProjectAssociation();
      if (!targetCwd) return false;
      return applyProjectAssociationSet(sourceCwd, targetCwd, t("undo.label.projectAssociationChangeTarget"));
    }
    return applyProjectAssociationSet(sourceCwd, picked.cwd, t("undo.label.projectAssociationChangeTarget"));
  };

  const manageProjectAssociationForProject = async (project: ProjectTreeTarget): Promise<boolean> => {
    if (!project.cwd) {
      void vscode.window.showInformationMessage(t("projectAssociation.noProjectSelected"));
      return false;
    }
    const directSources = projectAssociationStore.getDirectSourcesForTargetCwd(project.cwd);
    const hasModeChangeTargets = !!project.parentAssociation || directSources.length > 0;
    const hasSources = hasModeChangeTargets || projectAssociationStore.getSourcesForTargetCwd(project.cwd).length > 0;
    const items: Array<vscode.QuickPickItem & { action: "workspace" | "target" | "add" | "mode" | "clear" | "show" | "change" }> = hasSources
      ? [
          { label: t("projectAssociation.action.add"), action: "add" },
          ...(hasModeChangeTargets ? [{ label: t("projectAssociation.action.changeMode"), action: "mode" as const }] : []),
          { label: t("projectAssociation.action.clear"), action: "clear" },
          { label: t("projectAssociation.action.show"), action: "show" },
          { label: t("projectAssociation.action.changeTarget"), action: "change" },
        ]
      : [
          { label: t("projectAssociation.action.associateToWorkspace"), action: "workspace" },
          { label: t("projectAssociation.action.associateToProject"), action: "target" },
        ];

    const picked = await vscode.window.showQuickPick(items, {
      title: t("projectAssociation.manage.title"),
      placeHolder: t("projectAssociation.manage.placeholder"),
    });
    if (!picked) return false;
    switch (picked.action) {
      case "workspace":
        return associateProjectToWorkspace(project);
      case "target":
        return associateProjectToAnotherProject(project.cwd);
      case "add":
        return associateProjectToAnotherProject(project.cwd, project.cwd);
      case "mode":
        return changeProjectAssociationModeForProject(project);
      case "clear":
        return clearProjectAssociationForProject(project);
      case "show":
        return showProjectAssociationsForProject(project);
      case "change":
        return changeProjectAssociationTarget(project);
      default:
        return false;
    }
  };

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.setCustomTitle", (element?: unknown) => undoService.withMetadataRestoreScope(async scope => {
      const session = resolveCustomTitleSession(element);
      if (!session) {
        void vscode.window.showInformationMessage(t("customTitle.noSessionSelected"));
        return false;
      }
      return setCustomTitleForSession(session, scope);
    })),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.clearCustomTitle", (element?: unknown) => undoService.withMetadataRestoreScope(async scope => {
      const session = resolveCustomTitleSession(element);
      if (!session) {
        void vscode.window.showInformationMessage(t("customTitle.noSessionSelected"));
        return false;
      }
      return clearCustomTitleForSession(session, scope);
    })),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.manageCustomTitle", (element?: unknown) => undoService.withMetadataRestoreScope(async scope => {
      const session = resolveCustomTitleSession(element);
      if (!session) {
        void vscode.window.showInformationMessage(t("customTitle.noSessionSelected"));
        return false;
      }
      return manageCustomTitleForSession(session, scope);
    })),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.setProjectAlias", async (element?: unknown) => {
      const project = resolveProjectAliasTarget(element);
      if (!project) {
        void vscode.window.showInformationMessage(t("projectAlias.noProjectSelected"));
        return false;
      }
      return setProjectAliasForProject(project);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.clearProjectAlias", async (element?: unknown) => {
      const project = resolveProjectAliasTarget(element);
      if (!project) {
        void vscode.window.showInformationMessage(t("projectAlias.noProjectSelected"));
        return false;
      }
      return clearProjectAliasForProject(project);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.manageProjectAlias", async (element?: unknown) => {
      const project = resolveProjectAliasTarget(element);
      if (!project) {
        void vscode.window.showInformationMessage(t("projectAlias.noProjectSelected"));
        return false;
      }
      return manageProjectAliasForProject(project);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.manageProjectAssociation", async (element?: unknown) => {
      const project = resolveProjectAssociationTarget(element) ?? (await pickProjectAssociationProject());
      if (!project) {
        return false;
      }
      return manageProjectAssociationForProject(project);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.clearProjectAssociation", async (element?: unknown) => {
      const project = resolveProjectAssociationTarget(element) ?? (await pickProjectAssociationProject());
      if (!project) {
        return false;
      }
      return clearProjectAssociationForProject(project);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.editSessionAnnotation", (element?: unknown) => undoService.withMetadataRestoreScope(async scope => {
      const sessions = resolveAnnotationTargets(element);
      if (sessions.length === 0) {
        void vscode.window.showInformationMessage(t("annotation.noSessionSelected"));
        return;
      }

      const action = await vscode.window.showQuickPick(
        [
          { label: t("annotation.action.edit"), value: "edit" as const },
          { label: t("annotation.action.addExisting"), value: "addExisting" as const },
          { label: t("annotation.action.remove"), value: "remove" as const },
        ],
        { title: t("annotation.action.title") },
      );
      if (!action) return;

      let applied: Awaited<ReturnType<typeof mutateCurrentAnnotations>>;

      if (action.value === "edit") {
        const seed = sessions.length === 1 ? annotationStore.get(sessions[0]!.fsPath) : null;
        const tagsInput = await vscode.window.showInputBox({
          title: t("annotation.editTags.title"),
          prompt: t("annotation.editTags.prompt"),
          value: seed?.tags.join(", ") ?? "",
        });
        if (tagsInput === undefined) return;

        const noteInput = await vscode.window.showInputBox({
          title: t("annotation.editNote.title"),
          prompt: t("annotation.editNote.prompt"),
          value: seed?.note ?? "",
        });
        if (noteInput === undefined) return;

        const tags = normalizeTags(tagsInput.split(","));
        const note = noteInput.trim();
        applied = await mutateCurrentAnnotations(scope, sessions, async currentSessions => {
          for (const session of currentSessions) {
            const current = annotationStore.get(session.fsPath);
            if (isSameSessionAnnotationContent(current, tags, note)) continue;
            await annotationStore.set(session.fsPath, { tags, note });
          }
        });
      } else if (action.value === "addExisting") {
        const tagStats = annotationStore.listTagStats();
        if (tagStats.length === 0) {
          void vscode.window.showInformationMessage(t("tag.noTagsAvailable"));
          return;
        }
        const picked = await vscode.window.showQuickPick(
          tagStats.map((x) => ({
            label: `#${x.tag}`,
            description: `${x.count}`,
            tag: x.tag,
          })),
          { title: t("annotation.addTags.title"), canPickMany: true },
        );
        if (!picked || picked.length === 0) return;
        applied = await mutateCurrentAnnotations(scope, sessions, current =>
          annotationStore.addTagsMany(current.map(session => session.fsPath), picked.map(x => x.tag)));
      } else {
        const tagUnion = new Map<string, string>();
        for (const s of sessions) {
          const current = annotationStore.get(s.fsPath);
          for (const tag of current?.tags ?? []) {
            const key = tag.toLowerCase();
            if (!tagUnion.has(key)) tagUnion.set(key, tag);
          }
        }
        if (tagUnion.size === 0) {
          void vscode.window.showInformationMessage(t("annotation.removeTags.noTags"));
          return;
        }
        const picked = await vscode.window.showQuickPick(
          Array.from(tagUnion.values()).map((tag) => ({ label: `#${tag}`, tag })),
          { title: t("annotation.removeTags.title"), canPickMany: true },
        );
        if (!picked || picked.length === 0) return;
        applied = await mutateCurrentAnnotations(scope, sessions, current =>
          annotationStore.removeTagsMany(current.map(session => session.fsPath), picked.map(x => x.tag)));
      }

      const changed = applied;
      if (changed.length === 0) {
        void vscode.window.showInformationMessage(t("annotation.noChanges"));
        return;
      }
      refreshViews();

      const undoAction = pushMetadataRestoreUndo(scope, t("undo.label.annotationUpdate", changed.length), changed,
        restoreAnnotations);
      const message = t("undo.offer.annotationUpdate", changed.length);
      if (undoAction) offerUndo(message, undoAction);
      else void vscode.window.showInformationMessage(message);
    })),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.removeSessionTag", (elementOrArgs?: unknown) => undoService.withMetadataRestoreScope(async scope => {
      const tag =
        typeof elementOrArgs === "string"
          ? elementOrArgs.trim()
          : elementOrArgs &&
              typeof elementOrArgs === "object" &&
              typeof (elementOrArgs as { tag?: unknown }).tag === "string"
            ? String((elementOrArgs as { tag: string }).tag).trim()
            : "";
      if (!tag) return;

      const sessions = resolveAnnotationTargets(elementOrArgs);
      if (sessions.length === 0) return;

      const changed = await mutateCurrentAnnotations(scope, sessions, current =>
        annotationStore.removeTagsMany(current.map(session => session.fsPath), [tag]));
      if (changed.length === 0) return;

      refreshViews();
      pushMetadataRestoreUndo(scope, t("undo.label.removeTag", tag), changed, restoreAnnotations);
    })),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.renameTagGlobally", () => undoService.withMetadataRestoreScope(async scope => {
      const tagStats = annotationStore.listTagStats();
      if (tagStats.length === 0) {
        void vscode.window.showInformationMessage(t("tagRename.noTags"));
        return;
      }

      const sourcePicked = await vscode.window.showQuickPick(
        tagStats.map((x) => ({
          label: `#${x.tag}`,
          description: `${x.count}`,
          tag: x.tag,
        })),
        { title: t("tagRename.sourceTitle") },
      );
      if (!sourcePicked) return;

      const sourceTag = sourcePicked.tag;
      const nextInput = await vscode.window.showInputBox({
        title: t("tagRename.destinationTitle"),
        prompt: t("tagRename.destinationPrompt"),
        value: sourceTag,
        validateInput: (v) => {
          const normalized = normalizeTags([String(v ?? "").replace(/^#+/, "").trim()]);
          return normalized.length > 0 ? undefined : t("tagRename.nameRequired");
        },
      });
      if (nextInput === undefined) return;

      const normalized = normalizeTags([String(nextInput ?? "").replace(/^#+/, "").trim()]);
      if (normalized.length === 0) {
        void vscode.window.showErrorMessage(t("tagRename.invalid"));
        return;
      }
      const destinationTag = normalized[0]!;
      if (destinationTag.toLowerCase() === sourceTag.toLowerCase()) {
        void vscode.window.showInformationMessage(t("tagRename.unchanged"));
        return;
      }

      const sourceKey = sourceTag.toLowerCase();
      const changed = await changeGlobalAnnotationTags(scope, tags =>
        normalizeTags(tags.map(tag => tag.toLowerCase() === sourceKey ? destinationTag : tag)));

      if (changed.length === 0) {
        void vscode.window.showInformationMessage(t("tag.noMatching"));
        return;
      }

      refreshViews();
      const undoAction = pushMetadataRestoreUndo(scope, t("undo.label.renameTagGlobally", sourceTag, destinationTag),
        changed, restoreAnnotations);
      const message = t("tagRename.done", sourceTag, destinationTag, changed.length);
      if (undoAction) offerUndo(message, undoAction);
      else void vscode.window.showInformationMessage(message);
    })),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.deleteTagsGlobally", () => undoService.withMetadataRestoreScope(async scope => {
      const tagStats = annotationStore.listTagStats();
      if (tagStats.length === 0) {
        void vscode.window.showInformationMessage(t("tagDelete.noTags"));
        return;
      }

      const picked = await vscode.window.showQuickPick(
        tagStats.map((x) => ({
          label: `#${x.tag}`,
          description: `${x.count}`,
          tag: x.tag,
        })),
        {
          title: t("tagDelete.title"),
          canPickMany: true,
        },
      );
      if (!picked || picked.length === 0) return;

      const removeKeys = new Set(picked.map((x) => x.tag.toLowerCase()));
      const changed = await changeGlobalAnnotationTags(scope, tags => tags.filter(tag => !removeKeys.has(tag.toLowerCase())));

      if (changed.length === 0) {
        void vscode.window.showInformationMessage(t("tag.noMatching"));
        return;
      }

      refreshViews();
      const undoAction = pushMetadataRestoreUndo(scope, t("undo.label.deleteTagsGlobally", picked.length), changed, restoreAnnotations);
      const message = t("tagDelete.done", changed.length);
      if (undoAction) offerUndo(message, undoAction);
      else void vscode.window.showInformationMessage(message);
    })),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.filterHistory", async () => {
      const idx = historyService.getIndex();
      const change = await promptHistoryFilter(idx, {
        compression: historyCompressionFilter,
        hideCodexMetadataOnly: getConfig().enableCodexSource && isCodexSourceEnabled(historySourceFilter) ? hideCodexMetadataOnly : undefined,
        date: historyFilter,
        projectSelection: historyProjectSelection,
        source: historySourceFilter,
        sourceOptions: getHistorySourceOptionsForPrompt(),
        displayTarget: resolveEffectiveHistoryDisplayTargetValue(),
        tags: historyTagFilter,
        availableTags: annotationStore.listTagStats().map((x) => x.tag),
        getProjectDisplayName: (projectCwd) => getProjectDisplayName(projectCwd, 80),
        getCanonicalProjectKey,
      });
      if (!change) return;
      if (change.kind === "compression") {
        await applyHistoryCompressionFilter(change.compression);
        return;
      }
      if (change.kind === "metadataOnly") {
        await toggleHistoryMetadataOnlyFilter();
        return;
      }
      if (change.kind === "projectEdit") {
        const projects = await promptHistoryProjectSelection(idx, {
          selection: historyProjectSelection,
          getProjectDisplayName: (projectCwd) => getProjectDisplayName(projectCwd, 80),
          getCanonicalProjectKey,
        });
        if (!projects) return;
        await applyHistoryFilters(
          { projects },
          { persist: true, projectScopePolicy: "explicitSelection" },
        );
        return;
      }
      if (change.kind === "project") {
        await applyHistoryFilters(
          { projects: projectSelectionFromCwds(change.projectCwd, null, resolveHistoryProjectGroupKey) },
          { persist: true, projectScopePolicy: "explicitSelection" },
        );
        return;
      }
      if (change.kind === "archiveLocation") {
        await applyArchiveLocationFilter(change.archiveLocation, { persist: true, rerunSearch: true });
        return;
      }
      if (change.kind === "displayTarget") {
        await applyHistoryDisplayTarget(change.displayTarget, { persist: true, rerunSearch: true });
        return;
      }
      const next: HistoryFilterPatch = change.kind === "date"
        ? { date: change.date }
        : change.kind === "source"
          ? { source: change.source }
          : { tags: change.tags };
      await applyHistoryFilters(next, { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.clearHistoryFilter", async () => {
      await applyHistoryFilterState({
        compression: "all",
        hideCodexMetadataOnly: false,
        date: { kind: "all" },
        projects: { kind: "all" },
        source: "all",
        tags: [],
        displayTarget: "activeVisible",
      }, { persist: true, rerunSearch: true, projectScopePolicy: "clear" });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.filterHistoryByTag", async (tagArg?: unknown) => {
      const singleTag = typeof tagArg === "string" ? tagArg.trim() : "";
      if (singleTag) {
        await applyHistoryFilters(
          (current) => {
            const normalizedCurrent = sanitizeTagFilter(current.tags);
            const isSameSingle =
              normalizedCurrent.length === 1 &&
              normalizedCurrent[0]!.toLowerCase() === singleTag.toLowerCase();
            return { tags: isSameSingle ? [] : [singleTag] };
          },
          { persist: true },
        );
        return;
      }

      const tagStats = annotationStore.listTagStats(historyService.getIndex());
      if (tagStats.length === 0) {
        void vscode.window.showInformationMessage(t("tag.noTagsAvailable"));
        return;
      }

      const items = tagStats.map((x) => ({
        label: `#${x.tag}`,
        description: `${x.count}`,
        tag: x.tag,
      }));

      const picked = await new Promise<readonly (typeof items)[number][] | undefined>((resolve) => {
        const qp = vscode.window.createQuickPick<(typeof items)[number]>();
        qp.title = t("history.tags.filterTitle");
        qp.placeholder = t("history.tags.placeholder");
        qp.canSelectMany = true;
        qp.items = items;
        const currentKeys = new Set(historyTagFilter.map((x) => x.toLowerCase()));
        qp.selectedItems = items.filter((x) => currentKeys.has(x.tag.toLowerCase()));
        let done = false;
        const finish = (value: readonly (typeof items)[number][] | undefined): void => {
          if (done) return;
          done = true;
          resolve(value);
          qp.dispose();
        };
        qp.onDidAccept(() => finish(qp.selectedItems));
        qp.onDidHide(() => finish(undefined));
        qp.show();
      });
      if (!picked) return;

      const nextTags = sanitizeTagFilter(picked.map((x) => x.tag));
      await applyHistoryFilters({ tags: nextTags }, { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.clearHistoryTagFilter", async () => {
      await applyHistoryFilters({ tags: [] }, { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.filterHistoryCurrentProject", async () => {
      const workspaceFolder = resolveCurrentWorkspaceFolder();
      if (!workspaceFolder) {
        void vscode.window.showInformationMessage(t("history.project.scope.noWorkspace"));
        await applyHistoryProjectState({ scope: "all" }, { persist: true });
        return;
      }

      await applyHistoryProjectState(
        () => ({ display: "list", scope: historyProjectScope === "currentGroup" ? "all" : "currentGroup" }),
        { persist: true },
      );
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.showHistoryProjectGrouped", async () => {
      await applyHistoryProjectState({ display: "project", scope: "all" }, { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.clearHistoryProjectMode", async () => {
      await applyHistoryProjectState({ projectCwd: null, display: "list", scope: "all" }, { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.toggleHistoryProjectDisplay", async () => {
      await applyHistoryProjectState(
        () => ({ display: historyProjectDisplay === "project" ? "list" : "project" }),
        { persist: true },
      );
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.toggleHistoryProjectScope", async () => {
      cancelHistoryStartup();
      if (historyProjectScope !== "currentGroup" && !resolveCurrentWorkspaceFolder()) {
        void vscode.window.showInformationMessage(t("history.project.scope.noWorkspace"));
        return;
      }
      await applyHistoryProjectState(
        () => ({ scope: historyProjectScope === "currentGroup" ? "all" : "currentGroup" }),
        { persist: true },
      );
    }),
  );

  const registerHistoryProjectDisplayCommand = (commandId: string, display: ProjectDisplayMode): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(commandId, async () => {
        await applyHistoryProjectState({ display }, { persist: true });
      }),
    );
  };

  registerHistoryProjectDisplayCommand("codexHistoryViewer.setHistoryProjectDisplayList", "list");
  registerHistoryProjectDisplayCommand("codexHistoryViewer.setHistoryProjectDisplayProject", "project");

  const registerHistoryProjectScopeCommand = (commandId: string, scope: ProjectScopeMode): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(commandId, async () => {
        cancelHistoryStartup();
        if (scope === "currentGroup" && !resolveCurrentWorkspaceFolder()) {
          void vscode.window.showInformationMessage(t("history.project.scope.noWorkspace"));
          return;
        }
        await applyHistoryProjectState({ scope }, { persist: true });
      }),
    );
  };

  registerHistoryProjectScopeCommand("codexHistoryViewer.setHistoryProjectScopeAll", "all");
  registerHistoryProjectScopeCommand("codexHistoryViewer.setHistoryProjectScopeCurrentGroup", "currentGroup");

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.cycleHistorySourceFilter", async () => {
      await cycleHistorySourceFilter();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.cyclePinnedSourceFilter", async () => {
      await cyclePinnedSourceFilter();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.toggleHistorySourceCodex", async () => {
      await toggleHistorySource("codex");
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.toggleHistorySourceClaude", async () => {
      await toggleHistorySource("claude");
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.filterHistorySourceCodex", async () => {
      await applyHistoryFilters({ source: "codex" }, { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.filterHistorySourceClaude", async () => {
      await applyHistoryFilters({ source: "claude" }, { persist: true });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.clearHistorySourceFilter", async () => {
      await applyHistoryFilters({ source: "all" }, { persist: true });
    }),
  );

  const registerHistorySourceFilterCommand = (commandId: string, source: SessionSourceFilter): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(commandId, async () => {
        const normalized = constrainHistorySourceFilter(source);
        await applyHistoryFilters({ source: normalized }, { persist: true });
      }),
    );
  };

  registerHistorySourceFilterCommand("codexHistoryViewer.setHistorySourceFilterAll", "all");
  registerHistorySourceFilterCommand("codexHistoryViewer.setHistorySourceFilterCodex", "codex");
  registerHistorySourceFilterCommand("codexHistoryViewer.setHistorySourceFilterClaude", "claude");
  registerHistorySourceFilterCommand("codexHistoryViewer.setHistorySourceFilterAntigravity", "antigravity");

  const registerHistoryDisplayTargetCommand = (commandId: string, displayTarget: HistoryDisplayTarget): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(commandId, async () => {
        return applyHistoryDisplayTarget(displayTarget, { persist: true, rerunSearch: true });
      }),
    );
  };

  registerHistoryDisplayTargetCommand("codexHistoryViewer.setHistoryDisplayTargetActiveVisible", "activeVisible");
  registerHistoryDisplayTargetCommand("codexHistoryViewer.setHistoryDisplayTargetVisibleAllLocations", "visibleAllLocations");
  registerHistoryDisplayTargetCommand("codexHistoryViewer.setHistoryDisplayTargetArchivedVisible", "archivedVisible");
  registerHistoryDisplayTargetCommand("codexHistoryViewer.setHistoryDisplayTargetHiddenAllLocations", "hiddenAllLocations");
  registerHistoryDisplayTargetCommand("codexHistoryViewer.setHistoryDisplayTargetAll", "all");
  registerHistoryDisplayTargetCommand("codexHistoryViewer.setHistoryDisplayTargetActiveVisibleChecked", "activeVisible");
  registerHistoryDisplayTargetCommand(
    "codexHistoryViewer.setHistoryDisplayTargetVisibleAllLocationsChecked",
    "visibleAllLocations",
  );
  registerHistoryDisplayTargetCommand("codexHistoryViewer.setHistoryDisplayTargetArchivedVisibleChecked", "archivedVisible");
  registerHistoryDisplayTargetCommand(
    "codexHistoryViewer.setHistoryDisplayTargetHiddenAllLocationsChecked",
    "hiddenAllLocations",
  );
  registerHistoryDisplayTargetCommand("codexHistoryViewer.setHistoryDisplayTargetAllChecked", "all");

  const registerPinnedDisplayTargetCommand = (commandId: string, displayTarget: HistoryDisplayTarget): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(commandId, async () => {
        return applyPinnedDisplayTarget(displayTarget, { persist: true });
      }),
    );
  };

  registerPinnedDisplayTargetCommand("codexHistoryViewer.setPinnedDisplayTargetActiveVisible", "activeVisible");
  registerPinnedDisplayTargetCommand(
    "codexHistoryViewer.setPinnedDisplayTargetVisibleAllLocations",
    "visibleAllLocations",
  );
  registerPinnedDisplayTargetCommand("codexHistoryViewer.setPinnedDisplayTargetArchivedVisible", "archivedVisible");
  registerPinnedDisplayTargetCommand(
    "codexHistoryViewer.setPinnedDisplayTargetHiddenAllLocations",
    "hiddenAllLocations",
  );
  registerPinnedDisplayTargetCommand("codexHistoryViewer.setPinnedDisplayTargetAll", "all");
  registerPinnedDisplayTargetCommand("codexHistoryViewer.setPinnedDisplayTargetActiveVisibleChecked", "activeVisible");
  registerPinnedDisplayTargetCommand(
    "codexHistoryViewer.setPinnedDisplayTargetVisibleAllLocationsChecked",
    "visibleAllLocations",
  );
  registerPinnedDisplayTargetCommand(
    "codexHistoryViewer.setPinnedDisplayTargetArchivedVisibleChecked",
    "archivedVisible",
  );
  registerPinnedDisplayTargetCommand(
    "codexHistoryViewer.setPinnedDisplayTargetHiddenAllLocationsChecked",
    "hiddenAllLocations",
  );
  registerPinnedDisplayTargetCommand("codexHistoryViewer.setPinnedDisplayTargetAllChecked", "all");

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.restoreArchivedSession", async (elementOrArgs?: unknown) => {
      if (codexSessionMoveInProgress || deleteSessionsInProgress) return false;
      const { sessions, invalidCount, direct } = resolveMoveCommandTargets(elementOrArgs);
      if (invalidCount > 0 || sessions.length === 0) {
        void vscode.window.showInformationMessage(t("app.restoreArchivedUnsupported"));
        return false;
      }
      const revealMessageIndex = direct ? resolveRevealIndexFromArgs(elementOrArgs) : undefined;
      const initialConfig = getConfig();
      codexSessionMoveInProgress = true;
      try {
        const result = await restoreArchivedSessions(sessions);
        if (!hasSameHistoryIndexConfig(initialConfig, getConfig())) return false;
        if (result.activeFsPath && typeof revealMessageIndex === "number") {
          await chatOpenPositionStore.set(result.activeFsPath, revealMessageIndex);
        }
        return result.activeFsPath ? { activeFsPath: result.activeFsPath } : result.success;
      } finally {
        codexSessionMoveInProgress = false;
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.archiveSession", async (elementOrArgs?: unknown) => {
      if (codexSessionMoveInProgress || deleteSessionsInProgress) return false;
      const { sessions, invalidCount } = resolveMoveCommandTargets(elementOrArgs);
      if (invalidCount > 0 || sessions.length === 0) {
        void vscode.window.showInformationMessage(t("app.archiveSessionUnsupported"));
        return false;
      }
      codexSessionMoveInProgress = true;
      try {
        const result = await archiveSessions(sessions);
        return result.archivedFsPath ? { archivedFsPath: result.archivedFsPath } : result.success;
      } finally {
        codexSessionMoveInProgress = false;
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.pinSession", (element?: unknown) => undoService.withMetadataRestoreScope(async scope => {
      // When multiple items are selected, pin the whole selection in one operation.
      const hasDirectFsPath =
        !!element &&
        typeof element === "object" &&
        !isSessionNode(element) &&
        typeof (element as { fsPath?: unknown }).fsPath === "string";
      let sessions: SessionSummary[] = [];
      if (hasDirectFsPath) {
        const session = resolveSessionFromElementOrFsPath(historyService, element);
        sessions = session ? [session] : [];
      } else {
        const targets = resolveTargets(element);
        sessions = collectSessionsFromTargets(targets);
      }
      const fsPaths = sessions.map((session) => session.fsPath);
      if (fsPaths.length === 0) return;
      const { pinned, skipped, added } = await pinCurrentSessions(sessions, scope);
      refreshViews();
      if (added.length > 0) {
        const undoAction = pushMetadataRestoreUndo(scope, t("undo.label.pin", added.length), added, async current => {
          const pins = pinStore.getAll();
          const paths = new Set<string>();
          let alreadyUnpinned = 0;
          let matching = 0;
          for (const { entry, location } of current) {
            const related = pins.filter(pin => (entry.identityKey && pin.identityKey === entry.identityKey) ||
              pin.cacheKey === entry.cacheKey || pin.cacheKey === location.cacheKey);
            if (related.length === 0) {
              alreadyUnpinned++;
              continue;
            }
            const ownedPins = related.filter(pin => pin.pinnedAt === entry.pinnedAt &&
              (!entry.identityKey || pin.identityKey === entry.identityKey));
            if (ownedPins.length === 0) continue;
            matching++;
            for (const pin of ownedPins) paths.add(pin.fsPath);
          }
          const { unpinned } = await pinStore.unpinMany([...paths]);
          return alreadyUnpinned + Math.min(matching, unpinned);
        });
        if (undoAction) offerUndo(t("undo.offer.pin", added.length), undoAction);
      }
      if (pinned === 1 && skipped === 0) {
        void vscode.window.showInformationMessage(t("app.pinDone"));
      } else if (pinned > 0) {
        void vscode.window.showInformationMessage(t("app.pinDoneMulti", pinned, skipped));
      } else {
        void vscode.window.showInformationMessage(t("app.pinDoneNoop"));
      }
    })),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.unpinSession", (element?: unknown) => undoService.withMetadataRestoreScope(async scope => {
      // When multiple items are selected, unpin the whole selection in one operation (including missing pins).
      const hasDirectFsPath =
        !!element &&
        typeof element === "object" &&
        !isSessionNode(element) &&
        typeof (element as { fsPath?: unknown }).fsPath === "string";
      let fsPaths: string[] = [];
      if (hasDirectFsPath) {
        const fsPath = String((element as { fsPath: string }).fsPath ?? "").trim();
        const identityKey = resolveSessionIdentityKeyArgument(element);
        const identityPins = identityKey
          ? pinStore.getAll().filter((pin) => pin.identityKey === identityKey).map((pin) => pin.fsPath)
          : [];
        const currentSession = identityKey ? historyService.getIndex().byIdentityKey.get(identityKey) : undefined;
        const candidates = [...identityPins, currentSession?.fsPath ?? "", fsPath].filter(Boolean);
        fsPaths = Array.from(
          candidates.reduce((byKey, candidate) => {
            byKey.set(normalizeCacheKey(candidate), candidate);
            return byKey;
          }, new Map<string, string>()).values(),
        );
      } else {
        const targets = resolveTargets(element);
        fsPaths = collectUnpinFsPaths(targets);
      }
      if (fsPaths.length === 0) return;
      const fsPathKeys = new Set(fsPaths.map(p => normalizeCacheKey(p)));
      const requested = new Map(pinStore.getAll().filter(pin => fsPathKeys.has(pin.cacheKey)).map(pin => [pin.cacheKey, pin]));
      const { unpinned, skipped, pinnedNow } = await metadataMutationCoordinator.runExclusive(async () => {
        const pinnedNow = pinStore.getAll().filter(pin => {
          const original = requested.get(pin.cacheKey);
          return !isPendingSessionMove(pin.fsPath) && original?.pinnedAt === pin.pinnedAt && original.identityKey === pin.identityKey;
        });
        const result = await pinStore.unpinMany(pinnedNow.map(pin => pin.fsPath));
        undoService.captureMetadataRestoreSnapshots(scope, pinnedNow);
        return { unpinned: result.unpinned, skipped: result.skipped + fsPathKeys.size - pinnedNow.length, pinnedNow };
      });
      refreshViews();
      if (unpinned > 0 && pinnedNow.length > 0) {
        const undoAction = pushMetadataRestoreUndo(scope, t("undo.label.unpin", pinnedNow.length), pinnedNow,
          restorePins);
        if (undoAction) offerUndo(t("undo.offer.unpin", pinnedNow.length), undoAction);
      }
      if (unpinned === 1 && skipped === 0) {
        void vscode.window.showInformationMessage(t("app.unpinDone"));
      } else if (unpinned > 0) {
        void vscode.window.showInformationMessage(t("app.unpinDoneMulti", unpinned, skipped));
      } else {
        void vscode.window.showInformationMessage(t("app.unpinDoneNoop"));
      }
    })),
  );

  const getVisibilityCommandCandidates = (element?: unknown): SessionSummary[] =>
    resolveTargets(element)
      .filter((target): target is Extract<TreeNode, { session: SessionSummary }> => isSessionNode(target))
      .map((target) => target.session);

  const resolveVisibilityCommandSessions = (candidates: readonly SessionSummary[]): SessionSummary[] => {
    // Resolve explicit session rows without applying the History location filter.
    // Pinned can expose archived rows independently from the History display target.
    const byIdentity = new Map<string, SessionSummary>();
    const index = historyService.getIndex();
    const requestedIdentityKeys = new Set(candidates.map((candidate) => candidate.identityKey));
    const currentByIdentity = new Map<string, SessionSummary[]>();
    for (const session of index.sessions) {
      if (!requestedIdentityKeys.has(session.identityKey)) continue;
      const values = currentByIdentity.get(session.identityKey) ?? [];
      values.push(session);
      currentByIdentity.set(session.identityKey, values);
    }
    for (const candidate of candidates) {
      const cacheMatch = index.byCacheKey.get(candidate.cacheKey);
      const identityMatches = currentByIdentity.get(candidate.identityKey) ?? [];
      const current = cacheMatch?.identityKey === candidate.identityKey
        ? cacheMatch
        : identityMatches.length === 1
          ? identityMatches[0]
          : undefined;
      if (!current || current.source !== candidate.source || isPendingSessionMove(current.fsPath)) continue;
      byIdentity.set(current.identityKey, current);
    }
    return Array.from(byIdentity.values());
  };

  const refreshAfterVisibilityMutation = async (): Promise<void> => {
    try {
      refreshViews();
    } catch (error) {
      logger.debug(`sessionVisibility.refresh failed error=${sanitizeDebugError(error)}`);
    }
    if (!searchProvider.root) return;
    try {
      await rerunVisibleSearch();
    } catch (error) {
      logger.debug(`sessionVisibility.searchRerun failed error=${sanitizeDebugError(error)}`);
      try {
        clearVisibleSearchResults();
        statusProvider.refresh();
      } catch (refreshError) {
        logger.debug(`sessionVisibility.searchClear failed error=${sanitizeDebugError(refreshError)}`);
      }
      void vscode.window.showWarningMessage(t("search.error.historyUnavailable"));
    }
  };

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.hideSessions", (element?: unknown) => undoService.withMetadataRestoreScope(async scope => {
      const candidates = getVisibilityCommandCandidates(element);
      let result: Awaited<ReturnType<HiddenSessionStore["hideSessions"]>>;
      let hadVisibleSession: boolean;
      try {
        const current = await metadataMutationCoordinator.runExclusive(async () => {
          const sessions = resolveVisibilityCommandSessions(candidates);
          if (sessions.length === 0) return undefined;
          const hadVisibleSession = sessions.some(session => !hiddenSessionStore.isHidden(session));
          const result = await hiddenSessionStore.hideSessions(sessions);
          undoService.captureMetadataRestoreSnapshots(scope, result.entries);
          return { result, hadVisibleSession };
        });
        if (!current) return false;
        ({ result, hadVisibleSession } = current);
      } catch (error) {
        logger.debug(`sessionVisibility.hide failed error=${sanitizeDebugError(error)}`);
        void vscode.window.showErrorMessage(t("sessionVisibility.hideFailed"));
        return false;
      }
      if (result.changed === 0) {
        if (hadVisibleSession) void vscode.window.showWarningMessage(t("sessionVisibility.hideLimit"));
        else void vscode.window.showInformationMessage(t("sessionVisibility.hideNoop"));
        return false;
      }
      await refreshAfterVisibilityMutation();
      const undoAction = pushMetadataRestoreUndo(scope, t("undo.label.hideSessions", result.changed), result.entries,
        async entries => { await hiddenSessionStore.removeByIdentityKeys(entries.map(({ entry }) => entry.identityKey)); },
        refreshAfterVisibilityMutation, "none");
      const message = t("sessionVisibility.hidden", result.changed, result.skipped);
      if (undoAction) offerUndo(message, undoAction);
      else void vscode.window.showInformationMessage(message);
      return true;
    })),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.unhideSessions", (element?: unknown) => undoService.withMetadataRestoreScope(async scope => {
      const candidates = getVisibilityCommandCandidates(element);
      let result: Awaited<ReturnType<HiddenSessionStore["unhideSessions"]>> | undefined;
      try {
        result = await metadataMutationCoordinator.runExclusive(async () => {
          const sessions = resolveVisibilityCommandSessions(candidates);
          if (sessions.length === 0) return undefined;
          const result = await hiddenSessionStore.unhideSessions(sessions);
          undoService.captureMetadataRestoreSnapshots(scope, result.entries);
          return result;
        });
      } catch (error) {
        logger.debug(`sessionVisibility.unhide failed error=${sanitizeDebugError(error)}`);
        void vscode.window.showErrorMessage(t("sessionVisibility.unhideFailed"));
        return false;
      }
      if (!result) return false;
      if (result.changed === 0) {
        void vscode.window.showInformationMessage(t("sessionVisibility.unhideNoop"));
        return false;
      }
      await refreshAfterVisibilityMutation();
      const removedEntries: HiddenSessionEntry[] = result.entries.map((entry) => ({ ...entry }));
      const undoAction = pushMetadataRestoreUndo(scope, t("undo.label.unhideSessions", result.changed), removedEntries,
        async entries => { await hiddenSessionStore.restore(entries.map(({ entry, location }) =>
          ({ ...entry, fsPath: location.fsPath, cacheKey: location.cacheKey }))); }, refreshAfterVisibilityMutation, "none");
      const message = t("sessionVisibility.unhidden", result.changed, result.skipped);
      if (undoAction) offerUndo(message, undoAction);
      else void vscode.window.showInformationMessage(message);
      return true;
    })),
  );

  const deleteSelectedSessions = async (element?: unknown): Promise<void> => {
      if (historyProvider.isStartupElement(element)) return;
      // When an element is provided, prefer selection from the view it belongs to (avoid bulk-deleting from the wrong view).
      const viewSelection =
        element === undefined
          ? resolveRawActiveSelection()
          : resolveSelectionForElement(element) ?? [];
      if (viewSelection.some(node => historyProvider.isStartupElement(node))) return;
      const selection = element === undefined || viewSelection.length > 1 ? viewSelection : undefined;
      const targets = selection?.length ? selection : element === undefined ? [] : [element];
      const index = historyService.getIndex();
      const getDeletionRows = (target: unknown, current: HistoryIndex): SessionSummary[] => {
        if (isSessionNode(target)) return [target.session];
        if (target instanceof DayNode || target instanceof MonthNode || target instanceof YearNode) {
          return [...getDateNodeSessions(current, target)];
        }
        return [];
      };
      if (!targets.length) return;
      const resolveSelection = (current: HistoryIndex): SessionSummary[] | undefined => {
        const sessions = new Map<string, SessionSummary>();
        for (const target of targets) {
          if ((target instanceof DayNode || target instanceof MonthNode || target instanceof YearNode) &&
              historyProvider.getOfficialDeletionDateSource(current, target) !== "codex") return undefined;
          const rows = getDeletionRows(target, current);
          if (!rows.length) return undefined;
          for (const row of rows) {
            const fsKey = normalizeFsPathKey(row.fsPath);
            const latest = findSessionHistorySource(current, row.cacheKey);
            if (!latest || latest.source !== "codex" || !isOfficialDeletionCandidate(latest) || latest.identityKey !== row.identityKey ||
                normalizeFsPathKey(latest.fsPath) !== fsKey) return undefined;
            sessions.set(fsKey, latest);
          }
        }
        return [...sessions.values()];
      };
      if (!resolveSelection(index)?.length) {
        void vscode.window.showErrorMessage(t("app.officialDelete.codexSelection"));
        return;
      }
      let adoptedDeletionRefresh: {
        config: CodexHistoryViewerConfig; index: HistoryIndex; verifyLocation?: () => Promise<void>;
      } | undefined;
      await deleteSessionsViaOfficialProvider({
        source: "codex",
        extensionVersion: getExtensionVersion(context.extension.packageJSON),
        getConfig,
        getIndex: () => historyService.getIndex(),
        resolveSelection,
        async refreshInventory(verifyLocation) {
          const config = getConfig();
          historyService.updateConfig(config);
          adoptedDeletionRefresh = undefined;
          const result = await historyService.refresh({
            forceRebuildCache: false,
            shouldStart: () => hasSameHistoryIndexConfig(config, getConfig()),
            verifyBeforeAdoption: verifyLocation,
          });
          if (result.coreInventoryComplete && historyService.isCurrentIndexForConfig(config)) {
            adoptedDeletionRefresh = { config, index: historyService.getIndex(), verifyLocation };
            sessionReferenceReconciliationPending ||= result.presentationChanged || result.inventoryChanged;
          }
          return historyService.getIndex();
        },
        runSerialized: operation => enqueueHistoryOperation(async () => {
          try {
            await operation();
          } finally {
            const adopted = adoptedDeletionRefresh;
            if (adopted) {
              let locationCurrent = true;
              try {
                await adopted.verifyLocation?.();
              } catch {
                locationCurrent = false;
              }
              if (locationCurrent && adopted.index === historyService.getIndex() &&
                  hasSameHistoryIndexConfig(adopted.config, getConfig()) && historyService.isCurrentIndexForConfig(adopted.config)) {
                markAuthoritativeHistoryIndex(adopted.config);
                try {
                  // Only deletion reconciliation may update session references during this operation.
                  await finalizeAdoptedHistoryIndex(adopted.config, codexAgentRunsActivationGeneration,
                    { refreshStorage: true, deferSessionReferenceReconciliation: true });
                } finally {
                  refreshViews({ clearSearch: true, reloadProjectAssociations: true });
                }
              }
            }
          }
        }),
        async reconcile(verifyRemovedPaths) {
          return metadataMutationCoordinator.runExclusive(async () => {
            const deletedPaths = await verifyRemovedPaths();
            if (!deletedPaths.length) return false;
            undoService.markPermanentDeletion();
            chatPanels.closeSessionsByFsPath(deletedPaths);
            undoService.discardMetadataRestoreKeys(deletedPaths.map(fsPath => normalizeCacheKey(fsPath)));
            let clean = true;
            for (const write of [
              () => pinStore.unpinMany(deletedPaths),
              () => annotationStore.removeMany(deletedPaths),
              () => hiddenSessionStore.removeMany(deletedPaths),
              () => bookmarkStore.removeMany(deletedPaths),
              () => chatOpenPositionStore.deleteMany(deletedPaths),
            ]) {
              try {
                await write();
              } catch {
                clean = false;
              }
            }
            return clean;
          });
        },
      });
  };
  context.subscriptions.push(
    vscode.commands.registerCommand("codexHistoryViewer.deleteSessions", async (element?: unknown) => {
      if (deleteSessionsInProgress || codexSessionMoveInProgress) return;
      deleteSessionsInProgress = true;
      try {
        await deleteSelectedSessions(element);
      } finally {
        deleteSessionsInProgress = false;
      }
    }),
  );

  // Register UI command aliases so menu labels can switch by extension language setting.
  // This keeps context menu text independent from VS Code display language.
  for (const { id, target } of UI_COMMAND_ALIASES) {
    context.subscriptions.push(vscode.commands.registerCommand(id, async (...args: unknown[]) => {
      await vscode.commands.executeCommand(target, ...args);
    }));
  }

  let startupViewsCompleted = false;
  const reportStartupFailure = (view: "history" | "pinned", error: unknown): void => {
    logger.debug(`view.startup.${view} failed error=${sanitizeDebugError(error)}`);
    if (!startup.disposed && !(error instanceof MementoTransactionError && error.rollbackFailed)) {
      void vscode.window.showErrorMessage(t("app.startupDisplayApplyFailed", view === "history" ? t("runtime.view.history") : t("runtime.view.pinned")));
    }
  };
  const commitStartupState = async (
    writes: readonly { key: string; value: unknown }[],
    isContextCurrent: () => boolean,
  ): Promise<void> => {
    const previous = writes.map(({ key }) => ({ key, value: context.workspaceState.get<unknown>(key) }));
    await commitWorkspaceStateTransaction(writes);
    // A workspace can change while Memento writes are pending. Never publish a stale current group.
    if (!startup.disposed && !isContextCurrent()) {
      const contextError = new Error("The startup project context changed before publication.");
      try {
        await commitWorkspaceStateTransaction(previous);
      } catch (error) {
        if (!startup.disposed && !(error instanceof MementoTransactionError && error.rollbackFailed)) {
          void vscode.window.showErrorMessage(t("history.filterState.rollbackFailed"));
        }
        throw new MementoTransactionError(contextError, [error]);
      }
      throw contextError;
    }
  };
  const normalizeFailedHistoryStartup = (failure: unknown): Promise<void> =>
    enqueueHistoryStateTransition(async () => {
      if (startup.disposed) return;
      const restored = restoreHistoryProjectScopeState(
        historyProjectScope,
        historyProjectSelection,
        resolveCurrentHistoryProjectSelection(historyProjectSelection),
      );
      if (restored.scope === historyProjectScope) return;
      if (!(failure instanceof MementoTransactionError && failure.rollbackFailed)) {
        try {
          await commitWorkspaceStateTransaction([{ key: HISTORY_PROJECT_SCOPE_KEY, value: restored.scope }]);
        } catch (error) {
          logger.debug(`view.startup.history.normalize failed error=${sanitizeDebugError(error)}`);
        }
      }
      if (startup.disposed) return;
      // Even when storage is unavailable, never label a stale selection as the current group.
      historyProjectScope = restored.scope;
      await refreshCommittedHistoryFilterState(null);
    });
  const normalizeFailedPinnedStartup = (failure: unknown): Promise<void> =>
    enqueuePinnedFilterTransition(async () => {
      if (startup.disposed || pinnedProjectScope !== "currentGroup" || resolveProjectScopeCwd("currentGroup")) return;
      if (!(failure instanceof MementoTransactionError && failure.rollbackFailed)) {
        try {
          await commitWorkspaceStateTransaction([{ key: PINNED_PROJECT_SCOPE_KEY, value: "all" }]);
        } catch (error) {
          logger.debug(`view.startup.pinned.normalize failed error=${sanitizeDebugError(error)}`);
        }
      }
      if (startup.disposed) return;
      pinnedProjectScope = "all";
      pinnedProvider.setProjectScopeFilter(null);
      updatePinnedViewDescription();
    });
  const resolveRequestedHistoryStartup = () => startup.historyPending
    ? resolveHistoryStartupState({
        startupMode: config.historyStartupMode,
        viewMode: config.historyDefaultViewMode,
        display: config.historyDefaultProjectDisplay,
        scope: config.historyDefaultProjectScope,
      }, {
        viewMode: historyViewModeRaw,
        display: historyProjectDisplayRaw,
        legacyGrouped: historyLegacyGroupedRaw,
        scope: historyProjectScopeRaw,
        projects: historyProjectSelection,
        corrupt: historyFilterStateCorrupt,
      }, resolveCurrentHistoryProjectSelection(historyProjectSelection))
    : { viewMode: historyViewMode, display: historyProjectDisplay, scope: historyProjectScope, projects: historyProjectSelection };

  const finishStartupViews = async (indexAvailable: boolean): Promise<void> => {
    if (startupViewsCompleted) return;
    startupViewsCompleted = true;
    try {
      if (startup.disposed) return;
      if (!indexAvailable || !historyService.isCurrentIndexForConfig(getConfig())) {
        const failure = new Error("The initial history index is unavailable.");
        // Failed loads still need a valid restored marker before the first tree is published.
        await normalizeFailedHistoryStartup(failure);
        await normalizeFailedPinnedStartup(failure);
        reportStartupFailure("history", failure);
        return;
      }
      try {
        await enqueueHistoryStateTransition(async () => {
          if (startup.disposed) return;
          const requested = resolveRequestedHistoryStartup();
          const projectsChanged = !isSameProjectSelection(requested.projects, historyProjectSelection);
          const nextFilterState = createHistoryFilterStateV3({
            date: historyFilter,
            projects: requested.projects,
            source: historySourceFilter,
            tags: historyTagFilter,
            compression: historyCompressionFilter,
            hideCodexMetadataOnly,
            displayTarget: resolveEffectiveHistoryDisplayTargetValue(),
          });
          const writes: { key: string; value: unknown }[] = [];
          const addChanged = (key: string, value: unknown): void => {
            if (context.workspaceState.get<unknown>(key) !== value) writes.push({ key, value });
          };
          addChanged(HISTORY_VIEW_MODE_KEY, requested.viewMode);
          addChanged(HISTORY_PROJECT_DISPLAY_KEY, requested.display);
          addChanged(HISTORY_PROJECT_SCOPE_KEY, requested.scope);
          if (!historyFilterStateCorrupt && (historyFilterStateToPersist || projectsChanged)) {
            if (JSON.stringify(context.workspaceState.get(HISTORY_FILTER_STATE_V3_KEY)) !== JSON.stringify(nextFilterState)) {
              writes.push({ key: HISTORY_FILTER_STATE_V3_KEY, value: nextFilterState });
            }
          }
          if (historyDisplayTargetPreferenceToPersist) addChanged(HISTORY_DISPLAY_TARGET_PREFERENCE_KEY, historyDisplayTarget);
          if (shouldPersistArchiveLocation) addChanged(ARCHIVE_LOCATION_FILTER_KEY, archiveLocationFilter);
          if (shouldClearHistoryProjectFilterForMigration) addChanged(HISTORY_PROJECT_FILTER_KEY, "");
          await commitStartupState(writes, () => requested.scope !== "currentGroup" ||
            isSameProjectSelection(requested.projects, resolveCurrentHistoryProjectSelection(requested.projects) ?? { kind: "none" }));
          if (startup.disposed) return;
          historyViewMode = requested.viewMode;
          historyProjectDisplay = requested.display;
          historyProjectScope = requested.scope;
          historyProjectSelection = requested.projects;
          historyProjectCwd = getSingleProjectSelectionCwd(requested.projects);
          historyProvider.setViewMode(historyViewMode);
          await refreshCommittedHistoryFilterState(null);
        });
      } catch (error) {
        await normalizeFailedHistoryStartup(error);
        reportStartupFailure("history", error);
      } finally {
        startup.historyPending = false;
      }
      try {
        await enqueuePinnedFilterTransition(async () => {
          if (startup.disposed) return;
          const currentScopeCwd = resolveProjectScopeCwd("currentGroup");
          const requested = startup.pinnedPending
            ? resolvePinnedStartupState({
                startupMode: config.pinnedStartupMode,
                display: config.pinnedDefaultProjectDisplay,
                scope: config.pinnedDefaultProjectScope,
              }, {
                display: pinnedProjectDisplayRaw,
                legacyGrouped: pinnedLegacyGroupedRaw,
                scope: pinnedProjectScopeRaw,
                projectCwd: pinnedProjectCwd,
              }, currentScopeCwd !== null)
            : { display: pinnedProjectDisplay, scope: pinnedProjectScope, projectCwd: pinnedProjectCwd };
          if (!currentScopeCwd) requested.scope = "all";
          const writes: { key: string; value: unknown }[] = [];
          const addChanged = (key: string, value: unknown): void => {
            if (context.workspaceState.get<unknown>(key) !== value) writes.push({ key, value });
          };
          addChanged(PINNED_PROJECT_DISPLAY_KEY, requested.display);
          addChanged(PINNED_PROJECT_SCOPE_KEY, requested.scope);
          if (requested.projectCwd !== pinnedProjectCwd || shouldClearPinnedProjectFilterForMigration) {
            addChanged(PINNED_PROJECT_FILTER_KEY, requested.projectCwd ?? "");
          }
          await commitStartupState(writes, () => requested.scope !== "currentGroup" ||
            normalizeProjectKey(resolveProjectScopeCwd("currentGroup") ?? "") === normalizeProjectKey(currentScopeCwd ?? ""));
          if (startup.disposed) return;
          pinnedProjectDisplay = requested.display;
          pinnedProjectScope = requested.scope;
          pinnedProjectCwd = requested.projectCwd;
          pinnedProvider.setProjectFilter(pinnedProjectCwd);
          pinnedProvider.setProjectScopeFilter(resolveProjectScopeCwd(pinnedProjectScope));
          pinnedProvider.setProjectGrouped(pinnedProjectDisplay === "project");
          pinnedProvider.refresh();
          updatePinnedViewDescription();
          statusProvider.refresh();
        });
      } catch (error) {
        await normalizeFailedPinnedStartup(error);
        reportStartupFailure("pinned", error);
      } finally {
        startup.pinnedPending = false;
      }
    } finally {
      startup.historyPending = false;
      startup.pinnedPending = false;
      // Drain both queues, including operations received while an earlier save was pending.
      while (!startup.disposed) {
        const historyQueue = historyStateTransitionQueue;
        const pinnedQueue = pinnedFilterTransitionQueue;
        await Promise.race([Promise.all([historyQueue, pinnedQueue]), startup.settled.promise]);
        if (historyQueue === historyStateTransitionQueue && pinnedQueue === pinnedFilterTransitionQueue) break;
      }
      startup.settled.resolve(undefined);
    }
  };

  const updateStartupPreviewPresentation = (): void => {
    if (startup.disposed) return;
    const requested = resolveRequestedHistoryStartup();
    const safeScope = (!startup.historyPending || requested.scope !== "currentGroup") &&
      isSameProjectSelection(requested.projects, historyProjectSelection);
    historyProvider.setStartupPresentation(safeScope && historyService.getStartupPreview() ? requested.viewMode : undefined, requested.display === "project");
  };

  const completeInitialTreeLoad = (): void => {
    if (startup.disposed) return;
    if (historyService.getStartupPreview()) updateStartupPreviewPresentation();
    historyProvider.markInitialLoadComplete();
    pinnedProvider.markInitialLoadComplete();
    refreshViews();
    controlProvider.refresh();
    // Restored panels can become ready before the initial History snapshot exists.
    chatPanels.refreshTitles();
    chatPanels.refreshResumePresentation();
  };

  const finishInitialHistoryValidation = (): void => {
    historyService.endStartupPreview();
    initialAuthoritativeHistoryRefreshSettled.resolve(undefined);
    if (!startup.disposed) chatPanels.finishStartupSelectionReads();
  };

  const runInitialBackgroundRefresh = (): void => {
    void (async () => {
      try {
        const refreshResult = await refreshHistoryIndexWithResult(false);
        if (refreshResult.presentationChanged) {
          refreshHistoryPresentationViews();
          chatPanels.refreshTitles();
        }
        chatPanels.refreshResumePresentation();
        statusProvider.refresh();
        controlProvider.refresh();
      } catch (error) {
        logger.debug(`history.backgroundRefresh failed error=${sanitizeDebugError(error)}`);
      } finally {
        finishInitialHistoryValidation();
      }
    })();
  };

  // Watcher setup can resolve a new canonical root without starting a History scan.
  context.subscriptions.push(antigravityReader.onDidChangeStatus(() => {
    if (startup.disposed) return;
    try {
      if (!historyService.reconcileAntigravityRootPermissions()) return;
      refreshHistoryPresentationViews();
      chatPanels.refreshTitles();
      chatPanels.refreshResumePresentation();
      statusProvider.refresh();
    } catch (error) {
      logger.debug("history native scope presentation failed");
    }
  }));

  // The startup projection is owned by the History view and expires at the first full refresh.
  historyService.startStartupPreview(updateStartupPreviewPresentation);
  context.subscriptions.push({ dispose: () => historyService.endStartupPreview() });

  // Initial load on activation.
  let loadedCachedIndex = false;
  try {
    loadedCachedIndex = await historyService.loadCachedIndexIfFresh();
  } catch (error) {
    logger.debug(`history.cacheImmediate failed error=${sanitizeDebugError(error)}`);
  }
  if (startup.disposed) {
    finishInitialHistoryValidation();
    return;
  }

  if (loadedCachedIndex) {
    try {
      await finishStartupViews(true);
      if (startup.disposed) {
        finishInitialHistoryValidation();
        return;
      }
      completeInitialTreeLoad();
      runCodexAgentRunsConfigurationChange("activation.cached");
      runInitialBackgroundRefresh();
    } catch (error) {
      finishInitialHistoryValidation();
      throw error;
    }
  } else {
    let initialIndexAvailable = false;
    try {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: t("app.loadingHistory") },
        async () => {
          const refreshed = await refreshHistoryIndexWithResult(false);
          initialIndexAvailable = refreshed.coreInventoryComplete;
        },
      );
    } finally {
      try {
        await finishStartupViews(initialIndexAvailable);
        completeInitialTreeLoad();
      } finally {
        finishInitialHistoryValidation();
      }
    }
    if (startup.disposed) return;
    if (initialIndexAvailable) runCodexAgentRunsConfigurationChange("activation.refreshed");
    else settleAgentRunsAfterHistoryRefreshFailure(true);
  }
  await autoRefreshService.configure(getConfig(), computeAutoRefreshConsumerVisible(), vscode.window.state.focused);
}

function sanitizeProjectCwd(value: unknown): string | null {
  const s = typeof value === "string" ? value.trim() : "";
  return s.length > 0 ? s : null;
}

function sanitizeProjectGrouped(value: unknown): boolean {
  return value === true;
}

function sanitizeProjectDisplayMode(value: unknown, legacyGroupedValue?: unknown): ProjectDisplayMode {
  if (value === "project") return "project";
  if (value === "list") return "list";
  return sanitizeProjectGrouped(legacyGroupedValue) ? "project" : "list";
}

function sanitizeProjectScopeMode(value: unknown): ProjectScopeMode {
  return value === "currentGroup" ? "currentGroup" : "all";
}

function sanitizePinnedSortMode(
  value: unknown,
  historyDateBasis: CodexHistoryViewerConfig["historyDateBasis"],
): PinnedSortMode {
  const s = typeof value === "string" ? value.trim() : "";
  switch (s) {
    case "pinnedAtAsc":
    case "createdDesc":
    case "createdAsc":
    case "lastActivityDesc":
    case "lastActivityAsc":
    case "titleAsc":
    case "titleDesc":
    case "fileSizeDesc":
    case "fileSizeAsc":
      return s;
    case "historyDate":
      return historyDateBasis === "lastActivity" ? "lastActivityDesc" : "createdDesc";
    case "pinnedAt":
    case "pinnedAtDesc":
    default:
      return "pinnedAtDesc";
  }
}

function isLegacyPinnedSortModeValue(value: unknown): boolean {
  const s = typeof value === "string" ? value.trim() : "";
  return s === "pinnedAt" || s === "historyDate";
}

function sanitizeBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function sanitizeIndexedSearchRoles(value: unknown): IndexedSearchRole[] {
  const selected = Array.isArray(value) ? value : [];
  const out: IndexedSearchRole[] = [];
  for (const role of SEARCH_ROLE_ORDER) {
    if (selected.includes(role)) out.push(role);
  }
  if (out.length === 0) return ["user", "assistant"];
  return out;
}

function sanitizeSearchRequest(value: unknown): SearchRequest | null {
  if (!value || typeof value !== "object") return null;
  const v = value as { queryInput?: unknown; roleFilter?: unknown; caseSensitive?: unknown };
  const queryInput = typeof v.queryInput === "string" ? v.queryInput.trim() : "";
  if (!queryInput) return null;
  const roleFilter = sanitizeIndexedSearchRoles(v.roleFilter);
  return {
    queryInput,
    roleFilter,
    ...(typeof v.caseSensitive === "boolean" ? { caseSensitive: v.caseSensitive } : {}),
  };
}

function sanitizeTagFilter(value: unknown): string[] {
  const selected = Array.isArray(value) ? value : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of selected) {
    const tag = String(raw ?? "").trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

function sanitizeHistorySourceFilter(value: unknown): SessionSourceFilter {
  const s = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (s === "codex" || s === "claude" || s === "antigravity") return s;
  return "all";
}

function sanitizeHistorySortOrder(value: unknown, historyDateBasis: CodexHistoryViewerConfig["historyDateBasis"]): HistorySortOrder {
  const s = typeof value === "string" ? value.trim() : "";
  if (isHistorySortOrderValue(s)) return s;
  return defaultHistorySortOrder(historyDateBasis);
}

function isHistorySortOrderValue(value: unknown): value is HistorySortOrder {
  const s = typeof value === "string" ? value.trim() : "";
  switch (s) {
    case "createdDesc":
    case "createdAsc":
    case "lastActivityDesc":
    case "lastActivityAsc":
    case "titleAsc":
    case "titleDesc":
    case "fileSizeDesc":
    case "fileSizeAsc":
      return true;
    default:
      return false;
  }
}

function defaultHistorySortOrder(historyDateBasis: CodexHistoryViewerConfig["historyDateBasis"]): HistorySortOrder {
  return historyDateBasis === "lastActivity" ? "lastActivityDesc" : "createdDesc";
}

function sanitizeArchiveLocationFilter(value: unknown, legacyShowArchivedSessions?: unknown): ArchiveLocationFilter {
  const s = typeof value === "string" ? value.trim() : "";
  if (s === "activeOnly" || s === "all" || s === "archivedOnly") return s;
  if (legacyShowArchivedSessions !== undefined) {
    return sanitizeBoolean(legacyShowArchivedSessions, false) ? "all" : "activeOnly";
  }
  return "activeOnly";
}

function getArchiveLocationLabel(value: ArchiveLocationFilter): string {
  switch (value) {
    case "all":
      return t("archiveLocation.all");
    case "archivedOnly":
      return t("archiveLocation.archivedOnly");
    case "activeOnly":
    default:
      return t("archiveLocation.activeOnly");
  }
}

function getHistoryDisplayTargetLabel(value: HistoryDisplayTarget): string {
  return t(`historyDisplayTarget.${value}`);
}

function getHistoryDisplayTargetDetail(value: HistoryDisplayTarget): string {
  return t(`historyDisplayTarget.${value}.detail`);
}

function getHistoryDisplayTargetOptions(includeArchived: boolean): HistoryDisplayTarget[] {
  return includeArchived
    ? ["activeVisible", "visibleAllLocations", "archivedVisible", "hiddenAllLocations", "all"]
    : ["activeVisible", "hiddenAllLocations", "all"];
}

function nextHistoryDisplayTarget(value: HistoryDisplayTarget, includeArchived: boolean): HistoryDisplayTarget {
  const options = getHistoryDisplayTargetOptions(includeArchived);
  const index = options.indexOf(value);
  return options[(index + 1 + options.length) % options.length] ?? "activeVisible";
}

function matchesArchiveLocationFilter(session: SessionSummary, archiveLocationFilter: ArchiveLocationFilter): boolean {
  switch (archiveLocationFilter) {
    case "all":
      return true;
    case "archivedOnly":
      return session.source === "codex" && session.storage.archiveState === "archived";
    case "activeOnly":
    default:
      return session.storage.archiveState !== "archived";
  }
}

function resolveLockedHistorySource(config: CodexHistoryViewerConfig): SessionSourceFilter | null {
  const enabled: SessionSourceFilter[] = [];
  if (config.enableCodexSource || config.enableCodexArchivedSessions) enabled.push("codex");
  if (config.enableClaudeSource) enabled.push("claude");
  if (config.enableAntigravitySource) enabled.push("antigravity");
  return enabled.length === 1 ? enabled[0]! : null;
}

function resolveConstrainedHistorySourceFilter(
  sourceFilter: SessionSourceFilter,
  config: CodexHistoryViewerConfig,
): SessionSourceFilter {
  const locked = resolveLockedHistorySource(config);
  if (locked) return locked;
  const source = sanitizeHistorySourceFilter(sourceFilter);
  if (source === "codex" && !config.enableCodexSource && !config.enableCodexArchivedSessions
    || source === "claude" && !config.enableClaudeSource || source === "antigravity" && !config.enableAntigravitySource) return "all";
  return source;
}

function isPathInsideRoot(fsPath: string, rootPath: string): boolean {
  const root = String(rootPath ?? "").trim();
  if (!root) return false;
  const rel = path.relative(root, fsPath);
  if (!rel) return true;
  return !rel.startsWith("..") && !path.isAbsolute(rel);
}

type HistoryFilterChange =
  | { kind: "compression"; compression: HistoryCompressionFilter }
  | { kind: "metadataOnly" }
  | { kind: "date"; date: DateScope }
  | { kind: "project"; projectCwd: string | null }
  | { kind: "projectEdit" }
  | { kind: "source"; source: SessionSourceFilter }
  | { kind: "archiveLocation"; archiveLocation: ArchiveLocationFilter }
  | { kind: "displayTarget"; displayTarget: HistoryDisplayTarget }
  | { kind: "tags"; tags: string[] };

type HistoryFilterPick = vscode.QuickPickItem & {
  pickKind?: HistoryFilterChange["kind"];
  compression?: HistoryCompressionFilter;
  date?: DateScope;
  projectCwd?: string | null;
  source?: SessionSourceFilter;
  archiveLocation?: ArchiveLocationFilter;
  displayTarget?: HistoryDisplayTarget;
  tags?: string[];
};

async function promptHistoryFilter(
  idx: import("./sessions/sessionTypes").HistoryIndex,
  current: {
    date: DateScope;
    compression?: HistoryCompressionFilter;
    hideCodexMetadataOnly?: boolean;
    projectCwd?: string | null;
    projectSelection?: ProjectSelection;
    source: SessionSourceFilter;
    sourceOptions: SessionSourceFilter[];
    archiveLocation?: ArchiveLocationFilter;
    displayTarget?: HistoryDisplayTarget;
    tags: string[];
    availableTags: string[];
    getProjectDisplayName?: (projectCwd: string) => string;
    getCanonicalProjectKey?: (projectCwd: string) => string | null;
    placeholder?: string;
    allDateLabel?: string;
  },
): Promise<HistoryFilterChange | null> {
  const years = Array.from(idx.byY.keys()).sort((a, b) => (a < b ? 1 : -1));
  const yms: string[] = [];
  const ymds: string[] = Array.from(idx.byYmd.keys()).sort((a, b) => (a < b ? 1 : -1));
  for (const y of years) {
    const months = idx.byY.get(y);
    if (!months) continue;
    for (const m of Array.from(months.keys()).sort((a, b) => (a < b ? 1 : -1))) {
      yms.push(`${y}-${m}`);
    }
  }

  // List session CWDs (projects) in descending recency (cap the list size since it can grow large).
  const MAX_PROJECTS = 250;
  const projectCwds: string[] = [];
  const seenProjects = new Set<string>();
  for (const s of idx.sessions) {
    const cwd = typeof s.meta?.cwd === "string" ? s.meta.cwd.trim() : "";
    if (!cwd) continue;
    const key = current.getCanonicalProjectKey?.(cwd) ?? normalizeProjectKey(cwd);
    if (seenProjects.has(key)) continue;
    seenProjects.add(key);
    projectCwds.push(resolveProjectCwdForFilterList(cwd, key, idx, current.getCanonicalProjectKey));
    if (projectCwds.length >= MAX_PROJECTS) break;
  }

  const dateItemsBase: HistoryFilterPick[] = [
    { label: t("history.filter.section.date"), kind: vscode.QuickPickItemKind.Separator },
    { label: current.allDateLabel ?? t("history.filter.all"), pickKind: "date", date: { kind: "all" } },
    ...(current.date.kind === "range"
      ? [{
          label: getDateScopeValue(current.date) ?? "",
          description: t("common.current"),
          pickKind: "date" as const,
          date: current.date,
        }]
      : []),
    ...years.map((y) => ({ label: y, pickKind: "date" as const, date: { kind: "year" as const, yyyy: y } })),
    ...yms.map((ym) => ({ label: ym, pickKind: "date" as const, date: { kind: "month" as const, ym } })),
  ];

  const projectItemsBase: HistoryFilterPick[] = current.projectSelection
    ? [
        { label: t("history.filter.section.project"), kind: vscode.QuickPickItemKind.Separator },
        {
          label: t("history.project.editSelection"),
          description: current.projectSelection.kind === "groups"
            ? t("historyInsights.filterProjectGroupCount", current.projectSelection.groups.length)
            : t("history.filter.all"),
          pickKind: "projectEdit" as const,
        },
      ]
    : [
        { label: t("history.filter.section.project"), kind: vscode.QuickPickItemKind.Separator },
        { label: t("history.project.clear"), pickKind: "project" as const, projectCwd: null },
        ...projectCwds.map((cwd) => ({
          label: current.getProjectDisplayName?.(cwd) ?? safeDisplayPath(cwd, 80),
          description: t("history.filter.project"),
          detail: cwd,
          pickKind: "project" as const,
          projectCwd: cwd,
        })),
      ];

  const sourceLabelByValue = (source: SessionSourceFilter): string => {
    if (source === "codex") return t("history.filter.source.codex");
    if (source === "claude") return t("history.filter.source.claude");
    if (source === "antigravity") return t("history.filter.source.antigravity");
    return t("history.filter.source.all");
  };

  const sourceItemsBase: HistoryFilterPick[] =
    current.sourceOptions.length >= 2
      ? [
          { label: t("history.filter.section.source"), kind: vscode.QuickPickItemKind.Separator },
          ...current.sourceOptions.map((source) => ({
            label: sourceLabelByValue(source),
            pickKind: "source" as const,
            source,
          })),
        ]
      : [];

  const archiveLocationItemsBase: HistoryFilterPick[] = current.displayTarget
    ? [
        { label: t("history.filter.section.displayTarget"), kind: vscode.QuickPickItemKind.Separator },
        ...getHistoryDisplayTargetOptions(
          getConfig().enableCodexArchivedSessions && current.source !== "claude",
        ).map((displayTarget) => ({
          label: getHistoryDisplayTargetLabel(displayTarget),
          description: displayTarget === current.displayTarget ? t("common.current") : undefined,
          detail: getHistoryDisplayTargetDetail(displayTarget),
          pickKind: "displayTarget" as const,
          displayTarget,
        })),
      ]
    : getConfig().enableCodexArchivedSessions
      ? [
        { label: t("history.filter.section.location"), kind: vscode.QuickPickItemKind.Separator },
        ...(["activeOnly", "all", "archivedOnly"] as const).map((archiveLocation) => ({
          label: getArchiveLocationLabel(archiveLocation),
          description: archiveLocation === current.archiveLocation ? t("common.current") : undefined,
          pickKind: "archiveLocation" as const,
          archiveLocation,
        })),
        ]
      : [];

  const tagItemsBase: HistoryFilterPick[] = [
    { label: t("history.tags.separator"), kind: vscode.QuickPickItemKind.Separator },
    { label: t("history.tags.editFilter"), pickKind: "tags" as const, tags: current.tags },
    { label: t("history.tags.clearFilter"), pickKind: "tags" as const, tags: [] },
  ];
  const compressionItems: HistoryFilterPick[] = current.compression === undefined ? [] : [
    { label: t("history.filter.section.compression"), kind: vscode.QuickPickItemKind.Separator },
    ...(["all", "compressed", "uncompressed"] as const).map(compression => ({
      label: t(`history.filter.compression.${compression}`), pickKind: "compression" as const, compression,
      description: compression === current.compression ? t("common.current") : undefined,
    })),
  ];
  const metadataOnlyItems: HistoryFilterPick[] = current.hideCodexMetadataOnly === undefined ? [] : [{
    label: t("history.filter.metadataOnly"),
    description: t(current.hideCodexMetadataOnly ? "history.filter.metadataOnly.on" : "history.filter.metadataOnly.off"),
    pickKind: "metadataOnly",
  }];

  const baseItems: HistoryFilterPick[] = [
    ...dateItemsBase,
    ...projectItemsBase,
    ...sourceItemsBase,
    ...archiveLocationItemsBase,
    ...metadataOnlyItems,
    ...compressionItems,
    ...tagItemsBase,
  ];

  return await new Promise<HistoryFilterChange | null>((resolve) => {
    const qp = vscode.window.createQuickPick<HistoryFilterPick>();
    qp.matchOnDescription = true;
    qp.matchOnDetail = true;
    qp.placeholder = current.placeholder ?? t("history.filter.placeholder");
    qp.items = baseItems;

    // Default to year-month options; only while typing add year-month-day (YYYY-MM-DD) suggestions.
    const updateItems = (raw: string): void => {
      const v = String(raw ?? "").trim();
      if (!v || v.length < 7 || !v.includes("-")) {
        qp.items = baseItems;
        return;
      }

      const MAX_DAYS = 250;
      const dayKeys = ymds.filter((ymd) => ymd.startsWith(v)).slice(0, MAX_DAYS);
      if (dayKeys.length === 0) {
        qp.items = baseItems;
        return;
      }

      const dayItems: HistoryFilterPick[] = dayKeys.map((ymd) => ({
        label: ymd,
        pickKind: "date" as const,
        date: { kind: "day" as const, ymd },
      }));

      qp.items = [
        ...dateItemsBase,
        ...dayItems,
        ...projectItemsBase,
        ...sourceItemsBase,
        ...archiveLocationItemsBase,
        ...metadataOnlyItems,
        ...compressionItems,
        ...tagItemsBase,
      ];
    };

    let done = false;
    const finish = (v: HistoryFilterChange | null): void => {
      if (done) return;
      done = true;
      resolve(v);
      qp.dispose();
    };

    qp.onDidChangeValue(updateItems);
    qp.onDidAccept(() => {
      const picked = qp.selectedItems[0];
      const pickKind = typeof picked?.pickKind === "string" ? picked.pickKind : "";
      if (pickKind === "compression" && isHistoryCompressionFilter(picked?.compression)) {
        finish({ kind: "compression", compression: picked.compression });
        return;
      }
      if (pickKind === "metadataOnly") {
        finish({ kind: "metadataOnly" });
        return;
      }
      if (pickKind === "date" && picked?.date) {
        finish({ kind: "date", date: picked.date });
        return;
      }
      if (pickKind === "project") {
        finish({ kind: "project", projectCwd: picked?.projectCwd ?? null });
        return;
      }
      if (pickKind === "projectEdit") {
        finish({ kind: "projectEdit" });
        return;
      }
      if (pickKind === "source") {
        finish({ kind: "source", source: sanitizeHistorySourceFilter(picked?.source) });
        return;
      }
      if (pickKind === "archiveLocation") {
        finish({ kind: "archiveLocation", archiveLocation: sanitizeArchiveLocationFilter(picked?.archiveLocation) });
        return;
      }
      if (pickKind === "displayTarget" && isHistoryDisplayTarget(picked?.displayTarget)) {
        finish({ kind: "displayTarget", displayTarget: picked.displayTarget });
        return;
      }
      if (pickKind === "tags") {
        finish({ kind: "tags", tags: sanitizeTagFilter(picked?.tags ?? current.tags) });
        return;
      }
      finish(null);
    });
    qp.onDidHide(() => finish(null));

    // Set initial focus based on the current filters.
    const currentProjectKey = current.projectCwd
      ? (current.getCanonicalProjectKey?.(current.projectCwd) ?? normalizeProjectKey(current.projectCwd))
      : null;
    const activeDateItem = dateItemsBase.find((it) => it.pickKind === "date" && it.date && isSameDateScope(it.date, current.date));
    const activeProjectItem = currentProjectKey
      ? projectItemsBase.find(
          (it) =>
            it.pickKind === "project" &&
            it.projectCwd &&
            (current.getCanonicalProjectKey?.(it.projectCwd) ?? normalizeProjectKey(it.projectCwd)) === currentProjectKey,
        )
      : undefined;
    const activeSourceItem = sourceItemsBase.find((it) => it.pickKind === "source" && it.source === current.source);
    const activeArchiveLocationItem = archiveLocationItemsBase.find(
      (it) => it.pickKind === "archiveLocation" && it.archiveLocation === current.archiveLocation,
    );
    qp.activeItems = activeDateItem
      ? [activeDateItem]
      : activeProjectItem
        ? [activeProjectItem]
        : activeSourceItem
          ? [activeSourceItem]
          : activeArchiveLocationItem
            ? [activeArchiveLocationItem]
            : [];
    qp.show();
  });
}

async function promptHistoryProjectSelection(
  idx: import("./sessions/sessionTypes").HistoryIndex,
  current: {
    selection: ProjectSelection;
    getProjectDisplayName: (projectCwd: string) => string;
    getCanonicalProjectKey: (projectCwd: string) => string | null;
  },
): Promise<ProjectSelection | null> {
  type ProjectPick = vscode.QuickPickItem & { group: { canonicalGroupKey: string; representativeCwd: string } };
  const candidates = new Map<string, ProjectPick>();
  const append = (representativeCwd: string, canonicalGroupKey?: string): void => {
    const cwd = representativeCwd.trim();
    const key = (canonicalGroupKey ?? current.getCanonicalProjectKey(cwd) ?? normalizeProjectKey(cwd)).trim();
    if (!cwd || !key || candidates.has(key) || candidates.size >= 250) return;
    candidates.set(key, {
      label: current.getProjectDisplayName(cwd),
      description: t("history.filter.project"),
      group: { canonicalGroupKey: key, representativeCwd: cwd },
    });
  };
  if (current.selection.kind === "groups") {
    for (const group of current.selection.groups) append(group.representativeCwd, group.canonicalGroupKey);
  }
  for (const session of idx.sessions) {
    const cwd = typeof session.meta.cwd === "string" ? session.meta.cwd.trim() : "";
    if (cwd) append(cwd);
    if (candidates.size >= 250) break;
  }
  const items = Array.from(candidates.values());
  return new Promise<ProjectSelection | null>((resolve) => {
    const picker = vscode.window.createQuickPick<ProjectPick>();
    picker.title = t("history.project.editSelection");
    picker.placeholder = t("history.project.multiSelectPlaceholder", MAX_PROJECT_SELECTION_GROUPS);
    picker.canSelectMany = true;
    picker.matchOnDescription = true;
    picker.items = items;
    const selectedKeys = new Set(
      current.selection.kind === "groups"
        ? current.selection.groups.map((group) => group.canonicalGroupKey)
        : [],
    );
    picker.selectedItems = items.filter((item) => selectedKeys.has(item.group.canonicalGroupKey));
    let updating = false;
    picker.onDidChangeSelection((selection) => {
      if (updating || selection.length <= MAX_PROJECT_SELECTION_GROUPS) return;
      updating = true;
      picker.selectedItems = selection.slice(0, MAX_PROJECT_SELECTION_GROUPS);
      updating = false;
    });
    let done = false;
    const finish = (value: ProjectSelection | null): void => {
      if (done) return;
      done = true;
      resolve(value);
      picker.dispose();
    };
    picker.onDidAccept(() => {
      const selected = picker.selectedItems.slice(0, MAX_PROJECT_SELECTION_GROUPS);
      finish(selected.length === 0
        ? { kind: "all" }
        : { kind: "groups", groups: selected.map((item) => item.group) });
    });
    picker.onDidHide(() => finish(null));
    picker.show();
  });
}

function resolveProjectCwdForFilterList(
  fallbackCwd: string,
  canonicalKey: string,
  idx: import("./sessions/sessionTypes").HistoryIndex,
  getCanonicalProjectKey?: (projectCwd: string) => string | null,
): string {
  for (const session of idx.sessions) {
    const cwd = typeof session.meta?.cwd === "string" ? session.meta.cwd.trim() : "";
    if (!cwd) continue;
    if (normalizeProjectKey(cwd) !== canonicalKey) continue;
    return cwd;
  }
  for (const session of idx.sessions) {
    const cwd = typeof session.meta?.cwd === "string" ? session.meta.cwd.trim() : "";
    if (!cwd) continue;
    const key = getCanonicalProjectKey?.(cwd) ?? normalizeProjectKey(cwd);
    if (key === canonicalKey) return cwd;
  }
  return fallbackCwd;
}

function resolveInsightsProjectCwd(
  snapshot: HistoryInsightsSnapshot,
  projectKey: string,
  sessions: readonly SessionSummary[],
): string | null {
  const byCacheKey = new Map(sessions.map((session) => [session.cacheKey, session]));
  const byIdentityKey = new Map(sessions.map((session) => [session.identityKey, session]));
  for (const reference of snapshot.references) {
    if (reference.projectKey !== projectKey) continue;
    const cacheMatch = byCacheKey.get(reference.cacheKey);
    const session = cacheMatch?.identityKey === reference.identityKey
      ? cacheMatch
      : byIdentityKey.get(reference.identityKey);
    const cwd = typeof session?.meta.cwd === "string" ? session.meta.cwd.trim() : "";
    if (cwd) return cwd;
  }
  return null;
}

// Cleanup hook called by VS Code.
export function deactivate(): void {
  // Disposables are already registered in context.subscriptions.
}

function resolveRevealIndex(element: unknown, pageSearchSeed?: SessionPageSearchSeed): number | undefined {
  if (element instanceof SearchSessionNode) return pageSearchSeed?.preferredMessageIndex;
  if (!(element instanceof SearchHitNode)) return undefined;
  if (element.hit.progressId || element.hit.inputId) return undefined;
  if (element.hit.role !== "user" && element.hit.role !== "assistant") return undefined;
  return element.hit.messageIndex;
}

function resolvePageSearchSeed(element: unknown): SessionPageSearchSeed | undefined {
  if (element instanceof SearchHitNode) return sanitizeSessionPageSearchSeed(element.pageSearchSeed);
  if (element instanceof SearchSessionNode) return sanitizeSessionPageSearchSeed(element.pageSearchSeed);
  if (!element || typeof element !== "object") return undefined;
  return sanitizeSessionPageSearchSeed((element as any).pageSearchSeed);
}

function sanitizeSessionPageSearchSeed(value: unknown): SessionPageSearchSeed | undefined {
  if (!value || typeof value !== "object") return undefined;
  const source = value as Record<string, unknown>;
  const queryInput = typeof source.queryInput === "string" ? source.queryInput.trim() : "";
  if (!queryInput) return undefined;
  const preferredMessageIndex =
    typeof source.preferredMessageIndex === "number" && Number.isFinite(source.preferredMessageIndex)
      ? Math.max(0, Math.floor(source.preferredMessageIndex))
      : undefined;
  const preferredMatch = typeof preferredMessageIndex === "number"
    ? sanitizeSessionSearchMatch(source.preferredMatch)
    : undefined;
  return {
    queryInput,
    caseSensitive: source.caseSensitive === true,
    ...(typeof preferredMessageIndex === "number" ? { preferredMessageIndex } : {}),
    ...(preferredMatch ? { preferredMatch } : {}),
    ...(source.autoOpen === false ? { autoOpen: false } : {}),
    ...((isClaudeProgressId(source.preferredProgressId) || isAntigravityProgressId(source.preferredProgressId) ||
      isClaudeTranscriptNoticeId(source.preferredProgressId)) ? { preferredProgressId: source.preferredProgressId } : {}),
    ...(isClaudeQueuedInputId(source.preferredInputId) ? { preferredInputId: source.preferredInputId } : {}),
  };
}

function resolveRevealIndexFromArgs(args: unknown): number | undefined {
  if (!args || typeof args !== "object") return undefined;
  const v = (args as any).revealMessageIndex;
  return typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : undefined;
}

function resolveSessionFromElementOrFsPath(historyService: HistoryService, elementOrArgs: unknown): SessionSummary | undefined {
  if (isSessionNode(elementOrArgs)) return elementOrArgs.session;
  if (!elementOrArgs || typeof elementOrArgs !== "object") return undefined;
  const identityKey = resolveSessionIdentityKeyArgument(elementOrArgs);
  if (identityKey) {
    const session = historyService.getIndex().byIdentityKey.get(identityKey);
    if (session) return session;
  }
  const fsPath = (elementOrArgs as any).fsPath;
  if (typeof fsPath !== "string" || fsPath.length === 0) return undefined;
  return historyService.findByFsPath(fsPath);
}

function resolveSessionIdentityKeyArgument(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const identityKey = (value as { identityKey?: unknown }).identityKey;
  if (typeof identityKey !== "string") return undefined;
  const normalized = identityKey.trim();
  return normalized &&
    normalized.length <= 1024 &&
    !/[\u0000-\u001f\u007f]/u.test(normalized)
    ? normalized
    : undefined;
}

function resolveSessionFromElementOrActive(
  historyService: HistoryService,
  transcriptScheme: string,
  element?: unknown,
): SessionSummary | undefined {
  if (isSessionNode(element)) return element.session;

  // Allow switching to the session view from an opened Markdown transcript.
  const doc = vscode.window.activeTextEditor?.document;
  if (!doc) return undefined;
  if (doc.uri.scheme !== transcriptScheme) return undefined;
  const params = new URLSearchParams(doc.uri.query);
  const fsPath = params.get("fsPath");
  if (!fsPath) return undefined;
  return historyService.findByFsPath(fsPath);
}

function resolveCurrentWorkspaceFolder(): vscode.WorkspaceFolder | undefined {
  // Prefer the active editor's workspace first; otherwise use the first workspace folder.
  const activeUri = vscode.window.activeTextEditor?.document.uri;
  if (activeUri?.scheme === "file") {
    const folder = vscode.workspace.getWorkspaceFolder(activeUri);
    if (folder) return folder;
  }
  const folders = vscode.workspace.workspaceFolders;
  return folders && folders.length > 0 ? folders[0] : undefined;
}

function resolveCurrentProjectFilterCwd(
  idx: import("./sessions/sessionTypes").HistoryIndex,
  workspaceFsPath: string,
): string {
  const workspacePath = workspaceFsPath.trim();
  const workspaceKey = normalizePathForPrefixMatch(workspacePath);
  if (!workspaceKey) return workspacePath;

  let nearestAncestor: { cwd: string; key: string } | null = null;
  for (const session of idx.sessions) {
    const cwd = typeof session.meta?.cwd === "string" ? session.meta.cwd.trim() : "";
    if (!cwd) continue;
    const cwdKey = normalizePathForPrefixMatch(cwd);
    if (!cwdKey) continue;

    if (cwdKey === workspaceKey) return cwd;
    // Prefer history entries executed under the current workspace when available.
    if (isSameOrDescendantPath(cwdKey, workspaceKey)) return cwd;

    // Only if no direct descendant is found, use the nearest ancestor path candidate.
    if (isSameOrDescendantPath(workspaceKey, cwdKey)) {
      if (!nearestAncestor || cwdKey.length > nearestAncestor.key.length) {
        nearestAncestor = { cwd, key: cwdKey };
      }
    }
  }

  return nearestAncestor?.cwd ?? workspacePath;
}

function normalizePathForPrefixMatch(fsPath: string): string {
  const normalized = normalizeProjectKey(fsPath);
  if (normalized === "/") return normalized;
  if (/^[a-z]:\/$/i.test(normalized)) return normalized;
  return normalized.replace(/\/+$/g, "");
}

function isSameOrDescendantPath(candidatePath: string, basePath: string): boolean {
  if (candidatePath === basePath) return true;
  const base = basePath.endsWith("/") ? basePath : `${basePath}/`;
  return candidatePath.startsWith(base);
}
