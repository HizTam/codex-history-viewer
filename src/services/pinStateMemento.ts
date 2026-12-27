import { createHash, randomUUID } from "node:crypto";
import type { ExtensionContext } from "vscode";
import { HIDDEN_SESSIONS_KEY } from "./hiddenSessionStore";
import { PINS_KEY } from "./pinStore";
import { ANNOTATION_KEY } from "./sessionAnnotationStore";
import { TITLE_OVERRIDE_KEY } from "./sessionTitleOverrideStore";

type GlobalState = ExtensionContext["globalState"];
type AdditionalRevision = "annotations" | "hidden" | "titles";
type RevisionParts = Partial<Record<"pins" | AdditionalRevision, unknown>>;

const REVISION_KEY = "codexHistoryViewer.pins.revision.v1";
const MAX_ATTEMPTS = 3;
const RECENT_LIMIT = 32;

interface Revision {
  writer: string;
  number: number;
  fingerprint: string;
  writtenAt?: number;
}

interface Snapshot {
  value: unknown;
  marker: unknown;
  fingerprint: string;
  markerFingerprint: string;
  revision?: Revision;
}

interface Write {
  completion: Promise<void>;
  failedSynchronously: boolean;
}

interface MetadataWrite {
  state: VersionedValue;
  desired: Snapshot;
}

class VersionedValue {
  private readonly revisions = new Map<string, number>();
  private readonly failed = new Set<string>();
  private readonly failedPartial = new Set<string>();
  private sequence = 0;
  private observed?: Snapshot;
  private accepted?: Snapshot;
  private unversionedBaseline?: string;
  public pending?: Snapshot;

  constructor(readonly key: string, readonly field?: AdditionalRevision) {}

  private get orderedByTime(): boolean {
    return this.field !== undefined;
  }

  public read(value: unknown, marker: unknown): Snapshot {
    if (this.observed && Object.is(value, this.observed.value) && Object.is(marker, this.observed.marker)) return this.observed;
    return this.observed = snapshot(value, marker, this.orderedByTime);
  }

  public newSnapshot(value: unknown, writer: string, before: Snapshot): Snapshot {
    const marker: Revision = { writer, number: ++this.sequence, fingerprint: fingerprint(value) };
    if (this.orderedByTime) marker.writtenAt = Math.max(Date.now(), before.revision?.writtenAt ?? 0);
    return snapshot(value, marker, this.orderedByTime);
  }

  public observe(current: Snapshot): Snapshot {
    if (!this.accepted || (!sameSnapshot(this.accepted, current) && !this.isProtected(current) &&
      !(this.pending && sameSnapshot(this.pending, current)))) this.accept(current);
    return this.accepted!;
  }

  public accept(current: Snapshot): void {
    if (this.orderedByTime && current.revision && this.accepted &&
      !this.accepted.revision && this.accepted.marker === undefined) {
      // The same host can replay the state it had before the first versioned save.
      this.unversionedBaseline = snapshotKey(this.accepted);
    }
    this.accepted = current;
    if (current.revision) {
      const { writer, number } = current.revision;
      this.revisions.delete(writer);
      this.revisions.set(writer, number);
      if (this.revisions.size > RECENT_LIMIT) this.revisions.delete(this.revisions.keys().next().value!);
    } else {
      // An older writer can change the existing value without updating its companion revision.
      this.revisions.clear();
      this.failedPartial.clear();
      this.unversionedBaseline = undefined;
    }
  }

  public isSuperseded(current: Snapshot): boolean {
    return !!this.accepted && writtenLater(this.accepted, current);
  }

  public rememberFailure(desired: Snapshot, before: Snapshot, current: Snapshot): void {
    // A failed repair does not invalidate a version that was already confirmed.
    if (this.pending === desired) this.remember(this.failed, snapshotKey(desired));
    if (!sameSnapshot(before, current) && current.fingerprint === desired.fingerprint &&
      current.markerFingerprint === before.markerFingerprint) this.remember(this.failedPartial, snapshotKey(current));
  }

