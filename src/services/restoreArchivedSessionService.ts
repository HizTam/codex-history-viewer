import { spawn } from "node:child_process";
import type { Dirent } from "node:fs";
import * as path from "node:path";
import * as fsp from "node:fs/promises";
import * as vscode from "vscode";
import type { CodexHistoryViewerConfig } from "../settings";
import type { SessionSummary } from "../sessions/sessionTypes";
import { findSessionFiles } from "../sessions/sessionDiscovery";
import { buildSessionSummary, readCodexDeletionSessionMeta } from "../sessions/sessionSummary";
import { pad2, toYmdInTimeZone } from "../utils/dateUtils";
import { normalizeCacheKey, normalizeFsPathKey, pathExists, readRegularFileStamp } from "../utils/fsUtils";
import { isSessionFile, resolveSessionFilePath, uncompressedSessionPath } from "../utils/sessionFileReader";
import { resolveDateTimeSettings } from "../utils/dateTimeSettings";
import { isOfficialDeletionThreadId } from "../sessions/sessionMutationPolicy";
import type { HistoryService } from "./historyService";
import type { DebugLogger } from "./logger";
import { formatDebugFields, safeDebugBasename, sanitizeDebugError } from "./debugLogUtils";

const OPENAI_CODEX_EXTENSION_ID = "openai.chatgpt";
const OFFICIAL_RESTORE_TIMEOUT_MS = 10_000;
const OFFICIAL_ARCHIVE_TIMEOUT_MS = 10_000;

export type ArchiveSessionProvider = "existingArchived" | "official";

export type RestoreArchivedSessionResult =
  | {
      kind: "alreadyActive";
      archivedFsPath: string;
      activeFsPath: string;
      summary: SessionSummary;
      provider: "existingActive";
    }
  | {
      kind: "restored";
      archivedFsPath: string;
      activeFsPath: string;
      summary: SessionSummary;
      provider: "official";
    };

export interface RestoreArchivedSessionOptions {
  isCurrent?: () => boolean;
  isSelectionCurrent?: () => boolean;
  extensionVersion?: string;
  executable?: OfficialUnarchiveExecutable | null;
  confirmedSource?: OfficialUnarchiveSource;
}

interface OfficialUnarchiveExecutable {
  readonly fsPath: string;
  readonly stamp: string;
}

interface OfficialUnarchiveRoot {
  readonly configuredPath: string;
  readonly physicalPath: string;
  readonly stamp: string | null;
}

interface OfficialUnarchiveRoots {
  readonly codexHome: string;
  readonly archivedRoot: OfficialUnarchiveRoot;
  readonly activeRoot: OfficialUnarchiveRoot;
}

interface OfficialUnarchiveSource extends OfficialUnarchiveRoots {
  readonly sourceStamp: string;
}

export type ArchiveSessionResult =
  | {
      kind: "alreadyArchived";
      activeFsPath: string;
      archivedFsPath: string;
      summary: SessionSummary;
      provider: "existingArchived";
      undoable: false;
    }
  | {
      kind: "archived";
      activeFsPath: string;
      archivedFsPath: string;
      summary: SessionSummary;
      provider: "official";
      undoable: false;
    };

export interface ArchiveSessionOptions {
  extensionVersion?: string;
  logger?: DebugLogger;
}

export class OfficialUnarchiveError extends Error {
  constructor(readonly requestSent: boolean) {
    super(requestSent ? "The official Codex unarchive result could not be confirmed." : "Official Codex unarchive is unavailable.");
  }
}

export async function captureOfficialUnarchiveExecutable(): Promise<OfficialUnarchiveExecutable | null> {
  if (!vscode.workspace.isTrusted) return null;
  try {
    const executablePath = await resolveOfficialCodexExecutablePath(true);
    if (!executablePath || !path.isAbsolute(executablePath)) return null;
    const fsPath = await fsp.realpath(executablePath);
    return { fsPath, stamp: await readRegularFileStamp(fsPath) };
  } catch {
    return null;
  }
}

export async function captureOfficialUnarchiveSource(
  session: SessionSummary, config: CodexHistoryViewerConfig,
): Promise<OfficialUnarchiveSource> {
  const roots = await verifyUnarchiveRoots(config);
  const threadId = session.meta.id;
  const file = await resolveVerifiedCodexRollout(session.fsPath);
  if (session.source !== "codex" || session.storage.archiveState !== "archived" ||
      !isOfficialDeletionThreadId(threadId) || !file ||
      normalizeFsPathKey(file) !== normalizeFsPathKey(session.fsPath) ||
      !await verifyUnarchiveRollout(file, roots.archivedRoot, threadId)) {
    throw new Error("The Codex archive selection could not be verified.");
  }
  return { ...roots, sourceStamp: await readRegularFileStamp(file) };
}

