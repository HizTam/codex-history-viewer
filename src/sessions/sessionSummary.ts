import { readClaudeAgentMetadata, claudeAgentIdentity, parseClaudeAgentPath } from "../agents/claudeAgentMetadata";
import { isClaudeVoiceCallRecord } from "../chat/claudeVoiceCall";
import { readClaudeAgentSnapshot, resolveClaudeAgentHistory } from "./claudeAgentHistory";
import { createSessionReadStream, hasValidSessionUtf8, readJsonlLines } from "../utils/sessionFileReader";
import { CodexAnswerVisibility } from "./codexAnswerVisibility";
import * as path from "node:path";
import * as vscode from "vscode";
import { extractClaudeTerminalOutput } from "../chat/claudeTerminalOutput";
import { formatTimeHmInTimeZone, toYmdInTimeZone, ymdToString } from "../utils/dateUtils";
import { normalizeCacheKey, readFirstLineUtf8, statSafe } from "../utils/fsUtils";
import {
  normalizeWhitespace,
  safeDisplayPath,
  singleLineSnippet,
} from "../utils/textUtils";
import {
  buildAttachmentSummaryLines,
  detectClaudeMaterializedMessageRole,
  extractClaudeLocalCommandOutputContent,
  extractClaudeMessageContent,
  extractClaudeRequestInterruptionContent,
  extractCodexCompactUserText,
  extractCodexMessageContent,
  isCodexProtocolContextContent,
  selectClaudeControlContent,
} from "../chat/chatAttachments";
import {
  createClaudePastedPromptResolver,
  type ClaudePastedPromptResolver,
} from "../chat/claudePastedPrompt";
import { isClaudeInternalUserRecord } from "../chat/claudeTaskNotification";
import { extractClaudeCompactUserText, isClaudeCompactSummaryRecord } from "../chat/claudeCompactSummary";
import type { ChatAttachment } from "../chat/chatTypes";
import type {
  PreviewMessage,
  SessionMetaInfo,
  SessionSource,
  SessionStorageLocation,
  SessionSummary,
} from "./sessionTypes";
import { resolvePreviewSessionTitleCandidate } from "./sessionTitleResolver";
import { extractCodexAgentMetadata } from "../agents/codexAgentMetadata";
import { extractCodexForkMetadata } from "../branchMap/codexForkMetadata";
import { boundSessionIdentityKey } from "./sessionIdentity";
import {
  cachePhysicalCodexRollbackProjection,
  extractCodexHistoryBaseMetadata,
  readSessionJsonlRecords,
  type CodexLogicalHistoryPlan,
  type SessionJsonlReadOptions,
} from "./codexHistoryBase";
import type { PerformanceProbe } from "../performance/performanceCounters";
import { CodexRollbackTracker, type CodexRollbackProjection } from "./codexRollbackHistory";
import { antigravityReader } from "../antigravity/antigravityReader";
import { projectAntigravityChat } from "../antigravity/antigravityChatModel";
import { antigravitySessionIdentity, antigravityWorkspacePath, buildAntigravitySessionSummary } from "../antigravity/antigravitySessionSummary";

const META_SCAN_LINE_LIMIT = 400;

// Read session meta from the top of JSONL. Supports both Codex and Claude logs.
export async function tryReadSessionMeta(
  fsPath: string,
  performanceProbe?: PerformanceProbe,
): Promise<SessionMetaInfo | null> {
  if (path.extname(fsPath).toLowerCase() === ".db") {
    const metadata = await antigravityReader.readMetadata(fsPath);
    return { id: metadata.conversationId, timestampIso: metadata.createdAtIso, cwd: antigravityWorkspacePath(metadata.workspaceUris), historySource: "antigravity",
      antigravity: { profile: "sqliteStepsV1", availability: "metadataOnly", issues: [] } };
  }
  performanceProbe?.add("segmentCount");
  performanceProbe?.add("streamOpenCount");
  const stream = createSessionReadStream(fsPath);
  const lines = readJsonlLines(stream);

  const claudeMeta: SessionMetaInfo = { historySource: "claude" };
  let scanned = 0;
  let hasParsedRecord = false;

  try {
    for await (const line of lines) {
      if (performanceProbe) observeEstimatedJsonlLine(performanceProbe, line);
      if (!line) continue;
      scanned += 1;

      let obj: any;
      try {
        obj = JSON.parse(line);
        performanceProbe?.add("parseSuccessCount");
      } catch {
        performanceProbe?.add("malformedLineCount");
        if (scanned >= META_SCAN_LINE_LIMIT) break;
        continue;
      }
      const isFirstParsedRecord = !hasParsedRecord;
      hasParsedRecord = true;

      const codexMeta = extractCodexSessionMeta(obj, isFirstParsedRecord);
      if (codexMeta) return codexMeta;

      observeClaudeSessionMeta(claudeMeta, obj);

      if (scanned >= META_SCAN_LINE_LIMIT) break;
    }
  } finally {
    stream.destroy();
  }

  return hasClaudeSessionMeta(claudeMeta) ? claudeMeta : null;
}

