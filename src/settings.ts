import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import type { ToolDisplayMode } from "./tools/toolTypes";
import { normalizeHistoryViewMode, type HistoryViewMode } from "./types/historyViewMode";
import type { ProjectScopeMode } from "./types/historyProjectScope";
import type { ProjectDisplayMode, ViewStartupMode } from "./types/viewStartupState";

export type HistoryDateBasis = "started" | "lastActivity";
export type HistoryTitleSource = "generated" | "nativeWhenAvailable";
export type PreviewTooltipMode = "full" | "compact" | "titleOnly";
export type SearchIndexToolContent = "conversationOnly" | "toolCalls" | "toolCallsAndOutputs";
export type LongMessageFoldingMode = "off" | "manual" | "auto" | "always";
export type ChatOpenPosition = "top" | "lastMessage" | "latest";
export type ChatPerformanceMode = "auto" | "normal" | "simplified";
export type ChatTurnTimelineMode = "off" | "basic" | "live";
export type ChatTurnQuotaWindow = "weekly" | "fiveHour" | "credits";
export type ImageThumbnailSize = "small" | "medium" | "large";
export type ResumeMethod = "extension" | "cli" | "both";

export interface AutoRefreshConfig {
  enabled: boolean;
  whenUnfocused: boolean;
  debounceMs: number;
  minIntervalMs: number;
}

export interface ImagesConfig {
  enabled: boolean;
  maxSizeMB: number;
  thumbnailSize: ImageThumbnailSize;
}

export interface SessionRowConfig {
  showTimestamp: boolean;
  showProject: boolean;
}

export interface CodexHistoryViewerConfig {
  sessionsRoot: string;
  codexArchivedSessionsRoot: string;
  claudeSessionsRoot: string;
  antigravitySessionsRoots: readonly string[];
  enableCodexSource: boolean;
  enableCodexArchivedSessions: boolean;
  enableCodexCompressedSessions?: boolean;
  enableClaudeSource: boolean;
  enableAntigravitySource: boolean;
  claudeNativeBookmarksEnabled?: boolean;
  branchNavigationEnabled: boolean;
  agentRunsEnabled: boolean;
  handoffEnabled: boolean;
  fileChangeHistoryExplorerContextMenuEnabled: boolean;
  webviewRestoreAfterReload: boolean;
  enableSqliteCache?: boolean;
  previewOpenOnSelection: boolean;
  previewMaxMessages: number;
  previewTooltipMode: PreviewTooltipMode;
  searchMaxResults: number;
  searchCaseSensitive: boolean;
  searchIndexToolContent: SearchIndexToolContent;
  deleteUseTrash: boolean;
  resumeOpenTarget: "sidebar" | "panel";
  resumeCodexMethod: ResumeMethod;
  resumeClaudeMethod: ResumeMethod;
  resumeAntigravityMethod: ResumeMethod;
  historyDateBasis: HistoryDateBasis;
  historyTitleSource: HistoryTitleSource;
  historyStartupMode: ViewStartupMode;
  historyDefaultViewMode: HistoryViewMode;
  historyDefaultProjectDisplay: ProjectDisplayMode;
  historyDefaultProjectScope: ProjectScopeMode;
  pinnedStartupMode: ViewStartupMode;
  pinnedDefaultProjectDisplay: ProjectDisplayMode;
  pinnedDefaultProjectScope: ProjectScopeMode;
  sessionRow: SessionRowConfig;
  autoRefresh: AutoRefreshConfig;
  images: ImagesConfig;
  chatOpenPosition: ChatOpenPosition;
  chatPerformanceMode: ChatPerformanceMode;
  toolDisplayMode: ToolDisplayMode;
  userLongMessageFolding: LongMessageFoldingMode;
  assistantLongMessageFolding: LongMessageFoldingMode;
  stickyUserPrompt: boolean;
  chatTurnTimelineMode: ChatTurnTimelineMode;
  chatTurnQuotaWindows: ChatTurnQuotaWindow[];
  timeGuideEnabled: boolean;
}

function getDefaultSessionsRoot(): string {
  return path.join(os.homedir(), ".codex", "sessions");
}

function getDefaultCodexArchivedSessionsRoot(sessionsRoot: string): string {
  return path.join(path.dirname(path.resolve(sessionsRoot)), "archived_sessions");
}