async function verifyUnarchiveRoots(config: CodexHistoryViewerConfig): Promise<OfficialUnarchiveRoots> {
  const active = path.normalize(config.sessionsRoot);
  const archived = path.normalize(config.codexArchivedSessionsRoot);
  if (!config.enableCodexSource || !config.enableCodexArchivedSessions || !path.isAbsolute(active) || !path.isAbsolute(archived) ||
      path.basename(active) !== "sessions" || path.basename(archived) !== "archived_sessions") {
    throw new Error("Codex requires configured active and archived history roots.");
  }
  const [codexHome, archiveHome] = await Promise.all([fsp.realpath(path.dirname(active)), fsp.realpath(path.dirname(archived))]);
  if (codexHome !== archiveHome) throw new Error("The Codex history roots have different homes.");
  const inspectRoot = async (configuredPath: string, allowMissing: boolean): Promise<OfficialUnarchiveRoot> => {
    const physicalPath = path.join(codexHome, path.basename(configuredPath));
    let stat;
    try {
      stat = await fsp.lstat(configuredPath, { bigint: true });
    } catch (error) {
      if (allowMissing && (error as NodeJS.ErrnoException).code === "ENOENT") {
        return { configuredPath, physicalPath, stamp: null };
      }
      throw error;
    }
    if (!stat.isDirectory() || await fsp.realpath(configuredPath) !== physicalPath) {
      throw new Error("A Codex history root is linked or resolves elsewhere.");
    }
    return { configuredPath, physicalPath, stamp: [stat.dev, stat.ino, stat.birthtimeNs].join(":") };
  };
  const activeRoot = await inspectRoot(active, true);
  const archivedRoot = await inspectRoot(archived, false);
  return { codexHome, activeRoot, archivedRoot };
}

function sameUnarchiveRoots(confirmed: OfficialUnarchiveRoots, current: OfficialUnarchiveRoots): boolean {
  return confirmed.codexHome === current.codexHome &&
    confirmed.archivedRoot.configuredPath === current.archivedRoot.configuredPath &&
    confirmed.activeRoot.configuredPath === current.activeRoot.configuredPath &&
    confirmed.archivedRoot.stamp === current.archivedRoot.stamp &&
    (confirmed.activeRoot.stamp === null || confirmed.activeRoot.stamp === current.activeRoot.stamp);
}

export async function restoreArchivedSessionToActive(
  session: SessionSummary,
  historyService: HistoryService,
  config: CodexHistoryViewerConfig,
  options: RestoreArchivedSessionOptions = {},
): Promise<RestoreArchivedSessionResult> {
  let sent = false;
  try {
    const assertCurrent = () => {
      if (!vscode.workspace.isTrusted || (options.isCurrent && !options.isCurrent())) {
        throw new Error("The Codex history selection changed.");
      }
    };
    assertCurrent();
    if (options.isSelectionCurrent && !options.isSelectionCurrent()) throw new Error("The archive selection changed.");
    const source = await captureOfficialUnarchiveSource(session, config);
    const confirmed = options.confirmedSource ?? source;
    if (!sameUnarchiveRoots(confirmed, source) || confirmed.sourceStamp !== source.sourceStamp) {
      throw new Error("The selected Codex archive file changed.");
    }
    const threadId = session.meta.id!;
    const { codexHome, activeRoot } = source;
    const existingActive = historyService.getIndex().byIdentityKey.get(session.identityKey);
    if (existingActive?.storage.archiveState === "active") {
      const file = await resolveVerifiedCodexRollout(existingActive.fsPath);
      const activePath = file && existingActive.source === "codex" && await verifyUnarchiveRollout(file, activeRoot, threadId);
      if (!activePath) {
        throw new Error("The active Codex history could not be verified.");
      }
      assertCurrent();
      return {
        kind: "alreadyActive", archivedFsPath: session.fsPath, activeFsPath: activePath,
        summary: existingActive, provider: "existingActive",
      };
    }
    const executable = options.executable === undefined ? await captureOfficialUnarchiveExecutable() : options.executable;
    if (!executable) {
      throw new Error("The official Codex executable is unavailable.");
    }
    const executablePath = executable.fsPath;
    const assertExecutable = async (): Promise<void> => {
      const currentExecutable = await captureOfficialUnarchiveExecutable();
      if (!currentExecutable || normalizeFsPathKey(currentExecutable.fsPath) !== normalizeFsPathKey(executablePath) ||
          currentExecutable.stamp !== executable.stamp) {
        throw new Error("The official Codex executable changed.");
      }
    };
    await assertExecutable();
    assertCurrent();
    const response = await sendOfficialThreadRequest({
      executablePath, codexHome, method: "thread/unarchive", requestParams: { threadId },
      extensionVersion: options.extensionVersion ?? "unknown", timeoutMs: OFFICIAL_RESTORE_TIMEOUT_MS,
      strictCodexHome: true, onRequestSent: () => { sent = true; },
      parseResult: result => parseOfficialUnarchiveResponse(result, threadId),
      beforeRequest: {
        method: "thread/read", requestParams: { threadId, includeTurns: false },
        async verify(result) {
          await verifyOfficialCodexThread(codexHome, session, result);
          const current = await captureOfficialUnarchiveSource(session, config);
          if (!sameUnarchiveRoots(source, current) || current.sourceStamp !== source.sourceStamp) {
            throw new Error("The selected Codex archive file changed.");
          }
          await assertExecutable();
          assertCurrent();
          if (options.isSelectionCurrent && !options.isSelectionCurrent()) throw new Error("The archive selection changed.");
        },
      },
    });
    const restoredFile = await resolveVerifiedCodexRollout(response.path);
    const activePath = restoredFile && sameUnarchiveRoots(source, await verifyUnarchiveRoots(config)) &&
      await verifyUnarchiveRollout(restoredFile, activeRoot, threadId);
    if (!activePath || await resolveVerifiedCodexRollout(session.fsPath) !== undefined) {
      throw new Error("The new Codex history location could not be verified.");
    }
    const summary = await buildSessionSummary({
      sessionsRoot: config.sessionsRoot,
      sourceRoot: activeRoot.configuredPath,
      storage: { rootKind: "codexSessions", archiveState: "active", rootPath: activeRoot.configuredPath },
      fsPath: activePath, previewMaxMessages: config.previewMaxMessages, timeZone: resolveDateTimeSettings().timeZone,
    });
    if (summary?.identityKey !== session.identityKey || summary.meta.id !== threadId) {
      throw new Error("The active Codex history is not the selected session.");
    }
    assertCurrent();
    return {
      kind: "restored", archivedFsPath: session.fsPath, activeFsPath: summary.fsPath,
      summary, provider: "official",
    };
  } catch {
    throw new OfficialUnarchiveError(sent);
  }
}

