import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { mapAssociatedProjectPath, type ProjectPathMapping } from "../services/projectPathMapper";
import { normalizeCacheKey, pathExists } from "./fsUtils";

export type LinkedFileTarget = {
  fsPath: string;
  line?: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
  relocatedFrom?: string;
};

type ParsedLocalFileLink = LinkedFileTarget & {
  kind: "absolute" | "relative";
};

export function tryParseLocalFileLink(rawHref: string): ParsedLocalFileLink | null {
  const href = String(rawHref || "").trim();
  if (!href || href.startsWith("command:")) return null;

  const fromVscodeCdn = parseFromVscodeResourceCdn(href);
  if (fromVscodeCdn) return fromVscodeCdn;

  const fromFileUri = parseFromFileUri(href);
  if (fromFileUri) return fromFileUri;

  return splitPathAndLocation(safeDecodeURIComponent(href));
}

export async function resolveLocalFileLinkTarget(
  rawFsPath: string,
  options?: {
    requestedLine?: number;
    requestedColumn?: number;
    baseDirs?: readonly string[];
    projectPathMappings?: readonly ProjectPathMapping[];
    claudeSessionFsPath?: string;
    allowMissing?: boolean;
    literalPath?: boolean;
    markdownHref?: boolean;
  },
): Promise<LinkedFileTarget | null> {
  const parsed = options?.literalPath ? parseLiteralLocalFilePath(rawFsPath)
    : options?.markdownHref ? tryParseLocalFileLink(rawFsPath) : splitPathAndLocation(rawFsPath);
  if (!parsed) return null;

  const requestedLine = sanitizePositiveInteger(options?.requestedLine);
  const requestedColumn = sanitizePositiveInteger(options?.requestedColumn);
  const location = { line: requestedLine ?? parsed.line, column: requestedColumn ?? parsed.column,
    ...(requestedLine === undefined && requestedColumn === undefined && parsed.endLine !== undefined
      ? { endLine: parsed.endLine, endColumn: parsed.endColumn } : {}) };
  const href = rawFsPath.trim();
  const fileUri = options?.markdownHref ? parseFileUriParts(href) : null;
  const rawPathLiteral = fileUri && !fileUri.hash ? fileUri.fsPath : options?.markdownHref ? safeDecodeURIComponent(href) : href;

  if (parsed.kind === "absolute") {
    const mappings = options?.projectPathMappings ?? [];
    // Check literal filenames in both locations before interpreting an ambiguous suffix.
    if (rawPathLiteral !== parsed.fsPath && isAbsolutePathLike(rawPathLiteral)) {
      if (await pathExists(rawPathLiteral)) {
        return { fsPath: rawPathLiteral, line: requestedLine, column: requestedColumn };
      }
      const relocatedLiteral = mapAssociatedProjectPath(rawPathLiteral, mappings);
      if (relocatedLiteral && await pathExists(relocatedLiteral.fsPath)) {
        return { fsPath: relocatedLiteral.fsPath, line: requestedLine, column: requestedColumn, relocatedFrom: rawPathLiteral };
      }
    }
    const relocated = mapAssociatedProjectPath(parsed.fsPath, mappings);
    if (relocated && (options?.allowMissing || await pathExists(relocated.fsPath))) {
      return {
        fsPath: relocated.fsPath,
        ...location,
        relocatedFrom: parsed.fsPath,
      };
    }
    // Fall back to the original path after relocation so relocate uses the current target first.
    if (await pathExists(parsed.fsPath)) {
      return {
        fsPath: parsed.fsPath,
        ...location,
      };
    }
    return {
      fsPath: parsed.fsPath,
      ...location,
    };
  }

  const baseDirs = collectLocalLinkBaseDirs(...(options?.baseDirs ?? []));
  // History navigation can refer to deleted files; use the authoritative first base only.
  if (options?.allowMissing && baseDirs[0]) {
    return { fsPath: path.resolve(baseDirs[0], parsed.fsPath), ...location };
  }
  for (const baseDir of baseDirs) {
    if (rawPathLiteral !== parsed.fsPath && !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//u.test(rawPathLiteral)) {
      const literal = path.resolve(baseDir, rawPathLiteral);
      if (await pathExists(literal)) return { fsPath: literal, line: requestedLine, column: requestedColumn };
    }
    const candidate = path.resolve(baseDir, parsed.fsPath);
    if (!(await pathExists(candidate))) continue;
    return {
      fsPath: candidate,
      ...location,
    };
  }

  const claudeTempCandidate = isStandardClaudeProjectSessionPath(options?.claudeSessionFsPath)
    ? await resolveClaudeTempRelativeLink(parsed.fsPath)
    : null;
  if (claudeTempCandidate) {
    return {
      fsPath: claudeTempCandidate,
      ...location,
    };
  }

  return null;
}

