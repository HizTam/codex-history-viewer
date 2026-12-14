import * as vscode from "vscode";
import type { PinStore } from "../services/pinStore";
import type { SessionAnnotationStore } from "../services/sessionAnnotationStore";
import type { ProjectAliasStore } from "../services/projectAliasStore";
import type { ProjectAssociationStore } from "../services/projectAssociationStore";
import type { SessionSource, SessionSummary } from "../sessions/sessionTypes";
import {
  SearchHelpNode,
  type SearchHit,
  SearchHitNode,
  SearchRootNode,
  SearchSessionNode,
  SessionNode,
  TreeNode,
  toTreeItemContextValue,
} from "./treeNodes";
import { t } from "../i18n";
import { getConfig, type CodexHistoryViewerConfig } from "../settings";
import { truncateByDisplayWidth } from "../utils/textUtils";
import {
  buildSessionDescriptionPresentation,
  buildSessionRowLabelPresentation,
} from "./sessionDescriptionUtils";
import {
  appendCodexAgentTooltipLines,
  appendFullSessionTooltipActions,
  appendSessionTooltipDateLines,
  appendSessionTooltipTitleLines,
  buildTreeRowTooltip,
  escapeForMarkdown,
  resolveTreeItemTooltip,
} from "./sessionTooltipUtils";
import { CodexAgentRunsService } from "../agents/codexAgentRunsService";
import type { CodexAgentPresentation } from "../agents/codexAgentRunsTypes";
import { SessionIconResolver } from "../ui/sessionIconResolver";
import type { HiddenSessionStore } from "../services/hiddenSessionStore";

// Provides the Search view (root -> session -> hit).
export class SearchTreeDataProvider implements vscode.TreeDataProvider<TreeNode> {
  private readonly pinStore: PinStore;
  private readonly annotationStore: SessionAnnotationStore;
  private readonly projectAliasStore: ProjectAliasStore;
  private readonly projectAssociationStore: ProjectAssociationStore;
  private readonly codexAgentRuns: CodexAgentRunsService;
  private readonly sessionIconResolver: SessionIconResolver;
  private readonly hiddenSessionStore?: Pick<HiddenSessionStore, "isHidden">;
  private readonly emitter = new vscode.EventEmitter<TreeNode | undefined | null | void>();
  public readonly onDidChangeTreeData = this.emitter.event;

  private rootNode: SearchRootNode | null = null;
  private sessionNodes: SearchSessionNode[] = [];
  private configSnapshot: Readonly<CodexHistoryViewerConfig> | null = null;
  private readonly helpNode = new SearchHelpNode();

  constructor(
    pinStore: PinStore,
    annotationStore: SessionAnnotationStore,
    projectAliasStore: ProjectAliasStore,
    projectAssociationStore: ProjectAssociationStore,
    codexAgentRunsOrExtensionUri: CodexAgentRunsService | vscode.Uri,
    sessionIconResolver?: SessionIconResolver,
    hiddenSessionStore?: Pick<HiddenSessionStore, "isHidden">,
  ) {
    this.pinStore = pinStore;
    this.annotationStore = annotationStore;
    this.projectAliasStore = projectAliasStore;
    this.projectAssociationStore = projectAssociationStore;
    this.hiddenSessionStore = hiddenSessionStore;
    if (isCodexAgentRunsService(codexAgentRunsOrExtensionUri)) {
      this.codexAgentRuns = codexAgentRunsOrExtensionUri;
      this.sessionIconResolver = sessionIconResolver!;
    } else {
      this.codexAgentRuns = new CodexAgentRunsService({ getIndex: () => emptyHistoryIndex() } as never);
      this.sessionIconResolver = new SessionIconResolver(codexAgentRunsOrExtensionUri);
    }
  }

  public get root(): SearchRootNode | null {
    return this.rootNode;
  }

  public get visibleTotalHits(): number {
    return this.getVisibleSessionNodes().reduce((sum, node) => sum + node.hits.length, 0);
  }

  public refresh(): void {
    this.configSnapshot = null;
    this.emitter.fire();
  }

  public clear(): void {
    this.rootNode = null;
    this.sessionNodes = [];
    this.refresh();
  }

  public setResults(results: { root: SearchRootNode; sessions: SearchSessionNode[] }): void {
    this.rootNode = results.root;
    this.sessionNodes = results.sessions;
    this.refresh();
  }

