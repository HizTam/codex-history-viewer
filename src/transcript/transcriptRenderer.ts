import { isClaudeTaskNotificationRecord, projectClaudeTaskNotification } from "../chat/claudeTaskNotification";
import { isClaudeVoiceCallRecord, projectClaudeVoiceCall, readClaudeVoiceCallLegacyPresentation } from "../chat/claudeVoiceCall";
import { extractClaudeSystemReminder } from "../chat/claudeSystemReminder";
import { isClaudeCompactSummaryRecord } from "../chat/claudeCompactSummary";
import { extractClaudeProgress } from "../chat/claudeProgress";
import { getClaudeAdvisorStatusLabel, isClaudeAdvisorBlock, readClaudeAdvisorEvents } from "../chat/claudeAdvisor";
import { isClaudeTranscriptNoticeRecord, readClaudeTranscriptNotice, type ClaudeTranscriptNotice } from "../chat/claudeTranscriptNotice";
import { ClaudeQueuedInputTracker } from "../chat/claudeQueuedInput";
import { renderAntigravityTranscript } from "./antigravityTranscriptRenderer";
import * as path from "node:path";
import { t } from "../i18n";
import { extractClaudeTerminalOutput } from "../chat/claudeTerminalOutput";
import { normalizeWhitespace } from "../utils/textUtils";
import { tryReadSessionMeta } from "../sessions/sessionSummary";
import type { SessionSource, SessionSummary } from "../sessions/sessionTypes";
import { normalizeCodexHistoryId, readSessionJsonlRecords } from "../sessions/codexHistoryBase";
import { readCodexAnswerRestriction } from "../sessions/codexAnswerVisibility";
import { formatYmdHmInTimeZone, formatYmdHmsInTimeZone } from "../utils/dateUtils";
import {
  buildAttachmentSummaryLines,
  detectClaudeMaterializedMessageRole,
  extractClaudeMessageContent,
  extractClaudeRequestInterruptionContent,
  extractCodexMessageContent,
  hasSuppressedInputAudioImageCandidate,
  extractCodexProtocolContextText,
  selectClaudeControlContent,
} from "../chat/chatAttachments";
import { createClaudePastedPromptResolver, type ClaudePastedPromptResolver } from "../chat/claudePastedPrompt";
import {
  extractClaudeCrossSessionMessage,
  isClaudeCrossSessionInboundRecord,
} from "../chat/claudeCrossSessionMessage";
import {
  extractCodexToolOutput,
  projectCodexStandaloneResponseItem,
} from "../chat/codexResponseItems";
import {
  normalizeCodexCorrelationId,
  isCodexCompanionPageRecord,
  readCodexAsyncQuestionMessage,
  readCodexControlToolKind,
  readCodexRolloutRecordKind,
} from "../sessions/codexRolloutCompatibility";

interface CodexTranscriptState {
  readonly seenAsyncQuestionIds: Set<string>;
  readonly suppressedControlCallIds: Set<string>;
}

// Line ranges are zero-based and end-exclusive, matching TextDocument.lineAt.
export type TranscriptLiteralLineRange = readonly [start: number, end: number];

export interface TranscriptRenderResult {
  content: string;
  messageLineMap: Map<number, number>;
  literalLineRanges?: readonly TranscriptLiteralLineRange[];
  codexSessionId?: string;
}

