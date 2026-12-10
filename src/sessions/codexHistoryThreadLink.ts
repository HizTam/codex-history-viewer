import * as path from "node:path";
import { constants, type BigIntStats } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import type { CodexHistoryViewerConfig } from "../settings";
import { normalizeCacheKey, normalizeFsPathKey } from "../utils/fsUtils";
import { isCompressedSessionFile, isSessionFile, withSessionFileOpener, type SessionFileOpener } from "../utils/sessionFileReader";
import { normalizeCodexHistoryId } from "./codexHistoryBase";
import { areCodexRolloutRevisionsRelated, findSessionHistorySource, resolveCodexRolloutMainline } from "./codexRolloutRevisions";
import { tryReadSessionMeta } from "./sessionSummary";
import { isSourceInventoryComplete } from "./sourceInventory";
import type { HistoryIndex, SessionSummary } from "./sessionTypes";

export const CODEX_TRANSCRIPT_THREAD_COMMAND = "codexHistoryViewer.internal.openTranscriptThread";
const THREAD_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

export interface CodexThreadNavigationAccess {
  readonly target: SessionSummary;
  readonly threadId: string;
  readonly openFile: SessionFileOpener;
  readonly isCurrent: () => boolean;
  readonly verify: () => Promise<boolean>;
}

export function parseCodexThreadLink(value: unknown): string | undefined {
  const prefix = "codex://threads/";
  if (typeof value !== "string" || value.length !== prefix.length + 36 || !value.toLowerCase().startsWith(prefix)) return undefined;
  const thread = value.slice(prefix.length);
  return THREAD_ID.test(thread) ? thread.toLowerCase() : undefined;
}

