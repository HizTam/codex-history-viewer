import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";
import { openAntigravityCliDeleteProvider } from "../antigravity/antigravityCliDelete";
import { verifyAntigravityCliResume } from "../antigravity/antigravityCliResume";
import { antigravityReader } from "../antigravity/antigravityReader";
import { hasAntigravitySessionPermission } from "../antigravity/antigravitySessionScope";
import { t } from "../i18n";
import { findCodexHistoryDeletionBlockers, planCodexHistoryDeletionTargets } from "../sessions/codexHistoryBase";
import { isOfficialDeletionCandidate, isOfficialDeletionThreadId } from "../sessions/sessionMutationPolicy";
import { isSourceInventoryComplete, sourceInventoryConfigKey } from "../sessions/sourceInventory";
import type { HistoryIndex, SessionSource, SessionSummary } from "../sessions/sessionTypes";
import type { CodexHistoryViewerConfig } from "../settings";
import { normalizeFsPathKey, readRegularFileStamp } from "../utils/fsUtils";
import { uncompressedSessionPath } from "../utils/sessionFileReader";
import { captureCodexOfficialDeletionLocation, scanCodexOfficialDeletionInventory, verifyCodexDeletionInventoryScope,
  type CodexOfficialDeletionRow } from "./codexOfficialDeletionInventory";
import { openOfficialCodexDeleteProvider, type OfficialCodexDescendant } from "./restoreArchivedSessionService";

type Source = Exclude<SessionSource, "claude">;
type FileTarget = Readonly<{ id: string; fsPath: string; rootPath?: string }>;
type FileStamp = Readonly<{ target: FileTarget; stamp: string }>;
type FileState = "present" | "missing" | "unknown";
type VerifyDeleteInventory = (verifyTargets: () => Promise<void>) => Promise<void>;

interface DeleteGroup {
  readonly selected: readonly SessionSummary[];
  readonly files: readonly FileStamp[];
  execute(beforeSend: (verifyInventory?: VerifyDeleteInventory) => Promise<void>, onSent: () => void,
    onDeleted: (id: string) => void): Promise<void>;
}

interface DeletePlan {
  readonly groups: readonly DeleteGroup[];
  readonly signature: string;
  verifyLocation?(): Promise<void>;
  scanCodexInventory?(): ReturnType<typeof scanCodexOfficialDeletionInventory>;
}

interface DeleteOptions {
  source: Source;
  extensionVersion: string;
  getConfig(): CodexHistoryViewerConfig;
  getIndex(): HistoryIndex;
  resolveSelection(index: HistoryIndex): SessionSummary[] | undefined;
  refreshInventory(verifyLocation?: () => Promise<void>): Promise<HistoryIndex>;
  runSerialized(operation: () => Promise<void>): Promise<void>;
  reconcile(verifyRemovedPaths: () => Promise<readonly string[]>): Promise<boolean>;
}

