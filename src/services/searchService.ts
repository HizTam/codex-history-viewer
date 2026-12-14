import * as vscode from "vscode";
import { getConfig, type CodexHistoryViewerConfig } from "../settings";
import { captureAntigravitySourceScope, isAntigravitySourceScopeCurrent, isAntigravitySourceScopeEnvironmentCurrent } from "../antigravity/antigravitySessionScope";
import type { ArchiveLocationFilter, HistoryIndex, SessionSourceFilter, SessionSummary } from "../sessions/sessionTypes";
import { isSourceInventoryComplete } from "../sessions/sourceInventory";
import { t } from "../i18n";
import { safeDisplayPath, singleLineSnippet } from "../utils/textUtils";
import { MAX_SEARCH_MATCHES_PER_MESSAGE, SearchRootNode, SearchSessionNode, type SearchHit } from "../tree/treeNodes";
import {
  getDateScopeValue,
  matchesDateScope,
  sanitizeDateScope,
  type DateScope,
} from "../types/dateScope";
import {
  type IndexedSearchRole,
  type SearchIndexScanReader,
  SearchIndexService,
} from "./searchIndexService";
import {
  acquireSearchIndexReader,
  buildSearchCandidatePlan,
  buildRegexSearchCandidatePlan,
  type SearchCandidatePlan,
} from "./searchIndexReader";
import type { SessionAnnotationStore } from "./sessionAnnotationStore";
import type { HiddenSessionStore } from "./hiddenSessionStore";
import { matchProjectByCanonicalKey, resolveCanonicalProjectKey } from "./projectPathMapper";
import {
  matchProjectSelection,
  type ProjectSelection,
} from "../types/projectSelection";
import {
  historyDisplayTargetFromArchiveLocation,
  matchesSessionDisplayTarget,
  type HistoryDisplayTarget,
  type HistoryCompressionFilter,
  matchesHistoryCompression,
} from "../types/historyFilterState";

type SearchMode = "plain" | "exact" | "regex";

export interface LocatedMatch {
  hitAt: number;
  hitLen: number;
}

export interface CompiledSearchQuery {
  mode: SearchMode;
  displayQuery: string;
  locate: (text: string) => LocatedMatch | null;
  locateAll: (text: string, maxMatches: number) => LocatedMatch[];
  readonly candidatePlan: SearchCandidatePlan;
}

interface PlainCondition {
  text: string;
  normalized: string;
  negated: boolean;
}

interface PlainClause {
  conditions: PlainCondition[];
}

export interface SearchRequest {
  queryInput: string;
  roleFilter: IndexedSearchRole[];
  caseSensitive?: boolean;
}

export interface SearchFlowResult {
  root: SearchRootNode;
  sessions: SearchSessionNode[];
  request: SearchRequest;
  // Host-only publication guard; never persist or forward it to a Webview.
  isCurrent?: () => boolean;
}

export interface HistorySearchRefreshState {
  readonly queue: Promise<void>;
}

export interface HistorySearchIndexSnapshot {
  readonly config: CodexHistoryViewerConfig;
  readonly index: HistoryIndex;
  readonly sessions: readonly SessionSummary[];
}

export interface HistorySearchScopeSnapshot {
  readonly date: DateScope;
  readonly projects: ProjectSelection;
  readonly source: SessionSourceFilter;
  readonly tags: readonly string[];
  readonly displayTarget: HistoryDisplayTarget;
  readonly compression?: HistoryCompressionFilter;
  readonly defaultRoleFilter: readonly IndexedSearchRole[];
  readonly searchHistoryProjectKey: string;
}

export function createHistorySearchScopeSnapshot(params: HistorySearchScopeSnapshot): HistorySearchScopeSnapshot {
  return Object.freeze({
    date: freezeDateScope(sanitizeDateScope(params.date)),
    projects: freezeProjectSelection(params.projects),
    source: sanitizeSessionSourceFilter(params.source),
    tags: Object.freeze(sanitizeTagFilter(params.tags)),
    displayTarget: params.displayTarget,
    ...(params.compression ? { compression: params.compression } : {}),
    defaultRoleFilter: Object.freeze(Array.from(sanitizeRoleFilter(params.defaultRoleFilter))),
    searchHistoryProjectKey: params.searchHistoryProjectKey,
  });
}