export async function archiveSessionToArchived(
  session: SessionSummary,
  config: CodexHistoryViewerConfig,
  options: ArchiveSessionOptions = {},
): Promise<ArchiveSessionResult> {
  if (session.source !== "codex") {
    throw new Error("Only Codex sessions can be archived.");
  }
  if (session.storage.archiveState === "archived") {
    return {
      kind: "alreadyArchived",
      activeFsPath: session.fsPath,
      archivedFsPath: session.fsPath,
      summary: session,
      provider: "existingArchived",
      undoable: false,
    };
  }
  if (!config.enableCodexArchivedSessions) {
    throw new Error("Codex archived sessions are not enabled.");
  }

  const result = await tryArchiveSessionViaOfficialProvider(session, config, options);
  if (!result) throw new Error("Official Codex archive provider is not available.");
  return result;
}

async function tryArchiveSessionViaOfficialProvider(
  session: SessionSummary,
  config: CodexHistoryViewerConfig,
  options: ArchiveSessionOptions,
): Promise<ArchiveSessionResult | null> {
  const threadId = resolveOfficialThreadId(session);
  if (!threadId) {
    options.logger?.debug(
      formatDebugFields("archiveSession.official.skip", {
        reason: "missingThreadId",
        file: safeDebugBasename(session.fsPath),
      }),
    );
    return null;
  }

  const codexHome = resolveCodexHomeForConfiguredRoots(config);
  if (!codexHome) {
    options.logger?.debug(
      formatDebugFields("archiveSession.official.skip", {
        reason: "unsupportedRoots",
        file: safeDebugBasename(session.fsPath),
      }),
    );
    return null;
  }

  const executablePath = await resolveOfficialCodexExecutablePath();
  if (!executablePath) {
    options.logger?.debug(
      formatDebugFields("archiveSession.official.skip", {
        reason: "missingExecutable",
        file: safeDebugBasename(session.fsPath),
      }),
    );
    return null;
  }

  try {
    await sendOfficialArchiveRequest({
      executablePath,
      codexHome,
      threadId,
      extensionVersion: options.extensionVersion ?? "unknown",
      timeoutMs: OFFICIAL_ARCHIVE_TIMEOUT_MS,
    });
    const summary = await resolveOfficialArchivedSummary(session, config);
    if (!summary) {
      const activeStillExists = await pathExists(session.fsPath);
      if (activeStillExists) throw new Error("Official provider did not expose the archived session path.");
      throw new Error("Official provider archived the thread, but the archived session path could not be resolved.");
    }

    options.logger?.debug(
      formatDebugFields("archiveSession.official.ok", {
        file: safeDebugBasename(session.fsPath),
      }),
    );
    return {
      kind: "archived",
      activeFsPath: session.fsPath,
      archivedFsPath: summary.fsPath,
      summary,
      provider: "official",
      undoable: false,
    };
  } catch (err) {
    options.logger?.debug(
      formatDebugFields("archiveSession.official.failed", {
        reason: sanitizeDebugError(err),
        file: safeDebugBasename(session.fsPath),
      }),
    );
    throw err;
  }
}