function getDefaultClaudeSessionsRoot(): string {
  return path.join(os.homedir(), ".claude", "projects");
}

function parseEnabledSources(value: unknown): {
  enableCodexSource: boolean;
  enableClaudeSource: boolean;
  enableAntigravitySource: boolean;
} {
  const list = Array.isArray(value) ? value.map((v) => String(v ?? "").trim().toLowerCase()) : [];
  const enableCodexSource = list.includes("codex");
  const enableClaudeSource = list.includes("claude");
  const enableAntigravitySource = list.includes("antigravity");

  if (list.length === 0 || (!enableCodexSource && !enableClaudeSource && !enableAntigravitySource)) {
    return { enableCodexSource: true, enableClaudeSource: true, enableAntigravitySource: false };
  }
  return { enableCodexSource, enableClaudeSource, enableAntigravitySource };
}

function parseLongMessageFoldingMode(value: unknown): LongMessageFoldingMode {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  return normalized === "manual" || normalized === "auto" || normalized === "always" ? normalized : "off";
}

function parseChatOpenPosition(value: unknown): ChatOpenPosition {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "latest") return "latest";
  return normalized === "lastmessage" ? "lastMessage" : "top";
}

function parseChatPerformanceMode(value: unknown): ChatPerformanceMode {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "normal" || normalized === "simplified") return normalized;
  return "auto";
}

function parseChatTurnTimelineMode(value: unknown): ChatTurnTimelineMode {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "basic" || normalized === "live") return normalized;
  return "off";
}

function parseChatTurnQuotaWindows(value: unknown): ChatTurnQuotaWindow[] {
  if (!Array.isArray(value) || value.length > 3) return [];
  const selected = new Set<ChatTurnQuotaWindow>();
  // Reject the whole selection rather than partially accepting malformed configuration.
  for (const item of value) {
    if ((item !== "weekly" && item !== "fiveHour" && item !== "credits") || selected.has(item)) return [];
    selected.add(item);
  }
  return (["weekly", "fiveHour", "credits"] as const).filter((item) => selected.has(item));
}

function parseImageThumbnailSize(value: unknown): ImageThumbnailSize {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "small" || normalized === "large") return normalized;
  return "medium";
}

function parsePreviewTooltipMode(value: unknown): PreviewTooltipMode {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "compact") return "compact";
  if (normalized === "titleonly") return "titleOnly";
  return "full";
}

function parseSearchIndexToolContent(value: unknown): SearchIndexToolContent {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "conversationonly") return "conversationOnly";
  if (normalized === "toolcalls") return "toolCalls";
  return "toolCallsAndOutputs";
}

export function parseResumeMethod(value: unknown): ResumeMethod {
  // Treat configuration JSON as untrusted and use the backward-compatible default.
  if (value === "cli" || value === "both") return value;
  return "extension";
}

function parseBoundedNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function parseBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

// Startup settings validate explicit values without coercing unknown input.
function parseViewStartupMode(value: unknown): ViewStartupMode {
  return value === "defaults" ? "defaults" : "restore";
}

function parseDefaultProjectDisplay(value: unknown): ProjectDisplayMode {
  return value === "project" ? "project" : "list";
}

function parseDefaultProjectScope(value: unknown): ProjectScopeMode {
  return value === "currentGroup" ? "currentGroup" : "all";
}