function extractCodexSessionMeta(obj: any, isFirstParsedRecord: boolean): SessionMetaInfo | undefined {
  if (obj?.type !== "session_meta" || !obj?.payload || typeof obj.payload !== "object") return undefined;
  const payload = obj.payload as Record<string, unknown>;
  const codexAgent = extractCodexAgentMetadata(payload.source, payload.parent_thread_id);
  const codexFork = extractCodexForkMetadata(payload);
  const codexHistoryBase = isFirstParsedRecord
    ? extractCodexHistoryBaseMetadata(payload, obj?.ordinal)
    : undefined;
  return {
    id: typeof payload.id === "string" ? payload.id : undefined,
    timestampIso: typeof payload.timestamp === "string" ? payload.timestamp : undefined,
    cwd: typeof payload.cwd === "string" ? payload.cwd : undefined,
    originator: typeof payload.originator === "string" ? payload.originator : undefined,
    cliVersion: typeof payload.cli_version === "string" ? payload.cli_version : undefined,
    modelProvider: typeof payload.model_provider === "string" ? payload.model_provider : undefined,
    source: typeof payload.source === "string" ? payload.source : undefined,
    historySource: "codex",
    ...(codexAgent ? { codexAgent } : {}),
    ...(codexFork ? { codexFork } : {}),
    ...(codexHistoryBase ? { codexHistoryBase } : {}),
    ...(isFirstParsedRecord && payload.history_mode === "paginated" && obj.ordinal === 0 &&
      payload.history_base === undefined ? { codexStandaloneHistory: true as const } : {}),
  };
}

// A destructive operation requires a verifiable header, including any declared history base.
export async function readCodexDeletionSessionMeta(fsPath: string): Promise<SessionMetaInfo> {
  const line = await readFirstLineUtf8(fsPath);
  const record = line ? JSON.parse(line) : undefined;
  const meta = extractCodexSessionMeta(record, true);
  if (!meta?.id || (record.payload.history_base != null && !meta.codexHistoryBase)) {
    throw new Error("A Codex rollout header could not be verified for deletion.");
  }
  return meta;
}

function observeClaudeSessionMeta(meta: SessionMetaInfo, obj: any): void {
  if (!meta.id && typeof obj?.sessionId === "string") meta.id = obj.sessionId;
  if (!meta.timestampIso && typeof obj?.timestamp === "string") meta.timestampIso = obj.timestamp;
  if (!meta.cwd && typeof obj?.cwd === "string") meta.cwd = obj.cwd;
  if (!meta.cliVersion && typeof obj?.version === "string") meta.cliVersion = obj.version;
  if (!meta.source) meta.source = "claude-vscode";
}

function hasClaudeSessionMeta(meta: SessionMetaInfo): boolean {
  return Boolean(meta.id || meta.timestampIso || meta.cwd);
}

function inferYmdFromPath(sessionsRoot: string, fsPath: string): { year: number; month: number; day: number } | null {
  const rel = path.relative(sessionsRoot, fsPath);
  const parts = rel.split(path.sep);
  if (parts.length < 4) return null;
  const [y, m, d] = parts;
  if (!/^\d{4}$/.test(y) || !/^\d{2}$/.test(m) || !/^\d{2}$/.test(d)) return null;
  const year = Number(y);
  const month = Number(m);
  const day = Number(d);
  if (!(year >= 1970 && year <= 9999 && month >= 1 && month <= 12 && day >= 1 && day <= 31)) return null;
  return { year, month, day };
}

function buildClaudePreviewText(content: unknown): string {
  if (typeof content === "string") return content;
  const items = Array.isArray(content) ? content : content && typeof content === "object" ? [content] : [];
  if (items.length === 0) return "";

  const texts: string[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const type = typeof (item as { type?: unknown }).type === "string" ? (item as { type: string }).type : "";
    if (type !== "text" && type !== "input_text" && type !== "output_text") continue;
    const maybeText = (item as { text?: unknown }).text;
    if (typeof maybeText === "string") texts.push(maybeText);
  }
  return texts.join("");
}

function buildPreviewAttachmentText(attachments: readonly ChatAttachment[]): string {
  return buildAttachmentSummaryLines(attachments, { mode: "resume" }).join("\n");
}

function detectClaudeMessageRole(obj: any): "user" | "assistant" | null {
  return detectClaudeMaterializedMessageRole(obj);
}