export async function waitForCurrentHistorySearchIndex(params: {
  refreshState: HistorySearchRefreshState;
  config: CodexHistoryViewerConfig;
  historyService: {
    getIndex: () => HistoryIndex;
    isCurrentIndexForConfig: (config: CodexHistoryViewerConfig) => boolean;
  };
  isRequestCurrent: () => boolean;
}): Promise<HistorySearchIndexSnapshot | null> {
  const config: CodexHistoryViewerConfig = Object.freeze({ ...params.config });
  const captureCompatibleSnapshot = (): HistorySearchIndexSnapshot | null => {
    if (!params.isRequestCurrent() || !params.historyService.isCurrentIndexForConfig(config)) return null;
    const index = params.historyService.getIndex();
    return Object.freeze({
      config,
      index,
      sessions: Object.freeze(Array.from(index.sessions)),
    });
  };

  const currentSnapshot = captureCompatibleSnapshot();
  if (currentSnapshot) return currentSnapshot;

  // Wait only for the refresh captured by the caller before its first await.
  try {
    await params.refreshState.queue;
  } catch {
    // A refresh may publish a compatible index before a later post-refresh step fails.
  }
  return captureCompatibleSnapshot();
}

// Runs search using user input or a preset request.
export async function runSearchFlow(
  index: HistoryIndex,
  config: CodexHistoryViewerConfig,
  searchIndexService: SearchIndexService,
  annotationStore: SessionAnnotationStore,
  scope?: DateScope,
  projectCwd?: string | null,
  sourceFilter?: SessionSourceFilter,
  options?: {
    request?: SearchRequest;
    defaultRoleFilter?: readonly IndexedSearchRole[];
    tagFilter?: readonly string[];
    displayTargetFilter?: HistoryDisplayTarget;
    compressionFilter?: HistoryCompressionFilter;
    archiveLocationFilter?: ArchiveLocationFilter;
    includeArchivedSessions?: boolean;
    projectScopeCwd?: string | null;
    projectSelection?: ProjectSelection;
    getProjectDisplayName?: (projectCwd: string) => string;
    getCanonicalProjectKey?: (projectCwd: string) => string | null;
    isRequestCurrent?: () => boolean;
    getCurrentHistoryIndex?: () => HistoryIndex;
    sessionInventory?: readonly SessionSummary[];
    hiddenSessionStore?: HiddenSessionStore;
  },
): Promise<SearchFlowResult | null> {
  if (options?.isRequestCurrent && !options.isRequestCurrent()) return null;
  const sessionInventory = options?.sessionInventory ?? Object.freeze(Array.from(index.sessions));
  const effectiveScope = sanitizeDateScope(scope);
  const effectiveSourceFilter = sanitizeSessionSourceFilter(sourceFilter);
  const includesAntigravity = config.enableAntigravitySource && (effectiveSourceFilter === "all" || effectiveSourceFilter === "antigravity");
  const incompleteAntigravity = includesAntigravity && !isSourceInventoryComplete(index.sourceInventoryStates, "antigravity", config);
  if (includesAntigravity && !options?.getCurrentHistoryIndex) {
    void vscode.window.showErrorMessage(t("search.error.historyUnavailable"));
    return null;
  }
  const nativeScope = includesAntigravity ? captureAntigravitySourceScope(config, index, sessionInventory) : undefined;
  const configurationKey = (): string => {
    const settings = vscode.workspace.getConfiguration("codexHistoryViewer");
    return JSON.stringify([settings.get<unknown>("sources.enabled"), settings.get<unknown>("antigravity.sessionsRoot")]);
  };
  const nativeConfigurationKey = nativeScope ? configurationKey() : undefined;
  let validatedIndex: HistoryIndex | undefined;
  const isCurrent = (final = false): boolean => {
    if (options?.isRequestCurrent && !options.isRequestCurrent()) return false;
    if (!nativeScope) return true;
    try {
      if (configurationKey() !== nativeConfigurationKey) return false;
      const currentIndex = options!.getCurrentHistoryIndex!();
      if (!isAntigravitySourceScopeEnvironmentCurrent(nativeScope, config, currentIndex)) return false;
      // HistoryService publishes identity changes as a new index snapshot, not in place.
      if (final || currentIndex !== validatedIndex) {
        if (!isAntigravitySourceScopeCurrent(nativeScope, getConfig(), currentIndex)) return false;
        validatedIndex = currentIndex;
      }
      return true;
    } catch { return false; }
  };
  const isPublicationCurrent = (): boolean => isCurrent(true);
  if (!isCurrent()) return null;
  if (sessionInventory.length === 0 && !incompleteAntigravity) {
    void vscode.window.showInformationMessage(t("app.noSessionsFound"));
    return null;
  }

  const tagFilter = sanitizeTagFilter(options?.tagFilter ?? []);
  const archiveLocationFilter =
    options?.archiveLocationFilter ?? ((options?.includeArchivedSessions ?? true) ? "all" : "activeOnly");
  const displayTargetFilter =
    options?.displayTargetFilter ?? historyDisplayTargetFromArchiveLocation(archiveLocationFilter);
  const request = options?.request;

  let queryInput = "";
  let roleFilter = new Set<IndexedSearchRole>(["user", "assistant"]);
  const effectiveCaseSensitive =
    typeof request?.caseSensitive === "boolean" ? request.caseSensitive : config.searchCaseSensitive;
  if (request) {
    queryInput = typeof request.queryInput === "string" ? request.queryInput.trim() : "";
    if (!queryInput) {
      void vscode.window.showErrorMessage(t("search.error.savedRequestEmpty"));
      return null;
    }
    roleFilter = sanitizeRoleFilter(request.roleFilter);
  } else {
    const entered = await vscode.window.showInputBox({
      prompt: `${t("search.input.query")} (supports /regex/, re:, exact:, AND/OR/NOT)`,
      validateInput: (v) => (v.trim().length === 0 ? t("search.invalidFormat") : undefined),
    });
    if (!entered) return null;
    queryInput = entered.trim();
    roleFilter = sanitizeRoleFilter(options?.defaultRoleFilter ?? ["user", "assistant"]);
  }
  if (!isCurrent()) return null;

  const compiled = compileSearchQuery(queryInput, effectiveCaseSensitive);
  if (!compiled) {
    void vscode.window.showErrorMessage(t("search.error.invalidQueryFormatDetailed"));
    return null;
  }

  const project = typeof projectCwd === "string" && projectCwd.trim().length > 0 ? projectCwd.trim() : null;
  const rawProjectScopeCwd = options?.projectScopeCwd;
  const projectScope =
    typeof rawProjectScopeCwd === "string" && rawProjectScopeCwd.trim().length > 0 ? rawProjectScopeCwd.trim() : null;
  const projectKey = project ? resolveCanonicalProjectKey(project, options?.getCanonicalProjectKey) : null;
  const projectScopeKey = projectScope ? resolveCanonicalProjectKey(projectScope, options?.getCanonicalProjectKey) : null;
  const candidates = sessionInventory.filter(
    (s) =>
      matchScope(s, effectiveScope) &&
      (options?.projectSelection
        ? matchProjectSelection(
            s.meta?.cwd,
            options.projectSelection,
            (cwd) => resolveCanonicalProjectKey(cwd, options?.getCanonicalProjectKey),
          )
        : matchProjectByCanonicalKey(s.meta?.cwd, { projectKey, projectScopeKey }, options?.getCanonicalProjectKey)) &&
      matchSource(s, effectiveSourceFilter) &&
      matchesHistoryCompression(s.fsPath, options?.compressionFilter) &&
      matchesSessionDisplayTarget(
        displayTargetFilter,
        s.source === "codex" && s.storage.archiveState === "archived",
        options?.hiddenSessionStore?.isHidden(s) ?? false,
      ) &&
      matchAnnotationTags(s, tagFilter, annotationStore),
  );

  const results = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: t("app.searching"), cancellable: true },
    async (progress, token) => {
      for (let cacheAttempt = 0; cacheAttempt < 2; cacheAttempt++) {
        try {
          const effectiveToken = createSearchCancellationToken(token, isCurrent);
          // Synchronize index delta before searching, and remove index entries for deleted files.
          const reader = await acquireSearchIndexReader(() => searchIndexService.ensureUpToDate({
            index,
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
            token: effectiveToken,
            progress,
          }), {
            cacheKeys: candidates.map(session => session.cacheKey),
            candidatePlan: compiled.candidatePlan,
            roles: [...roleFilter],
            token: effectiveToken,
          });
          try {
            if (effectiveToken.isCancellationRequested) return null;
            const found = await searchSessions({
              sessions: candidates,
              compiled,
              maxResults: config.searchMaxResults,
              token: effectiveToken,
              progress,
              searchIndexReader: reader,
              annotationStore,
              roleFilter,
            });
            return found && { ...found, unavailableSources: reader.unavailableSources };
          } finally {
            await reader.dispose();
          }
        } catch (err) {
          if (!isCurrent()) return null;
          if (err instanceof vscode.CancellationError) return null;
          if (cacheAttempt === 0 && searchIndexService.canRetryWithLegacy?.(err)) continue;
          throw err;
        }
      }
      return null;
    },
  );

  if (!results) return null;
  if (!isPublicationCurrent()) return null;

  const scopeParts: string[] = [];
  if (options?.compressionFilter && options.compressionFilter !== "all") {
    scopeParts.push(t(`history.filter.compression.${options.compressionFilter}`));
  }
  const datePart = effectiveScope.kind === "all" ? t("search.filter.all") : getDateScopeValue(effectiveScope);
  if (datePart) scopeParts.push(datePart);
  if (options?.projectSelection?.kind === "none") scopeParts.push(t("historyInsights.filterProjectsNone"));
  if (options?.projectSelection?.kind === "groups") {
    const groups = options.projectSelection.groups;
    scopeParts.push(groups.length === 1
      ? t("history.filter.projectLabel", options?.getProjectDisplayName?.(groups[0]!.representativeCwd) ?? safeDisplayPath(groups[0]!.representativeCwd, 50))
      : t("historyInsights.filterProjectGroupCount", groups.length));
  } else if (!options?.projectSelection) {
    if (projectScope) scopeParts.push(t("history.project.scope.summary.currentGroup"));
    if (project) scopeParts.push(t("history.filter.projectLabel", options?.getProjectDisplayName?.(project) ?? safeDisplayPath(project, 50)));
  }
  if (effectiveSourceFilter !== "all") {
    scopeParts.push(t("history.filter.sourceLabel", getSourceFilterLabel(effectiveSourceFilter)));
  }
  if (tagFilter.length > 0) scopeParts.push(`tags: ${tagFilter.map((tag) => `#${tag}`).join(",")}`);
  if (!isDefaultRoleFilter(roleFilter)) scopeParts.push(`roles: ${Array.from(roleFilter).join(",")}`);
  const scopeValue = scopeParts.join(" / ");

  const rootPageSearchSeed = {
    queryInput,
    caseSensitive: effectiveCaseSensitive,
  };
  const root = new SearchRootNode({
    query: compiled.displayQuery,
    scopeKind: effectiveScope.kind,
    scopeValue,
    totalHits: results.totalHits,
    incompleteSources: (effectiveSourceFilter === "all" || effectiveSourceFilter === "antigravity") && config.enableAntigravitySource &&
      (results.unavailableSources?.includes("antigravity") || !isSourceInventoryComplete(index.sourceInventoryStates, "antigravity", config)) ? ["antigravity"] : [],
    pageSearchSeed: rootPageSearchSeed,
  });
  const sessionNodes = results.sessions.map((s) => {
    const preferredMessageIndex = resolveFirstPageSearchMessageIndex(s.hits);
    const preferredProgressId = s.hits.find((hit) => hit.role === "user" || hit.role === "assistant")?.progressId;
    const preferredInputId = s.hits.find((hit) => hit.role === "user" || hit.role === "assistant")?.inputId;
    return new SearchSessionNode(s.session, s.hits, {
      ...rootPageSearchSeed,
      autoOpen: false,
      ...(typeof preferredMessageIndex === "number" ? { preferredMessageIndex } : {}),
      ...(preferredProgressId ? { preferredProgressId } : {}),
      ...(preferredInputId ? { preferredInputId } : {}),
    });
  });
  return {
    root,
    sessions: sessionNodes,
    ...(nativeScope ? { isCurrent: isPublicationCurrent } : {}),
    request: {
      queryInput,
      roleFilter: Array.from(roleFilter),
      ...(effectiveCaseSensitive !== config.searchCaseSensitive ? { caseSensitive: effectiveCaseSensitive } : {}),
    },
  };
}