// Reads session JSONL and renders the session transcript as Markdown.
export async function renderTranscript(
  fsPath: string,
  options: {
    claudeSessionsRoot?: string;
    timeZone: string;
    annotation?: { tags?: readonly string[]; note?: string };
    locationLabel?: string;
    displayCwd?: string | null;
    expectedCodexThreadId?: string;
    sessionInventory?: readonly SessionSummary[];
  },
): Promise<TranscriptRenderResult> {
  if (path.extname(fsPath).toLowerCase() === ".db") return renderAntigravityTranscript(fsPath, options);
  const timeZone = options.timeZone;

  const lines: string[] = [];
  const messageLineMap = new Map<number, number>();

  const meta = await tryReadSessionMeta(fsPath);
  if (options.expectedCodexThreadId !== undefined &&
      (meta?.historySource !== "codex" || normalizeCodexHistoryId(meta.id) !== options.expectedCodexThreadId)) {
    throw new Error("The Codex conversation does not match the link target.");
  }
  const historySource = detectHistorySource(meta?.historySource, fsPath);
  const pastedPromptResolver = historySource === "claude" ? await createClaudePastedPromptResolver(fsPath) : undefined;

  lines.push(`# ${historySource === "claude" ? "Claude Code" : "Codex"} Session`);
  lines.push(``);
  lines.push(`- File: \`${fsPath}\``);
  lines.push(`- History Source: \`${historySource}\``);
  if (options.locationLabel) lines.push(`- Location: \`${options.locationLabel}\``);
  if (meta?.timestampIso) lines.push(`- Start: \`${formatIsoToLocal(meta.timestampIso, timeZone, { withSeconds: false })}\``);
  if (meta?.cwd) lines.push(`- CWD: \`${meta.cwd}\``);
  const displayCwd = typeof options.displayCwd === "string" ? options.displayCwd.trim() : "";
  if (displayCwd && meta?.cwd && displayCwd !== meta.cwd) lines.push(`- Display CWD: \`${displayCwd}\``);
  if (meta?.originator) lines.push(`- Originator: \`${meta.originator}\``);
  if (meta?.cliVersion) lines.push(`- CLI: \`${meta.cliVersion}\``);
  if (meta?.modelProvider) lines.push(`- Model Provider: \`${meta.modelProvider}\``);
  if (meta?.source) lines.push(`- Source: \`${meta.source}\``);
  const tags = Array.isArray(options.annotation?.tags)
    ? options.annotation!.tags.map((tag) => String(tag ?? "").trim()).filter((tag) => tag.length > 0)
    : [];
  const note = typeof options.annotation?.note === "string" ? options.annotation.note.trim() : "";
  if (tags.length > 0) lines.push(`- Tags: ${tags.map((tag) => `\`#${tag}\``).join(", ")}`);
  if (note) lines.push(`- Note: ${note}`);
  lines.push(``);
  lines.push(`---`);
  lines.push(``);

  let msgIndex = 0;
  let lastToolCallId: string | undefined;
  const claudeThinkingState: { durationMs?: number } = {};
  const queuedInputs = new ClaudeQueuedInputTracker();
  const queuedChunks = new Map<number, string>();
  const seenClaudeNotices = new Set<string>();
  const literalChunks = new Map<number, number>();
  const codexState: CodexTranscriptState = {
    seenAsyncQuestionIds: new Set(),
    suppressedControlCallIds: new Set(),
  };

  for await (const record of readSessionJsonlRecords(fsPath, historySource, {
    claudeSessionsRoot: options.claudeSessionsRoot,
    applyCodexRollbacks: true,
    sessionInventory: options.sessionInventory,
  })) {
    const obj = record.value;
    if (historySource === "claude" && !isClaudeVoiceCallRecord(obj)) {
      const input = queuedInputs.accept(obj, record.lineIndex);
      if (input) {
        claudeThinkingState.durationMs = undefined;
        queuedChunks.set(lines.length, input.inputId);
        const timestamp = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
        lines.push(`## ${t("chat.claudeQueuedInput")}${timestamp ? ` (${formatIsoToLocal(timestamp, timeZone, { withSeconds: true })})` : ""}\n\n${input.body}\n`);
        continue;
      }
      if (isClaudeTranscriptNoticeRecord(obj)) {
        const notice = readClaudeTranscriptNotice(obj, seenClaudeNotices);
        if (obj.type === "system") claudeThinkingState.durationMs = undefined;
        if (notice) appendClaudeTranscriptNotice(lines, notice, timeZone, literalChunks);
        continue;
      }
    }
    if (obj?.type === "system" && !isClaudeVoiceCallRecord(obj)) claudeThinkingState.durationMs = undefined;

    const codexResult = await renderCodexRecord(lines, messageLineMap, {
      obj,
      timeZone,
      msgIndex,
      lastToolCallId,
      state: codexState,
    });
    if (codexResult.handled) {
      msgIndex = codexResult.msgIndex;
      lastToolCallId = codexResult.lastToolCallId;
      continue;
    }

    const claudeResult = await renderClaudeRecord(lines, messageLineMap, {
      obj,
      lineIndex: record.lineIndex,
      thinkingState: claudeThinkingState,
      timeZone,
      msgIndex,
      lastToolCallId,
      pastedPromptResolver,
    });
    if (claudeResult.handled) {
      msgIndex = claudeResult.msgIndex;
      lastToolCallId = claudeResult.lastToolCallId;
    }
  }

  if (msgIndex === 0 && literalChunks.size === 0 && !Array.from(queuedChunks.values()).some((id) => queuedInputs.isVisible(id))) {
    lines.push(`(no user/assistant messages)`);
    lines.push(``);
  }

  // Bodies, progress and tool arguments can contain embedded newlines inside one array entry.
  // Translate recorded chunk positions to actual Markdown lines in one linear pass.
  const messageByChunk = new Map(Array.from(messageLineMap, ([messageIndex, chunkLine]) => [chunkLine - 1, messageIndex]));
  let renderedLine = 1;
  const visibleLines: string[] = [];
  const literalLineRanges: TranscriptLiteralLineRange[] = [];
  for (const [chunkIndex, chunk] of lines.entries()) {
    const inputId = queuedChunks.get(chunkIndex);
    if (inputId && !queuedInputs.isVisible(inputId)) continue;
    // Count the same line breaks the virtual document will display, including mixed-EOL tool output.
    const normalizedChunk = chunk.replace(/\r\n?/gu, "\n");
    visibleLines.push(normalizedChunk);
    const literalLineCount = literalChunks.get(chunkIndex);
    if (literalLineCount) literalLineRanges.push([renderedLine - 1, renderedLine - 1 + literalLineCount]);
    const messageIndex = messageByChunk.get(chunkIndex);
    if (messageIndex !== undefined) messageLineMap.set(messageIndex, renderedLine);
    renderedLine += 1;
    for (let offset = normalizedChunk.indexOf("\n"); offset >= 0; offset = normalizedChunk.indexOf("\n", offset + 1)) renderedLine += 1;
  }
  return { content: visibleLines.join("\n"), messageLineMap, ...(literalLineRanges.length ? { literalLineRanges } : {}),
    ...(historySource === "codex" ? { codexSessionId: normalizeCodexHistoryId(meta?.id) } : {}) };
}