function getClaudeMessageContent(obj: any): unknown {
  if (obj?.message && typeof obj.message === "object" && "content" in obj.message) {
    return (obj.message as { content?: unknown }).content;
  }
  if (obj && typeof obj === "object" && "content" in obj) return (obj as { content?: unknown }).content;
  return undefined;
}

function parseTimestampDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms);
}

function parseTimestampIso(value: unknown): string | undefined {
  return parseTimestampDate(value) ? String(value) : undefined;
}

function extractCodexActivityTimestampIso(obj: any): string | undefined {
  if (obj?.type !== "response_item") return undefined;
  const payloadType = typeof obj?.payload?.type === "string" ? obj.payload.type : "";
  if (
    payloadType !== "message" &&
    payloadType !== "function_call" &&
    payloadType !== "custom_tool_call" &&
    payloadType !== "function_call_output" &&
    payloadType !== "custom_tool_call_output" &&
    payloadType !== "local_shell_call" &&
    payloadType !== "web_search_call" &&
    payloadType !== "image_generation_call"
  ) {
    return undefined;
  }
  return parseTimestampIso(obj?.timestamp);
}

function extractClaudeActivityTimestampIso(obj: any): string | undefined {
  if (!detectClaudeMessageRole(obj)) return undefined;
  return parseTimestampIso(obj?.timestamp);
}

function extractClaudeSummaryTitle(obj: any): string | undefined {
  const summary = typeof obj?.summary === "string" ? obj.summary.trim() : "";
  if (obj?.type !== "summary" || !summary) return undefined;
  return summary;
}

function extractClaudeAiTitle(obj: any): string | undefined {
  const title = typeof obj?.aiTitle === "string" ? obj.aiTitle.trim() : "";
  if (obj?.type !== "ai-title" || !title) return undefined;
  return title;
}

function extractClaudeCustomTitle(obj: any): string | undefined {
  const title = typeof obj?.customTitle === "string" ? obj.customTitle.trim() : "";
  if (obj?.type !== "custom-title" || !title) return undefined;
  return title;
}

function extractClaudeRenameTitle(obj: any): string | undefined {
  if (obj?.type !== "system" || obj?.subtype !== "local_command") return undefined;

  const candidates = [obj?.content, obj?.message?.content];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const match = candidate.match(/<local-command-stdout>Session renamed to:\s*(.+?)<\/local-command-stdout>/i);
    const renamed = match?.[1]?.trim();
    if (renamed) return renamed;
  }

  return undefined;
}

function toLocalDateString(date: Date, timeZone: string): string {
  return ymdToString(toYmdInTimeZone(date, timeZone));
}

function toTimeLabel(date: Date, timeZone: string): string {
  return formatTimeHmInTimeZone(date, timeZone);
}

export async function readPreviewMessages(
  fsPath: string,
  maxMessages: number,
  options: {
    sessionInventory?: readonly SessionSummary[];
    plan?: CodexLogicalHistoryPlan;
    source?: SessionSource;
    token?: { readonly isCancellationRequested: boolean };
    performanceProbe?: PerformanceProbe;
  } = {},
): Promise<PreviewMessage[]> {
  if (options.source === "antigravity" || path.extname(fsPath).toLowerCase() === ".db") {
    if (!Number.isSafeInteger(maxMessages) || maxMessages <= 0) return [];
    const data = await antigravityReader.readSession(fsPath, options.token), locator = antigravityReader.locator(fsPath);
    const { model } = projectAntigravityChat(data, fsPath, locator.rootPath, { images: { enabled: false, maxSizeMB: 1, thumbnailSize: "small" } });
    const result: PreviewMessage[] = [];
    for (const item of model.items) {
      if (item.type !== "message" || item.role !== "user" && item.role !== "assistant") continue;
      const text = normalizeWhitespace([item.text, buildPreviewAttachmentText(item.attachments ?? [])].filter(Boolean).join("\n"));
      if (text) result.push({ role: item.role, text: text.length > 1200 ? `${text.slice(0, 1199)}...` : text });
      if (result.length >= maxMessages) break;
    }
    return result;
  }
  const pastedPromptResolver = await createClaudePastedPromptResolver(fsPath);
  const source = options.source ?? detectSessionSource({}, fsPath);

  const result: PreviewMessage[] = [];
  for await (const record of readSessionJsonlRecords(fsPath, source, {
    applyCodexRollbacks: true,
    sessionInventory: options.sessionInventory,
    plan: options.plan,
    token: options.token,
    performanceProbe: options.performanceProbe,
  })) {
    if (result.length >= maxMessages) break;
    await appendPreviewMessage(record.value, pastedPromptResolver, result);
  }

  return result;
}