function createSearchCancellationToken(
  token: vscode.CancellationToken,
  isRequestCurrent?: () => boolean,
): vscode.CancellationToken {
  if (!isRequestCurrent) return token;
  return {
    get isCancellationRequested(): boolean {
      return token.isCancellationRequested || !isRequestCurrent();
    },
    onCancellationRequested: token.onCancellationRequested,
  };
}

function freezeProjectSelection(selection: ProjectSelection): ProjectSelection {
  if (selection.kind === "all") return Object.freeze({ kind: "all" });
  if (selection.kind === "none") return Object.freeze({ kind: "none" });
  return Object.freeze({
    kind: "groups" as const,
    groups: Object.freeze(
      selection.groups.map((group) =>
        Object.freeze({
          canonicalGroupKey: group.canonicalGroupKey,
          representativeCwd: group.representativeCwd,
        }),
      ),
    ),
  });
}

function freezeDateScope(scope: DateScope): DateScope {
  return Object.freeze({ ...scope }) as DateScope;
}

function resolveFirstPageSearchMessageIndex(hits: readonly SearchHit[]): number | undefined {
  const first = hits.find((hit) => hit.role === "user" || hit.role === "assistant");
  return first?.progressId || first?.inputId ? undefined : first?.messageIndex;
}

function sanitizeRoleFilter(input: readonly IndexedSearchRole[]): Set<IndexedSearchRole> {
  const valid = new Set<IndexedSearchRole>(["user", "assistant", "developer", "tool"]);
  const out = new Set<IndexedSearchRole>();
  for (const role of input) {
    if (valid.has(role)) out.add(role);
  }
  if (out.size === 0) {
    out.add("user");
    out.add("assistant");
  }
  return out;
}

