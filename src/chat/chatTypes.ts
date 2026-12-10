// Data model for the chat-like webview.
import type { ChatToolPresentation } from "../tools/toolTypes";
import type { ClaudeAdvisorStatus } from "./claudeAdvisor";
import type { ClaudeTranscriptNotice } from "./claudeTranscriptNotice";
import type { FilePresentationKind } from "../utils/fileKind";
import type { SessionRootKind, SessionSource } from "../sessions/sessionTypes";

export type ChatRole = "developer" | "user" | "assistant";
export type ChatWebviewPathMode = "recorded" | "relocated";

export interface ChatSessionMeta {
  id?: string;
  timestampIso?: string;
  cwd?: string;
  displayCwd?: string;
  originator?: string;
  cliVersion?: string;
  modelProvider?: string;
  source?: string;
  historySource?: SessionSource;
}

export interface ChatSessionAnnotation {
  tags: string[];
  note: string;
}

export interface ChatSessionLocation {
  archiveState: "active" | "archived";
  rootKind: SessionRootKind;
}

export type ChatTimelineItem =
  | ChatMessageItem
  | ChatCrossSessionMessageItem
  | ChatTaskNotificationItem
  | ChatSystemReminderItem
  | ChatClaudeProgressItem
  | ChatAntigravityProgressItem
  | ChatClaudeQueuedInputItem
  | ChatClaudeVoiceCallItem
  | ChatProtocolContextItem
  | ChatToolItem
  | ChatSystemEventItem
  | ChatUsageItem
  | ChatEnvironmentItem
  | ChatPatchGroupItem
  | ChatNoteItem;

export type ChatTurnStatus = "incomplete" | "completed" | "failed" | "interrupted" | "rolledBack" | "unknown";
export type ChatTurnDisplayStatus = "running" | ChatTurnStatus;

export interface ChatCreditBalance {
  remaining: number;
  recordedAtIso?: string;
}

export interface ChatTurnSummary {
  id: string;
  sequenceNumber: number;
  status: ChatTurnStatus;
  displayStatus?: ChatTurnDisplayStatus;
  creditBalance?: ChatCreditBalance;
  startedAtIso?: string;
  completedAtIso?: string;
  updatedAtIso?: string;
  runningActivityAtIso?: string;
  firstItemIndex?: number;
  lastItemIndex?: number;
  firstMessageIndex?: number;
  lastMessageIndex?: number;
  itemCount: number;
  messageCount: number;
  toolCount: number;
  patchGroupCount: number;
  patchEntryCount: number;
  antigravityChangedFiles?: Readonly<{ count: number; incomplete: boolean }>;
  usageRecordCount: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  tokenAvailability?: Readonly<{ inputTokens: "available" | "partial" | "unavailable"; outputTokens: "available" | "partial" | "unavailable"; totalTokens: "available" | "partial" | "unavailable" }>;
  systemEventCount: number;
}

export type ChatAttachmentStatus = "available" | "unavailable";
export type ChatImageAttachmentStatus = ChatAttachmentStatus;
export type ChatImageAttachmentReason = "unsupported" | "missing" | "tooLarge" | "invalid" | "remote" | "disabled";
export type ChatDocumentAttachmentReason = "unsupported" | "missing" | "tooLarge" | "invalid" | "disabled";
export type ChatDocumentKind = "pdf" | "text" | "generic";
export type ChatFileKind = FilePresentationKind;

// UI-only provenance; label remains the source of filenames and non-UI output.
export type ChatAttachmentDisplayLabel =
  | { kind: "document"; documentKind: ChatDocumentKind }
  | { kind: "fileReference" | "selection" }
  | { kind: "pastedText" | "truncatedText"; id: number; additionalLineCount?: string }
  | { kind: "image"; id: number };

export type ChatAttachment =
  | ChatImageAttachment
  | ChatDocumentAttachment
  | ChatFileReferenceAttachment
  | ChatSelectionReferenceAttachment
  | ChatNotificationAttachment
  | ChatInvokeAttachment;

export interface ChatImageAttachment {
  id?: string;
  type: "image";
  status: ChatImageAttachmentStatus;
  source: "data" | "local" | "reference";
  src?: string;
  dataOmitted?: boolean;
  mimeType?: string;
  label?: string;
  displayLabel?: ChatAttachmentDisplayLabel;
  reason?: ChatImageAttachmentReason;
}

export type ChatDocumentPayload =
  | {
      kind: "text";
      text: string;
    }
  | {
      kind: "base64";
      data: string;
    };