async function appendPreviewMessage(
  obj: any,
  pastedPromptResolver: ClaudePastedPromptResolver | undefined,
  result: PreviewMessage[],
): Promise<void> {
  if (isClaudeVoiceCallRecord(obj)) return;
  if (obj?.type === "response_item" && obj?.payload?.type === "message") {
    const role = obj?.payload?.role;
    if (role !== "user" && role !== "assistant") return;

    const content = obj?.payload?.content;
    if (role === "user" && isCodexProtocolContextContent(content)) return;
    const extracted = await extractCodexMessageContent(content, undefined, { enabled: false }, { role });
    const cleanText = normalizeWhitespace(extracted.text);
    const attachmentSummary = buildPreviewAttachmentText(extracted.attachments);
    const textNormalized = normalizeWhitespace([cleanText, attachmentSummary].filter(Boolean).join("\n"));
    if (!textNormalized) return;
    const userText =
      role === "user"
        ? extractCodexCompactUserText(content, cleanText) ?? (attachmentSummary || null)
        : null;
    if (role === "user" && !userText) return;
    const text = role === "user" ? userText! : textNormalized;

    const trimmed = text.length > 1200 ? `${text.slice(0, 1199)}...` : text;
    result.push({ role, text: trimmed });
    return;
  }

  const role = detectClaudeMessageRole(obj);
  if (!role || isClaudeInternalUserRecord(obj) || isClaudeCompactSummaryRecord(obj)) return;

  const rawContent = getClaudeMessageContent(obj);
  const pastedPrompt = role === "user" ? await pastedPromptResolver?.resolve(obj, rawContent) : undefined;
  const controlContent = selectClaudeControlContent(rawContent, pastedPrompt);
  if (role === "user" && extractClaudeRequestInterruptionContent(controlContent, obj)) return;
  if (role === "user" && extractClaudeLocalCommandOutputContent(controlContent)) return;
  if (extractClaudeTerminalOutput(obj, controlContent)) return;
  const extracted = await extractClaudeMessageContent(rawContent, undefined, { enabled: false }, { role, pastedPrompt, record: obj });
  const attachmentSummary = buildPreviewAttachmentText(extracted.attachments);
  const textRaw = [buildClaudePreviewText(extracted.text), attachmentSummary].filter(Boolean).join("\n");
  const textNormalized = normalizeWhitespace(textRaw);
  if (!textNormalized) return;
  const userText = role === "user" ? extractClaudeCompactUserText(obj, textNormalized, pastedPrompt) : null;
  if (role === "user" && !userText) return;
  const text = role === "user" ? userText! : textNormalized;

  const trimmed = text.length > 1200 ? `${text.slice(0, 1199)}...` : text;
  result.push({ role, text: trimmed });
}

interface PhysicalSessionSummaryScan {
  readonly codexMetadataOnly: boolean;
  readonly rollbackProjection: CodexRollbackProjection;
  readonly codexProtectedAnswers: boolean;
  readonly meta: SessionMetaInfo | null;
  readonly codexLastActivityTimestampIso?: string;
  readonly claudeLastActivityTimestampIso?: string;
  readonly claudeNativeTitle?: string;
  readonly previewMessages: PreviewMessage[];
}

function isCodexSessionUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(value);
}

export function hasValidCodexMetadataOnlyFields(meta: Record<string, unknown>): boolean {
  return isCodexSessionUuid(meta.id) &&
    (meta.timestampIso === undefined || parseTimestampIso(meta.timestampIso) !== undefined) &&
    ["cwd", "originator", "cliVersion"].every(key => meta[key] === undefined || typeof meta[key] === "string") &&
    (meta.modelProvider == null || typeof meta.modelProvider === "string") &&
    (meta.source == null || (typeof meta.source === "string" && meta.source.trim().toLowerCase() !== "subagent"));
}

function hasValidCodexSessionGit(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value !== "object" || Array.isArray(value)) return false;
  const git = value as Record<string, unknown>;
  return ["branch", "commit_hash", "commitHash", "commit", "repository_url"]
    .every(key => git[key] == null || typeof git[key] === "string") &&
    ["dirty", "is_dirty", "has_uncommitted_changes"].every(key => git[key] == null || typeof git[key] === "boolean");
}

