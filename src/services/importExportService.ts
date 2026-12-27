import * as path from "node:path";
import * as fs from "node:fs/promises";
import * as vscode from "vscode";
import { isReadOnlyNativeSession } from "../sessions/sessionMutationPolicy";
import type { SessionRootKind, SessionSource, SessionSummary } from "../sessions/sessionTypes";
import { resolveDateTimeSettings } from "../utils/dateTimeSettings";
import { renderTranscript } from "../transcript/transcriptRenderer";
import { buildTranscriptDocumentFileName } from "../transcript/transcriptDocumentName";
import { buildAntigravityChatModel, type AntigravityChatProjection } from "../antigravity/antigravityChatModel";
import { ANTIGRAVITY_UUID } from "../antigravity/antigravityTypes";
import { t } from "../i18n";
import { collectCodexHistoryDependencies, resolveCodexLogicalHistoryPlan } from "../sessions/codexHistoryBase";
import { tryReadSessionMeta } from "../sessions/sessionSummary";
import { normalizeCacheKey, normalizeFsPathKey } from "../utils/fsUtils";

export interface ExportSessionsResult {
  destinationDir: string;
  exported: number;
  skipped: number;
  failed: number;
  metadataStatus: "none" | "included" | "failed";
}

interface ExportManifestBase {
  generatedAtIso: string;
  roots: {
    codexSessionsRoot: string;
    claudeSessionsRoot: string;
  };
  files: ExportManifestFileEntryV1[];
}

interface ExportManifestV1 extends ExportManifestBase {
  version: 1;
}

interface ExportManifestV2 extends ExportManifestBase {
  version: 2;
  metadata: {
    relativePath: string;
    format: "codex-history-viewer.session-metadata";
    version: 1;
  };
}

type ExportManifest = ExportManifestV1 | ExportManifestV2;

interface ExportManifestFileEntryV1 {
  source: SessionSource;
  rootKind?: SessionRootKind;
  originalPath: string;
  relativePathFromSourceRoot: string;
  exportedRelativePath: string;
  sessionId?: string;
}

const EXPORT_MANIFEST_JSON = "manifest.json";
const EXPORT_MANIFEST_TEXT = "manifest.txt";
const EXPORT_METADATA_JSON = "session-metadata.json";
const MAX_EXPORT_METADATA_BYTES = 32 * 1024 * 1024;
const MAX_EXPORT_MANIFEST_BYTES = 16 * 1024 * 1024;
const EXPORT_SOURCES: ReadonlySet<SessionSource> = new Set(["codex", "claude", "antigravity"]);
const SESSION_FILE_ID = /^[A-Za-z0-9_-]{1,128}$/u;
const WINDOWS_DEVICE_FILE_ID = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/iu;

type ExportSelectionCheck = (session: SessionSummary) => boolean;
type ScopedExportSelection = { readonly sessions: readonly SessionSummary[]; readonly inventory: readonly SessionSummary[] };

