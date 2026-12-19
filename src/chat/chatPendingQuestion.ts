import { normalizeFsPathKey } from "../utils/fsUtils";
import { normalizeCodexCorrelationId, readCodexAsyncQuestionMessage } from "../sessions/codexRolloutCompatibility";
import { readCodexQuestionReplies, type CodexAsyncQuestionDefinition } from "../sessions/codexQuestionReplies";
import { readCodexAnswerRestriction } from "../sessions/codexAnswerVisibility";
import { isRecord } from "../storage/sqliteRuntime";
import { getLiveActivityExpiryAtMs, isLiveActivityFresh, sanitizeActivityTimestamp } from "./liveActivity";
import type { ChatTimelineItem } from "./chatTypes";
import type { ChatTimelineRecordInput } from "./chatModelBuilder";
import { extractClaudeRequestInterruptionContent, isCodexTurnAbortedContent } from "./chatAttachments";
import { isClaudeCompactSummaryRecord } from "./claudeCompactSummary";
import { isClaudeInternalUserRecord } from "./claudeTaskNotification";

const MAX_QUESTIONS = 32;
const MAX_QUESTION_TEXT = 16_384;
const MAX_QUESTION_PAYLOAD = 262_144;
const MAX_CLAUDE_LINES = 4_096;

export interface ChatPendingQuestion {
  readonly cards?: readonly {
    readonly messageIndex: number;
    readonly remaining: number;
    readonly total: number;
    readonly expiresAtMs: number;
  }[];
  readonly live?: { readonly questions: readonly CodexAsyncQuestionDefinition[]; readonly expiresAtMs: number };
}

// Keep correlation IDs outside the chat model and its serialized Webview payload.
const codexQuestionIds = new WeakMap<ChatTimelineItem, string>();

export function associateCodexQuestion(item: ChatTimelineItem, id: string): void {
  codexQuestionIds.set(item, id);
}

export function readPendingQuestionDefinitions(value: unknown): readonly CodexAsyncQuestionDefinition[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > MAX_QUESTIONS) return;
  const questions: CodexAsyncQuestionDefinition[] = [];
  let length = 0;
  for (const row of value) {
    if (!isRecord(row) || !isQuestionText(row.title)) return;
    const options = row.options === undefined ? [] : row.options;
    if (!Array.isArray(options) || options.length > 64 || !options.every(isQuestionText)) return;
    length += row.title.length + options.reduce((sum, option) => sum + option.length, 0);
    if (length > MAX_QUESTION_PAYLOAD) return;
    questions.push({ title: row.title, options });
  }
  return questions;
}

function isQuestionText(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_QUESTION_TEXT && !!value.trim();
}

export function pendingQuestionExpiry(timestamp: unknown, now = Date.now()): number | undefined {
  const at = recordTime(timestamp);
  return at !== undefined && at <= now && isLiveActivityFresh(at, now) ? getLiveActivityExpiryAtMs(at) : undefined;
}

function recordTime(value: unknown): number | undefined {
  const timestamp = sanitizeActivityTimestamp(value);
  return timestamp ? Date.parse(timestamp) : undefined;
}

interface CodexWaitingCard {
  callId?: string;
  itemId?: string;
  delivered: boolean;
  at: number;
  questions: readonly CodexAsyncQuestionDefinition[];
  answered: Set<number>;
}

export class CodexPendingQuestionTracker {
  private readonly pathKey: string;
  private lastPhysicalLine = 0;
  private validHeader = false;
  private turn?: { id: string; at: number };
  private questions: CodexWaitingCard[] = [];
  private readonly suppressedIds = new Set<string>();

  constructor(private readonly fsPath: string, private readonly sessionId: string) {
    this.pathKey = normalizeFsPathKey(fsPath);
  }

