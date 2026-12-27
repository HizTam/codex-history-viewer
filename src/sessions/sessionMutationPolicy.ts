import * as path from "node:path";
import * as os from "node:os";
import { normalizeFsPathKey } from "../utils/fsUtils";
import type { SessionSummary } from "./sessionTypes";

// The native SQLite source is never a target of this extension's history file mutations.
export function isReadOnlyNativeSession(session: Pick<SessionSummary, "source" | "fsPath">): boolean {
  return session.source === "antigravity" || path.extname(session.fsPath).toLowerCase() === ".db";
}

export function isOfficialDeletionCandidate(session: Pick<SessionSummary, "fsPath" | "meta" | "source" | "storage"> | undefined): boolean {
  if (!session || !path.isAbsolute(session.fsPath) || !path.isAbsolute(session.storage.rootPath) ||
      !isOfficialDeletionThreadId(session.meta.id)) return false;
  if (session.source === "antigravity") {
    const standard = path.join(os.homedir(), ".gemini", "antigravity-cli");
    return session.storage.rootKind === "antigravitySessions" && session.storage.archiveState === "active" &&
      normalizeFsPathKey(session.storage.rootPath) === normalizeFsPathKey(standard) &&
      normalizeFsPathKey(session.fsPath) === normalizeFsPathKey(path.join(standard, "conversations", `${session.meta.id}.db`));
  }
  return session.source === "codex" && /\.jsonl(?:\.zst)?$/iu.test(session.fsPath) &&
    (session.storage.archiveState === "archived" ? session.storage.rootKind === "codexArchivedSessions" :
      session.storage.rootKind === "codexSessions");
}

export function isOfficialDeletionThreadId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(value);
}