export async function exportSessions(params: {
  sessions: readonly SessionSummary[];
  sessionInventory?: readonly SessionSummary[];
  resolveSessionsAfterDestination?: () => ScopedExportSelection;
  codexSessionsRoot: string;
  claudeSessionsRoot: string;
  createMetadata?: (exportedSessions: readonly SessionSummary[]) => unknown;
  isCurrent?: ExportSelectionCheck;
}): Promise<ExportSessionsResult | null> {
  const { sessions, codexSessionsRoot, claudeSessionsRoot, isCurrent } = params;
  if (sessions.length === 0) return null;
  const originalSessions = sessions.filter(session => session.source !== "antigravity");
  if (originalSessions.some(session => !EXPORT_SOURCES.has(session.source) || isReadOnlyNativeSession(session))) {
    void vscode.window.showErrorMessage(t("app.antigravityReadOnlyOperation"));
    return null;
  }
  const hasCurrentAntigravity = () => sessions.every(session => session.source !== "antigravity" || isCurrent?.(session) === true);
  if (!hasCurrentAntigravity()) {
    void vscode.window.showWarningMessage(t("export.selectionChanged"));
    return null;
  }
  const dependencies = !params.resolveSessionsAfterDestination && originalSessions.length && params.sessionInventory
    ? await collectCodexHistoryDependencies(originalSessions, params.sessionInventory)
    : [];

  if (!hasCurrentAntigravity()) {
    void vscode.window.showWarningMessage(t("export.selectionChanged"));
    return null;
  }
  const picked = await vscode.window.showOpenDialog({
    canSelectMany: false,
    canSelectFolders: true,
    canSelectFiles: false,
    openLabel: t("export.dialog.destination"),
  });
  if (!picked || picked.length === 0) return null;
  const scoped = params.resolveSessionsAfterDestination?.();
  if (scoped?.sessions.length === 0) {
    void vscode.window.showWarningMessage(t("export.selectionChanged"));
    return null;
  }
  const verified = scoped ? await resolveScopedOriginalData(scoped) : undefined;
  const selected = verified?.sessions ?? [...sessions, ...dependencies];
  let skippedDependencies = scoped ? scoped.sessions.length - selected.length : 0;
  const sessionsToExport = dedupeSessionsByCacheKey(selected);
  if (sessionsToExport.length === 0) {
    if (skippedDependencies) void vscode.window.showWarningMessage(t("export.originalData.dependenciesUnavailable", skippedDependencies));
    return null;
  }
  const onlyAntigravity = sessionsToExport.every(session => session.source === "antigravity");
  const baseDir = picked[0]!.fsPath;
  const destinationDir = onlyAntigravity
    ? await fs.mkdtemp(path.join(baseDir, `codex-history-jsonl-${buildDateStamp()}-`))
    : await createDatedExportDirectory(baseDir, "codex-history-export");
  const antigravityDirectory = path.join(destinationDir, "antigravity");

  let exported = 0;
  let skipped = scoped ? sessions.length - scoped.sessions.length + skippedDependencies : 0;
  let failed = 0;

  const manifestLines: string[] = [];
  const manifestFiles: ExportManifestFileEntryV1[] = [];
  const exportedSessions: SessionSummary[] = [];
  const copiedCodex = new Map<string, SessionSummary>();
  let codexStagingDir: string | undefined;

  for (const session of sessionsToExport) {
    const required = verified?.dependencies.get(session.cacheKey) ?? [];
    if (required.some(key => !copiedCodex.has(key))) {
      skipped += 1;
      skippedDependencies += 1;
      continue;
    }
    try {
      if (session.source === "antigravity") {
        if (!isCurrent) throw new Error("The Antigravity export scope is unavailable.");
        await exportAntigravityConversation(session, antigravityDirectory, isCurrent);
        exported += 1;
        continue;
      }
      if (isReadOnlyNativeSession(session)) throw new Error(t("app.antigravityReadOnlyOperation"));
      const relativeFromSource = buildRelativePathForSession(session, { codexSessionsRoot, claudeSessionsRoot });
      const preferredRelative = path.join(session.source, relativeFromSource);
      const targetPath = await ensureUniquePath(path.join(destinationDir, preferredRelative));
      await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(targetPath)));
      if (verified && session.source === "codex") {
        codexStagingDir ??= await fs.mkdtemp(path.join(destinationDir, ".codex-original-"));
        const copy = await copyScopedCodexOriginal(session, targetPath, codexStagingDir, required.map(key => copiedCodex.get(key)!));
        copiedCodex.set(session.cacheKey, copy);
      } else {
        await vscode.workspace.fs.copy(vscode.Uri.file(session.fsPath), vscode.Uri.file(targetPath), { overwrite: false });
      }
      exported += 1;
      exportedSessions.push(session);

      const exportedRelativePath = toForwardSlash(path.relative(destinationDir, targetPath));
      manifestFiles.push({
        source: session.source,
        rootKind: session.storage.rootKind,
        originalPath: session.fsPath,
        relativePathFromSourceRoot: toForwardSlash(relativeFromSource),
        exportedRelativePath,
        sessionId: normalizeSessionId(session.meta?.id) || undefined,
      });
      manifestLines.push(`${session.fsPath} -> ${targetPath}`);
    } catch {
      failed += 1;
    }
  }

  if (codexStagingDir) {
    try { await fs.rmdir(codexStagingDir); }
    catch { skipped += 1; }
  }
  if (skippedDependencies) void vscode.window.showWarningMessage(t("export.originalData.dependenciesUnavailable", skippedDependencies));

  // Antigravity transcripts have no original history files to list in a manifest.
  if (onlyAntigravity) return { destinationDir, exported, skipped, failed, metadataStatus: "none" };

  let metadataWritten = false;
  if (params.createMetadata && exportedSessions.length > 0) {
    try {
      const metadataText = `${JSON.stringify(params.createMetadata(exportedSessions), null, 2)}\n`;
      if (Buffer.byteLength(metadataText, "utf8") > MAX_EXPORT_METADATA_BYTES) throw new Error("Metadata sidecar is too large.");
      await fs.writeFile(path.join(destinationDir, EXPORT_METADATA_JSON), metadataText, { encoding: "utf8" });
      metadataWritten = true;
    } catch {
      metadataWritten = false;
    }
  }

  const manifestBase: ExportManifestBase = {
    generatedAtIso: new Date().toISOString(),
    roots: { codexSessionsRoot, claudeSessionsRoot },
    files: manifestFiles,
  };
  const manifestJson: ExportManifest = metadataWritten
    ? {
        ...manifestBase,
        version: 2,
        metadata: {
          relativePath: EXPORT_METADATA_JSON,
          format: "codex-history-viewer.session-metadata",
          version: 1,
        },
      }
    : { ...manifestBase, version: 1 };

  let manifestJsonWritten = false;
  try {
    const manifestText = JSON.stringify(manifestJson, null, 2);
    if (Buffer.byteLength(manifestText, "utf8") > MAX_EXPORT_MANIFEST_BYTES) {
      throw new Error("Export manifest is too large.");
    }
    await fs.writeFile(path.join(destinationDir, EXPORT_MANIFEST_JSON), manifestText, {
      encoding: "utf8",
    });
    manifestJsonWritten = true;
    await fs.writeFile(path.join(destinationDir, EXPORT_MANIFEST_TEXT), manifestLines.join("\n"), { encoding: "utf8" });
  } catch {
    skipped += 1;
  }

  return {
    destinationDir,
    exported,
    skipped,
    failed,
    metadataStatus: params.createMetadata && exportedSessions.length > 0
      ? metadataWritten && manifestJsonWritten ? "included" : "failed"
      : "none",
  };
}

