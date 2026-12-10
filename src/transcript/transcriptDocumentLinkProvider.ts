import * as vscode from "vscode";
import { tryReadSessionMeta } from "../sessions/sessionSummary";
import { normalizeCodexHistoryId } from "../sessions/codexHistoryBase";
import type { ProjectAssociationStore } from "../services/projectAssociationStore";
import { collectLocalLinkBaseDirs, linkedFileSelectionFragment, resolveLocalFileLinkTarget, tryParseLocalFileLink } from "../utils/localFileLinks";
import type { TranscriptPresentation } from "./transcriptProvider";
import { CODEX_TRANSCRIPT_THREAD_COMMAND } from "../sessions/codexHistoryThreadLink";
import { t } from "../i18n";
import { withSessionFileOpener } from "../utils/sessionFileReader";

const MARKDOWN_LINK_PATTERN = /\[[^\]\r\n]+\]\(([^)\r\n]+)\)/g;

export class TranscriptDocumentLinkProvider implements vscode.DocumentLinkProvider {
  private readonly transcriptScheme: string;
  private readonly projectAssociationStore: ProjectAssociationStore;

  constructor(
    transcriptScheme: string,
    projectAssociationStore: ProjectAssociationStore,
    private readonly getPresentation: (document: vscode.TextDocument) => TranscriptPresentation | undefined,
  ) {
    this.transcriptScheme = transcriptScheme;
    this.projectAssociationStore = projectAssociationStore;
  }

  public async provideDocumentLinks(document: vscode.TextDocument): Promise<vscode.DocumentLink[]> {
    if (document.uri.scheme !== this.transcriptScheme) return [];

    const presentation = this.getPresentation(document);
    if (!presentation) return [];
    const { fsPath: sessionFsPath, literalLineRanges = [], codexThreadFileOpener: opener, codexSessionId } = presentation;
    const version = document.version;

    const meta = await withSessionFileOpener(opener, () => tryReadSessionMeta(sessionFsPath)).catch(error => {
      if (opener) return undefined;
      throw error;
    });
    if (document.version !== version || this.getPresentation(document) !== presentation) return [];
    if (opener && meta === undefined) return [];
    if (codexSessionId && (meta?.historySource !== "codex" || normalizeCodexHistoryId(meta.id) !== codexSessionId)) return [];
    const cwd = typeof meta?.cwd === "string" ? meta.cwd.trim() : "";
    const displayCwd = cwd ? (this.projectAssociationStore.getDisplayCwd(cwd) ?? cwd) : "";
    const projectPathMappings = cwd && displayCwd && cwd !== displayCwd ? [{ sourceCwd: cwd, targetCwd: displayCwd }] : [];
    const baseDirs = collectLocalLinkBaseDirs(
      displayCwd,
      cwd,
      ...(vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath),
    );

    const links: vscode.DocumentLink[] = [];
    if (codexSessionId) {
      for (const [line, entries] of presentation.threadLinks) {
        for (const entry of entries) {
          const query = encodeURIComponent(JSON.stringify([{ sourceUri: document.uri.toString(), version, line, column: entry.start, threadId: entry.id }]));
          const link = new vscode.DocumentLink(new vscode.Range(line, entry.start, line, entry.end),
            vscode.Uri.from({ scheme: "command", path: CODEX_TRANSCRIPT_THREAD_COMMAND, query }));
          link.tooltip = t("chat.codexThread.open");
          links.push(link);
        }
      }
    }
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
          markdownHref: true,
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
        const link = new vscode.DocumentLink(range, vscode.Uri.file(resolved.fsPath).with({ fragment: linkedFileSelectionFragment(resolved) }));
        const targetLabel = resolved.relocatedFrom
          ? `${resolved.relocatedFrom} -> ${resolved.fsPath}`
          : resolved.fsPath;
        link.tooltip = resolved.line
          ? `Open ${targetLabel}:${resolved.line}${resolved.column ? `:${resolved.column}` : ""}`
          : `Open ${targetLabel}`;
        links.push(link);
      }
    }

    return this.getPresentation(document) === presentation ? links : [];
  }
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
