import { resolveUiLanguage } from "../i18n";
import { buildWebviewI18n, postLocalizedMessage, localizationBootstrap } from "../localization/webviewLocalization";
import * as path from "node:path";
import { lstat } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { hasClaudeAgentPathShape, isClaudePathPart } from "../agents/claudeAgentMetadata";
import { isBoundedSessionIdentityKey } from "../sessions/sessionIdentity";
import * as vscode from "vscode";
import { isCompressedSessionFile, resolveSessionFilePath, withSessionFileOpener, type SessionFileOpener } from "../utils/sessionFileReader";
import type { HistoryService } from "../services/historyService";
import type { SessionAnnotationStore } from "../services/sessionAnnotationStore";
import type { PinStore } from "../services/pinStore";
import type { ProjectAssociationStore } from "../services/projectAssociationStore";
import {
  GLOBAL_SEARCH_HISTORY_PROJECT_KEY,
  buildSearchHistoryEntryKey,
  normalizeSearchHistoryProjectKey,
  type SearchHistoryEntry,
  type SearchHistoryStore,
} from "../services/searchHistoryStore";
import { type BookmarkStore, type BookmarkTarget } from "../services/bookmarkStore";
import { isSafeSentFilePath } from "./claudeSentFiles";
import { createTimelineBookmarkTargetBuilder } from "../services/bookmarkTargetResolver";
import { copyTimelineBookmarkIdentity } from "../services/bookmarkIdentity";
import { isClaudeProgressId } from "./claudeProgress";
import { isClaudeTranscriptNoticeId } from "./claudeTranscriptNotice";
import { copyAntigravityTargetFingerprint, isAntigravityProgressId } from "../antigravity/antigravityIdentity";
import { captureAntigravitySourceScope, hasAntigravitySessionPermission, isAntigravitySourceScopeCurrent, type AntigravitySourceScope } from "../antigravity/antigravitySessionScope";
import type { AntigravityResumeService } from "../antigravity/antigravityResume";
import { isClaudeQueuedInputId } from "./claudeQueuedInput";
import { ClaudeNativeBookmarkReader, isClaudeBookmarkSessionId } from "../services/claudeNativeBookmarkReader";
import type { ChatOpenPositionStore } from "../services/chatOpenPositionStore";
import type { SessionSummary } from "../sessions/sessionTypes";
import { buildSessionSummary, resolveSessionIdentityKey } from "../sessions/sessionSummary";
import { normalizeCodexHistoryId, resolveCodexLogicalHistoryPlan } from "../sessions/codexHistoryBase";
import { areCodexRolloutRevisionsRelated, findSameSessionHistorySource, findSessionHistorySource,
  isSameSessionHistoryPath } from "../sessions/codexRolloutRevisions";
import { createCodexThreadFileOpener, parseCodexThreadLink, prepareCodexThreadNavigation, verifyCodexThreadFiles, type CodexThreadNavigationAccess } from "../sessions/codexHistoryThreadLink";
import { stableTextSha256 } from "../utils/stableTextHash";
import { isSessionProtocolContextTitle } from "../sessions/sessionTitleResolver";
import { elapsedMs, formatDebugFields, nowMs, safeDebugBasename, sanitizeDebugError } from "../services/debugLogUtils";
import { normalizeCacheKey, normalizeFsPathKey, normalizeProjectKey } from "../utils/fsUtils";
import { collectLocalLinkBaseDirs, openLinkedFileInEditor, resolveLocalFileLinkTarget } from "../utils/localFileLinks";
import {
  buildChatPatchEntryDetails,
  buildChatSessionModel,
  buildChatSessionModelWithActivityEvidence,
  hasUnnamedToolDetail,
  type ChatPatchEntryDetailTarget,
} from "./chatModelBuilder";
import { createChatRenderFingerprint } from "./chatRenderFingerprint";
import { sanitizeAttachmentForChannel } from "./chatAttachments";
import {
  buildMermaidExportFileName,
  validateMermaidExportRequest,
  type MermaidExportFormat,
  type MermaidExportScope,
} from "./mermaidExport";
import { t } from "../i18n";
import { getAutoRefreshConfig, getChatDisplayOptions, getConfig, type ChatTurnTimelineMode, type ResumeMethod } from "../settings";
import { resolveDateTimeSettings } from "../utils/dateTimeSettings";
import { truncateByDisplayWidth } from "../utils/textUtils";
import type { DebugLogger } from "../services/logger";
import type {
  ChatAttachment,
  ChatDocumentAttachment,
  ChatDocumentPayload,
  ChatImageAttachment,
  ChatMessageItem,
  ChatPatchChangeType,
  ChatPatchEntry,
  ChatPatchGroupItem,
  ChatSessionModel,
  ChatTimelineItem,
  ChatToolItem,
  ChatTurnSummary,
  ChatWebviewPathMode,
} from "./chatTypes";
import { sanitizeSessionSearchMatch, type SessionPageSearchSeed } from "../tree/treeNodes";
import type { FileChangeHistoryRevealTarget } from "../fileHistory/fileChangeHistoryTypes";
import {
  buildClaudeBranchChoicePage,
  buildClaudeBranchOverlayPage,
  buildClaudeChatBranchNavigationModel,
  isClaudeBranchTargetInActiveLineage,
  type ClaudeBranchNavigationService,
  type ClaudeBranchNavigationSnapshot,
} from "../branchMap/claudeBranchNavigationService";
import {
  buildCodexForkBranchChoicePage,
  buildCodexForkBranchOverlayPage,
  buildCodexForkChatBranchNavigationModel,
  CodexForkNavigationSupersededError,
  isCodexForkTargetInActiveLineage,
  type CodexForkNavigationService,
} from "../branchMap/codexForkNavigationService";
import type { CodexForkNavigationSnapshot } from "../branchMap/codexForkNavigationTypes";
import type { CodexAgentRunsService } from "../agents/codexAgentRunsService";
import type {
  CodexAgentComponent,
  CodexAgentComponentPager,
  CodexAgentComponentPagedNode,
  CodexAgentRunsWebviewModel,
  CodexAgentRunsWebviewNode,
} from "../agents/codexAgentRunsTypes";
import type { SessionIconResolver } from "../ui/sessionIconResolver";
import { antigravityReader } from "../antigravity/antigravityReader";
import { sourceInventoryConfigKey } from "../sessions/sourceInventory";
import { verifyAntigravityCliResume } from "../antigravity/antigravityCliResume";
import { CliResumeProbeScheduler } from "../cliResume/cliResumeAvailability";
import {
  isCliResumeSessionEligible,
  validateCliResumeSessionId,
  type CliResumeTarget,
} from "../cliResume/cliResumeValidation";
import {
  evaluateExtensionResumeAction,
  type ResumeActionReason,
} from "../resume/resumeSessionValidation";
import {
  type ResumeActionMethod,
  type ResumeMethodStore,
  type ResumeSource,
} from "../services/resumeMethodStore";
import {
  parseMermaidSaveFormatPreference,
  parseMermaidThemePreference,
  type MermaidPreferenceStore,
  type MermaidPreferences,
} from "../services/mermaidPreferenceStore";
import {
  buildLiveSessionObservation,
  createSessionFileFingerprint,
  getLiveActivityExpiryAtMs,
  isLiveActivityFresh,
  mergeLiveSessionObservation,
  resolveLiveActivityBootstrap,
  type ChatSourceActivityEvidence,
  type LiveSessionObservation,
  type SessionFileFingerprint,
} from "./liveActivity";
import type { ChatPendingQuestion } from "./chatPendingQuestion";

type SaveableChatImage = {
  src: string;
  mimeType: string;
  label: string;
};
type SaveableChatDocument = {
  payload: ChatDocumentPayload;
  mimeType?: string;
  label: string;
  documentKind: ChatDocumentAttachment["documentKind"];
};
type ChatSessionDetailMode = "summary" | "full";
type ChatPerformanceStats = {
  fileSizeBytes: number;
  itemCount: number;
  messageChars: number;
  diffGroupCount: number;
  diffEntryCount: number;
  diffLineEstimate: number;
  imageCount: number;
};
type ChatBookmarkState = {
  model: ChatSessionModel;
  bookmarkKeys: string[];
};

type NativeBookmarkPanelState = {
  token: number;
  fsPath: string;
  sessionId: string;
  keysByUuid: Map<string, string>;
  keys: string[];
  missingReads: number;
  unavailableReads: number;
  warned: boolean;
};

type MissingSessionHandler = (fsPath: string) => Promise<void> | void;
type ChatTabMode = "temporary" | "dedicated";
export type ChatPanelKind = "reusable" | "session" | "branch";
export type ChatWebviewAutoRefreshMode = "off" | "preserve" | "follow";
// Reject replacements between the separate metadata and timeline streams of a startup selection.
async function readStartupFileStamp(fsPath: string): Promise<string | undefined> {
  try {
    const stat = await lstat(fsPath, { bigint: true });
    return stat.isFile() ? [stat.dev, stat.ino, stat.birthtimeNs, stat.size, stat.mtimeNs, stat.ctimeNs].join(":") : undefined;
  } catch {
    return undefined;
  }
}

type StartupSessionSelection = {
  readonly session: SessionSummary;
  readonly isCurrent?: () => boolean;
  readonly isDisplayed?: () => boolean;
};
type ChatPanelNavigationDelivery = {
  explicit?: true;
  delivered: boolean;
  pending?: Promise<boolean>;
};
type ChatPanelState = {
  startupSelection?: StartupSessionSelection;
  codexThreadFileOpener?: SessionFileOpener;
  codexSessionId?: string;
  pendingCodexThreadOpen?: {
    access: CodexThreadNavigationAccess;
    isSourceCurrent?: () => boolean;
    rejected?: true;
  };
  fsPath: string;
  restoredIdentityKey?: string;
  historySource?: SessionSummary["source"];
  sessionId?: string;
  sessionInfoRevision?: number;
  revealMessageIndex?: number;
  revealTarget?: FileChangeHistoryRevealTarget;
  restoreScrollY?: number;
  restoreTopMessageIndex?: number;
  pageSearchSeed?: SessionPageSearchSeed;
  navigationDelivery?: ChatPanelNavigationDelivery;
  sessionCwd?: string;
  sessionDisplayCwd?: string;
  kind: ChatPanelKind;
  autoRefreshMode: ChatWebviewAutoRefreshMode;
  detailMode?: ChatSessionDetailMode;
  pathMode?: ChatWebviewPathMode;
  pathModeEnabled?: boolean;
  turnTimelineMode?: ChatTurnTimelineMode;
  pendingAutoRefresh: boolean;
};
type ResumePresentationCheckpoint = {
  sessionPathKey: string;
  source: ResumeSource;
  identityKey: string;
  archiveState: SessionSummary["storage"]["archiveState"];
  rootKind: SessionSummary["storage"]["rootKind"];
};
type SessionInfoAction = "copySessionId" | "copySessionFilePath" | "revealSessionFile";
type SearchHistoryWebviewCandidate = SearchHistoryEntry & { key: string };
type ExistingChatPanel = { panel: vscode.WebviewPanel; kind: ChatPanelKind };
type SessionPanelOpenOptions = {
  startupSelection?: () => boolean;
  codexThreadAccess?: CodexThreadNavigationAccess;
  revealMessageIndex?: number;
  revealTarget?: FileChangeHistoryRevealTarget;
  pageSearchSeed?: SessionPageSearchSeed;
  viewColumn?: vscode.ViewColumn;
  preserveFocus?: boolean;
  isRequestCurrent?: () => boolean;
};
type ChatPanelRestoreState = {
  version: 1;
  tabMode: ChatTabMode;
  identityKey?: string;
  kind: ChatPanelKind;
  fsPath: string;
  revealMessageIndex?: number;
  revealTarget?: FileChangeHistoryRevealTarget;
  scrollY?: number;
  topMessageIndex?: number;
  autoRefreshMode: ChatWebviewAutoRefreshMode;
  detailMode?: ChatSessionDetailMode;
  pathMode?: ChatWebviewPathMode;
};
type CodexAgentRunsPanelSnapshot = {
  generation: number;
  currentIdentityKey: string;
  relationKey: string;
  navigationTargetByNodeId: ReadonlyMap<string, string>;
  pinTargetByNodeId: ReadonlyMap<string, string>;
  targets: ReadonlyMap<string, SessionSummary>;
  pinTargets: ReadonlyMap<string, SessionSummary>;
  historyIndex?: ReturnType<HistoryService["getIndex"]>;
  paging?: CodexAgentRunsPanelPaging;
};
type CodexAgentRunsDeliveryWork = {
  message: Record<string, unknown>;
  invalidate: () => void;
  commit: () => void;
};
type CodexAgentRunsPanelPaging = {
  historySource: "codex" | "claude";
  pager: CodexAgentComponentPager;
  lookupPager: CodexAgentComponentPager;
  pageRevision: number;
  continuationToken?: string;
  publishedNodeIds: Set<string>;
  nodePageRevisions: Map<string, number>;
  pinPageRevisions: Map<string, number>;
  presentationSignatures: Map<string, string>;
  presentationRevision: number;
  latestRequestId: number;
  delivery: {
    readyDelivered: boolean;
    deliveredPageRevision: number;
    needsDelivery: boolean;
    inFlight: boolean;
    attempt: number;
    retryAttempt: number;
    retryTimer?: ReturnType<typeof setTimeout>;
    deadlineTimer?: ReturnType<typeof setTimeout>;
    pinSignatures: Map<string, boolean>;
    // Reserve sent revisions before dispatch so an older completion cannot restore an invalidated signature.
    pinRevisions: Map<string, number>;
    presentationRevisions: Map<string, number>;
    pinResults: Map<string, Record<string, unknown>>;
  };
  lastResponse?: {
    cursor: string;
    basePageRevision: number;
    pageRevision: number;
    nodeIds: string[];
    omittedCount: number;
    continuationToken?: string;
  };
};
type BranchNavigationSnapshot = ClaudeBranchNavigationSnapshot | CodexForkNavigationSnapshot;
type BranchSwitchRequest = {
  state: ChatPanelState;
  snapshot: BranchNavigationSnapshot;
  generation: number;
  historyGeneration: number;
  requestSequence: number;
};
type ChatCliResumeTargetSnapshot = {
  configuredMethod: ResumeMethod;
  primaryMethod: ResumeActionMethod;
  extension: ChatResumeActionSnapshot;
  cli: ChatResumeActionSnapshot;
};
type ChatCliResumeSnapshot = {
  revision: number;
  codex: ChatCliResumeTargetSnapshot;
  claude: ChatCliResumeTargetSnapshot;
  antigravity: ChatCliResumeTargetSnapshot;
};
type ChatResumeActionSnapshot = {
  available: boolean;
  reason: ResumeActionReason;
};
type ResumeActionRequestContext = {
  revision: number;
  origin: "split" | undefined;
  source: ResumeSource;
};
type SplitResumeInvocation = {
  revision: number;
  source: ResumeSource;
  sequence: number;
};
type ChatSessionDataOptions = {
  restoreScrollY?: number;
  restoreSelectedMessageIndex?: number;
  preserveUiState?: boolean;
  fromSettingsChange?: boolean;
  autoScrollToBottom?: boolean;
  allowUnchangedRenderReuse?: boolean;
  rolloutReplaced?: boolean;
  detailMode?: ChatSessionDetailMode;
  stateOverride?: ChatPanelState;
  branchGeneration?: number;
  transitionDirection?: "previous" | "next" | "direct";
  suppressOpenError?: boolean;
  commitStateTransition?: () => boolean;
  validatePreparedState?: () => Promise<boolean>;
  isRequestCurrent?: () => boolean;
  supersedeTransition?: boolean;
};
type ChatSessionDataRequest = {
  sequence: number;
  transition: boolean;
};
type ChatSessionDataTransitionReservation = {
  sequence: number;
  protectedState: ChatPanelState | undefined;
};
type PreparedLiveSessionActivity = {
  candidate?: LiveSessionObservation;
  fallbackActivityAtMs?: number;
  clearPathObservation?: boolean;
};
type LiveRunningExpiry = {
  timer: NodeJS.Timeout;
  pathKey: string;
  sessionId: string;
  sessionInfoRevision: number;
  effectiveActivityAtMs: number;
};
const DEFAULT_CHAT_WEBVIEW_AUTO_REFRESH_MODE: ChatWebviewAutoRefreshMode = "off";
const DEFAULT_CHAT_SESSION_DETAIL_MODE: ChatSessionDetailMode = "summary";

// Manages chat-like WebviewPanels opened in the editor area.
export class ChatPanelManager implements vscode.Disposable {
  private readonly nativeBookmarkTargetsByPanel = new WeakMap<vscode.WebviewPanel, NativeBookmarkPanelState>();
  private nativeBookmarkToken = 0;
  private nativeBookmarkGeneration = 0;
  private nativeBookmarkTimer?: ReturnType<typeof setTimeout>;
  private nativeBookmarkPolling = false;
  private nativeBookmarkDisposed = false;
  private readonly extensionUri: vscode.Uri;
  private readonly historyService: HistoryService;
  private readonly annotationStore: SessionAnnotationStore;
  private readonly pinStore: PinStore;
  private readonly projectAssociationStore: ProjectAssociationStore;
  private readonly bookmarkStore: BookmarkStore;
  private readonly openPositionStore: ChatOpenPositionStore;
  private readonly searchHistoryStore: SearchHistoryStore;
  private readonly branchNavigation: ClaudeBranchNavigationService;
  private readonly codexForkNavigation: CodexForkNavigationService;
  private readonly codexAgentRuns: CodexAgentRunsService;
  private readonly sessionIconResolver: SessionIconResolver;
  private readonly resumeMethodStore: ResumeMethodStore;
  private readonly nativeResumeProbes = new CliResumeProbeScheduler();
  private readonly nativeResumeCapabilityByPanel = new WeakMap<vscode.WebviewPanel, { revision: number; readerRevision: number; identityKey: string; available: boolean }>();
  private resumeDisposed = false;
  private readonly mermaidPreferenceStore: MermaidPreferenceStore;
  private readonly onMissingSession?: MissingSessionHandler;
  private readonly logger?: DebugLogger;
  private readonly autoRefreshConsumerVisibilityEmitter = new vscode.EventEmitter<void>();
  private readonly bookmarkSubscription: vscode.Disposable;
  private readonly annotationSubscription: vscode.Disposable;
  private readonly pinSubscription: vscode.Disposable;
  private readonly resumeMethodSubscription: vscode.Disposable;
  private searchHistoryPeerRefresh: (() => void) | undefined;

  private reusablePanel: vscode.WebviewPanel | null = null;
  private readonly reusablePanels = new Set<vscode.WebviewPanel>();
  private readonly retentionByPanel = new WeakMap<vscode.WebviewPanel, { mode: ChatTabMode; revision: number }>();
  private readonly panelActivityOrder = new WeakMap<vscode.WebviewPanel, number>();
  private panelActivitySequence = 0;
  private readonly retentionCleanupRegistered = new WeakSet<vscode.WebviewPanel>();
  private readonly panelsByKey = new Map<string, vscode.WebviewPanel>();
  private readonly allSessionPanels = new Set<vscode.WebviewPanel>();
  private readonly branchPanels = new Set<vscode.WebviewPanel>();
  private readonly branchPanelRegistration = new WeakSet<vscode.WebviewPanel>();
  private readonly stateByPanel = new WeakMap<vscode.WebviewPanel, ChatPanelState>();
  private readonly bookmarkTargetsByPanel = new WeakMap<vscode.WebviewPanel, Map<string, BookmarkTarget>>();
  private readonly readyByPanel = new WeakMap<vscode.WebviewPanel, boolean>();
  private readonly repeatingMessageFoldKeysByPanel = new WeakSet<vscode.WebviewPanel>();
  private messageFoldShortcutReady = false;
  private readonly imageDataByPanel = new WeakMap<vscode.WebviewPanel, Map<string, SaveableChatImage>>();
  private readonly startupImageRequestsByPanel = new WeakMap<vscode.WebviewPanel, Set<string>>();
  private readonly nativeSourceScopeByPanel = new WeakMap<vscode.WebviewPanel, AntigravitySourceScope>();
  private readonly documentDataByPanel = new WeakMap<vscode.WebviewPanel, Map<string, SaveableChatDocument>>();
  private readonly sentFileTargetsByPanel = new WeakMap<vscode.WebviewPanel, Map<string, string>>();
  private readonly fileHistoryTargetsByPanel = new WeakMap<vscode.WebviewPanel, Map<string, string>>();
  private readonly patchEntryDetailRequestsByPanel = new WeakMap<vscode.WebviewPanel, Set<string>>();
  private readonly branchSnapshotByPanel = new WeakMap<vscode.WebviewPanel, BranchNavigationSnapshot>();
  private readonly branchPresentationSessionKeyByPanel = new WeakMap<vscode.WebviewPanel, string>();
  private readonly branchGenerationByPanel = new WeakMap<vscode.WebviewPanel, number>();
  private readonly branchHistoryGenerationByPanel = new WeakMap<vscode.WebviewPanel, number>();
  private readonly branchSwitchSequenceByPanel = new WeakMap<vscode.WebviewPanel, number>();
  private readonly branchSwitchClaimedSequenceByPanel = new WeakMap<vscode.WebviewPanel, number>();
  private readonly branchCancellationByPanel = new WeakMap<vscode.WebviewPanel, vscode.CancellationTokenSource>();
  private readonly codexAgentRunsSnapshotByPanel = new WeakMap<vscode.WebviewPanel, CodexAgentRunsPanelSnapshot>();
  private readonly codexAgentRunsGenerationByPanel = new WeakMap<vscode.WebviewPanel, number>();
  private readonly agentRunsPagingCapablePanels = new WeakSet<vscode.WebviewPanel>();
  private readonly codexAgentRunNavigationSequenceByPanel = new WeakMap<vscode.WebviewPanel, number>();
  private readonly codexAgentRunNavigationClaimedSequenceByPanel = new WeakMap<vscode.WebviewPanel, number>();
  private readonly codexAgentRunPinSequenceByPanel = new WeakMap<vscode.WebviewPanel, Map<string, number>>();
  private readonly codexAgentRunPinRevisionByPanel = new WeakMap<vscode.WebviewPanel, number>();
  private readonly userMessageIndexesByPanel = new WeakMap<vscode.WebviewPanel, Set<number>>();
  private readonly titleRefreshSequenceByPanel = new WeakMap<vscode.WebviewPanel, number>();
  private readonly panelTitlePresentationByPanel = new WeakMap<vscode.WebviewPanel, string>();
  private readonly placeholderTitlePanels = new WeakSet<vscode.WebviewPanel>();
  private readonly panelIconPresentationByPanel = new WeakMap<vscode.WebviewPanel, string>();
  private readonly sessionModelReuseCapablePanels = new WeakSet<vscode.WebviewPanel>();
  private readonly deliveredSessionModelFingerprintByPanel = new WeakMap<vscode.WebviewPanel, string>();
  private readonly stableViewLayoutCapablePanels = new WeakSet<vscode.WebviewPanel>();
  private readonly stableViewLayoutReadyPanels = new WeakSet<vscode.WebviewPanel>();
  private readonly viewStateRevisionByPanel = new WeakMap<vscode.WebviewPanel, number>();
  private readonly sessionDataRequestSequenceByPanel = new WeakMap<vscode.WebviewPanel, number>();
  private readonly sessionDataTransitionByPanel =
    new WeakMap<vscode.WebviewPanel, ChatSessionDataTransitionReservation>();
  private readonly sessionDataCommitSequenceByPanel = new WeakMap<vscode.WebviewPanel, number>();
  private readonly sessionDataInFlightSequencesByPanel =
    new WeakMap<vscode.WebviewPanel, Set<number>>();
  private readonly deferredAutoRefreshPathByPanel = new WeakMap<vscode.WebviewPanel, string>();
  private readonly liveRunningExpiryByPanel = new WeakMap<vscode.WebviewPanel, LiveRunningExpiry>();
  private readonly liveExpiryRefreshPendingByPanel = new WeakSet<vscode.WebviewPanel>();
  private readonly liveSessionObservationByPath = new Map<string, LiveSessionObservation>();
  private readonly resumeRevisionByPanel = new WeakMap<vscode.WebviewPanel, number>();
  private readonly resumePresentationCheckpointByPanel =
    new WeakMap<vscode.WebviewPanel, ResumePresentationCheckpoint>();
  private readonly resumePresentationDeliverySequenceByPanel = new WeakMap<vscode.WebviewPanel, number>();
  private reusableOpenGeneration = 0;
  private liveObservationRequestSequence = 0;
  private codexAgentRunsLoading = false;
  private readonly initialHistoryReady?: Promise<void>;
  public readonly onDidChangeAutoRefreshConsumerVisibility = this.autoRefreshConsumerVisibilityEmitter.event;

  constructor(
    extensionUri: vscode.Uri,
    historyService: HistoryService,
    annotationStore: SessionAnnotationStore,
    pinStore: PinStore,
    projectAssociationStore: ProjectAssociationStore,
    bookmarkStore: BookmarkStore,
    openPositionStore: ChatOpenPositionStore,
    searchHistoryStore: SearchHistoryStore,
    branchNavigation: ClaudeBranchNavigationService,
    codexForkNavigation: CodexForkNavigationService,
    codexAgentRuns: CodexAgentRunsService,
    sessionIconResolver: SessionIconResolver,
    resumeMethodStore: ResumeMethodStore,
    mermaidPreferenceStore: MermaidPreferenceStore,
    onMissingSession?: MissingSessionHandler,
    logger?: DebugLogger,
    initialHistoryReady?: Promise<void>,
    private readonly nativeBookmarkReader?: ClaudeNativeBookmarkReader,
    private readonly antigravityResumeService?: AntigravityResumeService,
    private readonly isPendingSessionMove?: (fsPath: string) => boolean,
  ) {
    this.extensionUri = extensionUri;
    this.historyService = historyService;
    this.annotationStore = annotationStore;
    this.pinStore = pinStore;
    this.projectAssociationStore = projectAssociationStore;
    this.bookmarkStore = bookmarkStore;
    this.openPositionStore = openPositionStore;
    this.searchHistoryStore = searchHistoryStore;
    this.branchNavigation = branchNavigation;
    this.codexForkNavigation = codexForkNavigation;
    this.codexAgentRuns = codexAgentRuns;
    this.sessionIconResolver = sessionIconResolver;
    this.resumeMethodStore = resumeMethodStore;
    this.mermaidPreferenceStore = mermaidPreferenceStore;
    this.onMissingSession = onMissingSession;
    this.logger = logger;
    this.initialHistoryReady = initialHistoryReady;
    this.bookmarkSubscription = this.bookmarkStore.onDidChange(() => {
      this.refreshBookmarkState();
      this.invalidateClaudeBranchNavigation();
      this.refreshCodexAgentRuns();
    });
    this.annotationSubscription = this.annotationStore.onDidChange(() => {
      this.refreshAnnotationState();
      this.invalidateClaudeBranchNavigation();
      this.refreshCodexAgentRuns();
    });
    this.pinSubscription = this.pinStore.onDidChange(() => {
      this.refreshPinState();
    });
    this.resumeMethodSubscription = this.resumeMethodStore.onDidChange(() => {
      this.refreshResumePresentation();
    });
  }

  public dispose(): void {
    this.resumeDisposed = true; this.nativeResumeProbes.dispose();
    this.nativeBookmarkDisposed = true;
    this.nativeBookmarkGeneration += 1;
    if (this.nativeBookmarkTimer) clearTimeout(this.nativeBookmarkTimer);
    for (const panel of this.getOpenPanels()) {
      this.cancelBranchNavigation(panel);
      this.cancelLiveRunningExpiry(panel);
    }
    this.liveSessionObservationByPath.clear();
    this.bookmarkSubscription.dispose();
    this.annotationSubscription.dispose();
    this.pinSubscription.dispose();
    this.resumeMethodSubscription.dispose();
    this.autoRefreshConsumerVisibilityEmitter.dispose();
  }

  public registerSerializer(subscriptions: vscode.Disposable[]): void {
    subscriptions.push(
      vscode.window.registerWebviewPanelSerializer("codexHistoryViewer.chat", {
        deserializeWebviewPanel: async (panel, rawState) => {
          await this.restoreSerializedPanel(panel, rawState);
        },
      }),
    );
  }

  public registerMessageFoldCommands(subscriptions: vscode.Disposable[]): void {
    const toggleCommand = "codexHistoryViewer.toggleMessageFold";
    const initializeShortcut = "initializeMessageFoldShortcut";
    let reachedHandler = false;
    subscriptions.push(
      vscode.commands.registerCommand(toggleCommand, (argument: unknown) => {
        if (argument === initializeShortcut) {
          reachedHandler = true;
          return;
        }
        if (this.messageFoldShortcutReady) this.postMessageFoldAction("toggle");
      }),
      vscode.commands.registerCommand("codexHistoryViewer.collapseMessage", (context: unknown) => this.postMessageFoldAction("collapse", context)),
      vscode.commands.registerCommand("codexHistoryViewer.expandMessage", (context: unknown) => this.postMessageFoldAction("expand", context)),
    );
    // Activate through the workbench before handling keys, without waiting during extension activation.
    void vscode.commands.executeCommand("runCommands", {
      commands: [{ command: toggleCommand, args: [initializeShortcut] }],
    }).then(() => {
      this.messageFoldShortcutReady = reachedHandler;
      if (!reachedHandler) this.logger?.debug("chat message fold shortcut initialization did not reach the handler");
    }, (error) => {
      this.logger?.debug(`chat message fold shortcut initialization failed: ${sanitizeDebugError(error)}`);
    });
  }

  private postMessageFoldAction(action: "toggle" | "collapse" | "expand", context?: unknown): void {
    let token: string | undefined;
    if (action !== "toggle") {
      if (typeof context !== "object" || context === null ||
          !("webview" in context) || context.webview !== "codexHistoryViewer.chat" ||
          !("chvMessageFoldToken" in context) || typeof context.chvMessageFoldToken !== "string" ||
          !/^[0-9a-f-]{36}$/.test(context.chvMessageFoldToken)) return;
      token = context.chvMessageFoldToken;
    }
    const panel = this.getOpenPanels().find((candidate) => candidate.active && this.readyByPanel.get(candidate));
    if (!panel || (action === "toggle" && this.repeatingMessageFoldKeysByPanel.has(panel))) return;
    void panel.webview.postMessage({ type: "messageFoldAction", action, token });
  }

  public refreshDisplayOptions(): void {
    const displayOptions = getChatDisplayOptions();
    for (const panel of this.getOpenPanels()) {
      if (this.readyByPanel.get(panel)) void panel.webview.postMessage({ type: "chatDisplayOptions", displayOptions });
    }
  }

  public refreshI18n(): void {
    const i18n = this.buildI18n();
    const dateTime = this.buildDateTime();
    const config = getConfig();
    const toolDisplayMode = config.toolDisplayMode;
    const chatPerformanceMode = config.chatPerformanceMode;
    const userLongMessageFolding = config.userLongMessageFolding;
    const assistantLongMessageFolding = config.assistantLongMessageFolding;
    const turnTimelineMode = config.chatTurnTimelineMode;
    const imageSettings = this.buildImageSettings(config);
    const stickyUserPrompt = config.stickyUserPrompt;
    if (turnTimelineMode !== "live") {
      for (const panel of this.getOpenPanels()) this.cancelLiveRunningExpiry(panel);
      this.liveSessionObservationByPath.clear();
    }
    const send = (panel: vscode.WebviewPanel): void => {
      if (this.placeholderTitlePanels.has(panel)) {
        const placeholderTitle = t("chat.initialTitle");
        if (panel.title !== placeholderTitle) panel.title = placeholderTitle;
      }
      if (!this.readyByPanel.get(panel)) return;
      void postLocalizedMessage(panel.webview, "chat", {
        type: "i18n",
        i18n,
        dateTime,
        toolDisplayMode,
        chatPerformanceMode,
        userLongMessageFolding,
        assistantLongMessageFolding,
        turnTimelineMode,
        turnQuotaWindows: config.chatTurnQuotaWindows,
        stickyUserPrompt,
        imageSettings,
        chatOpenPosition: config.chatOpenPosition,
        autoRefreshAvailable: config.autoRefresh.enabled,
        debugLoggingEnabled: this.logger?.isDebugEnabled() ?? false,
        timeGuideEnabled: config.timeGuideEnabled,
      }, { historySource: this.stateByPanel.get(panel)?.historySource });
      // Reuse the cached relation and stable action targets while refreshing UI labels.
      this.publishCodexAgentRuns(panel);
    };

    for (const panel of this.getOpenPanels()) send(panel);
  }

  private refreshBookmarkState(): void {
    const send = (panel: vscode.WebviewPanel): void => {
      if (!this.readyByPanel.get(panel)) return;
      void this.sendBookmarkState(panel);
    };
    for (const panel of this.getOpenPanels()) send(panel);
  }

  public refreshNativeBookmarks(): void {
    if (!this.nativeBookmarkReader || this.nativeBookmarkDisposed) return;
    this.nativeBookmarkGeneration += 1;
    if (this.nativeBookmarkTimer) clearTimeout(this.nativeBookmarkTimer);
    this.nativeBookmarkTimer = undefined;
    if (!this.nativeBookmarksEnabled()) {
      for (const panel of this.getOpenPanels()) {
        const target = this.nativeBookmarkTargetsByPanel.get(panel);
        if (!target) continue;
        target.keys = [];
        target.missingReads = 0;
        target.unavailableReads = 0;
        target.warned = false;
        void postLocalizedMessage(panel.webview, "chat", { type: "nativeBookmarkState", token: target.token, keys: [] });
      }
      return;
    }
    void this.pollNativeBookmarks();
  }

  private nativeBookmarksEnabled(): boolean {
    const config = getConfig();
    return config.claudeNativeBookmarksEnabled === true && config.enableClaudeSource && config.timeGuideEnabled;
  }

  private async pollNativeBookmarks(): Promise<void> {
    if (!this.nativeBookmarkReader || this.nativeBookmarkDisposed || this.nativeBookmarkPolling || !this.nativeBookmarksEnabled()) return;
    const generation = this.nativeBookmarkGeneration;
    this.nativeBookmarkPolling = true;
    try {
      const reads = new Map<string, ReturnType<ClaudeNativeBookmarkReader["read"]>>();
      for (const panel of this.getOpenPanels()) {
        const target = this.nativeBookmarkTargetsByPanel.get(panel);
        if (!target || !this.readyByPanel.get(panel)) continue;
        let pending = reads.get(target.sessionId);
        if (!pending) {
          pending = this.nativeBookmarkReader.read(target.sessionId);
          reads.set(target.sessionId, pending);
        }
        const result = await pending;
        if (generation !== this.nativeBookmarkGeneration || this.nativeBookmarkDisposed ||
          this.nativeBookmarkTargetsByPanel.get(panel) !== target || !this.getOpenPanels().includes(panel)) continue;
        if (result.status === "unavailable") {
          target.missingReads = 0;
          // Atomic replacement and zero-byte placeholders can fail a single observation.
          target.unavailableReads = Math.min(target.unavailableReads + 1, 3);
          if (target.unavailableReads === 3 && !target.warned) {
            target.warned = true;
            void vscode.window.showWarningMessage(t("chat.nativeBookmarks.unavailable"));
          }
          continue;
        }
        target.unavailableReads = 0;
        target.warned = false;
        // Native writes can replace the file atomically; confirm absence on a later poll.
        if (result.status === "missing" && ++target.missingReads < 2) continue;
        if (result.status === "ok") target.missingReads = 0;
        const keys = result.status === "ok"
          ? [...new Set(result.uuids.map((uuid) => target.keysByUuid.get(uuid)).filter((key): key is string => !!key))].sort()
          : [];
        if (JSON.stringify(keys) === JSON.stringify(target.keys)) continue;
        target.keys = keys;
        await postLocalizedMessage(panel.webview, "chat", { type: "nativeBookmarkState", token: target.token, keys });
      }
    } catch {
      this.logger?.debug("Claude native bookmark refresh failed");
    } finally {
      this.nativeBookmarkPolling = false;
      if (!this.nativeBookmarkDisposed && this.nativeBookmarksEnabled() &&
        this.getOpenPanels().some((panel) => this.nativeBookmarkTargetsByPanel.has(panel))) {
        this.nativeBookmarkTimer = setTimeout(() => {
          this.nativeBookmarkTimer = undefined;
          void this.pollNativeBookmarks();
        }, generation === this.nativeBookmarkGeneration ? 2000 : 0);
        this.nativeBookmarkTimer.unref();
      }
    }
  }

  private registerNativeBookmarkTargets(
    model: ChatSessionModel,
    panel: vscode.WebviewPanel,
    claudeSessionsRoot: string,
  ): NativeBookmarkPanelState | undefined {
    if (!this.nativeBookmarkReader) return undefined;
    const previous = this.nativeBookmarkTargetsByPanel.get(panel);
    this.nativeBookmarkTargetsByPanel.delete(panel);
    const sessionId = model.meta.id;
    if (model.meta.historySource !== "claude" || !isClaudeBookmarkSessionId(sessionId) ||
      !path.isAbsolute(model.fsPath) || !path.isAbsolute(claudeSessionsRoot) ||
      path.basename(model.fsPath).toLowerCase() !== `${sessionId}.jsonl`.toLowerCase()) return undefined;
    // Match discovery's main-session layout; ancestor and project names do not identify child sessions.
    const relativeParts = path.relative(claudeSessionsRoot, model.fsPath).split(path.sep);
    if (relativeParts.length !== 2 || !relativeParts.every(isClaudePathPart)) return undefined;
    const keysByUuid = new Map<string, string>();
    const ambiguous = new Set<string>();
    const buildTarget = createTimelineBookmarkTargetBuilder(model.fsPath, normalizeCacheKey(model.fsPath), model.items);
    model.items.forEach((item) => {
      const target = buildTarget(item);
      if ((item.type !== "claudeProgress" && (item.type !== "message" || item.role !== "assistant")) || !item.claudeMessageUuid) return;
      const uuid = item.claudeMessageUuid;
      if (keysByUuid.has(uuid)) ambiguous.add(uuid);
      if (target) keysByUuid.set(uuid, target.key);
    });
    for (const uuid of ambiguous) keysByUuid.delete(uuid);
    if (keysByUuid.size === 0) return undefined;
    const validKeys = new Set(keysByUuid.values());
    const keys = this.nativeBookmarksEnabled() && previous?.fsPath === model.fsPath
      ? previous.keys.filter((key) => validKeys.has(key)) : [];
    const target: NativeBookmarkPanelState = {
      token: ++this.nativeBookmarkToken, sessionId, fsPath: model.fsPath, keysByUuid, keys,
      missingReads: 0, warned: previous?.fsPath === model.fsPath && previous.warned,
      unavailableReads: previous?.fsPath === model.fsPath ? previous.unavailableReads : 0,
    };
    this.nativeBookmarkTargetsByPanel.set(panel, target);
    return target;
  }