function appendClaudeTranscriptNotice(
  lines: string[],
  notice: ClaudeTranscriptNotice,
  timeZone: string,
  literalChunks: Map<number, number>,
): void {
  lines.push(`## ${notice.kind === "pluginNote" ? t("chat.claudeTranscriptNotice.pluginNote") : t("chat.claudeTranscriptNotice.modelFallback")}`, "");
  if (notice.timestampIso) lines.push(`- ${t("chat.claudeTranscriptNotice.timestamp")} \`${formatIsoToLocal(notice.timestampIso, timeZone, { withSeconds: true })}\``, "");
  let body: string;
  if (notice.kind === "pluginNote") {
    body = notice.body;
  } else {
    const { originalModel, fallbackModel } = notice;
    body = notice.reason === "highDemand" ? t("chat.claudeTranscriptNotice.modelFallback.highDemand", originalModel, fallbackModel)
      : notice.reason === "unavailable" ? t("chat.claudeTranscriptNotice.modelFallback.unavailable", originalModel, fallbackModel)
      : notice.reason === "lastResort" ? t("chat.claudeTranscriptNotice.modelFallback.lastResort", originalModel, fallbackModel)
      : t("chat.claudeTranscriptNotice.modelFallback.other", originalModel, fallbackModel);
  }
  const start = lines.length;
  appendPlainTextCodeBlock(lines, body);
  literalChunks.set(start, lines.length - start - 1);
  if (notice.kind === "pluginNote" && notice.truncated) lines.push(t("chat.crossSession.truncated"), "");
}