  private isProtected(current: Snapshot): boolean {
    const key = snapshotKey(current);
    if (this.failed.has(key) || this.failedPartial.has(key) || key === this.unversionedBaseline ||
      this.isSuperseded(current)) return true;
    if (current.revision) {
      const seen = this.revisions.get(current.revision.writer) ?? 0;
      const accepted = this.accepted?.revision;
      if (this.orderedByTime && accepted?.writtenAt === current.revision.writtenAt &&
        accepted?.writer !== current.revision.writer) return seen > current.revision.number;
      return seen >= current.revision.number;
    }
    // An older pin writer can replace the shared marker while preserving the other values.
    return this.orderedByTime && current.marker === undefined && !!this.accepted?.revision &&
      current.fingerprint === this.accepted.fingerprint;
  }

  private remember(failures: Set<string>, key: string): void {
    failures.add(key);
    if (failures.size > RECENT_LIMIT) failures.delete(failures.values().next().value!);
  }
}

// VS Code can deliver an older copy of the complete extension state while an update is in flight.
export class PinStateMemento implements GlobalState {
  private readonly writer = randomUUID();
  private readonly states = [
    new VersionedValue(PINS_KEY),
    new VersionedValue(ANNOTATION_KEY, "annotations"),
    new VersionedValue(HIDDEN_SESSIONS_KEY, "hidden"),
    new VersionedValue(TITLE_OVERRIDE_KEY, "titles"),
  ];
  private markerSource: unknown;
  private marker: RevisionParts = {};

  constructor(private readonly underlying: GlobalState, private readonly reportRepairFailure: () => void) {}

  public get<T>(key: string): T | undefined;
  public get<T>(key: string, defaultValue: T): T;
  public get<T>(key: string, defaultValue?: T): T | undefined {
    const state = this.states.find(entry => entry.key === key);
    if (!state) return defaultValue === undefined ? this.underlying.get<T>(key) : this.underlying.get(key, defaultValue);
    const value = state.observe(this.read(state)).value as T | undefined;
    return value === undefined ? defaultValue : value;
  }

  public keys(): readonly string[] {
    return this.underlying.keys().filter(key => key !== REVISION_KEY);
  }

  public setKeysForSync(keys: readonly string[]): void {
    this.underlying.setKeysForSync(keys);
  }

  public hasConfirmedVersion(key: string): boolean {
    const state = this.states.find(entry => entry.key === key);
    return !!state && state.observe(this.read(state)).revision !== undefined;
  }

  public update(key: string, value: unknown): Promise<void> {
    const state = this.states.find(entry => entry.key === key);
    return state ? this.writeVersioned(state, value) : this.writeOtherKey(key, value);
  }

  private readMarker(): RevisionParts {
    const raw = this.underlying.get(REVISION_KEY);
    if (!Object.is(this.markerSource, raw)) {
      const { annotations, hidden, titles, ...pins } = asRecord(raw);
      this.marker = { pins: Object.keys(pins).length ? pins : undefined, annotations, hidden, titles };
      this.markerSource = raw;
    }
    return this.marker;
  }

  private read(state: VersionedValue): Snapshot {
    const markers = this.readMarker();
    return state.read(this.underlying.get(state.key), markers[state.field ?? "pins"]);
  }

