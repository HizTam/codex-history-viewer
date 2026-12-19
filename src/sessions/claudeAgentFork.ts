import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import type { Stats } from "node:fs";
import * as path from "node:path";
import { isSafeClaudeFile, parseClaudeAgentMetadataFields, parseClaudeAgentPath, type ClaudeAgentPath } from "../agents/claudeAgentMetadata";
import { readJsonlLines } from "../utils/sessionFileReader";
import type { SessionJsonlReadOptions } from "./codexHistoryBase";

const MAX_PARENT_BYTES = 64 * 1024 * 1024;
const MAX_AGENT_BYTES = 50 * 1024 * 1024;
const MAX_METADATA_BYTES = 64 * 1024;
const MAX_ROWS = 250_000;
const MAX_DIRECTORY_ENTRIES = 2_048;
const ID = /^[A-Za-z0-9_-]{1,256}$/u;
const AGENT_FILE = /^(agent-[A-Za-z0-9_-]{1,128})\.(jsonl|meta\.json)$/u;
const PRIMARY_TYPES = new Set(["user", "assistant", "system", "attachment"]);
export const CLAUDE_FORK_UNAVAILABLE = "claude-fork:unavailable";

type Row = Record<string, unknown>;
type Limits = Pick<SessionJsonlReadOptions, "token" | "cancellationErrorFactory">;

export interface ClaudeForkInputFile {
  readonly fsPath: string;
  readonly size: number;
  readonly stamp: string;
}

type InputFile = ClaudeForkInputFile;

interface ForkSnapshot {
  readonly parent: InputFile;
  readonly originalOwner: string;
  readonly files: ReadonlyMap<string, InputFile>;
  readonly signature: string;
}

interface ClaudeForkAgent {
  readonly owners: ReadonlySet<string>;
  readonly previousAnchors: ReadonlyMap<string, string>;
}

interface ToolCall {
  readonly message: string;
  readonly caller?: string;
  readonly owners?: ReadonlySet<string>;
}

interface AgentLink {
  readonly stem: string;
  readonly parentAgentId?: string;
}

type ForkObservation =
  | { readonly signature: typeof CLAUDE_FORK_UNAVAILABLE }
  | { readonly signature: string; readonly graph: ReadonlyMap<string, ClaudeForkAgent>; readonly parent: InputFile };

const parentKinds = new Map<string, { stamp: string; originalOwner: string | null }>();
const forkGraphs = new Map<string, { signature: string; graph: ReadonlyMap<string, ClaudeForkAgent> }>();

export function isClaudeForkHistorySignature(signature: string | undefined): boolean {
  return signature?.startsWith("claude-fork:") === true;
}

export async function observeClaudeAgentFork(
  fsPath: string, root: string | undefined, options: Limits = {},
): Promise<{ signature: string; agent?: ClaudeForkAgent; parent?: InputFile } | undefined> {
  if (!root) return undefined;
  const location = parseClaudeAgentPath(fsPath, root);
  if (!location || location.relativePath !== "agent-" + location.agentId + ".jsonl") return undefined;
  const observed = await observeFork(location, fsPath, options);
  if (!observed) return undefined;
  return "graph" in observed
    ? { signature: observed.signature, agent: observed.graph.get(location.agentId), parent: observed.parent }
    : observed;
}

