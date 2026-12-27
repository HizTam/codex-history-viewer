import * as fs from "node:fs/promises";
import * as path from "node:path";
import { createSessionReadStream, isCompressedSessionFile, uncompressedSessionPath } from "./sessionFileReader";

// Small filesystem helpers.
export async function pathExists(fsPath: string): Promise<boolean> {
  try {
    await fs.access(fsPath);
    return true;
  } catch {
    return false;
  }
}

export async function ensureDir(fsPath: string): Promise<void> {
  await fs.mkdir(fsPath, { recursive: true });
}

export async function statSafe(fsPath: string): Promise<{ mtimeMs: number; size: number } | null> {
  try {
    const st = await fs.stat(fsPath);
    return { mtimeMs: st.mtimeMs, size: st.size };
  } catch {
    return null;
  }
}

// Windows can update ctime when a binary is merely launched or a file is accessed.
export async function readRegularFileStamp(fsPath: string): Promise<string> {
  const stat = await fs.lstat(fsPath, { bigint: true });
  if (!stat.isFile()) throw new Error("The expected path is not a regular file.");
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs,
    process.platform === "win32" ? stat.birthtimeNs : stat.ctimeNs].join(":");
}

export async function readFirstLineUtf8(fsPath: string, maxBytes = 512 * 1024): Promise<string | null> {
  if (isCompressedSessionFile(fsPath)) {
    const stream = createSessionReadStream(fsPath, { endByteOffset: maxBytes });
    let text = "";
    try {
      for await (const chunk of stream) {
        text += String(chunk);
        const newline = text.indexOf("\n");
        if (newline >= 0) return text.slice(0, newline).replace(/\r$/u, "");
      }
      return text ? text.replace(/\r$/u, "") : null;
    } finally { stream.destroy(); }
  }
  // Efficiently read only the first line of a JSONL file (typically session_meta).
  const handle = await fs.open(fsPath, "r");
  try {
    const buf = Buffer.allocUnsafe(maxBytes);
    const { bytesRead } = await handle.read(buf, 0, maxBytes, 0);
    if (bytesRead <= 0) return null;

    const text = buf.subarray(0, bytesRead).toString("utf8");
    const idx = text.indexOf("\n");
    const line = idx >= 0 ? text.slice(0, idx) : text;
    return line.replace(/\r$/, "");
  } finally {
    await handle.close();
  }
}

export function normalizeFsPathKey(fsPath: string): string {
  const normalized = path.normalize(fsPath);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

export function normalizeCacheKey(fsPath: string): string {
  // Compressed Codex rollouts share a logical file key.
  return normalizeFsPathKey(path.basename(fsPath).toLowerCase().startsWith("rollout-")
    ? uncompressedSessionPath(fsPath) : fsPath);
}

export function normalizeProjectKey(fsPath: string): string {
  const raw = String(fsPath ?? "").trim();
  if (!raw) return "";

  const nativeLike = raw.replace(/[\\/]+/g, path.sep);
  let normalized = path.normalize(nativeLike).replace(/\\/g, "/");
  if (normalized !== "/" && !/^[a-z]:\/?$/i.test(normalized)) {
    normalized = normalized.replace(/\/+$/g, "");
  }
  return normalized.toLowerCase();
}
