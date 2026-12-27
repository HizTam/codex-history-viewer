import { resolveUiLanguage } from "../i18n";
import { buildWebviewI18n, postLocalizedMessage, localizationBootstrap } from "../localization/webviewLocalization";
import * as path from "node:path";
import * as vscode from "vscode";
import { ChatPanelManager } from "../chat/chatPanelManager";
import { t } from "../i18n";
import { getChatDisplayOptions, getConfig, type CodexHistoryViewerConfig } from "../settings";
import {
  elapsedMs,
  formatDebugFields,
  nowMs,
  sanitizeDebugError,
  sanitizeDebugToken,
} from "../services/debugLogUtils";
import type { HistoryService } from "../services/historyService";
import type { DebugLogger } from "../services/logger";
import { buildBookmarkKey, type BookmarkStore, type BookmarkTarget } from "../services/bookmarkStore";
import type { ProjectAssociationStore } from "../services/projectAssociationStore";
import { SearchIndexService } from "../services/searchIndexService";
import {
  GLOBAL_SEARCH_HISTORY_PROJECT_KEY,
  buildSearchHistoryEntryKey,
  normalizeSearchHistoryProjectKey,
  SearchHistoryStore,
  type SearchHistoryEntry,
} from "../services/searchHistoryStore";
import { resolveDateTimeSettings } from "../utils/dateTimeSettings";
import { normalizeCacheKey, normalizeFsPathKey, normalizeProjectKey, pathExists } from "../utils/fsUtils";
import {
  FILE_CHANGE_HISTORY_PAGE_SIZE,
  type FileChangeHistoryCandidate,
  type FileChangeHistoryCard,
  type FileChangeHistoryOrigin,
  type FileChangeHistoryRevealTarget,
  type FileChangeHistoryTarget,
  type FileChangeHistoryWebviewModel,
} from "./fileChangeHistoryTypes";
import { FileChangeHistoryService } from "./fileChangeHistoryService";
import { prioritizeFileChangeHistoryOrigin, sanitizeFileChangeHistoryOrigin } from "./fileChangeHistoryNavigation";
import { isSourceInventoryComplete, sourceInventoryConfigKey } from "../sessions/sourceInventory";
import { captureAntigravitySourceScope, isAntigravitySourceScopeCurrent, type AntigravitySourceScope } from "../antigravity/antigravitySessionScope";
import { findSameSessionHistorySource, isSameSessionHistoryPath, resolveCodexRolloutMainline } from "../sessions/codexRolloutRevisions";
import type { SessionSummary } from "../sessions/sessionTypes";

type StaleReason = "association" | "indexToolContent" | "sources";
interface FileChangeHistorySourceScope { readonly settingsKey: string; readonly native: AntigravitySourceScope }
function fileHistorySourceSettingsKey(config: CodexHistoryViewerConfig): string {
  return JSON.stringify([sourceInventoryConfigKey(config, "codex"), sourceInventoryConfigKey(config, "claude"), sourceInventoryConfigKey(config, "antigravity")]);
}

interface FileChangeHistoryPanelState {
  target: FileChangeHistoryTarget;
  navigationOrigin?: FileChangeHistoryOrigin;
  revealOnLoad?: boolean;
  initialCancellation?: vscode.CancellationTokenSource;
  restoreCardCount?: number;
  restoreScrollAnchor?: FileChangeHistoryScrollAnchor;
  generation: number;
  candidates: FileChangeHistoryCandidate[];
  sessionSnapshot?: readonly SessionSummary[];
  cards: FileChangeHistoryCard[];
  pendingCards: FileChangeHistoryCard[];
  nextCandidateIndex: number;
  hasMore: boolean;
  loading: boolean;
  antigravityUnavailable?: boolean;
  sourceScope?: FileChangeHistorySourceScope;
  sourceInvalidated?: boolean;
  staleReason?: StaleReason;
  loadMoreCancellation?: vscode.CancellationTokenSource;
}

interface SourceIconUris {
  light: string;
  dark: string;
}

interface FileChangeBookmarkState {
  cards: FileChangeHistoryCard[];
  bookmarkKeys: string[];
}

interface FileChangeHistoryRestoreState {
  version: 1;
  target: FileChangeHistoryTarget;
  navigationOrigin?: FileChangeHistoryOrigin;
  cardCount?: number;
  scrollAnchor?: FileChangeHistoryScrollAnchor;
}

interface FileChangeHistoryScrollAnchor {
  scrollTop?: number;
  cardId?: string;
  cardIndex?: number;
  focusLineOffset?: number;
  focusOffsetInCard?: number;
}

export class FileChangeHistoryPanelManager implements vscode.Disposable {
  private readonly extensionUri: vscode.Uri;
  private readonly historyService: HistoryService;
  private readonly searchIndexService: SearchIndexService;
  private readonly fileChangeHistoryService: FileChangeHistoryService;
  private readonly projectAssociationStore: ProjectAssociationStore;
  private readonly chatPanels: ChatPanelManager;
  private readonly bookmarkStore: BookmarkStore;
  private readonly searchHistoryStore: SearchHistoryStore;
  private readonly logger?: DebugLogger;
  private readonly initialHistoryReady: Promise<unknown>;
  private readonly bookmarkSubscription: vscode.Disposable;
  private readonly panelsByKey = new Map<string, vscode.WebviewPanel>();
  private readonly stateByPanel = new WeakMap<vscode.WebviewPanel, FileChangeHistoryPanelState>();
  private readonly bookmarkTargetsByPanel = new WeakMap<vscode.WebviewPanel, Map<string, BookmarkTarget>>();
  private readonly readyByPanel = new WeakMap<vscode.WebviewPanel, boolean>();
  private openHistoryRequest?: object;
  private readonly panelIconPath: { light: vscode.Uri; dark: vscode.Uri };

  constructor(
    extensionUri: vscode.Uri,
    historyService: HistoryService,
    searchIndexService: SearchIndexService,
    fileChangeHistoryService: FileChangeHistoryService,
    projectAssociationStore: ProjectAssociationStore,
    chatPanels: ChatPanelManager,
    bookmarkStore: BookmarkStore,
    searchHistoryStore: SearchHistoryStore,
    logger?: DebugLogger,
    initialHistoryReady: Promise<unknown> = Promise.resolve(),
    private readonly isPendingSessionMove?: (fsPath: string) => boolean,
  ) {
    this.extensionUri = extensionUri;
    this.historyService = historyService;
    this.searchIndexService = searchIndexService;
    this.fileChangeHistoryService = fileChangeHistoryService;
    this.projectAssociationStore = projectAssociationStore;
    this.chatPanels = chatPanels;
    this.bookmarkStore = bookmarkStore;
    this.searchHistoryStore = searchHistoryStore;
    this.logger = logger;
    this.initialHistoryReady = initialHistoryReady;
    const extensionIcon = vscode.Uri.joinPath(extensionUri, "resources", "extension-icon.svg");
    this.panelIconPath = {
      light: extensionIcon,
      dark: extensionIcon,
    };
    this.bookmarkSubscription = this.bookmarkStore.onDidChange(() => {
      this.refreshBookmarkState();
    });
  }

  public dispose(): void {
    this.bookmarkSubscription.dispose();
    for (const panel of this.panelsByKey.values()) {
      this.cancelLoads(panel, true);
      panel.dispose();
    }
    this.panelsByKey.clear();
  }