function resolveOfficialThreadId(session: SessionSummary): string | null {
  const threadId = typeof session.meta.id === "string" ? session.meta.id.trim() : "";
  if (!threadId || threadId.length > 256) return null;
  if (/[\r\n\t]/.test(threadId)) return null;
  return threadId;
}

function resolveCodexHomeForConfiguredRoots(config: CodexHistoryViewerConfig): string | null {
  const sessionsRoot = path.resolve(config.sessionsRoot);
  const archivedRoot = path.resolve(config.codexArchivedSessionsRoot);
  if (path.basename(sessionsRoot).toLowerCase() !== "sessions") return null;
  if (path.basename(archivedRoot).toLowerCase() !== "archived_sessions") return null;

  const sessionsParent = path.dirname(sessionsRoot);
  const archivedParent = path.dirname(archivedRoot);
  if (normalizeCacheKey(sessionsParent) !== normalizeCacheKey(archivedParent)) return null;
  return sessionsParent;
}

async function resolveOfficialCodexExecutablePath(absoluteOverrideOnly = false): Promise<string | null> {
  const configuredCliPath = (vscode.workspace.getConfiguration("chatgpt").get<string>("cliExecutable") ?? "").trim();
  if (configuredCliPath && (!absoluteOverrideOnly || path.isAbsolute(configuredCliPath)) &&
      await isReadableFile(configuredCliPath)) return configuredCliPath;

  return resolveBundledCodexExecutablePath();
}

async function resolveBundledCodexExecutablePath(): Promise<string | null> {
  const extension = vscode.extensions.getExtension(OPENAI_CODEX_EXTENSION_ID);
  if (!extension) return null;

  for (const candidate of getBundledCodexExecutableCandidates(extension.extensionPath)) {
    if (await isReadableFile(candidate)) return candidate;
  }
  return findAnyBundledCodexExecutable(extension.extensionPath);
}

function getBundledCodexExecutableCandidates(extensionPath: string): string[] {
  const executableName = process.platform === "win32" ? "codex.exe" : "codex";
  const arch = process.arch === "arm64" ? "aarch64" : "x86_64";
  const platformNames =
    process.platform === "win32"
      ? [`windows-${arch}`, "windows-x86_64"]
      : process.platform === "darwin"
        ? [`macos-${arch}`, `darwin-${arch}`, "macos-aarch64", "macos-x86_64", "darwin-aarch64", "darwin-x86_64"]
        : [`linux-${arch}`, "linux-x86_64"];
  return platformNames.map((platformName) => path.join(extensionPath, "bin", platformName, executableName));
}

async function findAnyBundledCodexExecutable(extensionPath: string): Promise<string | null> {
  const binRoot = path.join(extensionPath, "bin");
  let entries: Dirent[];
  try {
    entries = await fsp.readdir(binRoot, { withFileTypes: true });
  } catch {
    return null;
  }

  const executableName = process.platform === "win32" ? "codex.exe" : "codex";
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(binRoot, entry.name, executableName);
    if (await isReadableFile(candidate)) return candidate;
  }
  return null;
}

async function isReadableFile(fsPath: string): Promise<boolean> {
  try {
    const stat = await fsp.stat(fsPath);
    return stat.isFile();
  } catch {
    return false;
  }
}

async function sendOfficialArchiveRequest(params: {
  executablePath: string;
  codexHome: string;
  threadId: string;
  extensionVersion: string;
  timeoutMs: number;
}): Promise<void> {
  await sendOfficialThreadRequest({
    ...params,
    method: "thread/archive",
    requestParams: { threadId: params.threadId },
    parseResult: parseOfficialArchiveResponse,
  });
}

export interface OfficialCodexDescendant {
  readonly id: string;
  readonly fsPath: string;
  readonly parentThreadId: string;
}

export interface OfficialCodexDeleteProvider {
  readonly codexHome: string;
  readonly signature: string;
  verify(session: SessionSummary): Promise<string | undefined>;
  descendants(id: string): Promise<readonly OfficialCodexDescendant[]>;
  delete(session: SessionSummary, checkCurrent: (parentThreadId: string | undefined) => Promise<void>,
    onDeleted: (id: string) => void, onRequestSent?: () => void): Promise<void>;
}

