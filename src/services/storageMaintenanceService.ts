import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";
import { normalizeFsPathKey, readRegularFileStamp } from "../utils/fsUtils";
import {
  HISTORY_CACHE_FILE_NAME,
  HISTORY_CACHE_FILE_PATTERN,
  SEARCH_INDEX_FILE_NAME,
  SEARCH_INDEX_FILE_PATTERN,
  SEARCH_INDEX_TEMP_FILE_PATTERN,
  SESSION_ANALYSIS_INDEX_FILE_NAME,
  SESSION_ANALYSIS_INDEX_FILE_PATTERN,
  isLegacyVersionedCacheFile,
} from "../storage/cacheFiles";

const TRASH_DIR_NAMES = ["undo-delete", "deleted"] as const;
const ORPHANED_TEMP_JSON_MIN_AGE_MS = 60 * 60 * 1000;
const TEMP_JSON_FILE_PATTERN = /^.+\.tmp-[a-z0-9]+-[a-z0-9]*\.json$/i;

export interface StorageStats {
  globalStorageBytes: number;
  trashFileCount: number;
  trashBytes: number;
  handoffCount: number;
  handoffBytes: number;
}

interface LegacyStorageEntry {
  readonly file: string;
  readonly kind: "backup" | "cache";
  readonly stamp: string;
}

export interface LegacyStorageCleanupPlan {
  readonly entries: readonly LegacyStorageEntry[];
  readonly unverified: number;
}

// Collect total size, trash stats, and generated handoff stats under globalStorage.
export async function collectStorageStats(globalStorageUri: vscode.Uri): Promise<StorageStats> {
  const files = await listFilesRecursive(globalStorageUri);
  const rootFsPath = normalizeFsPath(globalStorageUri.fsPath);

  let globalStorageBytes = 0;
  let trashFileCount = 0;
  let trashBytes = 0;
  let handoffCount = 0;
  let handoffBytes = 0;

  for (const fileUri of files) {
    const fileSize = await readFileSize(globalStorageUri, fileUri);
    if (fileSize === null) continue;
    globalStorageBytes += fileSize;

    const topSegment = resolveTopLevelSegment(rootFsPath, normalizeFsPath(fileUri.fsPath));
    if (!topSegment) continue;
    if (topSegment === "undo-delete" || topSegment === "deleted") {
      trashFileCount += 1;
      trashBytes += fileSize;
      continue;
    }
    if (topSegment === "handoffs") {
      if (path.basename(fileUri.fsPath).toLowerCase() === "handoff.md") handoffCount += 1;
      handoffBytes += fileSize;
    }
  }

  return { globalStorageBytes, trashFileCount, trashBytes, handoffCount, handoffBytes };
}

export async function planLegacyStorageCleanup(
  globalStorageUri: vscode.Uri, now = Date.now(),
): Promise<LegacyStorageCleanupPlan> {
  const entries: LegacyStorageEntry[] = [];
  let unverified = 0;
  if (!isNativeStorageUri(globalStorageUri)) return { entries, unverified: 1 };
  const root = globalStorageUri.fsPath;
  const pending = [root];
  for (let index = 0; index < pending.length; index++) {
    const directory = pending[index]!;
    let children;
    try {
      if (directory !== root) await verifyStorageParents(root, directory);
      await directoryIdentity(directory);
      children = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (index !== 0 || (error as NodeJS.ErrnoException).code !== "ENOENT") unverified++;
      continue;
    }
    for (const child of children) {
      const file = path.join(directory, child.name);
      const inBackupDirectory = directory !== root;
      const isBackupDirectory = !inBackupDirectory && TRASH_DIR_NAMES.some(name => name === child.name);
      if (isBackupDirectory || (inBackupDirectory && child.isDirectory())) {
        if (child.isDirectory() && !child.isSymbolicLink()) pending.push(file);
        else unverified++;
        continue;
      }
      if (!inBackupDirectory && (!hasLegacyCacheName(child.name) || child.isDirectory())) continue;
      try {
        const entry = await observeLegacyEntry(root, file, now);
        if (entry) entries.push(entry);
      } catch {
        unverified++;
      }
    }
  }
  return { entries, unverified };
}

export async function cleanupLegacyStorage(globalStorageUri: vscode.Uri, confirmed: LegacyStorageCleanupPlan) {
  let removed = 0;
  let failed = confirmed.unverified;
  for (const entry of confirmed.entries) {
    try {
      const current = isNativeStorageUri(globalStorageUri) && await observeLegacyEntry(globalStorageUri.fsPath, entry.file, Date.now());
      if (!current || current.kind !== entry.kind || current.stamp !== entry.stamp) {
        failed++;
        continue;
      }
      await fs.unlink(current.file);
      removed++;
    } catch {
      failed++;
    }
  }
  return { removed, failed };
}