async function readScopedCodexOriginal(session: SessionSummary, fsPath: string, inventory: readonly SessionSummary[]) {
  if (!(await fs.lstat(fsPath)).isFile()) throw new Error("The selected Codex history is not a regular file.");
  const meta = await tryReadSessionMeta(fsPath);
  if (meta?.id !== session.meta.id || (meta?.id !== undefined && meta.historySource !== "codex")) {
    throw new Error("The selected Codex history could not be identified.");
  }
  const plan = await resolveCodexLogicalHistoryPlan(fsPath, inventory, { exactLeafPath: true, verifyLeafHeader: "allowLegacy" });
  if (!plan.complete) throw new Error("The selected Codex history dependencies could not be verified.");
  return { meta: meta ?? {}, dependencies: plan.segments.filter(segment => !segment.isLeaf) };
}

async function copyScopedCodexOriginal(
  session: SessionSummary, targetPath: string, stagingDir: string, copiedParents: readonly SessionSummary[],
): Promise<SessionSummary> {
  const stagedPath = path.join(stagingDir, path.basename(session.fsPath));
  try {
    if (!(await fs.lstat(session.fsPath)).isFile()) throw new Error("The selected Codex history is not a regular file.");
    await vscode.workspace.fs.copy(vscode.Uri.file(session.fsPath), vscode.Uri.file(stagedPath), { overwrite: false });
    const copy = await readScopedCodexOriginal(session, stagedPath, copiedParents);
    if (copy.dependencies.length !== copiedParents.length ||
        copy.dependencies.some((segment, index) => segment.cacheKey !== copiedParents[index]?.cacheKey)) {
      throw new Error("The copied Codex history dependencies changed.");
    }
    await vscode.workspace.fs.rename(vscode.Uri.file(stagedPath), vscode.Uri.file(targetPath), { overwrite: false });
    return { ...session, fsPath: targetPath, cacheKey: normalizeCacheKey(targetPath), meta: copy.meta };
  } catch (error) {
    try { await fs.unlink(stagedPath); }
    catch (cleanupError) {
      if ((cleanupError as NodeJS.ErrnoException).code !== "ENOENT") throw cleanupError;
    }
    throw error;
  }
}