function isDefaultRoleFilter(roleFilter: ReadonlySet<IndexedSearchRole>): boolean {
  return roleFilter.size === 2 && roleFilter.has("user") && roleFilter.has("assistant");
}

function matchScope(session: SessionSummary, scope: DateScope): boolean {
  return matchesDateScope(session.localDate, scope);
}

function matchSource(session: SessionSummary, sourceFilter: SessionSourceFilter): boolean {
  return sourceFilter === "all" ? true : session.source === sourceFilter;
}

function matchAnnotationTags(
  session: SessionSummary,
  tagFilter: readonly string[],
  annotationStore: SessionAnnotationStore,
): boolean {
  if (tagFilter.length === 0) return true;
  const annotation = annotationStore.get(session.fsPath);
  if (!annotation || annotation.tags.length === 0) return false;

  const tagKeys = new Set(annotation.tags.map((tag) => normalizeTagKey(tag)));
  return tagFilter.some((tag) => tagKeys.has(normalizeTagKey(tag)));
}

async function searchSessions(params: {
  sessions: SessionSummary[];
  compiled: CompiledSearchQuery;
  maxResults: number;
  token: vscode.CancellationToken;
  progress: vscode.Progress<{ message?: string; increment?: number }>;
  searchIndexReader: SearchIndexScanReader;
  annotationStore: SessionAnnotationStore;
  roleFilter: ReadonlySet<IndexedSearchRole>;
}): Promise<{ totalHits: number; sessions: Array<{ session: SessionSummary; hits: SearchHit[] }> } | null> {
  const { sessions, compiled, maxResults, token, progress, searchIndexReader, annotationStore, roleFilter } = params;

  const bySession = new Map<string, { session: SessionSummary; hits: SearchHit[] }>();
  let totalHits = 0;

  const total = sessions.length;
  const maxPerMessage = MAX_SEARCH_MATCHES_PER_MESSAGE;
  for (let i = 0; i < sessions.length; i += 1) {
    if (token.isCancellationRequested) return null;
    const s = sessions[i]!;
    progress.report({ message: `search ${i + 1}/${total}` });

    totalHits = collectSessionTitleHits({
      session: s,
      compiled,
      bySession,
      totalHits,
      maxResults,
      token,
    });
    if (totalHits >= maxResults) continue;

    for await (const m of searchIndexReader.iterateMessages(s.cacheKey, async () => {
      if (token.isCancellationRequested) throw new vscode.CancellationError();
    })) {
      if (token.isCancellationRequested) return null;
      if (totalHits >= maxResults) break;
      if (!roleFilter.has(m.role)) continue;

      // One extra result tells the viewer when the visible list cannot describe all matches.
      const matches = compiled.locateAll(m.text, maxPerMessage + 1);
      if (matches.length === 0) continue;

      if (!bySession.has(s.cacheKey)) bySession.set(s.cacheKey, { session: s, hits: [] });
      const bucket = bySession.get(s.cacheKey)!;

      for (let ordinal = 0; ordinal < Math.min(maxPerMessage, matches.length); ordinal += 1) {
        if (totalHits >= maxResults) break;
        const located = matches[ordinal]!;
        const snippet = singleLineSnippet(buildAround(m.text, located.hitAt, located.hitLen), 160);
        bucket.hits.push({
          messageIndex: m.messageIndex,
          role: m.role,
          source: m.source,
          ...(m.progressId ? { progressId: m.progressId, progressKind: m.progressKind } : {}),
          ...(m.inputId ? { inputId: m.inputId } : {}),
          ...(compiled.mode !== "plain" && !m.progressId && !m.inputId && (m.role === "user" || m.role === "assistant")
            ? { messageMatch: { ordinal, count: matches.length } }
            : {}),
          snippet,
        });
        totalHits += 1;
      }
    }

    if (totalHits >= maxResults) continue;
    const annotation = annotationStore.get(s.fsPath);
    if (!annotation) continue;

    if (annotation.tags.length > 0) {
      for (const tag of annotation.tags) {
        if (token.isCancellationRequested) return null;
        if (totalHits >= maxResults) break;
        const tagText = `#${tag}`;
        const located = compiled.locate(tagText);
        if (!located) continue;
        if (!bySession.has(s.cacheKey)) bySession.set(s.cacheKey, { session: s, hits: [] });
        const bucket = bySession.get(s.cacheKey)!;
        bucket.hits.push({
          messageIndex: 0,
          role: "tool",
          source: "annotationTag",
          snippet: tagText,
        });
        totalHits += 1;
      }
    }

    if (totalHits >= maxResults) continue;
    const noteText = annotation.note.trim();
    if (!noteText) continue;
    const noteMatches = compiled.locateAll(noteText, 4);
    if (noteMatches.length === 0) continue;
    if (!bySession.has(s.cacheKey)) bySession.set(s.cacheKey, { session: s, hits: [] });
    const bucket = bySession.get(s.cacheKey)!;
    for (const located of noteMatches) {
      if (token.isCancellationRequested) return null;
      if (totalHits >= maxResults) break;
      bucket.hits.push({
        messageIndex: 0,
        role: "tool",
        source: "annotationNote",
        snippet: singleLineSnippet(buildAround(noteText, located.hitAt, located.hitLen), 160),
      });
      totalHits += 1;
    }
  }

  const list = Array.from(bySession.values());
  list.sort((a, b) => {
    if (a.session.localDate !== b.session.localDate) return a.session.localDate < b.session.localDate ? 1 : -1;
    return a.session.timeLabel < b.session.timeLabel ? 1 : a.session.timeLabel > b.session.timeLabel ? -1 : 0;
  });
  for (const s of list) s.hits.sort((a, b) => a.messageIndex - b.messageIndex);

  return { totalHits, sessions: list };
}