async function observeFork(location: ClaudeAgentPath, fsPath: string, options: Limits): Promise<ForkObservation | undefined> {
  checkCancelled(options);
  const parentPath = path.join(location.rootPath, location.project, location.ownerSessionId + ".jsonl");
  let knownFork = !!parentKinds.get(parentPath)?.originalOwner || forkGraphs.has(parentPath);
  try {
    const parent = await observeSafeFile(parentPath, location.rootPath);
    if (!parent) return knownFork ? { signature: CLAUDE_FORK_UNAVAILABLE } : undefined;
    const originalOwner = await findOriginalOwner(parent, location, options);
    if (originalOwner === null) {
      forkGraphs.delete(parentPath);
      return undefined;
    }
    if (originalOwner === undefined) return knownFork ? { signature: CLAUDE_FORK_UNAVAILABLE } : undefined;
    knownFork = true;
    const snapshot = await snapshotFork(location, fsPath, parent, originalOwner, options);
    if (!snapshot) return { signature: CLAUDE_FORK_UNAVAILABLE };
    const cached = forkGraphs.get(parentPath);
    if (cached?.signature === snapshot.signature) return { ...cached, parent };
    const graph = await buildForkGraph(location, snapshot, options);
    if (graph === undefined || await observeFileStamp(parent.fsPath) !== parent.stamp ||
        (await snapshotFork(location, fsPath, parent, originalOwner, options))?.signature !== snapshot.signature) {
      return { signature: CLAUDE_FORK_UNAVAILABLE };
    }
    checkCancelled(options);
    const observed = { signature: snapshot.signature, graph: graph ?? new Map<string, ClaudeForkAgent>() };
    remember(forkGraphs, parentPath, observed, 4);
    return { ...observed, parent };
  } catch {
    checkCancelled(options);
    return knownFork ? { signature: CLAUDE_FORK_UNAVAILABLE } : undefined;
  }
}

async function findOriginalOwner(parent: InputFile, location: ClaudeAgentPath, options: Limits): Promise<string | null | undefined> {
  const cached = parentKinds.get(parent.fsPath);
  if (cached?.stamp === parent.stamp) return cached.originalOwner;
  let originalOwner: string | null = null;
  const result = await scanFile(parent, location.rootPath, MAX_PARENT_BYTES, MAX_ROWS, options, row => {
    if (!isPrimaryRow(row, location.ownerSessionId)) return true;
    const copiedFrom = forkOrigin(row, location.ownerSessionId);
    originalOwner = copiedFrom && id(copiedFrom.sessionId) ? copiedFrom.sessionId : null;
    return false;
  }, true);
  if (!result) return undefined;
  remember(parentKinds, parent.fsPath, { stamp: parent.stamp, originalOwner }, 64);
  return originalOwner;
}

async function snapshotFork(
  location: ClaudeAgentPath, fsPath: string, parent: InputFile, originalOwner: string, options: Limits,
): Promise<ForkSnapshot | undefined> {
  if (!await isSafeClaudeFile(fsPath, location.rootPath)) return undefined;
  const folder = path.dirname(fsPath);
  const directoryStamp = await observeFileStamp(folder);
  const directory = await fs.opendir(folder);
  const files = new Map<string, InputFile>();
  let count = 0;
  for await (const entry of directory) {
    checkCancelled(options);
    if (++count > MAX_DIRECTORY_ENTRIES) return undefined;
    if (!entry.isFile() || !AGENT_FILE.test(entry.name)) continue;
    const entryPath = path.join(folder, entry.name);
    const input = await observeFile(entryPath);
    if (!input) return undefined;
    files.set(entry.name, input);
  }
  if (await observeFileStamp(folder) !== directoryStamp || !files.has(path.basename(fsPath))) return undefined;
  const parts = [...files].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([name, input]) => [name, input.stamp]);
  const signature = createHash("sha256").update(JSON.stringify([parent.stamp, originalOwner, directoryStamp, parts])).digest("hex");
  return { parent, originalOwner, files, signature: "claude-fork:" + signature };
}