  public getTreeItem(element: TreeNode): vscode.TreeItem {
    if (element instanceof SearchRootNode) {
      const visibleTotalHits = this.visibleTotalHits;
      const item = new vscode.TreeItem(
        `${element.query} (${visibleTotalHits})`,
        vscode.TreeItemCollapsibleState.Expanded,
      );
      const scopeLabel = formatScopeLabel(element);
      const quality = element.incompleteSources.length > 0
        ? t("search.sources.incomplete", element.incompleteSources.map(sourceName).join(", ")) : "";
      item.description = [scopeLabel, quality].filter(Boolean).join(" / ");
      item.contextValue = toTreeItemContextValue(element);
      item.tooltip = t("tree.tooltip.searchRoot", element.query, scopeLabel || t("search.filter.all"), visibleTotalHits) + (quality ? `\n${quality}` : "");
      return item;
    }
    if (element instanceof SearchSessionNode) {
      const presentation = this.getSessionTreePresentation(element);
      const { pinned, hidden, config, rowLabel, descriptionPresentation, agentPresentation } = presentation;
      const item = new vscode.TreeItem(
        rowLabel.label,
        vscode.TreeItemCollapsibleState.Collapsed,
      );
      item.description = descriptionPresentation.rowDescription || undefined;
      const node = new SessionNode(element.session, pinned);
      item.contextValue = toTreeItemContextValue(
        node,
        agentPresentation?.relation,
        Boolean(agentPresentation?.parentSession),
        hidden,
      );
      // Show source-specific icons (Codex/Claude) in the list row.
      item.iconPath = this.sessionIconResolver.resolve(
        element.session,
        config.agentRunsEnabled && this.codexAgentRuns.isPresentationEnabled(),
        agentPresentation?.relation,
      );

      // Clicking the title opens the reusable viewer or a session tab depending on the preview setting.
      const previewOnSelection = config.previewOpenOnSelection;
      item.command = {
        command: previewOnSelection ? "codexHistoryViewer.openSessionReusable" : "codexHistoryViewer.openSession",
        title: "",
        arguments: [element],
      };
      return item;
    }
    if (element instanceof SearchHitNode) {
      const pinned = this.pinStore.isPinned(element.session.fsPath);
      const hidden = this.hiddenSessionStore?.isHidden(element.session) ?? false;
      const roleLabel = formatRoleLabel(element.hit.role, element.hit.source);
      const locationLabel = formatLocationLabel(element.hit);
      const label = `${locationLabel} ${roleLabel}: ${element.hit.snippet}`;
      const item = new vscode.TreeItem(
        label,
        vscode.TreeItemCollapsibleState.None,
      );
      const node = new SessionNode(element.session, pinned);
      const config = this.getConfigSnapshot();
      const agentPresentation = config.agentRunsEnabled && element.session.source === "codex"
        ? this.codexAgentRuns.getPresentation(element.session, t("codexAgentRuns.subagent"), t("codexAgentRuns.guardian"))
        : undefined;
      item.contextValue = toTreeItemContextValue(
        node,
        agentPresentation?.relation,
        Boolean(agentPresentation?.parentSession),
        hidden,
      );
      item.iconPath = new vscode.ThemeIcon("search");

      const previewOnSelection = config.previewOpenOnSelection;
      item.command = {
        command: previewOnSelection ? "codexHistoryViewer.openSessionReusable" : "codexHistoryViewer.openSession",
        title: "",
        arguments: [element],
      };
      item.tooltip =
        config.previewTooltipMode === "titleOnly" ? buildTreeRowTooltip(label) : buildSearchHitTooltip(element, hidden);
      return item;
    }
    if (element instanceof SearchHelpNode) {
      const item = new vscode.TreeItem(t("search.help.start"), vscode.TreeItemCollapsibleState.None);
      item.iconPath = new vscode.ThemeIcon("search");
      item.contextValue = toTreeItemContextValue(element);
      item.command = { command: "codexHistoryViewer.search", title: "" };
      item.tooltip = t("search.help.tooltip");
      return item;
    }
    return new vscode.TreeItem("?");
  }