async function observeLegacyEntry(root: string, file: string, now: number): Promise<LegacyStorageEntry | undefined> {
  const relative = path.relative(root, file);
  const parts = relative.split(path.sep);
  if (path.isAbsolute(relative) || parts[0] === ".." || !parts[0]) return undefined;
  const kind = parts.length > 1 && TRASH_DIR_NAMES.some(name => name === parts[0]) ? "backup" :
    parts.length === 1 && hasLegacyCacheName(parts[0]) ? "cache" : undefined;
  if (!kind) return undefined;
  const parents = await verifyStorageParents(root, file);
  const stat = await fs.lstat(file);
  if (!stat.isFile()) throw new Error("The legacy data path is not a regular file.");
  if (kind === "cache" && !isVersionedLegacyFile(parts[0]) &&
      !(now - stat.mtimeMs >= ORPHANED_TEMP_JSON_MIN_AGE_MS)) return undefined;
  if (normalizeFsPathKey(await fs.realpath(file)) !== normalizeFsPathKey(file)) {
    throw new Error("The legacy data path is linked.");
  }
  return { file, kind, stamp: JSON.stringify([parents, await readRegularFileStamp(file)]) };
}

async function verifyStorageParents(root: string, file: string): Promise<string[]> {
  const relative = path.relative(root, file);
  const parts = relative.split(path.sep);
  if (!relative || path.isAbsolute(relative) || parts[0] === "..") {
    throw new Error("The path is outside extension storage.");
  }
  const parents = [await directoryIdentity(root)];
  for (let index = 1; index < parts.length; index++) {
    parents.push(await directoryIdentity(path.join(root, ...parts.slice(0, index))));
  }
  return parents;
}

async function directoryIdentity(directory: string): Promise<string> {
  const stat = await fs.lstat(directory, { bigint: true });
  if (!stat.isDirectory() || normalizeFsPathKey(await fs.realpath(directory)) !== normalizeFsPathKey(directory)) {
    throw new Error("The legacy storage directory is not canonical.");
  }
  return [stat.dev, stat.ino, stat.birthtimeNs].join(":");
}

function hasLegacyCacheName(name: string): boolean {
  return isVersionedLegacyFile(name) || TEMP_JSON_FILE_PATTERN.test(name) || SEARCH_INDEX_TEMP_FILE_PATTERN.test(name);
}

function isVersionedLegacyFile(name: string): boolean {
  return isLegacyVersionedCacheFile(name, HISTORY_CACHE_FILE_NAME, HISTORY_CACHE_FILE_PATTERN) ||
    isLegacyVersionedCacheFile(name, SEARCH_INDEX_FILE_NAME, SEARCH_INDEX_FILE_PATTERN) ||
    isLegacyVersionedCacheFile(name, SESSION_ANALYSIS_INDEX_FILE_NAME, SESSION_ANALYSIS_INDEX_FILE_PATTERN);
}

function isNativeStorageUri(uri: vscode.Uri): boolean {
  // Desktop VS Code may give extension storage a user-data URI backed by the local filesystem.
  if (!path.isAbsolute(uri.fsPath)) return false;
  if (uri.scheme === "file") return true;
  return uri.scheme === "vscode-userdata" && uri.authority === "" && !/^[\\/]{2}/u.test(uri.fsPath);
}

async function listFilesRecursive(rootUri: vscode.Uri): Promise<vscode.Uri[]> {
  const files: vscode.Uri[] = [];
  const stack: vscode.Uri[] = [rootUri];

  while (stack.length > 0) {
    const dir = stack.pop()!;
    let entries: [string, vscode.FileType][];
    try {
      if (isNativeStorageUri(dir)) {
        if (dir.fsPath !== rootUri.fsPath) await verifyStorageParents(rootUri.fsPath, dir.fsPath);
        await directoryIdentity(dir.fsPath);
      }
      entries = await vscode.workspace.fs.readDirectory(dir);
    } catch {
      continue;
    }

    for (const [name, type] of entries) {
      if ((type & vscode.FileType.SymbolicLink) !== 0) continue;
      const child = vscode.Uri.joinPath(dir, name);
      if ((type & vscode.FileType.Directory) !== 0) {
        stack.push(child);
      }
      if ((type & vscode.FileType.File) !== 0) {
        files.push(child);
      }
    }
  }

  return files;
}

async function readFileSize(rootUri: vscode.Uri, fileUri: vscode.Uri): Promise<number | null> {
  try {
    if (isNativeStorageUri(rootUri) && isNativeStorageUri(fileUri)) {
      await verifyStorageParents(rootUri.fsPath, fileUri.fsPath);
      const stat = await fs.lstat(fileUri.fsPath);
      return stat.isFile() ? stat.size : null;
    }
    const st = await vscode.workspace.fs.stat(fileUri);
    return st.size;
  } catch {
    return null;
  }
}

function resolveTopLevelSegment(rootFsPath: string, fileFsPath: string): string | null {
  const rel = path.relative(rootFsPath, fileFsPath);
  if (!rel) return null;
  const parts = rel.split(/[\\/]+/).filter((part) => part.length > 0);
  if (parts.length === 0) return null;
  return parts[0]!.toLowerCase();
}

function normalizeFsPath(fsPath: string): string {
  return path.normalize(String(fsPath ?? "").trim());
}
