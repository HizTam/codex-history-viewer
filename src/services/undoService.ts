import { isSameSessionAnnotationContent, mergeMovedSessionAnnotations, type SessionAnnotationContent } from "./sessionAnnotationContent";
import { normalizeCacheKey } from "../utils/fsUtils";

export interface UndoAction {
  label: string;
  // Metadata undo may return a partial result label or null if its targets expired.
  undo: () => Promise<void | string | null>;
  cleanup?: (reason: UndoCleanupReason) => Promise<void> | void;
  postUndoRefresh?: UndoPostRefreshMode;
  metadataScope?: MetadataRestoreScope;
}

export type UndoCleanupReason = "discarded" | "cleared" | "undone";
export type UndoPostRefreshMode = "default" | "none";

export interface MetadataRestoreScope {
  readonly removedKeys: Set<string>;
  queuedKeys?: ReadonlySet<string>;
}

interface AnnotationUndoState {
  before: SessionAnnotationContent | null;
  after: SessionAnnotationContent | null;
  moved?: boolean;
  unavailable?: boolean;
}

interface MetadataRestoreSnapshot {
  fsPath: string;
  annotation?: AnnotationUndoState;
}

export interface MetadataRestoreLocation extends MetadataRestoreSnapshot {
  cacheKey: string;
}

interface MetadataRestoreTracking {
  locations: Map<string, MetadataRestoreLocation>;
  annotationOrder: number;
}

interface AnnotationMove {
  source: SessionAnnotationContent | null;
  destination: SessionAnnotationContent | null;
  failed: boolean;
}

export interface UndoServiceOptions {
  maxActions?: number;
}

export const DEFAULT_UNDO_MAX_ACTIONS = 20;

// Keeps recent undo actions in memory.
export class UndoService {
  private readonly stack: UndoAction[] = [];
  private actionsBeforePermanentDeletion?: WeakSet<UndoAction>;
  private readonly metadataRestoreScopes = new Map<MetadataRestoreScope, MetadataRestoreTracking>();
  private annotationOrder = 0;
  private readonly onChanged: (canUndo: boolean) => void;
  private readonly maxActions: number;

  constructor(onChanged: (canUndo: boolean) => void, options: UndoServiceOptions = {}) {
    this.onChanged = onChanged;
    this.maxActions = normalizeMaxActions(options.maxActions);
  }

  public push(action: UndoAction): void {
    this.stack.push(action);
    const discarded = this.trimToLimit();
    for (const oldAction of discarded) this.scheduleCleanup(oldAction, "discarded");
    this.onChanged(this.canUndo());
  }

  public clear(): void {
    const cleared = this.stack.splice(0);
    this.actionsBeforePermanentDeletion = undefined;
    for (const action of cleared) this.scheduleCleanup(action, "cleared");
    this.onChanged(false);
  }

  public canUndo(): boolean {
    const latest = this.stack.at(-1);
    return latest !== undefined && this.actionsBeforePermanentDeletion?.has(latest) !== true;
  }

  public markPermanentDeletion(): void {
    this.actionsBeforePermanentDeletion = new WeakSet(this.stack);
    this.onChanged(false);
  }

  public isBlockedByPermanentDeletion(): boolean {
    return this.actionsBeforePermanentDeletion !== undefined && !this.canUndo();
  }

  public async undoLast(expected?: UndoAction): Promise<UndoAction | null> {
    // A notification explicitly identifies an action; only the general command stops at deletion.
    if (expected ? this.stack.at(-1) !== expected : this.isBlockedByPermanentDeletion()) return null;
    const action = this.stack.pop() ?? null;
    this.onChanged(this.canUndo());
    if (!action) return null;
    const label = await action.undo();
    await this.cleanupAction(action, label === null ? "discarded" : "undone");
    if (label === null) return null;
    return label === undefined ? action : { ...action, label };
  }

  // Track actions during asynchronous UI work, before they enter the undo stack.
  public async withMetadataRestoreScope<T>(operation: (scope: MetadataRestoreScope) => Promise<T>): Promise<T> {
    const scope: MetadataRestoreScope = { removedKeys: new Set() };
    this.metadataRestoreScopes.set(scope, { locations: new Map(), annotationOrder: 0 });
    try {
      return await operation(scope);
    } finally {
      if (!scope.queuedKeys) this.metadataRestoreScopes.delete(scope);
    }
  }

  public captureMetadataRestoreSnapshots(scope: MetadataRestoreScope, snapshots: readonly MetadataRestoreSnapshot[]): void {
    const tracking = this.metadataRestoreScopes.get(scope);
    if (!tracking) return;
    if (snapshots.some(snapshot => snapshot.annotation)) tracking.annotationOrder = ++this.annotationOrder;
    for (const snapshot of snapshots) {
      const cacheKey = normalizeCacheKey(snapshot.fsPath);
      // The mutation just used this path. Older moves only applied to the selection before the mutation.
      tracking.locations.set(cacheKey, { ...snapshot, cacheKey });
    }
  }

