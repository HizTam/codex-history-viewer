import * as fs from "node:fs";
import * as path from "node:path";
import { parseClaudeAgentPath } from "../agents/claudeAgentMetadata";
import { isSessionFile, isCompressedSessionFile } from "../utils/sessionFileReader";
import * as vscode from "vscode";
import type { CodexHistoryViewerConfig } from "../settings";
import { normalizeCacheKey, normalizeFsPathKey, pathExists } from "../utils/fsUtils";
import {
  createSessionFileFingerprint,
  hasSessionFileFingerprintChanged,
  type SessionFileFingerprint,
} from "../chat/liveActivity";
import type { DebugLogger } from "./logger";
import { sanitizeDebugError } from "./debugLogUtils";
import { antigravityReader } from "../antigravity/antigravityReader";
import { antigravityWatchStamp, antigravityWatchTarget } from "../antigravity/antigravityWatch";

interface WatchRoot {
  source: "codex" | "claude" | "antigravity";
  rootKind: "codexSessions" | "codexArchivedSessions" | "claudeSessions" | "antigravitySessions";
  root: string;
  pattern: string;
}

type PollTargetProvider = () => readonly string[];

const RESUME_REFRESH_GRACE_MS = 750;

export class AutoRefreshService implements vscode.Disposable {
  private readonly refresh: (changedFsPaths: readonly string[]) => Promise<void>;
  private readonly pollTargets?: PollTargetProvider;
  private readonly logger?: DebugLogger;
  private readonly watchers: vscode.Disposable[] = [];
  private debounceMs = 2000;
  private minIntervalMs = 5000;
  private enabled = false;
  private includeCompressed = false;
  private visible = false;
  private focused = false;
  private whenUnfocused = false;
  private readonly pendingFsPaths = new Set<string>();
  private refreshInFlight = false;
  private disposed = false;
  private lastRefreshAt = 0;
  private resumeGraceUntil = 0;
  private rootSignature = "";
  private requestedRootsKey = "";
  private configurationRevision = 0;
  private watchScopeRevision = 0;
  private watchRootsResolution?: { settled: Promise<void>; settle: () => void };
  private nativeRoots: readonly string[] = [];
  private polling = false;
  private readonly nativeStampByKey = new Map<string, string>();
  private timer: NodeJS.Timeout | null = null;
  private timerDueAt = 0;
  private pollingTimer: NodeJS.Timeout | null = null;
  private readonly polledFingerprintByKey = new Map<string, SessionFileFingerprint>();
  private readonly pendingObservedAtByKey = new Map<string, number>();

  constructor(
    refresh: (changedFsPaths: readonly string[]) => Promise<void>,
    pollTargets?: PollTargetProvider,
    logger?: DebugLogger,
  ) {
    this.refresh = refresh;
    this.pollTargets = pollTargets;
    this.logger = logger;
  }