  observe(record: ChatTimelineRecordInput): void {
    if (!record.isLeaf) return;
    const row = record.value;
    if ((record.sourceFsPath !== this.fsPath && normalizeFsPathKey(record.sourceFsPath) !== this.pathKey) ||
        !isRecord(row) || !isRecord(row.payload)) {
      this.reset();
      return;
    }
    const payload = row.payload;
    const continuous = this.lastPhysicalLine + 1 === record.physicalLineIndex;
    this.lastPhysicalLine = record.physicalLineIndex;
    if (row.type === "session_meta") {
      this.reset();
      this.validHeader = record.physicalLineIndex === 1 && payload.id === this.sessionId;
      return;
    }
    if (!continuous) this.reset();
    if (!this.validHeader) return;
    const eventType = row.type === "event_msg" && typeof payload.type === "string" ? payload.type : undefined;
    if (row.type === "event_msg" && eventType === undefined) return;
    const at = recordTime(row.timestamp);
    const metadata = isRecord(payload.internal_chat_message_metadata_passthrough)
      ? payload.internal_chat_message_metadata_passthrough : undefined;
    const turnId = normalizeCodexCorrelationId(payload.turn_id ?? payload.turnId ?? metadata?.turn_id);
    const threadId = payload.thread_id ?? metadata?.thread_id;
    if (threadId !== undefined && threadId !== this.sessionId) return;

    if (eventType === "task_started") {
      this.reset();
      if (turnId && at !== undefined) this.turn = { id: turnId, at };
      return;
    }
    const turn = this.turn;
    if (!turn) return;
    const responseUserMessage = row.type === "response_item" && payload.type === "message" && payload.role === "user";
    if (responseUserMessage && isCodexTurnAbortedContent(payload.content)) {
      // The interruption marker can be persisted before the structured terminal event.
      const abortedTurnId = normalizeCodexCorrelationId(payload.turn_id ?? payload.turnId ?? row.turn_id ?? row.turnId);
      if (!abortedTurnId || abortedTurnId === turn.id) this.reset();
      return;
    }
    if (turnId && turnId !== turn.id) return;
    if (eventType !== undefined && ["task_complete", "turn_aborted", "thread_rolled_back", "turn_started", "turn_completed", "turn_failed"].includes(eventType)) {
      this.reset();
      return;
    }
    const restriction = eventType !== undefined ? readCodexAnswerRestriction(row) : undefined;
    if (restriction?.kind === "event") {
      if (eventType === "item_completed") {
        const itemId = restriction.asyncQuestion?.itemId ?? (isRecord(payload.item) && payload.item.type === "AgentMessage"
          ? normalizeCodexCorrelationId(payload.item.id) : undefined);
        if (itemId) this.suppressQuestion(itemId);
      } else if (eventType === "agent_message" && payload.delivery === "async") {
        const itemId = isRecord(payload.moderation) ? normalizeCodexCorrelationId(payload.moderation.item_id) : undefined;
        this.suppressQuestion(itemId);
      }
      return;
    }
    if (at === undefined || at < turn.at) return;

    if (row.type === "response_item" && payload.type === "function_call" && payload.name === "request_user_input_async") {
      const callId = normalizeCodexCorrelationId(payload.call_id);
      if (!callId || metadata?.turn_id !== turn.id || typeof payload.arguments !== "string" ||
          payload.arguments.length > MAX_QUESTION_PAYLOAD || this.questions.some(card => card.callId === callId) ||
          this.questions.length >= MAX_QUESTIONS) return this.reset();
      if (this.suppressedIds.has(callId)) return;
      try {
        const args: unknown = JSON.parse(payload.arguments);
        const questions = isRecord(args) && readPendingQuestionDefinitions(args.questions);
        if (!questions) return this.reset();
        this.questions.push({ callId, at, questions, delivered: false, answered: new Set() });
      } catch {
        this.reset();
      }
      return;
    }
    if (eventType === "agent_message" && payload.delivery === "async" && payload.phase === "final_answer") {
      if (turnId !== turn.id && threadId !== this.sessionId) return;
      if (payload.moderation != null) return this.suppressQuestion();
      if (!isQuestionText(payload.message)) return;
      const definitions = readPendingQuestionDefinitions(payload.questions);
      const card = definitions && this.findUniqueCall(definitions, at);
      if (card) card.delivered = true;
      return;
    }
    const persisted = readCodexAsyncQuestionMessage(row);
    if (persisted && (!persisted.turnId || persisted.turnId === turn.id) && persisted.questions?.length) {
      if (this.suppressedIds.has(persisted.itemId)) return;
      const questions = readPendingQuestionDefinitions(persisted.questions);
      if (!questions || this.questions.length >= MAX_QUESTIONS) return this.reset();
      const exact = this.questions.find(card => card.itemId === persisted.itemId || card.callId === persisted.itemId);
      if (exact && JSON.stringify(exact.questions) !== JSON.stringify(questions)) return this.suppressQuestion(persisted.itemId);
      const pending = exact ?? this.findUniqueCall(questions, at);
      if (pending) {
        pending.itemId = persisted.itemId;
        pending.delivered = true;
      } else {
        this.questions.push({ itemId: persisted.itemId, at, questions, delivered: true, answered: new Set() });
      }
      return;
    }

    const userText = eventType === "user_message" ? payload.message
      : eventType === "item_completed" && isRecord(payload.item) && payload.item.type === "UserMessage"
        ? payload.item.content
        : responseUserMessage ? payload.content : undefined;
    if (userText !== undefined) this.observeAnswer(userText);
  }