function isStandaloneCodexSessionMeta(value: unknown): boolean {
  if (!value || typeof value !== "object" || !("type" in value) || value.type !== "session_meta" ||
      !("payload" in value) || !value.payload || typeof value.payload !== "object" || Array.isArray(value.payload)) return false;
  const payload = value.payload as Record<string, unknown>;
  if ("timestamp" in value && !parseTimestampIso(value.timestamp)) return false;
  return hasValidCodexMetadataOnlyFields({
    id: payload.id,
    timestampIso: payload.timestamp,
    cwd: payload.cwd,
    originator: payload.originator,
    cliVersion: payload.cli_version,
    modelProvider: payload.model_provider,
    source: payload.source,
  }) && hasValidCodexSessionGit(payload.git) &&
    payload.history_base == null && payload.forked_from_id == null && payload.parent_thread_id == null &&
    (payload.history_mode == null || payload.history_mode === "legacy" ? !("ordinal" in value) || value.ordinal === 0 :
      payload.history_mode === "paginated" && "ordinal" in value && value.ordinal === 0);
}

async function scanPhysicalSessionSummary(
  fsPath: string,
  maxMessages: number,
  performanceProbe?: PerformanceProbe,
  token?: SessionJsonlReadOptions["token"],
  cancellationErrorFactory?: SessionJsonlReadOptions["cancellationErrorFactory"],
  claudeSessionsRoot?: string,
  requireStableClaudeFork?: boolean,
): Promise<PhysicalSessionSummaryScan> {
  throwIfSummaryScanCancelled(token, cancellationErrorFactory);
  const pastedPromptResolver = await createClaudePastedPromptResolver(fsPath);
  const claudeMeta: SessionMetaInfo = { historySource: "claude" };
  const previewMessages: PreviewMessage[] = [];
  const previewLineIndices: number[] = [];
  const rollbackTracker = new CodexRollbackTracker();
  const isCodexPath = path.basename(fsPath).toLowerCase().startsWith("rollout-");
  let physicalLineIndex = 0;
  let codexMeta: SessionMetaInfo | undefined;
  let metaScanComplete = false;
  let metaScannedLineCount = 0;
  let hasParsedMetaRecord = false;
  let codexLastActivityTimestampIso: string | undefined;
  let claudeLastActivityTimestampIso: string | undefined;
  let claudeCustomTitle: string | undefined;
  let claudeAiTitle: string | undefined;
  let claudeSummaryTitle: string | undefined;
  let claudeRenameTitle: string | undefined;

  performanceProbe?.add("segmentCount");
  const agentProjection = await resolveClaudeAgentHistory(fsPath, { token, cancellationErrorFactory, performanceProbe, claudeSessionsRoot, requireStableClaudeFork });
  const snapshot = agentProjection?.snapshot;
  const stream = snapshot ? undefined : createSessionReadStream(fsPath, { token });
  if (stream) performanceProbe?.add("streamOpenCount");
  const lines = snapshot ? readClaudeAgentSnapshot(snapshot) : readJsonlLines(stream!, { token, cancellationErrorFactory });
  const answerVisibility = new CodexAnswerVisibility();
  let codexProtectedAnswers = false;
  let metadataOnlyCandidate = true;
  let metadataRecordSeen = false;
  let metadataOnlyNeedsUtf8Verification = false;
  try {
    for await (const line of lines) {
      throwIfSummaryScanCancelled(token, cancellationErrorFactory);
      physicalLineIndex += 1;
      if (performanceProbe) {
        observeEstimatedJsonlLine(performanceProbe, line);
        performanceProbe.add("logicalLineCount");
      }
      if (!line) continue;

      let obj: any;
      try {
        obj = JSON.parse(line);
        performanceProbe?.add("parseSuccessCount");
      } catch {
        if (metadataOnlyCandidate && line.trim()) metadataOnlyCandidate = false;
        performanceProbe?.add("malformedLineCount");
        if (!metaScanComplete) {
          metaScannedLineCount += 1;
          if (metaScannedLineCount >= META_SCAN_LINE_LIMIT) metaScanComplete = true;
        }
        continue;
      }

      if (metadataOnlyCandidate) {
        metadataOnlyCandidate = !metadataRecordSeen && isStandaloneCodexSessionMeta(obj);
        metadataRecordSeen = true;
        if (metadataOnlyCandidate) metadataOnlyNeedsUtf8Verification = line.includes("\uFFFD");
      }
      if (agentProjection && !agentProjection.ownLines.has(physicalLineIndex)) continue;

      if (!metaScanComplete) {
        metaScannedLineCount += 1;
        const isFirstParsedRecord = !hasParsedMetaRecord;
        hasParsedMetaRecord = true;
        codexMeta = extractCodexSessionMeta(obj, isFirstParsedRecord);
        if (codexMeta) {
          metaScanComplete = true;
        } else {
          observeClaudeSessionMeta(claudeMeta, obj);
          if (metaScannedLineCount >= META_SCAN_LINE_LIMIT) metaScanComplete = true;
        }
      }

      const rollbackStart = codexMeta || isCodexPath ? rollbackTracker.accept(obj, physicalLineIndex) : undefined;
      if (rollbackStart !== undefined) {
        const previewStart = previewLineIndices.findIndex(index => index >= rollbackStart);
        if (previewStart >= 0) {
          previewMessages.length = previewStart;
          previewLineIndices.length = previewStart;
        }
      }
      const codexTimestampIso = extractCodexActivityTimestampIso(obj);
      if (codexTimestampIso) codexLastActivityTimestampIso = codexTimestampIso;
      const claudeTimestampIso = extractClaudeActivityTimestampIso(obj);
      if (claudeTimestampIso) claudeLastActivityTimestampIso = claudeTimestampIso;

      const customTitle = extractClaudeCustomTitle(obj);
      if (customTitle) claudeCustomTitle = customTitle;
      const aiTitle = extractClaudeAiTitle(obj);
      if (aiTitle) claudeAiTitle = aiTitle;
      const summaryTitle = extractClaudeSummaryTitle(obj);
      if (summaryTitle) claudeSummaryTitle = summaryTitle;
      const renameTitle = extractClaudeRenameTitle(obj);
      if (renameTitle) claudeRenameTitle = renameTitle;

      const projected = codexMeta || isCodexPath ? answerVisibility.project(obj) : undefined;
      if (projected) {
        codexProtectedAnswers = true;
        obj = await projected;
      }
      if (!(previewMessages.length >= maxMessages)) {
        await appendPreviewMessage(obj, pastedPromptResolver, previewMessages);
        while (previewLineIndices.length < previewMessages.length) previewLineIndices.push(physicalLineIndex);
      }
    }
  } finally {
    stream?.destroy();
  }

  let codexMetadataOnly = metadataOnlyCandidate && metadataRecordSeen;
  if (codexMetadataOnly && metadataOnlyNeedsUtf8Verification) {
    // The normal decoder also produces U+FFFD for invalid bytes. Recheck only ambiguous candidates.
    performanceProbe?.add("segmentCount");
    performanceProbe?.add("streamOpenCount");
    codexMetadataOnly = await hasValidSessionUtf8(fsPath, { token, cancellationErrorFactory });
  }
  const claudeNativeTitle = claudeCustomTitle ?? claudeAiTitle ?? claudeRenameTitle ?? claudeSummaryTitle;
  return {
    codexMetadataOnly,
    rollbackProjection: rollbackTracker.finalize(),
    codexProtectedAnswers: codexProtectedAnswers || answerVisibility.hadUnresolvedPrefix(),
    meta: codexMeta ?? (hasClaudeSessionMeta(claudeMeta) ? claudeMeta : null),
    ...(codexLastActivityTimestampIso ? { codexLastActivityTimestampIso } : {}),
    ...(claudeLastActivityTimestampIso ? { claudeLastActivityTimestampIso } : {}),
    ...(claudeNativeTitle ? { claudeNativeTitle } : {}),
    previewMessages,
  };
}