export interface ChatDocumentAttachment {
  id?: string;
  type: "document";
  status: ChatAttachmentStatus;
  documentKind: ChatDocumentKind;
  source: "embeddedBase64" | "embeddedText" | "reference";
  label?: string;
  displayLabel?: ChatAttachmentDisplayLabel;
  mimeType?: string;
  byteLength?: number;
  previewText?: string;
  dataOmitted?: boolean;
  reason?: ChatDocumentAttachmentReason;
  payload?: ChatDocumentPayload;
}

export interface ChatFileReferenceAttachment {
  id?: string;
  type: "fileReference";
  source: "codexFilesMentioned" | "codexFilesPasted" | "claudeIdeOpenedFile" | "claudeSendUserFile" | "antigravity";
  label?: string;
  displayLabel?: ChatAttachmentDisplayLabel;
  path?: string;
  line?: number;
  endLine?: number;
  fileKind?: ChatFileKind;
}

export interface ChatSelectionReferenceAttachment {
  id?: string;
  type: "selectionReference";
  source: "claudeIdeSelection";
  label?: string;
  displayLabel?: ChatAttachmentDisplayLabel;
  path?: string;
  line?: number;
  endLine?: number;
  previewText?: string;
}

export type ChatNotificationStatus = "completed" | "failed" | "running" | "cancelled" | "unknown";

export interface ChatNotificationUsage {
  subagentTokens?: number;
  toolUses?: number;
  durationMs?: number;
}

export interface ChatNotificationAttachment {
  id?: string;
  type: "notification";
  source: "claudeTaskNotification";
  notificationKind: "task";
  taskId?: string;
  toolUseId?: string;
  status: ChatNotificationStatus;
  rawStatus?: string;
  summary?: string;
  note?: string;
  result?: string;
  usage?: ChatNotificationUsage;
  outputFile?: string;
  systemPreamble?: string;
  text?: string;
  details?: ChatNotificationDetails;
}

export interface ChatNotificationRawVariant {
  text: string;
  truncated?: boolean;
}

export interface ChatNotificationDetails {
  stateKey: string;
  taskId?: string;
  toolUseId?: string;
  taskType?: string;
  outputFile?: string;
  rawStatus?: string;
  note?: string;
  event?: string;
  worktreePath?: string;
  worktreeBranch?: string;
  rawVariants?: ChatNotificationRawVariant[];
  omittedVariants?: number;
  truncatedFields?: string[];
  omitted?: boolean;
}

export interface ChatTaskNotificationPresentation {
  stateKey: string;
  entries: Array<Pick<ChatNotificationAttachment, "status" | "summary" | "result" | "usage" | "details">>;
  outsideText?: boolean;
  omitted?: boolean;
}

export interface ChatInvokeParameter {
  name: string;
  value: string;
  truncated?: boolean;
}

export interface ChatInvokeAttachment {
  id?: string;
  type: "invoke";
  source: "claudeInvokeMarkup";
  toolName: string;
  parameters: ChatInvokeParameter[];
  description?: string;
  primaryParameterName?: string;
  primaryParameterPreview?: string;
  harnessPreamble?: string;
  text?: string;
}

export interface ChatMemoryCitationEntry {
  path: string;
  lineStart?: number;
  lineEnd?: number;
  note?: string;
}

export interface ChatMemoryCitation {
  entries: ChatMemoryCitationEntry[];
  rolloutIds: string[];
}

export interface ChatQuestionReply {
  question: string;
  answer: string;
  options?: readonly string[];
  selectedOptionIndex?: number;
}

export interface ChatMessageItem {
  type: "message";
  role: ChatRole;
  // Native Claude record identity is kept in the host and stripped before delivery.
  claudeMessageUuid?: string;
  // 1-based display order for user/assistant (used for search jump). developer is undefined.
  messageIndex?: number;
  turnId?: string;
  timestampIso?: string;
  model?: string;
  effort?: string;
  text: string;
  requestText?: string;
  codexAnswerRestricted?: true;
  // Verified native terminal input remains a user message.
  isTerminalInput?: true;
  isClaudeCompactSummary?: true;
  isCodexEnvironmentContext?: true;
  questionReplies?: readonly ChatQuestionReply[];
  attachments?: ChatAttachment[];
  memoryCitation?: ChatMemoryCitation;
  // Treat large environment/rule messages as "context".
  isContext: boolean;
  bookmarkKey?: string;
  isBookmarked?: boolean;
}

export interface ChatCrossSessionMessageItem {
  type: "crossSessionMessage";
  source: "claude";
  provenance: "peer" | "coordinator";
  messageIndex: number;
  timestampIso?: string;
  senderName?: string;
  body: string;
  truncated?: boolean;
}