async function resolveScopedOriginalData({ sessions, inventory }: ScopedExportSelection) {
  const selected = new Map(sessions.map(session => [session.cacheKey, session]));
  const excluded = new Set<string>();
  const dependents = new Map<string, Set<string>>();
  const dependencies = new Map<string, string[]>();
  for (const session of sessions) {
    if (session.source !== "codex") continue;
    try {
      const { dependencies: parentSegments } = await readScopedCodexOriginal(session, session.fsPath, inventory);
      const requiredKeys: string[] = [];
      for (const segment of parentSegments) {
        const dependency = selected.get(segment.cacheKey);
        if (!dependency || normalizeFsPathKey(dependency.fsPath) !== normalizeFsPathKey(segment.fsPath)) {
          excluded.add(session.cacheKey);
          break;
        }
        const followers = dependents.get(segment.cacheKey) ?? new Set<string>();
        followers.add(session.cacheKey);
        dependents.set(segment.cacheKey, followers);
        requiredKeys.push(segment.cacheKey);
      }
      dependencies.set(session.cacheKey, requiredKeys);
    } catch {
      excluded.add(session.cacheKey);
    }
  }
  // Iterating the set also visits exclusions caused by an unexportable dependency.
  for (const key of excluded) for (const dependent of dependents.get(key) ?? []) excluded.add(dependent);
  const ordered: SessionSummary[] = [];
  const visited = new Set<string>();
  const enqueue = (session: SessionSummary): void => {
    if (visited.has(session.cacheKey) || excluded.has(session.cacheKey)) return;
    visited.add(session.cacheKey);
    for (const key of dependencies.get(session.cacheKey) ?? []) enqueue(selected.get(key)!);
    ordered.push(session);
  };
  sessions.forEach(enqueue);
  return { sessions: ordered, dependencies };
}

export async function exportMaskedTranscripts(params: {
  sessions: readonly SessionSummary[];
  sessionInventory?: readonly SessionSummary[];
  resolveSessionsAfterDestination?: () => ScopedExportSelection;
  isCurrent?: ExportSelectionCheck;
}): Promise<ExportSessionsResult | null> {
  const { sessions, isCurrent } = params;
  if (sessions.length === 0) return null;
  if (isCurrent && sessions.some(session => !isCurrent(session))) {
    void vscode.window.showWarningMessage(t("export.selectionChanged"));
    return null;
  }

  const picked = await vscode.window.showOpenDialog({
    canSelectMany: false,
    canSelectFolders: true,
    canSelectFiles: false,
    openLabel: t("export.dialog.sanitizedDestination"),
  });
  if (!picked || picked.length === 0) return null;
  const scoped = params.resolveSessionsAfterDestination?.();
  const selected = scoped?.sessions ?? sessions;
  if (!selected.length) {
    void vscode.window.showWarningMessage(t("export.selectionChanged"));
    return null;
  }
  const destinationDir = await createDatedExportDirectory(picked[0]!.fsPath, "codex-history-sanitized");

  let exported = 0;
  let failed = 0;

  const { timeZone } = resolveDateTimeSettings();
  for (const s of selected) {
    try {
      if (!EXPORT_SOURCES.has(s.source)) throw new Error("Unsupported Markdown export source.");
      assertExportSelectionCurrent(s, isCurrent);
      const rendered = await renderTranscript(s.fsPath, {
        claudeSessionsRoot: s.source === "claude" ? s.storage.rootPath : undefined,
        timeZone,
        locationLabel: s.storage.archiveState === "archived" ? t("session.location.archived") : t("session.location.active"),
        sessionInventory: scoped?.inventory ?? params.sessionInventory,
      });
      assertExportSelectionCurrent(s, isCurrent);
      const masked = sanitizeText(rendered.content);
      const id = s.meta.claudeAgent?.agentId ?? s.meta.id;
      const fileName = typeof id === "string" && SESSION_FILE_ID.test(id) && !WINDOWS_DEVICE_FILE_ID.test(id)
        ? `${id}.md`
        : buildTranscriptDocumentFileName(path.parse(s.fsPath).name);
      const directory = path.join(destinationDir, s.source);
      await fs.mkdir(directory, { recursive: true });
      await writeUniqueExportFile(directory, fileName, async handle => {
        assertExportSelectionCurrent(s, isCurrent);
        await handle.writeFile(masked, "utf8");
        assertExportSelectionCurrent(s, isCurrent);
      });
      exported += 1;
    } catch {
      failed += 1;
    }
  }

  return { destinationDir, exported, skipped: sessions.length - selected.length, failed, metadataStatus: "none" };
}