function collectSessionTitleHits(params: {
  session: SessionSummary;
  compiled: CompiledSearchQuery;
  bySession: Map<string, { session: SessionSummary; hits: SearchHit[] }>;
  totalHits: number;
  maxResults: number;
  token: vscode.CancellationToken;
}): number {
  const { session, compiled, bySession, maxResults, token } = params;
  let totalHits = params.totalHits;

  for (const field of getSearchableTitleFields(session)) {
    if (token.isCancellationRequested || totalHits >= maxResults) break;
    const matches = compiled.locateAll(field.text, 4);
    if (matches.length === 0) continue;

    if (!bySession.has(session.cacheKey)) bySession.set(session.cacheKey, { session, hits: [] });
    const bucket = bySession.get(session.cacheKey)!;
    for (const located of matches) {
      if (totalHits >= maxResults) break;
      bucket.hits.push({
        messageIndex: 0,
        role: "tool",
        source: field.source,
        snippet: singleLineSnippet(buildAround(field.text, located.hitAt, located.hitLen), 160),
      });
      totalHits += 1;
    }
  }

  return totalHits;
}

function getSearchableTitleFields(
  session: SessionSummary,
): Array<{ source: "customTitle" | "originalTitle"; text: string }> {
  const fields: Array<{ source: "customTitle" | "originalTitle"; text: string }> = [];
  const customTitle = String(session.customTitle ?? "").trim();
  const originalTitle = String(session.originalTitle ?? "").trim();
  if (customTitle) fields.push({ source: "customTitle", text: customTitle });
  if (originalTitle && originalTitle !== customTitle) fields.push({ source: "originalTitle", text: originalTitle });
  return fields;
}