export async function openOfficialCodexDeleteProvider(
  config: CodexHistoryViewerConfig,
  extensionVersion: string,
): Promise<OfficialCodexDeleteProvider> {
  const configuredHome = resolveCodexHomeForConfiguredRoots(config);
  const extension = vscode.extensions.getExtension(OPENAI_CODEX_EXTENSION_ID);
  const bundledPath = await resolveBundledCodexExecutablePath();
  if (!configuredHome || !extension || !bundledPath) throw new Error("Official Codex deletion is unavailable.");
  const [codexHome, extensionDir, executablePath] = await Promise.all(
    [configuredHome, extension.extensionPath, bundledPath].map(item => fsp.realpath(item)),
  ) as [string, string, string];
  if (!isPathInsideRoot(executablePath, path.join(extensionDir, "bin"))) {
    throw new Error("The Codex executable is outside the official extension.");
  }
  const executableStamp = await readRegularFileStamp(executablePath);
  const request = { executablePath, codexHome, extensionVersion, strictCodexHome: true };
  const readParams = (session: SessionSummary) => ({ threadId: session.meta.id, includeTurns: false });


  return {
    codexHome,
    signature: JSON.stringify([codexHome, executablePath, executableStamp]),
    async verify(session) {
      if (await readRegularFileStamp(executablePath) !== executableStamp) throw new Error("The Codex executable changed.");
      const result = await sendOfficialThreadRequest({
        ...request, method: "thread/read", requestParams: readParams(session), parseResult: result => result, timeoutMs: 15_000,
      });
      return verifyOfficialCodexThread(codexHome, session, result);
    },
    async descendants(id) {
      const descendants: OfficialCodexDescendant[] = [];
      const seenIds = new Set<string>();
      for (const archived of [false, true]) {
        const seenCursors = new Set<string>();
        let cursor: string | null = null;
        do {
          if (await readRegularFileStamp(executablePath) !== executableStamp) throw new Error("The Codex executable changed.");
          const page: unknown = await sendOfficialThreadRequest({
            ...request, method: "thread/list", timeoutMs: 15_000, parseResult: result => result,
            requestParams: {
              ancestorThreadId: id, archived, cursor, limit: 100,
              sourceKinds: ["cli", "vscode", "exec", "appServer", "subAgent", "subAgentReview", "subAgentCompact", "subAgentThreadSpawn", "subAgentOther", "unknown"],
            },
          });
          if (!isRecord(page) || !Array.isArray(page.data) ||
              !(page.nextCursor === null || (typeof page.nextCursor === "string" && page.nextCursor.length <= 4096))) {
            throw new Error("The official Codex descendants could not be verified.");
          }
          const root = path.join(codexHome, archived ? "archived_sessions" : "sessions");
          for (const thread of page.data as unknown[]) {
            if (!isRecord(thread) || !isOfficialDeletionThreadId(thread.id) ||
                thread.id === id || seenIds.has(thread.id) || thread.ephemeral !== false ||
                !isOfficialDeletionThreadId(thread.parentThreadId) ||
                typeof thread.path !== "string" || !path.isAbsolute(thread.path)) {
              throw new Error("An official Codex descendant could not be verified.");
            }
            const actual = await fsp.realpath(thread.path);
            if (normalizeFsPathKey(actual) !== normalizeFsPathKey(thread.path) || !isPathInsideRoot(actual, root) ||
                normalizeFsPathKey(actual) === normalizeFsPathKey(root) || !(await fsp.stat(actual)).isFile()) {
              throw new Error("An official Codex descendant resolved outside its history directory.");
            }
            seenIds.add(thread.id);
            descendants.push({ id: thread.id, fsPath: actual, parentThreadId: thread.parentThreadId });
          }
          cursor = page.nextCursor;
          if (cursor !== null) {
            if (!cursor || seenCursors.has(cursor) || seenCursors.size >= 100) {
              throw new Error("The official Codex descendant listing did not finish.");
            }
            seenCursors.add(cursor);
          }
        } while (cursor !== null);
      }
      return descendants;
    },
    async delete(session, checkCurrent, onDeleted, onRequestSent) {
      if (await readRegularFileStamp(executablePath) !== executableStamp) throw new Error("The Codex executable changed.");
      await sendOfficialThreadRequest({
        ...request, method: "thread/delete", requestParams: { threadId: session.meta.id }, timeoutMs: 60_000,
        beforeRequest: {
          method: "thread/read", requestParams: readParams(session),
          verify: async result => checkCurrent(await verifyOfficialCodexThread(codexHome, session, result)),
        },
        onRequestSent,
        onNotification: message => {
          if (message.method === "thread/deleted" && isRecord(message.params) && typeof message.params.threadId === "string") {
            onDeleted(message.params.threadId);
          }
        },
        parseResult: result => {
          if (!isRecord(result) || Object.keys(result).length !== 0) throw new Error("The Codex deletion response is invalid.");
        },
      });
    },
  };
}