  public async configure(config: CodexHistoryViewerConfig, visible: boolean, focused: boolean): Promise<void> {
    if (this.disposed) return;
    const revision = ++this.configurationRevision;
    const requestedRootsKey = JSON.stringify([config.autoRefresh.enabled, config.enableCodexSource, config.sessionsRoot, config.enableCodexArchivedSessions,
      config.codexArchivedSessionsRoot, config.enableCodexCompressedSessions, config.enableClaudeSource, config.claudeSessionsRoot, config.enableAntigravitySource, config.antigravitySessionsRoots]);
    if (requestedRootsKey !== this.requestedRootsKey) {
      this.watchScopeRevision++;
      this.settleWatchRoots();
      this.requestedRootsKey = requestedRootsKey; this.enabled = false; this.nativeRoots = []; this.rootSignature = "";
      this.pendingFsPaths.clear(); this.pendingObservedAtByKey.clear(); this.polledFingerprintByKey.clear(); this.nativeStampByKey.clear();
      this.clearTimer(); this.clearPollingTimer(); this.disposeWatchers();
    }

    this.visible = visible;
    this.focused = focused;
    this.whenUnfocused = config.autoRefresh.whenUnfocused === true;
    this.includeCompressed = config.enableCodexCompressedSessions === true;
    this.debounceMs = config.autoRefresh.debounceMs;
    this.minIntervalMs = config.autoRefresh.minIntervalMs;

    if (!config.autoRefresh.enabled) {
      this.enabled = false;
      this.pendingFsPaths.clear();
      this.resumeGraceUntil = 0;
      this.rootSignature = "";
      this.clearTimer();
      this.clearPollingTimer();
      this.polledFingerprintByKey.clear();
      this.pendingObservedAtByKey.clear();
      this.disposeWatchers();
      this.logger?.debug("autoRefresh disabled");
      return;
    }
    if (!this.canRun()) {
      this.clearTimer();
      this.clearPollingTimer();
    }

    if (!this.watchRootsResolution) {
      let settle!: () => void;
      const settled = new Promise<void>(resolve => { settle = resolve; });
      this.watchRootsResolution = { settled, settle };
    }
    try {
      const roots = await resolveWatchRoots(config, () => this.logger?.debug("autoRefresh native watchers unavailable"));
      if (this.disposed || revision !== this.configurationRevision) return;
      this.nativeRoots = [...new Set(roots.filter(root => root.source === "antigravity").map(root => root.root))];

      this.enabled = true;
      const nextSignature = buildRootSignature(roots);
      if (nextSignature !== this.rootSignature) {
        this.watchScopeRevision++;
        this.rootSignature = nextSignature;
        this.rebuildWatchers(roots);
      }
    } finally {
      if (revision === this.configurationRevision) this.settleWatchRoots();
    }

    if (this.pendingFsPaths.size > 0 && this.canRun()) this.schedule();
    this.ensurePolling();
  }

  public setVisible(visible: boolean): void {
    const wasRunnable = this.canRun();
    this.visible = visible;
    if (!this.enabled) return;

    if (!this.canRun()) {
      this.clearTimer();
      this.clearPollingTimer();
      return;
    }

    if (!wasRunnable) this.markResumeGrace();
    if (this.pendingFsPaths.size > 0) this.schedule();
    void this.pollOpenTargets();
  }

  public setFocused(focused: boolean): void {
    const wasRunnable = this.canRun();
    this.focused = focused;
    if (!this.enabled) return;

    if (!this.canRun()) {
      this.clearTimer();
      this.clearPollingTimer();
      return;
    }

    if (wasRunnable) return;
    this.markResumeGrace();
    if (this.pendingFsPaths.size > 0) this.schedule();
    void this.pollOpenTargets();
  }

  public dispose(): void {
    this.disposed = true;
    this.clearTimer();
    this.clearPollingTimer();
    this.disposeWatchers();
    this.pendingFsPaths.clear();
    this.pendingObservedAtByKey.clear();
    this.polledFingerprintByKey.clear();
    this.nativeStampByKey.clear(); this.nativeRoots = []; this.configurationRevision++;
    this.watchScopeRevision++;
    this.settleWatchRoots();
  }

  private settleWatchRoots(): void {
    const resolution = this.watchRootsResolution;
    this.watchRootsResolution = undefined;
    resolution?.settle();
  }

  private rebuildWatchers(roots: readonly WatchRoot[]): void {
    this.clearTimer();
    this.disposeWatchers();

    for (const root of roots) {
      const pattern = new vscode.RelativePattern(vscode.Uri.file(root.root), root.pattern);
      const watcher = vscode.workspace.createFileSystemWatcher(pattern, false, false, false);
      watcher.onDidCreate((uri) => this.onFileEvent("create", uri, root));
      watcher.onDidChange((uri) => this.onFileEvent("change", uri, root));
      watcher.onDidDelete((uri) => this.onFileEvent("delete", uri, root));
      this.watchers.push(watcher);
      this.logger?.debug(`autoRefresh watch source=${root.source} pattern=${root.pattern}`);
    }

    if (roots.length === 0) {
      this.logger?.debug("autoRefresh enabled with no existing watch roots");
    }
  }

  private disposeWatchers(): void {
    while (this.watchers.length > 0) {
      this.watchers.pop()?.dispose();
    }
  }

