import type { Ymd } from "../utils/dateUtils";

export type SessionSource = "codex" | "claude" | "antigravity";
export type SessionSourceFilter = "all" | SessionSource;
export type SessionArchiveState = "active" | "archived";
export type ArchiveLocationFilter = "activeOnly" | "all" | "archivedOnly";
export type SessionRootKind = "codexSessions" | "codexArchivedSessions" | "claudeSessions" | "antigravitySessions";

export interface SessionStorageLocation {
  rootKind: SessionRootKind;
  archiveState: SessionArchiveState;
  rootPath: string;
}

export interface HistoryRoots {
  codexSessionsRoot: string;
  codexArchivedSessionsRoot: string;
  claudeSessionsRoot: string;
  antigravitySessionsRoots: readonly string[];
}

// Minimal session info extracted from JSONL (for display/search/actions).
export interface SessionMetaInfo {
  id?: string;
  timestampIso?: string; // session_meta.payload.timestamp (UTC ISO expected)
  cwd?: string;
  originator?: string;
  cliVersion?: string;
  modelProvider?: string;
  source?: string;
  historySource?: SessionSource;
  codexAgent?: CodexAgentMetadata;
  claudeAgent?: ClaudeAgentMetadata;
  codexFork?: CodexForkMetadata;
  codexHistoryBase?: CodexHistoryBaseMetadata;
  codexStandaloneHistory?: true; // Paginated ordinal-zero metadata with no declared history base.
  antigravity?: {
    profile: "sqliteStepsV1";
    availability: "available" | "metadataOnly" | "unavailable";
    issues: readonly import("../antigravity/antigravityTypes").AntigravityIssue[];
  };
}

export interface ClaudeAgentMetadata {
  project: string;
  ownerSessionId: string;
  relativePath: string;
  agentId: string;
  metadataState: "valid" | "missing" | "invalid";
  metadataStamp: string;
  parentAgentId?: string;
  toolUseId?: string;
  agentType?: string;
  description?: string;
  name?: string;
  isFork?: boolean;
  spawnDepth?: number;
}

export interface CodexAgentMetadata {
  parentThreadId: string;
  kind?: "guardian"; // Absent for the original thread_spawn metadata contract.
  recordedDepth?: number;
  agentPath?: string;
  agentNickname?: string;
  agentRole?: string;
}

export interface CodexForkMetadata {
  parentThreadId: string;
}

export interface CodexHistoryBaseMetadata {
  sourceRolloutId: string;
  endOrdinalExclusive: number;
  endByteOffset: number;
  firstOrdinal: number;
}

export type ChatRole = "user" | "assistant";

export interface PreviewMessage {
  role: ChatRole;
  text: string;
}

export interface SessionSummary {
  codexMetadataOnly?: true;
  codexRollbackRevision?: number;
  fsPath: string;
  fileSizeBytes?: number;
  cacheKey: string;
  identityKey: string;
  source: SessionSource;
  storage: SessionStorageLocation;
  meta: SessionMetaInfo;
  inferredYmd?: Ymd;
  startedAtIso?: string;
  lastActivityAtIso?: string;
  startedLocalDate: string;
  startedTimeLabel: string;
  lastActivityLocalDate: string;
  lastActivityTimeLabel: string;
  localDate: string;
  timeLabel: string;
  snippet: string;
  nativeTitle?: string;
  originalTitle?: string;
  customTitle?: string;
  displayTitle: string;
  cwdShort: string;
  previewMessages: PreviewMessage[];
}

export interface HistoryIndex {
  sessionsRoot: string;
  roots: HistoryRoots;
  sessions: SessionSummary[];
  historySources?: SessionSummary[];
  byCacheKey: Map<string, SessionSummary>;
  byIdentityKey: Map<string, SessionSummary>;
  byYmd: Map<string, SessionSummary[]>; // key: YYYY-MM-DD
  byYm: Map<string, Map<string, SessionSummary[]>>; // YYYY -> (MM -> sessions)
  byY: Map<string, Map<string, Map<string, SessionSummary[]>>>; // YYYY -> MM -> DD -> sessions
  sourceInventoryStates: Readonly<Record<SessionSource, HistorySourceInventoryState>>;
}

export interface HistorySourceInventoryState {
  readonly status: "disabled" | "cached" | "complete" | "partial" | "unavailable";
  readonly configKey: string;
  readonly configRevision: number;
  readonly generation: number;
  readonly allowedRoots: readonly string[];
}