async function renderCodexRecord(
  lines: string[],
  messageLineMap: Map<number, number>,
  params: {
    obj: any;
    timeZone: string;
    msgIndex: number;
    lastToolCallId?: string;
    state: CodexTranscriptState;
  },
): Promise<{ handled: boolean; msgIndex: number; lastToolCallId?: string }> {
  const { obj, timeZone, state } = params;
  let { msgIndex, lastToolCallId } = params;

  const restricted = readCodexAnswerRestriction(obj);
  if (restricted) {
    const question = restricted.kind === "event" ? restricted.asyncQuestion : undefined;
    if (question && state.seenAsyncQuestionIds.has(question.itemId)) return { handled: true, msgIndex, lastToolCallId };
    if (question) state.seenAsyncQuestionIds.add(question.itemId);
    if (restricted.kind === "message" ? restricted.transcriptIndex : question?.hadText) {
      msgIndex += 1;
      messageLineMap.set(msgIndex, lines.length + 1);
      lines.push(`## [#${msgIndex}] Assistant`, "", t("chat.codexAnswer.restricted"), "");
      lastToolCallId = undefined;
    }
    return { handled: true, msgIndex, lastToolCallId };
  }
  if (isCodexCompanionPageRecord(obj)) return { handled: true, msgIndex, lastToolCallId };
  const asyncQuestion = readCodexAsyncQuestionMessage(obj);
  if (asyncQuestion) {
    if (state.seenAsyncQuestionIds.has(asyncQuestion.itemId)) {
      return { handled: true, msgIndex, lastToolCallId };
    }
    state.seenAsyncQuestionIds.add(asyncQuestion.itemId);
    const text = normalizeWhitespace(asyncQuestion.text);
    if (!text) return { handled: true, msgIndex, lastToolCallId };
    msgIndex += 1;
    messageLineMap.set(msgIndex, lines.length + 1);
    lines.push(`## [#${msgIndex}] Assistant`);
    const ts = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
    if (ts) lines.push(`- Timestamp: \`${formatIsoToLocal(ts, timeZone, { withSeconds: true })}\``);
    lines.push("");
    appendMessageBodyLines(lines, [], text);
    return { handled: true, msgIndex, lastToolCallId: undefined };
  }

  const recordKind = readCodexRolloutRecordKind(obj);
  if (recordKind && recordKind !== "response_item") {
    return { handled: true, msgIndex, lastToolCallId };
  }
  if (obj?.type !== "response_item") return { handled: false, msgIndex, lastToolCallId };

  if (obj?.payload?.type === "message") {
    const role = obj?.payload?.role;
    if (role !== "user" && role !== "assistant" && role !== "developer") {
      return { handled: true, msgIndex, lastToolCallId };
    }

    const content = obj?.payload?.content;
    const protocolText = role === "user" ? extractCodexProtocolContextText(content) : null;
    const extracted = protocolText === null
      ? await extractCodexMessageContent(content, undefined, { enabled: false }, { role })
      : { text: protocolText, attachments: [] };
    const text = protocolText ?? normalizeWhitespace(extracted.text);
    const attachmentLines = buildAttachmentSummaryLines(extracted.attachments);
    if (!text && attachmentLines.length === 0) {
      if (hasSuppressedInputAudioImageCandidate(obj?.payload?.content)) {
        if (role === "user" || role === "assistant") msgIndex += 1;
        lastToolCallId = undefined;
      }
      return { handled: true, msgIndex, lastToolCallId };
    }

    const ts = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
    const ctx = protocolText !== null || (role !== "assistant" && isBoilerplateUserMessage(text)) ? " (context)" : "";

    if (role === "user" || role === "assistant") {
      msgIndex += 1;
      messageLineMap.set(msgIndex, lines.length + 1);
      lines.push(`## [#${msgIndex}] ${capitalize(role)}${ctx}`);
    } else {
      lines.push(`## ${capitalize(role)}${ctx}`);
    }
    if (ts) lines.push(`- Timestamp: \`${formatIsoToLocal(ts, timeZone, { withSeconds: true })}\``);
    lines.push(``);
    appendMessageBodyLines(lines, attachmentLines, text);
    lastToolCallId = undefined;
    return { handled: true, msgIndex, lastToolCallId };
  }

  if (obj?.payload?.type === "function_call" || obj?.payload?.type === "custom_tool_call") {
    if (readCodexControlToolKind(obj)) {
      const callId = normalizeCodexCorrelationId(obj?.payload?.call_id);
      if (callId) state.suppressedControlCallIds.add(callId);
      return { handled: true, msgIndex, lastToolCallId: undefined };
    }
    const payloadType = obj.payload.type;
    const name =
      typeof obj?.payload?.name === "string"
        ? obj.payload.name
        : payloadType === "custom_tool_call"
          ? "custom_tool_call"
          : "function_call";
    const callId = typeof obj?.payload?.call_id === "string" ? obj.payload.call_id : undefined;
    const argsRaw =
      payloadType === "custom_tool_call"
        ? typeof obj?.payload?.input === "string"
          ? obj.payload.input
          : ""
        : typeof obj?.payload?.arguments === "string"
          ? obj.payload.arguments
          : "";
    const args = formatJsonIfPossible(argsRaw) ?? argsRaw;
    const ts = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;

    lines.push(`## [tool] ${name}`);
    if (callId) lines.push(`- Call ID: \`${callId}\``);
    if (ts) lines.push(`- Timestamp: \`${formatIsoToLocal(ts, timeZone, { withSeconds: true })}\``);
    lines.push(``);
    if (args) {
      lines.push(`### Arguments`);
      lines.push(looksLikeJson(args) ? "```json" : "```");
      lines.push(args);
      lines.push("```");
      lines.push(``);
    }
    lastToolCallId = callId;
    return { handled: true, msgIndex, lastToolCallId };
  }

  if (obj?.payload?.type === "function_call_output" || obj?.payload?.type === "custom_tool_call_output") {
    const normalizedCallId = normalizeCodexCorrelationId(obj?.payload?.call_id);
    if (normalizedCallId && state.suppressedControlCallIds.has(normalizedCallId)) {
      return { handled: true, msgIndex, lastToolCallId };
    }
    const callId = typeof obj?.payload?.call_id === "string" ? obj.payload.call_id : undefined;
    const extracted = await extractCodexToolOutput(obj?.payload?.output, undefined, { enabled: false });
    const outRaw = extracted.text;
    const out = formatJsonIfPossible(outRaw) ?? outRaw;
    const attachmentLines = buildAttachmentSummaryLines(extracted.attachments);
    const ts = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;

    if (callId && lastToolCallId && callId === lastToolCallId) {
      lines.push(`### Output`);
    } else {
      lines.push(`## [tool output]`);
      if (callId) lines.push(`- Call ID: \`${callId}\``);
      if (ts) lines.push(`- Timestamp: \`${formatIsoToLocal(ts, timeZone, { withSeconds: true })}\``);
      lines.push(``);
      lines.push(`### Output`);
    }
    for (const attachmentLine of attachmentLines) lines.push(attachmentLine);
    if (attachmentLines.length > 0 && out) lines.push("");
    if (out) {
      lines.push(looksLikeJson(out) ? "```json" : "```");
      lines.push(out);
      lines.push("```");
    }
    lines.push(``);
    return { handled: true, msgIndex, lastToolCallId };
  }

  const standalone = await projectCodexStandaloneResponseItem(obj?.payload, { enabled: false });
  if (standalone) {
    const ts = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
    lines.push(`## [tool] ${standalone.name}`);
    if (standalone.callId) lines.push(`- Call ID: \`${standalone.callId}\``);
    if (ts) lines.push(`- Timestamp: \`${formatIsoToLocal(ts, timeZone, { withSeconds: true })}\``);
    if (standalone.execution?.status) lines.push(`- Status: \`${standalone.execution.status}\``);
    lines.push(``);

    const args = standalone.argumentsText
      ? formatJsonIfPossible(standalone.argumentsText) ?? standalone.argumentsText
      : "";
    if (args) {
      lines.push(`### Arguments`);
      lines.push(looksLikeJson(args) ? "```json" : "```");
      lines.push(args);
      lines.push("```");
      lines.push(``);
    }

    const attachmentLines = buildAttachmentSummaryLines(standalone.attachments);
    if (attachmentLines.length > 0) {
      lines.push(`### Output`);
      for (const attachmentLine of attachmentLines) lines.push(attachmentLine);
      lines.push(``);
    }
    lastToolCallId = standalone.callId;
    return { handled: true, msgIndex, lastToolCallId };
  }

  return { handled: true, msgIndex, lastToolCallId };
}