  private async sendBookmarkState(panel: vscode.WebviewPanel): Promise<void> {
    const targets = this.bookmarkTargetsByPanel.get(panel);
    if (!targets || targets.size === 0) {
      await postLocalizedMessage(panel.webview, "chat", { type: "bookmarkState", keys: [] });
      return;
    }
    const keys = Array.from(this.bookmarkStore.getKeysForTargets(Array.from(targets.values())).values());
    await postLocalizedMessage(panel.webview, "chat", { type: "bookmarkState", keys });
  }

  private refreshAnnotationState(): void {
    const deliveries: Array<Promise<boolean>> = [];
    for (const panel of this.getOpenPanels()) {
      if (!this.readyByPanel.get(panel)) continue;
      deliveries.push(this.sendAnnotationState(panel));
    }
    if (deliveries.length === 0) return;
    void Promise.all(deliveries).then((results) => {
      if (results.some((delivered) => !delivered)) {
        void vscode.window.showWarningMessage(t("chat.annotationRefreshFailed"));
      }
    });
  }

  private async sendAnnotationState(panel: vscode.WebviewPanel): Promise<boolean> {
    const state = this.stateByPanel.get(panel);
    const revision = state?.sessionInfoRevision;
    if (!state || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision <= 0) return true;
    try {
      const annotation = this.annotationStore.get(state.fsPath);
      const delivered = await postLocalizedMessage(panel.webview, "chat", {
        type: "annotationState",
        revision,
        annotation: {
          tags: annotation?.tags ? [...annotation.tags] : [],
          note: annotation?.note ?? "",
        },
      });
      if (
        !delivered &&
        this.readyByPanel.get(panel) &&
        this.stateByPanel.get(panel) === state
      ) {
        this.logger?.debug("chat annotation state delivery failed");
        return false;
      }
      return true;
    } catch {
      if (this.readyByPanel.get(panel) && this.stateByPanel.get(panel) === state) {
        this.logger?.debug("chat annotation state delivery failed");
        return false;
      }
      return true;
    }
  }

  public refreshPanels(): void {
    const refresh = (panel: vscode.WebviewPanel): void => {
      if (!this.readyByPanel.get(panel)) return;
      void this.sendSessionData(panel, { fromSettingsChange: true });
    };

    for (const panel of this.getOpenPanels()) refresh(panel);
  }

  public finishStartupSelectionReads(): void {
    for (const panel of this.getOpenPanels()) this.finishStartupSelectionRead(panel);
  }

  private finishStartupSelectionRead(panel: vscode.WebviewPanel): void {
    const state = this.stateByPanel.get(panel);
    const deferredImages = this.startupImageRequestsByPanel?.get(panel);
    if (!state || (!state.startupSelection && !deferredImages) || state.startupSelection?.isCurrent) return;
    const sequence = this.sessionDataRequestSequenceByPanel.get(panel);
    const scope = this.nativeSourceScopeByPanel.get(panel);
    if (!scope || (sequence !== undefined && this.sessionDataInFlightSequencesByPanel.get(panel)?.has(sequence)) ||
        this.historyService.getStartupPreview()) return;
    if (!isAntigravitySourceScopeCurrent(scope, getConfig(), this.historyService.getIndex())) {
      this.revokeNativePanelCapabilities(panel);
      void postLocalizedMessage(panel.webview, "chat", { type: "nativeSourceUnavailable", i18n: this.buildI18n() });
      return;
    }
    state.startupSelection = undefined;
    this.startupImageRequestsByPanel.delete(panel);
    // The body reader already collected these bytes for this panel and identity.
    for (const imageId of deferredImages ?? []) this.sendImageDataToPanel(panel, { imageId, fsPath: state.fsPath });
  }

  public refreshResumePresentation(): void {
    for (const panel of this.getOpenPanels()) {
      if (!this.readyByPanel.get(panel)) continue;
      const revision = this.advanceResumeRevision(panel);
      void postLocalizedMessage(panel.webview, "chat", {
        type: "resumePresentation",
        snapshot: this.buildCliResumeSnapshot(panel, revision),
      });
      void this.refreshAntigravityResumeCapability(panel, revision);
    }
  }

  private refreshMermaidPreferences(preferences: MermaidPreferences = this.mermaidPreferenceStore.get()): void {
    for (const panel of this.getOpenPanels()) {
      if (!this.readyByPanel.get(panel)) continue;
      void postLocalizedMessage(panel.webview, "chat", { type: "mermaidPreferences", preferences });
    }
  }

  private async updateMermaidThemePreference(
    panel: vscode.WebviewPanel,
    msg: unknown,
    sequence: number | undefined,
  ): Promise<void> {
    const value = parseMermaidThemePreference(
      msg && typeof msg === "object" && !Array.isArray(msg)
        ? (msg as { value?: unknown }).value
        : undefined,
    );
    if (!value || sequence === undefined) {
      await postLocalizedMessage(panel.webview, "chat", {
        type: "mermaidPreferences",
        preferences: this.mermaidPreferenceStore.get(),
      });
      return;
    }

    try {
      const changed = await this.mermaidPreferenceStore.updateThemePreference(value, sequence);
      if (changed) this.refreshMermaidPreferences();
    } catch (error) {
      this.logger?.debug(`mermaid.preference theme save failed error=${sanitizeDebugError(error)}`);
      await postLocalizedMessage(panel.webview, "chat", {
        type: "mermaidPreferences",
        preferences: this.mermaidPreferenceStore.get(),
      });
      void vscode.window.showErrorMessage(t("chat.mermaid.preferenceSaveFailed"));
    }
  }

  private async updateMermaidSaveFormat(
    panel: vscode.WebviewPanel,
    msg: unknown,
    sequence: number | undefined,
  ): Promise<void> {
    const value = parseMermaidSaveFormatPreference(
      msg && typeof msg === "object" && !Array.isArray(msg)
        ? (msg as { value?: unknown }).value
        : undefined,
    );
    if (!value || sequence === undefined) {
      await postLocalizedMessage(panel.webview, "chat", {
        type: "mermaidPreferences",
        preferences: this.mermaidPreferenceStore.get(),
      });
      return;
    }

    try {
      const changed = await this.mermaidPreferenceStore.updateSaveFormat(value, sequence);
      if (changed) this.refreshMermaidPreferences();
    } catch (error) {
      this.logger?.debug(`mermaid.preference save format failed error=${sanitizeDebugError(error)}`);
      await postLocalizedMessage(panel.webview, "chat", {
        type: "mermaidPreferences",
        preferences: this.mermaidPreferenceStore.get(),
      });
      void vscode.window.showErrorMessage(t("chat.mermaid.preferenceSaveFailed"));
    }
  }

  private getResumeRevision(panel: vscode.WebviewPanel): number {
    return this.resumeRevisionByPanel.get(panel) ?? 0;
  }

  private advanceResumeRevision(panel: vscode.WebviewPanel): number {
    const revision = this.getResumeRevision(panel) + 1;
    this.resumeRevisionByPanel.set(panel, revision);
    return revision;
  }

  private invalidateResumePresentation(
    panel: vscode.WebviewPanel,
    options: { sessionDataPending?: boolean; preserveSnapshot?: boolean } = {},
  ): number {
    const revision = this.advanceResumeRevision(panel);
    if (this.readyByPanel.get(panel)) {
      void postLocalizedMessage(panel.webview, "chat", {
        type: "resumePresentationInvalidated",
        revision,
        sessionDataPending: options.sessionDataPending === true,
        ...(options.preserveSnapshot === true ? { preserveSnapshot: true } : {}),
      });
    }
    return revision;
  }

  private rememberDeliveredResumePresentation(
    panel: vscode.WebviewPanel,
    state: ChatPanelState,
    model: ChatSessionModel,
    summary: SessionSummary | undefined,
    deliverySequence: number,
  ): void {
    const previousSequence = this.resumePresentationDeliverySequenceByPanel.get(panel) ?? 0;
    if (deliverySequence < previousSequence) return;
    // Keep the newest delivery as a tombstone even when its identity cannot be checkpointed.
    this.resumePresentationDeliverySequenceByPanel.set(panel, deliverySequence);
    const source = model.meta?.historySource;
    const location = model.sessionLocation;
    const modelSessionId = typeof model.meta?.id === "string" ? model.meta.id : undefined;
    const summarySessionId = typeof summary?.meta.id === "string" ? summary.meta.id : undefined;
    if (
      !summary ||
      (source !== "codex" && source !== "claude") ||
      state.historySource !== source ||
      normalizeCacheKey(summary.fsPath) !== normalizeCacheKey(state.fsPath) ||
      summary.source !== source ||
      modelSessionId !== summarySessionId ||
      !location ||
      location.archiveState !== summary.storage.archiveState ||
      location.rootKind !== summary.storage.rootKind
    ) {
      this.resumePresentationCheckpointByPanel.delete(panel);
      return;
    }
    this.resumePresentationCheckpointByPanel.set(panel, {
      sessionPathKey: normalizeCacheKey(state.fsPath),
      source,
      identityKey: summary.identityKey,
      archiveState: summary.storage.archiveState,
      rootKind: summary.storage.rootKind,
    });
  }

  private canRecoverResumePresentation(
    panel: vscode.WebviewPanel,
    request: ChatSessionDataRequest,
    options: ChatSessionDataOptions | undefined,
  ): boolean {
    if (!this.readyByPanel.get(panel)) return false;
    if (this.sessionDataRequestSequenceByPanel.get(panel) !== request.sequence) return false;
    const transitionReservation = this.sessionDataTransitionByPanel.get(panel);
    if (
      request.transition
        ? transitionReservation?.sequence !== request.sequence
        : transitionReservation !== undefined
    ) {
      return false;
    }
    if (options?.isRequestCurrent && !options.isRequestCurrent()) return false;

    const state = this.stateByPanel.get(panel);
    return Boolean(state && this.matchesDeliveredResumePresentation(panel, state));
  }

  private matchesDeliveredResumePresentation(
    panel: vscode.WebviewPanel,
    state: ChatPanelState,
  ): boolean {
    const checkpoint = this.resumePresentationCheckpointByPanel.get(panel);
    if (
      !checkpoint ||
      normalizeCacheKey(state.fsPath) !== checkpoint.sessionPathKey ||
      state.historySource !== checkpoint.source
    ) {
      return false;
    }
    const session = this.findPanelSessionByFsPath(state.fsPath);
    return Boolean(
      session &&
      session.source === checkpoint.source &&
      session.identityKey === checkpoint.identityKey &&
      session.storage.archiveState === checkpoint.archiveState &&
      session.storage.rootKind === checkpoint.rootKind
    );
  }

  public refreshProjectAssociations(): void {
    const refresh = (panel: vscode.WebviewPanel): void => {
      if (!this.readyByPanel.get(panel)) return;
      void this.sendSessionData(panel, { preserveUiState: true });
    };

    for (const panel of this.getOpenPanels()) refresh(panel);
  }

  public refreshTitles(): void {
    const update = (panel: vscode.WebviewPanel): void => {
      this.nextTitleRefreshSequence(panel);
      const state = this.stateByPanel.get(panel);
      if (!state) return;
      const session = this.findPanelSessionByFsPath(state.fsPath);
      if (!session) return;
      this.applyPanelPresentation(panel, session, state.kind);
    };

    for (const panel of this.getOpenPanels()) update(panel);
  }

  public hasOpenAutoRefreshConsumer(): boolean {
    for (const panel of this.getOpenPanels()) {
      const state = this.stateByPanel.get(panel);
      if (!state || state.autoRefreshMode === "off") continue;
      return true;
    }
    return false;
  }

  public getAutoRefreshSessionFsPaths(): string[] {
    const paths = new Map<string, string>();
    for (const panel of this.getOpenPanels()) {
      const state = this.stateByPanel.get(panel);
      if (!state || state.autoRefreshMode === "off") continue;
      paths.set(normalizeCacheKey(state.fsPath), state.fsPath);
    }
    return Array.from(paths.values());
  }

  public refreshAutoRefreshPanels(changedFsPaths: readonly string[]): void {
    if (changedFsPaths.length === 0) return;
    const changedKeys = new Set(changedFsPaths.map((fsPath) => normalizeCacheKey(fsPath)));
    for (const panel of this.getOpenPanels()) {
      const state = this.stateByPanel.get(panel);
      if (!state || state.autoRefreshMode === "off") continue;
      if (!changedKeys.has(normalizeCacheKey(state.fsPath))) continue;

      this.requestAutoRefresh(panel, state.autoRefreshMode);
    }
  }

  public flushPendingAutoRefreshPanels(): void {
    if (!canAutoRefreshInWindow()) return;
    // Retained hidden tabs can also have pending updates.
    for (const panel of this.getOpenPanels()) {
      const state = this.stateByPanel.get(panel);
      if (
        !state?.pendingAutoRefresh ||
        state.autoRefreshMode === "off" ||
        !this.readyByPanel.get(panel)
      ) {
        continue;
      }
      this.requestAutoRefresh(panel, state.autoRefreshMode);
    }
  }

  public closeSessionsByFsPath(fsPaths: readonly string[]): void {
    const keys = new Set(fsPaths.map((fsPath) => normalizeCacheKey(fsPath)));
    if (keys.size === 0) return;

    for (const panel of this.getOpenPanels()) {
      const state = this.stateByPanel.get(panel);
      if (!state || !keys.has(normalizeCacheKey(state.fsPath))) continue;
      this.disposePanel(panel);
    }
  }

  public async closeMissingPanels(): Promise<void> {
    for (const panel of this.getOpenPanels()) {
      const state = this.stateByPanel.get(panel);
      if (!state) continue;
      if (await this.ensureSessionFileAvailable(state.fsPath)) continue;
      if (this.stateByPanel.get(panel) !== state) continue;
      await this.handleMissingSession(panel, state.fsPath, { showMessage: false, notify: false });
    }
  }

  public async openSession(
    session: SessionSummary,
    options: SessionPanelOpenOptions & { kind: ChatPanelKind },
  ): Promise<void> {
    const reusableOpenGeneration = options.kind === "reusable"
      ? ++this.reusableOpenGeneration
      : undefined;
    const isRequestCurrent = (): boolean =>
      (reusableOpenGeneration === undefined || this.reusableOpenGeneration === reusableOpenGeneration) &&
      (!options.isRequestCurrent || options.isRequestCurrent());
    const sessionFileAvailable = await this.ensureSessionFileAvailable(session.fsPath);
    if (!isRequestCurrent()) return;
    if (!sessionFileAvailable) {
      await this.handleMissingSession(null, session.fsPath);
      return;
    }

    const key = normalizeCacheKey(session.fsPath);
    const panel = options.kind === "reusable"
      ? this.getOrCreateReusablePanel()
      : options.kind === "branch"
        ? this.createBranchPanel()
        : this.getOrCreatePanelForKey(key);
    this.commitSessionPanel(panel, session, options);

    // If the webview is already ready, update immediately on selection changes.
    if (this.readyByPanel.get(panel)) {
      await this.sendSessionData(panel, {
        isRequestCurrent,
        supersedeTransition: true,
      });
    }
  }

  public async openSessionPreferExisting(
    session: SessionSummary,
    options: SessionPanelOpenOptions & {
      fallbackKind: "reusable" | "session" | "newTemporary";
      promoteReusable?: boolean;
      isRevealCurrent?: () => boolean;
    },
  ): Promise<void> {
    const reusableOpenGeneration = options.fallbackKind === "reusable"
      ? ++this.reusableOpenGeneration
      : undefined;
    const isRequestCurrent = (): boolean =>
      (reusableOpenGeneration === undefined || this.reusableOpenGeneration === reusableOpenGeneration) &&
      (!options.isRequestCurrent || options.isRequestCurrent());
    const access = options.codexThreadAccess;
    const canReveal = () => isRequestCurrent() && (options.isRevealCurrent?.() ?? true) && (access?.isCurrent() ?? true);
    if (!canReveal()) return;

    const sessionFileAvailable = await this.ensureSessionFileAvailable(session.fsPath);
    if (!canReveal()) return;
    if (access) {
      const verified = await access.verify();
      if (!canReveal()) return;
      if (!verified) {
        void vscode.window.showInformationMessage(t("chat.codexThread.unavailable"));
        return;
      }
    }
    if (options.startupSelection && (!sessionFileAvailable || !options.startupSelection())) {
      void vscode.window.showInformationMessage(t("app.openSessionFailed"));
      return;
    }
    if (!sessionFileAvailable) {
      const matching = this.findExistingSessionPanel(session.fsPath);
      const matchingState = matching ? this.stateByPanel.get(matching.panel) : undefined;
      const matchingPanel =
        matching && matchingState && normalizeCacheKey(matchingState.fsPath) === normalizeCacheKey(session.fsPath)
          ? matching.panel
          : null;
      await this.handleMissingSession(matchingPanel, session.fsPath);
      return;
    }

    const key = normalizeCacheKey(session.fsPath);
    const existing = this.findExistingSessionPanel(session.fsPath);
    let panel: vscode.WebviewPanel;
    let kind: ChatPanelKind;

    if (existing) {
      const state = this.stateByPanel.get(existing.panel);
      if (
        !state ||
        state.kind !== existing.kind ||
        normalizeCacheKey(state.fsPath) !== key
      ) {
        return;
      }
      panel = existing.panel;
      kind = existing.kind;
      if (kind === "reusable" && options.fallbackKind === "session") {
        if (options.promoteReusable === true) {
          this.promoteReusablePanelToSession(panel, state.fsPath);
          kind = "session";
        } else {
          this.reusableOpenGeneration += 1;
        }
      }
    } else if (options.fallbackKind === "newTemporary") {
      // Agent Runs preserves every existing temporary tab, including the caller.
      panel = this.createPanel({ kind: "reusable" });
      this.registerReusablePanel(panel);
      kind = "reusable";
    } else if (options.fallbackKind === "reusable") {
      this.selectReusablePanel();
      if (this.reusablePanel) {
        const reusableState = this.stateByPanel.get(this.reusablePanel);
        if (!reusableState || this.getTabMode(this.reusablePanel) !== "temporary") return;
        panel = this.reusablePanel;
      } else {
        panel = this.getOrCreateReusablePanel();
      }
      kind = "reusable";
    } else {
      panel = this.getOrCreatePanelForKey(key);
      const registeredState = this.stateByPanel.get(panel);
      if (
        registeredState &&
        (registeredState.kind !== "session" || normalizeCacheKey(registeredState.fsPath) !== key)
      ) {
        return;
      }
      kind = "session";
    }

    this.commitSessionPanel(panel, session, { ...options, kind }, options.startupSelection
      ? () => reusableOpenGeneration === undefined || this.reusableOpenGeneration === reusableOpenGeneration
      : undefined);
    if (this.readyByPanel.get(panel)) {
      await this.sendSessionData(panel, {
        isRequestCurrent,
        supersedeTransition: true,
      });
    }
  }

  public async openSessionByFsPath(
    fsPath: string,
    options: {
      kind: ChatPanelKind;
      revealMessageIndex?: number;
      revealTarget?: FileChangeHistoryRevealTarget;
      pageSearchSeed?: SessionPageSearchSeed;
    },
  ): Promise<void> {
    const session = this.historyService.findByFsPath(fsPath);
    if (!session) {
      void vscode.window.showErrorMessage(t("app.openSessionFailed"));
      return;
    }
    await this.openSession(session, options);
  }

  public refreshSearchHistoryCandidates(): void {
    for (const panel of this.getOpenPanels()) {
      if (!this.readyByPanel.get(panel)) continue;
      const state = this.stateByPanel.get(panel);
      const candidates = this.getSearchHistoryCandidates(this.resolveSearchHistoryProjectKey(state?.sessionCwd));
      void postLocalizedMessage(panel.webview, "chat", { type: "searchHistoryCandidates", candidates });
    }
  }

  public setSearchHistoryPeerRefresh(callback: (() => void) | undefined): void {
    this.searchHistoryPeerRefresh = callback;
  }

  private refreshAllSearchHistoryCandidates(): void {
    this.refreshSearchHistoryCandidates();
    this.searchHistoryPeerRefresh?.();
  }

  private getOrCreateReusablePanel(): vscode.WebviewPanel {
    this.selectReusablePanel();
    if (this.reusablePanel) return this.reusablePanel;
    const panel = this.createPanel({ kind: "reusable" });
    this.registerReusablePanel(panel);
    return panel;
  }

  private getOrCreatePanelForKey(key: string): vscode.WebviewPanel {
    const existing = this.panelsByKey.get(key);
    if (existing) return existing;
    const panel = this.createPanel({ kind: "session" });
    this.registerSessionPanel(key, panel);
    return panel;
  }

  private createBranchPanel(): vscode.WebviewPanel {
    const panel = this.createPanel({ kind: "branch" });
    this.registerBranchPanel(panel);
    return panel;
  }

  private findExistingSessionPanel(fsPath: string): ExistingChatPanel | null {
    const key = normalizeCacheKey(fsPath);
    const registered = this.panelsByKey.get(key);
    const registeredState = registered ? this.stateByPanel.get(registered) : undefined;
    if (registered && (!registeredState || registeredState.kind !== "session" || normalizeCacheKey(registeredState.fsPath) !== key)) {
      // Let the caller reject an inconsistent registration instead of opening a second panel.
      return { panel: registered, kind: "session" };
    }
    const panels = this.getOpenPanels().filter(panel => {
      const state = this.stateByPanel.get(panel);
      return state && normalizeCacheKey(state.fsPath) === key;
    });
    panels.sort((left, right) =>
      Number(this.getTabMode(right) === "dedicated") - Number(this.getTabMode(left) === "dedicated") ||
      (this.panelActivityOrder.get(right) ?? 0) - (this.panelActivityOrder.get(left) ?? 0));
    const panel = panels[0];
    return panel ? { panel, kind: this.stateByPanel.get(panel)!.kind } : null;
  }

  private commitSessionPanel(
    panel: vscode.WebviewPanel,
    session: SessionSummary,
    options: SessionPanelOpenOptions & { kind: ChatPanelKind },
    startupSelectionCurrent?: () => boolean,
  ): void {
    const key = normalizeCacheKey(session.fsPath);
    const prevState = this.stateByPanel.get(panel);
    const isSameSession = !!prevState && normalizeCacheKey(prevState.fsPath) === key;
    if (!isSameSession) {
      this.clearSessionBoundPanelData(panel);
    }

    const nextState: ChatPanelState = {
      fsPath: session.fsPath,
      ...(options.startupSelection ? { startupSelection: { session, isCurrent: startupSelectionCurrent, isDisplayed: options.startupSelection } } : {}),
      codexThreadFileOpener: options.codexThreadAccess?.openFile ?? (isSameSession && prevState.codexThreadFileOpener
        ? createCodexThreadFileOpener(() => this.historyService.getIndex(), getConfig) : undefined),
      pendingCodexThreadOpen: options.codexThreadAccess ? { access: options.codexThreadAccess, isSourceCurrent: options.isRequestCurrent } : undefined,
      historySource: session.source,
      revealMessageIndex: options.revealMessageIndex,
      revealTarget: options.revealTarget,
      pageSearchSeed: sanitizePageSearchSeed(options.pageSearchSeed),
      navigationDelivery: { explicit: true, delivered: false },
      sessionCwd: isSameSession ? prevState?.sessionCwd : undefined,
      sessionDisplayCwd: isSameSession ? prevState?.sessionDisplayCwd : undefined,
      kind: options.kind,
      autoRefreshMode: isSameSession ? prevState.autoRefreshMode : DEFAULT_CHAT_WEBVIEW_AUTO_REFRESH_MODE,
      detailMode: isSameSession ? prevState.detailMode : undefined,
      pathMode: isSameSession ? prevState.pathMode : undefined,
      pathModeEnabled: isSameSession ? prevState.pathModeEnabled : undefined,
      pendingAutoRefresh: false,
    };
    if (prevState?.kind === "branch" && options.kind !== "branch") this.branchPanels.delete(panel);
    this.stateByPanel.set(panel, nextState);
    const retention = this.retentionByPanel.get(panel);
    this.retentionByPanel.set(panel, { mode: retention?.mode ?? (options.kind === "reusable" ? "temporary" : "dedicated"), revision: (retention?.revision ?? 0) + 1 });
    this.pruneLiveSessionObservations();
    this.applyPanelPresentation(panel, session, nextState.kind);
    panel.reveal(
      options.viewColumn ?? panel.viewColumn,
      options.preserveFocus ?? options.kind === "reusable",
    );
    this.notifyAutoRefreshConsumerVisibilityChanged();
  }

  private registerBranchPanel(panel: vscode.WebviewPanel): void {
    this.branchPanels.add(panel);
    if (!this.retentionByPanel.has(panel)) this.retentionByPanel.set(panel, { mode: "dedicated", revision: 0 });
    this.registerRetentionCleanup(panel);
    if (this.branchPanelRegistration.has(panel)) return;
    this.branchPanelRegistration.add(panel);
    panel.onDidDispose(() => {
      this.branchPanels.delete(panel);
      this.cancelBranchNavigation(panel);
      this.clearSessionBoundPanelData(panel);
    });
  }

  private transitionPanelToBranch(panel: vscode.WebviewPanel, previousFsPath?: string): void {
    // Existing retention survives a branch move; the route registry has a separate lifetime.
    this.reusableOpenGeneration += 1;
    if (previousFsPath) {
      const key = normalizeCacheKey(previousFsPath);
      if (this.panelsByKey.get(key) === panel) this.panelsByKey.delete(key);
    }
    this.allSessionPanels.delete(panel);
    this.registerBranchPanel(panel);
  }

  private clearSessionBoundPanelData(panel: vscode.WebviewPanel): void {
    this.deferredAutoRefreshPathByPanel.delete(panel);
    this.cancelLiveRunningExpiry(panel);
    this.liveExpiryRefreshPendingByPanel.delete(panel);
    this.imageDataByPanel.delete(panel);
    this.startupImageRequestsByPanel?.delete(panel);
    this.nativeSourceScopeByPanel.delete(panel);
    this.documentDataByPanel.delete(panel);
    this.sentFileTargetsByPanel.delete(panel);
    this.fileHistoryTargetsByPanel.delete(panel);
    this.patchEntryDetailRequestsByPanel.delete(panel);
    this.bookmarkTargetsByPanel.delete(panel);
    this.nativeBookmarkTargetsByPanel?.delete(panel);
    this.userMessageIndexesByPanel.delete(panel);
    this.branchSnapshotByPanel.delete(panel);
    this.branchPresentationSessionKeyByPanel.delete(panel);
    this.branchHistoryGenerationByPanel.delete(panel);
    this.deliveredSessionModelFingerprintByPanel.delete(panel);
    this.nextCodexAgentRunsGeneration(panel);
    this.codexAgentRunsSnapshotByPanel.delete(panel);
    this.codexAgentRunPinSequenceByPanel.delete(panel);
    this.codexAgentRunPinRevisionByPanel.delete(panel);
  }

  private promoteReusablePanelToSession(panel: vscode.WebviewPanel, _fsPath: string): void {
    this.setTabMode(panel, "dedicated");
  }

  private getTabMode(panel: vscode.WebviewPanel): ChatTabMode {
    return this.retentionByPanel.get(panel)?.mode ?? (this.stateByPanel.get(panel)?.kind === "reusable" ? "temporary" : "dedicated");
  }

  private selectReusablePanel(): void {
    const previous = this.reusablePanel;
    const candidates = Array.from(this.reusablePanels);
    // Preserve compatibility with panels registered before the multi-preview registry existed.
    if (previous && !candidates.includes(previous)) candidates.push(previous);
    candidates.sort((left, right) => (this.panelActivityOrder.get(right) ?? 0) - (this.panelActivityOrder.get(left) ?? 0));
    this.reusablePanel = candidates.find(panel => this.getTabMode(panel) === "temporary") ?? null;
  }

  private markPanelActive(panel: vscode.WebviewPanel): void {
    if (!panel.active) return;
    this.panelActivityOrder.set(panel, ++this.panelActivitySequence);
    const previous = this.reusablePanel;
    this.selectReusablePanel();
    if (previous !== this.reusablePanel) this.reusableOpenGeneration += 1;
  }

  private registerRetentionCleanup(panel: vscode.WebviewPanel): void {
    if (this.retentionCleanupRegistered.has(panel)) return;
    this.retentionCleanupRegistered.add(panel);
    panel.onDidDispose(() => {
      this.reusablePanels.delete(panel);
      this.retentionByPanel.delete(panel);
      this.panelActivityOrder.delete(panel);
      this.removeSessionPanelRegistrations(panel);
      if (this.reusablePanel === panel) { this.reusablePanel = null; this.reusableOpenGeneration += 1; }
      this.selectReusablePanel();
    });
  }

  private setTabMode(panel: vscode.WebviewPanel, mode: ChatTabMode): void {
    const state = this.stateByPanel.get(panel);
    if (!state) return;
    if (this.getTabMode(panel) === mode) { this.publishTabMode(panel); return; }
    const retention = this.retentionByPanel.get(panel);
    this.retentionByPanel.set(panel, { mode, revision: (retention?.revision ?? 0) + 1 });
    this.reusableOpenGeneration += 1;
    this.removeSessionPanelRegistrations(panel);
    this.reusablePanels.delete(panel);
    if (this.reusablePanel === panel) this.reusablePanel = null;
    if (state.kind !== "branch") state.kind = mode === "temporary" ? "reusable" : "session";
    if (mode === "temporary") this.registerReusablePanel(panel);
    else if (state.kind !== "branch") this.registerSessionPanel(normalizeCacheKey(state.fsPath), panel);
    this.markPanelActive(panel);
    this.selectReusablePanel();
    const session = this.findPanelSessionByFsPath(state.fsPath);
    if (session) this.applyPanelPresentation(panel, session, state.kind);
    this.publishTabMode(panel);
  }

  private buildTabModeState(panel: vscode.WebviewPanel): { mode: ChatTabMode; revision: number; fsPath?: string; kind?: ChatPanelKind } {
    const state = this.stateByPanel.get(panel);
    return { mode: this.getTabMode(panel), revision: this.retentionByPanel.get(panel)?.revision ?? 0, fsPath: state?.fsPath, kind: state?.kind };
  }

  private publishTabMode(panel: vscode.WebviewPanel): void {
    try {
      void Promise.resolve(postLocalizedMessage(panel.webview, "chat", { type: "tabModeState", ...this.buildTabModeState(panel) })).catch(() => {
        this.logger?.debug("chat.tabMode delivery failed");
      });
    } catch {
      this.logger?.debug("chat.tabMode delivery failed");
    }
  }

  private createPanel(params: { kind: ChatPanelKind }): vscode.WebviewPanel {
    const panel = vscode.window.createWebviewPanel(
      "codexHistoryViewer.chat",
      t("chat.initialTitle"),
      { viewColumn: vscode.ViewColumn.Active, preserveFocus: params.kind === "reusable" },
      this.buildWebviewPanelOptions(),
    );

    this.initializePanel(panel);
    this.placeholderTitlePanels.add(panel);
    return panel;
  }