  public registerSerializer(subscriptions: vscode.Disposable[]): void {
    subscriptions.push(
      vscode.window.registerWebviewPanelSerializer("codexHistoryViewer.fileChangeHistory", {
        deserializeWebviewPanel: async (panel, rawState) => {
          await this.restoreSerializedPanel(panel, rawState);
        },
      }),
    );
  }

  public refreshWordWrap(): void {
    const wordWrapDefault = getChatDisplayOptions().codeBlockWordWrap;
    for (const panel of this.panelsByKey.values()) {
      if (!this.readyByPanel.get(panel)) continue;
      void postLocalizedMessage(panel.webview, "fileHistory", { type: "wordWrapDefault", wordWrapDefault });
    }
  }

  public refreshI18n(): void {
    const config = getConfig();
    for (const panel of this.panelsByKey.values()) {
      const state = this.stateByPanel.get(panel);
      if (state) panel.title = t("fileChangeHistory.panelTitle", state.target.fileName);
      if (!this.readyByPanel.get(panel)) continue;
      void postLocalizedMessage(panel.webview, "fileHistory", {
        type: "i18n",
        i18n: this.buildI18n(),
        timeGuideEnabled: config.timeGuideEnabled,
      });
    }
  }

  public refreshSearchHistoryCandidates(): void {
    for (const panel of this.panelsByKey.values()) {
      if (!this.readyByPanel.get(panel)) continue;
      const candidates = this.getSearchHistoryCandidates(this.resolvePanelSearchHistoryProjectKey(panel));
      void postLocalizedMessage(panel.webview, "fileHistory", { type: "searchHistoryCandidates", candidates });
    }
  }

  public refreshCodexRolloutMainlines(): void {
    if (!this.historyService.isCurrentIndexForConfig(getConfig())) return;
    for (const panel of this.panelsByKey.values()) {
      const state = this.stateByPanel.get(panel);
      if (!state || !this.hasReplacedCodexMainline(state.sessionSnapshot ?? state.candidates.map((candidate) => candidate.session))) continue;
      const count = Math.max(FILE_CHANGE_HISTORY_PAGE_SIZE, state.cards.length, state.restoreCardCount ?? 0);
      this.resetPanelState(panel, state.target, state.navigationOrigin, false);
      const refreshed = this.stateByPanel.get(panel)!;
      this.stateByPanel.set(panel, { ...refreshed, restoreCardCount: count, restoreScrollAnchor: state.restoreScrollAnchor });
      this.bookmarkTargetsByPanel.delete(panel);
      if (!this.readyByPanel.get(panel)) continue;
      const generation = this.stateByPanel.get(panel)!.generation;
      // Clear old cards and capabilities before any new analysis or pagination can publish.
      void this.sendModel(panel, { reason: "reload", rebuilding: true }).then(async () => {
        if (this.stateByPanel.get(panel)?.generation === generation) await this.loadInitial(panel, count, "reload");
      }).catch(() => this.logger?.debug("file change history mainline refresh failed"));
    }
  }

  private hasReplacedCodexMainline(sessions: readonly SessionSummary[]): boolean {
    const index = this.historyService.getIndex();
    return sessions.some((session) => {
      const mainline = resolveCodexRolloutMainline(index, session.cacheKey);
      return mainline?.source === "codex" && mainline.identityKey === session.identityKey && (
        mainline.cacheKey !== session.cacheKey || mainline.codexRollbackRevision !== session.codexRollbackRevision
      );
    });
  }

  private refreshBookmarkState(): void {
    for (const panel of this.panelsByKey.values()) {
      if (!this.readyByPanel.get(panel)) continue;
      void this.sendBookmarkState(panel);
    }
  }

  private async sendBookmarkState(panel: vscode.WebviewPanel): Promise<void> {
    if (!this.stateByPanel.has(panel)) return;
    const targets = this.bookmarkTargetsByPanel.get(panel);
    if (!targets || targets.size === 0) {
      await postLocalizedMessage(panel.webview, "fileHistory", { type: "bookmarkState", keys: [] });
      return;
    }
    const keys = Array.from(this.bookmarkStore.getKeysForTargets(Array.from(targets.values())).values());
    await postLocalizedMessage(panel.webview, "fileHistory", { type: "bookmarkState", keys });
  }

  private refreshAllSearchHistoryCandidates(): void {
    this.chatPanels.refreshSearchHistoryCandidates();
    this.refreshSearchHistoryCandidates();
  }

  public notifySettingsChanged(reason: StaleReason): void {
    const config = getConfig();
    for (const panel of this.panelsByKey.values()) {
      const state = this.stateByPanel.get(panel);
      if (!state) continue;
      panel.iconPath = this.resolvePanelIconPath(config);
      if (reason === "sources") { this.invalidateSourceScope(panel); continue; }
      this.stateByPanel.set(panel, {
        ...state,
        staleReason: reason,
      });
      if (!this.readyByPanel.get(panel)) continue;
      void postLocalizedMessage(panel.webview, "fileHistory", {
        type: "stale",
        reason,
        i18n: this.buildI18n(),
        timeGuideEnabled: config.timeGuideEnabled,
      });
    }
  }

  public async openForUri(uri: vscode.Uri | undefined, rawOrigin?: unknown): Promise<void> {
    const targetUri = uri ?? vscode.window.activeTextEditor?.document.uri;
    if (!targetUri || targetUri.scheme !== "file") {
      void vscode.window.showInformationMessage(t("fileChangeHistory.noFileSelected"));
      return;
    }

    const workspaceFolder = vscode.workspace.getWorkspaceFolder(targetUri);
    if (!workspaceFolder) {
      void vscode.window.showInformationMessage(t("fileChangeHistory.noWorkspace"));
      return;
    }

    const config = getConfig();
    const target = this.fileChangeHistoryService.buildTarget(targetUri, workspaceFolder);
    const key = buildPanelKey(target);
    const panel = this.getOrCreatePanel(key, config);
    this.resetPanelState(panel, target, sanitizeFileChangeHistoryOrigin(rawOrigin));
    panel.title = t("fileChangeHistory.panelTitle", target.fileName);
    panel.iconPath = this.resolvePanelIconPath(config);
    panel.reveal(vscode.ViewColumn.Active, false);

    if (this.readyByPanel.get(panel)) {
      await postLocalizedMessage(panel.webview, "fileHistory", { type: "resetUi" });
      await this.sendLoading(panel, "syncIndex");
      void this.loadInitial(panel);
    }
  }

  private getOrCreatePanel(key: string, config: CodexHistoryViewerConfig): vscode.WebviewPanel {
    const existing = this.panelsByKey.get(key);
    if (existing) return existing;

    const panel = vscode.window.createWebviewPanel(
      "codexHistoryViewer.fileChangeHistory",
      t("fileChangeHistory.title"),
      { viewColumn: vscode.ViewColumn.Active, preserveFocus: false },
      this.buildWebviewPanelOptions(),
    );
    this.initializePanel(panel);
    panel.iconPath = this.resolvePanelIconPath(config);
    this.registerPanel(key, panel);
    return panel;
  }

  private buildWebviewOptions(): vscode.WebviewOptions {
    return {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, "media"),
        vscode.Uri.joinPath(this.extensionUri, "resources"),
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
    panel.webview.onDidReceiveMessage(async (msg) => {
      await this.handleMessage(panel, msg);
    });
    panel.onDidChangeViewState(() => {
      void postLocalizedMessage(panel.webview, "fileHistory", {
        type: "viewState",
        visible: panel.visible,
        ...(panel.visible ? { wordWrapDefault: getChatDisplayOptions().codeBlockWordWrap } : {}),
      });
    });
  }