async function renderClaudeRecord(
  lines: string[],
  messageLineMap: Map<number, number>,
  params: {
    obj: any;
    lineIndex: number;
    thinkingState: { durationMs?: number };
    timeZone: string;
    msgIndex: number;
    lastToolCallId?: string;
    pastedPromptResolver?: ClaudePastedPromptResolver;
  },
): Promise<{ handled: boolean; msgIndex: number; lastToolCallId?: string }> {
  const { obj, timeZone } = params;
  let { msgIndex, lastToolCallId } = params;

  if (isClaudeVoiceCallRecord(obj)) {
    const legacy = await readClaudeVoiceCallLegacyPresentation(obj);
    const voice = projectClaudeVoiceCall(obj, params.lineIndex)!;
    msgIndex += legacy.messageIncrement;
    if (legacy.messageIncrement) messageLineMap.set(msgIndex, lines.length + 1);
    lines.push(`## ${t("chat.claudeVoiceCall.title")}`, "", t("chat.claudeVoiceCall.description"), "");
    if (voice.timestampIso) lines.push(`- Timestamp: \`${formatIsoToLocal(voice.timestampIso, timeZone, { withSeconds: true })}\``, "");
    if (voice.invalidContent) lines.push(t("chat.claudeVoiceCall.unavailable"), "");
    else appendPlainTextCodeBlock(lines, voice.body);
    if (voice.truncated) lines.push(t("chat.crossSession.truncated"), "");
    return { handled: true, msgIndex, lastToolCallId };
  }

  const role = detectClaudeMessageRole(obj);
  if (!role) return { handled: false, msgIndex, lastToolCallId };

  if (role === "user") params.thinkingState.durationMs = undefined;

  if (isClaudeCrossSessionInboundRecord(obj)) {
    msgIndex += 1;
    const crossSessionMessage = extractClaudeCrossSessionMessage(obj);
    if (!crossSessionMessage) return { handled: true, msgIndex, lastToolCallId };

    messageLineMap.set(msgIndex, lines.length + 1);
    lines.push(`## [#${msgIndex}] Cross-session message`);
    const ts = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
    if (ts) lines.push(`- Timestamp: \`${formatIsoToLocal(ts, timeZone, { withSeconds: true })}\``);
    if (crossSessionMessage.senderName) {
      lines.push(`- From: ${escapeMarkdownInline(crossSessionMessage.senderName)}`);
    }
    lines.push("");
    appendPlainTextCodeBlock(lines, crossSessionMessage.body);
    lastToolCallId = undefined;
    return { handled: true, msgIndex, lastToolCallId };
  }

  if (isClaudeTaskNotificationRecord(obj)) {
    msgIndex += 1;
    messageLineMap.set(msgIndex, lines.length + 1);
    lines.push(`## [#${msgIndex}] ${t("chat.notification.task.title")}`, "");
    const notification = projectClaudeTaskNotification(obj);
    appendPlainTextCodeBlock(lines, notification.body);
    if (notification.truncated) lines.push(t("chat.crossSession.truncated"), "");
    return { handled: true, msgIndex, lastToolCallId: undefined };
  }

  const reminder = extractClaudeSystemReminder(obj);
  if (reminder) {
    msgIndex += 1;
    messageLineMap.set(msgIndex, lines.length + 1);
    lines.push(`## [#${msgIndex}] ${t("chat.systemReminder.title")}`, "");
    appendPlainTextCodeBlock(lines, reminder.body);
    if (reminder.truncated) lines.push(t("chat.crossSession.truncated"), "");
    return { handled: true, msgIndex, lastToolCallId: undefined };
  }

  const rawContent = getClaudeMessageContent(obj);
  const parsed = parseClaudeMessageContent(rawContent);
  const pastedPrompt = role === "user" ? await params.pastedPromptResolver?.resolve(obj, rawContent) : undefined;
  const controlContent = selectClaudeControlContent(rawContent, pastedPrompt);
  const interruption = role === "user" ? extractClaudeRequestInterruptionContent(controlContent, obj) : null;
  if (interruption) {
    const title = interruption.reason === "sessionEnded" ? t("chat.systemEvent.interrupted.sessionEndedTitle")
      : interruption.reason === "agentProcessEnded" ? t("chat.systemEvent.interrupted.agentProcessEndedTitle")
        : interruption.scope === "toolUse" ? t("chat.systemEvent.interrupted.toolUseTitle") : t("chat.systemEvent.interrupted.title");
    const description = interruption.reason === "sessionEnded" ? t("chat.systemEvent.interrupted.sessionEndedDescription")
      : interruption.reason === "agentProcessEnded" ? t("chat.systemEvent.interrupted.agentProcessEndedDescription")
        : t("chat.systemEvent.interrupted.description");
    lines.push(`## ${title}`, "");
    const ts = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
    if (ts) lines.push(`- Timestamp: \`${formatIsoToLocal(ts, timeZone, { withSeconds: true })}\``, "");
    lines.push(description, "");
    return { handled: true, msgIndex, lastToolCallId: undefined };
  }
  const terminalOutput = extractClaudeTerminalOutput(obj, controlContent);
  if (terminalOutput) {
    msgIndex += 1;
    messageLineMap.set(msgIndex, lines.length + 1);
    lines.push(`## [#${msgIndex}] ${t("chat.terminalOutput.title")}`);
    const ts = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
    if (ts) lines.push(`- Timestamp: \`${formatIsoToLocal(ts, timeZone, { withSeconds: true })}\``);
    for (const key of ["stdout", "stderr", "exitCode"] as const) {
      const value = terminalOutput[key];
      if (value === undefined) continue;
      lines.push("", `### ${t(`chat.terminalOutput.${key}`)}`, "");
      appendPlainTextCodeBlock(lines, value);
    }
    if (terminalOutput.truncated) lines.push(t("chat.terminalOutput.truncated"), "");
    return { handled: true, msgIndex, lastToolCallId: undefined };
  }
  const extracted = await extractClaudeMessageContent(rawContent, undefined, { enabled: false }, { role, pastedPrompt, record: obj });
  const text = normalizeWhitespace(extracted.text);
  const attachmentLines = buildAttachmentSummaryLines(extracted.attachments);
  const ts = typeof obj?.timestamp === "string" ? obj.timestamp : undefined;
  const progress = extractClaudeProgress(obj, params.lineIndex);
  const advisorEvents = role === "assistant" ? readClaudeAdvisorEvents(obj) : [];
  const advisorMillis = advisorEvents.length && ts && ts.length <= 128 ? Date.parse(ts) : NaN;
  const advisorTimestamp = Number.isFinite(advisorMillis) ? new Date(advisorMillis).toISOString() : undefined;
  let progressCursor = 0;
  let advisorCursor = 0;
  const addThinkingDuration = (duration: number | undefined): void => {
    if (duration === undefined) return;
    const total = (params.thinkingState.durationMs ?? 0) + duration;
    if (Number.isFinite(total) && total <= Number.MAX_SAFE_INTEGER) params.thinkingState.durationMs = total;
  };
  const appendThinkingDuration = (duration?: number): void => {
    addThinkingDuration(duration);
    if (params.thinkingState.durationMs === undefined) return;
    lines.push(t("chat.claudeProgress.duration", String(Math.round(params.thinkingState.durationMs / 1000))), "");
    params.thinkingState.durationMs = undefined;
  };
  // Preserve block order and carry empty thinking time to the next exported output once.
  const appendAnnotationsThrough = (blockIndex: number): void => {
    while (true) {
      const entry = progress[progressCursor];
      const advisor = advisorEvents[advisorCursor];
      if (advisor && advisor.blockIndex <= blockIndex && (!entry || advisor.blockIndex < entry.blockIndex)) {
        advisorCursor += 1;
        lines.push(`## [tool] ${t("chat.claudeAdvisor.title")}`);
        if (advisorTimestamp) lines.push(`- Timestamp: \`${formatIsoToLocal(advisorTimestamp, timeZone, { withSeconds: true })}\``);
        lines.push("", getClaudeAdvisorStatusLabel(advisor.status), "");
        lastToolCallId = undefined;
        continue;
      }
      if (!entry || entry.blockIndex > blockIndex) return;
      progressCursor += 1;
      if (entry.kind === "thinking" && !entry.body) {
        addThinkingDuration(entry.durationMs);
        continue;
      }
      lines.push(`## ${t(`chat.claudeProgress.${entry.kind}`)}`, "");
      if (ts) lines.push(`- Timestamp: \`${formatIsoToLocal(ts, timeZone, { withSeconds: true })}\``, "");
      appendThinkingDuration(entry.durationMs);
      if (entry.body) appendMessageBodyLines(lines, [], entry.body);
      lastToolCallId = undefined;
    }
  };
  const firstTextBlock = (progress.length > 0 || advisorEvents.length > 0) && Array.isArray(rawContent)
    ? rawContent.findIndex((block: any) => typeof block?.text === "string" && block.text.trim() && !isClaudeAdvisorBlock(block)) : -1;
  const toolBlockIndexes = Array.isArray(rawContent)
    ? rawContent.flatMap((block: any, index: number) => block?.type === "tool_use" ? [index] : []) : [];

  let messagePending = !!text || attachmentLines.length > 0;
  const appendMessageThrough = (blockIndex: number): void => {
    if (!messagePending || firstTextBlock > blockIndex) return;
    messagePending = false;
    appendAnnotationsThrough(firstTextBlock);
    const ctx = role !== "assistant" && (isBoilerplateUserMessage(text) || isClaudeCompactSummaryRecord(obj)) ? " (context)" : "";
    msgIndex += 1;
    messageLineMap.set(msgIndex, lines.length + 1);
    lines.push(`## [#${msgIndex}] ${capitalize(role)}${ctx}`);
    if (ts) lines.push(`- Timestamp: \`${formatIsoToLocal(ts, timeZone, { withSeconds: true })}\``);
    lines.push(``);
    appendThinkingDuration();
    appendMessageBodyLines(lines, attachmentLines, text);
    lastToolCallId = undefined;
  };

  for (const [toolCallIndex, toolCall] of parsed.toolCalls.entries()) {
    appendMessageThrough(toolBlockIndexes[toolCallIndex] ?? Number.POSITIVE_INFINITY);
    appendAnnotationsThrough(toolBlockIndexes[toolCallIndex] ?? Number.POSITIVE_INFINITY);
    const name = normalizeWhitespace(toolCall.name ?? "") || "tool_use";
    const callId = toolCall.callId;
    const args = formatJsonIfPossible(toolCall.argumentsText ?? "") ?? (toolCall.argumentsText ?? "");

    lines.push(`## [tool] ${name}`);
    if (callId) lines.push(`- Call ID: \`${callId}\``);
    if (ts) lines.push(`- Timestamp: \`${formatIsoToLocal(ts, timeZone, { withSeconds: true })}\``);
    lines.push(``);
    appendThinkingDuration();
    if (args) {
      const blockKind = looksLikeJson(args) ? "json" : "";
      lines.push(`### Arguments`);
      lines.push(blockKind ? `\`\`\`${blockKind}` : "```");
      lines.push(args);
      lines.push("```");
      lines.push(``);
    }
    lastToolCallId = callId;
  }

  appendMessageThrough(Number.POSITIVE_INFINITY);
  appendAnnotationsThrough(Number.POSITIVE_INFINITY);

  for (const toolResult of parsed.toolResults) {
    const callId = toolResult.callId;
    const outRaw = toolResult.outputText ?? "";
    const out = formatJsonIfPossible(outRaw) ?? outRaw;
    if (!normalizeWhitespace(out)) continue;

    if (callId && lastToolCallId && callId === lastToolCallId) {
      lines.push(`### Output`);
    } else {
      lines.push(`## [tool output]`);
      if (callId) lines.push(`- Call ID: \`${callId}\``);
      if (ts) lines.push(`- Timestamp: \`${formatIsoToLocal(ts, timeZone, { withSeconds: true })}\``);
      lines.push(``);
      lines.push(`### Output`);
    }
    const blockKind = looksLikeJson(out) ? "json" : "";
    lines.push(blockKind ? `\`\`\`${blockKind}` : "```");
    lines.push(out);
    lines.push("```");
    lines.push(``);
  }


  return { handled: true, msgIndex, lastToolCallId };
}