  private buildWebviewOptions(): vscode.WebviewOptions {
    return {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, "media"),
        vscode.Uri.joinPath(this.extensionUri, "node_modules", "markdown-it", "dist"),
      ],
    };
  }

  private buildWebviewPanelOptions(): vscode.WebviewOptions & vscode.WebviewPanelOptions {
    return {
      ...this.buildWebviewOptions(),
      retainContextWhenHidden: true,
    };
  }

  private initializePanel(panel: vscode.WebviewPanel): void {
    panel.webview.options = this.buildWebviewOptions();
    panel.webview.html = this.buildHtml(panel.webview);
    this.readyByPanel.set(panel, false);

    panel.webview.onDidReceiveMessage((msg) => {
      void this.handleMessage(panel, msg).catch((error) => {
        this.logger?.debug(`chat.message failed error=${sanitizeDebugError(error)}`);
      });
    });
    panel.onDidChangeViewState(() => {
      if (!panel.active) this.repeatingMessageFoldKeysByPanel.delete(panel);
      this.markPanelActive(panel);
      this.publishViewState(panel);
      const state = this.stateByPanel.get(panel);
      if (
        !this.stableViewLayoutCapablePanels.has(panel) &&
        canAutoRefreshInWindow() &&
        panel.visible &&
        state?.pendingAutoRefresh &&
        state.autoRefreshMode !== "off" &&
        this.readyByPanel.get(panel)
      ) {
        this.requestAutoRefresh(panel, state.autoRefreshMode);
      }
      this.notifyAutoRefreshConsumerVisibilityChanged();
    });
    panel.onDidDispose(() => {
      this.cancelBranchNavigation(panel);
      this.stateByPanel.delete(panel);
      this.readyByPanel.delete(panel);
      this.branchSnapshotByPanel.delete(panel);
      this.branchPresentationSessionKeyByPanel.delete(panel);
      this.branchGenerationByPanel.delete(panel);
      this.branchHistoryGenerationByPanel.delete(panel);
      this.cancelPagedAgentRunsDelivery(panel);
      this.codexAgentRunsSnapshotByPanel.delete(panel);
      this.codexAgentRunsGenerationByPanel.delete(panel);
      this.agentRunsPagingCapablePanels?.delete(panel);
      this.titleRefreshSequenceByPanel.delete(panel);
      this.sessionDataRequestSequenceByPanel.delete(panel);
      this.sessionDataTransitionByPanel.delete(panel);
      this.sessionDataCommitSequenceByPanel.delete(panel);
      this.sessionDataInFlightSequencesByPanel.delete(panel);
      this.deferredAutoRefreshPathByPanel.delete(panel);
      this.stableViewLayoutCapablePanels.delete(panel);
      this.stableViewLayoutReadyPanels.delete(panel);
      this.viewStateRevisionByPanel.delete(panel);
      this.cancelLiveRunningExpiry(panel);
      this.liveExpiryRefreshPendingByPanel.delete(panel);
      this.resumePresentationCheckpointByPanel.delete(panel);
      this.resumePresentationDeliverySequenceByPanel.delete(panel);
      this.pruneLiveSessionObservations();
      this.notifyAutoRefreshConsumerVisibilityChanged();
    });
  }

  private registerReusablePanel(panel: vscode.WebviewPanel): void {
    this.reusablePanels.add(panel);
    if (!this.retentionByPanel.has(panel)) this.retentionByPanel.set(panel, { mode: "temporary", revision: 0 });
    if (!this.reusablePanel) this.reusablePanel = panel;
    this.registerRetentionCleanup(panel);
    this.markPanelActive(panel);
    this.selectReusablePanel();
  }

  private registerSessionPanel(key: string, panel: vscode.WebviewPanel): void {
    this.panelsByKey.set(key, panel);
    this.allSessionPanels.add(panel);
    if (!this.retentionByPanel.has(panel)) this.retentionByPanel.set(panel, { mode: "dedicated", revision: 0 });
    this.registerRetentionCleanup(panel);
    this.markPanelActive(panel);
  }

  private removeSessionPanelRegistrations(panel: vscode.WebviewPanel): void {
    for (const [key, registered] of this.panelsByKey) {
      if (registered === panel) this.panelsByKey.delete(key);
    }
    this.allSessionPanels.delete(panel);
  }

  private async restoreSerializedPanel(panel: vscode.WebviewPanel, rawState: unknown): Promise<void> {
    const restored = sanitizeChatPanelRestoreState(rawState);
    if (!restored) {
      this.disposePanel(panel);
      return;
    }
    const nativeRestore = path.extname(restored.fsPath).toLowerCase() === ".db";
    // The normal registration cleanup is installed only after validation; watch for closure while waiting.
    let closed = false;
    const closeDuringRestore = panel.onDidDispose(() => { closed = true; });
    try {
      await this.initialHistoryReady;
      if (closed) return;
      const restoredSession = this.historyService.findByFsPath(restored.fsPath);
      const nativeInventoryUnverified = nativeRestore && !this.isNativePathInventoryVerified(restored.fsPath);
      if ((hasClaudeAgentPathShape(restored.fsPath, getConfig().claudeSessionsRoot) && !restoredSession?.meta.claudeAgent) ||
          (restored.identityKey && restoredSession?.identityKey !== restored.identityKey && !(nativeInventoryUnverified && !restoredSession))) {
        await this.handleMissingSession(panel, restored.fsPath);
        return;
      }
      const fileAvailable = nativeInventoryUnverified || await this.ensureSessionFileAvailable(restored.fsPath);
      if (closed) return;
      if (!fileAvailable) {
        await this.handleMissingSession(panel, restored.fsPath);
        return;
      }
    } finally {
      closeDuringRestore.dispose();
    }

    this.retentionByPanel.set(panel, { mode: restored.tabMode, revision: 0 });
    if (restored.kind === "branch") this.registerBranchPanel(panel);
    if (restored.tabMode === "temporary") this.registerReusablePanel(panel);
    else if (restored.kind !== "branch") this.registerSessionPanel(normalizeCacheKey(restored.fsPath), panel);

    this.initializePanel(panel);
    const session = this.historyService.findByFsPath(restored.fsPath);
    this.stateByPanel.set(panel, {
      fsPath: restored.fsPath,
      historySource: session?.source ?? (nativeRestore ? "antigravity" : undefined),
      ...(restored.identityKey ? { restoredIdentityKey: restored.identityKey } : {}),
      revealMessageIndex: restored.revealMessageIndex,
      revealTarget: restored.revealTarget,
      restoreScrollY: restored.scrollY,
      restoreTopMessageIndex: restored.topMessageIndex,
      kind: restored.kind,
      autoRefreshMode: restored.autoRefreshMode,
      detailMode: restored.detailMode,
      pathMode: restored.pathMode,
      pendingAutoRefresh: false,
    });
    this.pruneLiveSessionObservations();
    if (session) {
      this.applyPanelPresentation(panel, session, restored.kind);
    }
    this.notifyAutoRefreshConsumerVisibilityChanged();
  }

  private buildHtml(webview: vscode.Webview): string {
    const nonce = randomNonce();
    const sharedTimeGuideCssUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "sharedTimeGuide.css"),
    );
    const sharedTimeGuideJsUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "sharedTimeGuide.js"),
    );
    const sharedWordWrapUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "sharedWordWrap.js"));
    const sharedFileKindCssUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "sharedFileKind.css"),
    );
    const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "chatView.css"));
    const pageSearchCoreUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "pageSearchCore.js"),
    );
    const jsUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "chatView.js"));
    const katexCssUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "vendor", "katex", "katex.min.css"),
    );
    const katexJsUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "vendor", "katex", "katex.min.js"),
    );
    const shikiBundleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "chatViewShiki.bundle.js"),
    );
    const markdownItUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "node_modules", "markdown-it", "dist", "markdown-it.min.js"),
    );

    const csp = [
      `default-src 'none'`,
      `img-src ${webview.cspSource} data:`,
      `font-src ${webview.cspSource}`,
      `style-src ${webview.cspSource} 'unsafe-inline';`,
      `script-src 'nonce-${nonce}'`,
    ].join("; ");

    // Do not inline log content into HTML. Send it via postMessage (XSS mitigation).
    return `<!DOCTYPE html>
<html lang="${resolveUiLanguage()}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${katexCssUri}">
  <link rel="stylesheet" href="${sharedTimeGuideCssUri}">
  <link rel="stylesheet" href="${sharedFileKindCssUri}">
  <link rel="stylesheet" href="${cssUri}">
  <title>Codex History Viewer</title>
</head>
<body>
  <div id="toolbar">
    <div id="resumeAction" class="toolbarResumeAction" role="group" hidden>
      <button id="btnResumeInCodex" type="button"></button>
      <button id="btnResumeMenu" type="button" aria-haspopup="menu" aria-expanded="false" hidden></button>
    </div>
    <button id="btnPinToggle" type="button" class="toolbarIconBtn"></button>
    <button id="btnCustomTitle" type="button" class="toolbarIconBtn"></button>
    <button id="btnTabMode" type="button" class="toolbarIconBtn" aria-pressed="false"></button>
    <div id="toolbarSpacer"></div>
    <button id="btnMarkdown" type="button" class="toolbarIconBtn"></button>
    <button id="btnCopyResume" type="button" class="toolbarIconBtn"></button>
    <button id="btnToggleDetails" type="button" class="toolbarIconBtn"></button>
    <button id="btnPathMode" type="button" class="toolbarIconBtn"></button>
    <button id="btnScrollTop" type="button" class="toolbarIconBtn"></button>
    <button id="btnScrollBottom" type="button" class="toolbarIconBtn"></button>
    <button id="btnPageSearch" type="button" class="toolbarIconBtn"></button>
    <button id="btnPerformanceMode" type="button" class="toolbarIconBtn"></button>
    <button id="btnAutoRefresh" type="button" class="toolbarIconBtn" hidden></button>
    <button id="btnClaudeOwner" type="button" hidden></button>
    <button id="btnAgentRuns" type="button" class="toolbarIconBtn" hidden></button>
    <button id="btnBranchMap" type="button" class="toolbarIconBtn" hidden></button>
    <button id="btnReload" type="button" class="toolbarIconBtn"></button>
  </div>
  <div id="pageSearchBar" hidden>
    <div id="pageSearchResizeHandle" aria-hidden="true"></div>
    <div id="pageSearchInner">
      <div id="pageSearchHeader">
        <div id="pageSearchTitle"></div>
        <div id="pageSearchRoleFilters" role="group" hidden></div>
        <div id="pageSearchActions">
          <button id="btnPageSearchPrev" type="button" class="toolbarIconBtn"></button>
          <button id="btnPageSearchNext" type="button" class="toolbarIconBtn"></button>
          <button id="btnPageSearchClose" type="button" class="toolbarIconBtn"></button>
        </div>
      </div>
      <div id="pageSearchInputRow">
        <input id="pageSearchInput" type="search" spellcheck="false" autocomplete="off" />
        <div id="pageSearchCount" aria-live="polite"></div>
      </div>
      <div id="pageSearchSuggestions" role="listbox" hidden></div>
    </div>
    <div id="pageSearchResults" role="listbox" aria-live="polite"></div>
  </div>
  <div id="rolloutNotice" hidden><span id="rolloutNoticeText" role="status"></span><button id="btnSwitchRollout" type="button"></button></div>
  <div id="scrollRoot">
    <div id="annotation"></div>
    <div id="meta"></div>
    <div id="timeline"></div>
  </div>
  <aside id="mermaidPaneRoot" hidden></aside>
  <div id="branchOverlayRoot" hidden></div>
  <div id="agentRunsOverlayRoot" hidden></div>
  ${localizationBootstrap(webview, this.extensionUri, nonce)}
  <script nonce="${nonce}" src="${markdownItUri}"></script>
  <script nonce="${nonce}" src="${katexJsUri}"></script>
  <script nonce="${nonce}" src="${shikiBundleUri}"></script>
  <script nonce="${nonce}" src="${sharedTimeGuideJsUri}"></script>
  <script nonce="${nonce}" src="${pageSearchCoreUri}"></script>
  <script nonce="${nonce}" src="${sharedWordWrapUri}"></script>
  <script nonce="${nonce}" src="${jsUri}"></script>
</body>
</html>`;
  }

  private async handleMessage(panel: vscode.WebviewPanel, msg: any): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!state) return;

    const type = typeof msg?.type === "string" ? msg.type : "";
    if (type === "messageFoldKeyRepeat") {
      if (this.readyByPanel.get(panel) && typeof msg.repeating === "boolean") {
        if (msg.repeating && panel.active) this.repeatingMessageFoldKeysByPanel.add(panel);
        else this.repeatingMessageFoldKeysByPanel.delete(panel);
      }
      return;
    }
    if (type === "setTabMode") {
      const mode = msg.mode;
      const retention = this.buildTabModeState(panel);
      if ((mode === "temporary" || mode === "dedicated") && msg.fsPath === state.fsPath &&
          Number.isSafeInteger(msg.revision) && msg.revision === retention.revision) this.setTabMode(panel, mode);
      else this.publishTabMode(panel);
      return;
    }
    const requestSequence = sanitizePositiveSequence(msg?.requestId);
    const resumeMethod: ResumeActionMethod | undefined =
      type === "resumeInSource"
        ? "extension"
        : type === "resumeInCli"
          ? "cli"
          : undefined;
    const mermaidThemeUpdateSequence =
      type === "setMermaidThemePreference"
        ? this.mermaidPreferenceStore.beginThemeUpdate()
        : undefined;
    const mermaidSaveFormatUpdateSequence =
      type === "setMermaidSaveFormat"
        ? this.mermaidPreferenceStore.beginSaveFormatUpdate()
        : undefined;
    // Reserve valid split invocations before the first asynchronous boundary to preserve receive order.
    const splitResumeInvocation = resumeMethod
      ? this.reserveSplitResumeInvocation(panel, state, msg, resumeMethod)
      : undefined;
    if (type === "ready") {
      this.repeatingMessageFoldKeysByPanel.delete(panel);
      this.branchSwitchSequenceByPanel.delete(panel);
      this.branchSwitchClaimedSequenceByPanel.delete(panel);
      this.codexAgentRunNavigationSequenceByPanel.delete(panel);
      this.codexAgentRunNavigationClaimedSequenceByPanel.delete(panel);
      this.codexAgentRunPinSequenceByPanel.delete(panel);
    } else if (
      type === "switchClaudeBranch" &&
      requestSequence > (this.branchSwitchSequenceByPanel.get(panel) ?? 0)
    ) {
      this.branchSwitchSequenceByPanel.set(panel, requestSequence);
    } else if (
      type === "openCodexAgentRun" &&
      requestSequence > (this.codexAgentRunNavigationSequenceByPanel.get(panel) ?? 0)
    ) {
      this.codexAgentRunNavigationSequenceByPanel.set(panel, requestSequence);
    }
    if ((type === "copySessionId" || type === "copySessionFilePath" || type === "revealSessionFile" || type === "rememberOpenPosition") &&
        state.startupSelection?.session.source === "antigravity" && !this.isNativePanelScopeCurrent(panel, state)) return;
    if (type === "requestImageData" && this.deferStartupImageRequest(panel, state, msg)) return;

    if (
      type !== "ready" &&
      type !== "retryNativeSource" &&
      type !== "viewLayoutSuspended" &&
      type !== "viewLayoutReady" &&
      type !== "copy" &&
      type !== "copySessionId" &&
      type !== "copySessionFilePath" &&
      type !== "revealSessionFile" &&
      type !== "debug" &&
      type !== "rememberOpenPosition" &&
      type !== "setMermaidThemePreference" &&
      type !== "setMermaidSaveFormat" &&
      type !== "switchClaudeBranch" &&
      type !== "openCodexAgentRun" &&
      type !== "toggleCodexAgentRunPin" &&
      type !== "requestAgentRunsMore" &&
      !(await this.ensurePanelSessionFile(panel, state))
    ) {
      return;
    }

    switch (type) {
      case "retryNativeSource": {
        if (state.historySource !== "antigravity") return;
        await this.sendSessionData(panel, { detailMode: state.detailMode, restoreScrollY: state.restoreScrollY,
          restoreSelectedMessageIndex: state.restoreTopMessageIndex, preserveUiState: true });
        return;
      }
      case "openClaudeOwner": {
        await this.openClaudeOwner(panel, msg);
        return;
      }
      case "ready": {
        // A new Webview lifetime cannot reuse a prior continuation or pending result.
        if (msg?.capabilities?.agentRunsPaging === true) this.agentRunsPagingCapablePanels?.add(panel);
        else this.agentRunsPagingCapablePanels?.delete(panel);
        if (this.codexAgentRunsSnapshotByPanel.get(panel)?.paging) {
          this.nextCodexAgentRunsGeneration(panel);
          this.codexAgentRunsSnapshotByPanel.delete(panel);
          this.codexAgentRunPinRevisionByPanel.delete(panel);
        }
        if (msg?.capabilities?.sessionModelReuse === 1) {
          this.sessionModelReuseCapablePanels.add(panel);
        } else {
          this.sessionModelReuseCapablePanels.delete(panel);
        }
        if (msg?.capabilities?.stableViewLayout === 1) {
          this.stableViewLayoutCapablePanels.add(panel);
        } else {
          this.stableViewLayoutCapablePanels.delete(panel);
          this.stableViewLayoutReadyPanels.delete(panel);
        }
        this.readyByPanel.set(panel, true);
        // Earlier visibility messages may have preceded the Webview listener.
        this.publishViewState(panel);
        this.publishTabMode(panel);
        const detailMode = normalizeChatSessionDetailMode(msg?.detailMode);
        const restoreState = this.stateByPanel.get(panel);
        const shouldRestorePosition =
          restoreState?.restoreScrollY !== undefined || restoreState?.restoreTopMessageIndex !== undefined;
        await this.sendSessionData(panel, {
          detailMode,
          restoreScrollY: restoreState?.restoreScrollY,
          restoreSelectedMessageIndex: restoreState?.restoreTopMessageIndex,
          preserveUiState: shouldRestorePosition,
        });
        return;
      }
      case "viewLayoutReady": {
        const revision = Number(msg?.revision);
        this.acceptStableViewLayoutReady(panel, revision);
        return;
      }
      case "viewLayoutSuspended": {
        if (!this.stableViewLayoutCapablePanels.has(panel)) return;
        const revision = Number(msg?.revision);
        const expectedRevision = this.viewStateRevisionByPanel.get(panel) ?? 0;
        if (!Number.isSafeInteger(revision) || revision < 0 || revision !== expectedRevision) return;
        this.stableViewLayoutReadyPanels.delete(panel);
        return;
      }
      case "openMarkdown": {
        const revealMessageIndex = typeof msg?.revealMessageIndex === "number" ? msg.revealMessageIndex : undefined;
        await vscode.commands.executeCommand("codexHistoryViewer.openSessionMarkdown", {
          fsPath: state.fsPath,
          revealMessageIndex,
        });
        return;
      }
      case "copy": {
        const text = typeof msg?.text === "string" ? msg.text : "";
        if (!text) return;
        try {
          await vscode.env.clipboard.writeText(text);
        } catch {
          this.logger?.debug("chat.copy failed");
          try {
            await postLocalizedMessage(panel.webview, "chat", { type: "copyFailed" });
          } catch {
            this.logger?.debug("chat.copy failure delivery failed");
          }
          return;
        }
        try {
          await postLocalizedMessage(panel.webview, "chat", { type: "copied" });
        } catch {
          this.logger?.debug("chat.copy success delivery failed");
        }
        return;
      }
      case "copySessionId": {
        if (!this.isCurrentSessionInfoAction(panel, state, msg)) return;
        if (!state.sessionId) {
          await this.postSessionInfoActionResult(
            panel,
            state,
            "copySessionId",
            false,
            t("app.copySessionIdFailed"),
          );
          return;
        }
        try {
          await vscode.env.clipboard.writeText(state.sessionId);
          await this.postSessionInfoActionResult(
            panel,
            state,
            "copySessionId",
            true,
            t("app.copySessionIdDone"),
          );
        } catch {
          await this.postSessionInfoActionResult(
            panel,
            state,
            "copySessionId",
            false,
            t("app.copySessionIdFailed"),
          );
        }
        return;
      }
      case "copySessionFilePath": {
        if (!this.isCurrentSessionInfoAction(panel, state, msg)) return;
        try {
          await vscode.env.clipboard.writeText(state.fsPath);
          await this.postSessionInfoActionResult(
            panel,
            state,
            "copySessionFilePath",
            true,
            t("app.copySessionFilePathDone"),
          );
        } catch {
          await this.postSessionInfoActionResult(
            panel,
            state,
            "copySessionFilePath",
            false,
            t("app.copySessionFilePathFailed"),
          );
        }
        return;
      }
      case "revealSessionFile": {
        if (!this.isCurrentSessionInfoAction(panel, state, msg)) return;
        try {
          const uri = vscode.Uri.file(state.fsPath);
          const stat = await vscode.workspace.fs.stat(uri);
          if (this.stateByPanel.get(panel) !== state ||
              (state.startupSelection?.session.source === "antigravity" && !this.isNativePanelScopeCurrent(panel, state))) return;
          if ((stat.type & vscode.FileType.File) === 0) {
            throw new Error();
          }
          await vscode.commands.executeCommand("revealFileInOS", uri);
        } catch {
          await this.postSessionInfoActionResult(
            panel,
            state,
            "revealSessionFile",
            false,
            t("app.revealSessionFileFailed"),
          );
        }
        return;
      }
      case "debug": {
        this.logger?.debug(formatWebviewDebugMessage(msg));
        return;
      }
      case "rememberOpenPosition": {
        const fsPath = typeof msg?.fsPath === "string" ? msg.fsPath : "";
        const messageIndex =
          typeof msg?.messageIndex === "number" && Number.isFinite(msg.messageIndex)
            ? Math.max(0, Math.floor(msg.messageIndex))
            : undefined;
        if (!fsPath || messageIndex === undefined) return;
        try {
          await this.openPositionStore.set(fsPath, messageIndex, this.captureMetadataWriteGuard(panel, state, fsPath));
        } catch {
          this.logger?.debug("chatOpenPosition remember failed");
        }
        return;
      }
      case "savePageSearchHistory": {
        const queryInput = typeof msg?.queryInput === "string" ? msg.queryInput.trim() : "";
        if (!queryInput) return;
        const saved = await this.searchHistoryStore.save({
          projectKey: this.resolveSearchHistoryProjectKey(state.sessionCwd),
          queryInput,
        });
        if (saved) this.refreshAllSearchHistoryCandidates();
        return;
      }
      case "removePageSearchHistory": {
        const queryInput = typeof msg?.queryInput === "string" ? msg.queryInput.trim() : "";
        if (!queryInput) return;
        const removed = await this.searchHistoryStore.remove(
          this.resolveSearchHistoryProjectKey(state.sessionCwd),
          queryInput,
        );
        if (removed) this.refreshAllSearchHistoryCandidates();
        return;
      }
      case "saveImage": {
        await this.saveImageFromPanel(panel, msg);
        return;
      }
      case "saveAttachment": {
        await this.saveAttachmentFromPanel(panel, msg);
        return;
      }
      case "saveMermaid": {
        await this.saveMermaidFromPanel(panel, msg);
        return;
      }
      case "setMermaidThemePreference": {
        await this.updateMermaidThemePreference(panel, msg, mermaidThemeUpdateSequence);
        return;
      }
      case "setMermaidSaveFormat": {
        await this.updateMermaidSaveFormat(panel, msg, mermaidSaveFormatUpdateSequence);
        return;
      }
      case "requestImageData": {
        this.sendImageDataToPanel(panel, msg);
        return;
      }
      case "copyResumePrompt": {
        const copied = await vscode.commands.executeCommand<boolean>("codexHistoryViewer.copyResumePrompt", {
          fsPath: state.fsPath,
        });
        if (copied) postLocalizedMessage(panel.webview, "chat", { type: "copied" });
        return;
      }
      case "resumeInCodex": {
        const session = this.findPanelSessionByFsPath(state.fsPath);
        const commandId =
          session?.source === "claude"
            ? "codexHistoryViewer.resumeSessionInClaude"
            : "codexHistoryViewer.resumeSessionInCodex";
        await vscode.commands.executeCommand(commandId, { fsPath: state.fsPath });
        return;
      }
      case "resumeInSource": {
        await this.handleResumeAction(panel, state, msg, "extension", splitResumeInvocation);
        return;
      }
      case "resumeInCli": {
        await this.handleResumeAction(panel, state, msg, "cli", splitResumeInvocation);
        return;
      }
      case "restoreArchivedSession": {
        const revealMessageIndex =
          typeof msg?.revealMessageIndex === "number" && Number.isFinite(msg.revealMessageIndex)
            ? Math.max(0, Math.floor(msg.revealMessageIndex))
            : undefined;
        const result = await vscode.commands.executeCommand<{ activeFsPath?: string }>(
          "codexHistoryViewer.restoreArchivedSession",
          { fsPath: state.fsPath, reopenInCurrentPanel: true, revealMessageIndex },
        );
        const activeFsPath = typeof result?.activeFsPath === "string" ? result.activeFsPath : "";
        if (activeFsPath) {
          if (this.stateByPanel.get(panel) !== state) return;
          if (normalizeCacheKey(activeFsPath) !== normalizeCacheKey(state.fsPath)) {
            this.clearSessionBoundPanelData(panel);
          }
          this.stateByPanel.set(panel, {
            ...state,
            fsPath: activeFsPath,
            sessionId: undefined,
            sessionInfoRevision: undefined,
            revealMessageIndex,
            navigationDelivery: { explicit: true, delivered: false },
            revealTarget: undefined,
            pageSearchSeed: undefined,
            sessionCwd: undefined,
            sessionDisplayCwd: undefined,
            pathMode: undefined,
            pathModeEnabled: undefined,
          });
          this.pruneLiveSessionObservations();
          await this.sendSessionData(panel, {
            preserveUiState: false,
            supersedeTransition: true,
          });
        }
        return;
      }
      case "togglePin": {
        const session = this.findPanelSessionByFsPath(state.fsPath);
        const commandId = session && isSessionPinned(this.pinStore, session)
          ? "codexHistoryViewer.unpinSession"
          : "codexHistoryViewer.pinSession";
        await vscode.commands.executeCommand(commandId, {
          fsPath: state.fsPath,
          ...(session ? { identityKey: session.identityKey } : {}),
        });
        this.publishCurrentSessionPinState(panel);
        return;
      }
      case "toggleBookmark": {
        const key = typeof msg?.key === "string" ? msg.key.trim() : "";
        const target = key ? this.bookmarkTargetsByPanel.get(panel)?.get(key) : undefined;
        if (!target) {
          await this.sendBookmarkState(panel);
          return;
        }
        try {
          const isCurrent = this.captureMetadataWriteGuard(panel, state, target.sessionFsPath);
          await this.bookmarkStore.toggle(target, () => {
            const current = this.stateByPanel.get(panel);
            return !!current && isSameSessionHistoryPath(state.historySource, state.fsPath, current.fsPath) &&
              this.bookmarkTargetsByPanel.get(panel)?.get(key)?.sessionCacheKey === target.sessionCacheKey && isCurrent();
          });
        } catch (error) {
          this.logger?.debug(
            formatDebugFields("bookmark toggle failed", {
              session: safeDebugBasename(state.fsPath),
              error: sanitizeDebugError(error),
            }),
          );
        } finally {
          await this.sendBookmarkState(panel);
        }
        return;
      }
      case "manageCustomTitle": {
        // The title command refreshes the history and open tab titles.
        await vscode.commands.executeCommand("codexHistoryViewer.manageCustomTitle", {
          fsPath: state.fsPath,
        });
        return;
      }
      case "openLocalFile": {
        await this.openAttachmentTargetFromPanel(panel, msg);
        return;
      }
      case "openMarkdownFileLink": {
        await this.openMarkdownFileLink(panel, msg);
        return;
      }
      case "openCodexHistoryThread": {
        await this.openCodexHistoryThread(panel, msg);
        return;
      }
      case "openAttachment": {
        await this.openAttachmentTargetFromPanel(panel, msg);
        return;
      }
      case "openSentFile": {
        await this.openSentFileFromPanel(panel, msg);
        return;
      }
      case "loadPatchEntryDetails": {
        await this.loadPatchEntryDetails(panel, msg);
        return;
      }
      case "openPatchFileHistory": {
        await this.openPatchFileHistory(panel, msg);
        return;
      }
      case "reload": {
        // Reload rereads the session file and preserves view position (scroll).
        const restoreScrollY =
          typeof msg?.scrollY === "number" && Number.isFinite(msg.scrollY) ? Math.max(0, msg.scrollY) : undefined;
        const restoreSelectedMessageIndex =
          typeof msg?.selectedMessageIndex === "number" && Number.isFinite(msg.selectedMessageIndex)
            ? msg.selectedMessageIndex
            : undefined;
        const preserveUiState = msg?.preserveUiState === true;
        const autoScrollToBottom = msg?.autoScrollToBottom === true;
        const detailMode = msg?.includeDetails === true ? "full" : DEFAULT_CHAT_SESSION_DETAIL_MODE;
        const sent = await this.sendSessionData(panel, {
          restoreScrollY,
          restoreSelectedMessageIndex,
          preserveUiState,
          autoScrollToBottom,
          allowUnchangedRenderReuse:
            msg?.allowUnchangedRenderReuse === true && state.autoRefreshMode !== "off",
          detailMode,
        });
        if (!sent) return;
        await this.refreshPanelTitleFromFile(panel);
        return;
      }
      case "switchCodexRollout": {
        const notice = this.buildCodexRolloutNotice(state);
        if (
          this.stateByPanel.get(panel) !== state || !notice ||
          typeof msg?.token !== "string" || msg.token !== notice.token ||
          msg?.sessionInfoRevision !== state.sessionInfoRevision
        ) {
          await this.publishCodexRolloutNotice(panel);
          await postLocalizedMessage(panel.webview, "chat", { type: "codexRolloutSwitchFailed", sessionInfoRevision: state.sessionInfoRevision });
          return;
        }
        const sent = await this.switchToCurrentCodexRollout(panel, state, {
          restoreScrollY: typeof msg?.scrollY === "number" && Number.isFinite(msg.scrollY) ? Math.max(0, msg.scrollY) : undefined,
          autoScrollToBottom: state.autoRefreshMode === "follow",
          detailMode: state.detailMode,
        });
        if (!sent && this.stateByPanel.get(panel) === state) {
          await this.publishCodexRolloutNotice(panel);
          await postLocalizedMessage(panel.webview, "chat", { type: "codexRolloutSwitchFailed", sessionInfoRevision: state.sessionInfoRevision });
        }
        return;
      }
      case "setAutoRefreshMode": {
        const autoRefreshMode = normalizeChatWebviewAutoRefreshMode(msg?.mode);
        const nextState: ChatPanelState = {
          ...state,
          autoRefreshMode,
          pendingAutoRefresh: autoRefreshMode === "off" ? false : state.pendingAutoRefresh,
        };
        this.stateByPanel.set(panel, nextState);
        if (autoRefreshMode === "off") {
          this.deferredAutoRefreshPathByPanel.delete(panel);
          this.cancelLiveRunningExpiry(panel);
          this.liveExpiryRefreshPendingByPanel.delete(panel);
        }
        this.pruneLiveSessionObservations();
        this.notifyAutoRefreshConsumerVisibilityChanged();
        if (nextState.pendingAutoRefresh && nextState.autoRefreshMode !== "off" && this.readyByPanel.get(panel)) {
          this.requestAutoRefresh(panel, nextState.autoRefreshMode);
        }
        return;
      }
      case "setPathMode": {
        const requestedMode = normalizeChatWebviewPathMode(msg?.mode);
        const pathMode = state.pathModeEnabled === true ? requestedMode : "recorded";
        this.stateByPanel.set(panel, { ...state, pathMode });
        return;
      }
      case "filterByTag": {
        const tag = typeof msg?.tag === "string" ? msg.tag.trim() : "";
        if (!tag) return;
        await vscode.commands.executeCommand("codexHistoryViewer.filterHistoryByTag", tag);
        return;
      }
      case "editAnnotation": {
        await vscode.commands.executeCommand("codexHistoryViewer.editSessionAnnotation", { fsPath: state.fsPath });
        return;
      }
      case "removeTag": {
        const tag = typeof msg?.tag === "string" ? msg.tag.trim() : "";
        if (!tag) return;
        await vscode.commands.executeCommand("codexHistoryViewer.removeSessionTag", { fsPath: state.fsPath, tag });
        return;
      }
      case "switchClaudeBranch": {
        await this.handleClaudeBranchSwitch(panel, msg, requestSequence);
        return;
      }
      case "requestClaudeBranchTreePage": {
        this.handleClaudeBranchOverlayPageRequest(panel, msg);
        return;
      }
      case "requestClaudeBranchTreeChoicePage": {
        this.handleClaudeBranchChoicePageRequest(panel, msg);
        return;
      }
      case "openCodexAgentRun": {
        await this.handleOpenCodexAgentRun(panel, msg, requestSequence);
        return;
      }
      case "requestAgentRunsMore": {
        this.handleAgentRunsMoreRequest(panel, msg);
        return;
      }
      case "toggleCodexAgentRunPin": {
        await this.handleToggleCodexAgentRunPin(panel, msg, requestSequence);
        return;
      }
      default:
        return;
    }
  }

  private async handleResumeAction(
    panel: vscode.WebviewPanel,
    receivedState: ChatPanelState,
    msg: unknown,
    method: ResumeActionMethod,
    splitInvocation: SplitResumeInvocation | undefined,
  ): Promise<void> {
    if (!this.isNativePanelScopeCurrent(panel, receivedState)) return;
    const request = this.resolveResumeActionRequest(panel, receivedState, msg, method);
    if (!request) return;
    const { revision, origin, source } = request;
    const sequence =
      origin === "split" &&
      splitInvocation !== undefined &&
      splitInvocation.revision === revision &&
      splitInvocation.source === source
        ? splitInvocation.sequence
        : undefined;
    if (origin === "split" && sequence === undefined) return;

    const commandId =
      method === "extension"
        ? source === "antigravity" ? "codexHistoryViewer.resumeSessionInAntigravity" : source === "claude"
          ? "codexHistoryViewer.resumeSessionInClaude"
          : "codexHistoryViewer.resumeSessionInCodex"
        : source === "antigravity" ? "codexHistoryViewer.resumeSessionInAntigravityCli" : source === "claude"
          ? "codexHistoryViewer.resumeSessionInClaudeCli"
          : "codexHistoryViewer.resumeSessionInCodexCli";
    const session = source === "antigravity" ? this.findPanelSessionByFsPath(receivedState.fsPath) : undefined;
    const isNativeInvocationCurrent = (): boolean => !this.resumeDisposed && this.readyByPanel.get(panel) === true
      && this.stateByPanel.get(panel) === receivedState && this.getResumeRevision(panel) === revision
      && !!session && this.findPanelSessionByFsPath(receivedState.fsPath)?.identityKey === session.identityKey
      && this.isNativePanelScopeCurrent(panel, receivedState);
    const succeeded = source === "antigravity" && method === "extension"
      ? session && isNativeInvocationCurrent() && await this.antigravityResumeService?.resume(session, { owner: panel, isCurrent: isNativeInvocationCurrent })
      : await vscode.commands.executeCommand<boolean>(commandId, { fsPath: receivedState.fsPath });
    if (source === "antigravity" && !isNativeInvocationCurrent()) return;
    if (!succeeded || sequence === undefined) return;

    try {
      await this.resumeMethodStore.recordSuccessful(source, method, sequence);
    } catch {
      this.logger?.debug(`resumeMethod update failed source=${source}`);
    }
  }

  private reserveSplitResumeInvocation(
    panel: vscode.WebviewPanel,
    receivedState: ChatPanelState,
    msg: unknown,
    method: ResumeActionMethod,
  ): SplitResumeInvocation | undefined {
    const request = this.resolveResumeActionRequest(panel, receivedState, msg, method);
    if (!request || request.origin !== "split") return undefined;
    return {
      revision: request.revision,
      source: request.source,
      sequence: this.resumeMethodStore.beginInvocation(request.source),
    };
  }

  private resolveResumeActionRequest(
    panel: vscode.WebviewPanel,
    receivedState: ChatPanelState,
    msg: unknown,
    method: ResumeActionMethod,
  ): ResumeActionRequestContext | null {
    if (!msg || typeof msg !== "object") return null;
    const message = msg as { resumeRevision?: unknown; origin?: unknown };
    const revision = typeof message.resumeRevision === "number"
      ? message.resumeRevision
      : Number.NaN;
    if (
      !Number.isSafeInteger(revision) ||
      revision <= 0 ||
      revision !== this.getResumeRevision(panel) ||
      this.stateByPanel.get(panel) !== receivedState
    ) {
      return null;
    }

    const origin = message.origin === undefined ? undefined : message.origin === "split" ? "split" : null;
    if (origin === null) return null;

    const session = this.findPanelSessionByFsPath(receivedState.fsPath);
    if (!session || (session.source !== "codex" && session.source !== "claude" && session.source !== "antigravity")) return null;
    const source: ResumeSource = session.source;
    const config = getConfig();
    const configuredMethod = source === "codex" ? config.resumeCodexMethod : source === "antigravity" ? config.resumeAntigravityMethod : config.resumeClaudeMethod;
    if (origin === "split") {
      if (configuredMethod !== "both") return null;
    } else if (configuredMethod !== method) {
      return null;
    }

    const snapshot = this.buildCliResumeSnapshot(panel, revision)[source];
    const action = method === "extension" ? snapshot.extension : snapshot.cli;
    if (!action.available) return null;
    return { revision, origin, source };
  }

  public refreshBranchNavigation(): void {
    const config = getConfig();
    if (!config.branchNavigationEnabled) {
      this.branchNavigation.clearSnapshots();
      this.codexForkNavigation.clearCache();
    }
    for (const panel of this.getOpenPanels()) {
      this.cancelBranchNavigation(panel);
      if (!this.readyByPanel.get(panel)) continue;
      this.scheduleBranchNavigation(panel);
    }
  }

  public refreshClaudeBranchNavigation(): void {
    this.refreshBranchNavigation();
  }

  public invalidateBranchNavigation(): void {
    this.branchNavigation.clearSnapshots();
    this.codexForkNavigation.clearCache();
    for (const panel of this.getOpenPanels()) {
      this.branchSnapshotByPanel.delete(panel);
      this.branchPresentationSessionKeyByPanel.delete(panel);
      this.branchHistoryGenerationByPanel.delete(panel);
    }
    this.refreshBranchNavigation();
  }

  public invalidateClaudeBranchNavigation(): void {
    this.branchNavigation.clearSnapshots();
    for (const panel of this.getOpenPanels()) {
      this.branchSnapshotByPanel.delete(panel);
      this.branchPresentationSessionKeyByPanel.delete(panel);
      this.branchHistoryGenerationByPanel.delete(panel);
    }
    this.refreshBranchNavigation();
  }

  public setCodexAgentRunsLoading(loading: boolean): void {
    if (this.codexAgentRunsLoading === loading) return;
    this.codexAgentRunsLoading = loading;
    this.refreshCodexAgentRuns();
  }

  public refreshCodexAgentRuns(): void {
    if (!getConfig().agentRunsEnabled) this.codexAgentRuns.invalidate();
    for (const panel of this.getOpenPanels()) {
      const state = this.stateByPanel.get(panel);
      const session = state ? this.findPanelSessionByFsPath(state.fsPath) : undefined;
      if (session && state) {
        this.applyPanelIconPath(panel, this.resolveSessionIconPath(session, state.kind));
      }
      if (this.readyByPanel.get(panel)) this.publishCodexAgentRuns(panel);
    }
  }

  public handleCodexAgentRunsLoadFailure(): void {
    for (const panel of this.getOpenPanels()) {
      const state = this.stateByPanel.get(panel);
      const session = state ? this.findPanelSessionByFsPath(state.fsPath) : undefined;
      if (session && state) {
        this.applyPanelIconPath(panel, this.resolveSessionIconPath(session, state.kind));
      }
      if (!this.readyByPanel.get(panel)) continue;
      const generation = this.nextCodexAgentRunsGeneration(panel);
      this.codexAgentRunsSnapshotByPanel.delete(panel);
      this.codexAgentRunPinSequenceByPanel.delete(panel);
      this.codexAgentRunPinRevisionByPanel.delete(panel);
      this.postCodexAgentRunsMessage(panel, {
        type: "setCodexAgentRunsState",
        version: 1,
        generation,
        state: "disabled",
      }, "loadFailure");
    }
  }

  private refreshPinState(): void {
    for (const panel of this.getOpenPanels()) {
      this.publishCurrentSessionPinState(panel);
      this.publishCodexAgentRunPinState(panel);
    }
  }

  private publishCurrentSessionPinState(panel: vscode.WebviewPanel): void {
    const state = this.stateByPanel.get(panel);
    if (!state || !this.readyByPanel.get(panel)) return;
    const session = this.findPanelSessionByFsPath(state.fsPath);
    void postLocalizedMessage(panel.webview, "chat", {
      type: "pinState",
      isPinned: session ? isSessionPinned(this.pinStore, session) : this.pinStore.isPinned(state.fsPath),
    });
  }

  private publishCodexAgentRunPinState(panel: vscode.WebviewPanel): void {
    const snapshot = this.codexAgentRunsSnapshotByPanel.get(panel);
    if (!snapshot || !this.readyByPanel.get(panel)) return;
    if (snapshot.paging) {
      this.queuePagedAgentRunsDelivery(panel, snapshot);
      return;
    }
    const pinRevision = (this.codexAgentRunPinRevisionByPanel.get(panel) ?? 0) + 1;
    this.codexAgentRunPinRevisionByPanel.set(panel, pinRevision);
    const pinnedSessions = buildPinnedSessionLookup(this.pinStore);
    const states = Array.from(snapshot.pinTargets, ([target, session]) => ({
      target,
      isPinned: isSessionPinnedInLookup(pinnedSessions, session),
    }));
    this.postCodexAgentRunsMessage(panel, {
      type: "setCodexAgentRunPinState",
      version: 1,
      generation: snapshot.generation,
      pinRevision,
      states,
    }, "pinState");
  }

  public async openCodexAgentParent(session: SessionSummary): Promise<void> {
    if (!getConfig().agentRunsEnabled) {
      void vscode.window.showInformationMessage(t("codexAgentRuns.disabled"));
      return;
    }
    const parent = this.codexAgentRuns.getParentSession(session);
    if (!parent) {
      void vscode.window.showInformationMessage(t("codexAgentRuns.parentUnavailable"));
      return;
    }
    await this.openSessionPreferExisting(parent, {
      fallbackKind: "session",
      preserveFocus: false,
    });
  }

  private async openClaudeOwner(panel: vscode.WebviewPanel, msg: any): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!state || msg.fsPath !== state.fsPath) return;
    const session = this.findPanelSessionByFsPath(state.fsPath);
    const agent = session?.meta.claudeAgent;
    if (!agent || !session) return;
    const owner = this.historyService.findByFsPath(path.join(session.storage.rootPath, agent.project, `${agent.ownerSessionId}.jsonl`));
    if (!owner || owner.source !== "claude" || owner.meta.claudeAgent || owner.meta.id !== agent.ownerSessionId) {
      void vscode.window.showInformationMessage(t("codexAgentRuns.parentUnavailable"));
      return;
    }
    await this.openSessionPreferExisting(owner, { fallbackKind: "session", preserveFocus: false });
  }

  private publishCodexAgentRuns(panel: vscode.WebviewPanel): void {
    const state = this.stateByPanel.get(panel);
    const session = state ? this.findPanelSessionByFsPath(state.fsPath) : undefined;
    const config = getConfig();
    if (!config.agentRunsEnabled || !session) {
      const generation = this.nextCodexAgentRunsGeneration(panel);
      this.codexAgentRunsSnapshotByPanel.delete(panel);
      this.codexAgentRunPinSequenceByPanel.delete(panel);
      this.codexAgentRunPinRevisionByPanel.delete(panel);
      this.postCodexAgentRunsMessage(panel, {
        type: "setCodexAgentRunsState",
        version: 1,
        generation,
        state: "disabled",
      }, "disabled");
      return;
    }
    if (this.codexAgentRunsLoading) {
      const generation = this.nextCodexAgentRunsGeneration(panel);
      this.codexAgentRunsSnapshotByPanel.delete(panel);
      this.codexAgentRunPinSequenceByPanel.delete(panel);
      this.codexAgentRunPinRevisionByPanel.delete(panel);
      this.postCodexAgentRunsMessage(panel, {
        type: "setCodexAgentRunsState",
        version: 1,
        generation,
        state: "loading",
      }, "loading");
      return;
    }
    if (!this.codexAgentRuns.isPresentationEnabled()) return;

    if (this.agentRunsPagingCapablePanels?.has(panel)) {
      this.publishPagedAgentRuns(panel, session);
      return;
    }

    const component = this.codexAgentRuns.buildComponent(session, t("codexAgentRuns.subagent"), t("codexAgentRuns.guardian"));
    if (!hasAgentRunsRelation(component)) {
      const generation = this.nextCodexAgentRunsGeneration(panel);
      this.codexAgentRunsSnapshotByPanel.delete(panel);
      this.codexAgentRunPinSequenceByPanel.delete(panel);
      this.codexAgentRunPinRevisionByPanel.delete(panel);
      this.postCodexAgentRunsMessage(panel, {
        type: "setCodexAgentRunsState",
        version: 1,
        generation,
        state: "empty",
        i18n: this.buildI18n(),
      }, "empty");
      return;
    }

    const relationKey = buildCodexAgentRunsRelationKey(component, session.identityKey);
    const previousSnapshot = this.codexAgentRunsSnapshotByPanel.get(panel);
    const reusesRelation = Boolean(
      previousSnapshot &&
      previousSnapshot.currentIdentityKey === session.identityKey &&
      previousSnapshot.relationKey === relationKey,
    );
    const generation = reusesRelation
      ? previousSnapshot!.generation
      : this.nextCodexAgentRunsGeneration(panel);
    const targets = new Map<string, SessionSummary>();
    const pinTargets = new Map<string, SessionSummary>();
    const navigationTargetByNodeId = new Map<string, string>();
    const pinTargetByNodeId = new Map<string, string>();
    const pinnedSessions = buildPinnedSessionLookup(this.pinStore);
    const bookmarkedSessions = new Set(this.bookmarkStore.getAll().map((entry) => entry.sessionCacheKey));
    const nodes: CodexAgentRunsWebviewNode[] = component.nodes.map((node, index) => {
      const target = node.session && !node.isCurrent
        ? (reusesRelation ? previousSnapshot?.navigationTargetByNodeId.get(node.id) : undefined) ??
          `agent-run-${generation}-${index}`
        : undefined;
      if (target && node.session) {
        targets.set(target, node.session);
        navigationTargetByNodeId.set(node.id, target);
      }
      const actionTarget = node.session
        ? (reusesRelation ? previousSnapshot?.pinTargetByNodeId.get(node.id) : undefined) ??
          `agent-pin-${generation}-${index}`
        : undefined;
      if (actionTarget && node.session) {
        pinTargets.set(actionTarget, node.session);
        pinTargetByNodeId.set(node.id, actionTarget);
      }
      const annotation = node.session ? this.annotationStore.get(node.session.fsPath) : null;
      const titleIsCustom = Boolean(node.session?.customTitle);
      const titleFallback = node.unavailableParent
        ? t("codexAgentRuns.parentUnavailable")
        : t("codexAgentRuns.untitled");
      const sanitizedTitle = sanitizeAgentRunWebviewText(node.session?.displayTitle, titleFallback);
      // Guardian review inputs are protocol context, not an automatically generated task title.
      const isGuardianReviewTitle = node.session?.meta.codexAgent?.kind === "guardian" &&
        sanitizedTitle.startsWith("The following is the Codex agent history");
      const title = !titleIsCustom && (isSessionProtocolContextTitle(sanitizedTitle) || isGuardianReviewTitle)
        ? titleFallback
        : sanitizedTitle;
      return {
        id: node.id,
        ...(node.parentId ? { parentId: node.parentId } : {}),
        ...(target ? { navigationTarget: target } : {}),
        ...(actionTarget ? { actionTarget } : {}),
        title,
        titleIsCustom,
        taskLabel: node.isSubagent ? node.taskLabel : "",
        agentRole: node.isSubagent ? sanitizeAgentRunWebviewText(node.agentRole, "", 120) : "",
        started: node.session ? formatAgentRunDateTime(node.session.startedLocalDate, node.session.startedTimeLabel) : "",
        lastActivity: node.session
          ? formatAgentRunDateTime(node.session.lastActivityLocalDate, node.session.lastActivityTimeLabel)
          : "",
        directChildCount: Math.max(0, Math.min(1_000_000, node.directChildCount)),
        isCurrent: node.isCurrent,
        isSubagent: node.isSubagent,
        unavailableParent: node.unavailableParent,
        isPinned: Boolean(node.session && isSessionPinnedInLookup(pinnedSessions, node.session)),
        isBookmarked: Boolean(node.session && bookmarkedSessions.has(node.session.cacheKey)),
        hasTags: Boolean(annotation?.tags.length),
        hasNote: Boolean(annotation?.note.trim()),
      };
    });
    const model: CodexAgentRunsWebviewModel = {
      sessionCount: component.sessionCount,
      agentCount: component.agentCount,
      relationPartial: component.relationPartial,
      omittedCount: component.omittedCount,
      pinRevision: reusesRelation ? this.codexAgentRunPinRevisionByPanel.get(panel) ?? 0 : 0,
      nodes,
    };
    if (reusesRelation && previousSnapshot) {
      previousSnapshot.navigationTargetByNodeId = navigationTargetByNodeId;
      previousSnapshot.pinTargetByNodeId = pinTargetByNodeId;
      previousSnapshot.targets = targets;
      previousSnapshot.pinTargets = pinTargets;
    } else {
      this.codexAgentRunPinRevisionByPanel.set(panel, 0);
      this.codexAgentRunPinSequenceByPanel.delete(panel);
      this.codexAgentRunsSnapshotByPanel.set(panel, {
        generation,
        currentIdentityKey: session.identityKey,
        relationKey,
        navigationTargetByNodeId,
        pinTargetByNodeId,
        targets,
        pinTargets,
      });
    }
    this.postCodexAgentRunsMessage(panel, {
      type: "setCodexAgentRunsState",
      version: 1,
      generation,
      state: "ready",
      model,
      i18n: this.buildI18n(),
    }, "ready");
  }

  private publishPagedAgentRuns(panel: vscode.WebviewPanel, session: SessionSummary): void {
    if (session.source === "antigravity") return;
    const pager = this.codexAgentRuns.createComponentPager(
      session, t("codexAgentRuns.subagent"), t("codexAgentRuns.guardian"),
    );
    if (!pager || !hasAgentRunsRelation(pager.initial)) {
      const generation = this.nextCodexAgentRunsGeneration(panel);
      this.codexAgentRunsSnapshotByPanel.delete(panel);
      this.codexAgentRunPinSequenceByPanel.delete(panel);
      this.codexAgentRunPinRevisionByPanel.delete(panel);
      this.postCodexAgentRunsMessage(panel, {
        type: "setCodexAgentRunsState", version: 2, generation, state: "empty", i18n: this.buildI18n(),
      }, "empty");
      return;
    }
    const previous = this.codexAgentRunsSnapshotByPanel.get(panel);
    if (previous?.paging && previous.currentIdentityKey === session.identityKey && previous.relationKey === pager.relationKey) {
      previous.historyIndex = this.historyService.getIndex();
      previous.paging.lookupPager = pager;
      this.queuePagedAgentRunsDelivery(panel, previous);
      return;
    }

    const generation = this.nextCodexAgentRunsGeneration(panel);
    const snapshot: CodexAgentRunsPanelSnapshot = {
      generation, currentIdentityKey: session.identityKey, relationKey: pager.relationKey,
      historyIndex: this.historyService.getIndex(),
      navigationTargetByNodeId: new Map(), pinTargetByNodeId: new Map(), targets: new Map(), pinTargets: new Map(),
      paging: {
        historySource: session.source, pager, lookupPager: pager, pageRevision: 0,
        ...(pager.initial.omittedCount > 0 ? { continuationToken: createAgentRunsContinuationToken() } : {}),
        publishedNodeIds: new Set(), nodePageRevisions: new Map(), pinPageRevisions: new Map(),
        presentationSignatures: new Map(), presentationRevision: 0, latestRequestId: 0,
        delivery: {
          readyDelivered: false, deliveredPageRevision: 0, needsDelivery: true, inFlight: false,
          attempt: 0, retryAttempt: 0, pinSignatures: new Map(), pinRevisions: new Map(),
          presentationRevisions: new Map(), pinResults: new Map(),
        },
      },
    };
    this.codexAgentRunsSnapshotByPanel.set(panel, snapshot);
    this.codexAgentRunPinRevisionByPanel.set(panel, 0);
    this.codexAgentRunPinSequenceByPanel.delete(panel);
    this.queuePagedAgentRunsDelivery(panel, snapshot);
  }

  private mapPagedAgentRunsNodes(
    snapshot: CodexAgentRunsPanelSnapshot,
    sourceNodes: readonly CodexAgentComponentPagedNode[],
    pageRevision: number,
  ): CodexAgentRunsWebviewNode[] {
    const paging = snapshot.paging!;
    const navigationById = new Map(snapshot.navigationTargetByNodeId);
    const pinById = new Map(snapshot.pinTargetByNodeId);
    const targets = new Map(snapshot.targets);
    const pinTargets = new Map(snapshot.pinTargets);
    const pinned = buildPinnedSessionLookup(this.pinStore);
    const bookmarked = new Set(this.bookmarkStore.getAll().map((entry) => entry.sessionCacheKey));
    const mapped = sourceNodes.map((raw) => {
      const original = paging.pager.getNode(raw.id) ?? raw;
      const refreshed = paging.lookupPager.getNode(raw.id) ?? original;
      // Ordering and targets belong to the original generation, not to refreshed sort metadata.
      const node = { ...refreshed, orderIndex: original.orderIndex };
      const navigationTarget = node.session && !node.isCurrent
        ? navigationById.get(node.id) ?? `agent-run-${snapshot.generation}-${node.orderIndex}` : undefined;
      const actionTarget = node.session
        ? pinById.get(node.id) ?? `agent-pin-${snapshot.generation}-${node.orderIndex}` : undefined;
      if (navigationTarget && node.session) {
        navigationById.set(node.id, navigationTarget);
        targets.set(navigationTarget, node.session);
      }
      if (actionTarget && node.session) {
        pinById.set(node.id, actionTarget);
        pinTargets.set(actionTarget, node.session);
        if (!paging.pinPageRevisions.has(actionTarget)) paging.pinPageRevisions.set(actionTarget, pageRevision);
      }
      if (!paging.nodePageRevisions.has(node.id)) paging.nodePageRevisions.set(node.id, pageRevision);
      paging.publishedNodeIds.add(node.id);
      const annotation = node.session ? this.annotationStore.get(node.session.fsPath) : null;
      const fallback = t(node.unavailableParent ? "codexAgentRuns.parentUnavailable" : "codexAgentRuns.untitled");
      const titleIsCustom = Boolean(node.session?.customTitle);
      const sanitized = sanitizeAgentRunWebviewText(node.session?.displayTitle, fallback);
      const guardianTitle = node.session?.meta.codexAgent?.kind === "guardian" &&
        sanitized.startsWith("The following is the Codex agent history");
      const title = !titleIsCustom && (isSessionProtocolContextTitle(sanitized) || guardianTitle) ? fallback : sanitized;
      const value: CodexAgentRunsWebviewNode = {
        id: node.id, ...(node.parentId ? { parentId: node.parentId } : {}), orderIndex: node.orderIndex,
        ...(navigationTarget ? { navigationTarget } : {}), ...(actionTarget ? { actionTarget } : {}),
        title, titleIsCustom, taskLabel: node.isSubagent ? node.taskLabel : "",
        agentRole: node.isSubagent ? sanitizeAgentRunWebviewText(node.agentRole, "", 120) : "",
        started: node.session ? formatAgentRunDateTime(node.session.startedLocalDate, node.session.startedTimeLabel) : "",
        lastActivity: node.session ? formatAgentRunDateTime(node.session.lastActivityLocalDate, node.session.lastActivityTimeLabel) : "",
        directChildCount: Math.max(0, Math.min(1_000_000, node.directChildCount)),
        isCurrent: node.isCurrent, isSubagent: node.isSubagent, unavailableParent: node.unavailableParent,
        isPinned: Boolean(node.session && isSessionPinnedInLookup(pinned, node.session)),
        isBookmarked: Boolean(node.session && bookmarked.has(node.session.cacheKey)),
        hasTags: Boolean(annotation?.tags.length), hasNote: Boolean(annotation?.note.trim()),
      };
      return value;
    });
    snapshot.navigationTargetByNodeId = navigationById;
    snapshot.pinTargetByNodeId = pinById;
    snapshot.targets = targets;
    snapshot.pinTargets = pinTargets;
    return mapped;
  }

  private isCurrentPagedAgentRunsDelivery(panel: vscode.WebviewPanel, snapshot: CodexAgentRunsPanelSnapshot): boolean {
    const state = this.stateByPanel.get(panel);
    const current = state ? this.findPanelSessionByFsPath(state.fsPath) : undefined;
    return Boolean(snapshot.paging && this.codexAgentRunsSnapshotByPanel.get(panel) === snapshot &&
      this.agentRunsPagingCapablePanels.has(panel) && this.readyByPanel.get(panel) &&
      getConfig().agentRunsEnabled && this.codexAgentRuns.isPresentationEnabled() &&
      this.historyService.isCurrentIndexForConfig(getConfig()) && snapshot.historyIndex === this.historyService.getIndex() &&
      current?.identityKey === snapshot.currentIdentityKey && current.source === snapshot.paging.historySource);
  }

  private cancelPagedAgentRunsDelivery(panel: vscode.WebviewPanel): void {
    const delivery = this.codexAgentRunsSnapshotByPanel.get(panel)?.paging?.delivery;
    if (!delivery) return;
    if (delivery.retryTimer) clearTimeout(delivery.retryTimer);
    if (delivery.deadlineTimer) clearTimeout(delivery.deadlineTimer);
    delivery.retryTimer = undefined;
    delivery.deadlineTimer = undefined;
    delivery.attempt += 1;
    delivery.inFlight = false;
    delivery.needsDelivery = false;
  }

  private queuePagedAgentRunsDelivery(panel: vscode.WebviewPanel, snapshot: CodexAgentRunsPanelSnapshot): void {
    const delivery = snapshot.paging!.delivery;
    delivery.needsDelivery = true;
    delivery.retryAttempt = 0;
    if (delivery.retryTimer) clearTimeout(delivery.retryTimer);
    delivery.retryTimer = undefined;
    this.flushPagedAgentRunsDelivery(panel, snapshot);
  }

  private recoverUndeliveredPagedAgentRuns(panel: vscode.WebviewPanel): void {
    if (this.agentRunsPagingCapablePanels?.has(panel) &&
      this.codexAgentRunsSnapshotByPanel.get(panel)?.paging?.delivery.needsDelivery) {
      this.publishCodexAgentRuns(panel);
    }
  }

  private schedulePagedAgentRunsRetry(panel: vscode.WebviewPanel, snapshot: CodexAgentRunsPanelSnapshot): void {
    const delivery = snapshot.paging!.delivery;
    const delay = [250, 1000, 3000][delivery.retryAttempt++];
    if (delay === undefined || !this.isCurrentPagedAgentRunsDelivery(panel, snapshot)) return;
    if (delivery.retryTimer) clearTimeout(delivery.retryTimer);
    delivery.retryTimer = setTimeout(() => {
      delivery.retryTimer = undefined;
      this.flushPagedAgentRunsDelivery(panel, snapshot);
    }, delay);
    delivery.retryTimer.unref();
  }

  private flushPagedAgentRunsDelivery(panel: vscode.WebviewPanel, snapshot: CodexAgentRunsPanelSnapshot): void {
    const delivery = snapshot.paging!.delivery;
    if (delivery.inFlight || !this.isCurrentPagedAgentRunsDelivery(panel, snapshot)) return;
    let work: CodexAgentRunsDeliveryWork | undefined;
    try {
      work = this.createPagedAgentRunsDeliveryWork(panel, snapshot);
    } catch (error) {
      this.logger?.debug(`codexAgentRuns.prepareDelivery failed error=${sanitizeDebugError(error)}`);
      this.schedulePagedAgentRunsRetry(panel, snapshot);
      return;
    }
    if (!work) {
      delivery.needsDelivery = false;
      delivery.retryAttempt = 0;
      return;
    }
    const attempt = ++delivery.attempt;
    delivery.inFlight = true;
    const finish = (delivered: boolean): void => {
      if (this.codexAgentRunsSnapshotByPanel.get(panel) !== snapshot || delivery.attempt !== attempt || !delivery.inFlight) return;
      if (delivery.deadlineTimer) clearTimeout(delivery.deadlineTimer);
      delivery.deadlineTimer = undefined;
      delivery.inFlight = false;
      if (!this.isCurrentPagedAgentRunsDelivery(panel, snapshot)) {
        delivery.needsDelivery = true;
        return;
      }
      if (!delivered) {
        this.schedulePagedAgentRunsRetry(panel, snapshot);
        return;
      }
      work!.commit();
      delivery.retryAttempt = 0;
      this.flushPagedAgentRunsDelivery(panel, snapshot);
    };
    delivery.deadlineTimer = setTimeout(() => finish(false), 15000);
    delivery.deadlineTimer.unref();
    work.invalidate();
    void this.deliverPagedAgentRunsMessage(panel, work.message).then(finish);
  }

  private createPagedAgentRunsDeliveryWork(
    panel: vscode.WebviewPanel, snapshot: CodexAgentRunsPanelSnapshot,
  ): CodexAgentRunsDeliveryWork | undefined {
    const paging = snapshot.paging!;
    const delivery = paging.delivery;
    if (!delivery.readyDelivered) {
      const initial = paging.pager.initial;
      const nodes = this.mapPagedAgentRunsNodes(snapshot, initial.nodes, 0);
      const pinRevision = this.nextCodexAgentRunPinRevision(panel);
      const presentationRevision = ++paging.presentationRevision;
      return {
        message: {
          type: "setCodexAgentRunsState", version: 2, generation: snapshot.generation, state: "ready",
          model: {
            sessionCount: initial.sessionCount, agentCount: initial.agentCount, relationPartial: initial.relationPartial,
            omittedCount: initial.omittedCount, totalNodeCount: initial.totalNodeCount, pageRevision: 0,
            ...(paging.continuationToken ? { continuationToken: paging.continuationToken } : {}),
            pinRevision, presentationRevision, nodes,
          }, i18n: this.buildI18n(),
        },
        invalidate: () => this.invalidatePagedAgentRunsSnapshots(snapshot, {
          pin: { revision: pinRevision, targets: nodes.flatMap((node) => node.actionTarget ? [node.actionTarget] : []) },
          presentation: { revision: presentationRevision, nodeIds: nodes.map((node) => node.id) },
        }),
        commit: () => {
          delivery.readyDelivered = true;
          this.commitPagedAgentRunsNodeSnapshots(snapshot, nodes, pinRevision, presentationRevision);
        },
      };
    }
    const result = delivery.pinResults.entries().next().value as [string, Record<string, unknown>] | undefined;
    if (result) {
      const [target, message] = result;
      return { message, invalidate: () => {
        if (typeof message.isPinned === "boolean") {
          this.invalidatePagedAgentRunsSnapshots(snapshot, { pin: { revision: Number(message.pinRevision), targets: [target] } });
        }
      }, commit: () => {
        if (delivery.pinResults.get(target) === message) delivery.pinResults.delete(target);
        const revision = Number(message.pinRevision);
        if (typeof message.isPinned === "boolean" && Number.isSafeInteger(revision) &&
          (delivery.pinRevisions.get(target) ?? -1) <= revision) {
          delivery.pinRevisions.set(target, revision);
          delivery.pinSignatures.set(target, message.isPinned);
        }
      } };
    }
    const pinned = buildPinnedSessionLookup(this.pinStore);
    const pinStates: { target: string; isPinned: boolean }[] = [];
    let pinPage: number | undefined;
    for (const [target, session] of snapshot.pinTargets) {
      const page = paging.pinPageRevisions.get(target);
      if (page === undefined || page > delivery.deliveredPageRevision) continue;
      const isPinned = isSessionPinnedInLookup(pinned, session);
      if (delivery.pinSignatures.get(target) === isPinned) continue;
      if (pinPage === undefined) pinPage = page;
      if (page === pinPage) pinStates.push({ target, isPinned });
      if (pinStates.length === 500) break;
    }
    if (pinStates.length > 0) {
      const pinRevision = this.nextCodexAgentRunPinRevision(panel);
      return {
        message: { type: "setCodexAgentRunPinState", version: 2, generation: snapshot.generation,
          pinRevision, requiredPageRevision: pinPage, states: pinStates },
        invalidate: () => this.invalidatePagedAgentRunsSnapshots(snapshot, {
          pin: { revision: pinRevision, targets: pinStates.map((state) => state.target) },
        }),
        commit: () => {
          for (const state of pinStates) {
            if ((delivery.pinRevisions.get(state.target) ?? -1) > pinRevision) continue;
            delivery.pinRevisions.set(state.target, pinRevision);
            delivery.pinSignatures.set(state.target, state.isPinned);
          }
        },
      };
    }
    const source = Array.from(paging.publishedNodeIds, (id) => paging.lookupPager.getNode(id))
      .filter((node): node is CodexAgentComponentPagedNode => Boolean(node));
    const nodes = this.mapPagedAgentRunsNodes(snapshot, source, paging.pageRevision);
    const changed: { id: string; state: Record<string, unknown>; signature: string }[] = [];
    let presentationPage: number | undefined;
    for (const node of nodes) {
      const page = paging.nodePageRevisions.get(node.id)!;
      if (page > delivery.deliveredPageRevision) continue;
      const state = toAgentRunsPresentationState(node);
      const signature = JSON.stringify(state);
      if (paging.presentationSignatures.get(node.id) === signature) continue;
      if (presentationPage === undefined) presentationPage = page;
      if (page === presentationPage) changed.push({ id: node.id, state, signature });
      if (changed.length === 500) break;
    }
    if (changed.length < 1) return undefined;
    const presentationRevision = ++paging.presentationRevision;
    return {
      message: { type: "codexAgentRunsPresentationStates", version: 2, generation: snapshot.generation,
        presentationRevision, requiredPageRevision: presentationPage, states: changed.map((entry) => entry.state) },
      invalidate: () => this.invalidatePagedAgentRunsSnapshots(snapshot, {
        presentation: { revision: presentationRevision, nodeIds: changed.map((entry) => entry.id) },
      }),
      commit: () => {
        for (const entry of changed) {
          if ((delivery.presentationRevisions.get(entry.id) ?? -1) > presentationRevision) continue;
          delivery.presentationRevisions.set(entry.id, presentationRevision);
          paging.presentationSignatures.set(entry.id, entry.signature);
        }
      },
    };
  }

  private invalidatePagedAgentRunsSnapshots(
    snapshot: CodexAgentRunsPanelSnapshot,
    sent: {
      pin?: { revision: number; targets: readonly string[] };
      presentation?: { revision: number; nodeIds: readonly string[] };
    },
  ): void {
    const paging = snapshot.paging!;
    const delivery = paging.delivery;
    // Until dispatch is acknowledged, even a return to the last confirmed value must be projected again.
    if (sent.pin) {
      for (const target of sent.pin.targets) {
        if ((delivery.pinRevisions.get(target) ?? -1) > sent.pin.revision) continue;
        delivery.pinRevisions.set(target, sent.pin.revision);
        delivery.pinSignatures.delete(target);
      }
    }
    if (sent.presentation) {
      for (const id of sent.presentation.nodeIds) {
        if ((delivery.presentationRevisions.get(id) ?? -1) > sent.presentation.revision) continue;
        delivery.presentationRevisions.set(id, sent.presentation.revision);
        paging.presentationSignatures.delete(id);
      }
    }
  }

  private commitPagedAgentRunsNodeSnapshots(
    snapshot: CodexAgentRunsPanelSnapshot, nodes: readonly CodexAgentRunsWebviewNode[],
    pinRevision: number, presentationRevision: number,
  ): void {
    const paging = snapshot.paging!;
    const delivery = paging.delivery;
    for (const node of nodes) {
      if (node.actionTarget && (delivery.pinRevisions.get(node.actionTarget) ?? -1) <= pinRevision) {
        delivery.pinRevisions.set(node.actionTarget, pinRevision);
        delivery.pinSignatures.set(node.actionTarget, node.isPinned);
      }
      if ((delivery.presentationRevisions.get(node.id) ?? -1) <= presentationRevision) {
        delivery.presentationRevisions.set(node.id, presentationRevision);
        paging.presentationSignatures.set(node.id, JSON.stringify(toAgentRunsPresentationState(node)));
      }
    }
  }

  private deliverPagedAgentRunsMessage(panel: vscode.WebviewPanel, message: Record<string, unknown>): Promise<boolean> {
    try {
      return Promise.resolve(postLocalizedMessage(panel.webview, "chat", message,
        { historySource: this.stateByPanel.get(panel)?.historySource })).then((delivered) => delivered === true, (error) => {
          this.logger?.debug(`codexAgentRuns.delivery failed error=${sanitizeDebugError(error)}`);
          return false;
        });
    } catch (error) {
      this.logger?.debug(`codexAgentRuns.delivery failed error=${sanitizeDebugError(error)}`);
      return Promise.resolve(false);
    }
  }

  private handleAgentRunsMoreRequest(panel: vscode.WebviewPanel, msg: any, allowIndexRevalidation = true): void {
    const snapshot = this.codexAgentRunsSnapshotByPanel.get(panel);
    const paging = snapshot?.paging;
    const requestId = sanitizePositiveSequence(msg?.requestId);
    const basePageRevision = msg?.pageRevision;
    const cursor = typeof msg?.continuationToken === "string" && /^[a-f0-9]{48}$/u.test(msg.continuationToken)
      ? msg.continuationToken : "";
    const validEnvelope = msg?.version === 2 && requestId > 0 && Number.isSafeInteger(msg?.generation) &&
      Number.isSafeInteger(basePageRevision) && basePageRevision >= 0 && cursor &&
      Object.keys(msg).every((key) => ["type", "version", "generation", "pageRevision", "continuationToken", "requestId"].includes(key));
    const state = this.stateByPanel.get(panel);
    const current = state ? this.findPanelSessionByFsPath(state.fsPath) : undefined;
    const validSnapshot = snapshot && paging && this.agentRunsPagingCapablePanels?.has(panel) &&
      paging.delivery.readyDelivered &&
      this.readyByPanel.get(panel) && getConfig().agentRunsEnabled && this.codexAgentRuns.isPresentationEnabled() &&
      this.historyService.isCurrentIndexForConfig(getConfig()) && snapshot.generation === msg?.generation &&
      current?.identityKey === snapshot.currentIdentityKey && current.source === paging.historySource &&
      requestId >= paging.latestRequestId;
    const replay = paging?.lastResponse;
    const isReplay = Boolean(replay && replay.cursor === cursor && replay.basePageRevision === basePageRevision);
    const validContinuation = isReplay || (paging && paging.continuationToken === cursor &&
      paging.pageRevision === basePageRevision && requestId > paging.latestRequestId);
    if (!validEnvelope || !validSnapshot || !validContinuation || !snapshot || !paging) {
      this.postCodexAgentRunsMessage(panel, {
        type: "codexAgentRunsPage", version: 2, ok: false, generation: msg?.generation,
        requestId, basePageRevision, reason: "unavailable",
      }, "pageRejected");
      return;
    }
    if (snapshot.historyIndex !== this.historyService.getIndex()) {
      // Revalidate only an otherwise valid request, and never retry the refresh itself.
      if (allowIndexRevalidation) {
        try {
          this.publishCodexAgentRuns(panel);
        } catch {
          this.logger?.debug("codexAgentRuns.page revalidation failed");
          this.postCodexAgentRunsMessage(panel, {
            type: "codexAgentRunsPage", version: 2, ok: false, generation: snapshot.generation,
            requestId, basePageRevision, reason: "unavailable",
          }, "pageRejected");
          return;
        }
        this.handleAgentRunsMoreRequest(panel, msg, false);
        return;
      }
      this.postCodexAgentRunsMessage(panel, {
        type: "codexAgentRunsPage", version: 2, ok: false, generation: snapshot.generation,
        requestId, basePageRevision, reason: "unavailable",
      }, "pageRejected");
      return;
    }
    if (isReplay && replay) {
      paging.latestRequestId = requestId;
      this.postAgentRunsPage(panel, snapshot, replay, requestId);
      return;
    }
    try {
      const page = paging.pager.nextPage();
      if (page.nodes.length < 1 || page.nodes.length > 500 || page.totalNodeCount !== paging.pager.totalNodeCount ||
          page.omittedCount !== page.totalNodeCount - paging.publishedNodeIds.size - page.nodes.length ||
          page.nodes.some((node) => paging.publishedNodeIds.has(node.id))) throw new Error("Invalid agent page");
      const result: NonNullable<CodexAgentRunsPanelPaging["lastResponse"]> = {
        cursor, basePageRevision, pageRevision: basePageRevision + 1,
        nodeIds: page.nodes.map((node) => node.id), omittedCount: page.omittedCount,
        ...(page.omittedCount > 0 ? { continuationToken: createAgentRunsContinuationToken() } : {}),
      };
      paging.latestRequestId = requestId;
      paging.pageRevision = result.pageRevision;
      paging.continuationToken = result.continuationToken;
      paging.lastResponse = result;
      this.postAgentRunsPage(panel, snapshot, result, requestId);
    } catch (error) {
      this.logger?.debug(`codexAgentRuns.page failed error=${sanitizeDebugError(error)}`);
      this.postCodexAgentRunsMessage(panel, {
        type: "codexAgentRunsPage", version: 2, ok: false, generation: snapshot.generation,
        requestId, basePageRevision, reason: "unavailable",
      }, "pageFailed");
    }
  }

  private postAgentRunsPage(
    panel: vscode.WebviewPanel,
    snapshot: CodexAgentRunsPanelSnapshot,
    response: NonNullable<CodexAgentRunsPanelPaging["lastResponse"]>,
    requestId: number,
  ): void {
    const paging = snapshot.paging!;
    const source = response.nodeIds.map((id) => paging.lookupPager.getNode(id) ?? paging.pager.getNode(id));
    if (source.some((node) => !node)) {
      this.logger?.debug("codexAgentRuns.page missing-node");
      this.postCodexAgentRunsMessage(panel, {
        type: "codexAgentRunsPage", version: 2, ok: false, generation: snapshot.generation,
        requestId, basePageRevision: response.basePageRevision, reason: "unavailable",
      }, "pageFailed");
      return;
    }
    const nodes = this.mapPagedAgentRunsNodes(snapshot, source as CodexAgentComponentPagedNode[], response.pageRevision);
    const pinRevision = this.nextCodexAgentRunPinRevision(panel);
    const presentationRevision = ++paging.presentationRevision;
    this.invalidatePagedAgentRunsSnapshots(snapshot, {
      pin: { revision: pinRevision, targets: nodes.flatMap((node) => node.actionTarget ? [node.actionTarget] : []) },
      presentation: { revision: presentationRevision, nodeIds: nodes.map((node) => node.id) },
    });
    void this.deliverPagedAgentRunsMessage(panel, {
      type: "codexAgentRunsPage", version: 2, ok: true, generation: snapshot.generation,
      requestId, basePageRevision: response.basePageRevision, pageRevision: response.pageRevision,
      nodes, omittedCount: response.omittedCount,
      ...(response.continuationToken ? { continuationToken: response.continuationToken } : {}),
      pinRevision, presentationRevision,
    }).then((delivered) => {
      if (!delivered || this.codexAgentRunsSnapshotByPanel.get(panel) !== snapshot) return;
      // Transport acknowledgement remains valid for this generation even while its index is being refreshed.
      paging.delivery.deliveredPageRevision = Math.max(paging.delivery.deliveredPageRevision, response.pageRevision);
      if (this.isCurrentPagedAgentRunsDelivery(panel, snapshot)) {
        this.commitPagedAgentRunsNodeSnapshots(snapshot, nodes, pinRevision, presentationRevision);
      }
      this.queuePagedAgentRunsDelivery(panel, snapshot);
    });
  }

  private nextCodexAgentRunPinRevision(panel: vscode.WebviewPanel): number {
    const revision = (this.codexAgentRunPinRevisionByPanel.get(panel) ?? 0) + 1;
    this.codexAgentRunPinRevisionByPanel.set(panel, revision);
    return revision;
  }

  private postCodexAgentRunsMessage(
    panel: vscode.WebviewPanel,
    message: Record<string, unknown>,
    scope: string,
  ): void {
    let delivery: PromiseLike<boolean>;
    try {
      delivery = postLocalizedMessage(panel.webview, "chat", message, { historySource: this.stateByPanel.get(panel)?.historySource });
    } catch (error) {
      this.logger?.debug(`codexAgentRuns.${scope} delivery failed error=${sanitizeDebugError(error)}`);
      return;
    }
    void Promise.resolve(delivery).catch((error) => {
      this.logger?.debug(`codexAgentRuns.${scope} delivery failed error=${sanitizeDebugError(error)}`);
    });
  }

  private nextCodexAgentRunsGeneration(panel: vscode.WebviewPanel): number {
    this.cancelPagedAgentRunsDelivery(panel);
    const generation = (this.codexAgentRunsGenerationByPanel.get(panel) ?? 0) + 1;
    this.codexAgentRunsGenerationByPanel.set(panel, generation);
    return generation;
  }

  private async handleOpenCodexAgentRun(
    panel: vscode.WebviewPanel,
    msg: any,
    requestSequence: number,
  ): Promise<void> {
    if (!getConfig().agentRunsEnabled) {
      void vscode.window.showInformationMessage(t("codexAgentRuns.disabled"));
      return;
    }
    if (!this.codexAgentRuns.isPresentationEnabled()) {
      void vscode.window.showErrorMessage(t("codexAgentRuns.navigationUnavailable"));
      return;
    }
    const generation = Number(msg?.generation);
    const target = typeof msg?.target === "string" && msg.target.length <= 128 ? msg.target : "";
    const snapshot = this.codexAgentRunsSnapshotByPanel.get(panel);
    if (!snapshot || !Number.isSafeInteger(generation) || generation !== snapshot.generation || !target) {
      void vscode.window.showErrorMessage(t("codexAgentRuns.navigationUnavailable"));
      return;
    }
    const state = this.stateByPanel.get(panel);
    if (!state) {
      void vscode.window.showErrorMessage(t("codexAgentRuns.navigationUnavailable"));
      return;
    }
    const currentSession = this.findPanelSessionByFsPath(state.fsPath);
    if (!currentSession || currentSession.identityKey !== snapshot.currentIdentityKey) {
      void vscode.window.showErrorMessage(t("codexAgentRuns.navigationUnavailable"));
      return;
    }
    const session = snapshot.targets.get(target);
    if (!session || session.identityKey === snapshot.currentIdentityKey) {
      void vscode.window.showErrorMessage(t("codexAgentRuns.navigationUnavailable"));
      return;
    }
    if (
      requestSequence < 1 ||
      this.codexAgentRunNavigationSequenceByPanel.get(panel) !== requestSequence ||
      requestSequence <= (this.codexAgentRunNavigationClaimedSequenceByPanel.get(panel) ?? 0)
    ) {
      return;
    }
    this.codexAgentRunNavigationClaimedSequenceByPanel.set(panel, requestSequence);
    const showUnavailableIfLatest = (): void => {
      if (this.codexAgentRunNavigationSequenceByPanel.get(panel) === requestSequence) {
        void vscode.window.showErrorMessage(t("codexAgentRuns.navigationUnavailable"));
      }
    };
    const retention = this.buildTabModeState(panel);
    const isRequestCurrent = () =>
      this.buildTabModeState(panel).revision === retention.revision &&
      this.getTabMode(panel) === retention.mode &&
      this.isCurrentCodexAgentRunNavigation(panel, state, snapshot, generation, target, session, requestSequence);
    const [sourceFileAvailable, sessionFileAvailable] = await Promise.all([
      this.ensureSessionFileAvailable(state.fsPath),
      this.ensureSessionFileAvailable(session.fsPath),
    ]);
    if (!isRequestCurrent()) {
      showUnavailableIfLatest();
      return;
    }
    if (!sourceFileAvailable) {
      await this.handleMissingSession(panel, state.fsPath);
      return;
    }
    if (!sessionFileAvailable) {
      void vscode.window.showErrorMessage(t("codexAgentRuns.sessionMissing"));
      try {
        await this.onMissingSession?.(session.fsPath);
      } catch (error) {
        this.logger?.debug(`codexAgentRuns missing-session refresh failed error=${sanitizeDebugError(error)}`);
      }
      return;
    }
    await this.openSessionPreferExisting(session, {
      fallbackKind: retention.mode === "temporary" ? "newTemporary" : "session",
      preserveFocus: false,
      isRequestCurrent,
    });
  }

  private async handleToggleCodexAgentRunPin(
    panel: vscode.WebviewPanel,
    msg: any,
    requestSequence: number,
  ): Promise<void> {
    const generation = Number(msg?.generation);
    const target = typeof msg?.target === "string" && msg.target.length <= 128 ? msg.target : "";
    const desiredPinned = typeof msg?.desiredPinned === "boolean" ? msg.desiredPinned : undefined;
    const snapshot = this.codexAgentRunsSnapshotByPanel.get(panel);
    const state = this.stateByPanel.get(panel);
    const session = target ? snapshot?.pinTargets.get(target) : undefined;
    if (
      !getConfig().agentRunsEnabled ||
      !this.codexAgentRuns.isPresentationEnabled() ||
      !snapshot ||
      !state ||
      !session ||
      !Number.isSafeInteger(generation) ||
      generation !== snapshot.generation ||
      desiredPinned === undefined ||
      requestSequence < 1
    ) {
      this.postCodexAgentRunPinResult(panel, generation, target, requestSequence, false);
      if (snapshot && this.readyByPanel.get(panel)) this.publishCodexAgentRuns(panel);
      return;
    }

    const requests = this.codexAgentRunPinSequenceByPanel.get(panel) ?? new Map<string, number>();
    const latestRequest = requests.get(target) ?? 0;
    if (requestSequence <= latestRequest) {
      this.postCodexAgentRunPinResult(
        panel,
        generation,
        target,
        requestSequence,
        false,
        isSessionPinned(this.pinStore, session),
      );
      return;
    }
    requests.set(target, requestSequence);
    this.codexAgentRunPinSequenceByPanel.set(panel, requests);

    const [sourceFileAvailable, targetFileAvailable] = await Promise.all([
      this.ensureSessionFileAvailable(state.fsPath),
      this.ensureSessionFileAvailable(session.fsPath),
    ]);
    if (!this.isCurrentCodexAgentRunPinRequest(
      panel,
      state,
      snapshot,
      generation,
      target,
      session,
      requestSequence,
    )) {
      this.postCodexAgentRunPinResult(panel, generation, target, requestSequence, false);
      return;
    }
    if (!sourceFileAvailable) {
      this.postCodexAgentRunPinResult(panel, generation, target, requestSequence, false);
      await this.handleMissingSession(panel, state.fsPath);
      return;
    }
    if (!targetFileAvailable) {
      this.postCodexAgentRunPinResult(panel, generation, target, requestSequence, false);
      void vscode.window.showErrorMessage(t("codexAgentRuns.sessionMissing"));
      try {
        await this.onMissingSession?.(session.fsPath);
      } catch (error) {
        this.logger?.debug(`codexAgentRuns pin missing-session refresh failed error=${sanitizeDebugError(error)}`);
      }
      return;
    }

    const pinnedBefore = isSessionPinned(this.pinStore, session);
    try {
      if (pinnedBefore !== desiredPinned) {
        await vscode.commands.executeCommand(
          desiredPinned ? "codexHistoryViewer.pinSession" : "codexHistoryViewer.unpinSession",
          { fsPath: session.fsPath, identityKey: session.identityKey },
        );
      }
      const isPinned = isSessionPinned(this.pinStore, session);
      if (pinnedBefore === desiredPinned || isPinned !== desiredPinned) {
        this.publishCodexAgentRunPinState(panel);
      }
      this.postCodexAgentRunPinResult(
        panel,
        generation,
        target,
        requestSequence,
        isPinned === desiredPinned,
        isPinned,
      );
      if (isPinned !== desiredPinned) {
        void vscode.window.showErrorMessage(t("codexAgentRuns.pinFailed"));
      }
    } catch (error) {
      this.logger?.debug(`codexAgentRuns pin update failed error=${sanitizeDebugError(error)}`);
      this.publishCodexAgentRunPinState(panel);
      this.postCodexAgentRunPinResult(
        panel,
        generation,
        target,
        requestSequence,
        false,
        isSessionPinned(this.pinStore, session),
      );
      void vscode.window.showErrorMessage(t("codexAgentRuns.pinFailed"));
    }
  }

  private isCurrentCodexAgentRunPinRequest(
    panel: vscode.WebviewPanel,
    requestState: ChatPanelState,
    requestSnapshot: CodexAgentRunsPanelSnapshot,
    generation: number,
    target: string,
    session: SessionSummary,
    requestSequence: number,
  ): boolean {
    const snapshot = this.codexAgentRunsSnapshotByPanel.get(panel);
    const state = this.stateByPanel.get(panel);
    const currentSession = state ? this.findPanelSessionByFsPath(state.fsPath) : undefined;
    return Boolean(
      this.codexAgentRuns.isPresentationEnabled() &&
      (!requestSnapshot.paging || (requestSnapshot.historyIndex === this.historyService.getIndex() &&
        requestSnapshot.paging.historySource === currentSession?.source &&
        this.historyService.isCurrentIndexForConfig(getConfig()))) &&
      snapshot === requestSnapshot &&
      snapshot.generation === generation &&
      isSameCodexAgentRunTarget(snapshot.pinTargets.get(target), session) &&
      this.codexAgentRunPinSequenceByPanel.get(panel)?.get(target) === requestSequence &&
      state &&
      normalizeCacheKey(state.fsPath) === normalizeCacheKey(requestState.fsPath) &&
      currentSession?.identityKey === snapshot.currentIdentityKey,
    );
  }

  private postCodexAgentRunPinResult(
    panel: vscode.WebviewPanel,
    generation: number,
    target: string,
    requestId: number,
    success: boolean,
    isPinned?: boolean,
  ): void {
    const snapshot = this.codexAgentRunsSnapshotByPanel.get(panel);
    const paging = snapshot?.generation === generation ? snapshot.paging : undefined;
    const pinRevision = paging && isPinned !== undefined
      ? this.nextCodexAgentRunPinRevision(panel)
      : this.codexAgentRunPinRevisionByPanel.get(panel) ?? 0;
    const message = {
      type: "codexAgentRunPinResult",
      version: this.agentRunsPagingCapablePanels?.has(panel) ? 2 : 1,
      generation,
      target,
      requestId,
      success,
      ...(paging ? { pinRevision, requiredPageRevision: paging.pinPageRevisions.get(target) ?? 0 } : {}),
      ...(isPinned !== undefined ? { isPinned } : {}),
    };
    if (paging && snapshot && snapshot.pinTargets.has(target)) {
      const previous = paging.delivery.pinResults.get(target);
      if (!previous || Number(previous.requestId) <= requestId) paging.delivery.pinResults.set(target, message);
      this.queuePagedAgentRunsDelivery(panel, snapshot);
    } else {
      this.postCodexAgentRunsMessage(panel, message, "pinResult");
    }
  }

  private isCurrentCodexAgentRunNavigation(
    panel: vscode.WebviewPanel,
    requestState: ChatPanelState,
    requestSnapshot: CodexAgentRunsPanelSnapshot,
    generation: number,
    target: string,
    session: SessionSummary,
    requestSequence: number,
  ): boolean {
    const snapshot = this.codexAgentRunsSnapshotByPanel.get(panel);
    const state = this.stateByPanel.get(panel);
    const currentSession = state ? this.findPanelSessionByFsPath(state.fsPath) : undefined;
    return Boolean(
      this.codexAgentRuns.isPresentationEnabled() &&
      (!requestSnapshot.paging || (requestSnapshot.historyIndex === this.historyService.getIndex() &&
        requestSnapshot.paging.historySource === currentSession?.source &&
        this.historyService.isCurrentIndexForConfig(getConfig()))) &&
      snapshot === requestSnapshot &&
      snapshot.generation === generation &&
      isSameCodexAgentRunTarget(snapshot.targets.get(target), session) &&
      this.codexAgentRunNavigationSequenceByPanel.get(panel) === requestSequence &&
      state &&
      normalizeCacheKey(state.fsPath) === normalizeCacheKey(requestState.fsPath) &&
      currentSession?.identityKey === snapshot.currentIdentityKey,
    );
  }

  private scheduleBranchNavigation(
    panel: vscode.WebviewPanel,
    codexSupersededRetryCount = 0,
  ): void {
    const state = this.stateByPanel.get(panel);
    const session = state ? this.findPanelSessionByFsPath(state.fsPath) : undefined;
    const presentationSessionKey = state && session
      ? buildBranchPresentationSessionKey(state, session)
      : "";
    const preservesCurrentPresentation = Boolean(
      presentationSessionKey &&
      this.branchSnapshotByPanel.has(panel) &&
      this.branchPresentationSessionKeyByPanel.get(panel) === presentationSessionKey,
    );
    this.cancelBranchNavigation(panel);
    const generation = (this.branchGenerationByPanel.get(panel) ?? 0) + 1;
    this.branchGenerationByPanel.set(panel, generation);
    if (!preservesCurrentPresentation) {
      this.branchSnapshotByPanel.delete(panel);
      this.branchPresentationSessionKeyByPanel.delete(panel);
      this.branchHistoryGenerationByPanel.delete(panel);
    }
    const historyGeneration = this.historyService.getIndexGeneration();
    const config = getConfig();
    const enabled =
      Boolean(session && (session.source === "claude" || session.source === "codex")) &&
      config.branchNavigationEnabled;
    if (!state || !session || !enabled) {
      this.branchSnapshotByPanel.delete(panel);
      this.branchPresentationSessionKeyByPanel.delete(panel);
      this.branchHistoryGenerationByPanel.delete(panel);
      void postLocalizedMessage(panel.webview, "chat", { type: "branchNavigationDisabled", generation });
      return;
    }

    const cancellation = new vscode.CancellationTokenSource();
    this.branchCancellationByPanel.set(panel, cancellation);
    if (!preservesCurrentPresentation) {
      void postLocalizedMessage(panel.webview, "chat", { type: "branchNavigationPending", generation });
    }
    if (session.source === "codex") {
      void this.codexForkNavigation.load(session, {
        shouldContinue: () =>
          this.isCurrentBranchPanelRequest(
            panel,
            state.fsPath,
            generation,
            cancellation,
          ),
      }).then((snapshot) => {
        const snapshotHistoryGeneration = snapshot.indexGeneration;
        if (
          !this.isCurrentBranchRequest(
            panel,
            state.fsPath,
            generation,
            snapshotHistoryGeneration,
            cancellation,
          )
        ) {
          return;
        }
        this.publishBranchNavigation(
          panel,
          snapshot,
          generation,
          false,
          snapshotHistoryGeneration,
        );
      }).catch((error) => {
        if (
          !this.isCurrentBranchPanelRequest(
            panel,
            state.fsPath,
            generation,
            cancellation,
          )
        ) {
          return;
        }
        if (
          error instanceof CodexForkNavigationSupersededError &&
          codexSupersededRetryCount < 1
        ) {
          this.scheduleBranchNavigation(panel, codexSupersededRetryCount + 1);
          return;
        }
        this.logger?.debug(
          formatDebugFields("codexFork navigation failed", {
            session: safeDebugBasename(state.fsPath),
            error: sanitizeDebugError(error),
          }),
        );
        this.branchSnapshotByPanel.delete(panel);
        this.branchPresentationSessionKeyByPanel.delete(panel);
        this.branchHistoryGenerationByPanel.delete(panel);
        void postLocalizedMessage(panel.webview, "chat", {
          type: "branchNavigationError",
          generation,
          message: t("codexForks.loadFailed"),
        });
      }).finally(() => {
        if (this.branchCancellationByPanel.get(panel) === cancellation) {
          this.branchCancellationByPanel.delete(panel);
        }
        cancellation.dispose();
      });
      return;
    }

    void this.branchNavigation.load(session, {
      token: cancellation.token,
      onStoredSnapshot: (snapshot) => {
        if (preservesCurrentPresentation) return;
        if (
          !this.isCurrentBranchRequest(
            panel,
            state.fsPath,
            generation,
            historyGeneration,
            cancellation,
          )
        ) {
          return;
        }
        this.publishBranchNavigation(panel, snapshot, generation, true, historyGeneration);
      },
    }).then((snapshot) => {
      if (
        !this.isCurrentBranchRequest(
          panel,
          state.fsPath,
          generation,
          historyGeneration,
          cancellation,
        )
      ) {
        return;
      }
      this.publishBranchNavigation(panel, snapshot, generation, false, historyGeneration);
    }).catch((error) => {
      if (
        !this.isCurrentBranchRequest(
          panel,
          state.fsPath,
          generation,
          historyGeneration,
          cancellation,
        )
      ) {
        return;
      }
      this.logger?.debug(
        formatDebugFields("claudeBranch navigation failed", {
          session: safeDebugBasename(state.fsPath),
          error: sanitizeDebugError(error),
        }),
      );
      this.branchSnapshotByPanel.delete(panel);
      this.branchPresentationSessionKeyByPanel.delete(panel);
      this.branchHistoryGenerationByPanel.delete(panel);
      void postLocalizedMessage(panel.webview, "chat", {
        type: "branchNavigationError",
        generation,
        message: t("claudeBranches.loadFailed"),
      });
    }).finally(() => {
      if (this.branchCancellationByPanel.get(panel) === cancellation) {
        this.branchCancellationByPanel.delete(panel);
      }
      cancellation.dispose();
    });
  }

  private publishBranchNavigation(
    panel: vscode.WebviewPanel,
    snapshot: BranchNavigationSnapshot,
    generation: number,
    checkingLatest: boolean,
    historyGeneration = this.branchHistoryGenerationByPanel.get(panel),
  ): void {
    const state = this.stateByPanel.get(panel);
    if (!state) return;
    const activeSession = this.findPanelSessionByFsPath(state.fsPath);
    if (
      !getConfig().branchNavigationEnabled ||
      this.branchGenerationByPanel.get(panel) !== generation ||
      historyGeneration === undefined ||
      this.historyService.getIndexGeneration() !== historyGeneration ||
      !activeSession ||
      (isCodexForkNavigationSnapshot(snapshot)
        ? activeSession.source !== "codex"
        : activeSession.source !== "claude")
    ) {
      return;
    }
    const activeSessionCacheKey = activeSession.cacheKey;
    const navigation = isCodexForkNavigationSnapshot(snapshot)
      ? buildCodexForkChatBranchNavigationModel(
          snapshot,
          activeSessionCacheKey,
          generation,
          this.userMessageIndexesByPanel.get(panel),
          state.revealMessageIndex,
        )
      : buildClaudeChatBranchNavigationModel(
          snapshot,
          activeSessionCacheKey,
          generation,
          this.userMessageIndexesByPanel.get(panel),
          state.revealMessageIndex,
        );
    this.branchSnapshotByPanel.set(panel, snapshot);
    this.branchPresentationSessionKeyByPanel.set(
      panel,
      buildBranchPresentationSessionKey(state, activeSession),
    );
    this.branchHistoryGenerationByPanel.set(panel, historyGeneration);
    void postLocalizedMessage(panel.webview, "chat", {
      type: "branchNavigation",
      navigation,
      checkingLatest,
      i18n: this.buildI18n(),
    }, { historySource: activeSession.source });
  }

  private handleClaudeBranchOverlayPageRequest(panel: vscode.WebviewPanel, msg: any): void {
    const snapshot = this.branchSnapshotByPanel.get(panel);
    const state = this.stateByPanel.get(panel);
    const generation = sanitizeBranchGeneration(msg?.generation);
    if (
      !getConfig().branchNavigationEnabled ||
      !snapshot ||
      !state ||
      generation !== this.branchGenerationByPanel.get(panel) ||
      this.branchHistoryGenerationByPanel.get(panel) !== this.historyService.getIndexGeneration()
    ) {
      return;
    }
    const session = this.findPanelSessionByFsPath(state.fsPath);
    if (
      !session ||
      (isCodexForkNavigationSnapshot(snapshot)
        ? session.source !== "codex"
        : session.source !== "claude")
    ) {
      return;
    }
    const cursor = sanitizeBranchCursor(msg?.cursor);
    const focusGroupId = sanitizeBranchModelId(msg?.groupId);
    if (!cursor && !focusGroupId) {
      void postLocalizedMessage(panel.webview, "chat", { type: "branchTreePageError", generation });
      return;
    }
    const options = {
      ...(cursor ? { cursor } : {}),
      ...(focusGroupId ? { focusGroupId } : {}),
      activeChatMessageIndex: state.revealMessageIndex,
    };
    const overlay = isCodexForkNavigationSnapshot(snapshot)
      ? buildCodexForkBranchOverlayPage(snapshot, session.cacheKey, generation, options)
      : buildClaudeBranchOverlayPage(snapshot, session.cacheKey, generation, options);
    void postLocalizedMessage(panel.webview, "chat", { type: "branchTreePage", generation, overlay });
  }

  private handleClaudeBranchChoicePageRequest(panel: vscode.WebviewPanel, msg: any): void {
    const snapshot = this.branchSnapshotByPanel.get(panel);
    const state = this.stateByPanel.get(panel);
    const generation = sanitizeBranchGeneration(msg?.generation);
    if (
      !getConfig().branchNavigationEnabled ||
      !snapshot ||
      !state ||
      generation !== this.branchGenerationByPanel.get(panel) ||
      this.branchHistoryGenerationByPanel.get(panel) !== this.historyService.getIndexGeneration()
    ) {
      return;
    }
    const session = this.findPanelSessionByFsPath(state.fsPath);
    if (
      !session ||
      (isCodexForkNavigationSnapshot(snapshot)
        ? session.source !== "codex"
        : session.source !== "claude")
    ) {
      return;
    }
    const groupId = sanitizeBranchModelId(msg?.groupId);
    const cursor = sanitizeBranchCursor(msg?.cursor);
    if (!groupId || !cursor) {
      void postLocalizedMessage(panel.webview, "chat", { type: "branchTreePageError", generation });
      return;
    }
    const group = isCodexForkNavigationSnapshot(snapshot)
      ? buildCodexForkBranchChoicePage(
          snapshot,
          session.cacheKey,
          groupId,
          cursor,
          state.revealMessageIndex,
        )
      : buildClaudeBranchChoicePage(
          snapshot,
          session.cacheKey,
          groupId,
          cursor,
          state.revealMessageIndex,
        );
    if (!group) {
      void postLocalizedMessage(panel.webview, "chat", { type: "branchTreePageError", generation });
      return;
    }
    void postLocalizedMessage(panel.webview, "chat", { type: "branchTreeChoicePage", generation, group });
  }

  private isCurrentBranchRequest(
    panel: vscode.WebviewPanel,
    fsPath: string,
    generation: number,
    historyGeneration: number,
    cancellation: vscode.CancellationTokenSource,
  ): boolean {
    return (
      this.isCurrentBranchPanelRequest(panel, fsPath, generation, cancellation) &&
      this.historyService.getIndexGeneration() === historyGeneration
    );
  }

  private isCurrentBranchPanelRequest(
    panel: vscode.WebviewPanel,
    fsPath: string,
    generation: number,
    cancellation: vscode.CancellationTokenSource,
  ): boolean {
    const state = this.stateByPanel.get(panel);
    const session = state ? this.findPanelSessionByFsPath(state.fsPath) : undefined;
    return Boolean(
      state &&
      session &&
      (session.source === "claude" || session.source === "codex") &&
      getConfig().branchNavigationEnabled &&
      !cancellation.token.isCancellationRequested &&
      this.branchGenerationByPanel.get(panel) === generation &&
      normalizeCacheKey(state.fsPath) === normalizeCacheKey(fsPath),
    );
  }

  private cancelBranchNavigation(panel: vscode.WebviewPanel): void {
    const cancellation = this.branchCancellationByPanel.get(panel);
    cancellation?.cancel();
    cancellation?.dispose();
    this.branchCancellationByPanel.delete(panel);
  }

  private async handleClaudeBranchSwitch(
    panel: vscode.WebviewPanel,
    msg: any,
    requestSequence: number,
  ): Promise<void> {
    const snapshot = this.branchSnapshotByPanel.get(panel);
    const state = this.stateByPanel.get(panel);
    const activeSource = state ? this.findPanelSessionByFsPath(state.fsPath)?.source : undefined;
    const fail = (
      message = t(activeSource === "codex" ? "codexForks.switchFailed" : "claudeBranches.switchFailed"),
    ): void => {
      if (this.branchSwitchSequenceByPanel.get(panel) !== requestSequence) return;
      void postLocalizedMessage(panel.webview, "chat", {
        type: "branchSwitchFailed",
        requestId: requestSequence,
        message,
      });
    };
    if (!snapshot || !state) {
      fail();
      return;
    }
    const historyGeneration = this.branchHistoryGenerationByPanel.get(panel);
    if (
      historyGeneration === undefined ||
      historyGeneration !== this.historyService.getIndexGeneration()
    ) {
      fail();
      return;
    }
    if (isCodexForkNavigationSnapshot(snapshot)) {
      await this.handleCodexForkSwitch(
        panel,
        msg,
        requestSequence,
        state,
        snapshot,
        historyGeneration,
      );
      return;
    }
    if (!getConfig().branchNavigationEnabled) {
      fail();
      return;
    }
    const claudeSnapshot = snapshot as ClaudeBranchNavigationSnapshot;
    const generation = sanitizeBranchGeneration(msg?.generation);
    if (generation !== this.branchGenerationByPanel.get(panel)) {
      fail();
      return;
    }
    const groupId = sanitizeBranchModelId(msg?.groupId);
    const choiceId = sanitizeBranchModelId(msg?.choiceId);
    const occurrenceId = sanitizeBranchOccurrenceId(msg?.occurrenceId);
    const group = claudeSnapshot.model.groups.find((candidate) => candidate.id === groupId);
    const choice = group?.choices.find((candidate) => candidate.id === choiceId);
    if (!group || !choice) {
      fail();
      return;
    }
    const targetOccurrenceId = occurrenceId || (choice.occurrenceIds.length === 1 ? choice.occurrenceIds[0]! : "");
    const activeSession = this.findPanelSessionByFsPath(state.fsPath);
    if (
      !targetOccurrenceId ||
      !choice.occurrenceIds.includes(targetOccurrenceId) ||
      !activeSession ||
      activeSession.source !== "claude" ||
      !isClaudeBranchTargetInActiveLineage(
        claudeSnapshot,
        activeSession.cacheKey,
        groupId,
        choiceId,
        targetOccurrenceId,
        state.revealMessageIndex,
      )
    ) {
      fail();
      return;
    }
    const occurrence = claudeSnapshot.occurrenceById.get(targetOccurrenceId);
    if (!occurrence || occurrence.chatMessageIndex < 1) {
      fail();
      return;
    }
    const targetKind =
      msg?.targetKind === "historyFirst" ||
      msg?.targetKind === "preBranch" ||
      msg?.targetKind === "historyEnd"
        ? msg.targetKind
        : "branchStart";
    const entry = claudeSnapshot.entryByCacheKey.get(occurrence.sessionCacheKey);
    const targetAnchor =
      targetKind === "historyFirst"
        ? entry?.claudeMessageBounds?.first
        : targetKind === "preBranch"
          ? occurrence.previousVisibleMessage
          : targetKind === "historyEnd"
            ? entry?.claudeMessageBounds?.last
            : occurrence;
    const revealMessageIndex = targetAnchor?.chatMessageIndex;
    if (typeof revealMessageIndex !== "number" || !Number.isSafeInteger(revealMessageIndex) || revealMessageIndex < 1) {
      fail();
      return;
    }
    const direction = msg?.direction === "previous" ? "previous" : msg?.direction === "next" ? "next" : "direct";
    const session = this.historyService.getIndex().byCacheKey.get(occurrence.sessionCacheKey) ??
      this.historyService.getIndex().byIdentityKey.get(occurrence.sessionIdentityKey);
    if (
      requestSequence < 1 ||
      this.branchSwitchSequenceByPanel.get(panel) !== requestSequence ||
      requestSequence <= (this.branchSwitchClaimedSequenceByPanel.get(panel) ?? 0)
    ) {
      return;
    }
    this.branchSwitchClaimedSequenceByPanel.set(panel, requestSequence);
    if (!session || session.source !== "claude") {
      fail(t("claudeBranches.sessionMissing"));
      return;
    }
    const request: BranchSwitchRequest = {
      state,
      snapshot: claudeSnapshot,
      generation,
      historyGeneration,
      requestSequence,
    };
    const sourceFileAvailable = await this.ensureSessionFileAvailable(state.fsPath);
    if (!this.isCurrentClaudeBranchSwitchRequest(panel, request)) {
      this.cancelClaudeBranchSwitchIfLatest(panel, request);
      return;
    }
    if (!sourceFileAvailable) {
      await this.handleMissingSession(panel, state.fsPath);
      return;
    }
    if (normalizeCacheKey(session.fsPath) === normalizeCacheKey(state.fsPath)) {
      this.revealBranchMessageInCurrentPanel(panel, state, claudeSnapshot, generation, requestSequence, revealMessageIndex);
      return;
    }
    const switched = await this.switchBranchPanelToSession(
      panel,
      session,
      revealMessageIndex,
      direction,
      request,
    );
    if (switched) {
      void postLocalizedMessage(panel.webview, "chat", {
        type: "branchSwitchSucceeded",
        requestId: requestSequence,
        messageIndex: revealMessageIndex,
      });
    }
  }

  private async handleCodexForkSwitch(
    panel: vscode.WebviewPanel,
    msg: any,
    requestSequence: number,
    state: ChatPanelState,
    snapshot: CodexForkNavigationSnapshot,
    historyGeneration: number,
  ): Promise<void> {
    const fail = (message = t("codexForks.switchFailed")): void => {
      if (this.branchSwitchSequenceByPanel.get(panel) !== requestSequence) return;
      void postLocalizedMessage(panel.webview, "chat", {
        type: "branchSwitchFailed",
        requestId: requestSequence,
        message,
      });
    };
    if (!getConfig().branchNavigationEnabled) {
      fail();
      return;
    }
    const generation = sanitizeBranchGeneration(msg?.generation);
    if (generation !== this.branchGenerationByPanel.get(panel)) {
      fail();
      return;
    }
    const groupId = sanitizeBranchModelId(msg?.groupId);
    const choiceId = sanitizeBranchModelId(msg?.choiceId);
    const occurrenceId = sanitizeBranchOccurrenceId(msg?.occurrenceId);
    const group = snapshot.groups.find((candidate) => candidate.id === groupId);
    const choice = group?.choices.find((candidate) => candidate.id === choiceId);
    const targetOccurrenceId = occurrenceId || choice?.occurrence.id || "";
    const activeSession = this.findPanelSessionByFsPath(state.fsPath);
    if (
      !group ||
      !choice ||
      targetOccurrenceId !== choice.occurrence.id ||
      !activeSession ||
      activeSession.source !== "codex" ||
      !isCodexForkTargetInActiveLineage(
        snapshot,
        activeSession.cacheKey,
        groupId,
        choiceId,
        targetOccurrenceId,
        state.revealMessageIndex,
      )
    ) {
      fail();
      return;
    }
    const targetKind =
      msg?.targetKind === "historyFirst" ||
      msg?.targetKind === "preBranch" ||
      msg?.targetKind === "historyEnd"
        ? msg.targetKind
        : "branchStart";
    const targetAnchor =
      targetKind === "historyFirst"
        ? choice.occurrence.historyFirst
        : targetKind === "preBranch"
          ? choice.occurrence.preBranch
          : targetKind === "historyEnd"
            ? choice.occurrence.historyEnd
            : choice.occurrence.branchStart;
    const revealMessageIndex = targetAnchor?.chatMessageIndex;
    if (
      typeof revealMessageIndex !== "number" ||
      !Number.isSafeInteger(revealMessageIndex) ||
      revealMessageIndex < 1
    ) {
      fail();
      return;
    }
    if (
      requestSequence < 1 ||
      this.branchSwitchSequenceByPanel.get(panel) !== requestSequence ||
      requestSequence <= (this.branchSwitchClaimedSequenceByPanel.get(panel) ?? 0)
    ) {
      return;
    }
    this.branchSwitchClaimedSequenceByPanel.set(panel, requestSequence);
    const request: BranchSwitchRequest = {
      state,
      snapshot,
      generation,
      historyGeneration,
      requestSequence,
    };
    const [sourceFileAvailable, resolved] = await Promise.all([
      this.ensureSessionFileAvailable(state.fsPath),
      this.codexForkNavigation.validateTarget(
        snapshot,
        activeSession.cacheKey,
        groupId,
        choiceId,
        targetOccurrenceId,
        state.revealMessageIndex,
      ),
    ]);
    if (!this.isCurrentClaudeBranchSwitchRequest(panel, request)) {
      this.cancelClaudeBranchSwitchIfLatest(panel, request);
      return;
    }
    if (!sourceFileAvailable) {
      await this.handleMissingSession(panel, state.fsPath);
      return;
    }
    if (!resolved || resolved.session.source !== "codex") {
      fail();
      return;
    }
    const direction =
      msg?.direction === "previous" ? "previous" : msg?.direction === "next" ? "next" : "direct";
    const validateResolvedTarget = async (): Promise<boolean> => {
      const revalidated = await this.codexForkNavigation.validateTarget(
        snapshot,
        activeSession.cacheKey,
        groupId,
        choiceId,
        targetOccurrenceId,
        state.revealMessageIndex,
      );
      return Boolean(
        revalidated &&
        revalidated.session.cacheKey === resolved.session.cacheKey &&
        revalidated.session.identityKey === resolved.session.identityKey &&
        normalizeCacheKey(revalidated.session.fsPath) === normalizeCacheKey(resolved.session.fsPath),
      );
    };
    if (normalizeCacheKey(resolved.session.fsPath) === normalizeCacheKey(state.fsPath)) {
      const targetStillValid = await validateResolvedTarget();
      if (!this.isCurrentClaudeBranchSwitchRequest(panel, request)) {
        this.cancelClaudeBranchSwitchIfLatest(panel, request);
        return;
      }
      if (!targetStillValid) {
        fail();
        return;
      }
      this.revealBranchMessageInCurrentPanel(panel, state, snapshot, generation, requestSequence, revealMessageIndex);
      return;
    }
    const switched = await this.switchBranchPanelToSession(
      panel,
      resolved.session,
      revealMessageIndex,
      direction,
      request,
      validateResolvedTarget,
    );
    if (switched) {
      void postLocalizedMessage(panel.webview, "chat", {
        type: "branchSwitchSucceeded",
        requestId: requestSequence,
        messageIndex: revealMessageIndex,
      });
    }
  }

  private revealBranchMessageInCurrentPanel(
    panel: vscode.WebviewPanel,
    state: ChatPanelState,
    snapshot: BranchNavigationSnapshot,
    generation: number,
    requestId: number,
    messageIndex: number,
  ): void {
    const navigationDelivery: ChatPanelNavigationDelivery = { explicit: true, delivered: false };
    this.stateByPanel.set(panel, {
      ...state,
      revealMessageIndex: messageIndex,
      revealTarget: undefined,
      pageSearchSeed: undefined,
      navigationDelivery,
    });
    this.publishBranchNavigation(panel, snapshot, generation, false);
    void this.trackNavigationDelivery(panel, navigationDelivery, postLocalizedMessage(panel.webview, "chat", {
      type: "branchSwitchSucceeded",
      requestId,
      messageIndex,
    }));
  }

  private async switchBranchPanelToSession(
    panel: vscode.WebviewPanel,
    session: SessionSummary,
    revealMessageIndex: number,
    direction: "previous" | "next" | "direct",
    request: BranchSwitchRequest,
    validatePreparedState?: () => Promise<boolean>,
  ): Promise<boolean> {
    if (!this.isCurrentClaudeBranchSwitchRequest(panel, request)) {
      this.cancelClaudeBranchSwitchIfLatest(panel, request);
      return false;
    }
    const sessionFileAvailable = await this.ensureSessionFileAvailable(session.fsPath);
    if (!this.isCurrentClaudeBranchSwitchRequest(panel, request)) {
      this.cancelClaudeBranchSwitchIfLatest(panel, request);
      return false;
    }
    if (!sessionFileAvailable) {
      void postLocalizedMessage(panel.webview, "chat", {
        type: "branchSwitchFailed",
        requestId: request.requestSequence,
        message: t(
          isCodexForkNavigationSnapshot(request.snapshot)
            ? "codexForks.sessionMissing"
            : "claudeBranches.sessionMissing",
        ),
      });
      return false;
    }
    const candidate: ChatPanelState = {
      fsPath: session.fsPath,
      historySource: session.source,
      revealMessageIndex,
      navigationDelivery: { explicit: true, delivered: false },
      kind: "branch",
      autoRefreshMode: DEFAULT_CHAT_WEBVIEW_AUTO_REFRESH_MODE,
      pendingAutoRefresh: false,
    };
    void postLocalizedMessage(panel.webview, "chat", {
      type: "branchSwitchPending",
      requestId: request.requestSequence,
      generation: request.generation,
      direction,
    });
    const sent = await this.sendSessionData(panel, {
      stateOverride: candidate,
      branchGeneration: request.generation,
      transitionDirection: direction,
      suppressOpenError: true,
      validatePreparedState,
      commitStateTransition: () => {
        if (!this.isCurrentClaudeBranchSwitchRequest(panel, request)) return false;
        this.transitionPanelToBranch(panel, request.state.fsPath);
        this.cancelBranchNavigation(panel);
        this.branchSnapshotByPanel.delete(panel);
        this.branchHistoryGenerationByPanel.delete(panel);
        return true;
      },
    });
    if (!sent) {
      if (this.isCurrentClaudeBranchSwitchRequest(panel, request)) {
        void postLocalizedMessage(panel.webview, "chat", {
          type: "branchSwitchFailed",
          requestId: request.requestSequence,
          message: t(
            isCodexForkNavigationSnapshot(request.snapshot)
              ? "codexForks.switchFailed"
              : "claudeBranches.switchFailed",
          ),
        });
      } else {
        this.cancelClaudeBranchSwitchIfLatest(panel, request);
      }
      return false;
    }
    this.applyPanelPresentation(panel, session, "branch");
    this.notifyAutoRefreshConsumerVisibilityChanged();
    return true;
  }

  private cancelClaudeBranchSwitchIfLatest(
    panel: vscode.WebviewPanel,
    request: BranchSwitchRequest,
  ): void {
    if (this.branchSwitchSequenceByPanel.get(panel) !== request.requestSequence) return;
    void postLocalizedMessage(panel.webview, "chat", {
      type: "branchSwitchCancelled",
      requestId: request.requestSequence,
    });
  }

  private isCurrentClaudeBranchSwitchRequest(
    panel: vscode.WebviewPanel,
    request: BranchSwitchRequest,
  ): boolean {
    return (
      this.stateByPanel.get(panel) === request.state &&
      this.branchSnapshotByPanel.get(panel) === request.snapshot &&
      this.branchGenerationByPanel.get(panel) === request.generation &&
      this.branchHistoryGenerationByPanel.get(panel) === request.historyGeneration &&
      this.historyService.getIndexGeneration() === request.historyGeneration &&
      this.branchSwitchSequenceByPanel.get(panel) === request.requestSequence
    );
  }

  private findPanelSessionByFsPath(fsPath: string): SessionSummary | undefined {
    const current = this.historyService.findByFsPath(fsPath);
    if (current) return current;
    if (!this.historyService.isCurrentIndexForConfig(getConfig())) return undefined;
    const source = findSessionHistorySource(this.historyService.getIndex(), normalizeCacheKey(fsPath));
    return source?.source === "codex" ? source : undefined;
  }

  private captureMetadataWriteGuard(panel: vscode.WebviewPanel, state: ChatPanelState, fsPath: string): () => boolean {
    const samePanelPath = normalizeFsPathKey(fsPath) === normalizeFsPathKey(state.fsPath);
    const startup = samePanelPath ? state.startupSelection : undefined;
    const index = this.historyService.getIndex();
    const expected = findSessionHistorySource(index, normalizeCacheKey(fsPath)) ?? startup?.session;
    if (expected && !isSameSessionHistoryPath(expected.source, expected.fsPath, fsPath)) return () => false;
    const canUseStartingPanel = samePanelPath && !this.historyService.isCurrentIndexForConfig(getConfig());
    return () => {
      if (this.isPendingSessionMove?.(fsPath)) return false;
      if (expected && findSameSessionHistorySource(this.historyService.getIndex(), expected)) return true;
      if ((!expected || startup?.session.identityKey === expected.identityKey) && canUseStartingPanel &&
          this.stateByPanel.get(panel) === state && normalizeFsPathKey(state.fsPath) === normalizeFsPathKey(fsPath) &&
          !this.historyService.isCurrentIndexForConfig(getConfig()) && startup?.isCurrent?.() !== false) {
        return startup?.session.source !== "antigravity" || this.isNativePanelScopeCurrent(panel, state);
      }
      return false;
    };
  }

  public refreshCodexRolloutNotices(): void {
    for (const panel of this.getOpenPanels()) void this.publishCodexRolloutNotice(panel);
  }

  private async publishCodexRolloutNotice(panel: vscode.WebviewPanel): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!state || !this.readyByPanel.get(panel)) return;
    try {
      await postLocalizedMessage(panel.webview, "chat", {
        type: "codexRolloutNotice",
        sessionInfoRevision: state.sessionInfoRevision,
        notice: this.buildCodexRolloutNotice(state),
      });
    } catch {
      // A disposed Webview must not interrupt other panels or expose session data.
      this.logger?.debug("chat rollout notice delivery failed");
    }
  }

  private buildCodexRolloutNotice(state: ChatPanelState): { token: string } | null {
    const replacement = this.resolveCurrentCodexRollout(state);
    if (!replacement) return null;
    return { token: stableTextSha256(JSON.stringify([
      normalizeCacheKey(state.fsPath), replacement.cacheKey, replacement.meta.codexHistoryBase,
      replacement.meta.codexStandaloneHistory,
      this.historyService.getIndexGeneration(),
    ])) };
  }

  private resolveCurrentCodexRollout(state: ChatPanelState): SessionSummary | undefined {
    if (state.historySource !== "codex" || this.historyService.findByFsPath(state.fsPath)) return undefined;
    if (!this.historyService.isCurrentIndexForConfig(getConfig())) return undefined;
    const index = this.historyService.getIndex();
    const sourceKey = normalizeCacheKey(state.fsPath);
    const source = findSessionHistorySource(index, sourceKey);
    if (!source || source.source !== "codex" || source.storage.archiveState !== "active") return undefined;
    const replacement = index.byIdentityKey.get(source.identityKey);
    const sessionId = validateCliResumeSessionId(source.meta.id, "codex");
    if (
      !sessionId ||
      !replacement ||
      replacement.source !== "codex" ||
      replacement.cacheKey === sourceKey ||
      !areCodexRolloutRevisionsRelated(source, replacement, index.historySources ?? index.sessions) ||
      validateCliResumeSessionId(replacement.meta.id, "codex") !== sessionId ||
      replacement.storage.archiveState !== source.storage.archiveState ||
      replacement.storage.rootKind !== source.storage.rootKind ||
      normalizeCacheKey(replacement.storage.rootPath) !== normalizeCacheKey(source.storage.rootPath)
    ) {
      return undefined;
    }
    return replacement;
  }

  private async switchToCurrentCodexRollout(
    panel: vscode.WebviewPanel,
    state: ChatPanelState,
    options: ChatSessionDataOptions,
  ): Promise<boolean> {
    const replacement = this.resolveCurrentCodexRollout(state);
    if (!replacement) return false;
    const isReplacementCurrent = (): boolean => {
      if (this.stateByPanel.get(panel) !== state) return false;
      const current = this.resolveCurrentCodexRollout(state);
      const expectedBase = replacement.meta.codexHistoryBase;
      const currentBase = current?.meta.codexHistoryBase;
      return Boolean(
        current && current.cacheKey === replacement.cacheKey &&
        current.identityKey === replacement.identityKey &&
        current.meta.codexStandaloneHistory === replacement.meta.codexStandaloneHistory &&
        (expectedBase && currentBase
          ? currentBase.sourceRolloutId === expectedBase.sourceRolloutId &&
            currentBase.endByteOffset === expectedBase.endByteOffset &&
            currentBase.endOrdinalExclusive === expectedBase.endOrdinalExclusive
          : expectedBase === currentBase),
      );
    };
    const sent = await this.sendSessionData(panel, {
      ...options,
      stateOverride: {
        ...state,
        fsPath: replacement.fsPath,
        revealMessageIndex: undefined,
        revealTarget: undefined,
        pageSearchSeed: undefined,
        navigationDelivery: undefined,
        pendingAutoRefresh: false,
      },
      rolloutReplaced: true,
      restoreSelectedMessageIndex: undefined,
      allowUnchangedRenderReuse: false,
      validatePreparedState: async () => {
        if (!isReplacementCurrent()) return false;
        const index = this.historyService.getIndex();
        const plan = await resolveCodexLogicalHistoryPlan(
          replacement.fsPath,
          index.historySources ?? index.sessions,
        );
        return plan.complete && isReplacementCurrent();
      },
      commitStateTransition: () => {
        if (!isReplacementCurrent()) return false;
        if (state.kind === "session") {
          // Keep both live panels if the replacement was opened during this reload.
          this.removeSessionPanelRegistrations(panel);
          this.allSessionPanels.add(panel);
          const key = normalizeCacheKey(replacement.fsPath);
          if (!this.panelsByKey.has(key)) this.panelsByKey.set(key, panel);
        }
        this.cancelBranchNavigation(panel);
        return true;
      },
    });
    if (sent && this.stateByPanel.get(panel)?.fsPath === replacement.fsPath) {
      this.applyPanelPresentation(panel, replacement, state.kind);
      this.notifyAutoRefreshConsumerVisibilityChanged();
    }
    return sent;
  }

  private async sendSessionData(
    panel: vscode.WebviewPanel,
    options?: ChatSessionDataOptions,
  ): Promise<boolean> {
    const currentState = this.stateByPanel.get(panel);
    const state = options?.stateOverride ?? currentState;
    if (!state) return false;
    const request = this.beginSessionDataRequest(
      panel,
      options?.stateOverride !== undefined,
      currentState,
      options?.supersedeTransition === true,
    );
    if (!request) return false;
    const resumeRevision = this.invalidateResumePresentation(panel, {
      sessionDataPending: true,
      preserveSnapshot: this.matchesDeliveredResumePresentation(panel, state),
    });
    let sent = false;
    try {
      sent = await this.sendSessionDataForRequest(
        panel,
        currentState,
        state,
        request,
        resumeRevision,
        options,
      );
      return sent;
    } finally {
      const recoverResumePresentation =
        !sent && this.canRecoverResumePresentation(panel, request, options);
      const recoveryRevision = this.getResumeRevision(panel);
      this.completeSessionDataRequest(panel, request);
      this.finishStartupSelectionRead(panel);
      if (recoverResumePresentation) {
        void postLocalizedMessage(panel.webview, "chat", {
          type: "resumePresentation",
          snapshot: this.buildCliResumeSnapshot(panel, recoveryRevision),
          sessionDataComplete: true,
        });
      }
    }
  }

  private async sendSessionDataForRequest(
    panel: vscode.WebviewPanel,
    currentState: ChatPanelState | undefined,
    state: ChatPanelState,
    request: ChatSessionDataRequest,
    resumeRevision: number,
    options?: ChatSessionDataOptions,
  ): Promise<boolean> {
    const native = state.historySource === "antigravity" || path.extname(state.fsPath).toLowerCase() === ".db";
    const startupSelection = state.startupSelection;
    const threadOpen = state.pendingCodexThreadOpen;
    const startupNative = native && Boolean(startupSelection && this.historyService.getStartupNativeReadIndex(startupSelection.session));
    const getNativeIndex = () => {
      const current = this.historyService.getIndex();
      return startupNative && startupSelection && !this.historyService.resolveStartupSelection(startupSelection.session)
        ? this.historyService.getStartupNativeReadIndex(startupSelection.session) ?? current
        : current;
    };
    let checkCoreSelection = false;
    let nativeScope: AntigravitySourceScope | undefined;
    let scopeCaptured = false, scopeNoticeSent = false;
    const rejectRead = (): false => {
      if (threadOpen) threadOpen.rejected = true;
      if (!scopeNoticeSent) {
        scopeNoticeSent = true;
        if (native) {
          this.revokeNativePanelCapabilities(panel);
          void postLocalizedMessage(panel.webview, "chat", { type: "nativeSourceUnavailable", i18n: this.buildI18n() });
        } else {
          void vscode.window.showInformationMessage(t(threadOpen ? "chat.codexThread.unavailable" : "app.openSessionFailed"));
        }
      }
      return false;
    };
    const isCurrent = (): boolean => {
      if (!this.isSessionDataRequestCurrent(panel, request, currentState, options) || startupSelection?.isCurrent?.() === false) return false;
      if (threadOpen?.rejected) return false;
      if (threadOpen && (threadOpen.isSourceCurrent?.() === false || !threadOpen.access.isCurrent())) return rejectRead();
      if (startupSelection?.isDisplayed?.() === false ||
          (checkCoreSelection && startupSelection && !this.historyService.resolveStartupSelection(startupSelection.session))) return rejectRead();
      if (native && scopeCaptured && (!nativeScope || !isAntigravitySourceScopeCurrent(nativeScope, getConfig(), getNativeIndex()))) return rejectRead();
      return true;
    };
    // Restored and referenced history still waits for the initial inventory.
    if (startupNative) {
      try {
        await antigravityReader.ready();
      } catch {
        if (isCurrent()) await postLocalizedMessage(panel.webview, "chat", { type: "nativeSourceUnavailable", i18n: this.buildI18n() });
        return false;
      }
    } else {
      await this.initialHistoryReady;
    }
    checkCoreSelection = !native && startupSelection !== undefined;
    if (!isCurrent()) return false;
    if (native) {
      const index = getNativeIndex();
      const nativeSession = startupNative ? index.byCacheKey.get(normalizeCacheKey(state.fsPath))
        : this.historyService.findByFsPath(state.fsPath);
      const config = getConfig();
      // Only an explicit live tree selection can use the temporary index.
      if (!hasAntigravitySessionPermission(config, index, nativeSession) ||
          (startupSelection && !this.historyService.resolveStartupSelection(startupSelection.session, startupNative)) ||
          (state.restoredIdentityKey && nativeSession.identityKey !== state.restoredIdentityKey)) {
        this.revokeNativePanelCapabilities(panel);
        await postLocalizedMessage(panel.webview, "chat", { type: "nativeSourceUnavailable", i18n: this.buildI18n() });
        return false;
      }
      nativeScope = captureAntigravitySourceScope(config, index, [nativeSession]);
      scopeCaptured = true;
    }
    const physicalPath = state.codexThreadFileOpener ? state.fsPath : await resolveSessionFilePath(state.fsPath);
    if (!isCurrent()) return false;
    if (startupSelection && physicalPath !== startupSelection.session.fsPath) return rejectRead();
    if (physicalPath) state.fsPath = physicalPath;
    const sessionFileAvailable = await this.ensureSessionFileAvailable(state.fsPath);
    if (!isCurrent()) return false;
    if (!sessionFileAvailable) {
      if (startupSelection) return rejectRead();
      if (!options?.stateOverride && currentState) {
        await this.handleMissingSession(panel, currentState.fsPath);
      }
      return false;
    }

    const config = getConfig();
    if (isCompressedSessionFile(state.fsPath) && !config.enableCodexCompressedSessions) {
      void vscode.window.showInformationMessage(t("chat.compressedHistoryDisabled"));
      // Do not leave a restored panel waiting indefinitely for a disabled source.
      if (!options?.stateOverride) this.disposePanel(panel);
      return false;
    }
    const detailMode = resolveSessionDetailMode(options?.detailMode, state);
    const startupFileStamp = checkCoreSelection ? await readStartupFileStamp(state.fsPath) : undefined;
    if (!isCurrent()) return false;
    if (checkCoreSelection && startupFileStamp === undefined) return rejectRead();
    const totalStartedAt = nowMs();
    let buildMs = 0;
    let statsMs = 0;
    this.logger?.debug(
      formatDebugFields("chatSession send start", {
        session: safeDebugBasename(state.fsPath),
        detailMode,
        panelKind: state.kind,
      }),
    );
    let model: Awaited<ReturnType<typeof buildChatSessionModel>>;
    let activityEvidence: ChatSourceActivityEvidence | undefined;
    let pendingQuestion: ChatPendingQuestion | undefined;
    let verifyNativeQuestion: (() => Promise<boolean>) | undefined;
    let questionSession: SessionSummary | undefined;
    let questionSourceGeneration: number | undefined;
    let questionFileStamp: string | undefined;
    const shouldCollectLiveActivity =
      config.chatTurnTimelineMode === "live" && state.autoRefreshMode !== "off";
    const liveObservationRequestSequence = shouldCollectLiveActivity
      ? this.nextLiveObservationRequestSequence()
      : undefined;
    try {
      const buildStartedAt = nowMs();
      const index = this.historyService.getIndex();
      const inventory = index.historySources ?? index.sessions;
      const source = inventory.find(session => session.cacheKey === normalizeCacheKey(state.fsPath))?.source
        ?? state.historySource ?? (path.basename(state.fsPath).toLowerCase().startsWith("rollout-") ? "codex" : "claude");
      const listed = findSessionHistorySource(index, normalizeCacheKey(state.fsPath));
      if (listed?.source === source && listed.storage.archiveState === "active" &&
          !state.codexThreadFileOpener && !isCompressedSessionFile(state.fsPath) &&
          (source !== "codex" || index.byIdentityKey.get(listed.identityKey)?.cacheKey === listed.cacheKey)) {
        questionSession = listed;
        questionSourceGeneration = this.historyService.getSourceIndexGeneration(source);
        if (!native) questionFileStamp = startupFileStamp ?? await readStartupFileStamp(state.fsPath);
      }
      // Capture the file version before the plan can freeze a leaf size while resolving its parents.
      const historyPlan = source === "codex"
        ? await withSessionFileOpener(state.codexThreadFileOpener, () => resolveCodexLogicalHistoryPlan(state.fsPath, inventory, {
          verifyLeafHeader: true, exactLeafPath: checkCoreSelection || !!state.codexThreadFileOpener,
        })) : undefined;
      if (!isCurrent()) return false;
      const buildOptions = {
        claudeSessionsRoot: config.claudeSessionsRoot,
        images: config.images,
        includeDetails: detailMode === "full",
        includeNotificationDetails: true,
        includeAntigravityTurnFileChanges: source === "antigravity",
        ...(startupNative ? {
          foregroundAntigravityRead: {
            get isCancellationRequested() {
              return !isCurrent();
            },
          },
        } : {}),
        turnTimelineMode: config.chatTurnTimelineMode,
        sessionInventory: inventory,
        ...(historyPlan ? { historyPlan } : {}),
        exactHistoryLeafPath: checkCoreSelection || !!state.codexThreadFileOpener,
        ...(questionSession && (native || questionFileStamp) ? {
          onPendingQuestion: (question: ChatPendingQuestion, verify?: () => Promise<boolean>) => {
            pendingQuestion = question;
            verifyNativeQuestion = verify;
          },
        } : {}),
      } as const;
      if (shouldCollectLiveActivity) {
        const built = await withSessionFileOpener(state.codexThreadFileOpener, () => buildChatSessionModelWithActivityEvidence(state.fsPath, buildOptions));
        model = built.model;
        activityEvidence = built.activityEvidence;
      } else {
        model = await withSessionFileOpener(state.codexThreadFileOpener, () => buildChatSessionModel(state.fsPath, buildOptions));
      }
      if (!isCurrent()) return false;
      if (threadOpen && (model.meta.historySource !== "codex" || normalizeCodexHistoryId(model.meta.id) !== threadOpen.access.threadId)) return rejectRead();
      if (state.codexThreadFileOpener && !(await verifyCodexThreadFiles(state.codexThreadFileOpener, state.fsPath))) {
        return isCurrent() ? rejectRead() : false;
      }
      if (!isCurrent()) return false;
      if (startupSelection) {
        const selected = startupSelection.session;
        const modelSource = model.meta.historySource ?? source;
        const identity = native ? model.identityKey
          : resolveSessionIdentityKey(modelSource, model.meta, model.fsPath, normalizeCacheKey(model.fsPath), selected.storage.rootPath);
        if (model.fsPath !== selected.fsPath || modelSource !== selected.source || identity !== selected.identityKey) return rejectRead();
      }
      if (historyPlan && !historyPlan.complete) {
        model.items.unshift({ type: "note", noticeKind: "historyIncomplete", alwaysVisible: true, title: t("chat.historyIncomplete.title"), text: t("chat.historyIncomplete.message") });
      }
      if (isCompressedSessionFile(state.fsPath)) model.compressed = true;
      buildMs = elapsedMs(buildStartedAt);
    } catch (error) {
      if (!isCurrent()) return false;
      if (state.historySource === "antigravity" || path.extname(state.fsPath).toLowerCase() === ".db") {
        await postLocalizedMessage(panel.webview, "chat", { type: "nativeSourceUnavailable", i18n: this.buildI18n() });
        return false;
      }
      if (!startupSelection && !options?.stateOverride && currentState) {
        const stillAvailable = await this.ensureSessionFileAvailable(currentState.fsPath);
        if (!isCurrent()) return false;
        if (!stillAvailable) {
          await this.handleMissingSession(panel, currentState.fsPath);
          return false;
        }
      }
      if (!options?.suppressOpenError) void vscode.window.showErrorMessage(t("app.openSessionFailed"));
      this.logger?.debug(
        formatDebugFields("chatSession send fail", {
          session: safeDebugBasename(state.fsPath),
          detailMode,
          totalMs: elapsedMs(totalStartedAt),
          error: sanitizeDebugError(error),
        }),
      );
      return false;
    }
    if (!isCurrent()) return false;

    const sessionCwd = typeof model.meta?.cwd === "string" ? model.meta.cwd : undefined;
    const historySource = model.meta?.historySource ?? state.historySource;
    const sessionId =
      historySource === "codex" || historySource === "claude" || historySource === "antigravity"
        ? validateCliResumeSessionId(model.meta?.id, historySource) ?? undefined
        : undefined;
    const sessionDisplayCwd = sessionCwd ? (this.projectAssociationStore.getDisplayCwd(sessionCwd) ?? sessionCwd) : undefined;
    const pathModeState = this.resolveChatPathModeState(
      sessionCwd,
      sessionDisplayCwd,
      state.pathMode,
      state.pathModeEnabled,
    );
    const nextState: ChatPanelState = {
      ...state,
      historySource,
      sessionId,
      codexSessionId: historySource === "codex" ? normalizeCodexHistoryId(model.meta.id) : undefined,
      sessionInfoRevision: request.sequence,
      sessionCwd,
      sessionDisplayCwd,
      detailMode,
      pathMode: pathModeState.mode,
      pathModeEnabled: pathModeState.enabled,
      turnTimelineMode: config.chatTurnTimelineMode,
      restoreScrollY: undefined,
      restoreTopMessageIndex: undefined,
    };
    const pendingNativeConfirmation = nativeScope && startupSelection &&
      !isAntigravitySourceScopeCurrent(nativeScope, getConfig(), this.historyService.getIndex());
    nextState.startupSelection = pendingNativeConfirmation
      ? { session: startupSelection.session, isDisplayed: startupSelection.isDisplayed }
      : undefined;
    const summary = this.findPanelSessionByFsPath(nextState.fsPath);
    let preparedLiveActivity: PreparedLiveSessionActivity | undefined;
    if (
      config.chatTurnTimelineMode === "live" &&
      activityEvidence &&
      liveObservationRequestSequence !== undefined
    ) {
      preparedLiveActivity = await this.prepareLiveSessionActivity(
        nextState,
        summary,
        config,
        activityEvidence,
        liveObservationRequestSequence,
      );
      if (!isCurrent()) return false;
    }
    const statsStartedAt = nowMs();
    const performanceStats = await buildChatPerformanceStats(nextState.fsPath, model);
    statsMs = elapsedMs(statsStartedAt);
    if (!isCurrent()) return false;
    const navigationDelivery: ChatPanelNavigationDelivery = state.navigationDelivery ?? { delivered: false };
    if (navigationDelivery.pending) {
      // Wait for the previous send of this navigation before deciding whether it needs to be retried.
      await navigationDelivery.pending;
      if (!isCurrent()) return false;
    }
    if (options?.validatePreparedState && !await options.validatePreparedState()) return false;
    const finalFileStamp = checkCoreSelection ? await readStartupFileStamp(state.fsPath) : undefined;
    if (!isCurrent()) return false;
    if (checkCoreSelection && finalFileStamp !== startupFileStamp) return rejectRead();
    if (threadOpen) {
      const verified = await threadOpen.access.verify();
      if (!isCurrent()) return false;
      if (!verified) return rejectRead();
    }
    if (pendingQuestion && questionSession) {
      const verified = native
        ? await verifyNativeQuestion?.()
        : questionFileStamp === await readStartupFileStamp(nextState.fsPath);
      if (!isCurrent()) return false;
      const currentIndex = this.historyService.getIndex();
      const currentSession = findSessionHistorySource(currentIndex, questionSession.cacheKey);
      if (!verified || !currentSession || currentSession.identityKey !== questionSession.identityKey ||
          currentSession.storage.archiveState !== "active" || currentSession.fsPath !== questionSession.fsPath ||
          model.meta.historySource !== questionSession.source || !model.meta.id || model.meta.id !== questionSession.meta.id ||
          this.historyService.getSourceIndexGeneration(questionSession.source) !== questionSourceGeneration ||
          sourceInventoryConfigKey(config, questionSession.source) !== sourceInventoryConfigKey(getConfig(), questionSession.source) ||
          (questionSession.source === "codex" && currentIndex.byIdentityKey.get(questionSession.identityKey)?.cacheKey !== questionSession.cacheKey)) {
        pendingQuestion = undefined;
      } else {
        const now = Date.now();
        const cards = pendingQuestion.cards?.filter(card => card.expiresAtMs > now);
        const live = pendingQuestion.live && pendingQuestion.live.expiresAtMs > now ? pendingQuestion.live : undefined;
        pendingQuestion = cards?.length || live ? { cards, live } : undefined;
      }
    }
    if (options?.commitStateTransition && !options.commitStateTransition()) return false;
    if (!isCurrent()) return false;
    if (currentState && normalizeCacheKey(currentState.fsPath) !== normalizeCacheKey(nextState.fsPath)) {
      this.clearSessionBoundPanelData(panel);
      const retention = this.retentionByPanel.get(panel);
      if (retention) this.retentionByPanel.set(panel, { ...retention, revision: retention.revision + 1 });
    }
    // An async read must not restore retention captured before a header toggle.
    if (nextState.kind !== "branch") nextState.kind = this.getTabMode(panel) === "temporary" ? "reusable" : "session";
    const committedState: ChatPanelState = {
      ...nextState,
      navigationDelivery,
      pageSearchSeed: navigationDelivery.delivered ? undefined : nextState.pageSearchSeed,
    };
    this.stateByPanel.set(panel, committedState);
    if (nativeScope) this.nativeSourceScopeByPanel.set(panel, nativeScope);
    else this.nativeSourceScopeByPanel.delete(panel);
    this.markSessionDataTransitionCommitted(panel, request, committedState);
    this.sessionDataCommitSequenceByPanel.set(panel, request.sequence);
    let effectiveLiveActivityAtMs: number | undefined;
    if (config.chatTurnTimelineMode === "live") {
      const observation = this.commitLiveSessionObservation(committedState, preparedLiveActivity);
      effectiveLiveActivityAtMs = observation && observation.sessionId === committedState.sessionId
        ? observation.effectiveActivityAtMs
        : preparedLiveActivity?.fallbackActivityAtMs;
      model = this.withLiveRunningTurnStatus(
        model,
        committedState,
        panel,
        summary,
        config,
        effectiveLiveActivityAtMs,
      );
    } else {
      this.cancelLiveRunningExpiry(panel);
      this.liveExpiryRefreshPendingByPanel.delete(panel);
    }
    this.pruneLiveSessionObservations();
    this.imageDataByPanel.set(panel, collectSaveableImages(model));
    this.documentDataByPanel.set(panel, collectSaveableDocuments(model));
    this.sentFileTargetsByPanel.set(panel, new Map(model.items.flatMap(item => item.type === "tool"
      ? (item.attachments ?? []).flatMap(attachment => attachment.type === "fileReference" &&
        attachment.source === "claudeSendUserFile" && attachment.id && isSafeSentFilePath(attachment.path)
        ? [[attachment.id, attachment.path] as const] : []) : [])));
    this.fileHistoryTargetsByPanel.set(panel, new Map(model.items.flatMap(item => item.type === "patchGroup"
      ? item.entries.map(entry => [entry.id, entry.movePath || entry.path] as const) : [])));
    const annotation = this.annotationStore.get(nextState.fsPath);
    const dateTime = this.buildDateTime();
    const savedOpenMessageIndex =
      config.chatOpenPosition === "lastMessage" ? this.openPositionStore.get(nextState.fsPath) : undefined;
    this.logger?.debug(
      `chatOpenPosition send session=${debugSessionName(nextState.fsPath)} mode=${config.chatOpenPosition} panelKind=${nextState.kind} saved=${savedOpenMessageIndex ?? "none"}`,
    );
    const bookmarkState = this.withBookmarkState(toWebviewChatSessionModel(model, detailMode), nextState.fsPath, panel);
    const nativeBookmarkState = this.registerNativeBookmarkTargets(model, panel, summary?.storage.rootPath ?? config.claudeSessionsRoot);
    const webviewModel: ChatSessionModel = {
      ...bookmarkState.model,
      meta: {
        ...bookmarkState.model.meta,
        ...(sessionDisplayCwd && sessionCwd && sessionDisplayCwd !== sessionCwd ? { displayCwd: sessionDisplayCwd } : {}),
      },
      ...(summary
        ? {
            sessionLocation: {
              archiveState: summary.storage.archiveState,
              rootKind: summary.storage.rootKind,
            },
          }
        : {}),
    };
    this.userMessageIndexesByPanel.set(
      panel,
      new Set(
        webviewModel.items.flatMap((item) =>
          item.type === "message" && item.role === "user" && !item.isContext && typeof item.messageIndex === "number"
            ? [item.messageIndex]
            : [],
        ),
      ),
    );
    const cliResume = this.buildCliResumeSnapshot(panel, resumeRevision);
    const sessionDataModel: ChatSessionModel = {
      ...webviewModel,
      ...(summary ? { identityKey: summary.identityKey } : {}),
      annotation: {
        tags: annotation?.tags ? [...annotation.tags] : [],
        note: annotation?.note ?? "",
      },
    };
    const modelFingerprint = createChatRenderFingerprint(sessionDataModel);
    if (!modelFingerprint) this.logger?.debug("chatSession model fingerprint unavailable");
    const reusesDeliveredAutoRefreshModel = Boolean(
      options?.allowUnchangedRenderReuse === true &&
      this.sessionModelReuseCapablePanels.has(panel) &&
      modelFingerprint &&
      this.deliveredSessionModelFingerprintByPanel.get(panel) === modelFingerprint,
    );
    const fromDisplayedSettingsChange = options?.fromSettingsChange === true && navigationDelivery.delivered;
    const pendingExplicitNavigation = navigationDelivery.explicit === true && !navigationDelivery.delivered &&
      (nextState.revealMessageIndex !== undefined || nextState.revealTarget !== undefined || committedState.pageSearchSeed !== undefined);
    const delivery = postLocalizedMessage(panel.webview, "chat", {
      type: "sessionData",
      ...(reusesDeliveredAutoRefreshModel
        ? { reuseCurrentModel: true }
        : { model: sessionDataModel }),
      ...(modelFingerprint ? { modelFingerprint } : {}),
      ...(pendingQuestion ? { pendingQuestion } : {}),
      revealMessageIndex: fromDisplayedSettingsChange ? undefined : nextState.revealMessageIndex,
      revealTarget: fromDisplayedSettingsChange ? undefined : nextState.revealTarget,
      restoreScrollY: pendingExplicitNavigation ? undefined : options?.restoreScrollY,
      restoreSelectedMessageIndex: pendingExplicitNavigation ? undefined : options?.restoreSelectedMessageIndex,
      preserveUiState: options?.preserveUiState === true && !pendingExplicitNavigation,
      autoScrollToBottom: options?.autoScrollToBottom === true && !pendingExplicitNavigation,
      allowUnchangedRenderReuse: options?.allowUnchangedRenderReuse === true,
      ...(options?.rolloutReplaced ? { rolloutReplaced: true } : {}),
      rolloutNotice: this.buildCodexRolloutNotice(committedState),
      claudeAgent: Boolean(summary?.meta.claudeAgent),
      tabState: this.buildTabModeState(panel),
      panelKind: nextState.kind,
      isPreview: nextState.kind === "reusable",
      isPinned: (() => {
        const session = this.findPanelSessionByFsPath(nextState.fsPath);
        return session ? isSessionPinned(this.pinStore, session) : this.pinStore.isPinned(nextState.fsPath);
      })(),
      sessionInfo: {
        revision: committedState.sessionInfoRevision,
        ...(committedState.sessionId ? { sessionId: committedState.sessionId } : {}),
        fileName: path.basename(committedState.fsPath),
        filePath: committedState.fsPath,
      },
      cliResume,
      bookmarks: bookmarkState.bookmarkKeys,
      nativeBookmarkToken: nativeBookmarkState?.token ?? 0,
      nativeBookmarks: nativeBookmarkState?.keys ?? [],
      i18n: this.buildI18n(),
      mermaidPreferences: this.mermaidPreferenceStore.get(),
      dateTime,
      chatOpenPosition: config.chatOpenPosition,
      autoRefreshAvailable: config.autoRefresh.enabled,
      autoRefreshMode: nextState.autoRefreshMode,
      pathMode: pathModeState.mode,
      pathModeEnabled: pathModeState.enabled,
      pageSearchSeed: committedState.pageSearchSeed,
      searchHistoryCandidates: this.getSearchHistoryCandidates(this.resolveSearchHistoryProjectKey(nextState.sessionCwd)),
      savedOpenMessageIndex,
      debugLoggingEnabled: this.logger?.isDebugEnabled() ?? false,
      timeGuideEnabled: config.timeGuideEnabled,
      stickyUserPrompt: config.stickyUserPrompt,
      turnTimelineMode: config.chatTurnTimelineMode,
      chatPerformanceMode: config.chatPerformanceMode,
      // Read presentation-only settings after asynchronous model loading to avoid stale updates.
      turnQuotaWindows: getConfig().chatTurnQuotaWindows,
      performanceStats,
      toolDisplayMode: config.toolDisplayMode,
      userLongMessageFolding: config.userLongMessageFolding,
      assistantLongMessageFolding: config.assistantLongMessageFolding,
      displayOptions: getChatDisplayOptions(),
      imageSettings: this.buildImageSettings(config),
      detailMode,
      detailsLoaded: detailMode === "full",
      transitionDirection: options?.transitionDirection,
      codexAgentRunsGenerationBoundary: this.codexAgentRunsGenerationByPanel.get(panel) ?? 0,
    }, { historySource: nextState.historySource });
    const deliveryResult = this.trackNavigationDelivery(panel, navigationDelivery, delivery);
    this.refreshNativeBookmarks();
    this.logger?.debug(
      formatDebugFields("chatSession send done", {
        session: safeDebugBasename(nextState.fsPath),
        detailMode,
        panelKind: nextState.kind,
        totalMs: elapsedMs(totalStartedAt),
        buildMs,
        statsMs,
        items: performanceStats.itemCount,
        patchGroups: performanceStats.diffGroupCount,
        patchEntries: performanceStats.diffEntryCount,
        diffLineEstimate: performanceStats.diffLineEstimate,
        images: performanceStats.imageCount,
        fileSizeBytes: performanceStats.fileSizeBytes,
      }),
    );
    if (!reusesDeliveredAutoRefreshModel) {
      this.scheduleBranchNavigation(panel);
      this.publishCodexAgentRuns(panel);
    } else {
      // A no-op transcript refresh must still recover an undelivered companion snapshot.
      this.recoverUndeliveredPagedAgentRuns(panel);
    }
    const delivered = await deliveryResult;
    if (delivered && threadOpen && this.stateByPanel.get(panel) === committedState) committedState.pendingCodexThreadOpen = undefined;
    if (nativeScope && (this.stateByPanel.get(panel) !== committedState || !isAntigravitySourceScopeCurrent(nativeScope, getConfig(), getNativeIndex()))) {
      if (this.stateByPanel.get(panel) === committedState) {
        this.revokeNativePanelCapabilities(panel);
        void postLocalizedMessage(panel.webview, "chat", { type: "nativeSourceUnavailable", i18n: this.buildI18n() });
      }
      return false;
    }
    if (delivered) {
      this.rememberDeliveredResumePresentation(panel, committedState, webviewModel, summary, request.sequence);
    }
    const deliveryIsCurrent =
      delivered && this.sessionDataCommitSequenceByPanel.get(panel) === request.sequence;
    if (!deliveryIsCurrent) return false;
    void this.refreshAntigravityResumeCapability(panel, resumeRevision);
    const latestState = this.stateByPanel.get(panel);
    if (
      !latestState ||
      latestState.kind !== committedState.kind ||
      normalizeCacheKey(latestState.fsPath) !== normalizeCacheKey(committedState.fsPath)
    ) {
      return false;
    }
    if (modelFingerprint) this.deliveredSessionModelFingerprintByPanel.set(panel, modelFingerprint);
    else this.deliveredSessionModelFingerprintByPanel.delete(panel);
    this.updateLiveRunningExpiry(
      panel,
      latestState,
      webviewModel,
      effectiveLiveActivityAtMs,
    );
    return true;
  }

  private trackNavigationDelivery(
    panel: vscode.WebviewPanel,
    navigation: ChatPanelNavigationDelivery,
    delivery: Thenable<boolean>,
  ): Promise<boolean> {
    const result = Promise.resolve(delivery).then((delivered) => {
      if (delivered) {
        navigation.delivered = true;
        const latestState = this.stateByPanel.get(panel);
        if (latestState?.navigationDelivery === navigation) latestState.pageSearchSeed = undefined;
      }
      return delivered;
    }, (error) => {
      this.logger?.debug(`chatSession delivery failed: ${sanitizeDebugError(error)}`);
      return false;
    }).finally(() => {
      if (navigation.pending === result) navigation.pending = undefined;
    });
    if (!navigation.delivered) navigation.pending = result;
    return result;
  }

  private beginSessionDataRequest(
    panel: vscode.WebviewPanel,
    transition: boolean,
    startingState: ChatPanelState | undefined,
    supersedeTransition = false,
  ): ChatSessionDataRequest | null {
    const activeTransition = this.sessionDataTransitionByPanel.get(panel);
    if (
      !transition &&
      activeTransition &&
      !supersedeTransition &&
      isSameChatPanelSession(this.stateByPanel.get(panel), activeTransition.protectedState)
    ) {
      return null;
    }
    const sequence = (this.sessionDataRequestSequenceByPanel.get(panel) ?? 0) + 1;
    this.sessionDataRequestSequenceByPanel.set(panel, sequence);
    const inFlightSequences = this.sessionDataInFlightSequencesByPanel.get(panel) ?? new Set<number>();
    inFlightSequences.add(sequence);
    this.sessionDataInFlightSequencesByPanel.set(panel, inFlightSequences);
    if (transition) {
      this.sessionDataTransitionByPanel.set(panel, { sequence, protectedState: startingState });
    } else if (activeTransition) {
      this.sessionDataTransitionByPanel.delete(panel);
    }
    return { sequence, transition };
  }

  private isSessionDataRequestCurrent(
    panel: vscode.WebviewPanel,
    request: ChatSessionDataRequest,
    startingState: ChatPanelState | undefined,
    options: ChatSessionDataOptions | undefined,
  ): boolean {
    if (this.sessionDataRequestSequenceByPanel.get(panel) !== request.sequence) return false;
    const transitionReservation = this.sessionDataTransitionByPanel.get(panel);
    if (
      request.transition
        ? transitionReservation?.sequence !== request.sequence
        : transitionReservation !== undefined
    ) {
      return false;
    }
    if (startingState ? this.stateByPanel.get(panel) !== startingState : this.stateByPanel.has(panel)) return false;
    if (
      typeof options?.branchGeneration === "number" &&
      this.branchGenerationByPanel.get(panel) !== options.branchGeneration
    ) {
      return false;
    }
    return !options?.isRequestCurrent || options.isRequestCurrent();
  }

  private markSessionDataTransitionCommitted(
    panel: vscode.WebviewPanel,
    request: ChatSessionDataRequest,
    committedState: ChatPanelState,
  ): void {
    const reservation = this.sessionDataTransitionByPanel.get(panel);
    if (request.transition && reservation?.sequence === request.sequence) {
      reservation.protectedState = committedState;
    }
  }

  private completeSessionDataRequest(
    panel: vscode.WebviewPanel,
    request: ChatSessionDataRequest,
  ): void {
    if (
      request.transition &&
      this.sessionDataTransitionByPanel.get(panel)?.sequence === request.sequence
    ) {
      this.sessionDataTransitionByPanel.delete(panel);
    }
    const inFlightSequences = this.sessionDataInFlightSequencesByPanel.get(panel);
    if (inFlightSequences?.delete(request.sequence) && inFlightSequences.size === 0) {
      this.sessionDataInFlightSequencesByPanel.delete(panel);
      this.flushDeferredAutoRefresh(panel);
      this.flushPendingLiveExpiryRefresh(panel);
    }
  }

  private withBookmarkState(model: ChatSessionModel, sessionFsPath: string, panel: vscode.WebviewPanel): ChatBookmarkState {
    const sessionCacheKey = normalizeCacheKey(sessionFsPath);
    const targets = new Map<string, BookmarkTarget>();
    const itemTargets = new Map<number, BookmarkTarget>();
    const buildTarget = createTimelineBookmarkTargetBuilder(sessionFsPath, sessionCacheKey, model.items);

    const items = Array.isArray(model.items)
      ? model.items.map((item, itemIndex) => {
          const target = buildTarget(item);
          if (!target) return item;
          targets.set(target.key, target);
          itemTargets.set(itemIndex, target);
          return { ...item, bookmarkKey: target.key };
        })
      : [];

    const bookmarkedKeys = this.bookmarkStore.getKeysForTargets(Array.from(targets.values()));
    const itemsWithState = items.map((item, itemIndex) => {
      const target = itemTargets.get(itemIndex);
      return target ? { ...item, isBookmarked: bookmarkedKeys.has(target.key) } : item;
    });
    this.bookmarkTargetsByPanel.set(panel, targets);
    return {
      model: {
        ...model,
        items: itemsWithState,
      },
      bookmarkKeys: Array.from(bookmarkedKeys.values()),
    };
  }

  private resolveSearchHistoryProjectKey(cwd: string | null | undefined): string {
    const raw = typeof cwd === "string" ? cwd.trim() : "";
    if (!raw) return GLOBAL_SEARCH_HISTORY_PROJECT_KEY;
    const projectKey = this.projectAssociationStore.isEmpty()
      ? normalizeProjectKey(raw)
      : (this.projectAssociationStore.getCanonicalProjectKey(raw) ?? normalizeProjectKey(raw));
    return normalizeSearchHistoryProjectKey(projectKey);
  }

  private getSearchHistoryCandidates(projectKey: string | null | undefined): SearchHistoryWebviewCandidate[] {
    const normalizedProjectKey = normalizeSearchHistoryProjectKey(projectKey);
    return this.searchHistoryStore.getAll(normalizedProjectKey).map((entry) => ({
      ...entry,
      key: buildSearchHistoryEntryKey(entry.projectKey, entry.queryInput),
    }));
  }

  private async loadPatchEntryDetails(panel: vscode.WebviewPanel, msg: any): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!state) return;
    if (!(await this.ensurePanelSessionFile(panel, state))) return;
    const startedAt = nowMs();

    const target = sanitizePatchEntryDetailTarget(msg?.entry);
    if (!target) {
      await postLocalizedMessage(panel.webview, "chat", {
        type: "patchEntryDetailsFailed",
        fsPath: state.fsPath,
        entryId: "",
        message: t("chat.patch.detailsLoadFailed"),
      });
      this.logger?.debug(
        formatDebugFields("patchDetails fail", {
          session: safeDebugBasename(state.fsPath),
          reason: "invalidTarget",
          totalMs: elapsedMs(startedAt),
        }),
      );
      return;
    }

    const pending = this.patchEntryDetailRequestsByPanel.get(panel) ?? new Set<string>();
    this.patchEntryDetailRequestsByPanel.set(panel, pending);
    if (pending.has(target.entryId)) return;
    pending.add(target.entryId);
    this.logger?.debug(
      formatDebugFields("patchDetails start", {
        session: safeDebugBasename(state.fsPath),
        changeType: target.changeType,
      }),
    );

    try {
      const entry = await withSessionFileOpener(state.codexThreadFileOpener, () => buildChatPatchEntryDetails(
        state.fsPath,
        target,
        this.historyService.getIndex().historySources ?? this.historyService.getIndex().sessions,
        state.turnTimelineMode ?? getConfig().chatTurnTimelineMode,
      ));
      if (this.stateByPanel.get(panel) !== state || !this.isNativePanelScopeCurrent(panel, state)) return;
      if (!entry) {
        await postLocalizedMessage(panel.webview, "chat", {
          type: "patchEntryDetailsFailed",
          fsPath: state.fsPath,
          entryId: target.entryId,
          message: t("chat.patch.detailsLoadFailed"),
        });
        this.logger?.debug(
          formatDebugFields("patchDetails fail", {
            session: safeDebugBasename(state.fsPath),
            reason: "notFound",
            changeType: target.changeType,
            totalMs: elapsedMs(startedAt),
          }),
        );
        return;
      }

      await postLocalizedMessage(panel.webview, "chat", {
        type: "patchEntryDetails",
        fsPath: state.fsPath,
        entryId: target.entryId,
        entry: toFullPatchEntry(entry),
      });
      this.logger?.debug(
        formatDebugFields("patchDetails done", {
          session: safeDebugBasename(state.fsPath),
          changeType: entry.changeType,
          added: entry.added,
          removed: entry.removed,
          totalMs: elapsedMs(startedAt),
        }),
      );
    } catch (error) {
      if (this.stateByPanel.get(panel) !== state || !this.isNativePanelScopeCurrent(panel, state)) return;
      await postLocalizedMessage(panel.webview, "chat", {
        type: "patchEntryDetailsFailed",
        fsPath: state.fsPath,
        entryId: target.entryId,
        message: t("chat.patch.detailsLoadFailed"),
      });
      this.logger?.debug(
        formatDebugFields("patchDetails fail", {
          session: safeDebugBasename(state.fsPath),
          changeType: target.changeType,
          totalMs: elapsedMs(startedAt),
          error: sanitizeDebugError(error),
        }),
      );
    } finally {
      pending.delete(target.entryId);
    }
  }

  private buildImageSettings(config: ReturnType<typeof getConfig>): { thumbnailSize: "small" | "medium" | "large" } {
    return {
      thumbnailSize: config.images.thumbnailSize,
    };
  }

  private async saveImageFromPanel(panel: vscode.WebviewPanel, msg: any): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!this.isCurrentPanelSessionRequest(state, msg, "saveImage")) return;
    if (!this.isNativePanelScopeCurrent(panel, state)) return;

    const imageId = typeof msg?.imageId === "string" ? msg.imageId.trim() : "";
    if (!imageId) return;

    const image = this.imageDataByPanel.get(panel)?.get(imageId);
    if (!image) {
      void vscode.window.showErrorMessage(t("chat.image.saveFailed", t("chat.image.invalid")));
      return;
    }

    const decoded = decodeImageDataUri(image.src);
    if (!decoded) {
      void vscode.window.showErrorMessage(t("chat.image.saveFailed", t("chat.image.invalid")));
      return;
    }

    const defaultUri = buildDefaultImageSaveUri(resolveSessionSaveCwd(state), image.label, decoded.extension);
    const targetUri = await vscode.window.showSaveDialog({
      title: t("chat.image.saveDialogTitle"),
      defaultUri,
      filters: {
        [t("chat.image.saveFilter")]: [decoded.extension.slice(1)],
      },
    });
    if (!targetUri || this.stateByPanel.get(panel) !== state || !this.isNativePanelScopeCurrent(panel, state)) return;

    try {
      await vscode.workspace.fs.writeFile(targetUri, decoded.bytes);
      void vscode.window.showInformationMessage(t("chat.image.saved"));
    } catch (error) {
      void vscode.window.showErrorMessage(t("chat.image.saveFailed", formatError(error)));
    }
  }

  private deferStartupImageRequest(panel: vscode.WebviewPanel, state: ChatPanelState, message: unknown): boolean {
    if (!state.startupSelection) return false;
    const scope = this.nativeSourceScopeByPanel.get(panel);
    if (!scope || isAntigravitySourceScopeCurrent(scope, getConfig(), this.historyService.getIndex()) ||
        !this.isStartupNativeScopeCurrent(state, scope)) return false;
    const { imageId, fsPath } = (message ?? {}) as { imageId?: unknown; fsPath?: unknown };
    if (typeof imageId === "string" && fsPath === state.fsPath && this.imageDataByPanel.get(panel)?.has(imageId)) {
      const requests = this.startupImageRequestsByPanel.get(panel) ?? new Set();
      requests.add(imageId);
      this.startupImageRequestsByPanel.set(panel, requests);
    }
    return true;
  }

  private sendImageDataToPanel(panel: vscode.WebviewPanel, msg: any): void {
    const state = this.stateByPanel.get(panel);
    const imageId = typeof msg?.imageId === "string" ? msg.imageId.trim() : "";
    if (!state || !imageId || imageId.length > 160) return;
    if (!this.isNativePanelScopeCurrent(panel, state)) return;

    const requestedFsPath = typeof msg?.fsPath === "string" ? msg.fsPath.trim() : "";
    if (requestedFsPath && normalizeCacheKey(requestedFsPath) !== normalizeCacheKey(state.fsPath)) {
      return;
    }

    const image = this.imageDataByPanel.get(panel)?.get(imageId);
    if (!image) {
      void postLocalizedMessage(panel.webview, "chat", { type: "imageDataFailed", fsPath: state.fsPath, imageId });
      return;
    }

    void postLocalizedMessage(panel.webview, "chat", {
      type: "imageData",
      fsPath: state.fsPath,
      imageId,
      src: image.src,
      mimeType: image.mimeType,
      label: image.label,
    });
  }

  private async saveAttachmentFromPanel(panel: vscode.WebviewPanel, msg: any): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!this.isCurrentPanelSessionRequest(state, msg, "saveAttachment")) return;

    const attachmentId = typeof msg?.attachmentId === "string" ? msg.attachmentId.trim() : "";
    if (!attachmentId) return;

    const document = this.documentDataByPanel.get(panel)?.get(attachmentId);
    if (!document) {
      void vscode.window.showErrorMessage(t("chat.attachment.saveFailed", t("chat.attachment.saveUnavailable")));
      return;
    }

    const decoded = decodeDocumentPayload(document);
    if (!decoded) {
      void vscode.window.showErrorMessage(t("chat.attachment.saveFailed", t("chat.attachment.saveUnavailable")));
      return;
    }

    const defaultUri = buildDefaultAttachmentSaveUri(resolveSessionSaveCwd(state), document.label, decoded.extension);
    const targetUri = await vscode.window.showSaveDialog({
      title: t("chat.attachment.saveDialogTitle"),
      defaultUri,
      filters: {
        [t("chat.attachment.saveFilter")]: [decoded.extension.slice(1)],
      },
    });
    if (!targetUri) return;

    try {
      await vscode.workspace.fs.writeFile(targetUri, decoded.bytes);
      void vscode.window.showInformationMessage(t("chat.attachment.saved"));
    } catch (error) {
      void vscode.window.showErrorMessage(t("chat.attachment.saveFailed", formatError(error)));
    }
  }

  private async saveMermaidFromPanel(panel: vscode.WebviewPanel, msg: any): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!this.isCurrentPanelSessionRequest(state, msg, "saveMermaid")) return;

    const validated = validateMermaidExportRequest(msg);
    if (!validated) {
      void vscode.window.showErrorMessage(t("chat.mermaid.saveFailed", t("chat.mermaid.invalidExport")));
      return;
    }

    const defaultUri = buildDefaultMermaidSaveUri(
      resolveSessionSaveCwd(state),
      validated.diagramScope,
      validated.diagramScopeNumber,
      validated.diagramOrdinal,
      validated.extension,
    );
    const targetUri = await vscode.window.showSaveDialog({
      title: t("chat.mermaid.saveDialogTitle"),
      defaultUri,
      filters: {
        [getMermaidExportFilterLabel(validated.format)]: [validated.extension.slice(1)],
      },
    });
    if (!targetUri) return;
    const latestState = this.stateByPanel.get(panel);
    if (!this.isCurrentPanelSessionRequest(latestState, msg, "saveMermaidAfterDialog")) return;

    try {
      await vscode.workspace.fs.writeFile(targetUri, validated.bytes);
      void vscode.window.showInformationMessage(t("chat.mermaid.saved"));
    } catch (error) {
      void vscode.window.showErrorMessage(t("chat.mermaid.saveFailed", formatError(error)));
    }
  }

  private isCurrentPanelSessionRequest(state: ChatPanelState | undefined, msg: any, operation: string): state is ChatPanelState {
    if (!state) {
      this.logger?.debug(formatDebugFields(`chatAttachment ${operation} ignored`, { reason: "missingState" }));
      return false;
    }

    const requestedFsPath = typeof msg?.fsPath === "string" ? msg.fsPath.trim() : "";
    if (!requestedFsPath) {
      this.logger?.debug(
        formatDebugFields(`chatAttachment ${operation} ignored`, {
          reason: "missingFsPath",
        }),
      );
      return false;
    }

    if (normalizeCacheKey(requestedFsPath) !== normalizeCacheKey(state.fsPath)) {
      this.logger?.debug(
        formatDebugFields(`chatAttachment ${operation} ignored`, {
          reason: "staleFsPath",
        }),
      );
      return false;
    }

    return true;
  }

  private async openPatchFileHistory(panel: vscode.WebviewPanel, msg: any): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!state || !this.isCurrentSessionInfoAction(panel, state, msg)) return;
    const id = typeof msg?.entryId === "string" && msg.entryId.length <= 32_768 ? msg.entryId : "";
    const fsPath = this.fileHistoryTargetsByPanel.get(panel)?.get(id);
    if (!fsPath) return;
    const target = await resolveLocalFileLinkTarget(fsPath, {
      baseDirs: collectChatLocalLinkBaseDirs(state, ...(vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri.fsPath)),
      projectPathMappings: buildChatProjectPathMappings(state),
      allowMissing: true,
    });
    // Resolving filesystem paths may outlive a session switch or a refreshed model.
    if (!this.isCurrentSessionInfoAction(panel, state, msg)) return;
    if (!target) {
      void vscode.window.showInformationMessage(t("chat.patch.fileHistoryUnavailable"));
      return;
    }
    await vscode.commands.executeCommand("codexHistoryViewer.openFileChangeHistory", vscode.Uri.file(target.fsPath), {
      sessionFsPath: state.fsPath,
      entryId: id,
    });
  }

  private async openSentFileFromPanel(panel: vscode.WebviewPanel, msg: any): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!this.isCurrentPanelSessionRequest(state, msg, "openSentFile") ||
      !this.isCurrentSessionInfoAction(panel, state, msg)) return;
    const id = typeof msg?.attachmentId === "string" ? msg.attachmentId : "";
    const filePath = this.sentFileTargetsByPanel.get(panel)?.get(id);
    if (!isSafeSentFilePath(filePath)) return;
    const isCurrent = () => this.isCurrentSessionInfoAction(panel, state, msg) &&
      this.sentFileTargetsByPanel.get(panel)?.get(id) === filePath;
    try {
      const target = await resolveLocalFileLinkTarget(filePath, {
        literalPath: true,
        baseDirs: collectChatLocalLinkBaseDirs(state, ...(vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri.fsPath)),
        projectPathMappings: buildChatProjectPathMappings(state),
        claudeSessionFsPath: state.historySource === "claude" ? state.fsPath : undefined,
      });
      if (!isCurrent()) return;
      if (!target || !(await openFileWithVsCodeOpenCommand(target.fsPath))) {
        if (isCurrent()) void vscode.window.showErrorMessage(t("chat.attachment.openFailed", filePath));
      }
    } catch {
      if (isCurrent()) void vscode.window.showErrorMessage(t("chat.attachment.openFailed", filePath));
    }
  }

  private async openAttachmentTargetFromPanel(panel: vscode.WebviewPanel, msg: any): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!state) return;

    const rawFsPath = typeof msg?.fsPath === "string" ? msg.fsPath.trim() : "";
    if (!rawFsPath) return;

    const requestedLine =
      typeof msg?.line === "number" && Number.isFinite(msg.line) && msg.line >= 1 ? Math.floor(msg.line) : undefined;
    const requestedColumn =
      typeof msg?.column === "number" && Number.isFinite(msg.column) && msg.column >= 1
        ? Math.floor(msg.column)
        : undefined;
    const target = await resolveLocalFileLinkTarget(rawFsPath, {
      requestedLine,
      requestedColumn,
      baseDirs: collectChatLocalLinkBaseDirs(
        state,
        ...(vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath),
      ),
      projectPathMappings: buildChatProjectPathMappings(state),
      claudeSessionFsPath: state.historySource === "claude" ? state.fsPath : undefined,
    });

    if (!target) {
      void vscode.window.showErrorMessage(t("chat.attachment.openFailed", rawFsPath));
      return;
    }

    const opened =
      typeof target.line === "number" ? await openLinkedFileInEditor(target) : await openFileWithVsCodeOpenCommand(target.fsPath);
    if (!opened) {
      void vscode.window.showErrorMessage(t("chat.attachment.openFailed", rawFsPath));
    }
  }

  private async openMarkdownFileLink(panel: vscode.WebviewPanel, msg: any): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!panel.active || !panel.visible || !this.isCurrentPanelSessionRequest(state, msg, "openMarkdownFileLink") || !this.isCurrentSessionInfoAction(panel, state, msg)) return;
    // A long Windows path can use nine URL characters for each UTF-16 code unit.
    const maxHrefLength = 32767 * 9 + 4096;
    const href = typeof msg.href === "string" && msg.href.length <= maxHrefLength && !/[\u0000-\u001f\u007f]/u.test(msg.href) ? msg.href : "";
    if (!href) return;
    const viewRevision = this.viewStateRevisionByPanel.get(panel);
    const isCurrent = () => panel.active && panel.visible && this.viewStateRevisionByPanel.get(panel) === viewRevision &&
      this.isCurrentSessionInfoAction(panel, state, msg);
    const target = await resolveLocalFileLinkTarget(href, {
      markdownHref: true,
      baseDirs: collectChatLocalLinkBaseDirs(state, ...(vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri.fsPath)),
      projectPathMappings: buildChatProjectPathMappings(state),
      claudeSessionFsPath: state.historySource === "claude" ? state.fsPath : undefined,
    });
    if (!isCurrent()) return;
    const opened = target && (target.line === undefined ? await openFileWithVsCodeOpenCommand(target.fsPath) : await openLinkedFileInEditor(target, isCurrent));
    if (!opened && isCurrent()) void vscode.window.showErrorMessage(t("chat.attachment.openFailed", href));
  }

  private async openCodexHistoryThread(panel: vscode.WebviewPanel, msg: any): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!panel.active || !panel.visible || !this.isCurrentPanelSessionRequest(state, msg, "openCodexHistoryThread") || !this.isCurrentSessionInfoAction(panel, state, msg)) return;
    const id = parseCodexThreadLink(msg.href);
    if (!id) return;
    const viewRevision = this.viewStateRevisionByPanel.get(panel);
    const access = prepareCodexThreadNavigation({ fsPath: state.fsPath, sessionId: state.codexSessionId, openFile: state.codexThreadFileOpener },
      id, () => this.historyService.getIndex(), getConfig);
    if (!access) {
      void vscode.window.showInformationMessage(t("chat.codexThread.unavailable"));
      return;
    }
    if (access.target.cacheKey === normalizeCacheKey(state.fsPath)) return;
    const isRevealCurrent = () => panel.active && panel.visible && this.viewStateRevisionByPanel.get(panel) === viewRevision;
    const isRequestCurrent = () => this.isCurrentSessionInfoAction(panel, state, msg);
    if (!(await access.verify())) {
      if (isRevealCurrent() && isRequestCurrent()) void vscode.window.showInformationMessage(t("chat.codexThread.unavailable"));
      return;
    }
    await this.openSessionPreferExisting(access.target, { fallbackKind: "session", preserveFocus: false,
      codexThreadAccess: access, isRevealCurrent, isRequestCurrent });
  }

  private resolveChatPathModeState(
    sessionCwd: string | undefined,
    sessionDisplayCwd: string | undefined,
    requestedMode: ChatWebviewPathMode | undefined,
    previousEnabled: boolean | undefined,
  ): { mode: ChatWebviewPathMode; enabled: boolean } {
    const cwd = typeof sessionCwd === "string" ? sessionCwd.trim() : "";
    const displayCwd = typeof sessionDisplayCwd === "string" ? sessionDisplayCwd.trim() : "";
    const association = cwd ? this.projectAssociationStore.getBySourceCwd(cwd) : null;
    const enabled =
      association?.mode === "relocate" &&
      !!cwd &&
      !!displayCwd &&
      normalizeCacheKey(cwd) !== normalizeCacheKey(displayCwd);
    if (!enabled) return { mode: "recorded", enabled: false };
    const mode = requestedMode === "recorded" && previousEnabled !== false ? "recorded" : "relocated";
    return { mode, enabled: true };
  }

  private buildCliResumeSnapshot(
    panel: vscode.WebviewPanel,
    revision = this.getResumeRevision(panel),
  ): ChatCliResumeSnapshot {
    try {
      const state = this.stateByPanel.get(panel);
      const session = state ? this.findPanelSessionByFsPath(state.fsPath) : undefined;
      const config = getConfig();
      const buildTarget = (target: CliResumeTarget): ChatCliResumeTargetSnapshot => {
        const configuredMethod = target === "codex" ? config.resumeCodexMethod : target === "antigravity" ? config.resumeAntigravityMethod : config.resumeClaudeMethod;
        let extension = evaluateExtensionResumeAction(session, target);
        let cli = this.evaluateCliResumeAction(session, target);
        if (target === "antigravity" && session?.source === "antigravity") {
          const scope = this.nativeSourceScopeByPanel?.get(panel);
          if (!scope || !isAntigravitySourceScopeCurrent(scope, config, this.historyService.getIndex())) {
            extension = { available: false, reason: "rootUnverified" };
            cli = { available: false, reason: "rootUnverified" };
          }
          if (!vscode.workspace.isTrusted) extension = { available: false, reason: "workspaceUntrusted" };
          else if (vscode.env.remoteName) extension = { available: false, reason: "remoteHostMismatch" };
        }
        if (target === "antigravity" && cli.available) {
          const capability = this.nativeResumeCapabilityByPanel.get(panel);
          if (!capability?.available || capability.revision !== revision || capability.readerRevision !== antigravityReader.getConfigurationRevision() || capability.identityKey !== session?.identityKey) cli = { available: false, reason: "rootUnverified" };
        }
        const preferred = this.resumeMethodStore.get(target);
        const other: ResumeActionMethod = preferred === "extension" ? "cli" : "extension";
        const preferredAction = preferred === "extension" ? extension : cli;
        const otherAction = other === "extension" ? extension : cli;
        const primaryMethod =
          configuredMethod === "both"
            ? preferredAction.available || !otherAction.available
              ? preferred
              : other
            : configuredMethod;
        return {
          configuredMethod,
          primaryMethod,
          extension,
          cli,
        };
      };
      return {
        revision,
        codex: buildTarget("codex"),
        claude: buildTarget("claude"),
        antigravity: buildTarget("antigravity"),
      };
    } catch {
      // Resume is optional UI and must not block delivery of the session model.
      this.logger?.debug("resume snapshot build failed");
      const unavailable: ChatCliResumeTargetSnapshot = {
        configuredMethod: "extension",
        primaryMethod: "extension",
        extension: { available: false, reason: "unknown" },
        cli: { available: false, reason: "unknown" },
      };
      return {
        revision,
        codex: unavailable,
        claude: unavailable,
        antigravity: unavailable,
      };
    }
  }

  private async refreshAntigravityResumeCapability(panel: vscode.WebviewPanel, revision: number): Promise<void> {
    const state = this.stateByPanel.get(panel), session = state ? this.findPanelSessionByFsPath(state.fsPath) : undefined;
    if (!state || !session || session.source !== "antigravity") return;
    const readerRevision = antigravityReader.getConfigurationRevision();
    const current = (): boolean => !this.resumeDisposed && this.readyByPanel.get(panel) === true && this.stateByPanel.get(panel) === state && this.getResumeRevision(panel) === revision
      && this.findPanelSessionByFsPath(state.fsPath)?.identityKey === session.identityKey && antigravityReader.getConfigurationRevision() === readerRevision
      && !!this.nativeSourceScopeByPanel?.get(panel) && isAntigravitySourceScopeCurrent(this.nativeSourceScopeByPanel.get(panel)!, getConfig(), this.historyService.getIndex());
    try {
      const result = await this.nativeResumeProbes.schedule(() => verifyAntigravityCliResume(session, readerRevision), () => !current(), 1500);
      if (!current()) return;
      this.nativeResumeCapabilityByPanel.set(panel, { revision, readerRevision, identityKey: session.identityKey, available: result.status === "completed" && result.value });
      await postLocalizedMessage(panel.webview, "chat", { type: "resumePresentation", snapshot: this.buildCliResumeSnapshot(panel, revision) });
    } catch { this.logger?.debug("Antigravity resume capability delivery unavailable"); }
  }

  private evaluateCliResumeAction(
    session: SessionSummary | undefined,
    target: CliResumeTarget,
  ): ChatResumeActionSnapshot {
    if (!session || session.source !== target) return { available: false, reason: "wrongSource" };
    if (session.storage.archiveState !== "active") return { available: false, reason: "archived" };
    if (session.meta.claudeAgent || !validateCliResumeSessionId(session.meta.id, target)) {
      return { available: false, reason: "invalidSessionId" };
    }
    if (!vscode.workspace.isTrusted) return { available: false, reason: "workspaceUntrusted" };
    return {
      available: isCliResumeSessionEligible(session, target),
      reason: "available",
    };
  }

  private buildI18n(): Record<string, string> {
    return buildWebviewI18n("chat");
  }

  private buildDateTime(): { timeZone: string } {
    // Resolve the system display time zone independently of UI language.
    const { timeZone } = resolveDateTimeSettings();
    return { timeZone };
  }

  private nextLiveObservationRequestSequence(): number {
    const current = Number.isSafeInteger(this.liveObservationRequestSequence)
      ? this.liveObservationRequestSequence
      : 0;
    if (current >= Number.MAX_SAFE_INTEGER) {
      this.liveSessionObservationByPath.clear();
      this.liveObservationRequestSequence = 1;
      return 1;
    }
    this.liveObservationRequestSequence = current + 1;
    return this.liveObservationRequestSequence;
  }

  private async prepareLiveSessionActivity(
    state: ChatPanelState,
    summary: SessionSummary | undefined,
    config: ReturnType<typeof getConfig>,
    activityEvidence: ChatSourceActivityEvidence,
    requestSequence: number,
  ): Promise<PreparedLiveSessionActivity> {
    const isActiveTurnTimelineSession = isActiveTurnTimelineSessionPath(
      state.fsPath,
      state.historySource,
      summary,
      config,
    );
    if (!isActiveTurnTimelineSession || !state.sessionId) {
      return { clearPathObservation: true };
    }
    const observedAtMs = Date.now();
    const fingerprint = await readSessionFingerprint(state.fsPath);
    if (!fingerprint) {
      const bootstrap = resolveLiveActivityBootstrap(activityEvidence, undefined, observedAtMs);
      return bootstrap ? { fallbackActivityAtMs: bootstrap.effectiveActivityAtMs } : {};
    }

    const pathKey = normalizeCacheKey(state.fsPath);
    const previous = this.liveSessionObservationByPath.get(pathKey);
    const candidate = buildLiveSessionObservation(previous, {
      sessionId: state.sessionId,
      fingerprint,
      activityEvidence,
      requestSequence,
      observedAtMs,
    });
    const preview = mergeLiveSessionObservation(previous, candidate);
    return {
      ...(candidate ? { candidate } : {}),
      ...(preview?.sessionId === state.sessionId && preview.effectiveActivityAtMs !== undefined
        ? { fallbackActivityAtMs: preview.effectiveActivityAtMs }
        : {}),
    };
  }

  private commitLiveSessionObservation(
    state: ChatPanelState,
    prepared: PreparedLiveSessionActivity | undefined,
  ): LiveSessionObservation | undefined {
    const observations = this.liveSessionObservationByPath;
    const pathKey = normalizeCacheKey(state.fsPath);
    if (prepared?.clearPathObservation) {
      observations.delete(pathKey);
      return undefined;
    }
    const candidate = prepared?.candidate;
    if (!candidate || candidate.sessionId !== state.sessionId) return undefined;
    const merged = mergeLiveSessionObservation(observations.get(pathKey), candidate);
    if (merged) observations.set(pathKey, merged);
    return merged;
  }

  private withLiveRunningTurnStatus(
    model: ChatSessionModel,
    state: ChatPanelState,
    panel: vscode.WebviewPanel,
    summary: SessionSummary | undefined,
    config: ReturnType<typeof getConfig>,
    effectiveActivityAtMs: number | undefined,
  ): ChatSessionModel {
    const turns = Array.isArray(model.turns) ? model.turns : [];
    if (turns.length === 0) return model;

    if (model.meta.historySource === "antigravity") {
      const latest = turns.at(-1);
      const live = latest?.displayStatus === "running" && config.chatTurnTimelineMode === "live"
        && isPanelObservingLiveSession(state, this.readyByPanel.get(panel) === true)
        && isLiveActivityFresh(latest.runningActivityAtIso ? Date.parse(latest.runningActivityAtIso) : undefined, Date.now());
      return { ...model, turns: turns.map(turn => ({ ...turn, displayStatus: live && turn === latest ? "running" : turn.status })), liveRunningTurnId: live ? latest.id : undefined };
    }

    const activeTurnId = normalizeChatTurnId(model.activeTurnId);
    const activeTurn = activeTurnId ? turns.find((turn) => normalizeChatTurnId(turn.id) === activeTurnId) : undefined;
    let liveRunningTurnId: string | undefined;

    if (
      activeTurn &&
      activeTurn.status === "incomplete" &&
      isActiveTurnTimelineSessionPath(state.fsPath, state.historySource, summary, config) &&
      isPanelObservingLiveSession(state, this.readyByPanel.get(panel) === true) &&
      isLiveActivityFresh(effectiveActivityAtMs, Date.now())
    ) {
      liveRunningTurnId = activeTurn.id;
    }

    const activeTurnItemCount = getTurnItemCount(activeTurn);
    const nextTurns =
      liveRunningTurnId || !activeTurn || activeTurnItemCount > 0
        ? turns
        : turns.filter((turn) => normalizeChatTurnId(turn.id) !== activeTurnId);
    const modelWithoutLiveTurnState: ChatSessionModel = { ...model };
    delete modelWithoutLiveTurnState.activeTurnId;
    delete modelWithoutLiveTurnState.liveRunningTurnId;
    const keepActiveTurnId = !!(liveRunningTurnId || activeTurnItemCount > 0);

    return {
      ...modelWithoutLiveTurnState,
      turns: nextTurns.map((turn) => ({
        ...turn,
        displayStatus: liveRunningTurnId && turn.id === liveRunningTurnId ? "running" : turn.status,
      })),
      ...(liveRunningTurnId ? { liveRunningTurnId } : {}),
      ...(keepActiveTurnId && model.activeTurnId ? { activeTurnId: model.activeTurnId } : {}),
    };
  }

  private updateLiveRunningExpiry(
    panel: vscode.WebviewPanel,
    state: ChatPanelState,
    model: ChatSessionModel,
    effectiveActivityAtMs: number | undefined,
  ): void {
    this.cancelLiveRunningExpiry(panel);
    if (model.meta.historySource === "antigravity") {
      const timestamp = model.turns?.find(turn => turn.id === model.liveRunningTurnId)?.runningActivityAtIso;
      effectiveActivityAtMs = timestamp ? Date.parse(timestamp) : undefined;
    }
    if (
      !model.liveRunningTurnId ||
      !state.sessionId ||
      !state.sessionInfoRevision ||
      state.autoRefreshMode === "off" ||
      !isLiveActivityFresh(effectiveActivityAtMs, Date.now())
    ) {
      return;
    }
    this.scheduleLiveRunningExpiry(panel, {
      pathKey: normalizeCacheKey(state.fsPath),
      sessionId: state.sessionId,
      sessionInfoRevision: state.sessionInfoRevision,
      effectiveActivityAtMs,
    });
  }

  private scheduleLiveRunningExpiry(
    panel: vscode.WebviewPanel,
    context: Omit<LiveRunningExpiry, "timer">,
  ): void {
    this.cancelLiveRunningExpiry(panel);
    const expiryAtMs = getLiveActivityExpiryAtMs(context.effectiveActivityAtMs);
    if (expiryAtMs === undefined) return;
    const delayMs = Math.max(1, Math.ceil(expiryAtMs - Date.now() + 1));
    let expiry!: LiveRunningExpiry;
    const timer = setTimeout(() => this.handleLiveRunningExpiry(panel, expiry), delayMs);
    expiry = { ...context, timer };
    this.liveRunningExpiryByPanel.set(panel, expiry);
  }

  private handleLiveRunningExpiry(panel: vscode.WebviewPanel, expiry: LiveRunningExpiry): void {
    if (this.liveRunningExpiryByPanel.get(panel) !== expiry) return;
    this.liveRunningExpiryByPanel.delete(panel);

    const state = this.stateByPanel.get(panel);
    if (
      !state ||
      normalizeCacheKey(state.fsPath) !== expiry.pathKey ||
      state.sessionId !== expiry.sessionId ||
      state.autoRefreshMode === "off"
    ) {
      return;
    }

    if (state.sessionInfoRevision !== expiry.sessionInfoRevision) {
      // A newer state may have committed even when its Webview delivery failed.
      this.queueLiveExpiryRefresh(panel, state);
      return;
    }

    const now = Date.now();
    if (isLiveActivityFresh(expiry.effectiveActivityAtMs, now)) {
      this.scheduleLiveRunningExpiry(panel, {
        pathKey: expiry.pathKey,
        sessionId: expiry.sessionId,
        sessionInfoRevision: expiry.sessionInfoRevision,
        effectiveActivityAtMs: expiry.effectiveActivityAtMs,
      });
      return;
    }

    this.queueLiveExpiryRefresh(panel, state);
  }

  private queueLiveExpiryRefresh(panel: vscode.WebviewPanel, state: ChatPanelState): void {
    if ((this.sessionDataInFlightSequencesByPanel.get(panel)?.size ?? 0) > 0) {
      this.liveExpiryRefreshPendingByPanel.add(panel);
      return;
    }
    this.requestOrDeferLiveExpiryRefresh(panel, state);
  }

  private requestOrDeferLiveExpiryRefresh(panel: vscode.WebviewPanel, state: ChatPanelState): void {
    if (this.stateByPanel.get(panel) !== state || state.autoRefreshMode === "off") return;
    if (canAutoRefreshInWindow() && this.readyByPanel.get(panel)) {
      this.requestAutoRefresh(panel, state.autoRefreshMode);
      return;
    }
    this.stateByPanel.set(panel, { ...state, pendingAutoRefresh: true });
  }

  private flushPendingLiveExpiryRefresh(panel: vscode.WebviewPanel): void {
    if (!this.liveExpiryRefreshPendingByPanel.has(panel)) return;
    this.liveExpiryRefreshPendingByPanel.delete(panel);
    const state = this.stateByPanel.get(panel);
    if (state) this.requestOrDeferLiveExpiryRefresh(panel, state);
  }

  private cancelLiveRunningExpiry(panel: vscode.WebviewPanel): void {
    const expiry = this.liveRunningExpiryByPanel.get(panel);
    if (expiry) clearTimeout(expiry.timer);
    this.liveRunningExpiryByPanel.delete(panel);
    this.liveExpiryRefreshPendingByPanel.delete(panel);
  }

  private pruneLiveSessionObservations(): void {
    const observations = this.liveSessionObservationByPath;
    if (observations.size === 0) return;
    const activePathKeys = new Set<string>();
    for (const panel of this.getOpenPanels()) {
      const state = this.stateByPanel.get(panel);
      if (state && state.autoRefreshMode !== "off") {
        activePathKeys.add(normalizeCacheKey(state.fsPath));
      }
    }
    for (const pathKey of observations.keys()) {
      if (!activePathKeys.has(pathKey)) observations.delete(pathKey);
    }
  }

  private async refreshPanelTitleFromFile(panel: vscode.WebviewPanel): Promise<void> {
    const titleRefreshSequence = this.nextTitleRefreshSequence(panel);
    const state = this.stateByPanel.get(panel);
    if (!state) return;
    if (!(await this.ensurePanelSessionFile(panel, state))) return;
    if (!this.isTitleRefreshCurrent(panel, state, titleRefreshSequence)) return;

    const config = getConfig();
    const existingSummary = this.historyService.isCurrentIndexForConfig(config)
      ? this.findPanelSessionByFsPath(state.fsPath)
      : undefined;
    const sourceRoot = state.historySource === "claude" ||
      (state.historySource === undefined && isPathInsideRoot(state.fsPath, config.claudeSessionsRoot))
      ? config.claudeSessionsRoot : config.sessionsRoot;
    const summary =
      existingSummary ??
      (await buildSessionSummary({
        sessionsRoot: config.sessionsRoot,
        sourceRoot,
        fsPath: state.fsPath,
        previewMaxMessages: config.previewMaxMessages,
        timeZone: this.buildDateTime().timeZone,
      }));
    if (!summary) return;
    if (!this.isTitleRefreshCurrent(panel, state, titleRefreshSequence)) return;

    const displaySummary = await this.historyService.resolveDisplaySummary(
      applyPanelHistoryDateBasis(summary, config.historyDateBasis),
      config,
    );
    if (!this.isTitleRefreshCurrent(panel, state, titleRefreshSequence)) return;
    this.applyPanelPresentation(panel, displaySummary, state.kind);
  }

  private nextTitleRefreshSequence(panel: vscode.WebviewPanel): number {
    const sequence = (this.titleRefreshSequenceByPanel.get(panel) ?? 0) + 1;
    this.titleRefreshSequenceByPanel.set(panel, sequence);
    return sequence;
  }

  private isTitleRefreshCurrent(
    panel: vscode.WebviewPanel,
    state: ChatPanelState,
    sequence: number,
  ): boolean {
    return (
      this.stateByPanel.get(panel) === state &&
      this.titleRefreshSequenceByPanel.get(panel) === sequence
    );
  }

  private async ensureSessionFileAvailable(fsPath: string): Promise<boolean> {
    const trimmed = typeof fsPath === "string" ? fsPath.trim() : "";
    if (!trimmed) return false;
    try {
      const stat = await vscode.workspace.fs.stat(vscode.Uri.file(trimmed));
      return (stat.type & vscode.FileType.File) !== 0;
    } catch {
      try { return Boolean(await resolveSessionFilePath(trimmed)); } catch { return false; }
    }
  }

  private isCurrentSessionInfoAction(
    panel: vscode.WebviewPanel,
    state: ChatPanelState,
    msg: any,
  ): boolean {
    const revision = sanitizePositiveSequence(msg?.revision);
    return (
      revision > 0 &&
      revision === state.sessionInfoRevision &&
      this.stateByPanel.get(panel) === state
    );
  }

  private async postSessionInfoActionResult(
    panel: vscode.WebviewPanel,
    state: ChatPanelState,
    action: SessionInfoAction,
    ok: boolean,
    message: string,
  ): Promise<void> {
    if (
      this.stateByPanel.get(panel) !== state ||
      !state.sessionInfoRevision
    ) {
      return;
    }
    await postLocalizedMessage(panel.webview, "chat", {
      type: "sessionInfoActionResult",
      action,
      ok,
      message,
      revision: state.sessionInfoRevision,
    });
  }

  private async ensurePanelSessionFile(panel: vscode.WebviewPanel, state: ChatPanelState): Promise<boolean> {
    if (!this.isNativePanelScopeCurrent(panel, state)) return false;
    const available = await this.ensureSessionFileAvailable(state.fsPath);
    if (this.stateByPanel.get(panel) !== state) return false;
    if (!this.isNativePanelScopeCurrent(panel, state)) return false;
    if (available) return true;
    await this.handleMissingSession(panel, state.fsPath);
    return false;
  }

  private revokeNativePanelCapabilities(panel: vscode.WebviewPanel): void {
    this.nativeSourceScopeByPanel?.delete(panel);
    this.imageDataByPanel?.delete(panel);
    this.startupImageRequestsByPanel?.delete(panel);
    this.documentDataByPanel?.delete(panel);
    this.fileHistoryTargetsByPanel?.delete(panel);
    this.patchEntryDetailRequestsByPanel?.delete(panel);
    this.bookmarkTargetsByPanel?.delete(panel);
    this.nativeResumeCapabilityByPanel?.delete(panel);
  }

  private isStartupNativeScopeCurrent(state: ChatPanelState, scope: AntigravitySourceScope): boolean {
    const preview = state.startupSelection && this.historyService.getStartupNativeReadIndex(state.startupSelection.session);
    return Boolean(preview && isAntigravitySourceScopeCurrent(scope, getConfig(), preview));
  }

  private isNativePanelScopeCurrent(panel: vscode.WebviewPanel, state: ChatPanelState): boolean {
    if (state.historySource !== "antigravity" && path.extname(state.fsPath).toLowerCase() !== ".db") return true;
    const scope = this.nativeSourceScopeByPanel?.get(panel);
    if (scope && isAntigravitySourceScopeCurrent(scope, getConfig(), this.historyService.getIndex())) return true;
    if (scope && this.isStartupNativeScopeCurrent(state, scope)) return false;
    this.revokeNativePanelCapabilities(panel);
    if (this.stateByPanel.get(panel) === state) void postLocalizedMessage(panel.webview, "chat", { type: "nativeSourceUnavailable", i18n: this.buildI18n() });
    return false;
  }

  private async handleMissingSession(
    panel: vscode.WebviewPanel | null,
    fsPath: string,
    options: { showMessage?: boolean; notify?: boolean } = {},
  ): Promise<void> {
    if (path.extname(fsPath).toLowerCase() === ".db" && !this.isNativePathInventoryVerified(fsPath)) {
      // An unavailable source does not establish deletion; preserve its serialized tab state.
      if (panel) await postLocalizedMessage(panel.webview, "chat", { type: "nativeSourceUnavailable", i18n: this.buildI18n() });
      return;
    }
    if (panel) this.disposePanel(panel);

    if (options.showMessage ?? true) {
      void vscode.window.showErrorMessage(t("app.openSessionFailed"));
    }
    if (!(options.notify ?? true)) return;
    try {
      await this.onMissingSession?.(fsPath);
    } catch {
      // A failed refresh notification must not break panel disposal.
    }
  }

  private isNativePathInventoryVerified(fsPath: string): boolean {
    const inventory = this.historyService.getIndex().sourceInventoryStates?.antigravity;
    return inventory?.status === "complete" && path.basename(path.dirname(fsPath)) === "conversations" &&
      inventory.allowedRoots.some(root => normalizeFsPathKey(root) === normalizeFsPathKey(path.dirname(path.dirname(fsPath))));
  }

  private getOpenPanels(): vscode.WebviewPanel[] {
    const panels = new Set<vscode.WebviewPanel>();
    if (this.reusablePanel) panels.add(this.reusablePanel);
    for (const panel of this.reusablePanels) panels.add(panel);
    for (const panel of this.panelsByKey.values()) panels.add(panel);
    for (const panel of this.allSessionPanels) panels.add(panel);
    for (const panel of this.branchPanels) panels.add(panel);
    return Array.from(panels);
  }

  private disposePanel(panel: vscode.WebviewPanel): void {
    try {
      panel.dispose();
    } catch {
      // Ignore dispose failures; the panel may already be closed.
    }
  }

  private resolveSessionIconPath(
    session: SessionSummary,
    kind: ChatPanelKind,
  ): { light: vscode.Uri; dark: vscode.Uri } {
    const agentPresentationEnabled =
      getConfig().agentRunsEnabled && this.codexAgentRuns.isPresentationEnabled();
    const agentRelation = agentPresentationEnabled
      ? this.codexAgentRuns.getPresentation(session, t("codexAgentRuns.subagent"), t("codexAgentRuns.guardian")).relation
      : undefined;
    return this.sessionIconResolver.resolve(
      session,
      agentPresentationEnabled,
      agentRelation,
      kind === "session" ? "dedicated" : "default",
    );
  }

  private applyPanelPresentation(
    panel: vscode.WebviewPanel,
    session: SessionSummary,
    kind: ChatPanelKind,
  ): void {
    this.placeholderTitlePanels.delete(panel);
    const title = buildPanelTitle(session);
    if (this.panelTitlePresentationByPanel.get(panel) !== title) {
      panel.title = title;
      this.panelTitlePresentationByPanel.set(panel, title);
    }
    this.applyPanelIconPath(panel, this.resolveSessionIconPath(session, this.retentionByPanel.has(panel) ? (this.getTabMode(panel) === "dedicated" ? "session" : "reusable") : kind));
  }

  private applyPanelIconPath(
    panel: vscode.WebviewPanel,
    iconPath: { light: vscode.Uri; dark: vscode.Uri },
  ): void {
    const presentationKey = `${iconPath.light.toString()}\n${iconPath.dark.toString()}`;
    if (this.panelIconPresentationByPanel.get(panel) === presentationKey) return;
    panel.iconPath = iconPath;
    this.panelIconPresentationByPanel.set(panel, presentationKey);
  }

  private notifyAutoRefreshConsumerVisibilityChanged(): void {
    this.autoRefreshConsumerVisibilityEmitter.fire();
  }

  private acceptStableViewLayoutReady(panel: vscode.WebviewPanel, revision: number): void {
    if (
      !Number.isSafeInteger(revision) ||
      revision < 0 ||
      !panel.visible ||
      !this.stateByPanel.has(panel) ||
      !this.stableViewLayoutCapablePanels.has(panel) ||
      revision !== (this.viewStateRevisionByPanel.get(panel) ?? 0)
    ) {
      return;
    }
    this.stableViewLayoutReadyPanels.add(panel);
    const latestState = this.stateByPanel.get(panel);
    if (
      canAutoRefreshInWindow() &&
      latestState?.pendingAutoRefresh &&
      latestState.autoRefreshMode !== "off" &&
      this.readyByPanel.get(panel)
    ) {
      this.requestAutoRefresh(panel, latestState.autoRefreshMode);
    }
  }

  private publishViewState(panel: vscode.WebviewPanel): void {
    const viewStateRevision = (this.viewStateRevisionByPanel.get(panel) ?? 0) + 1;
    this.viewStateRevisionByPanel.set(panel, viewStateRevision);
    this.stableViewLayoutReadyPanels.delete(panel);
    const viewStateDelivery = postLocalizedMessage(panel.webview, "chat", {
      type: "viewState",
      visible: panel.visible,
      revision: viewStateRevision,
      ...(panel.visible ? { displayOptions: getChatDisplayOptions() } : {}),
    });
    void Promise.resolve(viewStateDelivery).then(
      (delivered) => {
        if (!delivered) this.acceptStableViewLayoutReady(panel, viewStateRevision);
      },
      () => this.acceptStableViewLayoutReady(panel, viewStateRevision),
    );
  }

  private flushDeferredAutoRefresh(panel: vscode.WebviewPanel): void {
    const deferredPath = this.deferredAutoRefreshPathByPanel.get(panel);
    this.deferredAutoRefreshPathByPanel.delete(panel);
    const state = this.stateByPanel.get(panel);
    if (
      state &&
      (state.pendingAutoRefresh || deferredPath === normalizeCacheKey(state.fsPath))
    ) {
      this.requestAutoRefresh(panel, state.autoRefreshMode);
    }
  }

  private requestAutoRefresh(panel: vscode.WebviewPanel, mode: ChatWebviewAutoRefreshMode): void {
    const state = this.stateByPanel.get(panel);
    if (!state || state.autoRefreshMode === "off") return;
    if ((this.sessionDataInFlightSequencesByPanel.get(panel)?.size ?? 0) > 0) {
      // Keep request identity intact until model loading and delivery have settled.
      this.deferredAutoRefreshPathByPanel.set(panel, normalizeCacheKey(state.fsPath));
      return;
    }
    if (
      !this.readyByPanel.get(panel) ||
      !canAutoRefreshInWindow() ||
      (panel.visible &&
        this.stableViewLayoutCapablePanels.has(panel) &&
        !this.stableViewLayoutReadyPanels.has(panel))
    ) {
      if (!state.pendingAutoRefresh) {
        this.stateByPanel.set(panel, { ...state, pendingAutoRefresh: true });
      }
      return;
    }
    this.liveExpiryRefreshPendingByPanel.delete(panel);
    this.stateByPanel.set(panel, { ...state, pendingAutoRefresh: false });
    void postLocalizedMessage(panel.webview, "chat", { type: "requestReload", mode });
  }
}