function buildAround(text: string, hitAt: number, needleLen: number): string {
  const before = 40;
  const after = 80;
  const safeNeedleLen = Math.max(1, needleLen);
  const start = Math.max(0, hitAt - before);
  const end = Math.min(text.length, hitAt + safeNeedleLen + after);
  const head = start > 0 ? "..." : "";
  const tail = end < text.length ? "..." : "";
  return `${head}${text.slice(start, end)}${tail}`;
}

export function compileSearchQuery(rawInput: string, caseSensitive: boolean): CompiledSearchQuery | null {
  // Keep this grammar in sync with media/pageSearchCore.js.
  const raw = rawInput.trim();
  if (!raw) return null;

  const slashRegexLike = isSlashRegexLike(raw);
  const slashRegex = parseSlashRegex(raw, caseSensitive);
  if (slashRegex) {
    const firstRegex = makeRegex(slashRegex.body, removeFlag(slashRegex.flags, "g"));
    const allRegex = makeRegex(slashRegex.body, addFlag(slashRegex.flags, "g"));
    if (!firstRegex || !allRegex) return null;
    return {
      mode: "regex",
      candidatePlan: buildRegexSearchCandidatePlan(slashRegex.body, firstRegex.flags),
      displayQuery: raw,
      locate: (text) => locateByRegex(text, firstRegex),
      locateAll: (text, maxMatches) => locateAllByRegex(text, allRegex, maxMatches),
    };
  }
  if (slashRegexLike) return null;

  if (raw.toLowerCase().startsWith("re:")) {
    const body = raw.slice(3).trim();
    if (!body) return null;
    const flags = caseSensitive ? "" : "i";
    const firstRegex = makeRegex(body, flags);
    const allRegex = makeRegex(body, addFlag(flags, "g"));
    if (!firstRegex || !allRegex) return null;
    return {
      mode: "regex",
      candidatePlan: buildRegexSearchCandidatePlan(body, firstRegex.flags),
      displayQuery: raw,
      locate: (text) => locateByRegex(text, firstRegex),
      locateAll: (text, maxMatches) => locateAllByRegex(text, allRegex, maxMatches),
    };
  }

  if (raw.toLowerCase().startsWith("exact:")) {
    const phrase = stripWrappingQuotes(raw.slice(6).trim());
    if (!phrase) return null;
    const needle = caseSensitive ? phrase : phrase.toLowerCase();
    return {
      mode: "exact",
      candidatePlan: buildSearchCandidatePlan([[needle]], caseSensitive),
      displayQuery: raw,
      locate: (text) => locateByNeedle(text, needle, caseSensitive, phrase.length),
      locateAll: (text, maxMatches) => locateAllByNeedle(text, needle, caseSensitive, phrase.length, maxMatches),
    };
  }

  const clauses = parseBooleanClauses(raw, caseSensitive);
  if (!clauses || clauses.length === 0) return null;
  return {
    mode: "plain",
    candidatePlan: buildSearchCandidatePlan(clauses.map(clause =>
      clause.conditions.filter(condition => !condition.negated).map(condition => condition.normalized)), caseSensitive),
    displayQuery: raw,
    locate: (text) => locateByClauses(text, clauses, caseSensitive),
    locateAll: (text, _maxMatches) => {
      const found = locateByClauses(text, clauses, caseSensitive);
      return found ? [found] : [];
    },
  };
}