function sanitizeText(input: string): string {
  let out = String(input ?? "");

  out = out.replace(/\b(sk-[a-zA-Z0-9]{16,})\b/g, "<TOKEN>");
  out = out.replace(/\b(ghp_[a-zA-Z0-9]{20,})\b/g, "<TOKEN>");
  out = out.replace(/\b(AIza[0-9A-Za-z\-_]{20,})\b/g, "<TOKEN>");
  out = out.replace(/\b(xox[baprs]-[0-9A-Za-z-]{10,})\b/g, "<TOKEN>");
  out = out.replace(/\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, "<EMAIL>");
  out = out.replace(/(\b(?:password|passwd|token|secret|api[_-]?key)\b\s*[:=]\s*)([^\s`"']+)/gi, "$1<REDACTED>");
  out = out.replace(/\b([A-Za-z]:\\(?:[^\\\r\n\t:*?"<>|]+\\)*[^\\\r\n\t:*?"<>|]*)/g, "<PATH>");
  out = out.replace(/(^|[\s(])\/(?:[^\s)]+\/)*[^\s)]+/gm, (m) => {
    const prefix = m.startsWith("/") ? "" : m[0]!;
    const body = prefix ? m.slice(1) : m;
    if (/^\/\//.test(body) || /^\/https?:/i.test(body)) return m;
    return `${prefix}<PATH>`;
  });

  return maskExplicitLocalPaths(out);
}

const ANGLED_TEXT = /<[^<>]*>/gu;
const HORIZONTAL_SPACE = /[\t\p{Zs}]/u;
const QUOTED_LOCAL_PATH = /(^|[\t\p{Zs}])(["'])((?:[A-Za-z]:\/|\/)(?!\/)[^"'`<>\u0000-\u001f\u007f]+)\2/gu;
const FORWARD_SLASH_PATH = /(^|[\t\p{Zs}])([A-Za-z]:\/(?!\/)[\p{L}\p{M}\p{N}._~%+\/\\-]+)/gu;
const FORWARD_SLASH_PATH_END = /[\t\p{Zs}:,;!?、。：；！？]/u;
const PATH_CLOSING_BRACKET = /[)\]}）］｝」』】]/u;

function maskExplicitLocalPaths(markdown: string): string {
  return markdown.replace(/[^\r\n\u2028\u2029]+/gu, (line: string) => {
    // The space can belong to a Markdown destination rather than separate two tokens.
    for (const [angle] of line.matchAll(ANGLED_TEXT)) {
      if (HORIZONTAL_SPACE.test(angle)) return line;
    }
    const quoted = line.replace(QUOTED_LOCAL_PATH, (match: string, prefix: string, quote: string, localPath: string) => {
      const unix = localPath.startsWith("/");
      if (unix) {
        if (/[\\{}$^,]/u.test(localPath) || localPath.endsWith("/")) return match;
      } else if (localPath.endsWith("\\")) {
        return match;
      }
      if (!/[^\s/\\]/u.test(localPath.slice(unix ? 1 : 3))) return match;
      return `${prefix}${quote}<PATH>${quote}`;
    });
    return quoted.replace(FORWARD_SLASH_PATH, (match: string, prefix: string, localPath: string, offset: number, source: string) => {
      const next = source[offset + match.length];
      if (next !== undefined && !FORWARD_SLASH_PATH_END.test(next)) {
        const following = source[offset + match.length + 1];
        const closesPath = PATH_CLOSING_BRACKET.test(next)
          && (following === undefined || following === "." || FORWARD_SLASH_PATH_END.test(following));
        if (!closesPath) return match;
      }
      let end = localPath.length;
      while (localPath[end - 1] === ".") end--;
      if (!/[^/\\]/u.test(localPath.slice(3, end))) return match;
      return `${prefix}<PATH>${localPath.slice(end)}`;
    });
  });
}

export function* createAntigravityConversationJsonl(projection: Pick<AntigravityChatProjection, "model" | "issues">, title: string): Generator<string> {
  yield JSON.stringify({
    type: "session", format: "codex-history-viewer.transcript", version: 1, source: "antigravity",
    title, issues: projection.issues,
  }) + "\n";
  for (const item of projection.model.items) {
    if (item.type !== "message" || (item.role !== "assistant" && item.role !== "user")) continue;
    yield JSON.stringify({
      type: "message", role: item.role, text: item.text,
      messageIndex: item.messageIndex, timestamp: item.timestampIso,
    }) + "\n";
  }
}