  public resolveTreeItem(
    item: vscode.TreeItem,
    element: TreeNode,
    token: vscode.CancellationToken,
  ): vscode.TreeItem {
    if (!(element instanceof SearchSessionNode)) return item;
    return resolveTreeItemTooltip(item, token, () => {
      const {
        annotation,
        rowLabel,
        descriptionPresentation,
        projectAlias,
        projectDisplayCwd,
        agentPresentation,
        hidden,
        config,
      } = this.getSessionTreePresentation(element);
      return buildSearchSessionTooltip(
        element,
        annotation?.tags ?? [],
        annotation?.note ?? "",
        rowLabel.tooltipLabel,
        descriptionPresentation.tooltipDescription,
        projectAlias,
        projectDisplayCwd,
        agentPresentation,
        hidden,
        config.previewTooltipMode,
      );
    });
  }

  public async getChildren(element?: TreeNode): Promise<TreeNode[]> {
    if (!element) return this.rootNode ? [this.rootNode] : [this.helpNode];
    if (element instanceof SearchRootNode) return this.getVisibleSessionNodes();
    if (element instanceof SearchSessionNode) {
      return element.hits.map((h) => {
        const preferredMessageIndex =
          !h.progressId && !h.inputId && (h.role === "user" || h.role === "assistant") ? h.messageIndex : undefined;
        const baseSeed = element.pageSearchSeed ?? {
          queryInput: this.rootNode?.query ?? "",
          caseSensitive: false,
        };
        return new SearchHitNode(element.session, h, this.rootNode?.query ?? "", {
          queryInput: baseSeed.queryInput,
          caseSensitive: baseSeed.caseSensitive,
          autoOpen: false,
          ...(h.progressId ? { preferredProgressId: h.progressId } : {}),
          ...(h.inputId ? { preferredInputId: h.inputId } : {}),
          ...(typeof preferredMessageIndex === "number" ? { preferredMessageIndex } : {}),
          ...(typeof preferredMessageIndex === "number" && h.messageMatch ? { preferredMatch: h.messageMatch } : {}),
        });
      });
    }
    return [];
  }

  public getParent(element: TreeNode): TreeNode | null {
    // Provide parent resolution so TreeView.reveal can work.
    if (element instanceof SearchRootNode || element instanceof SearchHelpNode) return null;
    if (element instanceof SearchSessionNode) return this.rootNode;
    if (element instanceof SearchHitNode) {
      for (const sessionNode of this.sessionNodes) {
        if (sessionNode.session.cacheKey !== element.session.cacheKey) continue;
        const hitExists = sessionNode.hits.some((h) => isSameSearchHit(h, element.hit));
        if (hitExists) return sessionNode;
      }
      // If no matching session is found, treat it as directly under the root.
      return this.rootNode;
    }
    return null;
  }

  private getVisibleSessionNodes(): SearchSessionNode[] {
    return this.sessionNodes;
  }

  private getSessionTreePresentation(element: SearchSessionNode) {
    // Build row metadata from current stores so a refreshed item never reuses stale tooltip state.
    const pinned = this.pinStore.isPinned(element.session.fsPath);
    const hidden = this.hiddenSessionStore?.isHidden(element.session) ?? false;
    const annotation = this.annotationStore.get(element.session.fsPath);
    const shortTitle = truncateByDisplayWidth(element.session.displayTitle, 40, "...");
    const projectDisplayCwd = this.getProjectDisplayCwd(getSessionCwd(element.session));
    const projectAlias = this.projectAliasStore.getAliasByCwd(projectDisplayCwd);
    const config = this.getConfigSnapshot();
    const agentPresentation = config.agentRunsEnabled && element.session.source === "codex"
      ? this.codexAgentRuns.getPresentation(element.session, t("codexAgentRuns.subagent"), t("codexAgentRuns.guardian"))
      : undefined;
    const titleWithHitCount = `${shortTitle} (${element.hits.length})`;
    const timestamp = `${element.session.localDate} ${element.session.timeLabel}`;
    const rowLabel = buildSessionRowLabelPresentation(
      timestamp,
      titleWithHitCount,
      config.sessionRow.showTimestamp,
    );
    const descriptionPresentation = buildSessionDescriptionPresentation(
      element.session,
      annotation?.tags ?? [],
      projectAlias,
      projectDisplayCwd,
      agentPresentation,
      hidden,
      config.sessionRow.showProject,
    );
    return {
      pinned,
      hidden,
      annotation,
      projectDisplayCwd,
      projectAlias,
      config,
      agentPresentation,
      rowLabel,
      descriptionPresentation,
    };
  }