function canAutoRefreshInWindow(): boolean {
  const { enabled, whenUnfocused } = getAutoRefreshConfig();
  return enabled && (vscode.window.state.focused || whenUnfocused);
}

function hasAgentRunsRelation(component: { nodes: readonly { unavailableParent: boolean }[] }): boolean {
  return component.nodes.length > 1 || component.nodes.some((node) => node.unavailableParent);
}

function buildBranchPresentationSessionKey(
  state: ChatPanelState,
  session: SessionSummary,
): string {
  return [normalizeCacheKey(state.fsPath), session.source, session.identityKey].join("\n");
}

function buildCodexAgentRunsRelationKey(component: CodexAgentComponent, currentIdentityKey: string): string {
  return JSON.stringify({
    currentIdentityKey,
    sessionCount: component.sessionCount,
    agentCount: component.agentCount,
    relationPartial: component.relationPartial,
    omittedCount: component.omittedCount,
    nodes: component.nodes.map((node) => ({
      id: node.id,
      parentId: node.parentId ?? "",
      isCurrent: node.isCurrent,
      isSubagent: node.isSubagent,
      unavailableParent: node.unavailableParent,
    })),
  });
}

function createAgentRunsContinuationToken(): string {
  // Tokens are scoped through the panel snapshot and never encode a session or file path.
  return randomBytes(24).toString("hex");
}