  private onFileEvent(kind: "create" | "change" | "delete", uri: vscode.Uri, root?: WatchRoot): void {
    if (this.disposed || !this.enabled) return;
    if (uri.scheme !== "file") return;
    if (root?.source === "antigravity") {
      if (!this.nativeRoots.includes(root.root)) return;
      const target = antigravityWatchTarget(root.root, uri.fsPath); if (!target) return;
      this.markPendingFsPath(target);
      if (path.basename(target) === "conversation_summaries.db") for (const open of this.pollTargets?.() ?? []) {
        if (path.dirname(open) === path.join(root.root, "conversations") && antigravityWatchTarget(root.root, open) === open) this.markPendingFsPath(open);
      }
      if (this.canRun()) this.schedule();
      return;
    }
    // A sidecar event invalidates its transcript, including deletion of metadata alone.
    const fsPath = root?.source === "claude" && uri.fsPath.endsWith(".meta.json")
      ? uri.fsPath.replace(/\.meta\.json$/u, ".jsonl") : uri.fsPath;
    if (!isSessionFile(fsPath)) return;
    if (root?.source === "claude" && (fsPath !== uri.fsPath || path.relative(root.root, fsPath).split(path.sep).length !== 2) &&
      !parseClaudeAgentPath(fsPath, root.root)) return;

    this.markPendingFsPath(fsPath);
    this.logger?.debug(`autoRefresh event kind=${kind}`);

    if (!this.canRun()) {
      this.clearTimer();
      this.logger?.debug(this.visible ? "autoRefresh deferred while window is inactive" : "autoRefresh deferred while all consumers are hidden");
      return;
    }

    this.schedule();
  }

  private schedule(): void {
    if (this.disposed || !this.canRun() || this.pendingFsPaths.size === 0) return;
    if (this.refreshInFlight) return;

    const now = Date.now();
    const latestObservedAt = this.getLatestPendingObservedAt();
    const debounceDueAt = (latestObservedAt ?? now) + this.debounceMs;
    const dueAt = Math.max(debounceDueAt, this.lastRefreshAt + this.minIntervalMs, this.resumeGraceUntil);
    this.scheduleAt(dueAt);
  }

  private markResumeGrace(): void {
    this.resumeGraceUntil = Math.max(this.resumeGraceUntil, Date.now() + RESUME_REFRESH_GRACE_MS);
  }