  private async writeVersioned(state: VersionedValue, value: unknown): Promise<void> {
    const before = state.observe(this.read(state));
    const desired = state.newSnapshot(value, this.writer, before);
    state.pending = desired;
    try {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const writes = [...this.repairs(), { state, desired }];
        await this.startMetadataWrite(writes).completion;
        const current = this.read(state);
        if (sameSnapshot(desired, current) && !state.isSuperseded(current)) {
          state.accept(current);
          return;
        }
        const accepted = state.observe(current);
        if (accepted !== before && !writtenLater(desired, accepted)) break;
      }
      state.rememberFailure(desired, before, this.read(state));
      throw new Error("Could not confirm the session metadata update.");
    } finally {
      state.pending = undefined;
      await this.repair().catch(this.reportRepairFailure);
    }
  }

  private async writeOtherKey(key: string, value: unknown): Promise<void> {
    const repairs = this.repairs();
    const repair = repairs.length > 0 ? this.startMetadataWrite(repairs) : undefined;
    if (repair?.failedSynchronously) {
      await repair.completion;
      return;
    }
    // Keep the original optimistic update visible to other MementoSnapshotCache instances.
    const result = this.startUpdate(key, value);
    const [written, prepared] = await Promise.allSettled([result.completion, repair?.completion]);
    if (prepared.status === "rejected") this.reportRepairFailure();
    await this.repair().catch(this.reportRepairFailure);
    if (written.status === "rejected") throw written.reason;
  }

  private repairs(): MetadataWrite[] {
    return this.states.flatMap(state => {
      if (state.pending) return [];
      const current = this.read(state);
      const accepted = state.observe(current);
      return sameSnapshot(accepted, current) ? [] : [{ state, desired: accepted }];
    });
  }

  private async repair(): Promise<void> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const writes = this.repairs();
      if (writes.length === 0) return;
      await this.startMetadataWrite(writes).completion;
    }
    if (this.repairs().length > 0) throw new Error("Could not restore the last confirmed session metadata.");
  }

  private startMetadataWrite(updates: readonly MetadataWrite[]): Write {
    const markers = { ...this.readMarker() };
    const writes: Write[] = [];
    const started: Array<MetadataWrite & { before: Snapshot }> = [];
    const rememberFailures = () => {
      for (const { state, desired, before } of started) state.rememberFailure(desired, before, this.read(state));
    };
    for (const { state, desired } of updates) {
      const before = this.read(state);
      started.push({ state, desired, before });
      if (state.pending === desired || before.fingerprint !== desired.fingerprint) {
        const write = this.startUpdate(state.key, desired.value);
        writes.push(write);
        if (write.failedSynchronously) break;
      }
      markers[state.field ?? "pins"] = desired.marker;
    }
    if (!writes.some(write => write.failedSynchronously)) {
      const marker = { ...asRecord(markers.pins) };
      for (const { field } of this.states) {
        if (field && markers[field] !== undefined) marker[field] = markers[field];
      }
      writes.push(this.startUpdate(REVISION_KEY, Object.keys(marker).length ? marker : undefined));
    }
    const failedSynchronously = writes.some(write => write.failedSynchronously);
    if (failedSynchronously) rememberFailures();
    const completion = Promise.allSettled(writes.map(write => write.completion)).then(results => {
      for (const result of results) {
        if (result.status !== "rejected") continue;
        rememberFailures();
        throw result.reason;
      }
    });
    return { completion, failedSynchronously };
  }

  private startUpdate(key: string, value: unknown): Write {
    try {
      return { completion: Promise.resolve(this.underlying.update(key, value)), failedSynchronously: false };
    } catch (error) {
      return { completion: Promise.reject(error), failedSynchronously: true };
    }
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function snapshot(value: unknown, marker: unknown, timed: boolean): Snapshot {
  const hash = fingerprint(value);
  const revision = marker as Partial<Revision> | null | undefined;
  return {
    value,
    marker,
    fingerprint: hash,
    markerFingerprint: fingerprint(marker),
    revision: revision && typeof revision === "object" && typeof revision.writer === "string" &&
      revision.writer.length === 36 && Number.isSafeInteger(revision.number) && revision.number! > 0 &&
      revision.fingerprint === hash && (!timed || (Number.isSafeInteger(revision.writtenAt) && revision.writtenAt! >= 0))
      ? revision as Revision : undefined,
  };
}

function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value) ?? "").digest("hex");
}

function sameSnapshot(left: Snapshot, right: Snapshot): boolean {
  return left === right || (left.fingerprint === right.fingerprint && left.markerFingerprint === right.markerFingerprint);
}

function snapshotKey(snapshot: Snapshot): string {
  return `${snapshot.fingerprint}:${snapshot.markerFingerprint}`;
}

function writtenLater(left: Snapshot, right: Snapshot): boolean {
  const leftTime = left.revision?.writtenAt;
  const rightTime = right.revision?.writtenAt;
  return leftTime !== undefined && rightTime !== undefined && leftTime > rightTime;
}