export interface ChatTaskNotificationItem {
  type: "taskNotification";
  source: "claude";
  messageIndex?: number;
  notificationId?: string;
  timestampIso?: string;
  body: string;
  truncated?: boolean;
  invalidContent?: boolean;
  presentation?: ChatTaskNotificationPresentation;
}

export interface ChatSystemReminderItem {
  type: "systemReminder";
  source: "claude";
  messageIndex: number;
  timestampIso?: string;
  body: string;
  truncated?: boolean;
}

export interface ChatClaudeProgressItem {
  type: "claudeProgress";
  source: "claude";
  kind: "narration" | "thinking" | "redactedThinking";
  progressId: string;
  body: string;
  // Empty thinking with a duration is hidden timing metadata, not a card or bookmark target.
  durationMs?: number;
  timestampIso?: string;
  turnId?: string;
  // Native identity is host-only, just as it is for ordinary assistant messages.
  claudeMessageUuid?: string;
  bookmarkKey?: string;
  isBookmarked?: boolean;
}

export interface ChatClaudeQueuedInputItem {
  type: "claudeQueuedInput";
  source: "claude";
  inputId: string;
  body: string;
  timestampIso?: string;
  turnId?: string;
  bookmarkKey?: string;
  isBookmarked?: boolean;
}

export interface ChatAntigravityProgressItem {
  type: "antigravityProgress";
  source: "antigravity";
  kind: "thinking" | "redactedThinking" | "queuedInput" | "subagentLaunches";
  progressId: string;
  body: string;
  durationMs?: number;
  launchCount?: number;
  timestampIso?: string;
  turnId?: string;
  bookmarkKey?: string;
  isBookmarked?: boolean;
}

export interface ChatClaudeVoiceCallItem {
  type: "claudeVoiceCall";
  source: "claude";
  voiceCallId: string;
  body: string;
  timestampIso?: string;
  turnId?: string;
  messageIndex?: number;
  truncated?: true;
  invalidContent?: true;
  bookmarkKey?: string;
  isBookmarked?: boolean;
}

export interface ChatProtocolContextItem {
  type: "protocolContext";
  source: "codex" | "claude";
  kind: "sessionStart" | "agentInherited";
  partial?: boolean;
  truncated?: boolean;
  messageIndex: number;
  timestampIso?: string;
  text: string;
}

export interface ChatToolItem {
  type: "tool";
  messageIndex?: number;
  turnId?: string;
  timestampIso?: string;
  name: string;
  callId?: string;
  argumentsText?: string;
  outputText?: string;
  advisor?: { id: string; status: ClaudeAdvisorStatus; truncated?: true };
  attachments?: ChatAttachment[];
  sentFiles?: ChatSentFilesPresentation;
  detailsOmitted?: boolean;
  hasDisplayableDetails?: true; // Nonblank omitted content for an unnamed tool.
  execution?: ChatToolExecution;
  presentation?: ChatToolPresentation;
  bookmarkKey?: string;
  isBookmarked?: boolean;
}

export interface ChatSentFilesPresentation {
  status: "pending" | "success" | "warning" | "error";
  caption?: string;
  notice?: string;
  truncated?: boolean;
}

export interface ChatToolExecution {
  status?: string;
  exitCode?: number;
  durationMs?: number;
  error?: string;
}

export type ChatSystemEventKind = "requestInterrupted" | "localCommandOutput" | "terminalOutput";
export type ChatSystemEventScope = "request" | "toolUse";

export interface ChatSystemEventItem {
  type: "systemEvent";
  kind: ChatSystemEventKind;
  source?: "codex" | "claude";
  scope?: ChatSystemEventScope;
  timestampIso?: string;
  reason?: string;
  durationMs?: number;
  turnId?: string;
  rolledBack?: boolean;
  rolledBackTurns?: number;
  output?: string;
  // Terminal output retains its physical message anchor without becoming a user request.
  messageIndex?: number;
  stdout?: string;
  stderr?: string;
  exitCode?: string;
  truncated?: boolean;
}

export type ChatTokenUsageField =
  | "inputTokens"
  | "cachedInputTokens"
  | "cacheReadInputTokens"
  | "cacheCreationInputTokens"
  | "outputTokens"
  | "reasoningOutputTokens"
  | "totalTokens";

export interface ChatTokenUsage {
  inputTokens?: number;
  cachedInputTokens?: number;
  cacheReadInputTokens?: number;
  cacheCreationInputTokens?: number;
  outputTokens?: number;
  reasoningOutputTokens?: number;
  totalTokens?: number;
  invalidFields?: ChatTokenUsageField[];
}

