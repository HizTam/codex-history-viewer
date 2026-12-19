import * as path from "node:path";
import * as os from "node:os";
import { ANTIGRAVITY_UUID } from "../antigravity/antigravityTypes";
import { claudeAgentIdentity, parseClaudeAgentPath } from "../agents/claudeAgentMetadata";
import { getExtensionVersion, isBoundedExtensionVersion } from "../extensionVersion";
import type { HistoryIndex, SessionRootKind, SessionSource, SessionSummary } from "../sessions/sessionTypes";
import { isBoundedSessionIdentityKey } from "../sessions/sessionIdentity";
import type { SessionAnnotationStore } from "./sessionAnnotationStore";
import {
  normalizeCustomTitle,
  resolveTitleOverrideKey,
  type SessionTitleOverrideStore,
} from "./sessionTitleOverrideStore";
import type { PinStore } from "./pinStore";
import {
  getBookmarkTargetFingerprint,
  type BookmarkEntry,
  type BookmarkStore,
  type BookmarkTargetKind,
} from "./bookmarkStore";
import type { HiddenSessionStore } from "./hiddenSessionStore";
import { normalizeFsPathKey } from "../utils/fsUtils";

export const SESSION_METADATA_BACKUP_FORMAT = "codex-history-viewer.session-metadata";
export const SESSION_METADATA_BACKUP_VERSION = 1;
export const SESSION_METADATA_ANTIGRAVITY_BACKUP_VERSION = 2;
const MAX_BACKUP_SESSIONS = 200_000;
const MAX_BACKUP_BOOKMARKS_PER_SESSION = 10_000;
const MAX_BACKUP_BOOKMARKS_TOTAL = 500_000;

export interface SessionMetadataBackupBookmark {
  kind: BookmarkTargetKind;
  targetHash: string;
  groupId?: string;
  title?: string;
  messageIndex?: number;
  timestampIso?: string;
}

export interface SessionMetadataBackupLocator {
  identityKey?: string;
  source: SessionSource;
  sessionId?: string;
  rootKind: SessionRootKind;
  relativePath?: string;
  rootHint?: "antigravity" | "antigravity-cli" | "antigravity-ide" | "custom";
}

export interface SessionMetadataBackupEntry {
  locator: SessionMetadataBackupLocator;
  annotation?: {
    tags?: string[];
    note?: string;
  };
  customTitle?: string;
  hidden?: true;
  pinned?: true;
  bookmarks?: SessionMetadataBackupBookmark[];
}

export interface SessionMetadataBackupFile {
  format: typeof SESSION_METADATA_BACKUP_FORMAT;
  version: typeof SESSION_METADATA_BACKUP_VERSION | typeof SESSION_METADATA_ANTIGRAVITY_BACKUP_VERSION;
  generatedAtIso: string;
  extensionVersion: string;
  scope: "all" | "selection";
  sessions: SessionMetadataBackupEntry[];
}

export interface SessionMetadataStores {
  annotations: SessionAnnotationStore;
  titles: SessionTitleOverrideStore;
  pins: PinStore;
  bookmarks: BookmarkStore;
  hidden: HiddenSessionStore;
}

