import * as fs from "node:fs/promises";
import * as path from "node:path";
import { discoverSessionFiles } from "../sessions/sessionDiscovery";
import { readCodexDeletionSessionMeta } from "../sessions/sessionSummary";
import type { SessionSummary } from "../sessions/sessionTypes";
import { normalizeFsPathKey, readRegularFileStamp } from "../utils/fsUtils";

export type CodexOfficialDeletionRow = Pick<SessionSummary, "meta" | "source" | "storage" | "fsPath" | "cacheKey">;

interface CodexOfficialDeletionInventory {
  readonly inventory: readonly CodexOfficialDeletionRow[];
  isCurrent(): Promise<boolean>;
}

interface CodexOfficialDeletionLocation {
  readonly signature: string;
  readonly requiredRoots: readonly string[];
}

export async function captureCodexOfficialDeletionLocation(codexHome: string): Promise<CodexOfficialDeletionLocation> {
  const codexRoot = path.join(codexHome, "sessions");
  const codexArchivedRoot = path.join(codexHome, "archived_sessions");
  const stamps = await Promise.all([
    readDirectoryStamp(codexHome, false),
    readDirectoryStamp(codexRoot, false, true),
    readDirectoryStamp(codexArchivedRoot, false, true),
  ]);
  const requiredRoots = [codexRoot, codexArchivedRoot].filter((_root, index) => stamps[index + 1] !== null);
  return { signature: JSON.stringify(stamps), requiredRoots };
}

async function readDirectoryStamp(directory: string, includeUpdates: boolean, allowMissing = false): Promise<string | null> {
  let stat;
  try {
    stat = await fs.lstat(directory, { bigint: true });
  } catch (error) {
    if (allowMissing && (error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const key = normalizeFsPathKey(directory);
  if (!stat.isDirectory() || normalizeFsPathKey(await fs.realpath(directory)) !== key) {
    throw new Error("A Codex history directory could not be verified.");
  }
  const identity = [key, stat.dev, stat.ino, stat.birthtimeNs];
  return (includeUpdates ? [...identity, stat.mtimeNs, stat.ctimeNs] : identity).join(":");
}

export async function scanCodexOfficialDeletionInventory(
  codexHome: string, location: CodexOfficialDeletionLocation, verifyLocation: () => Promise<void>,
): Promise<CodexOfficialDeletionInventory> {
  for (let attempt = 0; attempt < 2; attempt++) {
    await verifyLocation();
    try {
      const snapshot = await readCodexOfficialDeletionInventory(codexHome, location, verifyLocation);
      if (await snapshot.isCurrent()) return snapshot;
    } catch (error) {
      if (attempt === 1) throw error;
    }
  }
  throw new Error("The Codex history changed during discovery.");
}

export async function verifyCodexDeletionInventoryScope(
  snapshot: CodexOfficialDeletionInventory,
  scan: () => Promise<CodexOfficialDeletionInventory>,
  selectionSignature: (rows: readonly CodexOfficialDeletionRow[]) => string,
  recheckTargets?: () => Promise<void>,
): Promise<void> {
  if (await snapshot.isCurrent()) return;
  const current = await scan();
  if (selectionSignature(snapshot.inventory) !== selectionSignature(current.inventory)) {
    throw new Error("The selected Codex deletion scope changed.");
  }
  if (recheckTargets) {
    await recheckTargets();
    if (!await current.isCurrent()) throw new Error("The Codex history changed during final verification.");
  }
}

async function readCodexOfficialDeletionInventory(
  codexHome: string, location: CodexOfficialDeletionLocation, verifyLocation: () => Promise<void>,
): Promise<CodexOfficialDeletionInventory> {
  const codexRoot = path.join(codexHome, "sessions");
  const codexArchivedRoot = path.join(codexHome, "archived_sessions");
  const observedDirectories = new Map<string, string | null>();

  // The viewer filters can exclude archives and compressed files that still depend on a selected rollout.
  const discovered = await discoverSessionFiles({
    codexRoot, codexArchivedRoot, claudeRoot: "",
    includeCodex: true, includeCodexArchived: true, includeCodexCompressed: true, includeClaude: false, strictCodexInventory: true,
    async beforeReadCodexDirectory(directory) {
      observedDirectories.set(directory, await readDirectoryStamp(directory, true));
    },
  });
  // Ordinary discovery can skip a missing root. A root present at confirmation must be visited.
  if (discovered.coreFailureCount > 0 || location.requiredRoots.some(root => !observedDirectories.has(root))) {
    throw new Error("Codex history discovery was incomplete.");
  }

  const inventory: CodexOfficialDeletionRow[] = [];
  for (let start = 0; start < discovered.files.length; start += 16) {
    const batch = await Promise.all(discovered.files.slice(start, start + 16).map(async file => {
      const key = normalizeFsPathKey(file.fsPath);
      const before = await readRegularFileStamp(file.fsPath);
      if (normalizeFsPathKey(await fs.realpath(file.fsPath)) !== key) {
        throw new Error("A Codex rollout resolved to a different path.");
      }
      const meta = await readCodexDeletionSessionMeta(file.fsPath);
      if (await readRegularFileStamp(file.fsPath) !== before) throw new Error("A Codex rollout changed during discovery.");
      return {
        meta, fsPath: file.fsPath, cacheKey: key, source: file.source,
        storage: { rootKind: file.rootKind, rootPath: file.rootPath, archiveState: file.archiveState },
      };
    }));
    inventory.push(...batch);
  }
  const directoryStamps = [...observedDirectories];
  const isCurrent = async (): Promise<boolean> => {
    await verifyLocation();
    for (let start = 0; start < directoryStamps.length; start += 16) {
      const matches = await Promise.all(directoryStamps.slice(start, start + 16).map(async ([directory, stamp]) =>
        await readDirectoryStamp(directory, true, true) === stamp));
      if (!matches.every(Boolean)) return false;
    }
    await verifyLocation();
    return true;
  };
  return { inventory, isCurrent };
}