export interface ChatUsageItem {
  type: "usage";
  messageIndex?: number;
  turnId?: string;
  timestampIso?: string;
  model?: string;
  effort?: string;
  usage: ChatTokenUsage;
  totalUsage?: ChatTokenUsage;
  modelContextWindow?: number;
  serviceTier?: string;
  speed?: string;
  stopReason?: string;
  rateLimits?: ChatRateLimits;
  bookmarkKey?: string;
  isBookmarked?: boolean;
}

export interface ChatRateLimit {
  usedPercent?: number;
  windowMinutes?: number;
  resetsAt?: number;
  resetsInSeconds?: number;
}

export type ChatRateLimitInvalidField =
  | "primary.usedPercent"
  | "primary.windowMinutes"
  | "primary.resetsAt"
  | "primary.resetsInSeconds"
  | "secondary.usedPercent"
  | "secondary.windowMinutes"
  | "secondary.resetsAt"
  | "secondary.resetsInSeconds";

export interface ChatRateLimits {
  primary?: ChatRateLimit;
  secondary?: ChatRateLimit;
  limitId?: string;
  limitName?: string;
  planType?: string;
  reachedType?: string;
  invalidFields?: ChatRateLimitInvalidField[];
}

export interface ChatEnvironmentItem {
  type: "environment";
  messageIndex?: number;
  turnId?: string;
  timestampIso?: string;
  cwd?: string;
  gitBranch?: string;
  gitCommit?: string;
  gitDirty?: boolean;
  bookmarkKey?: string;
  isBookmarked?: boolean;
}

export type ChatPatchChangeType = "create" | "delete" | "move" | "rename" | "update" | "unknown";
export type ChatPatchRowKind = "context" | "add" | "delete" | "modify";

export interface ChatPatchGroupItem {
  type: "patchGroup";
  incomplete?: boolean;
  messageIndex?: number;
  timestampIso?: string;
  turnId?: string;
  bookmarkGroupId?: string;
  entryCount: number;
  totalAdded: number;
  totalRemoved: number;
  statsAvailability?: Readonly<{ added: boolean; removed: boolean }>;
  entries: ChatPatchEntry[];
  bookmarkKey?: string;
  isBookmarked?: boolean;
}

export interface ChatPatchEntry {
  id: string;
  evidence?: "unconfirmed" | "shared";
  incomplete?: boolean;
  callId?: string;
  path: string;
  displayPath: string;
  movePath?: string;
  moveDisplayPath?: string;
  changeType: ChatPatchChangeType;
  added: number;
  removed: number;
  statsAvailability?: Readonly<{ added: boolean; removed: boolean }>;
  detailsOmitted?: boolean;
  hunks: ChatPatchHunk[];
  detailsUnavailable?: "nativeFormat" | "limit";
}

export interface ChatPatchHunk {
  header: string;
  rows: ChatPatchRow[];
}

export interface ChatPatchRow {
  kind: ChatPatchRowKind;
  leftLine?: number;
  leftText: string;
  rightLine?: number;
  rightText: string;
}

export interface ChatNoteItem {
  type: "note";
  noticeKind?: "historyIncomplete" | "antigravityPartial";
  claudeNotice?: ClaudeTranscriptNotice;
  turnId?: string;
  alwaysVisible?: boolean;
  timestampIso?: string;
  title: string;
  text?: string;
  bookmarkKey?: string;
  isBookmarked?: boolean;
}

export interface ChatAntigravityTurnFileDiff {
  readonly path: string;
  readonly stats?: Readonly<{ added: number; removed: number }>;
  readonly rows?: readonly {
    readonly kind: "add" | "delete" | "context";
    readonly text: string;
    readonly noFinalNewline?: true;
  }[];
}

export interface ChatAntigravityTurnFileChanges {
  readonly id: string;
  readonly afterItemIndex: number;
  readonly editItemIndices: readonly number[];
  readonly files: readonly ChatAntigravityTurnFileDiff[];
  readonly countIncomplete: boolean;
  readonly running: boolean;
  readonly stats?: Readonly<{ added: number; removed: number }>;
}

export interface ChatSessionModel {
  antigravityTurnFileChanges?: readonly ChatAntigravityTurnFileChanges[];
  identityKey?: string;
  compressed?: boolean;
  codexHasRollback?: boolean;
  fsPath: string;
  meta: ChatSessionMeta;
  sessionLocation?: ChatSessionLocation;
  items: ChatTimelineItem[];
  turns?: ChatTurnSummary[];
  activeTurnId?: string;
  liveRunningTurnId?: string;
  latestTurnId?: string;
  annotation?: ChatSessionAnnotation;
}