function appendMessageBodyLines(lines: string[], attachmentLines: readonly string[], text: string): void {
  for (const line of attachmentLines) lines.push(line);
  if (attachmentLines.length > 0 && text) lines.push("");
  if (text) lines.push(text);
  lines.push("");
}

function appendPlainTextCodeBlock(lines: string[], text: string): void {
  for (const line of text.split("\n")) lines.push(`    ${line}`);
  lines.push("");
}

function escapeMarkdownInline(value: string): string {
  const specialCharacters = "\\`*_{}[]<>()#+-.!|>";
  return Array.from(value, (character) => specialCharacters.includes(character) ? `\\${character}` : character).join("");
}

function parseClaudeMessageContent(content: unknown): {
  messageText: string;
  toolCalls: Array<{ callId?: string; name?: string; argumentsText?: string }>;
  toolResults: Array<{ callId?: string; outputText?: string }>;
} {
  if (typeof content === "string") {
    return { messageText: content, toolCalls: [], toolResults: [] };
  }
  const items = Array.isArray(content) ? content : content && typeof content === "object" ? [content] : null;
  if (!items) {
    return { messageText: "", toolCalls: [], toolResults: [] };
  }

  const messageTexts: string[] = [];
  const toolCalls: Array<{ callId?: string; name?: string; argumentsText?: string }> = [];
  const toolResults: Array<{ callId?: string; outputText?: string }> = [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const type = typeof (item as { type?: unknown }).type === "string" ? (item as { type: string }).type : "";

    if (type === "text" || type === "input_text" || type === "output_text") {
      const text = typeof (item as { text?: unknown }).text === "string" ? (item as { text: string }).text : "";
      if (text) messageTexts.push(text);
      continue;
    }

    if (type === "tool_use") {
      const callId =
        typeof (item as { id?: unknown }).id === "string"
          ? (item as { id: string }).id
          : typeof (item as { tool_use_id?: unknown }).tool_use_id === "string"
            ? (item as { tool_use_id: string }).tool_use_id
            : undefined;
      const name = typeof (item as { name?: unknown }).name === "string" ? (item as { name: string }).name : undefined;
      const input = (item as { input?: unknown }).input;
      const argumentsText =
        typeof input === "string" ? input : input !== undefined ? safeJsonStringify(input) : undefined;
      toolCalls.push({ callId, name, argumentsText });
      continue;
    }

    if (type === "tool_result") {
      const callId =
        typeof (item as { tool_use_id?: unknown }).tool_use_id === "string"
          ? (item as { tool_use_id: string }).tool_use_id
          : typeof (item as { id?: unknown }).id === "string"
            ? (item as { id: string }).id
            : undefined;
      const outputText = extractClaudeToolResultText((item as { content?: unknown }).content);
      toolResults.push({ callId, outputText });
      continue;
    }

    if (typeof (item as { text?: unknown }).text === "string") {
      messageTexts.push((item as { text: string }).text);
    }
  }

  return {
    messageText: messageTexts.join(""),
    toolCalls,
    toolResults,
  };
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

function extractClaudeToolResultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const texts: string[] = [];
    for (const item of content) {
      if (typeof item === "string") {
        texts.push(item);
        continue;
      }
      if (item && typeof item === "object") {
        const type = typeof (item as { type?: unknown }).type === "string" ? (item as { type: string }).type : "";
        if (type === "text" || type === "input_text" || type === "output_text") {
          const text = typeof (item as { text?: unknown }).text === "string" ? (item as { text: string }).text : "";
          if (text) {
            texts.push(text);
            continue;
          }
        }
        if (typeof (item as { text?: unknown }).text === "string") {
          texts.push((item as { text: string }).text);
          continue;
        }
      }
      texts.push(safeJsonStringify(item));
    }
    return texts.join("\n");
  }
  if (content === undefined) return "";
  return safeJsonStringify(content);
}