  private getConfigSnapshot(): Readonly<CodexHistoryViewerConfig> {
    if (this.configSnapshot === null) this.configSnapshot = getConfig();
    return this.configSnapshot;
  }

  private getProjectDisplayCwd(cwd: string | null): string | null {
    if (!cwd) return null;
    return this.projectAssociationStore.getDisplayCwd(cwd) ?? cwd;
  }
}

function isCodexAgentRunsService(value: CodexAgentRunsService | vscode.Uri): value is CodexAgentRunsService {
  return typeof (value as CodexAgentRunsService).getPresentation === "function";
}

function emptyHistoryIndex() {
  return {
    sessionsRoot: "",
    roots: { codexSessionsRoot: "", codexArchivedSessionsRoot: "", claudeSessionsRoot: "" },
    sessions: [],
    byCacheKey: new Map(),
    byIdentityKey: new Map(),
    byYmd: new Map(),
    byYm: new Map(),
    byY: new Map(),
  };
}

function formatScopeLabel(root: SearchRootNode): string {
  // Prefer scopeValue when present; otherwise fall back to the legacy display.
  if (typeof root.scopeValue === "string" && root.scopeValue.trim().length > 0) return root.scopeValue;
  if (root.scopeKind === "all") return t("search.filter.all");
  return "";
}

function buildSearchSessionTooltip(
  node: SearchSessionNode,
  tags: readonly string[],
  note: string,
  label: string,
  description?: string,
  projectAlias?: string,
  projectDisplayCwd?: string | null,
  agentPresentation?: CodexAgentPresentation,
  hidden = false,
  mode: CodexHistoryViewerConfig["previewTooltipMode"] = "full",
): string | vscode.MarkdownString {
  if (mode === "titleOnly") return buildTreeRowTooltip(label, description);

  const md = new vscode.MarkdownString(undefined, true);
  md.isTrusted = false;
  appendSessionTooltipTitleLines(md, node.session);
  appendSessionTooltipDateLines(md, node.session);
  appendCodexAgentTooltipLines(md, agentPresentation);
  md.appendMarkdown(`${escapeForMarkdown(t("tree.tooltip.source"))}: ${sourceName(node.session.source)}  \n`);
  if (node.session.storage.archiveState === "archived") {
    md.appendMarkdown(`${escapeForMarkdown(t("tree.tooltip.location"))}: ${escapeForMarkdown(t("session.location.archived"))}  \n`);
  }
  if (hidden) {
    md.appendMarkdown(`${escapeForMarkdown(t("tree.tooltip.visibility", t("tree.description.hidden")))}  \n`);
  }
  const alias = String(projectAlias ?? "").trim();
  const cwd = typeof node.session.meta?.cwd === "string" ? node.session.meta.cwd.trim() : "";
  const displayCwd = typeof projectDisplayCwd === "string" ? projectDisplayCwd.trim() : "";
  if (alias) {
    md.appendMarkdown(`${escapeForMarkdown(t("tree.tooltip.projectLabel"))}: ${escapeForMarkdown(alias)}  \n`);
  }
  if (displayCwd && cwd && displayCwd !== cwd) {
    md.appendMarkdown(`${escapeForMarkdown(t("tree.tooltip.displayCwdLabel"))}: ${escapeForMarkdown(displayCwd)}  \n`);
    md.appendMarkdown(`${escapeForMarkdown(t("tree.tooltip.originalCwdLabel"))}: ${escapeForMarkdown(cwd)}  \n`);
  } else if (alias && cwd) {
    md.appendMarkdown(`${escapeForMarkdown(t("tree.tooltip.cwdLabel"))}: ${escapeForMarkdown(cwd)}  \n`);
  } else if (node.session.cwdShort) {
    md.appendMarkdown(`${escapeForMarkdown(node.session.cwdShort)}  \n`);
  }
  if (tags.length > 0) md.appendMarkdown(`${escapeForMarkdown(t("tree.tooltip.tags"))}: ${escapeForMarkdown(tags.join(", "))}  \n`);
  if (note.trim().length > 0) md.appendMarkdown(`${escapeForMarkdown(t("tree.tooltip.note"))}: ${escapeForMarkdown(note.trim())}  \n`);
  md.appendMarkdown(`${escapeForMarkdown(t("tree.tooltip.searchSession", node.hits.length))}\n`);
  if (mode === "compact") return md;

  md.appendMarkdown(`\n---\n`);
  const max = 5;
  for (const h of node.hits.slice(0, max)) {
    md.appendMarkdown(
      `- ${escapeForMarkdown(formatLocationLabel(h))} **${escapeForMarkdown(formatRoleLabel(h.role, h.source))}** ${escapeForMarkdown(h.snippet)}\n`,
    );
  }
  if (node.hits.length > max) {
    md.appendMarkdown(`\n${escapeForMarkdown(t("tree.tooltip.searchSessionMore", node.hits.length - max))}\n`);
  }
  md.appendMarkdown(`\n`);
  appendFullSessionTooltipActions(md, node.session);
  return md;
}