export function createSessionMetadataBackup(
  index: HistoryIndex,
  stores: SessionMetadataStores,
  sessions: readonly SessionSummary[] = index.sessions,
  extensionVersion = getExtensionVersion(),
): SessionMetadataBackupFile {
  if (sessions.length > MAX_BACKUP_SESSIONS) {
    throw new Error("Too many sessions for a complete metadata sidecar.");
  }
  const annotationsByPath = new Map(stores.annotations.getAll().map((value) => [value.cacheKey, value]));
  const titlesByKey = new Map(stores.titles.getAll().map((value) => [value.key, value]));
  const pins = stores.pins.getAll();
  const pinnedIdentityKeys = new Set(pins.map((value) => value.identityKey).filter((value): value is string => !!value));
  const pinnedCacheKeys = new Set(pins.map((value) => value.cacheKey));
  const hiddenEntries = stores.hidden.getAll();
  const hiddenIdentityKeys = new Set(hiddenEntries.map((value) => value.identityKey));
  const hiddenCacheKeys = new Set(hiddenEntries.map((value) => value.cacheKey));
  const bookmarksByPath = new Map<string, BookmarkEntry[]>();
  for (const bookmark of stores.bookmarks.getAll()) {
    const values = bookmarksByPath.get(bookmark.sessionCacheKey) ?? [];
    values.push(bookmark);
    bookmarksByPath.set(bookmark.sessionCacheKey, values);
  }

  const output: SessionMetadataBackupEntry[] = [];
  const seen = new Set<string>();
  let bookmarkCount = 0;
  for (const session of sessions) {
    if (!session) throw new Error("Invalid session in metadata export selection.");
    if (seen.has(session.cacheKey)) throw new Error("Duplicate session in metadata export selection.");
    seen.add(session.cacheKey);
    const annotation = annotationsByPath.get(session.cacheKey);
    const titleKey = resolveTitleOverrideKey(session);
    const title = normalizeCustomTitle(titleKey ? titlesByKey.get(titleKey)?.title : "");
    const hidden = hiddenIdentityKeys.has(session.identityKey) || hiddenCacheKeys.has(session.cacheKey);
    const pinned = pinnedIdentityKeys.has(session.identityKey) || pinnedCacheKeys.has(session.cacheKey);
    const storedBookmarks = bookmarksByPath.get(session.cacheKey) ?? [];
    if (
      storedBookmarks.length > MAX_BACKUP_BOOKMARKS_PER_SESSION ||
      bookmarkCount + storedBookmarks.length > MAX_BACKUP_BOOKMARKS_TOTAL
    ) {
      throw new Error("Too many bookmarks for a complete metadata sidecar.");
    }
    const bookmarks = storedBookmarks
      .map(toBackupBookmark)
      .filter((value): value is SessionMetadataBackupBookmark => value !== null);
    if (bookmarks.length !== storedBookmarks.length) {
      throw new Error("A bookmark cannot be represented in the metadata sidecar.");
    }
    bookmarkCount += bookmarks.length;
    const tags = normalizeTags(annotation?.tags ?? []);
    if (tags.some((tag) => tag.length > 256)) {
      throw new Error("A tag is too long for the metadata sidecar.");
    }
    const note = normalizeLimitedText(annotation?.note, 500);
    const relativePath = toPortableRelativePath(session.storage.rootPath, session.fsPath);
    const sessionId = normalizePortableSessionId(session.meta.id);
    const identityKey = hasPortableStableIdentity(session) ? session.identityKey : "";
    if (!identityKey && !sessionId && !relativePath) {
      throw new Error("A session cannot be represented in the metadata sidecar.");
    }
    output.push({
      locator: {
        ...(identityKey ? { identityKey } : {}),
        source: session.source,
        ...(sessionId ? { sessionId } : {}),
        rootKind: session.storage.rootKind,
        ...(relativePath ? { relativePath } : {}),
        ...(session.source === "antigravity" ? { rootHint: antigravityRootHint(session.storage.rootPath) } : {}),
      },
      ...(tags.length > 0 || note
        ? { annotation: { ...(tags.length > 0 ? { tags } : {}), ...(note ? { note } : {}) } }
        : {}),
      ...(title ? { customTitle: title } : {}),
      ...(hidden ? { hidden: true } : {}),
      ...(pinned ? { pinned: true } : {}),
      ...(bookmarks.length > 0 ? { bookmarks } : {}),
    });
  }

  return {
    format: SESSION_METADATA_BACKUP_FORMAT,
    version: sessions.some(session => session.source === "antigravity") ? SESSION_METADATA_ANTIGRAVITY_BACKUP_VERSION : SESSION_METADATA_BACKUP_VERSION,
    generatedAtIso: new Date().toISOString(),
    extensionVersion: isBoundedExtensionVersion(extensionVersion) ? extensionVersion : getExtensionVersion(),
    scope: sessions === index.sessions ? "all" : "selection",
    sessions: output,
  };
}