  private registerPanel(key: string, panel: vscode.WebviewPanel): void {
    this.panelsByKey.set(key, panel);
    panel.onDidDispose(() => {
      this.cancelLoads(panel, true);
      this.stateByPanel.delete(panel);
      this.bookmarkTargetsByPanel.delete(panel);
      this.readyByPanel.delete(panel);
      if (this.panelsByKey.get(key) === panel) {
        this.panelsByKey.delete(key);
      }
    });
  }

  private async restoreSerializedPanel(panel: vscode.WebviewPanel, rawState: unknown): Promise<void> {
    const restored = sanitizeFileChangeHistoryRestoreState(rawState);
    if (!restored || !(await this.canRestoreTarget(restored.target))) {
      this.disposePanel(panel);
      return;
    }

    const key = buildPanelKey(restored.target);
    const existing = this.panelsByKey.get(key);
    if (existing && existing !== panel) {
      this.disposePanel(panel);
      return;
    }

    this.initializePanel(panel);
    this.registerPanel(key, panel);
    panel.title = t("fileChangeHistory.panelTitle", restored.target.fileName);
    panel.iconPath = this.resolvePanelIconPath(getConfig());
    this.stateByPanel.set(panel, {
      target: restored.target,
      navigationOrigin: restored.navigationOrigin,
      restoreCardCount: restored.cardCount,
      restoreScrollAnchor: restored.scrollAnchor,
      generation: 1,
      candidates: [],
      cards: [],
      pendingCards: [],
      nextCandidateIndex: 0,
      hasMore: false,
      loading: false,
    });
  }

  private async canRestoreTarget(target: FileChangeHistoryTarget): Promise<boolean> {
    try {
      const stat = await vscode.workspace.fs.stat(vscode.Uri.file(target.fsPath));
      if ((stat.type & vscode.FileType.File) === 0) return false;
    } catch {
      return false;
    }
    const targetKey = normalizeCacheKey(target.workspaceRoot);
    return (vscode.workspace.workspaceFolders ?? []).some((folder) => normalizeCacheKey(folder.uri.fsPath) === targetKey);
  }

  private disposePanel(panel: vscode.WebviewPanel): void {
    try {
      panel.dispose();
    } catch {
      // Ignore dispose failures; the panel may already be closed.
    }
  }

  private resetPanelState(panel: vscode.WebviewPanel, target: FileChangeHistoryTarget, navigationOrigin?: FileChangeHistoryOrigin, revealOnLoad = !!navigationOrigin): void {
    const previous = this.stateByPanel.get(panel);
    this.cancelLoads(panel);
    this.stateByPanel.set(panel, {
      target,
      navigationOrigin,
      revealOnLoad,
      generation: (previous?.generation ?? 0) + 1,
      candidates: [],
      cards: [],
      pendingCards: [],
      nextCandidateIndex: 0,
      hasMore: false,
      loading: false,
    });
  }