async function buildForkGraph(
  location: ClaudeAgentPath, snapshot: ForkSnapshot, options: Limits,
): Promise<ReadonlyMap<string, ClaudeForkAgent> | null | undefined> {
  const root = location.rootPath;
  const owner = location.ownerSessionId;
  const parentRows = await readLatestRows(snapshot.parent, root, MAX_PARENT_BYTES, MAX_ROWS, options);
  if (!parentRows) return parentRows;
  const calls = new Map<string, ToolCall>();
  const earlierRows = new Map<string, string>();
  for (const [uuid, row] of parentRows.rows) {
    checkCancelled(options);
    if (!isPrimaryRow(row, owner)) continue;
    const origin = forkOrigin(row, owner);
    const sameOrigin = origin?.sessionId === snapshot.originalOwner;
    if (sameOrigin && id(origin.messageUuid)) earlierRows.set(uuid, origin.messageUuid);
    const owners = sameOrigin ? new Set([snapshot.originalOwner]) : undefined;
    if (owners && id(row.requestSessionId) && row.requestSessionId !== owner) owners.add(row.requestSessionId);
    if (!collectCalls(calls, uuid, row, owners)) return null;
  }
  const agents = new Map<string, AgentLink | null>();
  for (const [name, file] of snapshot.files) {
    checkCancelled(options);
    const match = AGENT_FILE.exec(name);
    if (!match || match[2] !== "meta.json" || !snapshot.files.has(match[1]! + ".jsonl")) continue;
    const stem = match[1]!;
    const meta = await readLink(file, root, options);
    if (meta === undefined) return undefined;
    if (!meta) continue;
    agents.set(meta.toolUseId, agents.has(meta.toolUseId) ? null : { stem, parentAgentId: meta.parentAgentId });
  }

  let remainingBytes = MAX_AGENT_BYTES;
  let remainingRows = MAX_ROWS;
  const graph = new Map<string, ClaudeForkAgent>();
  // Iteration includes nested calls discovered in already linked, copied agents.
  for (const [toolId, call] of calls) {
    checkCancelled(options);
    if (!call.owners) continue;
    const agent = agents.get(toolId);
    if (!agent || agent.parentAgentId !== undefined && agent.parentAgentId !== call.caller) continue;
    const agentId = agent.stem.slice("agent-".length);
    if (graph.has(agentId)) return null;
    const file = snapshot.files.get(agent.stem + ".jsonl")!;
    const child = await readLatestRows(file, root, remainingBytes, remainingRows, options);
    if (!child) return child;
    remainingBytes -= file.size;
    remainingRows -= child.count;
    const previousAnchors = new Map<string, string>();
    if (child.references.length === 1) {
      const reference = child.references[0]!;
      const current = reference.parentLastUuid;
      if (reference.agentId === agentId && reference.parentSessionId === owner && id(current)) {
        const earlier = earlierRows.get(current);
        if (earlier) previousAnchors.set(current, earlier);
      }
    }
    graph.set(agentId, { owners: call.owners, previousAnchors });
    for (const [uuid, row] of child.rows) {
      checkCancelled(options);
      if (row.agentId !== agentId || row.isSidechain !== true || !id(row.sessionId) || !call.owners.has(row.sessionId)) continue;
      if (!collectCalls(calls, uuid, row, call.owners, agentId)) return null;
    }
  }
  return graph;
}

function collectCalls(
  target: Map<string, ToolCall>, uuid: string, row: Row, owners: ReadonlySet<string> | undefined, caller?: string,
): boolean {
  if (row.type !== "assistant" || !isRecord(row.message) || row.message.role !== "assistant" ||
      !Array.isArray(row.message.content)) return true;
  const message = id(row.message.id) ? row.message.id : uuid;
  for (const block of row.message.content) {
    if (!isRecord(block) || block.type !== "tool_use" || !id(block.id)) continue;
    const previous = target.get(block.id);
    if (previous && (previous.message !== message || previous.caller !== caller || !sameOwners(previous.owners, owners))) return false;
    target.set(block.id, { message, caller, owners });
  }
  return true;
}

function sameOwners(left: ReadonlySet<string> | undefined, right: ReadonlySet<string> | undefined): boolean {
  return left === right || !!left && !!right && left.size === right.size && [...left].every(owner => right.has(owner));
}

async function readLatestRows(
  file: InputFile, root: string, bytes: number, rowsLimit: number, options: Limits,
): Promise<{ rows: ReadonlyMap<string, Row>; references: readonly Row[]; count: number } | null | undefined> {
  const rows = new Map<string, Row>();
  const references: Row[] = [];
  let conflicting = false;
  const count = await scanFile(file, root, bytes, rowsLimit, options, row => {
    if (row.type === "fork-context-ref") references.push(row);
    if (!id(row.uuid)) return true;
    const known = rows.get(row.uuid);
    if (known && (known.sessionId !== row.sessionId || known.agentId !== row.agentId ||
        known.isSidechain !== row.isSidechain || known.parentUuid !== row.parentUuid || known.type !== row.type ||
        JSON.stringify(known.forkedFrom) !== JSON.stringify(row.forkedFrom) || known.requestSessionId !== row.requestSessionId)) {
      conflicting = true;
      return false;
    }
    rows.set(row.uuid, row);
    return true;
  });
  if (count == null) return count;
  return conflicting ? null : { rows, references, count };
}