export function parseSessionMetadataBackup(value: unknown): SessionMetadataBackupFile | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.format !== SESSION_METADATA_BACKUP_FORMAT || raw.version !== SESSION_METADATA_BACKUP_VERSION && raw.version !== SESSION_METADATA_ANTIGRAVITY_BACKUP_VERSION) return null;
  if (typeof raw.generatedAtIso !== "string" || raw.generatedAtIso.length > 128 || !Number.isFinite(Date.parse(raw.generatedAtIso))) return null;
  if (!isBoundedExtensionVersion(raw.extensionVersion)) return null;
  if (raw.scope !== "all" && raw.scope !== "selection") return null;
  if (!Array.isArray(raw.sessions) || raw.sessions.length > MAX_BACKUP_SESSIONS) return null;
  const sessions: SessionMetadataBackupEntry[] = [];
  let bookmarkCount = 0;
  for (const candidate of raw.sessions) {
    const entry = sanitizeBackupEntry(candidate, raw.version);
    if (!entry) return null;
    bookmarkCount += entry.bookmarks?.length ?? 0;
    if (bookmarkCount > MAX_BACKUP_BOOKMARKS_TOTAL) return null;
    sessions.push(entry);
  }
  return {
    format: SESSION_METADATA_BACKUP_FORMAT,
    version: raw.version,
    generatedAtIso: raw.generatedAtIso,
    extensionVersion: raw.extensionVersion,
    scope: raw.scope,
    sessions,
  };
}

function toBackupBookmark(value: BookmarkEntry): SessionMetadataBackupBookmark | null {
  const fingerprint = getBookmarkTargetFingerprint(value.key);
  if (!fingerprint || fingerprint.kind !== value.kind) return null;
  if (value.groupId !== undefined && (typeof value.groupId !== "string" || value.groupId.length > 512)) return null;
  if (value.title !== undefined && (typeof value.title !== "string" || value.title.length > 160)) return null;
  if (
    value.messageIndex !== undefined &&
    (!Number.isSafeInteger(value.messageIndex) || value.messageIndex < 0)
  ) return null;
  if (
    value.timestampIso !== undefined &&
    (typeof value.timestampIso !== "string" || value.timestampIso.length > 128 || !Number.isFinite(Date.parse(value.timestampIso)))
  ) return null;
  return {
    kind: value.kind,
    targetHash: fingerprint.targetHash,
    ...(value.groupId ? { groupId: normalizeLimitedText(value.groupId, 512) } : {}),
    ...(value.title ? { title: normalizeLimitedText(value.title, 160) } : {}),
    ...(value.messageIndex !== undefined ? { messageIndex: value.messageIndex } : {}),
    ...(value.timestampIso ? { timestampIso: normalizeLimitedText(value.timestampIso, 128) } : {}),
  };
}

