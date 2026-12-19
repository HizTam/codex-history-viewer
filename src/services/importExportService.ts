import * as path from "node:path";
import * as fs from "node:fs/promises";
import * as vscode from "vscode";
import { isReadOnlyNativeSession } from "../sessions/sessionMutationPolicy";
import type { SessionRootKind, SessionSource, SessionSummary } from "../sessions/sessionTypes";
import { resolveDateTimeSettings } from "../utils/dateTimeSettings";
import { renderTranscript } from "../transcript/transcriptRenderer";
import { t } from "../i18n";
import { collectCodexHistoryDependencies } from "../sessions/codexHistoryBase";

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

export async function exportSessions(params: {
  sessions: readonly SessionSummary[];
  sessionInventory?: readonly SessionSummary[];
  codexSessionsRoot: string;
  claudeSessionsRoot: string;
  createMetadata?: (exportedSessions: readonly SessionSummary[]) => unknown;
}): Promise<ExportSessionsResult | null> {
  const { sessions, codexSessionsRoot, claudeSessionsRoot } = params;
  if (sessions.length === 0) return null;
  if (sessions.some(isReadOnlyNativeSession)) { void vscode.window.showErrorMessage(t("app.antigravityReadOnlyOperation")); return null; }
  const dependencies = params.sessionInventory
    ? await collectCodexHistoryDependencies(sessions, params.sessionInventory)
    : [];
  const sessionsToExport = dedupeSessionsByCacheKey([...sessions, ...dependencies]);

  const picked = await vscode.window.showOpenDialog({
    canSelectMany: false,
    canSelectFolders: true,
    canSelectFiles: false,
    openLabel: t("export.dialog.destination"),
  });
  if (!picked || picked.length === 0) return null;
  const baseDir = picked[0]!.fsPath;

  const stamp = buildDateStamp();
  const destinationDir = path.join(baseDir, `codex-history-export-${stamp}`);
  await vscode.workspace.fs.createDirectory(vscode.Uri.file(destinationDir));

  let exported = 0;
  let skipped = 0;
  let failed = 0;

  const manifestLines: string[] = [];
  const manifestFiles: ExportManifestFileEntryV1[] = [];
  const exportedSessions: SessionSummary[] = [];

  for (const session of sessionsToExport) {
    if (isReadOnlyNativeSession(session)) throw new Error(t("app.antigravityReadOnlyOperation"));
    const relativeFromSource = buildRelativePathForSession(session, {
      codexSessionsRoot,
      claudeSessionsRoot,
    });
    const preferredRelative = path.join(session.source, relativeFromSource);
    const targetPath = await ensureUniquePath(path.join(destinationDir, preferredRelative));

    try {
      await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(targetPath)));
      await vscode.workspace.fs.copy(vscode.Uri.file(session.fsPath), vscode.Uri.file(targetPath), { overwrite: false });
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

export async function exportMaskedTranscripts(params: {
  sessions: readonly SessionSummary[];
  sessionInventory?: readonly SessionSummary[];
}): Promise<ExportSessionsResult | null> {
  const { sessions } = params;
  if (sessions.length === 0) return null;

  const picked = await vscode.window.showOpenDialog({
    canSelectMany: false,
    canSelectFolders: true,
    canSelectFiles: false,
    openLabel: t("export.dialog.sanitizedDestination"),
  });
  if (!picked || picked.length === 0) return null;
  const baseDir = picked[0]!.fsPath;

  const stamp = buildDateStamp();
  const destinationDir = path.join(baseDir, `codex-history-sanitized-${stamp}`);
  await vscode.workspace.fs.createDirectory(vscode.Uri.file(destinationDir));

  let exported = 0;
  let skipped = 0;
  let failed = 0;

  const { timeZone } = resolveDateTimeSettings();
  for (const s of sessions) {
    const fileBase = path.parse(s.fsPath).name;
    const outPath = await ensureUniquePath(path.join(destinationDir, `${fileBase}.md`));
    try {
      const rendered = await renderTranscript(s.fsPath, {
        claudeSessionsRoot: s.source === "claude" ? s.storage.rootPath : undefined,
        timeZone,
        locationLabel: s.storage.archiveState === "archived" ? t("session.location.archived") : t("session.location.active"),
        sessionInventory: params.sessionInventory,
      });
      const masked = sanitizeText(rendered.content);
      await fs.writeFile(outPath, masked, { encoding: "utf8" });
      exported += 1;
    } catch {
      failed += 1;
    }
  }

  return { destinationDir, exported, skipped, failed, metadataStatus: "none" };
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

  return out;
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
  const parsed = path.parse(candidatePath);
  let out = candidatePath;
  let i = 1;
  while (await exists(out)) {
    out = path.join(parsed.dir, `${parsed.name}-${i}${parsed.ext}`);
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