// Tool-provided filenames are literal paths, including extensionless names and #L fragments.
function parseLiteralLocalFilePath(value: string): ParsedLocalFileLink | null {
  const text = value.trim();
  if (!text || text.length > 4_096 || /[\u0000-\u001f\u007f\u2028\u2029]/u.test(text)) return null;
  if (isAbsolutePathLike(text)) return { fsPath: text, kind: "absolute" };
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/u.test(text)) return null;
  return { fsPath: text, kind: "relative" };
}

export async function openLinkedFileInEditor(target: LinkedFileTarget, isCurrent: () => boolean = () => true): Promise<boolean> {
  try {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(target.fsPath));
    if (!isCurrent()) return false;
    const opts: vscode.TextDocumentShowOptions = {
      preview: false,
      preserveFocus: false,
    };
    if (target.line !== undefined) {
      const pos = new vscode.Position(Math.max(0, target.line - 1), Math.max(0, (target.column ?? 1) - 1));
      const end = target.endLine === undefined ? pos
        : doc.validatePosition(new vscode.Position(target.endLine - 1, (target.endColumn ?? MAX_EDITOR_COLUMN) - 1));
      opts.selection = new vscode.Range(doc.validatePosition(pos), end);
    }
    await vscode.window.showTextDocument(doc, opts);
    return true;
  } catch {
    return false;
  }
}

export function collectLocalLinkBaseDirs(...baseDirs: Array<string | null | undefined>): string[] {
  const byKey = new Map<string, string>();
  for (const rawBaseDir of baseDirs) {
    const baseDir = String(rawBaseDir ?? "").trim();
    if (!baseDir) continue;
    const key = normalizeCacheKey(baseDir);
    if (!byKey.has(key)) byKey.set(key, baseDir);
  }
  return Array.from(byKey.values());
}

function parseFromVscodeResourceCdn(href: string): ParsedLocalFileLink | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.hostname !== "file+.vscode-resource.vscode-cdn.net") return null;

  let decodedPath = safeDecodeURIComponent(`${url.pathname || ""}${url.hash || ""}`);
  decodedPath = decodedPath.replace(/^\/+/, "");
  if (!decodedPath) return null;
  return splitPathAndLocation(decodedPath, { allowHashSuffix: !!url.hash });
}

function parseFromFileUri(href: string): ParsedLocalFileLink | null {
  const fileUri = parseFileUriParts(href);
  return fileUri ? splitPathAndLocation(fileUri.fsPath + fileUri.hash, { allowHashSuffix: !!fileUri.hash }) : null;
}

function parseFileUriParts(href: string): { fsPath: string; hash: string } | null {
  if (!href.toLowerCase().startsWith("file://")) return null;

  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }

  let decodedPath = safeDecodeURIComponent(url.pathname);
  if (/^\/[a-zA-Z]:\//.test(decodedPath)) decodedPath = decodedPath.slice(1);
  if (!decodedPath) return null;
  return { fsPath: decodedPath, hash: safeDecodeURIComponent(url.hash) };
}

function splitPathAndLocation(
  pathLike: string,
  options?: { allowHashSuffix?: boolean; allowColonSuffix?: boolean },
): ParsedLocalFileLink | null {
  const text = String(pathLike || "").trim();
  const hashTarget = options?.allowHashSuffix === false ? null : parseHashPathLocation(text);
  if (hashTarget) return hashTarget;

  const colonTarget = options?.allowColonSuffix === false ? null : parseColonPathLocation(text);
  if (colonTarget) return colonTarget;

  const kind = detectPathKind(text);
  return kind ? { fsPath: text, kind } : null;
}