function detectHistorySource(source: SessionSource | undefined, fsPath: string): SessionSource {
  if (source === "codex" || source === "claude") return source;
  return path.basename(fsPath).toLowerCase().startsWith("rollout-") ? "codex" : "claude";
}

function safeJsonStringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function capitalize(s: string): string {
  return s.length > 0 ? `${s[0]!.toUpperCase()}${s.slice(1)}` : s;
}

function isBoilerplateUserMessage(text: string): boolean {
  const t = text.trim();
  if (t.startsWith("<environment_context>")) return true;
  if (t.startsWith("# AGENTS.md instructions")) return true;
  if (t.startsWith("<INSTRUCTIONS>")) return true;
  return false;
}

function formatJsonIfPossible(text: string): string | null {
  const s = (text ?? "").trim();
  if (!s) return null;
  if (!(s.startsWith("{") || s.startsWith("["))) return null;
  try {
    const obj = JSON.parse(s);
    return JSON.stringify(obj, null, 2);
  } catch {
    return null;
  }
}

function looksLikeJson(text: string): boolean {
  const s = text.trim();
  return s.startsWith("{") || s.startsWith("[");
}

function formatIsoToLocal(iso: string, timeZone: string, options: { withSeconds: boolean }): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const d = new Date(ms);
  return options.withSeconds ? formatYmdHmsInTimeZone(d, timeZone) : formatYmdHmInTimeZone(d, timeZone);
}
