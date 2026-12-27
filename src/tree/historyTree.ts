import { normalizeHistoryViewMode, type HistoryViewMode } from "../types/historyViewMode";
import * as path from "node:path";
import * as vscode from "vscode";
import { matchesHistoryCompression, type HistoryCompressionFilter } from "../types/historyFilterState";
import type { HistoryService } from "../services/historyService";
import type { PinStore } from "../services/pinStore";
import type { SessionAnnotationStore } from "../services/sessionAnnotationStore";
import type { HiddenSessionStore } from "../services/hiddenSessionStore";
import type { ProjectAliasStore } from "../services/projectAliasStore";
import { NO_CWD_PROJECT_KEY, type ProjectAssociationStore } from "../services/projectAssociationStore";
import {
  HistoryEmptyNode,
  SessionNode,
  StartupHistorySessionNode,
  DayNode,
  MonthNode,
  type ProjectAssociatedSource,
  type ProjectParentAssociation,
  type ProjectSortMetadata,
  RelatedGroupNode,
  ProjectDayNode,
  ProjectMonthNode,
  ProjectNode,
  ProjectYearNode,
  TreeNode,
  YearNode,
  getDateNodeSessions,
  toTreeItemContextValue,
} from "./treeNodes";
import type { HistoryIndex, SessionSourceFilter, SessionSummary } from "../sessions/sessionTypes";
import { isOfficialDeletionCandidate } from "../sessions/sessionMutationPolicy";
import {
  archiveLocationFromHistoryDisplayTarget,
  historyDisplayTargetFromArchiveLocation,
  matchesSessionDisplayTarget,
  type HistoryDisplayTarget,
} from "../types/historyFilterState";
import {
  compareNullableSessionSortKeys,
  getSessionCreatedSortKey,
  getSessionLastActivitySortKey,
  maxSessionSortKey,
  minSessionSortKey,
} from "../sessions/sessionSortKeys";
import {
  compareSessionFileSizeBytes,
  compareSessionSummariesByFileSize,
  totalSessionFileSizeBytes,
} from "../sessions/sessionFileSizeSort";
import type { DateScope } from "../types/dateScope";
import { getConfig, type CodexHistoryViewerConfig } from "../settings";
import { isSourceInventoryComplete } from "../sessions/sourceInventory";
import { normalizeProjectKey } from "../utils/fsUtils";
import { formatSessionFileSize } from "../utils/formatBytes";
import { safeDisplayPath, truncateByDisplayWidth } from "../utils/textUtils";
import { t } from "../i18n";
import {
  buildSessionDescriptionPresentation,
  buildSessionRowLabelPresentation,
} from "./sessionDescriptionUtils";
import {
  buildSessionHoverTooltip,
  formatSessionDateTimeForAxis,
  getSessionDatePartsForAxis,
  resolveTreeItemTooltip,
  sessionDateLabelKeyForAxis,
  type SessionDateAxis,
} from "./sessionTooltipUtils";
import {
  matchProjectSelection,
  projectSelectionFromCwds,
  type ProjectSelection,
} from "../types/projectSelection";
import {
  appendAssociatedSourceLines,
  buildAssociatedSources,
  buildDirectGroupOnlySourcesByTargetKey,
  buildProjectGroupTreeNodes,
  type ProjectGroupTreeBuildContext,
} from "./projectGroupTreeBuilder";
import {
  dateScopeToHistoryInsightsDateRange,
  historyInsightsDateRangeToDateScope,
  matchesHistoryDateScope,
} from "../insights/historyInsightsDateRange";
import type {
  HistoryInsightsCondition,
  HistoryInsightsDateRange,
  HistoryInsightsSnapshot,
} from "../insights/historyInsightsTypes";
import { CodexAgentRunsService } from "../agents/codexAgentRunsService";
import { SessionIconResolver } from "../ui/sessionIconResolver";

export type { HistoryViewMode } from "../types/historyViewMode";

export type HistorySortOrder =
  | "createdDesc"
  | "createdAsc"
  | "lastActivityDesc"
  | "lastActivityAsc"
  | "titleAsc"
  | "titleDesc"
  | "fileSizeDesc"
  | "fileSizeAsc";

export type HistoryRevealIdentity =
  | { kind: "session"; fsPath: string }
  | { kind: "project"; key: string; parentKey: string | null }
  | { kind: "relatedGroup"; key: string; parentKey: string | null }
  | { kind: "year"; year: string }
  | { kind: "month"; year: string; month: string }
  | { kind: "day"; year: string; month: string; day: string }
  | { kind: "projectYear"; projectKey: string; year: string }
  | { kind: "projectMonth"; projectKey: string; year: string; month: string }
  | { kind: "projectDay"; projectKey: string; year: string; month: string; day: string };

type HistoryProjectBucket = {
  key: string;
  groupKey: string;
  cwd: string | null;
  sessions: SessionSummary[];
  associatedSourceCwds: Map<string, string>;
  hasTargetSession: boolean;
};

type HistoryProjectBuildContext = ProjectGroupTreeBuildContext<HistoryProjectBucket>;

// Provides the history tree (year -> month -> day -> session).
export class HistoryTreeDataProvider implements vscode.TreeDataProvider<TreeNode> {
  private readonly historyService: HistoryService;
  private readonly pinStore: PinStore;
  private readonly annotationStore: SessionAnnotationStore;
  private readonly hiddenSessionStore: HiddenSessionStore;
  private readonly projectAliasStore: ProjectAliasStore;
  private readonly projectAssociationStore: ProjectAssociationStore;
  private viewMode: HistoryViewMode;
  private filter: DateScope;
  private projectCwd: string | null;
  private projectScopeCwd: string | null;
  private projectSelection: ProjectSelection;
  private projectGrouped: boolean;
  private sourceFilter: SessionSourceFilter;
  private tagFilter: string[];
  private compressionFilter: HistoryCompressionFilter = "all";
  private hideCodexMetadataOnly = false;
  private displayTarget: HistoryDisplayTarget;
  private sortOrder: HistorySortOrder;
  private initialLoadComplete = false;
  private startupPresentation?: { readonly viewMode: HistoryViewMode; readonly grouped: boolean };
  private readonly startupElements = new WeakSet<TreeNode>();
  private readonly codexAgentRuns: CodexAgentRunsService;
  private readonly sessionIconResolver: SessionIconResolver;
  private readonly canonicalProjectKeyCache = new Map<string, string>();
  private filteredSessionsCache: SessionSummary[] | null = null;
  private sortedSessionsCache: SessionSummary[] | null = null;
  private projectSessionsByRelocationKey = new Map<string, SessionSummary[]>();
  private configSnapshot: Readonly<CodexHistoryViewerConfig> | null = null;
  private insightsSnapshotGeneration = 0;
  private readonly emitter = new vscode.EventEmitter<TreeNode | undefined | null | void>();
  public readonly onDidChangeTreeData = this.emitter.event;