  private async loadInitial(
    panel: vscode.WebviewPanel,
    targetCardCount = FILE_CHANGE_HISTORY_PAGE_SIZE,
    reason: "initial" | "reload" = "initial",
  ): Promise<void> {
    // A restored Webview can become ready before activation publishes the first inventory.
    const pendingGeneration = this.stateByPanel.get(panel)?.generation;
    if (pendingGeneration === undefined) return;
    await this.initialHistoryReady;
    const state = this.stateByPanel.get(panel);
    if (!state || state.generation !== pendingGeneration || state.loading) return;
    const generation = state.generation;
    const config = Object.freeze({ ...getConfig() });
    const historyIndex = this.historyService.getIndex();
    const sessionInventory = Object.freeze(Array.from(historyIndex.sessions));
    const sourceScope: FileChangeHistorySourceScope = { settingsKey: fileHistorySourceSettingsKey(config), native: captureAntigravitySourceScope(config, historyIndex, sessionInventory) };
    const limit = Math.max(FILE_CHANGE_HISTORY_PAGE_SIZE, Math.floor(targetCardCount));
    const totalStartedAt = nowMs();
    const cancellation = new vscode.CancellationTokenSource();
    let progressCancellation: vscode.Disposable | undefined;
    let indexMs = 0;
    let candidateMs = 0;
    let loadMs = 0;
    this.logger?.debug(
      formatDebugFields(`fileChangeHistory ${reason} start`, {
        limit,
        existingCards: state.cards.length,
      }),
    );

    this.stateByPanel.set(panel, { ...state, restoreCardCount: Math.max(limit, state.restoreCardCount ?? 0), loading: true, staleReason: undefined, sourceInvalidated: false, sourceScope, sessionSnapshot: sessionInventory, initialCancellation: cancellation });
    try {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: t("fileChangeHistory.progress.syncIndex"),
          cancellable: true,
        },
        async (progress, progressToken) => {
          progressCancellation = progressToken.onCancellationRequested(() => cancellation.cancel());
          if (progressToken.isCancellationRequested) cancellation.cancel();
          const token = cancellation.token;
          const getCurrentState = (): FileChangeHistoryPanelState | undefined => {
            const current = this.stateByPanel.get(panel);
            if (!current || current.generation !== generation) return undefined;
            if (!this.isSourceScopeCurrent(sourceScope)) { this.invalidateSourceScope(panel); return undefined; }
            if (token.isCancellationRequested) throw new vscode.CancellationError();
            if (this.hasReplacedCodexMainline(sessionInventory)) {
              this.refreshCodexRolloutMainlines();
              return undefined;
            }
            return current;
          };
          if (!getCurrentState()) return;
          await this.sendLoading(panel, "syncIndex");
          if (!getCurrentState()) return;
          const indexStartedAt = nowMs();
          const refreshSearchIndex = () => this.searchIndexService.ensureUpToDate({
            index: historyIndex,
            sessionInventory,
            codexSessionsRoot: config.sessionsRoot,
            codexArchivedSessionsRoot: config.codexArchivedSessionsRoot,
            claudeSessionsRoot: config.claudeSessionsRoot,
            includeCodex: config.enableCodexSource,
            includeCodexArchived: config.enableCodexArchivedSessions,
            includeClaude: config.enableClaudeSource,
            antigravitySessionsRoots: config.antigravitySessionsRoots,
            includeAntigravity: config.enableAntigravitySource,
            indexToolContent: config.searchIndexToolContent,
            token,
            progress,
          });
          const searchIndex = await refreshSearchIndex();
          indexMs = elapsedMs(indexStartedAt);

          if (!getCurrentState()) return;
          await this.sendLoading(panel, "collectCandidates");
          const current = getCurrentState();
          if (!current) return;
          const candidateStartedAt = nowMs();
          let nativeSearchUnavailable = false;
          const rankedCandidates = await this.fileChangeHistoryService.buildCandidates({
            index: historyIndex,
            searchIndex,
            refreshSearchIndex,
            canRetryWithLegacy: error => this.searchIndexService.canRetryWithLegacy(error),
            target: current.target,
            config,
            token,
            onUnavailableSources: sources => { nativeSearchUnavailable = sources.includes("antigravity"); },
          });
          candidateMs = elapsedMs(candidateStartedAt);
          const rankedState = getCurrentState();
          if (!rankedState) return;
          const candidates = prioritizeFileChangeHistoryOrigin(rankedCandidates, rankedState.navigationOrigin);

          await this.sendLoading(panel, "parseSessions");
          const parseState = getCurrentState();
          if (!parseState) return;
          const loadStartedAt = nowMs();
          const loaded = await this.fileChangeHistoryService.loadCards({
            target: parseState.target,
            candidates,
            nextCandidateIndex: 0,
            pendingCards: [],
            limit,
            sessionInventory: historyIndex.historySources ?? historyIndex.sessions,
            origin: parseState.navigationOrigin,
            token,
          });
          loadMs = elapsedMs(loadStartedAt);

          const latest = getCurrentState();
          if (!latest) return;
          const sortedCards = sortFileChangeHistoryCards(loaded.cards);
          this.stateByPanel.set(panel, {
            ...latest,
            candidates,
            // An edited mainline can introduce the first matching change for this file.
            sessionSnapshot: sessionInventory,
            cards: sortedCards,
            pendingCards: loaded.pendingCards,
            nextCandidateIndex: loaded.nextCandidateIndex,
            hasMore: !loaded.exhausted,
            loading: false,
            revealOnLoad: false,
            antigravityUnavailable: nativeSearchUnavailable || loaded.stats.diffStats.antigravityUnavailable > 0 || config.enableAntigravitySource && !isSourceInventoryComplete(historyIndex.sourceInventoryStates, "antigravity", config),
          });
          await this.sendModel(panel, { reason, revealCardId: latest.revealOnLoad ? loaded.revealCardId : undefined });
          const originSource = parseState.navigationOrigin ? path.extname(parseState.navigationOrigin.sessionFsPath).toLowerCase() === ".db" ? "antigravity"
            : path.basename(parseState.navigationOrigin.sessionFsPath).startsWith("rollout-") ? "codex" : "claude" : undefined;
          if (latest.revealOnLoad && !loaded.revealCardId && this.stateByPanel.get(panel)?.generation === generation
            && originSource && isSourceInventoryComplete(historyIndex.sourceInventoryStates, originSource, config)) {
            void vscode.window.showInformationMessage(t("fileChangeHistory.originUnavailable"));
          }
          this.logger?.debug(
            formatDebugFields(`fileChangeHistory ${reason} done`, {
              totalMs: elapsedMs(totalStartedAt),
              indexMs,
              candidateMs,
              loadMs,
              candidates: candidates.length,
              scanned: loaded.stats.candidateScanned,
              parsedSessions: loaded.stats.parsedSessions,
              matchedSessions: loaded.stats.matchedSessions,
              cards: sortedCards.length,
              pending: loaded.pendingCards.length,
              hasMore: !loaded.exhausted,
            }),
          );
          this.logger?.debug(
            formatDebugFields("fileChangeHistory diffStats", {
              codexPatchApplyEnd: loaded.stats.diffStats.codexPatchApplyEnd,
              codexFileChangeCompleted: loaded.stats.diffStats.codexFileChangeCompleted,
              codexApplyPatchParsed: loaded.stats.diffStats.codexApplyPatchParsed,
              codexApplyPatchFailedSkipped: loaded.stats.diffStats.codexApplyPatchFailedSkipped,
              codexDuplicatesSuppressed: loaded.stats.diffStats.codexDuplicatesSuppressed,
              claudeEditParsed: loaded.stats.diffStats.claudeEditParsed,
              claudeMultiEditParsed: loaded.stats.diffStats.claudeMultiEditParsed,
              claudeWriteParsed: loaded.stats.diffStats.claudeWriteParsed,
              claudeBashParsed: loaded.stats.diffStats.claudeBashParsed,
              noRenderableSkipped: loaded.stats.diffStats.noRenderableSkipped,
            }),
          );
        },
      );
    } catch (error) {
      const current = this.stateByPanel.get(panel);
      if (!current || current.generation !== generation) return;
      if (!this.isSourceScopeCurrent(sourceScope)) { this.invalidateSourceScope(panel); return; }
      this.stateByPanel.set(panel, { ...current, loading: false });
      if (error instanceof vscode.CancellationError) {
        this.logger?.debug(
          formatDebugFields(`fileChangeHistory ${reason} cancel`, {
            totalMs: elapsedMs(totalStartedAt),
          }),
        );
        await postLocalizedMessage(panel.webview, "fileHistory", { type: "cancelled" });
      } else {
        this.logger?.debug(
          formatDebugFields(`fileChangeHistory ${reason} fail`, {
            totalMs: elapsedMs(totalStartedAt),
            error: sanitizeDebugError(error),
          }),
        );
        await postLocalizedMessage(panel.webview, "fileHistory", {
          type: "error",
          errorKind: "loadFailed",
          detail: getErrorDetail(error),
        });
      }
    } finally {
      progressCancellation?.dispose();
      cancellation.dispose();
      const latest = this.stateByPanel.get(panel);
      if (latest?.initialCancellation === cancellation) {
        this.stateByPanel.set(panel, { ...latest, initialCancellation: undefined });
      }
    }
  }

  private async loadMore(panel: vscode.WebviewPanel): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!state || state.loading || !state.hasMore) return;
    if (state.sourceInvalidated || !state.sourceScope || !this.isSourceScopeCurrent(state.sourceScope)) { this.invalidateSourceScope(panel); return; }
    if (this.hasReplacedCodexMainline(state.candidates.map((candidate) => candidate.session))) {
      this.refreshCodexRolloutMainlines();
      return;
    }
    const generation = state.generation;
    const cancellation = new vscode.CancellationTokenSource();
    const startedAt = nowMs();
    this.logger?.debug(
      formatDebugFields("fileChangeHistory loadMore start", {
        existingCards: state.cards.length,
        nextCandidateIndex: state.nextCandidateIndex,
        pending: state.pendingCards.length,
      }),
    );
    this.stateByPanel.set(panel, { ...state, loading: true, loadMoreCancellation: cancellation });
    try {
      await postLocalizedMessage(panel.webview, "fileHistory", { type: "loadMoreStarted" });
      if (this.stateByPanel.get(panel)?.generation !== generation) return;
      if (!this.isSourceScopeCurrent(state.sourceScope)) { this.invalidateSourceScope(panel); return; }
      const loaded = await this.fileChangeHistoryService.loadCards({
        target: state.target,
        candidates: state.candidates,
        nextCandidateIndex: state.nextCandidateIndex,
        pendingCards: state.pendingCards,
        limit: FILE_CHANGE_HISTORY_PAGE_SIZE,
        sessionInventory:
          this.historyService.getIndex().historySources ?? this.historyService.getIndex().sessions,
        token: cancellation.token,
      });
      const nextCards = sortFileChangeHistoryCards(state.cards.concat(loaded.cards));
      const latest = this.stateByPanel.get(panel);
      if (!latest || latest.generation !== generation) return;
      if (!this.isSourceScopeCurrent(state.sourceScope)) { this.invalidateSourceScope(panel); return; }
      if (this.hasReplacedCodexMainline(state.candidates.map((candidate) => candidate.session))) {
        this.refreshCodexRolloutMainlines();
        return;
      }
      this.stateByPanel.set(panel, {
        ...latest,
        cards: nextCards,
        pendingCards: loaded.pendingCards,
        nextCandidateIndex: loaded.nextCandidateIndex,
        hasMore: !loaded.exhausted,
        loading: false,
        loadMoreCancellation: undefined,
        antigravityUnavailable: latest.antigravityUnavailable || loaded.stats.diffStats.antigravityUnavailable > 0,
      });
      await this.sendModel(panel, {
        addedCount: loaded.cards.length,
        addedSourceCounts: countSources(loaded.cards),
        reason: "loadMore",
      });
      this.logger?.debug(
        formatDebugFields("fileChangeHistory loadMore done", {
          totalMs: elapsedMs(startedAt),
          added: loaded.cards.length,
          totalCards: nextCards.length,
          scanned: loaded.stats.candidateScanned,
          parsedSessions: loaded.stats.parsedSessions,
          matchedSessions: loaded.stats.matchedSessions,
          pendingConsumed: loaded.stats.pendingConsumed,
          pending: loaded.pendingCards.length,
          hasMore: !loaded.exhausted,
        }),
      );
      this.logger?.debug(
        formatDebugFields("fileChangeHistory diffStats", {
          codexPatchApplyEnd: loaded.stats.diffStats.codexPatchApplyEnd,
          codexFileChangeCompleted: loaded.stats.diffStats.codexFileChangeCompleted,
          codexApplyPatchParsed: loaded.stats.diffStats.codexApplyPatchParsed,
          codexApplyPatchFailedSkipped: loaded.stats.diffStats.codexApplyPatchFailedSkipped,
          codexDuplicatesSuppressed: loaded.stats.diffStats.codexDuplicatesSuppressed,
          claudeEditParsed: loaded.stats.diffStats.claudeEditParsed,
          claudeMultiEditParsed: loaded.stats.diffStats.claudeMultiEditParsed,
          claudeWriteParsed: loaded.stats.diffStats.claudeWriteParsed,
          claudeBashParsed: loaded.stats.diffStats.claudeBashParsed,
          noRenderableSkipped: loaded.stats.diffStats.noRenderableSkipped,
        }),
      );
    } catch (error) {
      const current = this.stateByPanel.get(panel);
      if (!current || current.generation !== generation) return;
      if (!this.isSourceScopeCurrent(state.sourceScope)) { this.invalidateSourceScope(panel); return; }
      this.stateByPanel.set(panel, { ...current, loading: false, loadMoreCancellation: undefined });
      if (error instanceof vscode.CancellationError) {
        this.logger?.debug(
          formatDebugFields("fileChangeHistory loadMore cancel", {
            totalMs: elapsedMs(startedAt),
          }),
        );
        await postLocalizedMessage(panel.webview, "fileHistory", {
          type: "loadMoreCancelled",
        });
        return;
      }
      this.logger?.debug(
        formatDebugFields("fileChangeHistory loadMore fail", {
          totalMs: elapsedMs(startedAt),
          error: sanitizeDebugError(error),
        }),
      );
      await postLocalizedMessage(panel.webview, "fileHistory", {
        type: "loadMoreFailed",
        errorKind: "loadFailed",
        detail: getErrorDetail(error),
      });
    } finally {
      cancellation.dispose();
    }
  }

  private async handleMessage(panel: vscode.WebviewPanel, msg: any): Promise<void> {
    const type = typeof msg?.type === "string" ? msg.type : "";
    switch (type) {
      case "ready":
        this.readyByPanel.set(panel, true);
        this.refreshSearchHistoryCandidates();
        await this.sendLoading(panel, "syncIndex");
        // A fresh webview script instance should rebuild from extension-side state.
        {
          const state = this.stateByPanel.get(panel);
          const requestedCardCount =
            typeof msg?.cardCount === "number" && Number.isFinite(msg.cardCount)
              ? Math.max(FILE_CHANGE_HISTORY_PAGE_SIZE, Math.floor(msg.cardCount), state?.restoreCardCount ?? 0)
              : state?.restoreCardCount;
          void this.loadInitial(panel, requestedCardCount ?? FILE_CHANGE_HISTORY_PAGE_SIZE, "initial");
        }
        return;
      case "loadMore":
        await this.loadMore(panel);
        return;
      case "reload":
        await this.reload(panel, sanitizeFileChangeHistoryScrollAnchor(msg?.scrollAnchor));
        return;
      case "openFile":
        await this.openTargetFile(panel);
        return;
      case "copyPath":
        await this.copyTargetPath(panel);
        return;
      case "openHistory":
        await this.openHistory(panel, typeof msg?.cardId === "string" ? msg.cardId : "");
        return;
      case "toggleBookmark": {
        const key = typeof msg?.key === "string" ? msg.key.trim() : "";
        const target = key ? this.bookmarkTargetsByPanel.get(panel)?.get(key) : undefined;
        const state = this.stateByPanel.get(panel);
        const candidate = target && state?.candidates.find(({ session }) => session.cacheKey === target.sessionCacheKey &&
          isSameSessionHistoryPath(session.source, session.fsPath, target.sessionFsPath));
        if (!target || !state || !candidate) {
          await this.sendBookmarkState(panel);
          return;
        }
        try {
          const panelKey = buildPanelKey(state.target);
          await this.bookmarkStore.toggle(target, () => {
            const current = this.stateByPanel.get(panel);
            return !!current && !current.sourceInvalidated && buildPanelKey(current.target) === panelKey &&
              this.bookmarkTargetsByPanel.get(panel)?.get(key)?.sessionCacheKey === target.sessionCacheKey &&
              current.candidates.some(({ session }) => session.identityKey === candidate.session.identityKey &&
                session.source === candidate.session.source && isSameSessionHistoryPath(session.source, session.fsPath, target.sessionFsPath)) &&
              !this.isPendingSessionMove?.(target.sessionFsPath) &&
              !!findSameSessionHistorySource(this.historyService.getIndex(), candidate.session);
          });
        } catch (error) {
          this.logger?.debug(
            formatDebugFields("bookmark toggle failed", {
              error: sanitizeDebugError(error),
            }),
          );
        } finally {
          await this.sendBookmarkState(panel);
        }
        return;
      }
      case "savePageSearchHistory": {
        const queryInput = typeof msg?.queryInput === "string" ? msg.queryInput.trim() : "";
        if (!queryInput) return;
        const projectKey = this.resolvePanelSearchHistoryProjectKey(panel);
        const saved = await this.searchHistoryStore.save({
          projectKey,
          queryInput,
        });
        if (saved) {
          this.refreshAllSearchHistoryCandidates();
        }
        return;
      }
      case "removePageSearchHistory": {
        const queryInput = typeof msg?.queryInput === "string" ? msg.queryInput.trim() : "";
        if (!queryInput) return;
        const removed = await this.searchHistoryStore.remove(
          this.resolvePanelSearchHistoryProjectKey(panel),
          queryInput,
        );
        if (removed) this.refreshAllSearchHistoryCandidates();
        return;
      }
      case "dismissStale":
        this.dismissStale(panel);
        return;
      case "debug":
        this.logger?.debug(formatFileChangeHistoryWebviewDebugMessage(msg));
        return;
    }
  }

  private async reload(panel: vscode.WebviewPanel, scrollAnchor?: FileChangeHistoryScrollAnchor): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!state) return;
    this.cancelLoads(panel);
    const targetCardCount = Math.max(FILE_CHANGE_HISTORY_PAGE_SIZE, state.cards.length, state.restoreCardCount ?? 0);
    this.stateByPanel.set(panel, {
      ...state,
      restoreCardCount: targetCardCount,
      restoreScrollAnchor: state.restoreScrollAnchor ?? scrollAnchor,
      generation: state.generation + 1,
      loading: false,
      staleReason: undefined,
      loadMoreCancellation: undefined,
      initialCancellation: undefined,
    });
    await this.sendLoading(panel, "syncIndex");
    void this.loadInitial(panel, targetCardCount, "reload");
  }

  private async openTargetFile(panel: vscode.WebviewPanel): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!state) return;
    const uri = vscode.Uri.file(state.target.fsPath);
    if (!(await pathExists(state.target.fsPath))) {
      void vscode.window.showErrorMessage(t("fileChangeHistory.error.openFailed", state.target.fsPath));
      return;
    }
    try {
      await vscode.window.showTextDocument(uri, { viewColumn: vscode.ViewColumn.Beside, preview: false });
    } catch {
      try {
        await vscode.window.showTextDocument(uri, { viewColumn: vscode.ViewColumn.Active, preview: false });
      } catch (error) {
        void vscode.window.showErrorMessage(t("fileChangeHistory.error.openFailed", getErrorDetail(error) ?? state.target.fsPath));
      }
    }
  }

  private async copyTargetPath(panel: vscode.WebviewPanel): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!state) return;
    await vscode.env.clipboard.writeText(state.target.fsPath);
    await postLocalizedMessage(panel.webview, "fileHistory", { type: "copied", message: t("fileChangeHistory.copied") });
  }

  private async openHistory(panel: vscode.WebviewPanel, cardId: string): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!state || !cardId) return;
    const card = state.cards.find((item) => item.id === cardId);
    if (!card) return;
    // Keep only the latest navigation across file-history panels and reject invalidated source state.
    const request = {};
    const generation = state.generation;
    this.openHistoryRequest = request;
    const isRequestCurrent = (): boolean =>
      this.openHistoryRequest === request && this.stateByPanel.get(panel)?.generation === generation;
    const session = this.historyService.findByFsPath(card.sessionFsPath);
    if (!session) {
      void vscode.window.showErrorMessage(t("fileChangeHistory.error.openHistoryFailed", t("app.openSessionFailed")));
      return;
    }

    const revealTarget: FileChangeHistoryRevealTarget = {
      kind: "patchEntry",
      messageIndex: card.messageIndex,
      timestampIso: card.timestampIso,
      filePath: card.path,
      movePath: card.movePath,
      entryId: card.entry.id,
    };
    try {
      await this.chatPanels.openSessionPreferExisting(session, {
        fallbackKind: "session",
        revealMessageIndex: card.messageIndex,
        revealTarget,
        preserveFocus: false,
        isRequestCurrent,
      });
    } catch (error) {
      if (!isRequestCurrent()) return;
      const detail = getErrorDetail(error);
      void vscode.window.showErrorMessage(detail
        ? t("fileChangeHistory.error.openHistoryFailed", detail)
        : t("fileChangeHistory.error.openHistoryFallback"));
      await postLocalizedMessage(panel.webview, "fileHistory", {
        type: "inlineError",
        cardId,
        errorKind: "openHistoryFailed",
        detail,
      });
    }
  }

  private dismissStale(panel: vscode.WebviewPanel): void {
    const state = this.stateByPanel.get(panel);
    if (!state) return;
    this.stateByPanel.set(panel, { ...state, staleReason: undefined });
  }

  private cancelLoads(panel: vscode.WebviewPanel, invalidate = false): void {
    const state = this.stateByPanel.get(panel);
    if (!state) return;
    state.loadMoreCancellation?.cancel();
    state.initialCancellation?.cancel();
    this.stateByPanel.set(panel, {
      ...state,
      generation: invalidate ? state.generation + 1 : state.generation,
      loadMoreCancellation: undefined,
      initialCancellation: undefined,
    });
  }

  private isSourceScopeCurrent(scope: FileChangeHistorySourceScope): boolean {
    const config = getConfig();
    return scope.settingsKey === fileHistorySourceSettingsKey(config) && isAntigravitySourceScopeCurrent(scope.native, config, this.historyService.getIndex());
  }

  private invalidateSourceScope(panel: vscode.WebviewPanel): void {
    const state = this.stateByPanel.get(panel);
    if (!state) return;
    state.initialCancellation?.cancel();
    state.loadMoreCancellation?.cancel();
    this.stateByPanel.set(panel, { ...state, generation: state.generation + 1, loading: false, sourceInvalidated: true, sourceScope: undefined,
      staleReason: "sources", candidates: [], pendingCards: [], nextCandidateIndex: 0, hasMore: false,
      initialCancellation: undefined, loadMoreCancellation: undefined });
    this.bookmarkTargetsByPanel.delete(panel);
    if (this.readyByPanel.get(panel)) void postLocalizedMessage(panel.webview, "fileHistory", {
      type: "stale", reason: "sources", sourceInvalidated: true, i18n: this.buildI18n(), timeGuideEnabled: getConfig().timeGuideEnabled,
    });
  }

  private async sendLoading(panel: vscode.WebviewPanel, phase: string): Promise<void> {
    await postLocalizedMessage(panel.webview, "fileHistory", {
      type: "loading",
      phase,
      title: t("fileChangeHistory.title"),
      i18n: this.buildI18n(),
      dateTime: this.buildDateTime(),
      extensionIcon: this.buildExtensionIcon(panel.webview),
      timeGuideEnabled: getConfig().timeGuideEnabled,
      debugLoggingEnabled: this.logger?.isDebugEnabled() ?? false,
    });
  }

  private async sendModel(
    panel: vscode.WebviewPanel,
    options: {
      addedCount?: number;
      addedSourceCounts?: { codex: number; claude: number; antigravity: number };
      reason?: "initial" | "reload" | "loadMore";
      revealCardId?: string;
      rebuilding?: true;
    } = {},
  ): Promise<void> {
    const state = this.stateByPanel.get(panel);
    if (!state) return;
    if (state.sourceScope && !this.isSourceScopeCurrent(state.sourceScope)) { this.invalidateSourceScope(panel); return; }
    const config = getConfig();
    const bookmarkState = this.withBookmarkState(state.cards, panel);
    const cards = bookmarkState.cards;
    const restoreScrollAnchor = options.reason === "initial" || options.reason === "reload" ? state.restoreScrollAnchor : undefined;
    const inventory = this.historyService.getIndex().sourceInventoryStates;
    const nativeOrigin = state.navigationOrigin && path.extname(state.navigationOrigin.sessionFsPath).toLowerCase() === ".db";
    const nativeUnavailable = (config.enableAntigravitySource || nativeOrigin) && !isSourceInventoryComplete(inventory, "antigravity", config);
    const incomplete = options.rebuilding === true || nativeUnavailable || state.antigravityUnavailable || (config.enableCodexSource || config.enableCodexArchivedSessions) && !isSourceInventoryComplete(inventory, "codex", config)
      || config.enableClaudeSource && !isSourceInventoryComplete(inventory, "claude", config);
    const model: FileChangeHistoryWebviewModel = {
      target: state.target,
      navigationOrigin: state.navigationOrigin,
      cards,
      sourceCounts: countSources(cards),
      enabledSources: { codex: config.enableCodexSource || config.enableCodexArchivedSessions, claude: config.enableClaudeSource, antigravity: config.enableAntigravitySource === true },
      antigravityNotice: nativeUnavailable || state.antigravityUnavailable ? "unavailable" : config.enableAntigravitySource ? "partial" : undefined,
      ...(incomplete ? { sourceInventoryIncomplete: true as const } : {}),
      totalCount: cards.length,
      hasMore: state.hasMore,
      noMore: cards.length > 0 && !state.hasMore,
    };
    const delivered = await postLocalizedMessage(panel.webview, "fileHistory", {
      type: "model",
      model,
      sourceIcons: this.buildSourceIcons(panel.webview),
      i18n: this.buildI18n(),
      dateTime: this.buildDateTime(),
      staleReason: state.staleReason,
      addedCount: options.addedCount,
      addedSourceCounts: options.addedSourceCounts,
      reason: options.reason,
      bookmarks: bookmarkState.bookmarkKeys,
      searchHistoryCandidates: this.getSearchHistoryCandidates(this.resolvePanelSearchHistoryProjectKey(panel)),
      wordWrapDefault: getChatDisplayOptions().codeBlockWordWrap,
      timeGuideEnabled: config.timeGuideEnabled,
      debugLoggingEnabled: this.logger?.isDebugEnabled() ?? false,
      scrollAnchor: restoreScrollAnchor,
      revealCardId: options.revealCardId,
    });
    // An incomplete model cannot consume the saved page depth or scroll position.
    if (delivered && !incomplete && (options.reason === "initial" || options.reason === "reload")) {
      const latest = this.stateByPanel.get(panel);
      if (latest?.generation === state.generation && latest.cards === state.cards
        && (!latest.sourceScope || this.isSourceScopeCurrent(latest.sourceScope))) {
        this.stateByPanel.set(panel, { ...latest, restoreCardCount: undefined, restoreScrollAnchor: undefined });
      }
    }
  }

  private withBookmarkState(cards: readonly FileChangeHistoryCard[], panel: vscode.WebviewPanel): FileChangeBookmarkState {
    const targets = new Map<string, BookmarkTarget>();
    const cardTargets = new Map<string, BookmarkTarget>();
    const nextCards = cards.map((card) => {
      const target = buildFileChangeBookmarkTarget(card);
      if (!target) return card;
      targets.set(target.key, target);
      cardTargets.set(card.id, target);
      return { ...card, bookmarkKey: target.key };
    });

    const bookmarkedKeys = this.bookmarkStore.getKeysForTargets(Array.from(targets.values()));
    this.bookmarkTargetsByPanel.set(panel, targets);
    const cardsWithState = nextCards.map((card) => {
      const target = cardTargets.get(card.id);
      return target ? { ...card, isBookmarked: bookmarkedKeys.has(target.key) } : card;
    });
    return {
      cards: cardsWithState,
      bookmarkKeys: Array.from(bookmarkedKeys.values()),
    };
  }

  private resolvePanelSearchHistoryProjectKey(panel: vscode.WebviewPanel): string {
    const state = this.stateByPanel.get(panel);
    return this.resolveSearchHistoryProjectKey(state?.target.workspaceRoot);
  }

  private resolveSearchHistoryProjectKey(workspaceRoot: string | null | undefined): string {
    const raw = typeof workspaceRoot === "string" ? workspaceRoot.trim() : "";
    if (!raw) return GLOBAL_SEARCH_HISTORY_PROJECT_KEY;
    const projectKey = this.projectAssociationStore.isEmpty()
      ? normalizeProjectKey(raw)
      : (this.projectAssociationStore.getCanonicalProjectKey(raw) ?? normalizeProjectKey(raw));
    return normalizeSearchHistoryProjectKey(projectKey);
  }

  private getSearchHistoryCandidates(projectKey: string | null | undefined): Array<SearchHistoryEntry & { key: string }> {
    const normalizedProjectKey = normalizeSearchHistoryProjectKey(projectKey);
    return this.searchHistoryStore.getAll(normalizedProjectKey).map((entry) => ({
      ...entry,
      key: buildSearchHistoryEntryKey(entry.projectKey, entry.queryInput),
    }));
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
    const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "fileChangeHistory.css"));
    const pageSearchCoreUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "pageSearchCore.js"),
    );
    const codeLanguageSupportUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "codeLanguageSupport.js"),
    );
    const shikiBundleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "chatViewShiki.bundle.js"),
    );
    const jsUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "fileChangeHistory.js"));
    const csp = [
      `default-src 'none'`,
      `img-src ${webview.cspSource} data:`,
      `font-src ${webview.cspSource}`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `script-src 'nonce-${nonce}'`,
    ].join("; ");

    return `<!DOCTYPE html>
<html lang="${resolveUiLanguage()}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${sharedTimeGuideCssUri}">
  <link rel="stylesheet" href="${cssUri}">
  <title>${t("fileChangeHistory.title").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!)}</title>
</head>
<body>
  <div id="app"></div>
  <div id="pageSearchBar" hidden>
    <div id="pageSearchResizeHandle" aria-hidden="true"></div>
    <div id="pageSearchInner">
      <div id="pageSearchHeader">
        <div id="pageSearchTitle"></div>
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
  <div id="restoreCover" aria-hidden="true" hidden></div>
  ${localizationBootstrap(webview, this.extensionUri, nonce)}
  <script nonce="${nonce}" src="${codeLanguageSupportUri}"></script>
  <script nonce="${nonce}" src="${shikiBundleUri}"></script>
  <script nonce="${nonce}" src="${sharedTimeGuideJsUri}"></script>
  <script nonce="${nonce}" src="${pageSearchCoreUri}"></script>
  <script nonce="${nonce}" src="${sharedWordWrapUri}"></script>
  <script nonce="${nonce}" src="${jsUri}"></script>
</body>
</html>`;
  }

  private buildDateTime(): { timeZone: string } {
    const { timeZone } = resolveDateTimeSettings();
    return { timeZone };
  }

  private buildI18n(): Record<string, string> {
    return buildWebviewI18n("fileHistory");
  }

  private buildSourceIcons(webview: vscode.Webview): { codex: SourceIconUris; claude: SourceIconUris; antigravity: SourceIconUris } {
    return {
      codex: this.buildSourceIconUris(webview, "source-codex.svg"),
      claude: this.buildSourceIconUris(webview, "source-claude.svg"),
      antigravity: this.buildSourceIconUris(webview, "source-antigravity.svg"),
    };
  }

  private buildSourceIconUris(webview: vscode.Webview, fileName: string): SourceIconUris {
    return {
      light: String(webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "resources", "icons", "light", fileName))),
      dark: String(webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "resources", "icons", "dark", fileName))),
    };
  }

  private buildExtensionIcon(webview: vscode.Webview): string {
    return String(webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "resources", "codex-history-viewer.svg")));
  }

  private resolvePanelIconPath(_config: CodexHistoryViewerConfig): { light: vscode.Uri; dark: vscode.Uri } {
    return this.panelIconPath;
  }
}