function toAgentRunsPresentationState(node: CodexAgentRunsWebviewNode): Record<string, unknown> {
  return {
    id: node.id, title: node.title, titleIsCustom: node.titleIsCustom,
    taskLabel: node.taskLabel, agentRole: node.agentRole, started: node.started, lastActivity: node.lastActivity,
    directChildCount: node.directChildCount, isBookmarked: node.isBookmarked, hasTags: node.hasTags, hasNote: node.hasNote,
  };
}

function isSameCodexAgentRunTarget(
  current: SessionSummary | undefined,
  requested: SessionSummary,
): boolean {
  return Boolean(
    current &&
    (current.source === "codex" || current.source === "claude") &&
    current.source === requested.source &&
    current.identityKey === requested.identityKey &&
    normalizeCacheKey(current.fsPath) === normalizeCacheKey(requested.fsPath),
  );
}

type PinnedSessionLookup = {
  cacheKeys: ReadonlySet<string>;
  identityKeys: ReadonlySet<string>;
};

function buildPinnedSessionLookup(pinStore: PinStore): PinnedSessionLookup {
  const pins = pinStore.getAll();
  return {
    cacheKeys: new Set(pins.map((pin) => pin.cacheKey)),
    identityKeys: new Set(
      pins.map((pin) => pin.identityKey).filter((identityKey): identityKey is string => Boolean(identityKey)),
    ),
  };
}