  constructor(
    historyService: HistoryService,
    pinStore: PinStore,
    annotationStore: SessionAnnotationStore,
    hiddenSessionStore: HiddenSessionStore,
    projectAliasStore: ProjectAliasStore,
    projectAssociationStore: ProjectAssociationStore,
    viewMode: HistoryViewMode,
    sortOrder: HistorySortOrder,
    filter: DateScope,
    projectCwd: string | null,
    projectScopeCwd: string | null,
    projectGrouped: boolean,
    sourceFilter: SessionSourceFilter,
    tagFilter: readonly string[],
    displayTarget: HistoryDisplayTarget,
    codexAgentRunsOrExtensionUri: CodexAgentRunsService | vscode.Uri,
    sessionIconResolverOrProjectSelection?: SessionIconResolver | ProjectSelection,
    projectSelection?: ProjectSelection,
  ) {
    this.historyService = historyService;
    this.pinStore = pinStore;
    this.annotationStore = annotationStore;
    this.hiddenSessionStore = hiddenSessionStore;
    this.projectAliasStore = projectAliasStore;
    this.projectAssociationStore = projectAssociationStore;
    this.viewMode = normalizeHistoryViewMode(viewMode);
    if (this.startupPresentation) this.startupPresentation = { ...this.startupPresentation, viewMode: this.viewMode };
    this.sortOrder = normalizeHistorySortOrder(sortOrder);
    this.filter = filter;
    this.projectCwd = typeof projectCwd === "string" && projectCwd.trim().length > 0 ? projectCwd.trim() : null;
    this.projectScopeCwd =
      typeof projectScopeCwd === "string" && projectScopeCwd.trim().length > 0 ? projectScopeCwd.trim() : null;
    this.projectGrouped = projectGrouped;
    if (this.startupPresentation) this.startupPresentation = { ...this.startupPresentation, grouped: projectGrouped };
    this.sourceFilter = normalizeSourceFilter(sourceFilter);
    this.tagFilter = normalizeTagFilter(tagFilter);
    this.displayTarget = displayTarget;
    if (isCodexAgentRunsService(codexAgentRunsOrExtensionUri)) {
      this.codexAgentRuns = codexAgentRunsOrExtensionUri;
      this.sessionIconResolver = sessionIconResolverOrProjectSelection as SessionIconResolver;
    } else {
      this.codexAgentRuns = new CodexAgentRunsService(historyService);
      this.sessionIconResolver = new SessionIconResolver(codexAgentRunsOrExtensionUri);
      projectSelection = sessionIconResolverOrProjectSelection as ProjectSelection | undefined;
    }
    this.projectSelection = projectSelection ?? projectSelectionFromCwds(
      this.projectCwd,
      this.projectScopeCwd,
      (cwd) => this.getCanonicalProjectKey(cwd),
    );
  }

  public refresh(): void {
    this.configSnapshot = null;
    this.canonicalProjectKeyCache.clear();
    this.clearSessionDerivedCaches();
    this.emitter.fire();
  }

  private clearSessionDerivedCaches(): void {
    this.filteredSessionsCache = null;
    this.sortedSessionsCache = null;
    this.projectSessionsByRelocationKey.clear();
  }

  public setStartupPresentation(viewMode?: HistoryViewMode, grouped = false): void {
    this.startupPresentation = viewMode ? { viewMode, grouped } : undefined;
    this.refresh();
  }

  private get startupIndex() {
    return this.startupPresentation ? this.historyService.getStartupPreview() : undefined;
  }

  private get displayedViewMode(): HistoryViewMode {
    return (this.startupIndex && this.startupPresentation?.viewMode) || this.viewMode;
  }

  public isStartupElement(element: unknown): boolean {
    return typeof element === "object" && element !== null && this.startupElements.has(element as TreeNode);
  }

  public resolveStartupSelection(element: unknown): SessionSummary | undefined {
    if (!(element instanceof StartupHistorySessionNode) || !this.isStartupElement(element)) return undefined;
    const summary = this.historyService.resolveStartupSelection(element.summary, Boolean(this.startupIndex));
    return summary && this.matchesSession(summary) ? summary : undefined;
  }

  public markInitialLoadComplete(): void {
    if (this.initialLoadComplete) return;
    this.initialLoadComplete = true;
    this.refresh();
  }

  public setFilter(filter: DateScope): void {
    this.filter = filter;
    this.clearSessionDerivedCaches();
  }

  public setViewMode(viewMode: HistoryViewMode): void {
    this.viewMode = normalizeHistoryViewMode(viewMode);
    if (this.startupPresentation) this.startupPresentation = { ...this.startupPresentation, viewMode: this.viewMode };
  }

  public setSortOrder(sortOrder: HistorySortOrder): void {
    this.sortOrder = normalizeHistorySortOrder(sortOrder);
    this.sortedSessionsCache = null;
    this.projectSessionsByRelocationKey.clear();
  }

  public setProjectFilter(projectCwd: string | null): void {
    this.projectCwd = typeof projectCwd === "string" && projectCwd.trim().length > 0 ? projectCwd.trim() : null;
    this.canonicalProjectKeyCache.clear();
    this.clearSessionDerivedCaches();
    this.recomputeProjectSelection();
  }

  public setProjectScopeFilter(projectScopeCwd: string | null): void {
    this.projectScopeCwd =
      typeof projectScopeCwd === "string" && projectScopeCwd.trim().length > 0 ? projectScopeCwd.trim() : null;
    this.canonicalProjectKeyCache.clear();
    this.clearSessionDerivedCaches();
    this.recomputeProjectSelection();
  }

  public setProjectSelection(projectSelection: ProjectSelection): void {
    this.projectSelection = projectSelection;
    this.projectCwd = projectSelection.kind === "groups" && projectSelection.groups.length === 1
      ? projectSelection.groups[0]?.representativeCwd ?? null
      : null;
    this.projectScopeCwd = null;
    this.canonicalProjectKeyCache.clear();
    this.clearSessionDerivedCaches();
  }

  public setProjectGrouped(projectGrouped: boolean): void {
    this.projectGrouped = projectGrouped;
    if (this.startupPresentation) this.startupPresentation = { ...this.startupPresentation, grouped: projectGrouped };
  }

  public setSourceFilter(sourceFilter: SessionSourceFilter): void {
    this.sourceFilter = normalizeSourceFilter(sourceFilter);
    this.clearSessionDerivedCaches();
  }

  public setTagFilter(tags: readonly string[]): void {
    this.tagFilter = normalizeTagFilter(tags);
    this.clearSessionDerivedCaches();
  }

  public setCompressionFilter(filter: HistoryCompressionFilter): void {
    this.compressionFilter = filter;
  }

  public setHideCodexMetadataOnly(hide: boolean): void {
    if (this.hideCodexMetadataOnly === hide) return;
    this.hideCodexMetadataOnly = hide;
    this.clearSessionDerivedCaches();
  }

  public setDisplayTarget(displayTarget: HistoryDisplayTarget): void {
    this.displayTarget = displayTarget;
    this.clearSessionDerivedCaches();
  }

  public setFilters(
    filter: DateScope,
    projectCwd: string | null,
    projectScopeCwd: string | null,
    sourceFilter: SessionSourceFilter,
    tagFilter: readonly string[],
  ): void {
    // Update filters in bulk; the caller triggers refresh.
    this.setFilter(filter);
    this.setProjectFilter(projectCwd);
    this.setProjectScopeFilter(projectScopeCwd);
    this.setSourceFilter(sourceFilter);
    this.setTagFilter(tagFilter);
  }

  public setFilterState(
    filter: DateScope,
    projects: ProjectSelection,
    sourceFilter: SessionSourceFilter,
    tagFilter: readonly string[],
    displayTarget: HistoryDisplayTarget,
  ): void {
    this.setFilter(filter);
    this.setProjectSelection(projects);
    this.setSourceFilter(sourceFilter);
    this.setTagFilter(tagFilter);
    this.setDisplayTarget(displayTarget);
  }