  public resolveMetadataRestoreLocation(scope: MetadataRestoreScope, originalPath: string): MetadataRestoreLocation | undefined {
    const tracking = this.metadataRestoreScopes.get(scope);
    const cacheKey = normalizeCacheKey(originalPath);
    if (!tracking || scope.removedKeys.has(cacheKey)) return undefined;
    return tracking.locations.get(cacheKey) ?? { fsPath: originalPath, cacheKey };
  }

  public keepMetadataRestoreScope(scope: MetadataRestoreScope, keys: readonly string[]): (() => void) | undefined {
    const locations = this.metadataRestoreScopes.get(scope)?.locations;
    if (!locations || !keys.some(key => !scope.removedKeys.has(key))) return undefined;
    scope.queuedKeys = new Set(keys);
    for (const key of scope.removedKeys) {
      if (!scope.queuedKeys.has(key)) scope.removedKeys.delete(key);
    }
    for (const key of locations.keys()) {
      if (!scope.queuedKeys.has(key)) locations.delete(key);
    }
    return () => { this.metadataRestoreScopes.delete(scope); };
  }

  public relocateMetadataRestorePath(oldFsPath: string, newFsPath: string, annotationMove?: AnnotationMove): void {
    const oldKey = normalizeCacheKey(oldFsPath);
    const newKey = normalizeCacheKey(newFsPath);
    if (oldKey === newKey) return;
    const scopes = [...this.metadataRestoreScopes].sort(([, left], [, right]) => right.annotationOrder - left.annotationOrder);
    const move = annotationMove && { ...annotationMove };
    for (const [scope, { locations }] of scopes) {
      const involved = [...locations].filter(([origin, location]) =>
        !scope.removedKeys.has(origin) && (location.cacheKey === oldKey || location.cacheKey === newKey));
      const source = involved.find(([, location]) => location.cacheKey === oldKey && location.annotation)?.[1].annotation;
      const destination = involved.find(([, location]) => location.cacheKey === newKey && location.annotation)?.[1].annotation;
      const annotation = move && (source || destination) ? rewindAnnotationMove(move, source, destination) : undefined;
      for (const [origin, location] of involved) {
        if (location.cacheKey === oldKey || (location.annotation && annotation)) {
          locations.set(origin, { fsPath: newFsPath, cacheKey: newKey, annotation: location.annotation && (annotation ?? location.annotation) });
        }
      }
      // The old path may already refer to another pending snapshot after a move.
      if ((!scope.queuedKeys || scope.queuedKeys.has(oldKey)) && !locations.has(oldKey) && !scope.removedKeys.has(oldKey)) {
        locations.set(oldKey, { fsPath: newFsPath, cacheKey: newKey });
      }
    }
  }

  public discardMetadataRestoreKeys(keys: readonly string[]): void {
    const removed = new Set(keys);
    for (const [scope, { locations }] of this.metadataRestoreScopes) {
      for (const key of keys) {
        if (!locations.has(key) && (!scope.queuedKeys || scope.queuedKeys.has(key))) scope.removedKeys.add(key);
      }
      for (const [origin, current] of locations) {
        if (removed.has(current.cacheKey)) scope.removedKeys.add(origin);
      }
    }

    let discarded = false;
    for (let index = this.stack.length - 1; index >= 0; index -= 1) {
      const action = this.stack[index]!;
      const scope = action.metadataScope;
      if (!scope?.queuedKeys || [...scope.queuedKeys].some(key => !scope.removedKeys.has(key))) continue;
      this.stack.splice(index, 1);
      this.scheduleCleanup(action, "discarded");
      discarded = true;
    }
    if (discarded) this.onChanged(this.canUndo());
  }

  private trimToLimit(): UndoAction[] {
    if (this.stack.length <= this.maxActions) return [];
    const removeCount = this.stack.length - this.maxActions;
    return this.stack.splice(0, removeCount);
  }

  private scheduleCleanup(action: UndoAction, reason: UndoCleanupReason): void {
    void this.cleanupAction(action, reason);
  }

  private async cleanupAction(action: UndoAction, reason: UndoCleanupReason): Promise<void> {
    if (!action.cleanup) return;
    try {
      await action.cleanup(reason);
    } catch {
      // Cleanup must not break undo availability or command flow.
    }
  }
}

function rewindAnnotationMove(
  move: AnnotationMove,
  source: AnnotationUndoState | undefined,
  destination: AnnotationUndoState | undefined,
): AnnotationUndoState {
  // Rewind the two sides together before merging them, in reverse order of their edits.
  const after = mergeMovedSessionAnnotations(move.source, move.destination);
  if (move.failed || !canRewindAnnotation(move.source, source) || !canRewindAnnotation(move.destination, destination)) {
    return { before: after, after, moved: true, unavailable: true };
  }
  if (source) move.source = source.before;
  if (destination) move.destination = destination.before;
  return { before: mergeMovedSessionAnnotations(move.source, move.destination), after, moved: true };
}

function canRewindAnnotation(current: SessionAnnotationContent | null, snapshot: AnnotationUndoState | undefined): boolean {
  if (!snapshot) return true;
  if (snapshot.unavailable) return false;
  return [snapshot.after, snapshot.before].some(value => isSameSessionAnnotationContent(current, value?.tags ?? [], value?.note ?? ""));
}

function normalizeMaxActions(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : DEFAULT_UNDO_MAX_ACTIONS;
  return Math.max(1, n);
}