export async function deleteSessionsViaOfficialProvider(options: DeleteOptions): Promise<boolean> {
  const configKey = sourceInventoryConfigKey(options.getConfig(), options.source);
  const selection = options.resolveSelection(options.getIndex());
  if (!selection?.length || selection.some(session => session.source !== options.source || !isOfficialDeletionCandidate(session))) {
    void vscode.window.showErrorMessage(t("app.officialDelete.selection"));
    return false;
  }
  const selectionKey = selectionSignature(selection);
  const verifySelection = (): SessionSummary[] => {
    const config = options.getConfig();
    const index = options.getIndex();
    const current = options.resolveSelection(index);
    if (!vscode.workspace.isTrusted || (options.source === "antigravity" && vscode.env.remoteName) ||
        configKey !== sourceInventoryConfigKey(config, options.source) ||
        !isSourceInventoryComplete(index.sourceInventoryStates, options.source, config) ||
        !current || selectionSignature(current) !== selectionKey) {
      throw new Error("The official deletion selection is unavailable.");
    }
    return current;
  };

  let before: DeletePlan;
  try {
    const current = verifySelection();
    before = await preparePlan(options, current);
    verifySelection();
  } catch {
    void vscode.window.showErrorMessage(t(options.source === "codex" ? "app.officialDelete.codexUnavailable" :
      "app.officialDelete.antigravityUnavailable"));
    return false;
  }

  const title = selection[0]!.displayTitle.replace(/[\u0000-\u001f\u007f]/gu, " ").slice(0, 160);
  const confirmation = await vscode.window.showWarningMessage(
    selection.length === 1 ? t("app.officialDelete.confirmSingle", title) : t("app.officialDelete.confirmMany", selection.length),
    { modal: true, detail: [t(options.source === "codex" ? "app.officialDelete.codexDetail" :
      "app.officialDelete.antigravityDetail"), t("app.officialDelete.exportBefore")].join("\n\n") },
    { id: "delete", title: t("app.officialDelete.confirmAction") },
  );
  if (confirmation?.id !== "delete") return false;

  let attemptedDelete = false;
  await options.runSerialized(async () => {
    let finalPlan: DeletePlan;
    try {
      await before.verifyLocation?.();
      await options.refreshInventory(before.verifyLocation);
      finalPlan = await preparePlan(options, verifySelection());
      if (finalPlan.signature !== before.signature) throw new Error("The official deletion plan changed.");
      verifySelection();
    } catch {
      void vscode.window.showErrorMessage(t("app.deleteHistoryChanged"));
      return;
    }

    const attemptedGroups = new Map<DeleteGroup, { succeeded: boolean; reported: Set<string> }>();
    for (const group of finalPlan.groups) {
      const outcome = { succeeded: false, reported: new Set<string>() };
      try {
        await group.execute(async verifyInventory => {
          const verifyTargets = async () => {
            for (const file of group.files) {
              if (await fileStamp(file.target, options.source) !== file.stamp) {
                throw new Error("An official deletion target changed.");
              }
            }
          };
          await verifyTargets();
          // Check for new dependents after the target checks, immediately before dispatch.
          await verifyInventory?.(verifyTargets);
          verifySelection();
        }, () => {
          attemptedGroups.set(group, outcome);
          attemptedDelete = true;
        }, id => outcome.reported.add(id));
        outcome.succeeded = true;
      } catch {
        // The provider may already have applied part of this request. Never retry it automatically.
        break;
      }
    }
    if (!attemptedDelete) {
      void vscode.window.showErrorMessage(t("app.deleteHistoryChanged"));
      return;
    }

    let verified = false;
    let removedCount = 0;
    let metadataFailed = false;
    let deleted = 0;
    let unknown = 0;
    let relatedIncomplete = 0;
    try {
      await finalPlan.verifyLocation?.();
      const refreshed = await options.refreshInventory(finalPlan.verifyLocation);
      const assertCurrentInventory = (): void => {
        const config = options.getConfig();
        if (refreshed !== options.getIndex() || configKey !== sourceInventoryConfigKey(config, options.source) ||
            !isSourceInventoryComplete(refreshed.sourceInventoryStates, options.source, config)) {
          throw new Error("The refreshed official history inventory does not match.");
        }
      };
      const clean = await options.reconcile(async () => {
        assertCurrentInventory();
        const physical = await finalPlan.scanCodexInventory?.();
        const remaining = [
          ...(refreshed.historySources ?? refreshed.sessions).filter(session => session.source === options.source),
          ...(physical?.inventory ?? []),
        ];
        const removedPaths: string[] = [];
        for (const [group, outcome] of attemptedGroups) {
          const states = new Map<string, FileState>();
          for (const { target } of group.files) {
            let state = await resolveFileState(target, options.source, remaining);
            // Codex's verified inventory and physical paths can establish absence without an RPC reply.
            if (options.source !== "codex" && state === "missing" && !outcome.succeeded && !outcome.reported.has(target.id)) {
              state = "unknown";
            }
            const previous = states.get(target.id);
            states.set(target.id, previous === "present" || state === "present" ? "present" :
              previous === "unknown" || state === "unknown" ? "unknown" : "missing");
          }
          const selectedKeys = new Set(group.selected.map(session => session.meta.id!));
          for (const key of selectedKeys) {
            const state = states.get(key);
            if (state === "missing") deleted++;
            else if (state === "unknown") unknown++;
          }
          relatedIncomplete += [...states].filter(([key, state]) => !selectedKeys.has(key) && state !== "missing").length;
          for (const { target } of group.files) {
            if (states.get(target.id) === "missing") removedPaths.push(target.fsPath);
          }
        }
        if (physical && finalPlan.scanCodexInventory) {
          const targets = [...attemptedGroups.keys()].flatMap(group => group.files.map(file => file.target));
          const targetIds = new Set(targets.map(target => target.id));
          const targetPaths = new Set(targets.map(target => normalizeFsPathKey(uncompressedSessionPath(target.fsPath))));
          await verifyCodexDeletionInventoryScope(physical, finalPlan.scanCodexInventory, rows => JSON.stringify(rows
            .filter(row => targetIds.has(row.meta.id!) || targetPaths.has(normalizeFsPathKey(uncompressedSessionPath(row.fsPath))))
            .map(row => JSON.stringify([row.meta.id, row.cacheKey])).sort()));
        }
        assertCurrentInventory();
        verified = true;
        removedCount = removedPaths.length;
        return removedPaths;
      });
      metadataFailed = removedCount > 0 && !clean;
    } catch {
      metadataFailed = verified && removedCount > 0;
    }
    if (!verified) {
      unknown = [...attemptedGroups.keys()].reduce((count, group) => count + group.selected.length, 0);
      deleted = 0;
      relatedIncomplete = 0;
    }

    if (deleted === selection.length && relatedIncomplete === 0) {
      void vscode.window.showInformationMessage(t("app.deleteDone", deleted));
    }
    else void vscode.window.showWarningMessage(t("app.officialDelete.result", deleted, selection.length - deleted - unknown, unknown));
    if (relatedIncomplete > 0) void vscode.window.showWarningMessage(t("app.officialDelete.relatedIncomplete", relatedIncomplete));
    if (metadataFailed) void vscode.window.showWarningMessage(t("app.officialDelete.metadataFailure"));
  });
  return attemptedDelete;
}