  public createInsightsSnapshot(
    dateTimeSettingsKey: string,
    override?: HistoryInsightsDateRange | HistoryInsightsCondition,
  ): HistoryInsightsSnapshot {
    const config = getConfig();
    const condition = isHistoryInsightsConditionOverride(override)
      ? {
          date: override.date,
          dateRange: dateScopeToHistoryInsightsDateRange(override.date),
          projects: override.projects,
          source: normalizeSourceFilter(override.source),
          tags: normalizeTagFilter(override.tags),
          compression: override.compression ?? "all",
          displayTarget: override.displayTarget ?? historyDisplayTargetFromArchiveLocation(override.archiveLocation),
        }
      : {
          date: override ? historyInsightsDateRangeToDateScope(override) : this.filter,
          dateRange: override ?? dateScopeToHistoryInsightsDateRange(this.filter),
          projects: this.projectSelection,
          source: this.sourceFilter,
          tags: this.tagFilter,
          compression: this.compressionFilter,
          displayTarget: this.displayTarget,
        };
    const sessions = this.historyService.getIndex().sessions.filter(
      (session) =>
        matchesHistoryCompression(session.fsPath, condition.compression) &&
        matchesHistoryDisplayTarget(session, condition.displayTarget, this.hiddenSessionStore) &&
        matchProjectSelection(session.meta?.cwd, condition.projects, (cwd) => this.getCanonicalProjectKey(cwd)) &&
        matchesSourceFilter(session, condition.source) &&
        matchesTagFilter(session, condition.tags, this.annotationStore) &&
        matchesHistoryDateScope(session.localDate, condition.date),
    );
    const references = sessions.map((session) => {
      const cwd = getSessionCwd(session);
      const projectKey = cwd ? this.getRelocationProjectKey(cwd) : "";
      const displayCwd = this.getProjectDisplayCwd(cwd);
      const projectLabel = this.projectAliasStore.getAliasByCwd(displayCwd) ?? buildProjectLabel(displayCwd);
      return {
        cacheKey: session.cacheKey,
        identityKey: session.identityKey,
        bucketLocalDate: session.localDate,
        source: session.source,
        projectKey,
        projectLabel,
      };
    });
    const sourceLabel =
      condition.source === "codex"
        ? t("history.filter.source.codex")
        : condition.source === "claude"
          ? t("history.filter.source.claude")
          : condition.source === "antigravity"
            ? t("history.filter.source.antigravity")
          : t("history.filter.source.all");
    const chips = [
      t("historyInsights.filter.source", sourceLabel),
      t("historyInsights.filter.date", formatInsightsDateRangeLabel(condition.dateRange)),
      t("historyInsights.filter.location", t(`historyDisplayTarget.${condition.displayTarget}`)),
    ];
    if (condition.compression !== "all") chips.push(t(`history.filter.compression.${condition.compression}`));
    const formatProject = (cwd: string): string => {
      const displayCwd = this.getProjectDisplayCwd(cwd);
      return this.projectAliasStore.getAliasByCwd(displayCwd) ?? buildProjectLabel(displayCwd);
    };
    if (condition.projects.kind === "none") chips.push(t("historyInsights.filter.project", t("historyInsights.filterProjectsNone")));
    if (condition.projects.kind === "groups") {
      const projectLabel = condition.projects.groups.length === 1
        ? formatProject(condition.projects.groups[0]!.representativeCwd)
        : t("historyInsights.filterProjectGroupCount", condition.projects.groups.length);
      chips.push(t("historyInsights.filter.project", projectLabel));
    }
    if (condition.tags.length > 0) chips.push(t("historyInsights.filter.tags", condition.tags.map((tag) => `#${tag}`).join(", ")));
    this.insightsSnapshotGeneration += 1;
    return {
      id: `history-${Date.now().toString(36)}-${this.insightsSnapshotGeneration.toString(36)}`,
      createdAtIso: new Date().toISOString(),
      generation: this.insightsSnapshotGeneration,
      dateBasis: config.historyDateBasis,
      dateTimeSettingsKey,
      references,
      sourceInventoryStates: Object.fromEntries((["codex", "claude", "antigravity"] as const).filter(source =>
        (condition.source === "all" || condition.source === source) && (source === "antigravity" ? config.enableAntigravitySource : source === "claude" ? config.enableClaudeSource : config.enableCodexSource || config.enableCodexArchivedSessions)
      ).map(source => [source, this.historyService.getIndex().sourceInventoryStates?.[source]?.status ?? "cached"])),
      descriptor: {
        date: condition.date,
        dateRange: condition.dateRange,
        source: condition.source,
        ...(condition.compression !== "all" ? { compression: condition.compression } : {}),
        projects: condition.projects,
        tags: condition.tags.slice(),
        archiveLocation: archiveLocationFromHistoryDisplayTarget(condition.displayTarget),
        displayTarget: condition.displayTarget,
        viewMode: this.viewMode,
        sortOrder: this.sortOrder,
        projectGrouped: this.projectGrouped,
        chips,
      },
    };
  }

  private matchesProject(session: SessionSummary): boolean {
    return matchProjectSelection(session.meta?.cwd, this.projectSelection, (cwd) => this.getCanonicalProjectKey(cwd));
  }

  private matchesTags(session: SessionSummary): boolean {
    return matchesTagFilter(session, this.tagFilter, this.annotationStore);
  }

  private matchesDateFilter(session: SessionSummary): boolean {
    return matchesHistoryDateScope(session.localDate, this.filter);
  }

  private matchesSession(session: SessionSummary): boolean {
    return (
      this.codexAgentRuns.isHistorySessionVisible(session) &&
      this.matchesSessionWithoutDate(session) &&
      this.matchesDateFilter(session)
    );
  }

  public getVisibleDateGroupSessions(index: HistoryIndex, node: DayNode | MonthNode | YearNode): SessionSummary[] {
    return [...getDateNodeSessions(index, node)].filter(session => this.matchesSession(session));
  }

  private matchesSessionWithoutDate(session: SessionSummary): boolean {
    if (this.hideCodexMetadataOnly && session.source === "codex" && session.codexMetadataOnly === true &&
        isSourceInventoryComplete((this.startupIndex ?? this.historyService.getIndex()).sourceInventoryStates, "codex", this.getConfigSnapshot())) return false;
    return matchesHistoryCompression(session.fsPath, this.compressionFilter) && this.matchesArchiveVisibility(session) && this.matchesProject(session) && this.matchesSource(session) && this.matchesTags(session);
  }

  private matchesSource(session: SessionSummary): boolean {
    return matchesSourceFilter(session, this.sourceFilter);
  }

  private matchesArchiveVisibility(session: SessionSummary): boolean {
    return matchesHistoryDisplayTarget(session, this.displayTarget, this.hiddenSessionStore);
  }

  private buildNoHistoryNodes(): HistoryEmptyNode[] {
    const config = this.getConfigSnapshot();
    const nodes = [new HistoryEmptyNode(t("history.empty.noHistory.title"), "info")];

    if (config.enableAntigravitySource) {
      nodes.push(new HistoryEmptyNode(t("history.empty.noHistory.antigravityHint"), "folder-opened"));
    } else if (config.enableCodexSource && config.enableClaudeSource) {
      nodes.push(new HistoryEmptyNode(t("history.empty.noHistory.enabledRootsHint"), "folder-opened"));
    } else if (config.enableClaudeSource) {
      nodes.push(new HistoryEmptyNode(t("history.empty.noHistory.claudeHint"), "folder-opened"));
    } else {
      nodes.push(new HistoryEmptyNode(t("history.empty.noHistory.codexHint"), "folder-opened"));
    }

    nodes.push(new HistoryEmptyNode(t("history.empty.noHistory.refreshHint"), "refresh"));

    if (!config.enableClaudeSource) {
      nodes.push(new HistoryEmptyNode(t("history.empty.noHistory.claudeDisabled"), "settings-gear"));
    }

    return nodes;
  }

  private buildFilteredEmptyNodes(): HistoryEmptyNode[] {
    if (this.startupIndex) return [new HistoryEmptyNode(t("history.empty.loading"), "sync~spin")];
    return [
      new HistoryEmptyNode(t("history.empty.filtered.title"), "filter"),
      new HistoryEmptyNode(t("history.empty.filtered.hint"), "info"),
    ];
  }

  private withFilteredEmptyFallback(nodes: TreeNode[], shouldFilterSessions: boolean): TreeNode[] {
    if (nodes.length > 0) return nodes;
    return shouldFilterSessions || this.startupIndex ? this.buildFilteredEmptyNodes() : nodes;
  }

  public getOfficialDeletionDateSource(index: HistoryIndex, element: YearNode | MonthNode | DayNode): SessionSummary["source"] | undefined {
    const sessions = [...getDateNodeSessions(index, element)];
    const source = sessions[0]?.source;
    if (source &&
      isSourceInventoryComplete(index.sourceInventoryStates, source, this.getConfigSnapshot()) &&
      sessions.every(session => session.source === source && isOfficialDeletionCandidate(session) && this.matchesSession(session))) return source;
  }

  private getContextValue(element: TreeNode): string {
    if (this.isStartupElement(element)) return "codexHistoryViewer.startupHistory";
    const contextValue = toTreeItemContextValue(element);
    if (element instanceof YearNode || element instanceof MonthNode || element instanceof DayNode) {
      const index = this.historyService.getIndex();
      const source = this.getOfficialDeletionDateSource(index, element);
      if (source) return `${contextValue}.${source}OfficialDeletion`;
    }
    return contextValue;
  }