function isSessionPinnedInLookup(lookup: PinnedSessionLookup, session: SessionSummary): boolean {
  return lookup.cacheKeys.has(session.cacheKey) || lookup.identityKeys.has(session.identityKey);
}

function isSessionPinned(pinStore: PinStore, session: SessionSummary): boolean {
  return isSessionPinnedInLookup(buildPinnedSessionLookup(pinStore), session);
}

function formatAgentRunDateTime(localDate: string | undefined, timeLabel: string | undefined): string {
  const date = String(localDate ?? "").trim();
  const time = String(timeLabel ?? "").trim();
  return date && time ? `${date} ${time}` : date || time;
}

function sanitizeAgentRunWebviewText(value: unknown, fallback: string, maxLength = 320): string {
  const text = typeof value === "string" ? value.trim() : "";
  // Omit invalid optional text without rejecting the surrounding agent model or page.
  return text && text.length <= maxLength && !/[\u0000-\u001f\u007f]/u.test(text) ? text : fallback;
}

function randomNonce(): string {
  // Generates a nonce for CSP.
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let i = 0; i < 32; i += 1) out += chars[Math.floor(Math.random() * chars.length)]!;
  return out;
}

function formatWebviewDebugMessage(msg: any): string {
  const scope = sanitizeDebugToken(msg?.scope, "chatOpenPosition");
  const eventName = sanitizeDebugToken(msg?.event, "event");
  const details = msg?.details && typeof msg.details === "object" ? msg.details : {};
  const fields: Record<string, string | number | boolean | null | undefined> = { event: eventName };
  for (const [key, value] of Object.entries(details)) {
    const safeKey = sanitizeDebugToken(key, "key");
    if (typeof value === "number" || typeof value === "boolean" || value == null) fields[safeKey] = value;
    else fields[safeKey] = sanitizeDebugValue(value);
  }
  return formatDebugFields(`${scope} webview`, fields);
}