function selectionSignature(sessions: readonly SessionSummary[]): string {
  return JSON.stringify(sessions.map(session => JSON.stringify([
    session.source, session.identityKey, session.meta.id, normalizeFsPathKey(session.fsPath),
    normalizeFsPathKey(session.storage.rootPath), session.storage.archiveState,
  ])).sort());
}

async function preparePlan(options: DeleteOptions, selected: SessionSummary[]): Promise<DeletePlan> {
  const index = options.getIndex();
  const config = options.getConfig();
  const groups: DeleteGroup[] = [];
  let providerSignature: string;
  let verifyLocation: DeletePlan["verifyLocation"];
  let scanCodexInventory: DeletePlan["scanCodexInventory"];
  if (options.source === "antigravity") {
    const provider = await openAntigravityCliDeleteProvider();
    const revision = antigravityReader.getConfigurationRevision();
    for (const session of selected) {
      if (!hasAntigravitySessionPermission(config, index, session) || !(await verifyAntigravityCliResume(session, revision))) {
        throw new Error("The session is not in the standard Antigravity CLI namespace.");
      }
    }
    const ids = selected.map(session => session.meta.id!);
    const affected = await provider.preview(ids);
    const sourceById = new Map(selected.map(session => [session.meta.id, session]));
    const files = await stampFiles(affected.map(id => {
      const session = sourceById.get(id);
      return {
        id, fsPath: session?.fsPath ?? path.join(provider.root, "conversations", `${id}.db`),
        rootPath: session?.storage.rootPath ?? selected[0]!.storage.rootPath,
      };
    }), options.source);
    groups.push({
      selected, files,
      execute: (beforeSend, onSent) => provider.delete(ids, async () => {
        if (revision !== antigravityReader.getConfigurationRevision()) throw new Error("Antigravity reader changed.");
        await beforeSend();
        onSent();
      }),
    });
    providerSignature = JSON.stringify([provider.signature, revision]);
  } else {
    const provider = await openOfficialCodexDeleteProvider(config, options.extensionVersion);
    const location = await captureCodexOfficialDeletionLocation(provider.codexHome);
    const assertLocation = async (): Promise<void> => {
      if ((await captureCodexOfficialDeletionLocation(provider.codexHome)).signature !== location.signature) {
        throw new Error("The Codex history location changed.");
      }
    };
    verifyLocation = assertLocation;
    const scan = () => scanCodexOfficialDeletionInventory(provider.codexHome, location, assertLocation);
    scanCodexInventory = scan;
    const initial = await scan();
    const { inventory } = initial;
    const plans = planCodexOfficialGroups(selected, inventory);
    const plannedIds = new Set<string>();
    const rootParents = new Set<string>();
    const lineages: string[] = [];
    const getLineages: ((inventory: readonly CodexOfficialDeletionRow[]) => string)[] = [];
    for (const plan of plans) {
      const rootId = plan.root.meta.id!;
      const rootParent = await resolveCodexDeletionRootParent(plan.root, plan.affected, await provider.verify(plan.root),
        id => provider.descendants(id));
      if (rootParent) rootParents.add(rootParent);
      const descendants = await provider.descendants(rootId);
      const verifySelectedDescendants = async (rows: readonly OfficialCodexDescendant[]): Promise<void> => {
        const directParents = new Map(rows.map(row => [row.id, row.parentThreadId]));
        for (const session of plan.selected) {
          if (session === plan.root) continue;
          const parent = await provider.verify(session);
          if (parent !== undefined && parent !== directParents.get(session.meta.id!)) {
            throw new Error("The official Codex deletion scope has conflicting parents.");
          }
        }
      };
      await verifySelectedDescendants(descendants);
      const { groupIds, affected, lineage } = verifyCodexDeletionScope(rootId, plan.affected, descendants, inventory, rootParent);
      lineages.push(lineage);
      getLineages.push(rows => verifyCodexDeletionScope(rootId, plan.affected, descendants, rows, rootParent).lineage);
      if ([...groupIds].some(id => plannedIds.has(id))) throw new Error("The Codex deletion groups overlap.");
      for (const id of groupIds) plannedIds.add(id);
      const files = await stampFiles(affected.map(session => ({ id: session.meta.id!, fsPath: session.fsPath })), options.source);
      groups.push({
        selected: plan.selected, files,
        execute: async (beforeSend, onSent, onDeleted) => {
          await assertLocation();
          const currentDescendants = await provider.descendants(rootId);
          await verifySelectedDescendants(currentDescendants);
          await provider.delete(plan.root, async readParent => {
            const currentScan = await scan();
            const [current] = planCodexOfficialGroups(plan.selected, currentScan.inventory);
            if (!current) throw new Error("The official Codex deletion scope changed.");
            const currentRootParent = await resolveCodexDeletionRootParent(plan.root, current.affected, readParent,
              id => provider.descendants(id));
            const getLineage = (rows: readonly CodexOfficialDeletionRow[]) =>
              verifyCodexDeletionScope(rootId, current.affected, currentDescendants, rows, currentRootParent).lineage;
            if (getLineage(currentScan.inventory) !== lineage) throw new Error("The official Codex deletion scope changed.");
            await beforeSend(verifyTargets => verifyCodexDeletionInventoryScope(currentScan, scan, getLineage, verifyTargets));
          }, onDeleted, onSent);
        },
      });
    }
    if ([...rootParents].some(parent => plannedIds.has(parent))) {
      throw new Error("The official Codex deletion groups have conflicting parents.");
    }
    await verifyCodexDeletionInventoryScope(initial, scan, rows => JSON.stringify(getLineages.map(getLineage => getLineage(rows))));
    providerSignature = JSON.stringify([provider.signature, location.signature, lineages]);
  }
  const signature = JSON.stringify([providerSignature, groups.map(group => [
    selectionSignature(group.selected), group.files.map(file => [file.target.id, normalizeFsPathKey(file.target.fsPath), file.stamp]),
  ])]);
  return { signature, groups, verifyLocation, scanCodexInventory };
}