  public getTreeItem(element: TreeNode): vscode.TreeItem {
    if (element instanceof ProjectNode) {
      const item = new vscode.TreeItem(element.label, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = buildHistoryTreeItemId(element);
      item.description = element.description;
      item.contextValue = this.getContextValue(element);
      item.iconPath = new vscode.ThemeIcon("root-folder");
      if (element.alias) {
        item.tooltip = this.buildProjectTooltip(element, true);
      } else {
        item.tooltip = this.buildProjectTooltip(element, false);
      }
      return item;
    }
    if (element instanceof RelatedGroupNode) {
      const item = new vscode.TreeItem(element.label, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = buildHistoryTreeItemId(element);
      item.description = element.description;
      item.contextValue = this.getContextValue(element);
      item.iconPath = new vscode.ThemeIcon("folder-library");
      item.tooltip = this.buildRelatedGroupTooltip(element);
      return item;
    }
    if (element instanceof ProjectYearNode) {
      const item = new vscode.TreeItem(element.year, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = buildHistoryTreeItemId(element);
      item.contextValue = this.getContextValue(element);
      item.tooltip = t("tree.tooltip.year", element.year);
      return item;
    }
    if (element instanceof ProjectMonthNode) {
      const item = new vscode.TreeItem(element.month, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = buildHistoryTreeItemId(element);
      item.contextValue = this.getContextValue(element);
      item.tooltip = t("tree.tooltip.month", `${element.year}-${element.month}`);
      return item;
    }
    if (element instanceof ProjectDayNode) {
      const item = new vscode.TreeItem(element.day, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = buildHistoryTreeItemId(element);
      item.description = element.ymd;
      item.contextValue = this.getContextValue(element);
      item.tooltip = t("tree.tooltip.day", element.ymd);
      return item;
    }
    if (element instanceof YearNode) {
      const item = new vscode.TreeItem(element.year, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = buildHistoryTreeItemId(element);
      item.contextValue = this.getContextValue(element);
      item.tooltip = t("tree.tooltip.year", element.year);
      return item;
    }
    if (element instanceof MonthNode) {
      const item = new vscode.TreeItem(element.month, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = buildHistoryTreeItemId(element);
      item.contextValue = this.getContextValue(element);
      item.tooltip = t("tree.tooltip.month", `${element.year}-${element.month}`);
      return item;
    }
    if (element instanceof DayNode) {
      const item = new vscode.TreeItem(element.day, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = buildHistoryTreeItemId(element);
      item.description = element.ymd;
      item.contextValue = this.getContextValue(element);
      item.tooltip = t("tree.tooltip.day", element.ymd);
      return item;
    }
    if (element instanceof SessionNode) {
      return this.sessionToTreeItem(element.session, element.pinned);
    }
    if (element instanceof StartupHistorySessionNode) {
      return this.sessionToTreeItem(element.summary, this.pinStore.isPinned(element.summary.fsPath), element);
    }
    if (element instanceof HistoryEmptyNode) {
      const item = new vscode.TreeItem(element.label, vscode.TreeItemCollapsibleState.None);
      item.contextValue = this.getContextValue(element);
      item.iconPath = new vscode.ThemeIcon(element.iconId);
      item.tooltip = element.label;
      return item;
    }
    // Search nodes are not used in this view.
    return new vscode.TreeItem("?");
  }

  public resolveTreeItem(
    item: vscode.TreeItem,
    element: TreeNode,
    token: vscode.CancellationToken,
  ): vscode.TreeItem {
    if (!(element instanceof SessionNode)) return item;
    return resolveTreeItemTooltip(item, token, () => this.buildSessionTooltip(element.session));
  }

  private sessionToTreeItem(session: SessionSummary, pinned: boolean, startupElement?: StartupHistorySessionNode): vscode.TreeItem {
    const presentation = this.getSessionTreePresentation(session);
    const { config, rowLabel, descriptionPresentation, agentPresentation, hidden } = presentation;
    const label = rowLabel.label;
    const node = new SessionNode(session, pinned);
    const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.None);
    item.id = buildHistoryTreeItemId(node);
    item.description = descriptionPresentation.rowDescription || undefined;
    item.contextValue = toTreeItemContextValue(
      startupElement ?? node,
      agentPresentation?.relation,
      Boolean(agentPresentation?.parentSession),
      hidden,
    );
    // Show source-specific icons (Codex/Claude) in the list row.
    item.iconPath = this.sessionIconResolver.resolve(
      session,
      config.agentRunsEnabled && this.codexAgentRuns.isPresentationEnabled(),
      agentPresentation?.relation,
    );

    // Clicking the title opens the reusable viewer or a session tab depending on the preview setting.
    const previewOnSelection = config.previewOpenOnSelection;
    item.command = {
      command: startupElement ? "codexHistoryViewer.openStartupSession"
        : previewOnSelection ? "codexHistoryViewer.openSessionReusable" : "codexHistoryViewer.openSession",
      title: "",
      arguments: [startupElement ?? node],
    };
    return item;
  }

  private buildSessionTooltip(session: SessionSummary): string | vscode.MarkdownString {
    const {
      config,
      rowLabel,
      annotation,
      projectDisplayCwd,
      projectAlias,
      dateAxis,
      agentPresentation,
      hidden,
      descriptionPresentation,
    } = this.getSessionTreePresentation(session);
    return buildSessionHoverTooltip({
      session,
      annotation: annotation ? { tags: annotation.tags, note: annotation.note } : null,
      label: rowLabel.tooltipLabel,
      description: descriptionPresentation.tooltipDescription,
      mode: config.previewTooltipMode,
      projectAlias,
      projectDisplayCwd,
      primaryDateTime: this.getSessionTooltipDateTime(session, dateAxis),
      primaryDateLabelKey: this.getSessionTooltipDateLabelKey(dateAxis),
      agentPresentation,
      hidden,
    });
  }

  private getSessionTreePresentation(session: SessionSummary) {
    // Build row metadata from current stores so a refreshed item never reuses stale tooltip state.
    const shortTitle = truncateByDisplayWidth(session.displayTitle, 40, "...");
    const dateAxis = this.getSessionRowDateAxis();
    const prefix = this.formatSessionRowDatePrefix(session, dateAxis);
    const config = this.getConfigSnapshot();
    const rowLabel = buildSessionRowLabelPresentation(
      prefix,
      shortTitle,
      config.sessionRow.showTimestamp,
    );
    const annotation = this.annotationStore.get(session.fsPath);
    const projectDisplayCwd = this.getProjectDisplayCwd(getSessionCwd(session));
    const projectAlias = this.projectAliasStore.getAliasByCwd(projectDisplayCwd);
    const agentPresentation = config.agentRunsEnabled
      ? this.codexAgentRuns.getPresentation(session, t("codexAgentRuns.subagent"), t("codexAgentRuns.guardian"))
      : undefined;
    const hidden = this.hiddenSessionStore.isHidden(session);
    const descriptionPresentation = buildSessionDescriptionPresentation(
      session,
      annotation?.tags ?? [],
      projectAlias,
      projectDisplayCwd,
      agentPresentation,
      hidden,
      config.sessionRow.showProject,
    );
    return {
      config,
      rowLabel,
      annotation,
      projectDisplayCwd,
      projectAlias,
      dateAxis,
      agentPresentation,
      hidden,
      descriptionPresentation,
    };
  }

  private getSessionRowDateAxis(): SessionDateAxis {
    if (this.sortOrder === "createdAsc" || this.sortOrder === "createdDesc") return "started";
    if (this.sortOrder === "lastActivityAsc" || this.sortOrder === "lastActivityDesc") return "lastActivity";
    return "display";
  }

  private formatSessionRowDatePrefix(session: SessionSummary, axis: SessionDateAxis): string {
    const shouldShowFullDate = this.displayedViewMode === "sessionsList" || this.isDateAxisDifferentFromBasis(axis);
    if (shouldShowFullDate) return formatSessionDateTimeForAxis(session, axis);

    const parts = getSessionDatePartsForAxis(session, axis);
    return parts.timeLabel || formatSessionDateTimeForAxis(session, axis);
  }

  private getSessionTooltipDateLabelKey(axis: SessionDateAxis) {
    if (!this.isDateAxisDifferentFromBasis(axis)) return undefined;
    return sessionDateLabelKeyForAxis(this.getDateBasisAxis());
  }

  private getSessionTooltipDateTime(session: SessionSummary, axis: SessionDateAxis): string {
    return formatSessionDateTimeForAxis(
      session,
      this.isDateAxisDifferentFromBasis(axis) ? this.getDateBasisAxis() : axis,
    );
  }

  private isDateAxisDifferentFromBasis(axis: SessionDateAxis): boolean {
    if (axis === "display") return false;
    return axis !== this.getDateBasisAxis();
  }

  private getDateBasisAxis(): SessionDateAxis {
    return this.getConfigSnapshot().historyDateBasis === "lastActivity" ? "lastActivity" : "started";
  }

  private getConfigSnapshot(): Readonly<CodexHistoryViewerConfig> {
    if (this.configSnapshot === null) this.configSnapshot = getConfig();
    return this.configSnapshot;
  }

  private getFilteredSessions(): SessionSummary[] {
    if (this.filteredSessionsCache) return this.filteredSessionsCache;
    this.filteredSessionsCache = (this.startupIndex ?? this.historyService.getIndex()).sessions.filter((s) => this.matchesSession(s));
    return this.filteredSessionsCache;
  }

  private getSortedSessions(): SessionSummary[] {
    if (this.sortedSessionsCache) return this.sortedSessionsCache;
    this.sortedSessionsCache = this.sortSessions(this.getFilteredSessions());
    return this.sortedSessionsCache;
  }

  private sortSessions(sessions: readonly SessionSummary[]): SessionSummary[] {
    return sessions.slice().sort((left, right) => compareSessionsBySortOrder(left, right, this.sortOrder));
  }

  private buildProjectNodes(sessions: readonly SessionSummary[]): TreeNode[] {
    const context = this.buildProjectBuildContext(sessions);
    return buildProjectGroupTreeNodes({
      context,
      createProjectNode: (bucket, parentAssociation) => this.createProjectNodeFromBucket(bucket, parentAssociation),
      getRepresentativeCwd: (targetKey, bucket) => this.getRepresentativeCwdForProjectKey(targetKey, bucket?.cwd ?? null),
      getAliasByCwd: (cwd) => this.projectAliasStore.getAliasByCwd(cwd) ?? null,
      buildProjectLabel,
      compareNodes: (left, right) => this.compareProjectTreeNodes(left, right),
    });
  }

  private buildProjectBuildContext(sessions: readonly SessionSummary[]): HistoryProjectBuildContext {
    const buckets = new Map<string, HistoryProjectBucket>();
    for (const session of sessions) {
      const cwd = getSessionCwd(session);
      const rawKey = cwd ? normalizeProjectKey(cwd) : NO_CWD_PROJECT_KEY;
      const groupKey = cwd ? this.getCanonicalProjectKey(cwd) : NO_CWD_PROJECT_KEY;
      const key = cwd ? this.getRelocationProjectKey(cwd) : NO_CWD_PROJECT_KEY;
      const existing = buckets.get(key);
      if (existing) {
        existing.sessions.push(session);
        if (cwd && rawKey === key) {
          existing.cwd = cwd;
          existing.hasTargetSession = true;
        } else if (cwd) {
          existing.associatedSourceCwds.set(rawKey, cwd);
        }
        continue;
      }
      const representativeCwd = this.getRepresentativeCwdForProjectKey(key, cwd && rawKey === key ? cwd : null);
      const associatedSourceCwds = new Map<string, string>();
      if (cwd && rawKey !== key) associatedSourceCwds.set(rawKey, cwd);
      buckets.set(key, {
        key,
        groupKey,
        cwd: representativeCwd ?? cwd,
        sessions: [session],
        associatedSourceCwds,
        hasTargetSession: !!cwd && rawKey === key,
      });
    }

    this.projectSessionsByRelocationKey = new Map(
      Array.from(buckets.entries()).map(([key, bucket]) => [key, bucket.sessions.slice()]),
    );

    return {
      buckets,
      directGroupOnlySourcesByTargetKey: buildDirectGroupOnlySourcesByTargetKey(this.projectAssociationStore.getAll()),
    };
  }

  private createProjectNodeFromBucket(
    group: HistoryProjectBucket,
    parentAssociation: ProjectParentAssociation | null = null,
  ): ProjectNode {
    const fallbackLabel = buildProjectLabel(group.cwd);
    const alias = this.projectAliasStore.getAliasByCwd(group.cwd) ?? null;
    const label = alias ?? fallbackLabel;
    const associatedSources = buildAssociatedSources(
      group.cwd ? this.projectAssociationStore.getRelocationSourcesForTargetCwd(group.cwd) : [],
      group.associatedSourceCwds,
    );
    const sort = buildProjectSortMetadata(group.key, group.sessions);
    const description = buildProjectDescription(
      group.cwd,
      group.sessions.length,
      associatedSources.length,
      !group.hasTargetSession && associatedSources.length > 0,
    );
    return new ProjectNode({
      key: group.key,
      label,
      cwd: group.cwd,
      alias,
      fallbackLabel,
      sessionCount: group.sessions.length,
      latestLabel: buildLatestDisplayLabel(group.sessions),
      description,
      associatedSources,
      targetMissingHistory: !group.hasTargetSession && associatedSources.length > 0,
      parentAssociation,
      sort,
    });
  }

  private getProjectSessions(projectKey: string): SessionSummary[] {
    const cached = this.projectSessionsByRelocationKey.get(projectKey);
    if (cached) return cached;
    return this.getSortedSessions().filter((session) => {
      const cwd = getSessionCwd(session);
      const key = cwd ? this.getRelocationProjectKey(cwd) : NO_CWD_PROJECT_KEY;
      return key === projectKey;
    });
  }

  private compareProjectTreeNodes(left: TreeNode, right: TreeNode): number {
    if (!(left instanceof ProjectNode || left instanceof RelatedGroupNode)) {
      if (!(right instanceof ProjectNode || right instanceof RelatedGroupNode)) return 0;
      return 1;
    }
    if (!(right instanceof ProjectNode || right instanceof RelatedGroupNode)) return -1;

    if (this.sortOrder === "titleAsc" || this.sortOrder === "titleDesc") {
      const label = compareLabels(left.label, right.label);
      if (label !== 0) return this.sortOrder === "titleDesc" ? -label : label;
      return left.sort.stableKey.localeCompare(right.sort.stableKey);
    }

    if (isHistoryFileSizeSortOrder(this.sortOrder)) {
      const fileSize = compareSessionFileSizeBytes(
        left.sort.totalFileSizeBytes,
        right.sort.totalFileSizeBytes,
        this.sortOrder === "fileSizeAsc" ? "asc" : "desc",
      );
      if (fileSize !== 0) return fileSize;
      const label = compareLabels(left.label, right.label);
      if (label !== 0) return label;
      return left.sort.stableKey.localeCompare(right.sort.stableKey);
    }

    const primary =
      this.sortOrder === "createdAsc" || this.sortOrder === "createdDesc"
        ? compareNullableSessionSortKeys(
            left.sort.createdSortKey,
            right.sort.createdSortKey,
            this.sortOrder === "createdAsc" ? "asc" : "desc",
          )
        : compareNullableSessionSortKeys(
            left.sort.lastActivitySortKey,
            right.sort.lastActivitySortKey,
            this.sortOrder === "lastActivityAsc" ? "asc" : "desc",
          );
    if (primary !== 0) return primary;

    const label = compareLabels(left.label, right.label);
    if (label !== 0) return label;
    return left.sort.stableKey.localeCompare(right.sort.stableKey);
  }

  private getCanonicalProjectKey(cwd: string): string {
    const key = normalizeProjectKey(cwd);
    const cached = this.canonicalProjectKeyCache.get(key);
    if (cached) return cached;
    const canonical = this.projectAssociationStore.getCanonicalProjectKey(cwd) ?? key;
    this.canonicalProjectKeyCache.set(key, canonical);
    return canonical;
  }

  private recomputeProjectSelection(): void {
    this.projectSelection = projectSelectionFromCwds(
      this.projectCwd,
      this.projectScopeCwd,
      (cwd) => this.getCanonicalProjectKey(cwd),
    );
  }

  private getRelocationProjectKey(cwd: string): string {
    return this.projectAssociationStore.getRelocationProjectKey(cwd) ?? normalizeProjectKey(cwd);
  }

  private getRepresentativeCwdForProjectKey(projectKey: string, fallbackCwd: string | null): string | null {
    if (projectKey === NO_CWD_PROJECT_KEY) return null;
    return this.projectAssociationStore.getRepresentativeTargetCwd(projectKey) ?? fallbackCwd;
  }

  private getProjectDisplayCwd(cwd: string | null): string | null {
    if (!cwd) return null;
    return this.projectAssociationStore.getDisplayCwd(cwd) ?? cwd;
  }

  private buildProjectTooltip(element: ProjectNode, withAlias: boolean): string {
    const lines = [
      withAlias
        ? t(
            "tree.tooltip.projectWithAlias",
            element.alias ?? element.label,
            element.cwd ?? t("tree.project.noCwd"),
            element.sessionCount,
            element.latestLabel,
          )
        : t(
            "tree.tooltip.project",
            element.cwd ?? t("tree.project.noCwd"),
            element.sessionCount,
            element.latestLabel,
          ),
    ];
    if (isHistoryFileSizeSortOrder(this.sortOrder)) {
      lines.push(t("tree.tooltip.totalFileSize", formatProjectFileSize(element.sort.totalFileSizeBytes)));
    }
    if (element.targetMissingHistory) lines.push(t("projectAssociation.target.missingHistory"));
    appendAssociatedSourceLines(lines, element.associatedSources, formatProjectAssociationMode);
    return lines.join("\n");
  }

  private buildRelatedGroupTooltip(element: RelatedGroupNode): string {
    const lines = [
      t(
        "projectAssociation.group.tooltip",
        element.alias ?? element.fallbackLabel,
        element.cwd ?? t("tree.project.noCwd"),
        element.projectCount,
        element.sessionCount,
        element.latestLabel,
      ),
    ];
    if (isHistoryFileSizeSortOrder(this.sortOrder)) {
      lines.push(t("tree.tooltip.totalFileSize", formatProjectFileSize(element.sort.totalFileSizeBytes)));
    }
    appendAssociatedSourceLines(lines, element.directSources, formatProjectAssociationMode);
    return lines.join("\n");
  }

  private buildProjectChildren(element: TreeNode | undefined, shouldFilterSessions: boolean): TreeNode[] {
    if (!element) {
      const nodes = this.buildProjectNodes(this.getSortedSessions());
      return this.withFilteredEmptyFallback(nodes, shouldFilterSessions);
    }

    if (element instanceof ProjectNode) {
      const sessions = this.getProjectSessions(element.key);
      if (this.displayedViewMode === "sessionsList") return sessions.map((s) => this.createDisplayedSessionNode(s));

      const filter = this.filter;
      switch (filter.kind) {
        case "all":
        case "range":
          return uniqueDateParts(sessions, "year").map((year) => new ProjectYearNode(element.key, year));
        case "year":
          return uniqueDateParts(sessions, "month").map((month) => new ProjectMonthNode(element.key, filter.yyyy, month));
        case "month": {
          const [yyyy, mm] = filter.ym.split("-");
          if (!yyyy || !mm) return [];
          return uniqueDateParts(sessions, "day").map((day) => new ProjectDayNode(element.key, yyyy, mm, day));
        }
        case "day":
          return sessions.map((s) => this.createDisplayedSessionNode(s));
        default:
          return [];
      }
    }

    if (element instanceof RelatedGroupNode) {
      return [...element.children];
    }

    if (element instanceof ProjectYearNode) {
      const sessions = this
        .getProjectSessions(element.projectKey)
        .filter((session) => session.localDate.startsWith(`${element.year}-`));
      return uniqueDateParts(sessions, "month").map((month) => new ProjectMonthNode(element.projectKey, element.year, month));
    }

    if (element instanceof ProjectMonthNode) {
      const ym = `${element.year}-${element.month}`;
      const sessions = this
        .getProjectSessions(element.projectKey)
        .filter((session) => session.localDate.startsWith(`${ym}-`));
      return uniqueDateParts(sessions, "day").map((day) => new ProjectDayNode(element.projectKey, element.year, element.month, day));
    }

    if (element instanceof ProjectDayNode) {
      const sessions = this
        .getProjectSessions(element.projectKey)
        .filter((session) => session.localDate === element.ymd);
      return sessions.map((s) => this.createDisplayedSessionNode(s));
    }

    return [];
  }

  private createDisplayedSessionNode(session: SessionSummary): SessionNode | StartupHistorySessionNode {
    return this.startupIndex ? new StartupHistorySessionNode(session) : new SessionNode(session, this.pinStore.isPinned(session.fsPath));
  }

  public getParent(element: TreeNode): TreeNode | null {
    const identity = this.createRevealIdentity(element);
    if (!identity) return null;
    return this.findParentForIdentity(identity, undefined);
  }

  public createRevealIdentity(element: TreeNode | undefined): HistoryRevealIdentity | null {
    if (!element) return null;
    if (element instanceof SessionNode) return { kind: "session", fsPath: element.session.fsPath };
    if (element instanceof StartupHistorySessionNode) return { kind: "session", fsPath: element.summary.fsPath };
    if (element instanceof ProjectNode) {
      return { kind: "project", key: element.key, parentKey: getProjectParentKey(element.parentAssociation) };
    }
    if (element instanceof RelatedGroupNode) {
      return { kind: "relatedGroup", key: element.key, parentKey: getProjectParentKey(element.parentAssociation) };
    }
    if (element instanceof YearNode) return { kind: "year", year: element.year };
    if (element instanceof MonthNode) return { kind: "month", year: element.year, month: element.month };
    if (element instanceof DayNode) return { kind: "day", year: element.year, month: element.month, day: element.day };
    if (element instanceof ProjectYearNode) return { kind: "projectYear", projectKey: element.projectKey, year: element.year };
    if (element instanceof ProjectMonthNode) {
      return { kind: "projectMonth", projectKey: element.projectKey, year: element.year, month: element.month };
    }
    if (element instanceof ProjectDayNode) {
      return {
        kind: "projectDay",
        projectKey: element.projectKey,
        year: element.year,
        month: element.month,
        day: element.day,
      };
    }
    return null;
  }

  public resolveRevealTarget(identity: HistoryRevealIdentity): TreeNode | null {
    return this.findRevealTarget(identity, undefined);
  }

  private findRevealTarget(identity: HistoryRevealIdentity, parent: TreeNode | undefined): TreeNode | null {
    for (const child of this.getChildrenSync(parent)) {
      if (matchesRevealIdentity(child, identity)) return child;
      const nested = this.findRevealTarget(identity, child);
      if (nested) return nested;
    }
    return null;
  }

  private findParentForIdentity(identity: HistoryRevealIdentity, parent: TreeNode | undefined): TreeNode | null {
    for (const child of this.getChildrenSync(parent)) {
      if (matchesRevealIdentity(child, identity)) return parent ?? null;
      const nested = this.findParentForIdentity(identity, child);
      if (nested) return nested;
    }
    return null;
  }

  public async getChildren(element?: TreeNode): Promise<TreeNode[]> {
    return this.getChildrenSync(element);
  }

  private getChildrenSync(element?: TreeNode): TreeNode[] {
    const nodes = this.buildChildren(element);
    if (this.startupIndex) {
      for (const node of nodes) this.startupElements.add(node);
    }
    return nodes;
  }

  private buildChildren(element?: TreeNode): TreeNode[] {
    const preview = this.startupIndex;
    if (!element && (!this.initialLoadComplete && !preview || preview?.sessions.length === 0)) {
      return [new HistoryEmptyNode(t("history.empty.loading"), "sync~spin")];
    }

    const idx = preview ?? this.historyService.getIndex();
    if (!element && idx.sessions.length === 0) return this.buildNoHistoryNodes();

    const shouldFilterSessions =
      this.displayTarget !== "all" ||
      this.filter.kind !== "all" ||
      this.projectSelection.kind !== "all" ||
      this.sourceFilter !== "all" ||
      this.tagFilter.length > 0 ||
      this.compressionFilter !== "all" ||
      this.hideCodexMetadataOnly ||
      this.codexAgentRuns.isPresentationEnabled();
    if ((preview && this.startupPresentation?.grouped) ?? this.projectGrouped) {
      return this.buildProjectChildren(element, shouldFilterSessions);
    }
    if (this.displayedViewMode === "sessionsList") {
      if (element) return [];
      const nodes = this.getSortedSessions().map((s) => this.createDisplayedSessionNode(s));
      return this.withFilteredEmptyFallback(nodes, shouldFilterSessions);
    }

    if (!element) {
      const filter = this.filter;
      switch (filter.kind) {
        case "all":
        case "range": {
          const years = Array.from(idx.byY.keys()).sort((a, b) => (a < b ? 1 : -1));
          if (!shouldFilterSessions) return years.map((y) => new YearNode(y));

          // When project filtering is active, show only years that contain matching sessions.
          const out: YearNode[] = [];
          for (const y of years) {
            const months = idx.byY.get(y);
            if (!months) continue;
            let has = false;
            for (const [, days] of months) {
              for (const [, list] of days) {
                if (list.some((s) => this.matchesSession(s))) {
                  has = true;
                  break;
                }
              }
              if (has) break;
            }
            if (has) out.push(new YearNode(y));
          }
          return this.withFilteredEmptyFallback(out, shouldFilterSessions);
        }
        case "year": {
          const months = idx.byY.get(filter.yyyy);
          if (!months) return this.buildFilteredEmptyNodes();
          const keys = Array.from(months.keys()).sort((a, b) => (a < b ? 1 : -1));
          if (!shouldFilterSessions) return this.withFilteredEmptyFallback(keys.map((m) => new MonthNode(filter.yyyy, m)), true);

          // When filtering is active, show only months that contain matching sessions.
          const out: MonthNode[] = [];
          for (const m of keys) {
            const days = months.get(m);
            if (!days) continue;
            let has = false;
            for (const [, list] of days) {
              if (list.some((s) => this.matchesSession(s))) {
                has = true;
                break;
              }
            }
            if (has) out.push(new MonthNode(filter.yyyy, m));
          }
          return this.withFilteredEmptyFallback(out, shouldFilterSessions);
        }
        case "month": {
          const [yyyy, mm] = filter.ym.split("-");
          if (!yyyy || !mm) return [];
          const days = idx.byY.get(yyyy)?.get(mm);
          if (!days) return this.buildFilteredEmptyNodes();
          const keys = Array.from(days.keys()).sort((a, b) => (a < b ? 1 : -1));
          if (!shouldFilterSessions) return this.withFilteredEmptyFallback(keys.map((d) => new DayNode(yyyy, mm, d)), true);

          // When filtering is active, show only days that contain matching sessions.
          const out: DayNode[] = [];
          for (const d of keys) {
            const sessions = days.get(d) ?? [];
            if (sessions.some((s) => this.matchesSession(s))) out.push(new DayNode(yyyy, mm, d));
          }
          return this.withFilteredEmptyFallback(out, shouldFilterSessions);
        }
        case "day": {
          const [yyyy, mm, dd] = filter.ymd.split("-");
          if (!yyyy || !mm || !dd) return [];
          const sessions = idx.byY.get(yyyy)?.get(mm)?.get(dd) ?? [];
          const filtered = this.sortSessions(sessions.filter((s) => this.matchesSession(s)));
          return this.withFilteredEmptyFallback(
            filtered.map((s) => this.createDisplayedSessionNode(s)),
            true,
          );
        }
        default:
          return [];
      }
    }
    if (element instanceof YearNode) {
      const months = idx.byY.get(element.year);
      if (!months) return [];
      const keys = Array.from(months.keys()).sort((a, b) => (a < b ? 1 : -1));
      if (!shouldFilterSessions) return keys.map((m) => new MonthNode(element.year, m));

      const out: MonthNode[] = [];
      for (const m of keys) {
        const days = months.get(m);
        if (!days) continue;
        let has = false;
        for (const [, list] of days) {
          if (list.some((s) => this.matchesSession(s))) {
            has = true;
            break;
          }
        }
        if (has) out.push(new MonthNode(element.year, m));
      }
      return out;
    }
    if (element instanceof MonthNode) {
      const days = idx.byY.get(element.year)?.get(element.month);
      if (!days) return [];
      const keys = Array.from(days.keys()).sort((a, b) => (a < b ? 1 : -1));
      if (!shouldFilterSessions) return keys.map((d) => new DayNode(element.year, element.month, d));

      const out: DayNode[] = [];
      for (const d of keys) {
        const sessions = days.get(d) ?? [];
        if (sessions.some((s) => this.matchesSession(s))) out.push(new DayNode(element.year, element.month, d));
      }
      return out;
    }
    if (element instanceof DayNode) {
      const sessions = idx.byY.get(element.year)?.get(element.month)?.get(element.day) ?? [];
      const filtered = this.sortSessions(sessions.filter((s) => this.matchesSession(s)));
      return filtered.map((s) => this.createDisplayedSessionNode(s));
    }
    return [];
  }
}

function isCodexAgentRunsService(value: CodexAgentRunsService | vscode.Uri): value is CodexAgentRunsService {
  return typeof (value as CodexAgentRunsService).getPresentation === "function";
}

function normalizeTagFilter(values: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const tag = String(value ?? "").trim();
    if (!tag) continue;
    const key = normalizeTagKey(tag);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

function normalizeTagKey(value: string): string {
  return String(value ?? "").trim().toLowerCase();
}

function normalizeSourceFilter(value: SessionSourceFilter): SessionSourceFilter {
  return value === "codex" || value === "claude" || value === "antigravity" ? value : "all";
}

function formatInsightsDateRangeLabel(range: HistoryInsightsDateRange): string {
  if (!range.from && !range.to) return t("history.filter.all");
  return t(
    "historyInsights.filter.dateRangeValue",
    range.from ?? t("historyInsights.filter.openStart"),
    range.to ?? t("historyInsights.filter.openEnd"),
  );
}

function normalizeHistorySortOrder(value: HistorySortOrder): HistorySortOrder {
  switch (value) {
    case "createdDesc":
    case "createdAsc":
    case "lastActivityDesc":
    case "lastActivityAsc":
    case "titleAsc":
    case "titleDesc":
    case "fileSizeDesc":
    case "fileSizeAsc":
      return value;
    default:
      return "createdDesc";
  }
}

function compareSessionsBySortOrder(
  left: SessionSummary,
  right: SessionSummary,
  sortOrder: HistorySortOrder,
): number {
  if (sortOrder === "titleAsc" || sortOrder === "titleDesc") {
    const title = compareLabels(left.displayTitle, right.displayTitle);
    if (title !== 0) return sortOrder === "titleDesc" ? -title : title;
    const created = compareNullableSessionSortKeys(getSessionCreatedSortKey(left), getSessionCreatedSortKey(right), "desc");
    if (created !== 0) return created;
    return compareStableSessionPath(left, right);
  }

  if (isHistoryFileSizeSortOrder(sortOrder)) {
    return compareSessionSummariesByFileSize(left, right, sortOrder === "fileSizeAsc" ? "asc" : "desc");
  }

  const primary =
    sortOrder === "createdAsc" || sortOrder === "createdDesc"
      ? compareNullableSessionSortKeys(
          getSessionCreatedSortKey(left),
          getSessionCreatedSortKey(right),
          sortOrder === "createdAsc" ? "asc" : "desc",
        )
      : compareNullableSessionSortKeys(
          getSessionLastActivitySortKey(left),
          getSessionLastActivitySortKey(right),
          sortOrder === "lastActivityAsc" ? "asc" : "desc",
        );
  if (primary !== 0) return primary;

  const title = compareLabels(left.displayTitle, right.displayTitle);
  if (title !== 0) return title;
  return compareStableSessionPath(left, right);
}

function buildProjectSortMetadata(stableKey: string, sessions: readonly SessionSummary[]): ProjectSortMetadata {
  let createdSortKey: string | null = null;
  let lastActivitySortKey: string | null = null;
  for (const session of sessions) {
    createdSortKey = minSessionSortKey(createdSortKey, getSessionCreatedSortKey(session));
    lastActivitySortKey = maxSessionSortKey(lastActivitySortKey, getSessionLastActivitySortKey(session));
  }
  return {
    createdSortKey,
    lastActivitySortKey,
    totalFileSizeBytes: totalSessionFileSizeBytes(sessions.map((session) => session.fileSizeBytes)),
    stableKey,
  };
}

function isHistoryFileSizeSortOrder(value: HistorySortOrder): value is "fileSizeDesc" | "fileSizeAsc" {
  return value === "fileSizeDesc" || value === "fileSizeAsc";
}

function formatProjectFileSize(value: number | null): string {
  return formatSessionFileSize(value) ?? t("tree.tooltip.fileSizeUnknown");
}

function buildLatestDisplayLabel(sessions: readonly SessionSummary[]): string {
  let latest = "";
  for (const session of sessions) {
    const label = `${session.localDate} ${session.timeLabel}`;
    if (!latest || latest < label) latest = label;
  }
  return latest;
}

function compareLabels(left: string, right: string): number {
  return String(left ?? "").localeCompare(String(right ?? ""), undefined, { sensitivity: "base", numeric: true });
}

function compareStableSessionPath(left: SessionSummary, right: SessionSummary): number {
  return left.fsPath.localeCompare(right.fsPath);
}

function isHistoryInsightsConditionOverride(
  value: HistoryInsightsDateRange | HistoryInsightsCondition | undefined,
): value is HistoryInsightsCondition {
  return Boolean(value && typeof value === "object" && "date" in value && "projects" in value);
}

function matchesSourceFilter(session: SessionSummary, source: SessionSourceFilter): boolean {
  return source === "all" || session.source === source;
}

function matchesHistoryDisplayTarget(
  session: SessionSummary,
  displayTarget: HistoryDisplayTarget,
  hiddenSessionStore: HiddenSessionStore,
): boolean {
  const hidden = hiddenSessionStore.isHidden(session);
  const archived = session.source === "codex" && session.storage.archiveState === "archived";
  return matchesSessionDisplayTarget(displayTarget, archived, hidden);
}

function matchesTagFilter(
  session: SessionSummary,
  tags: readonly string[],
  annotationStore: SessionAnnotationStore,
): boolean {
  if (tags.length === 0) return true;
  const annotation = annotationStore.get(session.fsPath);
  if (!annotation || annotation.tags.length === 0) return false;
  const annotationKeys = new Set(annotation.tags.map((tag) => normalizeTagKey(tag)));
  return tags.some((tag) => annotationKeys.has(normalizeTagKey(tag)));
}

function getProjectParentKey(parentAssociation: ProjectParentAssociation | null): string | null {
  return parentAssociation ? `${parentAssociation.mode}:${parentAssociation.targetCwd}:${parentAssociation.sourceCwd}` : null;
}

function buildHistoryTreeItemId(node: TreeNode): string | undefined {
  switch (node.kind) {
    case "session":
      return `history:session:${encodeTreeItemIdPart(node.session.cacheKey || node.session.fsPath)}`;
    case "project":
      return `history:project:${encodeTreeItemIdPart(getProjectParentKey(node.parentAssociation))}:${encodeTreeItemIdPart(node.key)}`;
    case "relatedGroup":
      return `history:relatedGroup:${encodeTreeItemIdPart(getProjectParentKey(node.parentAssociation))}:${encodeTreeItemIdPart(node.key)}`;
    case "year":
      return `history:date:${encodeTreeItemIdPart(node.year)}`;
    case "month":
      return `history:date:${encodeTreeItemIdPart(`${node.year}-${node.month}`)}`;
    case "day":
      return `history:date:${encodeTreeItemIdPart(node.ymd)}`;
    case "projectYear":
      return `history:project-date:${encodeTreeItemIdPart(node.projectKey)}:${encodeTreeItemIdPart(node.year)}`;
    case "projectMonth":
      return `history:project-date:${encodeTreeItemIdPart(node.projectKey)}:${encodeTreeItemIdPart(`${node.year}-${node.month}`)}`;
    case "projectDay":
      return `history:project-date:${encodeTreeItemIdPart(node.projectKey)}:${encodeTreeItemIdPart(node.ymd)}`;
    default:
      return undefined;
  }
}

function encodeTreeItemIdPart(value: string | null | undefined): string {
  return encodeURIComponent(value ?? "<null>");
}

function matchesRevealIdentity(node: TreeNode, identity: HistoryRevealIdentity): boolean {
  switch (identity.kind) {
    case "session":
      return (node instanceof SessionNode && node.session.fsPath === identity.fsPath) ||
        (node instanceof StartupHistorySessionNode && node.summary.fsPath === identity.fsPath);
    case "project":
      return node instanceof ProjectNode && node.key === identity.key && getProjectParentKey(node.parentAssociation) === identity.parentKey;
    case "relatedGroup":
      return (
        node instanceof RelatedGroupNode &&
        node.key === identity.key &&
        getProjectParentKey(node.parentAssociation) === identity.parentKey
      );
    case "year":
      return node instanceof YearNode && node.year === identity.year;
    case "month":
      return node instanceof MonthNode && node.year === identity.year && node.month === identity.month;
    case "day":
      return node instanceof DayNode && node.year === identity.year && node.month === identity.month && node.day === identity.day;
    case "projectYear":
      return node instanceof ProjectYearNode && node.projectKey === identity.projectKey && node.year === identity.year;
    case "projectMonth":
      return (
        node instanceof ProjectMonthNode &&
        node.projectKey === identity.projectKey &&
        node.year === identity.year &&
        node.month === identity.month
      );
    case "projectDay":
      return (
        node instanceof ProjectDayNode &&
        node.projectKey === identity.projectKey &&
        node.year === identity.year &&
        node.month === identity.month &&
        node.day === identity.day
      );
    default:
      return false;
  }
}

function getSessionCwd(session: SessionSummary): string | null {
  const cwd = typeof session.meta?.cwd === "string" ? session.meta.cwd.trim() : "";
  return cwd.length > 0 ? cwd : null;
}

export function buildProjectLabel(cwd: string | null): string {
  if (!cwd) return t("tree.project.noCwd");
  const normalized = cwd.replace(/[\\/]+/g, path.sep);
  const base = path.basename(path.normalize(normalized)).trim();
  return base.length > 0 ? base : safeDisplayPath(cwd, 60);
}

function buildProjectDescription(
  cwd: string | null,
  sessionCount: number,
  associatedSourceCount = 0,
  targetMissingHistory = false,
): string {
  if (!cwd) return String(sessionCount);
  const parts = [`${sessionCount}  ${safeDisplayPath(cwd, 56)}`];
  if (associatedSourceCount > 0) parts.push(t("projectAssociation.description.relatedPaths", associatedSourceCount));
  if (targetMissingHistory) parts.push(t("projectAssociation.target.missingHistory"));
  return parts.join("  ");
}

function formatProjectAssociationMode(mode: ProjectAssociatedSource["mode"]): string {
  return mode === "groupOnly" ? t("projectAssociation.mode.groupOnly") : t("projectAssociation.mode.relocate");
}

function uniqueDateParts(sessions: readonly SessionSummary[], part: "year" | "month" | "day"): string[] {
  const values: string[] = [];
  const seen = new Set<string>();
  for (const session of sessions) {
    const [year, month, day] = session.localDate.split("-");
    const value = part === "year" ? year : part === "month" ? month : day;
    if (!value || seen.has(value)) continue;
    seen.add(value);
    values.push(value);
  }
  values.sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  return values;
}