function sanitizeDebugToken(value: unknown, fallback: string): string {
  const text = String(value ?? "").trim().replace(/[^a-zA-Z0-9_.-]/g, "_");
  return text ? text.slice(0, 48) : fallback;
}

function sanitizeDebugValue(value: unknown): string | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : undefined;
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value == null) return "null";
  const text = String(value).replace(/[\r\n\t]/g, " ").trim();
  return text ? text.slice(0, 96) : undefined;
}

function debugSessionName(fsPath: string): string {
  if (path.extname(fsPath).toLowerCase() === ".db") return "native-database";
  const normalized = String(fsPath || "").replace(/\\/g, "/");
  const fileName = normalized.split("/").filter(Boolean).pop() ?? "unknown";
  return sanitizeDebugToken(fileName, "unknown");
}

function resolveSessionDetailMode(
  requestedMode: ChatSessionDetailMode | undefined,
  state: ChatPanelState,
): ChatSessionDetailMode {
  if (requestedMode === "full" || requestedMode === "summary") return requestedMode;
  if (state.revealTarget?.kind === "patchEntry") return DEFAULT_CHAT_SESSION_DETAIL_MODE;
  return DEFAULT_CHAT_SESSION_DETAIL_MODE;
}

function isSameChatPanelSession(
  left: ChatPanelState | undefined,
  right: ChatPanelState | undefined,
): boolean {
  return Boolean(
    left &&
    right &&
    left.kind === right.kind &&
    normalizeCacheKey(left.fsPath) === normalizeCacheKey(right.fsPath),
  );
}

