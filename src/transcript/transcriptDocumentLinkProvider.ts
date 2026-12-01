import { URLSearchParams } from "url";
import * as vscode from "vscode";
import { tryReadSessionMeta } from "../sessions/sessionSummary";
import type { ProjectAssociationStore } from "../services/projectAssociationStore";
import { collectLocalLinkBaseDirs, resolveLocalFileLinkTarget, tryParseLocalFileLink } from "../utils/localFileLinks";
import type { TranscriptLiteralLineRange } from "./transcriptRenderer";

const MARKDOWN_LINK_PATTERN = /\[[^\]\r\n]+\]\(([^)\r\n]+)\)/g;

export class TranscriptDocumentLinkProvider implements vscode.DocumentLinkProvider {
  private readonly transcriptScheme: string;
  private readonly projectAssociationStore: ProjectAssociationStore;
  private readonly getLiteralLineRanges: (document: vscode.TextDocument) => readonly TranscriptLiteralLineRange[] | null;

  constructor(
    transcriptScheme: string,
    projectAssociationStore: ProjectAssociationStore,
    getLiteralLineRanges: (document: vscode.TextDocument) => readonly TranscriptLiteralLineRange[] | null,
  ) {
    this.transcriptScheme = transcriptScheme;
    this.projectAssociationStore = projectAssociationStore;
    this.getLiteralLineRanges = getLiteralLineRanges;
  }

  public async provideDocumentLinks(document: vscode.TextDocument): Promise<vscode.DocumentLink[]> {
    if (document.uri.scheme !== this.transcriptScheme) return [];

    const sessionFsPath = getSessionFsPathFromTranscriptUri(document.uri);
    if (!sessionFsPath) return [];
    const version = document.version;
    const literalLineRanges = this.getLiteralLineRanges(document);
    if (!literalLineRanges) return [];

    const meta = await tryReadSessionMeta(sessionFsPath);
    if (document.version !== version) return [];
    const cwd = typeof meta?.cwd === "string" ? meta.cwd.trim() : "";
    const displayCwd = cwd ? (this.projectAssociationStore.getDisplayCwd(cwd) ?? cwd) : "";
    const projectPathMappings = cwd && displayCwd && cwd !== displayCwd ? [{ sourceCwd: cwd, targetCwd: displayCwd }] : [];
    const baseDirs = collectLocalLinkBaseDirs(
      displayCwd,
      cwd,
      ...(vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath),
    );

    const links: vscode.DocumentLink[] = [];
    let inFence = false;
    let literalRangeIndex = 0;

    for (let lineNumber = 0; lineNumber < document.lineCount; lineNumber += 1) {
      while (literalRangeIndex < literalLineRanges.length && literalLineRanges[literalRangeIndex]![1] <= lineNumber) literalRangeIndex++;
      const literalRange = literalLineRanges[literalRangeIndex];
      if (literalRange && lineNumber >= literalRange[0]) continue;
      const line = document.lineAt(lineNumber).text;
      if (/^\s*```/.test(line)) {
        // Ignore Markdown links inside fenced code blocks.
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;

      // The iterator keeps its match position across awaits without sharing it with other documents.
      for (const match of line.matchAll(MARKDOWN_LINK_PATTERN)) {
        const rawTarget = extractMarkdownLinkDestination(match[1]);
        if (!rawTarget || !tryParseLocalFileLink(rawTarget)) continue;

        const resolved = await resolveLocalFileLinkTarget(rawTarget, {
          baseDirs,
          projectPathMappings,
          claudeSessionFsPath: meta?.historySource === "claude" ? sessionFsPath : undefined,
        });
        if (document.version !== version) return [];
        if (!resolved) continue;

        const start = match.index ?? 0;
        const range = new vscode.Range(
          new vscode.Position(lineNumber, start),
          new vscode.Position(lineNumber, start + match[0].length),
        );
        const link = new vscode.DocumentLink(range, buildFileUriWithLocation(resolved));
        const targetLabel = resolved.relocatedFrom
          ? `${resolved.relocatedFrom} -> ${resolved.fsPath}`
          : resolved.fsPath;
        link.tooltip = resolved.line
          ? `Open ${targetLabel}:${resolved.line}${resolved.column ? `:${resolved.column}` : ""}`
          : `Open ${targetLabel}`;
        links.push(link);
      }
    }

    return links;
  }
}

function getSessionFsPathFromTranscriptUri(uri: vscode.Uri): string | null {
  const fsPath = new URLSearchParams(uri.query).get("fsPath");
  return fsPath && fsPath.trim() ? fsPath : null;
}

function extractMarkdownLinkDestination(rawTarget: string | undefined): string | null {
  const text = String(rawTarget || "").trim();
  if (!text) return null;

  if (text.startsWith("<")) {
    const end = text.indexOf(">");
    if (end > 1) return text.slice(1, end).trim();
  }

  const firstToken = text.match(/^\S+/u);
  return firstToken ? firstToken[0] : null;
}

function buildFileUriWithLocation(target: { fsPath: string; line?: number; column?: number }): vscode.Uri {
  const uri = vscode.Uri.file(target.fsPath);
  if (!target.line) return uri;

  // Keep the line fragment when VS Code can interpret it directly.
  const fragment = target.column ? `L${target.line},${target.column}` : `L${target.line}`;
  return uri.with({ fragment });
}