  reset(): void {
    this.turn = undefined;
    this.questions = [];
    this.suppressedIds.clear();
  }

  private suppressQuestion(itemId?: string): void {
    const matches = (card: CodexWaitingCard) => itemId !== undefined && (card.itemId === itemId || card.callId === itemId);
    const exact = this.questions.some(matches);
    // A restricted item may use a different ID from its live call, so discard ambiguous live candidates.
    const affected = this.questions.filter(card => exact ? matches(card) : !card.itemId);
    if (itemId) this.suppressedIds.add(itemId);
    for (const card of affected) {
      if (card.callId) this.suppressedIds.add(card.callId);
      if (card.itemId) this.suppressedIds.add(card.itemId);
    }
    if (this.suppressedIds.size > MAX_QUESTIONS * 2) return this.reset();
    const discard = new Set(affected);
    this.questions = this.questions.filter(card => !discard.has(card));
  }

  private findUniqueCall(questions: readonly CodexAsyncQuestionDefinition[], at: number): CodexWaitingCard | undefined {
    const signature = JSON.stringify(questions);
    const matches = this.questions.filter(card => !card.itemId && card.at <= at && JSON.stringify(card.questions) === signature);
    return matches.length === 1 ? matches[0] : undefined;
  }

  private observeAnswer(text: unknown): void {
    for (const answer of readCodexQuestionReplies(text) ?? []) {
      for (const card of this.questions) {
        for (const [index, question] of card.questions.entries()) {
          if (question.title !== answer.question) continue;
          if ([card.itemId, card.callId].some(id => id && JSON.stringify(["request_user_input_async", id, index]) === answer.questionItemId)) {
            card.answered.add(index);
          }
        }
      }
    }
  }

  snapshot(items: readonly ChatTimelineItem[], now = Date.now()): ChatPendingQuestion | undefined {
    const pending = this.questions.flatMap(card => {
      const expiresAtMs = getLiveActivityExpiryAtMs(card.at);
      return card.delivered && card.answered.size < card.questions.length && card.at <= now && expiresAtMs && expiresAtMs > now
        ? [{ ...card, expiresAtMs }] : [];
    });
    if (!pending.length) return;
    const byId = new Map(pending.flatMap(card => card.itemId ? [[card.itemId, card] as const] : []));
    const cards = items.flatMap(item => {
      if (item.type !== "message" || item.role !== "assistant" || item.codexAnswerRestricted ||
          typeof item.messageIndex !== "number") return [];
      const id = codexQuestionIds.get(item);
      const card = id && byId.get(id);
      return card ? [{ messageIndex: item.messageIndex, total: card.questions.length,
        remaining: card.questions.length - card.answered.size, expiresAtMs: card.expiresAtMs }] : [];
    });
    const live = pending.filter(card => !card.itemId).at(-1);
    if (!cards.length && !live) return;
    return { ...(cards.length ? { cards } : {}), ...(live ? {
      live: { questions: live.questions.filter((_, i) => !live.answered.has(i)), expiresAtMs: live.expiresAtMs },
    } : {}) };
  }
}