  private scheduleAt(dueAt: number): void {
    if (this.disposed || !this.canRun() || this.pendingFsPaths.size === 0) return;
    if (this.timer && Math.abs(this.timerDueAt - dueAt) < 10) return;

    this.clearTimer();
    const delayMs = Math.max(0, Math.ceil(dueAt - Date.now()));
    this.timerDueAt = Date.now() + delayMs;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.timerDueAt = 0;
      void this.runRefresh();
    }, delayMs);
  }

  private async runRefresh(): Promise<void> {
    if (this.disposed || !this.canRun() || this.pendingFsPaths.size === 0) return;

    if (this.refreshInFlight) {
      this.schedule();
      return;
    }

    const quietDelayMs = this.getPendingQuietDelayMs();
    if (quietDelayMs > 0) {
      this.scheduleAt(Date.now() + quietDelayMs);
      return;
    }

    const changedFsPaths = Array.from(this.pendingFsPaths);
    // A focus-policy change does not invalidate the result for the same watched roots.
    const watchScopeRevision = this.watchScopeRevision;
    this.pendingFsPaths.clear();
    for (const fsPath of changedFsPaths) {
      this.pendingObservedAtByKey.delete(normalizeCacheKey(fsPath));
    }
    this.refreshInFlight = true;
    try {
      let succeeded = false;
      try {
        await this.refresh(changedFsPaths);
        succeeded = true;
      } catch (error) {
        this.logger?.debug(`autoRefresh failed: ${sanitizeDebugError(error)}`);
      }
      const completedAt = Date.now();
      // Configuration may discover a different watch scope even with the same requested roots.
      while (this.watchRootsResolution && watchScopeRevision === this.watchScopeRevision) {
        await this.watchRootsResolution.settled;
      }
      if (watchScopeRevision === this.watchScopeRevision && !this.disposed) {
        if (succeeded) {
          this.lastRefreshAt = completedAt;
          this.logger?.debug("autoRefresh refreshed history");
        } else {
          for (const fsPath of changedFsPaths) this.markPendingFsPath(fsPath, completedAt);
        }
      }
    } finally {
      this.refreshInFlight = false;
    }

    if (this.pendingFsPaths.size > 0) this.schedule();
  }

  private clearTimer(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.timerDueAt = 0;
  }

  private ensurePolling(): void {
    if (this.pollingTimer || this.disposed || !this.canRun() || !this.pollTargets) return;
    this.schedulePolling(this.getPollingIntervalMs());
  }

  private schedulePolling(delayMs: number): void {
    if (this.pollingTimer || this.disposed || !this.canRun() || !this.pollTargets) return;
    this.pollingTimer = setTimeout(() => {
      this.pollingTimer = null;
      void this.pollOpenTargets();
    }, Math.max(0, Math.ceil(delayMs)));
  }

  private clearPollingTimer(): void {
    if (!this.pollingTimer) return;
    clearTimeout(this.pollingTimer);
    this.pollingTimer = null;
  }

  private canRun(): boolean {
    return this.enabled && this.visible && (this.focused || this.whenUnfocused);
  }

  private async pollOpenTargets(): Promise<void> {
    if (this.disposed || !this.canRun() || !this.pollTargets || this.polling) return;
    this.polling = true;
    const revision = this.configurationRevision;
    try {
     const targetByKey = new Map<string, string>();
      for (const fsPath of this.pollTargets()
        .map((fsPath) => (typeof fsPath === "string" ? fsPath.trim() : ""))
        .filter((fsPath) => fsPath && (isSessionFile(fsPath) && (this.includeCompressed || !isCompressedSessionFile(fsPath)) || this.nativeRoots.some(root => path.dirname(fsPath) === path.join(root, "conversations") && antigravityWatchTarget(root, fsPath) === fsPath)))) {
        const key = normalizeCacheKey(fsPath);
        if (!targetByKey.has(key)) targetByKey.set(key, fsPath);
      }
      const targetKeys = new Set(targetByKey.keys());

      for (const [key, fsPath] of targetByKey) {
        const nativeRoot = this.nativeRoots.find(root => path.dirname(fsPath) === path.join(root, "conversations") && antigravityWatchTarget(root, fsPath) === fsPath);
        if (nativeRoot) {
          const stamp = await antigravityWatchStamp(nativeRoot, fsPath);
          if (this.disposed || !this.canRun() || revision !== this.configurationRevision) return;
          const previous = this.nativeStampByKey.get(key); this.nativeStampByKey.set(key, stamp);
          if (previous !== stamp) { this.markPendingFsPath(fsPath); this.schedule(); }
          continue;
        }
        const previousFingerprint = this.polledFingerprintByKey.get(key);

        try {
          const stat = fs.statSync(fsPath);
          const nextFingerprint = stat.isFile()
            ? createSessionFileFingerprint(stat.mtimeMs, stat.size)
            : undefined;
          if (!nextFingerprint) {
            if (previousFingerprint) {
              this.polledFingerprintByKey.delete(key);
              this.markPendingFsPath(fsPath);
              this.logger?.debug("autoRefresh poll missing file");
              this.schedule();
            }
            continue;
          }
          this.polledFingerprintByKey.set(key, nextFingerprint);
          // The first observation must also catch writes made before monitoring began.
          if (!previousFingerprint || hasSessionFileFingerprintChanged(previousFingerprint, nextFingerprint)) {
            this.markPendingFsPath(fsPath);
            this.logger?.debug(`autoRefresh poll change initial=${!previousFingerprint}`);
            this.schedule();
          }
        } catch {
          if (previousFingerprint) {
            this.polledFingerprintByKey.delete(key);
            this.markPendingFsPath(fsPath);
            this.logger?.debug("autoRefresh poll missing file");
            this.schedule();
          }
        }
      }

      for (const key of Array.from(this.polledFingerprintByKey.keys())) {
        if (targetKeys.has(key)) continue;
        this.polledFingerprintByKey.delete(key);
        if (!this.hasPendingPathKey(key)) this.pendingObservedAtByKey.delete(key);
      }
      for (const key of this.nativeStampByKey.keys()) if (!targetKeys.has(key)) this.nativeStampByKey.delete(key);

      if (targetByKey.size > 0) this.schedulePolling(this.getPollingIntervalMs());
    } catch {
      this.logger?.debug("autoRefresh polling unavailable");
      if (revision === this.configurationRevision) this.schedulePolling(this.getPollingIntervalMs());
    } finally { this.polling = false; }
  }

  private getPollingIntervalMs(): number {
    return Math.max(500, Math.min(2_000, Math.floor(this.debounceMs / 2)));
  }

  private getPendingQuietDelayMs(): number {
    const now = Date.now();
    const latestObservedAt = this.getLatestPendingObservedAt();
    if (latestObservedAt === undefined) return 0;
    const quietUntil = latestObservedAt + this.debounceMs;
    return quietUntil > now ? Math.ceil(quietUntil - now) : 0;
  }

  private markPendingFsPath(fsPath: string, observedAt = Date.now()): void {
    const trimmed = typeof fsPath === "string" ? fsPath.trim() : "";
    if (!trimmed) return;
    const key = normalizeCacheKey(trimmed);
    for (const pendingFsPath of this.pendingFsPaths) {
      if (normalizeCacheKey(pendingFsPath) !== key) continue;
      if (pendingFsPath !== trimmed) this.pendingFsPaths.delete(pendingFsPath);
      break;
    }
    this.pendingFsPaths.add(trimmed);
    const safeObservedAt = Number.isFinite(observedAt) && observedAt >= 0 ? observedAt : Date.now();
    const previousObservedAt = this.pendingObservedAtByKey.get(key);
    this.pendingObservedAtByKey.set(
      key,
      previousObservedAt === undefined ? safeObservedAt : Math.max(previousObservedAt, safeObservedAt),
    );
  }

  private getLatestPendingObservedAt(): number | undefined {
    let latestObservedAt: number | undefined;
    for (const fsPath of this.pendingFsPaths) {
      const observedAt = this.pendingObservedAtByKey.get(normalizeCacheKey(fsPath));
      if (observedAt === undefined) continue;
      latestObservedAt = latestObservedAt === undefined ? observedAt : Math.max(latestObservedAt, observedAt);
    }
    return latestObservedAt;
  }

  private hasPendingPathKey(key: string): boolean {
    for (const fsPath of this.pendingFsPaths) {
      if (normalizeCacheKey(fsPath) === key) return true;
    }
    return false;
  }
}