function parseSlashRegex(raw: string, caseSensitive: boolean): { body: string; flags: string } | null {
  const m = raw.match(/^\/(.+)\/([a-z]*)$/i);
  if (!m) return null;

  const body = m[1] ?? "";
  const flagsRaw = m[2] ?? "";
  const flags = caseSensitive ? flagsRaw : addFlag(flagsRaw, "i");
  if (!makeRegex(body, flags)) return null;
  return { body, flags };
}

function isSlashRegexLike(raw: string): boolean {
  return /^\/(.+)\/([a-z]*)$/i.test(raw);
}

function makeRegex(body: string, flags: string): RegExp | null {
  try {
    return new RegExp(body, uniqueFlags(flags));
  } catch {
    return null;
  }
}

function uniqueFlags(flags: string): string {
  return Array.from(new Set(flags.split("").filter((f) => f.length > 0))).join("");
}

function addFlag(flags: string, flag: string): string {
  return uniqueFlags(`${flags}${flag}`);
}

function removeFlag(flags: string, flag: string): string {
  return uniqueFlags(flags.replace(new RegExp(flag, "g"), ""));
}

function locateByRegex(text: string, re: RegExp): LocatedMatch | null {
  re.lastIndex = 0;
  const m = re.exec(text);
  if (!m || typeof m.index !== "number") return null;
  return { hitAt: m.index, hitLen: Math.max(1, m[0]?.length ?? 1) };
}