function countSources(cards: readonly FileChangeHistoryCard[]): { codex: number; claude: number; antigravity: number } {
  let codex = 0;
  let claude = 0;
  let antigravity = 0;
  for (const card of cards) {
    if (card.source === "codex") codex += 1;
    else if (card.source === "claude") claude += 1;
    else if (card.source === "antigravity") antigravity += 1;
  }
  return { codex, claude, antigravity };
}

function sortFileChangeHistoryCards(cards: readonly FileChangeHistoryCard[]): FileChangeHistoryCard[] {
  return cards
    .map((card, index) => ({ card, index }))
    .sort((a, b) => compareFileChangeHistoryCards(a.card, b.card) || a.index - b.index)
    .map((entry) => entry.card);
}

function compareFileChangeHistoryCards(a: FileChangeHistoryCard, b: FileChangeHistoryCard): number {
  const timeDiff = getCardSortTime(a) - getCardSortTime(b);
  if (timeDiff !== 0) return timeDiff;

  return (
    compareSortText(a.timestampIso, b.timestampIso) ||
    compareSortText(a.sessionCacheKey, b.sessionCacheKey) ||
    compareSortNumber(a.messageIndex, b.messageIndex) ||
    compareSortText(a.bookmarkGroupId, b.bookmarkGroupId) ||
    compareSortText(a.entry?.id, b.entry?.id) ||
    compareSortText(a.id, b.id)
  );
}