async function resolveWatchRoots(config: CodexHistoryViewerConfig, nativeUnavailable: () => void): Promise<WatchRoot[]> {
  const candidates: WatchRoot[] = [];
  if (config.enableCodexSource) {
    candidates.push({ source: "codex", rootKind: "codexSessions", root: config.sessionsRoot,
      pattern: config.enableCodexCompressedSessions ? "**/rollout-*.jsonl{,.zst}" : "**/rollout-*.jsonl" });
  }
  if (config.enableCodexArchivedSessions) {
    candidates.push({
      source: "codex",
      rootKind: "codexArchivedSessions",
      root: config.codexArchivedSessionsRoot,
      pattern: config.enableCodexCompressedSessions ? "**/rollout-*.jsonl{,.zst}" : "**/rollout-*.jsonl",
    });
  }
  if (config.enableClaudeSource) {
    candidates.push({ source: "claude", rootKind: "claudeSessions", root: config.claudeSessionsRoot, pattern: "*/*.jsonl" });
    candidates.push({ source: "claude", rootKind: "claudeSessions", root: config.claudeSessionsRoot, pattern: "*/*/subagents/**/agent-*.{jsonl,meta.json}" });
  }
  let nativeRoots: readonly string[] = [];
  if (config.enableAntigravitySource) {
    try { nativeRoots = await antigravityReader.readyFor(config.antigravitySessionsRoots ?? [], true); }
    catch { nativeUnavailable(); }
  }
  for (const root of nativeRoots) {
    for (const pattern of ["conversation_summaries.db{,-wal}", "conversations/*.db{,-wal}", "brain/*/.system_generated/logs/transcript{,_full}.jsonl"]) {
      candidates.push({ source: "antigravity", rootKind: "antigravitySessions", root, pattern });
    }
  }

  const out: WatchRoot[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const root = String(candidate.root ?? "").trim();
    if (!root || !(await pathExists(root))) continue;
    const key = `${candidate.rootKind}:${normalizeFsPathKey(root)}:${candidate.pattern}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...candidate, root });
  }
  return out;
}

function buildRootSignature(roots: readonly WatchRoot[]): string {
  return roots
    .map((root) => `${root.rootKind}:${normalizeFsPathKey(root.root)}:${root.pattern}`)
    .sort()
    .join("|");
}