function sanitizeBackupEntry(value: unknown, version: 1 | 2): SessionMetadataBackupEntry | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (!raw.locator || typeof raw.locator !== "object" || Array.isArray(raw.locator)) return null;
  const locatorRaw = raw.locator as Record<string, unknown>;
  const identityKey = locatorRaw.identityKey === undefined
    ? ""
    : isBoundedSessionIdentityKey(locatorRaw.identityKey)
      ? locatorRaw.identityKey
      : "";
  if (locatorRaw.identityKey !== undefined && !identityKey) return null;
  if (locatorRaw.source !== "codex" && locatorRaw.source !== "claude" && (locatorRaw.source !== "antigravity" || version !== 2)) return null;
  if (identityKey && !isPortableStableIdentityKey(locatorRaw.source, identityKey)) return null;
  if (!isSessionRootKind(locatorRaw.rootKind)) return null;
  const sessionId = sanitizeOptionalSessionId(locatorRaw.sessionId);
  if (sessionId === null) return null;
  const relativePath = sanitizeRelativePath(locatorRaw.relativePath);
  if (locatorRaw.relativePath !== undefined && !relativePath) return null;
  const rootHint = locatorRaw.rootHint;
  if (locatorRaw.source === "antigravity" && (locatorRaw.rootKind !== "antigravitySessions" || !sessionId || !ANTIGRAVITY_UUID.test(sessionId)
    || relativePath !== `conversations/${sessionId}.db` || typeof rootHint !== "string" || !["antigravity", "antigravity-cli", "antigravity-ide", "custom"].includes(rootHint)
    || identityKey && !identityKey.endsWith(`:id:${sessionId}`))) return null;
  if (locatorRaw.source !== "antigravity" && (locatorRaw.rootKind === "antigravitySessions" || rootHint !== undefined)) return null;
  if (!identityKey && !sessionId && !relativePath) return null;
  if (raw.annotation !== undefined && (!raw.annotation || typeof raw.annotation !== "object" || Array.isArray(raw.annotation))) {
    return null;
  }
  const annotationRaw = (raw.annotation ?? {}) as Record<string, unknown>;
  if (annotationRaw.tags !== undefined && (!Array.isArray(annotationRaw.tags) || annotationRaw.tags.length > 12)) return null;
  if (Array.isArray(annotationRaw.tags) && annotationRaw.tags.some((tag) =>
    typeof tag !== "string" || tag.length > 256
  )) return null;
  const tags = normalizeTags(Array.isArray(annotationRaw.tags) ? annotationRaw.tags : []);
  const note = sanitizeOptionalBoundedText(annotationRaw.note, 500);
  if (note === null) return null;
  if (raw.customTitle !== undefined && typeof raw.customTitle !== "string") return null;
  if (typeof raw.customTitle === "string" && raw.customTitle.length > 1_024) return null;
  const customTitle = normalizeCustomTitle(raw.customTitle);
  if (Array.from(customTitle).length > 120) return null;
  if (raw.bookmarks !== undefined && (!Array.isArray(raw.bookmarks) || raw.bookmarks.length > MAX_BACKUP_BOOKMARKS_PER_SESSION)) return null;
  if (raw.hidden !== undefined && raw.hidden !== true) return null;
  if (raw.pinned !== undefined && raw.pinned !== true) return null;
  const bookmarks = (Array.isArray(raw.bookmarks) ? raw.bookmarks : [])
    .map(sanitizeBackupBookmark)
    .filter((bookmark): bookmark is SessionMetadataBackupBookmark => bookmark !== null);
  if (Array.isArray(raw.bookmarks) && bookmarks.length !== raw.bookmarks.length) return null;
  return {
    locator: {
      ...(identityKey ? { identityKey } : {}),
      source: locatorRaw.source,
      ...(sessionId ? { sessionId } : {}),
      rootKind: locatorRaw.rootKind,
      ...(relativePath ? { relativePath } : {}),
      ...(locatorRaw.source === "antigravity" ? { rootHint: rootHint as SessionMetadataBackupLocator["rootHint"] } : {}),
    },
    ...(tags.length > 0 || note
      ? { annotation: { ...(tags.length > 0 ? { tags } : {}), ...(note ? { note } : {}) } }
      : {}),
    ...(customTitle ? { customTitle } : {}),
    ...(raw.hidden === true ? { hidden: true } : {}),
    ...(raw.pinned === true ? { pinned: true } : {}),
    ...(bookmarks.length > 0 ? { bookmarks } : {}),
  };
}

function sanitizeBackupBookmark(value: unknown): SessionMetadataBackupBookmark | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (!isBookmarkKind(raw.kind)) return null;
  const targetHash = sanitizeOptionalBoundedText(raw.targetHash, 64);
  if (targetHash === null) return null;
  if (!/^[a-z0-9]{1,64}$/u.test(targetHash)) return null;
  const groupId = sanitizeOptionalBoundedText(raw.groupId, 512);
  const title = sanitizeOptionalBoundedText(raw.title, 160);
  const timestampIso = sanitizeOptionalBoundedText(raw.timestampIso, 128);
  if (groupId === null || title === null || timestampIso === null) return null;
  if (raw.timestampIso !== undefined && (!timestampIso || !Number.isFinite(Date.parse(timestampIso)))) return null;
  if (raw.messageIndex !== undefined && (
    typeof raw.messageIndex !== "number" ||
    !Number.isSafeInteger(raw.messageIndex) ||
    raw.messageIndex < 0
  )) return null;
  const messageIndex = typeof raw.messageIndex === "number" && Number.isInteger(raw.messageIndex) && raw.messageIndex >= 0
    ? raw.messageIndex
    : undefined;
  return {
    kind: raw.kind,
    targetHash,
    ...(groupId ? { groupId } : {}),
    ...(title ? { title } : {}),
    ...(messageIndex !== undefined ? { messageIndex } : {}),
    ...(timestampIso ? { timestampIso } : {}),
  };
}