function locateAllByRegex(text: string, re: RegExp, maxMatches: number): LocatedMatch[] {
  re.lastIndex = 0;
  const out: LocatedMatch[] = [];
  const limit = Math.max(1, maxMatches);
  while (out.length < limit) {
    const m = re.exec(text);
    if (!m || typeof m.index !== "number") break;
    const matchText = typeof m[0] === "string" ? m[0] : "";
    out.push({ hitAt: m.index, hitLen: Math.max(1, matchText.length) });

    // Zero-length match guard to avoid infinite loops.
    if (matchText.length === 0) re.lastIndex += 1;
  }
  return out;
}

function locateByNeedle(text: string, needle: string, caseSensitive: boolean, hitLen: number): LocatedMatch | null {
  const hay = caseSensitive ? text : text.toLowerCase();
  const idx = hay.indexOf(needle);
  if (idx < 0) return null;
  return { hitAt: idx, hitLen: Math.max(1, hitLen) };
}

function locateAllByNeedle(
  text: string,
  needle: string,
  caseSensitive: boolean,
  hitLen: number,
  maxMatches: number,
): LocatedMatch[] {
  const hay = caseSensitive ? text : text.toLowerCase();
  const out: LocatedMatch[] = [];
  const limit = Math.max(1, maxMatches);
  let offset = 0;
  while (out.length < limit) {
    const idx = hay.indexOf(needle, offset);
    if (idx < 0) break;
    out.push({ hitAt: idx, hitLen: Math.max(1, hitLen) });
    offset = idx + Math.max(1, needle.length);
  }
  return out;
}

function parseBooleanClauses(raw: string, caseSensitive: boolean): PlainClause[] | null {
  const orParts = raw
    .split(/\s+\bOR\b\s+/i)
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
  if (orParts.length === 0) return null;

  const clauses: PlainClause[] = [];
  for (const part of orParts) {
    const andParts = part
      .split(/\s+\bAND\b\s+/i)
      .map((v) => v.trim())
      .filter((v) => v.length > 0);
    if (andParts.length === 0) return null;

    const conditions: PlainCondition[] = [];
    let positiveCount = 0;
    for (const token of andParts) {
      const parsed = parseConditionToken(token, caseSensitive);
      if (!parsed) return null;
      conditions.push(parsed);
      if (!parsed.negated) positiveCount += 1;
    }
    if (positiveCount === 0) return null;
    clauses.push({ conditions });
  }
  return clauses;
}

function parseConditionToken(token: string, caseSensitive: boolean): PlainCondition | null {
  const negatedMatch = token.match(/^\bNOT\b\s+(.+)$/i);
  const negated = !!negatedMatch;
  const textRaw = negated ? (negatedMatch?.[1] ?? "") : token;
  const text = stripWrappingQuotes(textRaw.trim());
  if (!text) return null;
  return {
    text,
    normalized: caseSensitive ? text : text.toLowerCase(),
    negated,
  };
}

function locateByClauses(
  text: string,
  clauses: PlainClause[],
  caseSensitive: boolean,
): LocatedMatch | null {
  const hay = caseSensitive ? text : text.toLowerCase();
  for (const clause of clauses) {
    let passed = true;
    let firstHitAt = Number.MAX_SAFE_INTEGER;
    let firstHitLen = 1;

    for (const c of clause.conditions) {
      const idx = hay.indexOf(c.normalized);
      const found = idx >= 0;
      if ((c.negated && found) || (!c.negated && !found)) {
        passed = false;
        break;
      }
      if (!c.negated && found && idx < firstHitAt) {
        firstHitAt = idx;
        firstHitLen = c.text.length;
      }
    }

    if (passed && Number.isFinite(firstHitAt) && firstHitAt !== Number.MAX_SAFE_INTEGER) {
      return { hitAt: firstHitAt, hitLen: Math.max(1, firstHitLen) };
    }
  }
  return null;
}

function stripWrappingQuotes(input: string): string {
  const s = input.trim();
  if (s.length >= 2 && ((s.startsWith("\"") && s.endsWith("\"")) || (s.startsWith("'") && s.endsWith("'")))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function sanitizeTagFilter(values: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const tag = String(raw ?? "").trim();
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

function sanitizeSessionSourceFilter(sourceFilter: SessionSourceFilter | undefined): SessionSourceFilter {
  return sourceFilter === "codex" || sourceFilter === "claude" || sourceFilter === "antigravity" ? sourceFilter : "all";
}

function getSourceFilterLabel(sourceFilter: Exclude<SessionSourceFilter, "all">): string {
  return sourceFilter === "codex" ? t("history.filter.source.codex") : sourceFilter === "antigravity" ? t("history.filter.source.antigravity") : t("history.filter.source.claude");
}