export async function resolveCodexDeletionRootParent(
  root: SessionSummary,
  known: readonly CodexOfficialDeletionRow[],
  readParent: string | undefined,
  listDescendants: (id: string) => Promise<readonly OfficialCodexDescendant[]>,
): Promise<string | undefined> {
  if (readParent !== undefined) return readParent;
  const rootPath = normalizeFsPathKey(root.fsPath);
  const storedParent = known.find(row => row.meta.id === root.meta.id && row.cacheKey === rootPath)?.meta.codexAgent?.parentThreadId;
  if (!storedParent) return undefined;
  // Older rollouts can report their direct parent only through the ancestor listing.
  const descendants = await listDescendants(storedParent);
  if (!descendants.some(row => row.id === root.meta.id && row.parentThreadId === storedParent &&
      normalizeFsPathKey(row.fsPath) === rootPath)) {
    throw new Error("The official Codex deletion root parent could not be verified.");
  }
  return storedParent;
}

export function verifyCodexDeletionScope(
  rootId: string,
  known: readonly CodexOfficialDeletionRow[],
  descendants: readonly OfficialCodexDescendant[],
  inventory: readonly CodexOfficialDeletionRow[],
  rootParent?: string,
) {
  const officialParents = new Map(descendants.map(item => [item.id, item.parentThreadId]));
  const groupIds = new Set([rootId, ...officialParents.keys()]);
  if (officialParents.size !== descendants.length || officialParents.has(rootId) ||
      (rootParent !== undefined && (!isOfficialDeletionThreadId(rootParent) || groupIds.has(rootParent)))) {
    throw new Error("The official Codex deletion scope has conflicting parents.");
  }
  if (known.some(session => !groupIds.has(session.meta.id!))) {
    throw new Error("The official Codex descendants do not include every known child.");
  }
  const affected: CodexOfficialDeletionRow[] = [];
  const parents = new Map<string, string | undefined>();
  for (const session of inventory) {
    const id = session.meta.id;
    const parent = session.meta.codexAgent?.parentThreadId;
    if (!id || !groupIds.has(id)) {
      if (parent && groupIds.has(parent)) throw new Error("The official Codex descendants do not include every known child.");
      continue;
    }
    const officialParent = id === rootId ? rootParent : officialParents.get(id);
    if ((parents.has(id) && parents.get(id) !== parent) ||
        (parent !== undefined && parent !== officialParent)) {
      throw new Error("The official Codex deletion scope has conflicting parents.");
    }
    parents.set(id, parent);
    affected.push(session);
  }
  const checkedParents = new Set<string>([rootId]);
  for (const id of officialParents.keys()) {
    const chain = new Set<string>();
    let current = id;
    while (!checkedParents.has(current)) {
      if (chain.has(current)) throw new Error("The official Codex deletion scope has cyclic parents.");
      chain.add(current);
      const parent = officialParents.get(current);
      if (!parent || !groupIds.has(parent)) throw new Error("The official Codex descendant has no verified parent.");
      current = parent;
    }
    for (const ancestor of chain) checkedParents.add(ancestor);
  }
  const affectedByPath = new Map(affected.map(session => [normalizeFsPathKey(session.fsPath), session]));
  if (!parents.has(rootId) || affected.some(session => !isOfficialDeletionCandidate(session)) ||
      descendants.some(item => affectedByPath.get(normalizeFsPathKey(item.fsPath))?.meta.id !== item.id) ||
      findCodexHistoryDeletionBlockers(affected, inventory).length > 0 ||
      !planCodexHistoryDeletionTargets(affected, inventory)) {
    throw new Error("The official Codex deletion scope is ambiguous or referenced.");
  }
  const lineage = JSON.stringify([
    rootId, rootParent,
    affected.map(item => JSON.stringify([item.cacheKey, item.meta.id, item.meta.codexAgent?.parentThreadId, item.meta.codexHistoryBase])).sort(),
    descendants.map(item => JSON.stringify([item.id, normalizeFsPathKey(item.fsPath), item.parentThreadId])).sort(),
  ]);
  return { groupIds, affected, lineage };
}