function buildSearchHitTooltip(node: SearchHitNode, hidden = false): vscode.MarkdownString {
  const md = new vscode.MarkdownString(undefined, true);
  md.isTrusted = false;
  md.appendMarkdown(`**${escapeForMarkdown(formatLocationLabel(node.hit))} ${escapeForMarkdown(formatRoleLabel(node.hit.role, node.hit.source))}**  \n`);
  md.appendMarkdown(`${escapeForMarkdown(node.hit.snippet)}\n`);
  if (hidden) {
    md.appendMarkdown(`\n${escapeForMarkdown(t("tree.tooltip.visibility", t("tree.description.hidden")))}  \n`);
  }
  md.appendMarkdown(`\n---\n${escapeForMarkdown(t("tree.tooltip.searchHitAction"))}\n`);
  return md;
}

function formatRoleLabel(
  role: "user" | "assistant" | "developer" | "tool",
  source?: SearchHit["source"],
): string {
  if (role !== "tool") return role;
  if (source === "annotationTag") return t("search.hitKind.annotationTag");
  if (source === "annotationNote") return t("search.hitKind.annotationNote");
  if (source === "customTitle") return t("search.hitKind.customTitle");
  if (source === "originalTitle") return t("search.hitKind.originalTitle");
  if (source === "toolArguments") return t("search.hitKind.toolArguments");
  if (source === "toolOutput") return t("search.hitKind.toolOutput");
  return t("search.hitKind.tool");
}

function formatLocationLabel(hit: {
  inputId?: string;
  progressId?: string;
  progressKind?: SearchHit["progressKind"];
  messageIndex: number;
  source?: SearchHit["source"];
}): string {
  if (hit.inputId) return `[${t("chat.claudeQueuedInput")}]`;
  if (hit.progressKind === "pluginNote") return `[${t("chat.claudeTranscriptNotice.pluginNote")}]`;
  if (hit.progressKind === "subagentLaunches") return `[${t("chat.antigravityProgress.subagents")}]`;
  if (hit.progressId) return `[${t(hit.progressKind === "queuedInput" ? "chat.antigravityProgress.queuedInput" : hit.progressKind === "thinking" ? "chat.claudeProgress.thinking" : "chat.claudeProgress.narration")}]`;
  if (
    hit.source === "annotationTag" ||
    hit.source === "annotationNote" ||
    hit.source === "customTitle" ||
    hit.source === "originalTitle"
  ) {
    return "[meta]";
  }
  if (hit.messageIndex <= 0) return "[meta]";
  return `[#${hit.messageIndex}]`;
}

function isSameSearchHit(
  a: {
    inputId?: string;
    progressId?: string;
    progressKind?: SearchHit["progressKind"];
    messageIndex: number;
    role: "user" | "assistant" | "developer" | "tool";
    source?: SearchHit["source"];
    snippet: string;
  },
  b: {
    inputId?: string;
    progressId?: string;
    progressKind?: SearchHit["progressKind"];
    messageIndex: number;
    role: "user" | "assistant" | "developer" | "tool";
    source?: SearchHit["source"];
    snippet: string;
  },
): boolean {
  return a.messageIndex === b.messageIndex && a.role === b.role && a.source === b.source && a.snippet === b.snippet &&
    a.progressId === b.progressId && a.progressKind === b.progressKind && a.inputId === b.inputId;
}

function sourceName(source: SessionSource): string {
  if (source === "antigravity") return t("history.filter.source.antigravity");
  return source === "claude" ? t("history.filter.source.claude") : t("history.filter.source.codex");
}

function getSessionCwd(session: SessionSummary): string | null {
  const cwd = typeof session.meta?.cwd === "string" ? session.meta.cwd.trim() : "";
  return cwd.length > 0 ? cwd : null;
}