export interface CodexHistoryBasePreviewRebuildResult {
  readonly summary: SessionSummary;
  readonly complete: boolean;
}

export async function rebuildCodexHistoryBasePreview(
  summary: SessionSummary,
  sessionInventory: readonly SessionSummary[],
  maxMessages: number,
  token?: { readonly isCancellationRequested: boolean },
  performanceProbe?: PerformanceProbe,
  plan?: CodexLogicalHistoryPlan,
): Promise<CodexHistoryBasePreviewRebuildResult> {
  if (summary.source !== "codex" || !summary.meta.codexHistoryBase) {
    return { summary, complete: true };
  }
  try {
    const previewMessages = await readPreviewMessages(summary.fsPath, maxMessages, {
      source: "codex",
      sessionInventory,
      plan,
      token,
      performanceProbe,
    });
    const snippetSource = resolvePreviewSessionTitleCandidate(previewMessages, "codex");
    const snippet = snippetSource ? singleLineSnippet(snippetSource, 70) : path.basename(summary.fsPath);
    const displayTitle = summary.customTitle ?? summary.originalTitle ?? summary.nativeTitle ?? snippet;
    if (
      summary.snippet === snippet &&
      summary.displayTitle === displayTitle &&
      arePreviewMessagesEqual(summary.previewMessages, previewMessages)
    ) {
      return { summary, complete: true };
    }
    return {
      summary: {
        ...summary,
        previewMessages,
        snippet,
        displayTitle,
      },
      complete: true,
    };
  } catch (error) {
    if (token?.isCancellationRequested) throw error;
    return { summary, complete: false };
  }
}

function arePreviewMessagesEqual(
  left: readonly PreviewMessage[],
  right: readonly PreviewMessage[],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((message, index) => {
    const candidate = right[index];
    return candidate?.role === message.role && candidate.text === message.text;
  });
}