function getCardSortTime(card: FileChangeHistoryCard): number {
  const value = typeof card.timestampIso === "string" ? card.timestampIso.trim() : "";
  if (!value) return Number.MAX_SAFE_INTEGER;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : Number.MAX_SAFE_INTEGER;
}

function compareSortNumber(a: number | undefined, b: number | undefined): number {
  const left = Number.isFinite(Number(a)) ? Number(a) : Number.MAX_SAFE_INTEGER;
  const right = Number.isFinite(Number(b)) ? Number(b) : Number.MAX_SAFE_INTEGER;
  return left - right;
}

function compareSortText(a: string | undefined, b: string | undefined): number {
  const left = typeof a === "string" ? a.trim() : "";
  const right = typeof b === "string" ? b.trim() : "";
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function buildFileChangeBookmarkTarget(card: FileChangeHistoryCard): BookmarkTarget | null {
  const sessionFsPath = typeof card.sessionFsPath === "string" ? card.sessionFsPath.trim() : "";
  const sessionCacheKey = typeof card.sessionCacheKey === "string" ? card.sessionCacheKey.trim() : "";
  if (!sessionFsPath || !sessionCacheKey) return null;
  const groupId = typeof card.bookmarkGroupId === "string" ? card.bookmarkGroupId.trim() : "";
  const keyParams = {
    sessionCacheKey,
    kind: "patchGroup",
    groupId,
    messageIndex: card.messageIndex,
    timestampIso: card.timestampIso,
    fallbackId: card.entry?.callId || card.entry?.id || card.id,
  } as const;
  const key = card.source === "antigravity" ? typeof card.bookmarkKey === "string" && /^bm-[a-z0-9]+-patchGroup-[a-f0-9]{64}$/.test(card.bookmarkKey) ? card.bookmarkKey : "" : buildBookmarkKey(keyParams);
  if (!key) return null;
  return {
    key,
    sessionFsPath,
    sessionCacheKey,
    kind: "patchGroup",
    ...(groupId ? { groupId } : {}),
    title: card.sessionTitle,
    ...(typeof card.messageIndex === "number" ? { messageIndex: card.messageIndex } : {}),
    ...(typeof card.timestampIso === "string" && card.timestampIso.trim() ? { timestampIso: card.timestampIso.trim() } : {}),
  };
}

function buildPanelKey(target: FileChangeHistoryTarget): string {
  return `${normalizeCacheKey(target.workspaceRoot)}\u0000${normalizeCacheKey(target.fsPath)}`;
}

function sanitizeFileChangeHistoryRestoreState(value: unknown): FileChangeHistoryRestoreState | null {
  const source = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const restore = source.restore && typeof source.restore === "object" ? (source.restore as Record<string, unknown>) : source;
  if (restore.version !== 1) return null;
  const target = sanitizeFileChangeHistoryTarget(restore.target);
  if (!target) return null;
  const cardCount =
    typeof restore.cardCount === "number" && Number.isSafeInteger(restore.cardCount) && restore.cardCount >= 0 && restore.cardCount <= 0xffffffff
      ? Math.max(FILE_CHANGE_HISTORY_PAGE_SIZE, Math.floor(restore.cardCount))
      : undefined;
  const scrollAnchor = sanitizeFileChangeHistoryScrollAnchor(restore.scrollAnchor);
  const navigationOrigin = sanitizeFileChangeHistoryOrigin(restore.navigationOrigin);
  return {
    version: 1,
    target,
    ...(navigationOrigin ? { navigationOrigin } : {}),
    ...(cardCount !== undefined ? { cardCount } : {}),
    ...(scrollAnchor ? { scrollAnchor } : {}),
  };
}

function sanitizeFileChangeHistoryScrollAnchor(value: unknown): FileChangeHistoryScrollAnchor | undefined {
  if (!value || typeof value !== "object") return undefined;
  const source = value as Record<string, unknown>;
  const out: FileChangeHistoryScrollAnchor = {};
  const scrollTop = sanitizeNonNegativeNumber(source.scrollTop);
  const cardIndex = sanitizeNonNegativeNumber(source.cardIndex);
  const focusLineOffset = sanitizeNonNegativeNumber(source.focusLineOffset);
  const focusOffsetInCard = sanitizeNonNegativeNumber(source.focusOffsetInCard);
  const cardId = sanitizeRestoreText(source.cardId, 256);
  if (scrollTop !== undefined) out.scrollTop = scrollTop;
  if (cardIndex !== undefined) out.cardIndex = cardIndex;
  if (focusLineOffset !== undefined) out.focusLineOffset = focusLineOffset;
  if (focusOffsetInCard !== undefined) out.focusOffsetInCard = focusOffsetInCard;
  if (cardId) out.cardId = cardId;
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeNonNegativeNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : undefined;
}

function sanitizeFileChangeHistoryTarget(value: unknown): FileChangeHistoryTarget | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  const fsPath = sanitizeRestoreText(source.fsPath, 4096);
  const workspaceRoot = sanitizeRestoreText(source.workspaceRoot, 4096);
  if (!fsPath || !workspaceRoot) return null;
  const fileName = sanitizeRestoreText(source.fileName, 512) || path.basename(fsPath);
  const workspaceName = sanitizeRestoreText(source.workspaceName, 512) || path.basename(workspaceRoot);
  return { fsPath, workspaceRoot, workspaceName, fileName };
}