async function exportAntigravityConversation(
  session: SessionSummary,
  directory: string,
  isCurrent: ExportSelectionCheck,
): Promise<void> {
  assertExportSelectionCurrent(session, isCurrent);
  const projection = await buildAntigravityChatModel(session.fsPath);
  assertExportSelectionCurrent(session, isCurrent);
  const id = projection.model.meta.id;
  if (!id || !ANTIGRAVITY_UUID.test(id) || id !== session.meta.id) {
    throw new Error("The Antigravity export conversation does not match the selected session.");
  }

  await fs.mkdir(directory, { recursive: true });
  await writeUniqueExportFile(directory, `${id}.jsonl`, async handle => {
    assertExportSelectionCurrent(session, isCurrent);
    let chunk = "";
    for (const line of createAntigravityConversationJsonl(projection, session.displayTitle)) {
      chunk += line;
      if (chunk.length < 64 * 1024) continue;
      await handle.writeFile(chunk, "utf8");
      chunk = "";
    }
    if (chunk) await handle.writeFile(chunk, "utf8");
    assertExportSelectionCurrent(session, isCurrent);
  });
}

function assertExportSelectionCurrent(session: SessionSummary, isCurrent?: ExportSelectionCheck): void {
  if (isCurrent && !isCurrent(session)) throw new Error("The export selection changed.");
}

async function writeUniqueExportFile(
  directory: string,
  fileName: string,
  write: (handle: fs.FileHandle) => Promise<void>,
): Promise<void> {
  const { name, ext } = path.parse(fileName);
  for (let index = 0; ; index++) {
    const output = path.join(directory, index === 0 ? fileName : `${name}-${index}${ext}`);
    let handle: fs.FileHandle;
    try {
      handle = await fs.open(output, "wx");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
      throw error;
    }
    try {
      try {
        await write(handle);
      } finally {
        await handle.close();
      }
    } catch (error) {
      await fs.unlink(output);
      throw error;
    }
    return;
  }
}

async function createDatedExportDirectory(baseDir: string, prefix: string): Promise<string> {
  const directory = path.join(baseDir, `${prefix}-${buildDateStamp()}`);
  try {
    await fs.mkdir(directory);
    return directory;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    return fs.mkdtemp(`${directory}-`);
  }
}

function dedupeSessionsByCacheKey(sessions: readonly SessionSummary[]): SessionSummary[] {
  const result: SessionSummary[] = [];
  const seen = new Set<string>();
  for (const session of sessions) {
    if (seen.has(session.cacheKey)) continue;
    seen.add(session.cacheKey);
    result.push(session);
  }
  return result;
}

function buildRelativePathForSession(
  session: SessionSummary,
  roots: { codexSessionsRoot: string; claudeSessionsRoot: string },
): string {
  const storageRelative = safeRelativePath(session.storage.rootPath, session.fsPath);
  if (storageRelative) return storageRelative;
  const configuredRoot = session.source === "claude" ? roots.claudeSessionsRoot : roots.codexSessionsRoot;
  return safeRelativePath(configuredRoot, session.fsPath) ?? path.basename(session.fsPath);
}

function safeRelativePath(rootPath: string, fsPath: string): string | null {
  const rel = path.relative(rootPath, fsPath);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return rel;
}

async function ensureUniquePath(candidatePath: string): Promise<string> {
  const extension = candidatePath.toLowerCase().endsWith(".jsonl.zst") ? ".jsonl.zst" : path.extname(candidatePath);
  let out = candidatePath;
  let i = 1;
  while (await exists(out)) {
    out = `${candidatePath.slice(0, candidatePath.length - extension.length)}-${i}${extension}`;
    i += 1;
  }
  return out;
}

async function exists(fsPath: string): Promise<boolean> {
  try {
    await fs.stat(fsPath);
    return true;
  } catch {
    return false;
  }
}

function normalizeSessionId(value: unknown): string {
  return String(value ?? "").trim();
}

function buildDateStamp(): string {
  const d = new Date();
  const yyyy = `${d.getFullYear()}`;
  const mm = `${d.getMonth() + 1}`.padStart(2, "0");
  const dd = `${d.getDate()}`.padStart(2, "0");
  const hh = `${d.getHours()}`.padStart(2, "0");
  const mi = `${d.getMinutes()}`.padStart(2, "0");
  const ss = `${d.getSeconds()}`.padStart(2, "0");
  return `${yyyy}${mm}${dd}-${hh}${mi}${ss}`;
}

function toForwardSlash(p: string): string {
  return String(p ?? "").replace(/\\/g, "/");
}