function parseHashPathLocation(text: string): ParsedLocalFileLink | null {
  // Accept GitHub- and VS Code-style fragments such as `#L39`, `#L39C2`, and `#L39-L45`.
  const match = text.match(/^(.*?)#L(\d+)(?:C(\d+))?(?:-L?(\d+)(?:C(\d+))?)?$/i);
  if (!match) return null;
  return buildLinkedFileTarget(match[1], match[2], match[3], text, match[4], match[5]);
}

function parseColonPathLocation(text: string): ParsedLocalFileLink | null {
  const match = text.match(/^(.*?):(\d+)(?::(\d+)|-(\d+))?$/);
  if (!match) return null;
  return buildLinkedFileTarget(match[1], match[2], match[3], text, match[4]);
}

function buildLinkedFileTarget(
  fsPathLike: string,
  lineText: string | undefined,
  columnText: string | undefined,
  fallbackFsPath: string,
  endLineText?: string,
  endColumnText?: string,
): ParsedLocalFileLink | null {
  const fsPath = String(fsPathLike || "").trim();
  const kind = detectPathKind(fsPath);
  if (!kind) return null;

  const line = parseLocationNumber(lineText);
  const column = parseLocationNumber(columnText);
  if (line === undefined) return { fsPath: fallbackFsPath, kind };
  if (endLineText !== undefined) {
    const endLine = parseLocationNumber(endLineText), endColumn = parseLocationNumber(endColumnText);
    if (endLine === undefined || endLine < line || columnText !== undefined && column === undefined ||
      endColumnText !== undefined && endColumn === undefined || endLine === line && (endColumn ?? MAX_EDITOR_COLUMN) < (column ?? 1)) {
      return { fsPath: fallbackFsPath, kind };
    }
    return { fsPath, line, column, endLine, endColumn, kind };
  }

  return { fsPath, line, column, kind };
}

const MAX_EDITOR_COLUMN = 1_000_000_000;
function parseLocationNumber(text: string | undefined): number | undefined {
  const value = Number(text);
  return Number.isSafeInteger(value) && value >= 1 ? value : undefined;
}

export function linkedFileSelectionFragment(target: LinkedFileTarget): string {
  if (target.line === undefined) return "";
  const start = target.column === undefined ? `L${target.line}` : `L${target.line},${target.column}`;
  return target.endLine === undefined ? start : `${start}-L${target.endLine},${target.endColumn ?? MAX_EDITOR_COLUMN}`;
}

function detectPathKind(input: string): "absolute" | "relative" | null {
  const text = String(input || "").trim();
  if (!text || /[\u0000-\u001f\u007f\u2028\u2029]/u.test(text)) return null;
  if (isAbsolutePathLike(text)) return "absolute";
  return looksLikeRelativePath(text) ? "relative" : null;
}

function isAbsolutePathLike(input: string): boolean {
  const text = String(input || "").trim();
  if (!text) return false;
  if (/^[a-zA-Z]:[\\/]/.test(text)) return true;
  if (text.startsWith("\\\\")) return true;
  return text.startsWith("/");
}

function looksLikeRelativePath(input: string): boolean {
  const text = String(input || "").trim();
  if (!text) return false;
  if (isAbsolutePathLike(text)) return false;
  if (text.startsWith("#") || text.startsWith("?")) return false;
  if (text.startsWith("//")) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(text)) return false;
  if (text.startsWith("./") || text.startsWith("../") || text.startsWith(".\\") || text.startsWith("..\\")) return true;
  if (text.includes("/") || text.includes("\\")) return true;

  const body = text.replace(/[?#].*$/u, "");
  return /^[^\\/]+\.[^\s.\\/]+$/u.test(body);
}

function sanitizePositiveInteger(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 1 ? Math.floor(value) : undefined;
}

function safeDecodeURIComponent(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

async function resolveClaudeTempRelativeLink(relativePath: string): Promise<string | null> {
  if (process.platform !== "win32") return null;

  const segments = String(relativePath ?? "").split(/[\\/]+/u);
  let firstSuffixIndex = 0;
  while (segments[firstSuffixIndex] === "..") firstSuffixIndex += 1;
  if (firstSuffixIndex === 0 || firstSuffixIndex >= segments.length) return null;

  const suffix = segments.slice(firstSuffixIndex);
  if (suffix.some((segment) => !isSafeWindowsPathSegment(segment))) return null;

  const claudeTempRoot = path.resolve(os.tmpdir(), "claude");
  const driveRoot = path.parse(claudeTempRoot).root;
  if (!driveRoot) return null;

  const candidate = path.resolve(driveRoot, ...suffix);
  if (!isStrictPathDescendant(claudeTempRoot, candidate)) return null;

  try {
    const stat = await fs.lstat(candidate);
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    const [realClaudeTempRoot, realCandidate] = await Promise.all([
      fs.realpath(claudeTempRoot),
      fs.realpath(candidate),
    ]);
    return isStrictPathDescendant(realClaudeTempRoot, realCandidate) ? realCandidate : null;
  } catch {
    return null;
  }
}

function isStrictPathDescendant(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return !!relative && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function isSafeWindowsPathSegment(segment: string): boolean {
  if (!segment || segment === "." || segment === "..") return false;
  if (/[<>:"|?*\u0000-\u001f]/u.test(segment)) return false;
  return !segment.endsWith(" ") && !segment.endsWith(".");
}

function isStandardClaudeProjectSessionPath(sessionFsPath: string | undefined): boolean {
  const rawPath = String(sessionFsPath ?? "").trim();
  if (!rawPath) return false;
  const resolved = path.resolve(rawPath);
  const projectDirectory = path.dirname(resolved);
  const projectsRoot = path.dirname(projectDirectory);
  if (path.basename(projectsRoot).toLowerCase() !== "projects") return false;
  const relativeParts = path.relative(projectsRoot, resolved).split(path.sep).filter(Boolean);
  return relativeParts.length === 2 && path.extname(relativeParts[1] ?? "").toLowerCase() === ".jsonl";
}