export async function buildSessionSummary(params: {
  sessionsRoot: string;
  sourceRoot?: string;
  storage?: SessionStorageLocation;
  fsPath: string;
  previewMaxMessages: number;
  timeZone: string;
  fileStat?: Readonly<{ mtimeMs: number; size: number }>;
  performanceProbe?: PerformanceProbe;
  token?: SessionJsonlReadOptions["token"];
  cancellationErrorFactory?: SessionJsonlReadOptions["cancellationErrorFactory"];
  requireStableClaudeFork?: boolean;
}): Promise<SessionSummary | null> {
  const { sessionsRoot, fsPath, previewMaxMessages, timeZone } = params;
  const sourceRoot = params.sourceRoot ?? sessionsRoot;
  throwIfSummaryScanCancelled(params.token, params.cancellationErrorFactory);
  let stat = params.fileStat;
  if (
    stat &&
    (!Number.isFinite(stat.mtimeMs) || !Number.isSafeInteger(stat.size) || stat.size < 0)
  ) {
    return null;
  }
  if (!stat) {
    params.performanceProbe?.add("statCount");
    stat = await statSafe(fsPath) ?? undefined;
  }
  throwIfSummaryScanCancelled(params.token, params.cancellationErrorFactory);
  if (!stat) return null;

  if (path.extname(fsPath).toLowerCase() === ".db") {
    await antigravityReader.ready();
    const locator = antigravityReader.locator(fsPath);
    return buildAntigravitySessionSummary({ fsPath, source: "antigravity", rootKind: "antigravitySessions", archiveState: "active", rootPath: locator.rootPath }, stat, timeZone, params.token);
  }

  const cacheKey = normalizeCacheKey(fsPath);
  const scan = await scanPhysicalSessionSummary(
    fsPath,
    previewMaxMessages,
    params.performanceProbe,
    params.token,
    params.cancellationErrorFactory,
    sourceRoot,
    params.requireStableClaudeFork,
  );
  const readMeta = scan.meta ?? {};
  const source = detectSessionSource(readMeta, fsPath);
  let codexMetadataOnly = false;
  if (source === "codex") {
    params.performanceProbe?.add("statCount");
    const after = await statSafe(fsPath);
    throwIfSummaryScanCancelled(params.token, params.cancellationErrorFactory);
    const sameNativeStamp = after?.size === stat.size && after.mtimeMs === stat.mtimeMs;
    if (sameNativeStamp) cachePhysicalCodexRollbackProjection(fsPath, stat, scan.rollbackProjection);
    if (scan.codexMetadataOnly) {
      if (params.fileStat) {
        // Verify precomputed workspace stamps with the same provider that produced them.
        params.performanceProbe?.add("statCount");
        const verified = await vscode.workspace.fs.stat(vscode.Uri.file(fsPath));
        throwIfSummaryScanCancelled(params.token, params.cancellationErrorFactory);
        codexMetadataOnly = verified.size === stat.size && verified.mtime === stat.mtimeMs;
      } else {
        codexMetadataOnly = sameNativeStamp;
      }
    }
  }
  const storage: SessionStorageLocation =
    params.storage ??
    (source === "claude"
      ? { rootKind: "claudeSessions", archiveState: "active", rootPath: sourceRoot }
      : { rootKind: "codexSessions", archiveState: "active", rootPath: sourceRoot });
  const claudeAgent = source === "claude" ? await readClaudeAgentMetadata(fsPath, sourceRoot) : undefined;
  const meta: SessionMetaInfo = { ...readMeta, historySource: source, ...(claudeAgent ? { claudeAgent } : {}) };
  const identityKey = resolveSessionIdentityKey(source, meta, fsPath, cacheKey, sourceRoot);
  const lastActivityIso = source === "claude"
    ? scan.claudeLastActivityTimestampIso
    : scan.codexLastActivityTimestampIso;

  const inferred = source === "codex" ? inferYmdFromPath(sourceRoot, fsPath) ?? undefined : undefined;
  const startValid = parseTimestampDate(meta.timestampIso);
  const lastActivityValid = parseTimestampDate(lastActivityIso);

  if (source === "claude" && !claudeAgent && !startValid && !lastActivityValid) return null;

  const statDate = new Date(stat.mtimeMs);
  const startedLocalDate = startValid
    ? toLocalDateString(startValid, timeZone)
    : inferred
      ? ymdToString(inferred)
      : lastActivityValid && source === "claude"
        ? toLocalDateString(lastActivityValid, timeZone)
        : toLocalDateString(statDate, timeZone);
  const startedTimeLabel = startValid
    ? toTimeLabel(startValid, timeZone)
    : lastActivityValid && source === "claude"
      ? toTimeLabel(lastActivityValid, timeZone)
      : "--:--";
  const lastActivityLocalDate = lastActivityValid
    ? toLocalDateString(lastActivityValid, timeZone)
    : startValid
      ? toLocalDateString(startValid, timeZone)
      : inferred
        ? ymdToString(inferred)
        : toLocalDateString(statDate, timeZone);
  const lastActivityTimeLabel = lastActivityValid
    ? toTimeLabel(lastActivityValid, timeZone)
    : startValid
      ? toTimeLabel(startValid, timeZone)
      : "--:--";

  let previewMessages = scan.previewMessages;
  if (source === "codex" && scan.rollbackProjection.hasRollback && (meta.codexHistoryBase || scan.codexProtectedAnswers)) {
    // The final rollback ranges may remove a turn boundary that was seen during physical scanning.
    try {
      previewMessages = await readPreviewMessages(fsPath, previewMaxMessages, { source, token: params.token, performanceProbe: params.performanceProbe });
    } catch {
      throwIfSummaryScanCancelled(params.token, params.cancellationErrorFactory);
      previewMessages = [];
    }
  }
  const snippetSource = resolvePreviewSessionTitleCandidate(previewMessages, source);
  const snippet = snippetSource ? singleLineSnippet(snippetSource, 70) : path.basename(fsPath);
  const cwdShort = meta.cwd ? safeDisplayPath(meta.cwd, 80) : "";

  return {
    fsPath,
    ...(codexMetadataOnly ? { codexMetadataOnly: true as const } : {}),
    ...(source === "codex" && scan.rollbackProjection.revision !== undefined
      ? { codexRollbackRevision: scan.rollbackProjection.revision } : {}),
    cacheKey,
    identityKey,
    source,
    storage,
    meta,
    inferredYmd: inferred,
    startedAtIso: parseTimestampIso(meta.timestampIso),
    lastActivityAtIso: lastActivityIso,
    startedLocalDate,
    startedTimeLabel,
    lastActivityLocalDate,
    lastActivityTimeLabel,
    localDate: startedLocalDate,
    timeLabel: startedTimeLabel,
    snippet,
    nativeTitle: source === "claude" ? scan.claudeNativeTitle : undefined,
    displayTitle: snippet,
    cwdShort,
    previewMessages,
  };
}