async function verifyOfficialCodexThread(codexHome: string, session: SessionSummary, result: unknown): Promise<string | undefined> {
  const thread = isRecord(result) && isRecord(result.thread) ? result.thread : undefined;
  if (!thread || thread.id !== session.meta.id || thread.ephemeral !== false ||
      typeof thread.path !== "string" || !path.isAbsolute(thread.path) ||
      (thread.parentThreadId != null && !isOfficialDeletionThreadId(thread.parentThreadId))) {
    throw new Error("The official Codex thread could not be verified.");
  }
  const rootName = session.storage.archiveState === "archived" ? "archived_sessions" : "sessions";
  const [actual, selected, configuredRoot, expectedRoot] = await Promise.all([
    fsp.realpath(thread.path), fsp.realpath(session.fsPath), fsp.realpath(session.storage.rootPath),
    fsp.realpath(path.join(codexHome, rootName)),
  ]);
  if (normalizeFsPathKey(actual) !== normalizeFsPathKey(selected) ||
      normalizeFsPathKey(configuredRoot) !== normalizeFsPathKey(expectedRoot) ||
      normalizeFsPathKey(expectedRoot) !== normalizeFsPathKey(path.join(codexHome, rootName)) ||
      !isPathInsideRoot(selected, expectedRoot) || !(await fsp.stat(selected)).isFile()) {
    throw new Error("The official Codex thread resolved to a different file.");
  }
  return typeof thread.parentThreadId === "string" ? thread.parentThreadId : undefined;
}

async function sendOfficialThreadRequest<T>(params: {
  executablePath: string;
  codexHome: string;
  method: string;
  requestParams: Record<string, unknown>;
  parseResult: (result: unknown) => T;
  extensionVersion: string;
  timeoutMs: number;
  strictCodexHome?: boolean;
  beforeRequest?: { method: string; requestParams: Record<string, unknown>; verify: (result: unknown) => Promise<void> };
  onRequestSent?: () => void;
  onNotification?: (message: Record<string, unknown>) => void;
}): Promise<T> {
  const child = spawn(params.executablePath, ["app-server", "--listen", "stdio://"], {
    cwd: params.codexHome,
    env: {
      ...process.env,
      CODEX_HOME: params.codexHome,
      NO_COLOR: "1",
    },
    windowsHide: true,
  });

  return new Promise<T>((resolve, reject) => {
    const initializeId = 1;
    const requestId = 2;
    const preflightId = 3;
    let settled = false;
    let initialized = false;
    let validating = false;
    let requested = false;
    let requestSent = false;
    let stdoutBuffer = "";
    let stderrTail = "";

    const timer = setTimeout(() => {
      finish({ error: new Error("Official Codex provider timed out.") });
    }, params.timeoutMs);

    const finish = (result: { response?: T; error?: Error }): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.stdin.end();
      } catch {
        // Closing stdin is best-effort once the request has completed.
      }
      try {
        child.kill();
      } catch {
        // The process may have already exited.
      }
      if (result.error) reject(result.error);
      else resolve(result.response as T);
    };

    const fail = (message: string): void => {
      if (params.strictCodexHome) {
        finish({ error: new Error("The official Codex request could not be verified.") });
        return;
      }
      const stderr = stderrTail.trim();
      finish({ error: new Error(stderr ? `${message}: ${stderr}` : message) });
    };

    const confirmRequestSent = (): void => {
      if (settled || requestSent) return;
      requestSent = true;
      params.onRequestSent?.();
    };

    const send = (message: Record<string, unknown>, confirmWrite = false): void => {
      if (settled) return;
      try {
        child.stdin.write(`${JSON.stringify(message)}\n`, "utf8", error => {
          if (error) fail("Official Codex stdin failed.");
          else if (confirmWrite) confirmRequestSent();
        });
      } catch {
        fail("Official Codex stdin failed.");
      }
    };

    const sendRequest = (): void => {
      if (settled) return;
      requested = true;
      send({ id: requestId, method: params.method, params: params.requestParams }, true);
    };

    const handleMessage = (message: unknown): void => {
      if (settled || !isRecord(message)) return;

      if (typeof message.method === "string") {
        if (typeof message.id !== "undefined") {
          // The server can use the same ID for one of its own requests.
          send({ id: message.id, error: { code: -32601, message: "Unsupported request." } });
        } else if (requested) {
          params.onNotification?.(message);
        }
        return;
      }
      if (Object.hasOwn(message, "result") === Object.hasOwn(message, "error")) return;

      if (message.id === initializeId) {
        if (initialized) return;
        const error = formatJsonRpcError(message.error);
        if (error) {
          fail(`Official Codex initialize failed: ${error}`);
          return;
        }

        const codexHome = isRecord(message.result) ? message.result.codexHome : undefined;
        if ((params.strictCodexHome && (typeof codexHome !== "string" || !path.isAbsolute(codexHome))) ||
            (typeof codexHome === "string" &&
              normalizeFsPathKey(path.resolve(codexHome)) !== normalizeFsPathKey(path.resolve(params.codexHome)))) {
          fail("Official Codex provider resolved a different CODEX_HOME");
          return;
        }

        initialized = true;
        if (params.strictCodexHome) send({ method: "initialized" });
        if (params.beforeRequest) {
          send({ id: preflightId, method: params.beforeRequest.method, params: params.beforeRequest.requestParams });
        } else {
          sendRequest();
        }
        return;
      }

      if (initialized && message.id === preflightId && params.beforeRequest && !validating) {
        validating = true;
        if (message.error) {
          fail("Official Codex preflight failed.");
          return;
        }
        void params.beforeRequest.verify(message.result).then(sendRequest, () => fail("Official Codex preflight failed."));
        return;
      }

      if (requested && message.id === requestId) {
        // The matching response can arrive before the write callback runs.
        confirmRequestSent();
        const error = formatJsonRpcError(message.error);
        if (error) {
          fail(`Official Codex ${params.method} failed: ${error}`);
          return;
        }
        const response = params.parseResult(message.result);
        finish({ response });
      }
    };

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdoutBuffer += chunk;
      if (params.strictCodexHome && stdoutBuffer.length > 1024 * 1024) {
        fail("Official Codex output exceeded the size limit.");
        return;
      }
      let lineEnd = stdoutBuffer.indexOf("\n");
      while (lineEnd >= 0) {
        const line = stdoutBuffer.slice(0, lineEnd).trim();
        stdoutBuffer = stdoutBuffer.slice(lineEnd + 1);
        if (line.startsWith("{")) {
          let parsed: unknown;
          try {
            parsed = JSON.parse(line);
          } catch (err) {
            fail(`Official Codex returned invalid JSON: ${sanitizeDebugError(err)}`);
            return;
          }
          try {
            handleMessage(parsed);
          } catch (err) {
            fail(`Official Codex response handling failed: ${sanitizeDebugError(err)}`);
          }
        }
        lineEnd = stdoutBuffer.indexOf("\n");
      }
    });

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderrTail = `${stderrTail}${chunk}`.slice(-2000);
    });

    child.once("error", (err) => {
      finish({ error: err instanceof Error ? err : new Error(String(err)) });
    });
    child.stdin.on("error", () => fail("Official Codex stdin failed."));
    // A process can exit before its final response has been drained from stdout.
    child.once("close", (code, signal) => {
      if (settled) return;
      fail(`Official Codex provider exited before completing the request (${signal ?? code ?? "unknown"})`);
    });

    send({
      id: initializeId,
      method: "initialize",
      params: {
        clientInfo: {
          name: "codex-history-viewer",
          title: "Codex History Viewer",
          version: params.extensionVersion,
        },
        capabilities: {
          experimentalApi: true,
          requestAttestation: false,
        },
      },
    });
  });
}