export function isAllowedCodexThreadSource(index: HistoryIndex, config: CodexHistoryViewerConfig, session: SessionSummary): boolean {
  if (!config.enableCodexSource || !isSourceInventoryComplete(index.sourceInventoryStates, "codex", config) || session.source !== "codex") return false;
  const archived = session.storage.rootKind === "codexArchivedSessions" && session.storage.archiveState === "archived";
  const active = session.storage.rootKind === "codexSessions" && session.storage.archiveState === "active";
  if (!active && !(archived && config.enableCodexArchivedSessions)) return false;
  const root = normalizeFsPathKey(session.storage.rootPath);
  const configuredRoot = archived ? config.codexArchivedSessionsRoot : config.sessionsRoot;
  if (!configuredRoot || root !== normalizeFsPathKey(configuredRoot) || !index.sourceInventoryStates.codex.allowedRoots.some(value => normalizeFsPathKey(value) === root)) return false;
  const relative = path.relative(root, normalizeFsPathKey(session.fsPath));
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export function resolveCodexHistoryThread(index: HistoryIndex, config: CodexHistoryViewerConfig, id: string): SessionSummary | undefined {
  const inventory = index.historySources;
  if (!inventory || !THREAD_ID.test(id) || !isSourceInventoryComplete(index.sourceInventoryStates, "codex", config)) return undefined;
  let target: SessionSummary | undefined;
  for (const source of inventory) {
    if (source.source !== "codex" || typeof source.meta.id !== "string" || source.meta.id.toLowerCase() !== id ||
      !isAllowedCodexThreadSource(index, config, source)) continue;
    const representative = resolveCodexRolloutMainline(index, source.cacheKey);
    if (!representative || !isAllowedCodexThreadSource(index, config, representative) ||
      !areCodexRolloutRevisionsRelated(source, representative, inventory) || target && target.cacheKey !== representative.cacheKey) return undefined;
    target = representative;
  }
  return target;
}

export function prepareCodexThreadNavigation(
  displayed: { fsPath: string; sessionId?: string; openFile?: SessionFileOpener },
  threadId: string,
  getIndex: () => HistoryIndex,
  getConfig: () => CodexHistoryViewerConfig,
): CodexThreadNavigationAccess | undefined {
  const displayedId = normalizeCodexHistoryId(displayed.sessionId);
  if (!displayedId) return undefined;
  const resolve = () => {
    const index = getIndex(), config = getConfig();
    const source = findSessionHistorySource(index, normalizeCacheKey(displayed.fsPath));
    if (!source || normalizeFsPathKey(source.fsPath) !== normalizeFsPathKey(displayed.fsPath) ||
      normalizeCodexHistoryId(source.meta.id) !== displayedId || !isAllowedCodexThreadSource(index, config, source)) return;
    const target = resolveCodexHistoryThread(index, config, threadId);
    if (target) return { source, target };
  };
  const selected = resolve();
  if (!selected) return;
  const { source, target } = selected;
  const same = (left: SessionSummary, right: SessionSummary): boolean =>
    normalizeFsPathKey(left.fsPath) === normalizeFsPathKey(right.fsPath) && left.identityKey === right.identityKey;
  const isCurrent = (): boolean => {
    const current = resolve();
    return !!current && same(source, current.source) && same(target, current.target);
  };
  const openFile = createCodexThreadFileOpener(getIndex, getConfig);
  const verify = async (): Promise<boolean> => {
    if (!isCurrent()) return false;
    try {
      const [sourceMeta, targetMeta] = await Promise.all([
        withSessionFileOpener(displayed.openFile ?? openFile, () => tryReadSessionMeta(source.fsPath)),
        withSessionFileOpener(openFile, () => tryReadSessionMeta(target.fsPath)),
      ]);
      return sourceMeta?.historySource === "codex" && normalizeCodexHistoryId(sourceMeta.id) === displayedId &&
        targetMeta?.historySource === "codex" && normalizeCodexHistoryId(targetMeta.id) === threadId && isCurrent();
    } catch {
      return false;
    }
  };
  return { target, threadId, openFile, isCurrent, verify };
}

export function createCodexThreadFileOpener(getIndex: () => HistoryIndex, getConfig: () => CodexHistoryViewerConfig): SessionFileOpener {
  const roots = new Map<string, { path: string; identity: string }>();
  const files = new Map<string, string>();
  const allowedRoot = (fsPath: string): string | undefined => {
    const index = getIndex(), config = getConfig();
    const physicalKey = normalizeFsPathKey(fsPath);
    const indexed = findSessionHistorySource(index, normalizeCacheKey(fsPath));
    const session = indexed && normalizeFsPathKey(indexed.fsPath) === physicalKey
      ? indexed : index.historySources?.find(candidate => normalizeFsPathKey(candidate.fsPath) === physicalKey);
    return session && isAllowedCodexThreadSource(index, config, session) &&
      (!isCompressedSessionFile(fsPath) || config.enableCodexCompressedSessions === true) ? session.storage.rootPath : undefined;
  };

  return async fsPath => {
    const root = path.isAbsolute(fsPath) && isSessionFile(fsPath) ? allowedRoot(fsPath) : undefined;
    if (!root || !path.isAbsolute(root)) throw unverifiedThreadFile();
    const relative = path.relative(root, fsPath);
    if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw unverifiedThreadFile();
    const rootKey = normalizeFsPathKey(root), fileKey = normalizeFsPathKey(fsPath);
    const realRoot = await realpath(root);
    const rootBefore = await lstat(realRoot, { bigint: true });
    if (!rootBefore.isDirectory()) throw unverifiedThreadFile();
    const rootIdentity = fileIdentity(rootBefore), realRootKey = normalizeFsPathKey(realRoot);

    // A configured root may be an alias. Children must resolve to their exact paths within it.
    const physicalPath = path.join(realRoot, relative);
    const physicalKey = normalizeFsPathKey(physicalPath);
    const named = await lstat(physicalPath, { bigint: true });
    if (!named.isFile() || normalizeFsPathKey(await realpath(fsPath)) !== physicalKey) throw unverifiedThreadFile();
    const identity = fileIdentity(named);
    const handle = await open(physicalPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const opened = await handle.stat({ bigint: true });
      const [currentRoot, currentPath, currentRootStat, currentFile] = await Promise.all([
        realpath(root), realpath(fsPath), lstat(realRoot, { bigint: true }), lstat(physicalPath, { bigint: true }),
      ]);
      const knownRoot = roots.get(rootKey), knownFile = files.get(fileKey);
      if (!opened.isFile() || !currentFile.isFile() || fileIdentity(opened) !== identity || fileIdentity(currentFile) !== identity ||
          !currentRootStat.isDirectory() || fileIdentity(currentRootStat) !== rootIdentity || normalizeFsPathKey(currentRoot) !== realRootKey ||
          normalizeFsPathKey(currentPath) !== physicalKey || normalizeFsPathKey(allowedRoot(fsPath) ?? "") !== rootKey ||
          (knownRoot && (knownRoot.path !== realRootKey || knownRoot.identity !== rootIdentity)) ||
          (knownFile !== undefined && knownFile !== identity)) throw unverifiedThreadFile();
      roots.set(rootKey, { path: realRootKey, identity: rootIdentity });
      files.set(fileKey, identity);
      return handle;
    } catch (error) {
      await handle.close();
      throw error;
    }
  };
}

export async function verifyCodexThreadFiles(openFile: SessionFileOpener, ...paths: string[]): Promise<boolean> {
  try {
    await Promise.all(paths.map(async fsPath => (await openFile(fsPath)).close()));
    return true;
  } catch {
    return false;
  }
}

function fileIdentity(stat: BigIntStats): string {
  return `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`;
}

function unverifiedThreadFile(): Error {
  return new Error("The Codex history file could not be verified.");
}