export function planCodexOfficialGroups(
  selected: readonly SessionSummary[],
  inventory: readonly CodexOfficialDeletionRow[],
): { root: SessionSummary; selected: SessionSummary[]; affected: CodexOfficialDeletionRow[] }[] {
  const rowsById = new Map<string, CodexOfficialDeletionRow[]>();
  const parentsById = new Map<string, Set<string>>();
  const childrenById = new Map<string, Set<string>>();
  for (const session of inventory) {
    const id = session.meta.id;
    if (!isOfficialDeletionThreadId(id)) continue;
    const rows = rowsById.get(id) ?? [];
    rows.push(session);
    rowsById.set(id, rows);
    const parent = session.meta.codexAgent?.parentThreadId;
    if (!parent) continue;
    const parents = parentsById.get(id) ?? new Set();
    parents.add(parent);
    parentsById.set(id, parents);
    const children = childrenById.get(parent) ?? new Set();
    children.add(id);
    childrenById.set(parent, children);
  }
  const selectedIds = new Set(selected.map(session => session.meta.id!));
  if (selectedIds.size !== selected.length || selected.some(session =>
    !rowsById.get(session.meta.id!)?.some(row => normalizeFsPathKey(row.fsPath) === normalizeFsPathKey(session.fsPath)))) {
    throw new Error("Each selected Codex thread must match a physical history file.");
  }
  const matchParent = (id: string): string | undefined => {
    const parents = parentsById.get(id);
    if (!parents) return undefined;
    const parent = parents.values().next().value;
    if (parents.size !== 1 || rowsById.get(id)?.some(row => row.meta.codexAgent?.parentThreadId !== parent)) {
      throw new Error("The Codex parent thread is ambiguous.");
    }
    return parent;
  };
  const roots = selected.filter(session => {
    const seen = new Set([session.meta.id!]);
    let id = session.meta.id!;
    let covered = false;
    while (parentsById.has(id)) {
      id = matchParent(id)!;
      if (seen.has(id)) throw new Error("The Codex thread relationship is cyclic.");
      seen.add(id);
      if (selectedIds.has(id)) covered = true;
    }
    return !covered;
  });
  return roots.map(root => {
    const groupIds = new Set([root.meta.id!]);
    const pending = [...groupIds];
    for (let index = 0; index < pending.length; index++) {
      const owner = pending[index]!;
      for (const child of childrenById.get(owner) ?? []) {
        if (groupIds.has(child) || matchParent(child) !== owner) {
          throw new Error("The Codex descendant thread is ambiguous.");
        }
        pending.push(child);
        groupIds.add(child);
      }
    }
    const affected = [...groupIds].flatMap(id => rowsById.get(id) ?? []);
    return { root, selected: selected.filter(session => groupIds.has(session.meta.id!)), affected };
  });
}

