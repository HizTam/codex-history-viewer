import * as path from "node:path";
import * as vscode from "vscode";
import type { HistoryService } from "../services/historyService";
import type { SessionAnnotationStore } from "../services/sessionAnnotationStore";
import type { ProjectAssociationStore } from "../services/projectAssociationStore";
import type { SessionSummary } from "../sessions/sessionTypes";
import { renderTranscript, type TranscriptRenderResult } from "./transcriptRenderer";
import { t } from "../i18n";
import { resolveDateTimeSettings } from "../utils/dateTimeSettings";
import { normalizeCacheKey } from "../utils/fsUtils";
import { buildTranscriptDocumentFileName } from "./transcriptDocumentName";
import { createCodexThreadFileOpener, prepareCodexThreadNavigation, verifyCodexThreadFiles, type CodexThreadNavigationAccess } from "../sessions/codexHistoryThreadLink";
import { withSessionFileOpener, type SessionFileOpener } from "../utils/sessionFileReader";
import { getConfig } from "../settings";
import { prepareCodexTranscriptLinks, type CodexTranscriptLink } from "./codexTranscriptLinks";

export type TranscriptPresentation = TranscriptRenderResult & {
  readonly fsPath: string;
  readonly threadLinks: ReadonlyMap<number, readonly CodexTranscriptLink[]>;
  readonly codexThreadFileOpener?: SessionFileOpener;
};

type TranscriptOpenOptions = {
  preview: boolean;
  revealMessageIndex?: number;
  isRequestCurrent?: () => boolean;
  codexThreadAccess?: CodexThreadNavigationAccess;
};

const TEXT_UPDATE_TIMEOUT_MS = 2_000;