function throwIfSummaryScanCancelled(
  token?: SessionJsonlReadOptions["token"],
  cancellationErrorFactory?: SessionJsonlReadOptions["cancellationErrorFactory"],
): void {
  if (!token?.isCancellationRequested) return;
  throw cancellationErrorFactory?.() ?? new Error("Session summary scan was cancelled.");
}

function observeEstimatedJsonlLine(performanceProbe: PerformanceProbe, line: string): void {
  performanceProbe.add("physicalLineCount");
  performanceProbe.add("readByteEstimatedCount", Buffer.byteLength(line, "utf8") + 1);
}

function detectSessionSource(meta: SessionMetaInfo, fsPath: string): SessionSource {
  if (meta.historySource === "codex" || meta.historySource === "claude") return meta.historySource;
  const base = path.basename(fsPath).toLowerCase();
  return base.startsWith("rollout-") ? "codex" : "claude";
}

export function resolveSessionIdentityKey(
  source: SessionSource,
  meta: SessionMetaInfo,
  fsPath: string,
  cacheKey: string,
  sourceRoot?: string,
): string {
  if (source === "antigravity") {
    const locator = antigravityReader.locator(fsPath);
    return antigravitySessionIdentity(sourceRoot ?? locator.rootPath, locator.conversationId);
  }
  if (source === "claude") {
    // An explicit destination root takes precedence over metadata from an import source.
    const agent = sourceRoot ? parseClaudeAgentPath(fsPath, sourceRoot) : meta.claudeAgent ?? parseClaudeAgentPath(fsPath);
    if (agent) return claudeAgentIdentity(agent);
  }
  const sessionId = normalizeIdentityPart(meta.id);
  if (sessionId) return boundSessionIdentityKey(source, `${source}:id:${sessionId}`);

  if (source === "codex") {
    const rolloutId = extractCodexRolloutId(fsPath);
    if (rolloutId) return boundSessionIdentityKey(source, `${source}:rollout:${rolloutId}`);
  }

  return boundSessionIdentityKey(source, `${source}:path:${cacheKey}`);
}

function extractCodexRolloutId(fsPath: string): string {
  const base = path.basename(fsPath);
  const match =
    /^rollout-.*-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl(?:\.zst)?$/iu.exec(base);
  return match?.[1]?.toLowerCase() ?? "";
}

function normalizeIdentityPart(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/[\u0000-\u001f\u007f]/gu, "").toLowerCase();
}