function normalizeChatWebviewAutoRefreshMode(value: unknown): ChatWebviewAutoRefreshMode {
  return value === "preserve" || value === "follow" ? value : "off";
}

function normalizeChatSessionDetailMode(value: unknown): ChatSessionDetailMode | undefined {
  return value === "full" || value === "summary" ? value : undefined;
}

function normalizeChatWebviewPathMode(value: unknown): ChatWebviewPathMode {
  return value === "relocated" ? "relocated" : "recorded";
}

function normalizeChatWebviewPathModeOrUndefined(value: unknown): ChatWebviewPathMode | undefined {
  return value === "recorded" || value === "relocated" ? value : undefined;
}

async function readSessionFingerprint(fsPath: string): Promise<SessionFileFingerprint | undefined> {
  const trimmed = typeof fsPath === "string" ? fsPath.trim() : "";
  if (!trimmed) return undefined;
  try {
    const stat = await vscode.workspace.fs.stat(vscode.Uri.file(trimmed));
    if ((stat.type & vscode.FileType.File) === 0) return undefined;
    return createSessionFileFingerprint(stat.mtime, stat.size);
  } catch {
    return undefined;
  }
}

function isActiveTurnTimelineSessionPath(
  fsPath: string,
  source: SessionSummary["source"] | undefined,
  summary: SessionSummary | undefined,
  config: ReturnType<typeof getConfig>,
): boolean {
  if (source !== "codex" && source !== "claude") return false;
  if (summary) {
    const expectedRootKind = source === "codex" ? "codexSessions" : "claudeSessions";
    return (
      summary.source === source &&
      summary.storage.archiveState === "active" &&
      summary.storage.rootKind === expectedRootKind
    );
  }
  const sessionsRoot = source === "codex" ? config.sessionsRoot : config.claudeSessionsRoot;
  return isPathInsideRoot(fsPath, sessionsRoot);
}

function isPanelObservingLiveSession(
  state: ChatPanelState,
  isReady: boolean,
): boolean {
  return isReady && state.autoRefreshMode !== "off";
}

function isPathInsideRoot(fsPath: string, rootPath: string): boolean {
  const target = normalizeExistingPath(fsPath);
  const root = normalizeExistingPath(rootPath);
  if (!target || !root) return false;
  const relative = path.relative(root, target);
  return relative === "" || (!!relative && !relative.startsWith("..") && !path.isAbsolute(relative));
}

function normalizeExistingPath(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    return path.resolve(trimmed);
  } catch {
    return "";
  }
}

function normalizeChatTurnId(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/[\u0000-\u001f\u007f]/gu, "").slice(0, 256);
}

function getTurnItemCount(turn: ChatTurnSummary | undefined): number {
  const value = turn && typeof turn.itemCount === "number" && Number.isFinite(turn.itemCount) ? turn.itemCount : 0;
  return Math.max(0, Math.floor(value));
}

function sanitizePageSearchSeed(value: unknown): SessionPageSearchSeed | undefined {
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

function sanitizeBranchModelId(value: unknown): string {
  const id = typeof value === "string" ? value.trim() : "";
  return /^[a-f0-9]{24}$/u.test(id) ? id : "";
}

function sanitizeBranchOccurrenceId(value: unknown): string {
  const id = typeof value === "string" ? value.trim() : "";
  return /^[a-f0-9]{64}$/u.test(id) ? id : "";
}

function sanitizeBranchCursor(value: unknown): string {
  const cursor = typeof value === "string" ? value.trim() : "";
  return /^(g|c)\.[0-9a-z]+\.[a-f0-9]{24}$/u.test(cursor) && cursor.length <= 256 ? cursor : "";
}

function sanitizeBranchGeneration(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : -1;
}

function sanitizePositiveSequence(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : -1;
}

function sanitizeChatPanelRestoreState(value: unknown): ChatPanelRestoreState | null {
  const source = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const restore = source.restore && typeof source.restore === "object" ? (source.restore as Record<string, unknown>) : source;
  if (restore.version !== 1) return null;

  const fsPath = typeof restore.fsPath === "string" ? restore.fsPath.trim() : "";
  if (!fsPath || fsPath.length > 4096) return null;
  if (restore.kind !== "session" && restore.kind !== "reusable" && restore.kind !== "branch") return null;
  const tabMode: ChatTabMode = restore.tabMode === "temporary" || restore.tabMode === "dedicated"
    ? restore.tabMode : restore.kind === "reusable" ? "temporary" : "dedicated";
  const kind: ChatPanelKind = restore.kind === "branch" ? "branch" : tabMode === "temporary" ? "reusable" : "session";
  const revealMessageIndex =
    typeof restore.revealMessageIndex === "number" && Number.isFinite(restore.revealMessageIndex)
      ? Math.max(0, Math.floor(restore.revealMessageIndex))
      : undefined;
  const revealTarget = sanitizeFileChangeHistoryRevealTarget(restore.revealTarget);
  const scrollY =
    typeof restore.scrollY === "number" && Number.isFinite(restore.scrollY)
      ? Math.max(0, Math.floor(restore.scrollY))
      : undefined;
  const topMessageIndex =
    typeof restore.topMessageIndex === "number" && Number.isFinite(restore.topMessageIndex)
      ? Math.max(0, Math.floor(restore.topMessageIndex))
      : undefined;
  const autoRefreshMode = normalizeChatWebviewAutoRefreshMode(restore.autoRefreshMode);
  const detailMode = normalizeChatSessionDetailMode(restore.detailMode);
  const pathMode = normalizeChatWebviewPathModeOrUndefined(restore.pathMode);
  return {
    version: 1,
    kind,
    tabMode,
    fsPath,
    ...(isBoundedSessionIdentityKey(restore.identityKey) ? { identityKey: restore.identityKey } : {}),
    ...(revealMessageIndex !== undefined ? { revealMessageIndex } : {}),
    ...(revealTarget ? { revealTarget } : {}),
    ...(scrollY !== undefined ? { scrollY } : {}),
    ...(topMessageIndex !== undefined ? { topMessageIndex } : {}),
    autoRefreshMode,
    ...(detailMode ? { detailMode } : {}),
    ...(pathMode ? { pathMode } : {}),
  };
}

function sanitizeFileChangeHistoryRevealTarget(value: unknown): FileChangeHistoryRevealTarget | undefined {
  if (!value || typeof value !== "object") return undefined;
  const source = value as Record<string, unknown>;
  if (source.kind !== "patchEntry") return undefined;
  const filePath = sanitizePatchDetailText(source.filePath, 4096);
  if (!filePath) return undefined;
  const movePath = sanitizePatchDetailText(source.movePath, 4096);
  const entryId = sanitizePatchDetailText(source.entryId, 512);
  const timestampIso = sanitizePatchDetailText(source.timestampIso, 128);
  const messageIndex =
    typeof source.messageIndex === "number" && Number.isFinite(source.messageIndex)
      ? Math.max(0, Math.floor(source.messageIndex))
      : undefined;
  return {
    kind: "patchEntry",
    filePath,
    ...(movePath ? { movePath } : {}),
    ...(entryId ? { entryId } : {}),
    ...(timestampIso ? { timestampIso } : {}),
    ...(messageIndex !== undefined ? { messageIndex } : {}),
  };
}

function sanitizePatchEntryDetailTarget(value: unknown): ChatPatchEntryDetailTarget | null {
  const source = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const entryId = sanitizePatchDetailText(source.entryId, 512);
  if (!entryId) return null;

  const callId = sanitizePatchDetailText(source.callId, 512);
  const filePath = sanitizePatchDetailText(source.path, 4096);
  const displayPath = sanitizePatchDetailText(source.displayPath, 4096);
  const movePath = sanitizePatchDetailText(source.movePath, 4096);
  const moveDisplayPath = sanitizePatchDetailText(source.moveDisplayPath, 4096);
  const changeType = sanitizePatchDetailChangeType(source.changeType);
  return {
    entryId,
    ...(callId ? { callId } : {}),
    ...(filePath ? { path: filePath } : {}),
    ...(displayPath ? { displayPath } : {}),
    ...(movePath ? { movePath } : {}),
    ...(moveDisplayPath ? { moveDisplayPath } : {}),
    ...(changeType ? { changeType } : {}),
  };
}

function sanitizePatchDetailText(value: unknown, maxLength: number): string | undefined {
  const text = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, "").trim() : "";
  if (!text) return undefined;
  return text.slice(0, Math.max(1, maxLength));
}

function sanitizePatchDetailChangeType(value: unknown): ChatPatchChangeType | undefined {
  return value === "create" ||
    value === "delete" ||
    value === "move" ||
    value === "rename" ||
    value === "update" ||
    value === "unknown"
    ? value
    : undefined;
}

function toWebviewChatSessionModel(model: ChatSessionModel, detailMode: ChatSessionDetailMode): ChatSessionModel {
  return detailMode === "full" ? toFullWebviewChatSessionModel(model) : toSummaryChatSessionModel(model);
}

function toFullWebviewChatSessionModel(model: ChatSessionModel): ChatSessionModel {
  return {
    ...model,
    items: model.items.map((item) => copyTimelineBookmarkIdentity(item, toFullWebviewTimelineItem(item))),
  };
}

function toFullWebviewTimelineItem(item: ChatTimelineItem): ChatTimelineItem {
  if (item.type === "claudeProgress") {
    const { claudeMessageUuid: _nativeUuid, ...publicItem } = item;
    return publicItem;
  }
  if (item.type === "message") return toWebviewMessageItem(item);
  if (item.type === "tool") return toFullToolItem(item);
  if (item.type === "patchGroup") return toFullPatchGroupItem(item);
  return { ...item };
}

function toSummaryChatSessionModel(model: ChatSessionModel): ChatSessionModel {
  return {
    ...model,
    items: model.items.map((item) => copyTimelineBookmarkIdentity(item, toSummaryTimelineItem(item))),
  };
}

function toSummaryTimelineItem(item: ChatTimelineItem): ChatTimelineItem {
  if (item.type === "claudeProgress") return toFullWebviewTimelineItem(item);
  if (item.type === "tool") return toSummaryToolItem(item);
  if (item.type === "patchGroup") return toSummaryPatchGroupItem(item);
  if (item.type === "message") return toWebviewMessageItem(item);
  return { ...item };
}

function toWebviewMessageItem(item: ChatMessageItem): ChatMessageItem {
  const { claudeMessageUuid: _nativeUuid, ...publicItem } = item;
  return {
    ...publicItem,
    attachments: item.attachments?.map((attachment) => toWebviewAttachment(attachment)),
  };
}

function toWebviewAttachment(attachment: ChatAttachment): ChatAttachment {
  if (attachment.type === "image") return sanitizeAttachmentForChannel(toWebviewImageAttachment(attachment), "webview");
  if (attachment.type === "document") return sanitizeAttachmentForChannel(toWebviewDocumentAttachment(attachment), "webview");
  return sanitizeAttachmentForChannel(attachment, "webview");
}

function toWebviewImageAttachment(image: ChatImageAttachment): ChatImageAttachment {
  const webviewImage: ChatImageAttachment = { ...image };
  if (webviewImage.status === "available" && hasNonEmptyString(webviewImage.src)) {
    delete webviewImage.src;
    webviewImage.dataOmitted = true;
  }
  return webviewImage;
}

function toWebviewDocumentAttachment(document: ChatDocumentAttachment): ChatDocumentAttachment {
  const webviewDocument: ChatDocumentAttachment = { ...document };
  if (webviewDocument.payload) {
    delete webviewDocument.payload;
    webviewDocument.dataOmitted = true;
  }
  return webviewDocument;
}

function toFullToolItem(item: ChatToolItem): ChatToolItem {
  return {
    ...item,
    attachments: item.attachments?.map((attachment) => toWebviewAttachment(attachment)),
    presentation: item.presentation ? { ...item.presentation } : undefined,
  };
}

function toSummaryToolItem(item: ChatToolItem): ChatToolItem {
  const hasHeavyDetails =
    item.detailsOmitted === true || hasNonEmptyString(item.argumentsText) || hasNonEmptyString(item.outputText);
  const hasDisplayableDetails = item.hasDisplayableDetails === true ||
    hasUnnamedToolDetail(item.name, item.argumentsText) || hasUnnamedToolDetail(item.name, item.outputText);
  return copyAntigravityTargetFingerprint(item, {
    type: "tool",
    messageIndex: item.messageIndex,
    turnId: item.turnId,
    timestampIso: item.timestampIso,
    name: item.name,
    callId: item.callId,
    ...(item.advisor ? { advisor: { ...item.advisor } } : {}),
    attachments: item.attachments?.map((attachment) => toWebviewAttachment(attachment)),
    sentFiles: item.sentFiles ? { ...item.sentFiles } : undefined,
    execution: item.execution ? { ...item.execution } : undefined,
    presentation: item.presentation ? { ...item.presentation } : undefined,
    ...(hasHeavyDetails ? { detailsOmitted: true } : {}),
    ...(hasDisplayableDetails ? { hasDisplayableDetails: true } : {}),
  });
}

function toFullPatchGroupItem(item: ChatPatchGroupItem): ChatPatchGroupItem {
  return {
    ...item,
    entries: item.entries.map((entry) => toFullPatchEntry(entry)),
  };
}

function toSummaryPatchGroupItem(item: ChatPatchGroupItem): ChatPatchGroupItem {
  return {
    ...item,
    entries: item.entries.map((entry) => toSummaryPatchEntry(entry)),
  };
}

function toFullPatchEntry(entry: ChatPatchEntry): ChatPatchEntry {
  return {
    ...entry,
    hunks: Array.isArray(entry.hunks)
      ? entry.hunks.map((hunk) => ({
          ...hunk,
          rows: Array.isArray(hunk.rows) ? hunk.rows.map((row) => ({ ...row })) : [],
        }))
      : [],
  };
}

function toSummaryPatchEntry(entry: ChatPatchEntry): ChatPatchEntry {
  const hunks = Array.isArray(entry.hunks) ? entry.hunks : [];
  const hasHunkRows = hunks.some((hunk) => Array.isArray(hunk.rows) && hunk.rows.length > 0);
  return {
    ...entry,
    detailsOmitted: hasHunkRows ? true : entry.detailsOmitted,
    hunks: hasHunkRows ? [] : hunks.map((hunk) => ({ ...hunk, rows: Array.isArray(hunk.rows) ? [...hunk.rows] : [] })),
  };
}

// Count new display text without counting the existing internal raw body again.
function countNotificationPresentationText(entries: readonly { summary?: string; result?: string; details?: import("./chatTypes").ChatNotificationDetails }[]): number {
  let total = 0;
  for (const entry of entries) {
    total += (entry.summary?.length ?? 0) + (entry.result?.length ?? 0);
    const details = entry.details;
    if (!details) continue;
    for (const key of ["taskId", "toolUseId", "taskType", "outputFile", "rawStatus", "note", "event", "worktreePath", "worktreeBranch"] as const) total += details[key]?.length ?? 0;
    for (const variant of details.rawVariants ?? []) total += variant.text.length;
  }
  return total;
}

async function buildChatPerformanceStats(fsPath: string, model: ChatSessionModel): Promise<ChatPerformanceStats> {
  const stats: ChatPerformanceStats = {
    fileSizeBytes: 0,
    itemCount: Array.isArray(model.items) ? model.items.length : 0,
    messageChars: 0,
    diffGroupCount: 0,
    diffEntryCount: 0,
    diffLineEstimate: 0,
    imageCount: 0,
  };

  try {
    const stat = await vscode.workspace.fs.stat(vscode.Uri.file(fsPath));
    stats.fileSizeBytes = Number.isFinite(stat.size) ? Math.max(0, Math.floor(stat.size)) : 0;
  } catch {
    // File size is only a performance hint; keep rendering if it cannot be read.
  }

  for (const item of Array.isArray(model.items) ? model.items : []) {
    if (item.type === "note" && item.claudeNotice?.kind === "pluginNote") {
      stats.messageChars += item.claudeNotice.body.length;
      continue;
    }
    if (item.type === "systemEvent" && item.kind === "terminalOutput") {
      stats.messageChars += (item.stdout?.length ?? 0) + (item.stderr?.length ?? 0);
      continue;
    }
    if (item.type === "crossSessionMessage" || item.type === "taskNotification" || item.type === "systemReminder" || item.type === "claudeProgress" || item.type === "claudeQueuedInput" || item.type === "claudeVoiceCall" || item.type === "antigravityProgress") {
      stats.messageChars += typeof item.body === "string" ? item.body.length : 0;
      if (item.type === "taskNotification" && item.presentation) stats.messageChars += countNotificationPresentationText(item.presentation.entries);
      continue;
    }
    if (item.type === "message") {
      stats.messageChars += typeof item.text === "string" ? item.text.length : 0;
      stats.messageChars += countNotificationPresentationText((item.attachments ?? []).filter(attachment => attachment.type === "notification").map(attachment => ({ details: attachment.details })));
      stats.imageCount += Array.isArray(item.attachments)
        ? item.attachments.filter((attachment) => attachment?.type === "image").length
        : 0;
      continue;
    }
    if (item.type === "tool") {
      stats.messageChars += (item.sentFiles?.caption?.length ?? 0) + (item.sentFiles?.notice?.length ?? 0);
      stats.imageCount += Array.isArray(item.attachments)
        ? item.attachments.filter((attachment) => attachment?.type === "image").length
        : 0;
      continue;
    }
    if (item.type !== "patchGroup") continue;
    stats.diffGroupCount += 1;
    const entries = Array.isArray(item.entries) ? item.entries : [];
    stats.diffEntryCount += entries.length;
    for (const entry of entries) {
      stats.diffLineEstimate += Math.max(0, entry.added || 0) + Math.max(0, entry.removed || 0);
    }
  }

  return stats;
}

function hasNonEmptyString(value: unknown): boolean {
  return typeof value === "string" && value.length > 0;
}

function collectSaveableImages(model: ChatSessionModel): Map<string, SaveableChatImage> {
  const images = new Map<string, SaveableChatImage>();
  for (const item of model.items) {
    if (item.type !== "message" && item.type !== "tool") continue;
    const attachments = item.attachments;
    if (!Array.isArray(attachments)) continue;
    for (const image of attachments.filter((attachment): attachment is ChatImageAttachment => attachment?.type === "image")) {
      const saveable = toSaveableImage(image);
      if (!saveable) continue;
      images.set(image.id!, saveable);
    }
  }
  return images;
}

function collectSaveableDocuments(model: ChatSessionModel): Map<string, SaveableChatDocument> {
  const documents = new Map<string, SaveableChatDocument>();
  for (const item of model.items) {
    if (item.type !== "message" && item.type !== "tool") continue;
    const attachments = item.attachments;
    if (!Array.isArray(attachments)) continue;
    for (const document of attachments.filter(
      (attachment): attachment is ChatDocumentAttachment => attachment?.type === "document",
    )) {
      const saveable = toSaveableDocument(document);
      if (!saveable || !document.id) continue;
      documents.set(document.id, saveable);
    }
  }
  return documents;
}

function toSaveableImage(image: ChatImageAttachment): SaveableChatImage | null {
  const id = typeof image.id === "string" ? image.id.trim() : "";
  const src = typeof image.src === "string" ? image.src.trim() : "";
  if (!id || image.status !== "available" || !src) return null;

  const mimeType = readImageDataUriMimeType(src);
  if (!imageExtensionForMimeType(mimeType)) return null;
  return {
    src,
    mimeType,
    label: image.label || "image-attachment",
  };
}

function toSaveableDocument(document: ChatDocumentAttachment): SaveableChatDocument | null {
  if (!document.id || document.status !== "available" || !document.payload) return null;
  return {
    payload: document.payload,
    mimeType: document.mimeType,
    label: document.label || "document-attachment",
    documentKind: document.documentKind,
  };
}

function readImageDataUriMimeType(src: string): string {
  const match = /^data:([^;,]+)(?:[;,]|,)/iu.exec(src.trim());
  return normalizeImageMimeType(match?.[1]);
}

function decodeImageDataUri(src: string): { mimeType: string; extension: string; bytes: Uint8Array } | null {
  const trimmed = src.trim();
  const match = /^data:([^;,]+)((?:;[^,]*)?),(.*)$/isu.exec(trimmed);
  if (!match) return null;

  const mimeType = normalizeImageMimeType(match[1]);
  const extension = imageExtensionForMimeType(mimeType);
  if (!extension) return null;

  const metadata = match[2] ?? "";
  const payload = match[3] ?? "";
  if (!payload) return null;

  try {
    if (/(?:^|;)base64(?:;|$)/iu.test(metadata)) {
      return { mimeType, extension, bytes: Buffer.from(payload.replace(/\s/g, ""), "base64") };
    }
    return { mimeType, extension, bytes: Buffer.from(decodeURIComponent(payload), "utf8") };
  } catch {
    return null;
  }
}

function decodeDocumentPayload(document: SaveableChatDocument): { extension: string; bytes: Uint8Array } | null {
  const extension = documentExtensionForSave(document);
  try {
    if (document.payload.kind === "text") {
      return { extension, bytes: Buffer.from(document.payload.text, "utf8") };
    }
    return { extension, bytes: Buffer.from(document.payload.data.replace(/\s/g, ""), "base64") };
  } catch {
    return null;
  }
}

function documentExtensionForSave(document: SaveableChatDocument): string {
  const existing = path.extname(document.label).toLowerCase();
  if (existing && existing.length <= 12) return existing;
  const mimeType = String(document.mimeType ?? "").toLowerCase();
  if (mimeType === "application/pdf" || document.documentKind === "pdf") return ".pdf";
  if (mimeType === "text/markdown") return ".md";
  if (mimeType === "application/json") return ".json";
  if (mimeType.startsWith("text/") || document.documentKind === "text") return ".txt";
  return ".bin";
}

function normalizeImageMimeType(value: string | undefined): string {
  const normalized = String(value ?? "").trim().toLowerCase();
  return normalized === "image/jpg" ? "image/jpeg" : normalized;
}

function imageExtensionForMimeType(mimeType: string): string | null {
  if (mimeType === "image/png") return ".png";
  if (mimeType === "image/jpeg") return ".jpg";
  if (mimeType === "image/gif") return ".gif";
  if (mimeType === "image/webp") return ".webp";
  return null;
}

function resolveSessionSaveCwd(state: ChatPanelState): string | undefined {
  return isChatRelocatedPathMode(state) ? state.sessionDisplayCwd || state.sessionCwd : state.sessionCwd;
}

function collectChatLocalLinkBaseDirs(state: ChatPanelState, ...workspaceDirs: string[]): string[] {
  if (isChatRelocatedPathMode(state)) {
    return collectLocalLinkBaseDirs(state.sessionDisplayCwd, state.sessionCwd, ...workspaceDirs);
  }
  return collectLocalLinkBaseDirs(state.sessionCwd, ...workspaceDirs);
}

function buildChatProjectPathMappings(state: ChatPanelState): Array<{ sourceCwd: string; targetCwd: string }> {
  if (!isChatRelocatedPathMode(state)) return [];
  if (!state.sessionCwd || !state.sessionDisplayCwd) return [];
  if (normalizeCacheKey(state.sessionCwd) === normalizeCacheKey(state.sessionDisplayCwd)) return [];
  return [{ sourceCwd: state.sessionCwd, targetCwd: state.sessionDisplayCwd }];
}

function isChatRelocatedPathMode(state: ChatPanelState): boolean {
  return state.pathModeEnabled === true && state.pathMode === "relocated";
}

function buildDefaultImageSaveUri(sessionCwd: string | undefined, label: string, extension: string): vscode.Uri {
  const fileName = buildImageFileName(label, extension);
  const baseDir = typeof sessionCwd === "string" && sessionCwd.trim() ? sessionCwd.trim() : undefined;
  if (!baseDir) return vscode.Uri.file(fileName);
  return vscode.Uri.joinPath(vscode.Uri.file(baseDir), fileName);
}

function buildDefaultAttachmentSaveUri(sessionCwd: string | undefined, label: string, extension: string): vscode.Uri {
  const fileName = buildSafeFileName(label, extension, "document-attachment");
  const baseDir = typeof sessionCwd === "string" && sessionCwd.trim() ? sessionCwd.trim() : undefined;
  if (!baseDir) return vscode.Uri.file(fileName);
  return vscode.Uri.joinPath(vscode.Uri.file(baseDir), fileName);
}

function buildDefaultMermaidSaveUri(
  sessionCwd: string | undefined,
  diagramScope: MermaidExportScope,
  diagramScopeNumber: number,
  diagramOrdinal: number,
  extension: ".svg" | ".png" | ".mmd",
): vscode.Uri {
  const fileName = buildMermaidExportFileName(
    { diagramScope, diagramScopeNumber, diagramOrdinal },
    extension,
  );
  const baseDir = typeof sessionCwd === "string" && sessionCwd.trim() ? sessionCwd.trim() : undefined;
  if (!baseDir) return vscode.Uri.file(fileName);
  return vscode.Uri.joinPath(vscode.Uri.file(baseDir), fileName);
}

function getMermaidExportFilterLabel(format: MermaidExportFormat): string {
  if (format === "png") return t("chat.mermaid.pngFilter");
  if (format === "mmd") return t("chat.mermaid.sourceFilter");
  return t("chat.mermaid.svgFilter");
}

function buildImageFileName(label: string, extension: string): string {
  return buildSafeFileName(String(label || "image-attachment").replace(/\.(png|jpe?g|gif|webp)$/iu, ""), extension, "image-attachment");
}

function buildSafeFileName(label: string, extension: string, fallbackBase: string): string {
  const withoutKnownExtension = String(label || fallbackBase).replace(/\.[A-Za-z0-9]{1,12}$/u, "");
  let base = withoutKnownExtension
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "");
  if (!base) base = fallbackBase;
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/iu.test(base)) base = `file-${base}`;
  return `${base}${extension}`;
}

async function openFileWithVsCodeOpenCommand(fsPath: string): Promise<boolean> {
  try {
    await vscode.commands.executeCommand("vscode.open", vscode.Uri.file(fsPath));
    return true;
  } catch {
    return false;
  }
}

function formatError(error: unknown): string {
  return error instanceof Error && error.message ? error.message : String(error ?? t("common.unknownError"));
}

function isCodexForkNavigationSnapshot(
  snapshot: BranchNavigationSnapshot,
): snapshot is CodexForkNavigationSnapshot {
  return "source" in snapshot && snapshot.source === "codex";
}

function buildPanelTitle(session: SessionSummary): string {
  // Keep panel titles compact by truncating only the title segment.
  const shortTitle = truncateByDisplayWidth(session.displayTitle, 28, "...");
  return `${session.localDate} ${session.timeLabel} ${shortTitle}`;
}

function applyPanelHistoryDateBasis(
  session: SessionSummary,
  historyDateBasis: ReturnType<typeof getConfig>["historyDateBasis"],
): SessionSummary {
  const localDate = historyDateBasis === "lastActivity" ? session.lastActivityLocalDate : session.startedLocalDate;
  const timeLabel = historyDateBasis === "lastActivity" ? session.lastActivityTimeLabel : session.startedTimeLabel;
  return { ...session, localDate, timeLabel };
}