async function stampFiles(targets: readonly FileTarget[], source: Source): Promise<FileStamp[]> {
  const sorted = [...targets].sort((a, b) => normalizeFsPathKey(a.fsPath).localeCompare(normalizeFsPathKey(b.fsPath)));
  return Promise.all(sorted.map(async target => ({ target, stamp: await fileStamp(target, source) })));
}

async function fileStamp(target: FileTarget, source: Source): Promise<string> {
  const statFile = async (file: string, optional: boolean): Promise<string> => {
    try {
      const stamp = await readRegularFileStamp(file);
      return JSON.stringify([normalizeFsPathKey(await fs.realpath(file)), stamp]);
    } catch (error) {
      if (optional && (error as NodeJS.ErrnoException).code === "ENOENT") return "missing";
      throw error;
    }
  };
  const stamp = await statFile(target.fsPath, false);
  if (source === "antigravity") return JSON.stringify([stamp, await statFile(`${target.fsPath}-wal`, true)]);
  const base = uncompressedSessionPath(target.fsPath);
  return JSON.stringify([stamp, await statFile(base === target.fsPath ? `${base}.zst` : base, true)]);
}

async function resolveFileState(
  target: FileTarget, source: Source, remaining: readonly Pick<SessionSummary, "meta" | "storage" | "fsPath">[],
): Promise<FileState> {
  if (remaining.some(session => session.meta.id === target.id && (
    source === "codex" || !!target.rootPath && normalizeFsPathKey(session.storage.rootPath) === normalizeFsPathKey(target.rootPath)
  ))) return "present";
  const base = uncompressedSessionPath(target.fsPath);
  const alternatives = source === "codex" ? [base, `${base}.zst`] : [target.fsPath];
  for (const file of alternatives) {
    const state = await getPhysicalFileState(file);
    if (state !== "missing") return state;
  }
  return "missing";
}

async function getPhysicalFileState(file: string): Promise<FileState> {
  try {
    await fs.lstat(file);
    return "present";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unknown";
  }
}
