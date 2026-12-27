import * as vscode from "vscode";
import { normalizeCacheKey } from "../utils/fsUtils";
import type { SessionMetadataMutationCoordinator } from "./sessionMetadataMutationCoordinator";

export interface ChatOpenPositionEntry {
  fsPath: string;
  cacheKey: string;
  messageIndex: number;
  updatedAt: number;
}

const CHAT_OPEN_POSITION_KEY = "codexHistoryViewer.chatOpenPositions.v1";
const MAX_CHAT_OPEN_POSITIONS = 100;

// Stores the last viewed session-message position in globalState.
export class ChatOpenPositionStore {
  private readonly memento: vscode.Memento;
  private readonly entriesByKey = new Map<string, ChatOpenPositionEntry>();
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(memento: vscode.Memento, private readonly coordinator?: SessionMetadataMutationCoordinator) {
    this.memento = memento;
    for (const entry of compactEntries(readEntries(memento))) {
      this.entriesByKey.set(entry.cacheKey, entry);
    }
  }

  public get(fsPath: string): number | undefined {
    const key = normalizeFsPathKey(fsPath);
    if (!key) return undefined;
    return this.entriesByKey.get(key)?.messageIndex;
  }

  public async set(fsPath: string, messageIndex: number, isCurrent?: () => boolean): Promise<void> {
    const entry = buildEntry(fsPath, messageIndex);
    if (!entry) return;
    await this.runMutation(async () => {
      if (isCurrent?.() === false) return;
      await this.persist([...this.getAll().filter(item => item.cacheKey !== entry.cacheKey), entry]);
    });
  }

  public async deleteMany(fsPaths: readonly string[]): Promise<void> {
    const keys = new Set(fsPaths.map((fsPath) => normalizeFsPathKey(fsPath)).filter((key): key is string => !!key));
    if (keys.size === 0) return;

    await this.runMutation(async () => {
      const current = this.getAll();
      const next = current.filter((entry) => !keys.has(entry.cacheKey));
      if (next.length !== current.length) await this.persist(next);
    });
  }

  public async relocate(oldFsPath: string, newFsPath: string): Promise<boolean> {
    const oldKey = normalizeFsPathKey(oldFsPath);
    const newKey = normalizeFsPathKey(newFsPath);
    if (!oldKey || !newKey || oldKey === newKey) return false;

    return this.runMutation(async () => {
      const oldEntry = this.entriesByKey.get(oldKey);
      if (!oldEntry) return false;
      const next = this.getAll().filter((entry) => entry.cacheKey !== oldKey);
      if (!this.entriesByKey.has(newKey)) {
        next.push({ fsPath: newFsPath, cacheKey: newKey, messageIndex: oldEntry.messageIndex, updatedAt: Date.now() });
      }
      await this.persist(next);
      return true;
    });
  }

  public getAll(): ChatOpenPositionEntry[] {
    return Array.from(this.entriesByKey.values(), (entry) => ({ ...entry })).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  public async replaceAll(entries: readonly ChatOpenPositionEntry[]): Promise<void> {
    await this.runMutation(() => this.persist(entries.map(sanitizeEntry).filter((entry): entry is ChatOpenPositionEntry => entry !== null)));
  }

  private async persist(entries: readonly ChatOpenPositionEntry[]): Promise<void> {
    const next = compactEntries(entries);
    // Publish only committed data, including when an inheritance transaction is rolled back.
    await this.memento.update(CHAT_OPEN_POSITION_KEY, next);
    this.entriesByKey.clear();
    for (const entry of next) this.entriesByKey.set(entry.cacheKey, entry);
  }

  private runMutation<T>(operation: () => Promise<T>): Promise<T> {
    if (this.coordinator) return this.coordinator.runExclusive(operation);
    const next = this.writeQueue.then(operation, operation);
    this.writeQueue = next.then(() => undefined, () => undefined);
    return next;
  }
}

function readEntries(memento: vscode.Memento): ChatOpenPositionEntry[] {
  const raw = memento.get<unknown>(CHAT_OPEN_POSITION_KEY);
  if (!Array.isArray(raw)) return [];
  return raw.map((value) => sanitizeEntry(value)).filter((entry): entry is ChatOpenPositionEntry => entry !== null);
}

function compactEntries(entries: readonly ChatOpenPositionEntry[]): ChatOpenPositionEntry[] {
  const byKey = new Map<string, ChatOpenPositionEntry>();
  for (const entry of entries) {
    const current = byKey.get(entry.cacheKey);
    if (!current || entry.updatedAt > current.updatedAt) {
      byKey.set(entry.cacheKey, entry);
    }
  }
  return Array.from(byKey.values())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CHAT_OPEN_POSITIONS);
}

function buildEntry(fsPath: string, messageIndex: number): ChatOpenPositionEntry | null {
  const cleanPath = normalizeFsPath(fsPath);
  if (!cleanPath) return null;
  const cleanIndex = normalizeMessageIndex(messageIndex);
  if (cleanIndex === null) return null;
  return {
    fsPath: cleanPath,
    cacheKey: normalizeCacheKey(cleanPath),
    messageIndex: cleanIndex,
    updatedAt: Date.now(),
  };
}

function sanitizeEntry(value: unknown): ChatOpenPositionEntry | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as any;
  const fsPath = normalizeFsPath(raw.fsPath);
  if (!fsPath) return null;
  const messageIndex = normalizeMessageIndex(raw.messageIndex);
  if (messageIndex === null) return null;
  const updatedAt = typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? Math.max(0, raw.updatedAt) : 0;
  return {
    fsPath,
    cacheKey: normalizeCacheKey(fsPath),
    messageIndex,
    updatedAt,
  };
}

function normalizeFsPath(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeFsPathKey(value: unknown): string {
  const fsPath = normalizeFsPath(value);
  return fsPath ? normalizeCacheKey(fsPath) : "";
}

function normalizeMessageIndex(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.floor(value));
}