export class ClaudePendingQuestionTracker {
  private readonly owned = new Set<string>();
  private pending?: { readonly id: string; readonly questions: readonly CodexAsyncQuestionDefinition[]; readonly timestamp: unknown };

  constructor(private readonly sessionId: string) {}

  observe(row: unknown): void {
    if (!isRecord(row) || row.sessionId !== this.sessionId || row.isSidechain !== false || row.agentId !== undefined) return;
    const uuid = normalizeCodexCorrelationId(row.uuid);
    const parent = normalizeCodexCorrelationId(row.parentUuid);
    if (!uuid) return;
    if (row.type === "system" && (row.subtype === "compact_boundary" || row.subtype === "stop_hook_summary" && parent && this.owned.has(parent))) {
      return this.reset();
    }
    if (row.isMeta === true || row.forwardedIntent != null || (isRecord(row.attachment) && row.attachment.forwardedIntent != null)) return;
    if (row.type === "attachment" && parent && this.owned.has(parent)) {
      if (this.owned.size >= MAX_CLAUDE_LINES || this.owned.has(uuid)) return this.reset();
      this.owned.add(uuid);
      return;
    }
    if (!isRecord(row.message)) return;
    const content = row.message.content;
    if (row.type === "user" && (isClaudeCompactSummaryRecord(row) || extractClaudeRequestInterruptionContent(content, row))) return this.reset();
    if (row.type === "user" && isClaudeInternalUserRecord(row)) return;
    if (Array.isArray(content) && content.length > MAX_CLAUDE_LINES) return this.reset();
    const blocks = Array.isArray(content) ? content.filter(isRecord) : [];
    const results = blocks.filter(block => block.type === "tool_result");
    const isUser = row.type === "user" && row.message.role === "user";
    const isAssistant = row.type === "assistant" && row.message.role === "assistant";
    const hasUserText = (value: unknown) => typeof value === "string" && /\S/u.test(value);
    if (isUser && !results.length && (hasUserText(content) || blocks.some(block =>
      block.type === "text" && hasUserText(block.text) || block.type === "image" || block.type === "document"))) {
      this.reset();
      this.owned.add(uuid);
      return;
    }
    if (isUser && results.some(result => result.tool_use_id === this.pending?.id)) this.pending = undefined;
    if (isAssistant && (row.message.stop_reason === "end_turn" || row.message.stop_reason === "stop_sequence")) return this.reset();
    if (!parent || !this.owned.has(parent)) return;
    if (this.owned.has(uuid) || this.owned.size >= MAX_CLAUDE_LINES) return this.reset();
    this.owned.add(uuid);
    if (!isAssistant) return;
    const calls = blocks.filter(block => block.type === "tool_use" && block.name === "AskUserQuestion");
    if (!calls.length) return;
    if (calls.length !== 1 || this.pending || row.message.stop_reason !== "tool_use") return this.reset();
    const call = calls[0]!;
    const id = normalizeCodexCorrelationId(call.id);
    const input = isRecord(call.input) ? call.input.questions : undefined;
    if (!id || !Array.isArray(input) || input.length > MAX_QUESTIONS) return this.reset();
    const questions = readPendingQuestionDefinitions(input.map(value => {
      if (!isRecord(value) || !Array.isArray(value.options) || value.options.length > 64) return undefined;
      return { title: value.question, options: value.options.map(option => isRecord(option) ? option.label : undefined) };
    }));
    if (questions) this.pending = { id, questions, timestamp: row.timestamp };
  }

  private reset(): void {
    this.owned.clear();
    this.pending = undefined;
  }

  snapshot(now = Date.now()): ChatPendingQuestion | undefined {
    const pending = this.pending;
    const expiresAtMs = pending && pendingQuestionExpiry(pending.timestamp, now);
    return pending && expiresAtMs !== undefined ? { live: { questions: pending.questions, expiresAtMs } } : undefined;
  }
}