function parseOfficialUnarchiveResponse(result: unknown, expectedThreadId: string): { path: string } {
  const thread = isRecord(result) && isRecord(result.thread) ? result.thread : undefined;
  if (thread?.id !== expectedThreadId || thread.ephemeral !== false || typeof thread.path !== "string") {
    throw new Error("The official Codex response did not identify the restored history.");
  }
  return { path: thread.path };
}

async function resolveVerifiedCodexRollout(file: string): Promise<string | undefined> {
  if (!path.isAbsolute(file) || !isSessionFile(file)) throw new Error("Invalid Codex rollout path.");
  const plain = uncompressedSessionPath(file);
  let physical: string | undefined;
  for (const candidate of [plain, `${plain}.zst`]) {
    try {
      const stat = await fsp.lstat(candidate);
      if (!stat.isFile() || physical) throw new Error("Ambiguous Codex rollout representations.");
      physical = candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return physical;
}

async function verifyUnarchiveRollout(file: string, root: OfficialUnarchiveRoot, threadId: string): Promise<string | undefined> {
  const inputRoot = isPathInsideRoot(file, root.configuredPath) ? root.configuredPath : root.physicalPath;
  if (!isPathInsideRoot(file, inputRoot)) return undefined;
  const relative = path.relative(inputRoot, file);
  const configuredFile = path.join(root.configuredPath, relative);
  const expected = normalizeFsPathKey(path.join(root.physicalPath, relative));
  // Resolve only the home alias; indirection below either history root must not change the relative location.
  const canonicalFile = await fsp.realpath(file);
  if (normalizeFsPathKey(canonicalFile) !== expected ||
      (file !== configuredFile && normalizeFsPathKey(await fsp.realpath(configuredFile)) !== expected) ||
      (await readCodexDeletionSessionMeta(canonicalFile)).id !== threadId) {
    return undefined;
  }
  return configuredFile;
}

function parseOfficialArchiveResponse(result: unknown): void {
  if (!isRecord(result)) {
    throw new Error("Official Codex archive response was invalid.");
  }
}

function formatJsonRpcError(error: unknown): string | null {
  if (!isRecord(error)) return null;
  const message = typeof error.message === "string" ? error.message.trim() : "";
  const code = typeof error.code === "number" ? String(error.code) : "";
  return [code, message].filter(Boolean).join(" ") || "unknown";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

async function resolveOfficialArchivedSummary(
  session: SessionSummary,
  config: CodexHistoryViewerConfig,
): Promise<SessionSummary | null> {
  const dateTime = resolveDateTimeSettings();
  const expected = await getExpectedArchivedPaths(session, config, dateTime.timeZone);
  for (const candidate of expected) {
    const summary = await buildArchivedSummaryFromPath(session, config, candidate, dateTime.timeZone);
    if (summary) return summary;
  }

  return findArchivedSummaryByIdentity(session, config, dateTime.timeZone);
}

async function getExpectedArchivedPaths(
  session: SessionSummary,
  config: CodexHistoryViewerConfig,
  timeZone: string,
): Promise<string[]> {
  const results: string[] = [];
  const seen = new Set<string>();
  const add = (candidate: string): void => {
    const key = normalizeCacheKey(candidate);
    if (seen.has(key)) return;
    seen.add(key);
    results.push(candidate);
  };

  const relFromActive = path.relative(path.resolve(config.sessionsRoot), path.resolve(session.fsPath));
  if (relFromActive && !relFromActive.startsWith("..") && !path.isAbsolute(relFromActive)) {
    add(path.join(config.codexArchivedSessionsRoot, relFromActive));
  }

  const ymd = await resolveSessionCreationYmd(session, timeZone);
  add(
    path.join(
      config.codexArchivedSessionsRoot,
      String(ymd.year),
      pad2(ymd.month),
      pad2(ymd.day),
      path.basename(session.fsPath),
    ),
  );
  return results;
}

async function findArchivedSummaryByIdentity(
  session: SessionSummary,
  config: CodexHistoryViewerConfig,
  timeZone: string,
): Promise<SessionSummary | null> {
  const files = await findSessionFiles({
    codexRoot: config.sessionsRoot,
    codexArchivedRoot: config.codexArchivedSessionsRoot,
    claudeRoot: config.claudeSessionsRoot,
    includeCodex: false,
    includeCodexArchived: true,
    includeCodexCompressed: config.enableCodexCompressedSessions === true,
    includeClaude: false,
  });

  const basename = path.basename(session.fsPath);
  const threadId = typeof session.meta.id === "string" ? session.meta.id : "";
  files.sort(
    (a, b) =>
      scoreCandidateSessionPath(b.fsPath, basename, threadId) -
      scoreCandidateSessionPath(a.fsPath, basename, threadId),
  );

  for (const file of files) {
    const summary = await buildArchivedSummaryFromPath(session, config, file.fsPath, timeZone);
    if (summary) return summary;
  }
  return null;
}

function scoreCandidateSessionPath(fsPath: string, basename: string, threadId: string): number {
  let score = 0;
  if (path.basename(fsPath) === basename) score += 2;
  if (threadId && fsPath.includes(threadId)) score += 1;
  return score;
}

async function buildArchivedSummaryFromPath(
  session: SessionSummary,
  config: CodexHistoryViewerConfig,
  fsPath: string,
  timeZone: string,
): Promise<SessionSummary | null> {
  if (!isPathInsideRoot(fsPath, config.codexArchivedSessionsRoot)) return null;
  const physicalPath = await resolveSessionFilePath(fsPath);
  if (!physicalPath) return null;
  fsPath = physicalPath;
  const summary = await buildSessionSummary({
    sessionsRoot: config.sessionsRoot,
    sourceRoot: config.codexArchivedSessionsRoot,
    storage: {
      rootKind: "codexArchivedSessions",
      archiveState: "archived",
      rootPath: config.codexArchivedSessionsRoot,
    },
    fsPath,
    previewMaxMessages: config.previewMaxMessages,
    timeZone,
  });
  if (!summary) return null;
  if (summary.identityKey === session.identityKey) return summary;
  if (session.meta.id && summary.meta.id === session.meta.id) return summary;
  return null;
}

function isPathInsideRoot(fsPath: string, rootPath: string): boolean {
  const root = normalizeCacheKey(path.resolve(rootPath));
  const target = normalizeCacheKey(path.resolve(fsPath));
  if (target === root) return true;
  const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  return target.startsWith(rootWithSep);
}

async function resolveSessionCreationYmd(
  session: SessionSummary,
  timeZone: string,
): Promise<{ year: number; month: number; day: number }> {
  const startedMs = Date.parse(session.startedAtIso ?? session.meta.timestampIso ?? "");
  if (Number.isFinite(startedMs)) return toYmdInTimeZone(new Date(startedMs), timeZone);
  if (session.inferredYmd) return session.inferredYmd;
  try {
    const stat = await vscode.workspace.fs.stat(vscode.Uri.file(session.fsPath));
    return toYmdInTimeZone(new Date(stat.mtime), timeZone);
  } catch {
    return toYmdInTimeZone(new Date(), timeZone);
  }
}