export function getConfig(): CodexHistoryViewerConfig {
  const cfg = vscode.workspace.getConfiguration("codexHistoryViewer");
  const sessionsRootRaw = (cfg.get<string>("sessionsRoot") ?? "").trim();
  const sessionsRoot = sessionsRootRaw.length > 0 ? sessionsRootRaw : getDefaultSessionsRoot();
  const codexArchivedSessionsRootRaw = (
    cfg.get<string>("codex.archivedSessionsRoot") ??
    cfg.get<string>("codex.archivedSessions.root") ??
    ""
  ).trim();
  const claudeSessionsRootRaw = (
    cfg.get<string>("claude.sessionsRoot") ??
    cfg.get<string>("claudeSessionsRoot") ??
    ""
  ).trim();
  const enabledSources = parseEnabledSources(cfg.get<unknown>("sources.enabled"));
  const antigravityRootValue = cfg.get<unknown>("antigravity.sessionsRoot");
  const antigravityRoot = typeof antigravityRootValue === "string" ? antigravityRootValue.trim() : "";
  const antigravitySessionsRoots = antigravityRoot
    ? [antigravityRoot]
    : ["antigravity", "antigravity-cli", "antigravity-ide"].map(name => path.join(os.homedir(), ".gemini", name));
  const resumeOpenTargetRaw = (cfg.get<string>("resume.openTarget") ?? "sidebar").trim().toLowerCase();
  const resumeOpenTarget: "sidebar" | "panel" = resumeOpenTargetRaw === "panel" ? "panel" : "sidebar";
  const resumeCodexMethod = parseResumeMethod(cfg.get<unknown>("resume.codexMethod"));
  const resumeClaudeMethod = parseResumeMethod(cfg.get<unknown>("resume.claudeMethod"));
  const historyDateBasisRaw = (cfg.get<string>("history.dateBasis") ?? "started").trim().toLowerCase();
  const historyDateBasis: HistoryDateBasis = historyDateBasisRaw === "lastactivity" ? "lastActivity" : "started";
  const historyTitleSourceRaw = (cfg.get<string>("history.titleSource") ?? "generated").trim().toLowerCase();
  const historyTitleSource: HistoryTitleSource =
    historyTitleSourceRaw === "nativewhenavailable" ? "nativeWhenAvailable" : "generated";
  const chatOpenPosition = parseChatOpenPosition(cfg.get<string>("chat.openPosition") ?? "top");
  const chatPerformanceMode = parseChatPerformanceMode(cfg.get<string>("chat.performanceMode") ?? "auto");
  const toolDisplayModeRaw = (cfg.get<string>("chat.toolDisplayMode") ?? "detailsOnly").trim().toLowerCase();
  const toolDisplayMode: ToolDisplayMode = toolDisplayModeRaw === "compactcards" ? "compactCards" : "detailsOnly";
  const legacyLongMessageFolding = parseLongMessageFoldingMode(cfg.get<string>("chat.longMessageFolding") ?? "off");
  const userLongMessageFolding = parseLongMessageFoldingMode(
    cfg.get<string>("chat.userLongMessageFolding") ?? legacyLongMessageFolding,
  );
  const assistantLongMessageFolding = parseLongMessageFoldingMode(
    cfg.get<string>("chat.assistantLongMessageFolding") ?? legacyLongMessageFolding,
  );
  const autoRefresh = getAutoRefreshConfig(cfg);
  const images: ImagesConfig = {
    enabled: cfg.get<boolean>("images.enabled") ?? true,
    maxSizeMB: parseBoundedNumber(cfg.get<number>("images.maxSizeMB"), 20, 1, 100),
    thumbnailSize: parseImageThumbnailSize(cfg.get<string>("images.thumbnailSize") ?? "medium"),
  };
  const codexArchivedSessionsEnabledSetting = cfg.get<boolean>("codex.archivedSessions.enabled") ?? false;

  return {
    sessionsRoot,
    codexArchivedSessionsRoot:
      codexArchivedSessionsRootRaw.length > 0
        ? codexArchivedSessionsRootRaw
        : getDefaultCodexArchivedSessionsRoot(sessionsRoot),
    claudeSessionsRoot: claudeSessionsRootRaw.length > 0 ? claudeSessionsRootRaw : getDefaultClaudeSessionsRoot(),
    antigravitySessionsRoots,
    enableCodexSource: enabledSources.enableCodexSource,
    enableCodexArchivedSessions: enabledSources.enableCodexSource && codexArchivedSessionsEnabledSetting,
    enableCodexCompressedSessions: enabledSources.enableCodexSource && cfg.get<boolean>("codex.compressedSessions.enabled") === true,
    enableClaudeSource: enabledSources.enableClaudeSource,
    enableAntigravitySource: enabledSources.enableAntigravitySource,
    claudeNativeBookmarksEnabled: cfg.get<boolean>("claude.nativeBookmarks.enabled") === true,
    branchNavigationEnabled: cfg.get<boolean>("branchNavigation.enabled") ?? false,
    agentRunsEnabled: cfg.get<boolean>("agentRuns.enabled") ?? false,
    handoffEnabled: cfg.get<boolean>("handoff.enabled") ?? true,
    fileChangeHistoryExplorerContextMenuEnabled:
      cfg.get<boolean>("fileChangeHistory.explorerContextMenu.enabled") ?? false,
    webviewRestoreAfterReload: cfg.get<boolean>("webview.restoreAfterReload") ?? false,
    enableSqliteCache: cfg.get<unknown>("cache.sqlite.enabled") === true,
    previewOpenOnSelection: cfg.get<boolean>("preview.openOnSelection") ?? true,
    previewMaxMessages: parseBoundedNumber(cfg.get<number>("preview.maxMessages"), 6, 1, 50),
    previewTooltipMode: parsePreviewTooltipMode(cfg.get<string>("preview.tooltipMode") ?? "full"),
    searchMaxResults: parseBoundedNumber(cfg.get<number>("search.maxResults"), 500, 1, 10_000),
    searchCaseSensitive: cfg.get<boolean>("search.caseSensitive") ?? false,
    searchIndexToolContent: parseSearchIndexToolContent(
      cfg.get<string>("search.indexToolContent") ?? "toolCallsAndOutputs",
    ),
    deleteUseTrash: cfg.get<boolean>("delete.useTrash") ?? true,
    resumeOpenTarget,
    resumeCodexMethod,
    resumeClaudeMethod,
    resumeAntigravityMethod: parseResumeMethod(cfg.get<unknown>("resume.antigravityMethod")),
    historyDateBasis,
    historyTitleSource,
    historyStartupMode: parseViewStartupMode(cfg.get<unknown>("history.startupMode")),
    historyDefaultViewMode: normalizeHistoryViewMode(cfg.get<unknown>("history.defaultViewMode")),
    historyDefaultProjectDisplay: parseDefaultProjectDisplay(cfg.get<unknown>("history.defaultProjectDisplay")),
    historyDefaultProjectScope: parseDefaultProjectScope(cfg.get<unknown>("history.defaultProjectScope")),
    pinnedStartupMode: parseViewStartupMode(cfg.get<unknown>("pinned.startupMode")),
    pinnedDefaultProjectDisplay: parseDefaultProjectDisplay(cfg.get<unknown>("pinned.defaultProjectDisplay")),
    pinnedDefaultProjectScope: parseDefaultProjectScope(cfg.get<unknown>("pinned.defaultProjectScope")),
    sessionRow: {
      showTimestamp: parseBoolean(cfg.get<unknown>("sessionRow.showTimestamp"), true),
      showProject: parseBoolean(cfg.get<unknown>("sessionRow.showProject"), true),
    },
    autoRefresh,
    images,
    chatOpenPosition,
    chatPerformanceMode,
    toolDisplayMode,
    userLongMessageFolding,
    assistantLongMessageFolding,
    stickyUserPrompt: cfg.get<boolean>("chat.stickyUserPrompt") ?? true,
    chatTurnTimelineMode: parseChatTurnTimelineMode(cfg.get<string>("chat.turnTimeline.mode") ?? "off"),
    chatTurnQuotaWindows: parseChatTurnQuotaWindows(cfg.get<unknown>("chat.turnQuota.windows")),
    timeGuideEnabled: cfg.get<boolean>("ui.timeGuide.enabled") ?? false,
  };
}

export function getChatDisplayOptions() {
  const cfg = vscode.workspace.getConfiguration("codexHistoryViewer");
  const wordWrapSetting = "chat.codeBlock.wordWrap";
  return {
    middleClickMessageFolding: cfg.get<unknown>("chat.middleClickMessageFolding") === true,
    codeBlockLineNumbers: cfg.get<unknown>("chat.codeBlock.lineNumbers") === true,
    codeBlockWordWrap: cfg.get<unknown>(wordWrapSetting) === true,
    terminalOutputWordWrap: cfg.inspect?.<unknown>(wordWrapSetting)?.globalValue !== false,
  };
}

export function getAutoRefreshConfig(cfg = vscode.workspace.getConfiguration("codexHistoryViewer")): AutoRefreshConfig {
  return {
    enabled: cfg.get<unknown>("autoRefresh.enabled") === true,
    whenUnfocused: cfg.get<unknown>("autoRefresh.whenUnfocused") === true,
    debounceMs: parseBoundedNumber(cfg.get<number>("autoRefresh.debounceMs"), 2000, 500, 60_000),
    minIntervalMs: parseBoundedNumber(cfg.get<number>("autoRefresh.minIntervalMs"), 5000, 1000, 300_000),
  };
}
