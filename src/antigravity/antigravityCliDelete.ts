import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { classifyCliResumeNativePath } from "../cliResume/cliResumeAvailability";
import { normalizeFsPathKey, readRegularFileStamp } from "../utils/fsUtils";
import { ANTIGRAVITY_UUID } from "./antigravityTypes";

const PREVIEW_ROW = /^[\s│]*(?:([├└]─)\s*)?([0-9a-f-]{36})\s+[\d.]+\s+[A-Za-z]+\s+\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2}(?::\d{2})?)?\s+(main|subagent)(?:\s|$)/u;

export function isAntigravityConversationCleanSupported(version: string): boolean {
  const match = /^(?:agy(?: version)?\s+)?v?(\d+)\.(\d+)\.(\d+)$/u.exec(version.trim());
  if (!match) return false;
  const [major, minor, patch] = match.slice(1).map(Number) as [number, number, number];
  return [major, minor, patch].every(Number.isSafeInteger) &&
    (major > 1 || (major === 1 && (minor > 5 || (minor === 5 && patch >= 19))));
}

export function parseAntigravityCleanPreview(output: string, selected: readonly string[]): string[] | undefined {
  const lines = output.trim().split(/\r?\n/u);
  const header = /^Matched (\d+) (?:(?:main )?conversation\(s\))(?: and (\d+) subagent\(s\))? to delete \([^\r\n]+\):$/u.exec(lines.shift() ?? "");
  if (!header || lines.pop() !== "Dry run only; no changes made." ||
      !/^\s*ID\s+SIZE\s+MODIFIED\s+ROLE\s+TITLE\s*$/u.test(lines.shift() ?? "")) return undefined;

  const selectedIds = new Set(selected);
  if (selectedIds.size === 0 || selectedIds.size !== selected.length || selected.some(id => !ANTIGRAVITY_UUID.test(id))) return undefined;
  const found = new Set<string>();
  let mainCount = 0;
  let childCount = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    const match = PREVIEW_ROW.exec(line);
    const branch = match?.[1];
    const id = match?.[2];
    const role = match?.[3];
    if (!id || !ANTIGRAVITY_UUID.test(id) || found.has(id)) return undefined;
    // A tree root must belong to the selection. Other rows are accepted only under a matched root.
    if (role === "main") {
      if (branch || !selectedIds.has(id)) return undefined;
      mainCount++;
    } else {
      if (!selectedIds.has(id) && (!branch || mainCount === 0 || header[2] === undefined)) return undefined;
      childCount++;
    }
    found.add(id);
  }
  const matchingCounts = header[2] === undefined
    ? found.size === Number(header[1])
    : mainCount === Number(header[1]) && childCount === Number(header[2]);
  if (!matchingCounts || selected.some(id => !found.has(id))) return undefined;
  return [...found].sort();
}

export async function openAntigravityCliDeleteProvider() {
  const home = os.homedir();
  const homeVariable = process.platform === "win32" ? process.env.USERPROFILE : process.env.HOME;
  const binParent = process.platform === "win32" ? process.env.LOCALAPPDATA : home;
  if (!homeVariable || !binParent || !path.isAbsolute(homeVariable) || !path.isAbsolute(binParent) ||
      normalizeFsPathKey(homeVariable) !== normalizeFsPathKey(home)) {
    throw new Error("The Antigravity CLI home is unavailable.");
  }
  const [root, executable] = await Promise.all([
    fs.realpath(path.join(home, ".gemini", "antigravity-cli")),
    fs.realpath(process.platform === "win32" ? path.join(binParent, "agy", "bin", "agy.exe") : path.join(home, ".local", "bin", "agy")),
  ]);
  if ([home, root, executable].some(item => classifyCliResumeNativePath(item) !== "local")) {
    throw new Error("The Antigravity CLI or its home is not local.");
  }
  const env = { ...process.env, NO_COLOR: "1", AGY_CLI_DISABLE_AUTO_UPDATE: "true" };
  const stamp = await readRegularFileStamp(executable);
  const run = async (args: string[], timeout: number, beforeRun?: () => Promise<void>): Promise<string> => {
    if (await readRegularFileStamp(executable) !== stamp) throw new Error("The Antigravity CLI executable changed.");
    if (beforeRun) await beforeRun();
    return new Promise((resolve, reject) => {
      execFile(executable, args, { cwd: home, env, timeout, maxBuffer: 1024 * 1024, windowsHide: true, encoding: "utf8" },
        (error, stdout, stderr) => {
          if (error || stderr.trim()) reject(new Error("The Antigravity CLI command did not complete."));
          else resolve(stdout);
        });
    });
  };
  const version = (await run(["--version"], 5_000)).trim();
  if (!isAntigravityConversationCleanSupported(version)) throw new Error("Antigravity CLI deletion is unavailable.");
  const cleanArgs = (ids: readonly string[], flag: "--dry-run" | "--yes"): string[] => {
    if (ids.length === 0 || ids.some(id => !ANTIGRAVITY_UUID.test(id))) throw new Error("Invalid conversation IDs.");
    return ["conversations", "clean", flag, ...ids];
  };
  return {
    root,
    signature: JSON.stringify([root, executable, stamp, version, homeVariable]),
    async preview(ids: readonly string[]): Promise<string[]> {
      const result = parseAntigravityCleanPreview(await run(cleanArgs(ids, "--dry-run"), 30_000), ids);
      if (!result) throw new Error("The Antigravity CLI deletion scope could not be verified.");
      return result;
    },
    async delete(ids: readonly string[], checkCurrent: () => Promise<void>): Promise<void> {
      await run(cleanArgs(ids, "--yes"), 60_000, checkCurrent);
    },
  };
}