async function readLink(
  file: InputFile, root: string, options: Limits,
): Promise<{ toolUseId: string; parentAgentId?: string } | null | undefined> {
  if (file.size > MAX_METADATA_BYTES) return null;
  return readStableClaudeForkFile(file, root, options, async handle => {
    const data = Buffer.alloc(MAX_METADATA_BYTES + 1);
    const { bytesRead } = await handle.read(data, 0, data.length, 0);
    if (bytesRead !== file.size) return undefined;
    try {
      const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(0, bytesRead)));
      const { toolUseId, parentAgentId } = parseClaudeAgentMetadataFields(value, true);
      return id(toolUseId) ? { toolUseId, parentAgentId } : null;
    } catch {
      return null;
    }
  });
}

async function scanFile(
  file: InputFile, root: string, maxBytes: number, maxRows: number, options: Limits,
  visit: (row: Row) => boolean, prefixOnly = false,
): Promise<number | null | undefined> {
  if (!prefixOnly && file.size > maxBytes) return null;
  if (!file.size) return 0;
  return readStableClaudeForkFile(file, root, options, async handle => {
    const stream = handle.createReadStream({ encoding: "utf8", end: Math.min(maxBytes, file.size) - 1, autoClose: false });
    let count = 0;
    try {
      for await (const line of readJsonlLines(stream, options)) {
        checkCancelled(options);
        if (++count > maxRows) return null;
        if (!line.trim()) continue;
        let parsed: unknown;
        try { parsed = JSON.parse(line); } catch { return null; }
        if (!isRecord(parsed)) return null;
        if (!visit(parsed)) return count;
      }
      return file.size > maxBytes ? null : count;
    } finally {
      stream.destroy();
    }
  });
}

export async function readStableClaudeForkFile<T>(
  file: InputFile, root: string, options: Limits, read: (handle: FileHandle) => Promise<T>,
): Promise<T | undefined> {
  checkCancelled(options);
  if (!await isSafeClaudeFile(file.fsPath, root)) return undefined;
  const handle = await fs.open(file.fsPath, "r");
  try {
    if (claudeForkFileStamp(await handle.stat()) !== file.stamp || !await isSafeClaudeFile(file.fsPath, root)) return undefined;
    const result = await read(handle);
    checkCancelled(options);
    return await isSafeClaudeFile(file.fsPath, root) && await observeFileStamp(file.fsPath) === file.stamp ? result : undefined;
  } finally {
    await handle.close();
  }
}

async function observeSafeFile(fsPath: string, root: string): Promise<InputFile | undefined> {
  return await isSafeClaudeFile(fsPath, root) ? observeFile(fsPath) : undefined;
}

async function observeFile(fsPath: string): Promise<InputFile | undefined> {
  const info = await fs.lstat(fsPath);
  return info.isFile() ? { fsPath, size: info.size, stamp: claudeForkFileStamp(info) } : undefined;
}

async function observeFileStamp(fsPath: string): Promise<string> {
  return claudeForkFileStamp(await fs.lstat(fsPath));
}

export function claudeForkFileStamp(info: Stats): string {
  return [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(":");
}

function isPrimaryRow(value: Row, owner: string): boolean {
  return value.sessionId === owner && value.agentId === undefined && (value.isSidechain === false || value.isSidechain === undefined) &&
    id(value.uuid) && typeof value.type === "string" && PRIMARY_TYPES.has(value.type);
}

function forkOrigin(row: Row, owner: string): Row | undefined {
  const origin = row.forkedFrom;
  return isRecord(origin) && id(origin.sessionId) && origin.sessionId !== owner && id(origin.messageUuid) ? origin : undefined;
}

function isRecord(value: unknown): value is Row {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function id(value: unknown): value is string {
  return typeof value === "string" && ID.test(value);
}

function checkCancelled(options: Limits): void {
  if (options.token?.isCancellationRequested) throw options.cancellationErrorFactory?.() ?? new Error("Cancelled");
}

function remember<T>(map: Map<string, T>, key: string, value: T, limit: number): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > limit) map.delete(map.keys().next().value!);
}