// TextDocumentContentProvider that exposes a JSONL session as a Markdown transcript.
export class TranscriptContentProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  public readonly scheme = "codex-history-viewer";

  private readonly historyService: HistoryService;
  private readonly annotationStore: SessionAnnotationStore;
  private readonly projectAssociationStore: ProjectAssociationStore;
  private readonly onDidChangeEmitter = new vscode.EventEmitter<vscode.Uri>();
  public readonly onDidChange = this.onDidChangeEmitter.event;

  private readonly cache = new Map<string, TranscriptPresentation>();
  private readonly pendingDocuments = new Map<string, TranscriptPresentation>();
  private readonly pendingOpens = new Map<string, { completion: Promise<void>; cancellation: AbortController }>();

  constructor(
    historyService: HistoryService,
    annotationStore: SessionAnnotationStore,
    projectAssociationStore: ProjectAssociationStore,
  ) {
    this.historyService = historyService;
    this.annotationStore = annotationStore;
    this.projectAssociationStore = projectAssociationStore;
  }

  public async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const session = this.resolveSessionFromUri(uri);
    if (!session) return "";

    const key = normalizeCacheKey(session.fsPath);
    const uriKey = uri.toString();
    const cached = this.pendingDocuments.get(uriKey) ?? this.cache.get(key);
    if (cached) return cached.content;

    const rendered = await this.renderSession(session);
    if (this.resolveSessionFromUri(uri)?.identityKey !== session.identityKey) return "";
    const current = this.pendingDocuments.get(uriKey) ?? this.cache.get(key);
    if (current) return current.content;
    this.cache.set(key, rendered);
    return rendered.content;
  }

  public async openSessionTranscript(
    session: SessionSummary,
    options: TranscriptOpenOptions = { preview: true },
  ): Promise<void> {
    const key = normalizeCacheKey(session.fsPath);
    const previous = this.pendingOpens.get(key);
    previous?.cancellation.abort();
    const cancellation = new AbortController();
    const completion = (previous?.completion ?? Promise.resolve()).then(() =>
      this.openTranscript(session, key, options, cancellation.signal),
    );
    this.pendingOpens.set(key, { completion, cancellation });
    try {
      await completion;
    } finally {
      if (this.pendingOpens.get(key)?.completion === completion) {
        this.pendingOpens.delete(key);
        this.releaseUnusedCache(key);
      }
    }
  }

  private async openTranscript(
    session: SessionSummary,
    key: string,
    options: TranscriptOpenOptions,
    signal: AbortSignal,
  ): Promise<void> {
    const isCurrent = () => !signal.aborted && options.isRequestCurrent?.() !== false;
    if (!isCurrent()) return;
    try {
      const access = options.codexThreadAccess;
      const opener = access?.openFile ?? (this.cache.get(key)?.codexThreadFileOpener
        ? createCodexThreadFileOpener(() => this.historyService.getIndex(), getConfig) : undefined);
      const rendered = await this.renderSession(session, opener, access?.threadId);
      if (!isCurrent()) return;
      const uri = this.resolveOpenUri(session, key);
      const uriKey = uri.toString();
      const alreadyOpen = vscode.workspace.textDocuments.some(document => document.uri.toString() === uriKey);
      if (!alreadyOpen) this.pendingDocuments.set(uriKey, rendered);

      try {
        const doc = await vscode.workspace.openTextDocument(uri);
        if (!isCurrent()) return;
        const verified = access ? await access.verify()
          : !opener || await verifyCodexThreadFiles(opener, session.fsPath);
        if (!verified) {
          if (isCurrent()) void vscode.window.showInformationMessage(t("chat.codexThread.unavailable"));
          return;
        }
        if (!isCurrent() || uri.path !== this.resolveDisplayPath(session)) return;
        const editor = await vscode.window.showTextDocument(doc, {
          preview: options.preview,
          preserveFocus: options.preview,
        });
        // Showing the target can change focus away from a Codex link's source editor.
        if (signal.aborted || doc.isClosed || uri.path !== this.resolveDisplayPath(session)) return;
        this.cache.set(key, rendered);
        for (const document of vscode.workspace.textDocuments) {
          if (!document.isClosed && (alreadyOpen || document.uri.toString() !== uriKey) && this.matchesSession(document.uri, key)) {
            this.onDidChangeEmitter.fire(document.uri);
          }
        }
        if (doc.languageId !== "markdown") await vscode.languages.setTextDocumentLanguage(doc, "markdown");
        const line = options.revealMessageIndex ? rendered.messageLineMap.get(options.revealMessageIndex) : undefined;
        if (typeof line === "number") {
          const isReady = await this.waitForTextUpdate(doc, rendered, signal);
          if (!isReady || signal.aborted || doc.isClosed) return;
          const pos = new vscode.Position(Math.max(0, line - 1), 0);
          editor.selection = new vscode.Selection(pos, pos);
          await editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
        }
      } finally {
        if (!alreadyOpen) this.pendingDocuments.delete(uriKey);
      }
    } catch {
      if (!signal.aborted) void vscode.window.showErrorMessage(t("app.openSessionFailed"));
    }
  }

  private async waitForTextUpdate(document: vscode.TextDocument, rendered: TranscriptPresentation, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted || document.isClosed) return false;
    if (this.getCurrentPresentation(document) === rendered) return true;
    return new Promise<boolean>(resolve => {
      const finish = (ready: boolean): void => {
        clearTimeout(timeout);
        changed.dispose();
        closed.dispose();
        signal.removeEventListener("abort", cancel);
        resolve(ready);
      };
      const cancel = () => finish(false);
      const changed = vscode.workspace.onDidChangeTextDocument(event => {
        if (event.document === document && this.getCurrentPresentation(document) === rendered) finish(true);
      });
      const closed = vscode.workspace.onDidCloseTextDocument(closing => {
        if (closing === document) cancel();
      });
      const timeout = setTimeout(cancel, TEXT_UPDATE_TIMEOUT_MS);
      signal.addEventListener("abort", cancel, { once: true });
    });
  }

  public releaseDocument(uri: vscode.Uri): void {
    if (!isTranscriptDocumentUri(uri, this.scheme)) return;
    const fsPath = getSessionFsPathFromUri(uri);
    if (fsPath) this.releaseUnusedCache(normalizeCacheKey(fsPath), uri.toString());
  }

  public async openCodexThreadFromDocument(request: unknown): Promise<void> {
    if (typeof request !== "object" || request === null) return;
    const { sourceUri, version, line, column, threadId } = request as Record<string, unknown>;
    const document = vscode.window.activeTextEditor?.document;
    if (!document || typeof sourceUri !== "string" || document.uri.toString() !== sourceUri || document.version !== version ||
      typeof line !== "number" || !Number.isSafeInteger(line) || typeof column !== "number" || !Number.isSafeInteger(column) ||
      typeof threadId !== "string") return;
    const rendered = this.getCurrentPresentation(document);
    const link = rendered?.threadLinks.get(line)?.find(value => value.start === column && value.id === threadId);
    if (!rendered || !link) return;
    const sourceKey = normalizeCacheKey(rendered.fsPath);
    const access = prepareCodexThreadNavigation({ fsPath: rendered.fsPath, sessionId: rendered.codexSessionId, openFile: rendered.codexThreadFileOpener },
      link.id, () => this.historyService.getIndex(), getConfig);
    if (!access) {
      void vscode.window.showInformationMessage(t("chat.codexThread.unavailable"));
      return;
    }
    if (access.target.cacheKey === sourceKey) return;
    const isRequestCurrent = () => vscode.window.activeTextEditor?.document === document && !document.isClosed && document.version === version &&
      this.cache.get(sourceKey) === rendered;
    if (!(await access.verify())) {
      if (isRequestCurrent()) void vscode.window.showInformationMessage(t("chat.codexThread.unavailable"));
      return;
    }
    if (!isRequestCurrent()) return;
    await this.openSessionTranscript(access.target, { preview: false, isRequestCurrent, codexThreadAccess: access });
  }

  public getCurrentPresentation(document: vscode.TextDocument): TranscriptPresentation | undefined {
    if (!isTranscriptDocumentUri(document.uri, this.scheme)) return undefined;
    const fsPath = getSessionFsPathFromUri(document.uri);
    const rendered = fsPath ? this.cache.get(normalizeCacheKey(fsPath)) : undefined;
    if (!rendered) return undefined;
    // VS Code can change the document's EOL convention. Refresh can also precede application of the new text.
    const text = document.getText();
    if (text !== rendered.content && text.replace(/\r\n?/gu, "\n") !== rendered.content.replace(/\r\n?/gu, "\n")) return undefined;
    return rendered;
  }

  public dispose(): void {
    for (const request of this.pendingOpens.values()) request.cancellation.abort();
    this.cache.clear();
    this.pendingDocuments.clear();
    this.pendingOpens.clear();
    this.onDidChangeEmitter.dispose();
  }

  private async renderSession(
    session: SessionSummary,
    openFile?: SessionFileOpener,
    expectedCodexThreadId?: string,
  ): Promise<TranscriptPresentation> {
    const { timeZone } = resolveDateTimeSettings();
    const ann = this.annotationStore.get(session.fsPath);
    const displayCwd =
      typeof session.meta?.cwd === "string" ? this.projectAssociationStore.getDisplayCwd(session.meta.cwd) : null;
    const result = await withSessionFileOpener(openFile, () => renderTranscript(session.fsPath, {
      claudeSessionsRoot: session.source === "claude" ? session.storage.rootPath : undefined,
      timeZone,
      locationLabel:
        session.storage.archiveState === "archived" ? t("session.location.archived") : t("session.location.active"),
      displayCwd,
      expectedCodexThreadId,
      annotation: {
        tags: ann?.tags ?? [],
        note: ann?.note ?? "",
      },
      sessionInventory:
        this.historyService.getIndex().historySources ?? this.historyService.getIndex().sessions,
    }));
    const prepared = prepareCodexTranscriptLinks(result.content, result.literalLineRanges ?? []);
    return { ...result, fsPath: session.fsPath, content: prepared.content, threadLinks: prepared.links, codexThreadFileOpener: openFile };
  }

  private resolveDisplayPath(session: SessionSummary): string {
    return `/${buildTranscriptDocumentFileName(this.historyService.resolveCurrentDisplayTitle(session))}`;
  }

  private resolveOpenUri(session: SessionSummary, key: string): vscode.Uri {
    const displayPath = this.resolveDisplayPath(session);
    const existingDocument = vscode.workspace.textDocuments.find(document => !document.isClosed &&
      document.uri.path === displayPath && this.matchesSession(document.uri, key));
    if (existingDocument) return existingDocument.uri;

    const query = new URLSearchParams({ fsPath: session.fsPath }).toString();
    return vscode.Uri.from({ scheme: this.scheme, path: displayPath, query });
  }

  private matchesSession(uri: vscode.Uri, key: string): boolean {
    if (!isTranscriptDocumentUri(uri, this.scheme)) return false;
    const fsPath = getSessionFsPathFromUri(uri);
    return fsPath !== null && normalizeCacheKey(fsPath) === key;
  }

  private releaseUnusedCache(key: string, closingUri?: string): void {
    if (this.pendingOpens.has(key)) return;
    if (vscode.workspace.textDocuments.some(document => !document.isClosed && document.uri.toString() !== closingUri &&
      this.matchesSession(document.uri, key))) return;
    this.cache.delete(key);
  }

  private resolveSessionFromUri(uri: vscode.Uri): SessionSummary | undefined {
    if (!isTranscriptDocumentUri(uri, this.scheme)) return undefined;
    const fsPath = getSessionFsPathFromUri(uri);
    return fsPath ? this.historyService.findByFsPath(fsPath) : undefined;
  }
}

function isTranscriptDocumentUri(uri: vscode.Uri, scheme: string): boolean {
  if (uri.scheme !== scheme || !uri.path.startsWith("/") || !uri.path.toLowerCase().endsWith(".md")) return false;
  return !uri.path.slice(1).includes("/");
}

function getSessionFsPathFromUri(uri: vscode.Uri): string | null {
  const fsPath = new URLSearchParams(uri.query).get("fsPath");
  if (
    !fsPath ||
    fsPath.length > 4_096 ||
    !path.isAbsolute(fsPath) ||
    /[\u0000-\u001f\u007f]/u.test(fsPath)
  ) {
    return null;
  }
  return fsPath;
}