function toPortableRelativePath(rootPath: string, fsPath: string): string {
  const relative = path.relative(rootPath, fsPath);
  if (!relative || path.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${path.sep}`)) return "";
  return sanitizeRelativePath(relative.split(path.sep).join("/"));
}

function sanitizeRelativePath(value: unknown): string {
  if (typeof value !== "string") return "";
  if (value.length > 4096) return "";
  const trimmed = value.trim();
  const raw = trimmed.replace(/\\/g, "/");
  if (!raw || /[\u0000-\u001f\u007f]/u.test(raw) || raw.startsWith("/") || /^[a-z]:/iu.test(raw)) return "";
  const segments = raw.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) return "";
  const normalized = path.posix.normalize(raw);
  if (normalized !== raw || normalized === "." || normalized === ".." || normalized.startsWith("../")) return "";
  return normalized;
}

function hasPortableStableIdentity(session: SessionSummary): boolean {
  return isPortableStableIdentityKey(session.source, session.identityKey);
}

function isPortableStableIdentityKey(source: SessionSource, identityKey: string): boolean {
  if (source === "antigravity") return /^antigravity:root:[0-9a-f]{64}:id:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(identityKey);
  if (source === "claude" && identityKey.startsWith("claude:agent:")) {
    try {
      const scope: unknown = JSON.parse(identityKey.slice("claude:agent:".length));
      if (!Array.isArray(scope) || scope.length !== 3 || !scope.every(value => typeof value === "string")) return false;
      const root = path.resolve("claude-backup-scope");
      const location = parseClaudeAgentPath(path.join(root, scope[0], scope[1], "subagents", scope[2]), root);
      return !!location && claudeAgentIdentity(location) === identityKey;
    } catch { return false; }
  }
  const idPrefix = `${source}:id:`;
  if (identityKey.startsWith(idPrefix)) {
    const sessionId = identityKey.slice(idPrefix.length);
    return sessionId.length > 0 && normalizePortableSessionId(sessionId) === sessionId;
  }
  return source === "codex" &&
    /^codex:rollout:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(identityKey);
}

function normalizeTags(values: readonly unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const tag = typeof value === "string" ? value.trim() : "";
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 12) break;
  }
  return out;
}

function normalizeLimitedText(value: unknown, maximum: number): string {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

function normalizePortableSessionId(value: unknown): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (
    normalized.length > 512 ||
    /[\u0000-\u001f\u007f]/u.test(normalized) ||
    path.posix.isAbsolute(normalized) ||
    path.win32.isAbsolute(normalized)
  ) {
    return "";
  }
  return normalized;
}

function sanitizeOptionalSessionId(value: unknown): string | null {
  const normalized = sanitizeOptionalBoundedText(value, 512);
  if (normalized === null) return null;
  if (normalized && normalizePortableSessionId(normalized) !== normalized) return null;
  return normalized;
}

function sanitizeOptionalBoundedText(value: unknown, maximum: number): string | null {
  if (value === undefined) return "";
  if (typeof value !== "string") return null;
  if (value.length > maximum) return null;
  const normalized = value.trim();
  return normalized;
}

function isSessionRootKind(value: unknown): value is SessionRootKind {
  return value === "codexSessions" || value === "codexArchivedSessions" || value === "claudeSessions" || value === "antigravitySessions";
}

function antigravityRootHint(root: string): NonNullable<SessionMetadataBackupLocator["rootHint"]> {
  for (const name of ["antigravity", "antigravity-cli", "antigravity-ide"] as const) {
    if (normalizeFsPathKey(root) === normalizeFsPathKey(path.join(os.homedir(), ".gemini", name))) return name;
  }
  return "custom";
}

function isBookmarkKind(value: unknown): value is BookmarkTargetKind {
  return value === "message" || value === "patchGroup" || value === "tool" || value === "usage" || value === "environment" || value === "note";
}