function sanitizeRestoreText(value: unknown, maxLength: number): string {
  const text = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, "").trim() : "";
  return text.slice(0, Math.max(1, maxLength));
}

function randomNonce(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let i = 0; i < 32; i += 1) out += chars.charAt(Math.floor(Math.random() * chars.length));
  return out;
}

function getErrorDetail(error: unknown): string | undefined {
  // Do not stringify arbitrary objects or expose stack traces in Webview messages.
  const detail = error instanceof Error ? error.message : typeof error === "string" ? error : undefined;
  return typeof detail === "string" && detail.trim() ? detail : undefined;
}

function formatFileChangeHistoryWebviewDebugMessage(msg: any): string {
  const scope = sanitizeDebugToken(msg?.scope, "webview");
  const eventName = sanitizeDebugToken(msg?.event, "event");
  const details = msg?.details && typeof msg.details === "object" ? msg.details : {};
  const fields: Record<string, string | number | boolean | null | undefined> = { event: eventName };
  for (const [key, value] of Object.entries(details)) {
    const safeKey = sanitizeDebugToken(key, "key");
    if (typeof value === "number" || typeof value === "boolean" || value == null) {
      fields[safeKey] = value;
    } else {
      fields[safeKey] = sanitizeDebugToken(value, "value");
    }
  }
  return formatDebugFields(`fileChangeHistory ${scope}`, fields);
}
