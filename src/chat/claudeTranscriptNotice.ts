import { createHash } from "node:crypto";

export type ClaudeTranscriptNotice =
  | { kind: "pluginNote"; id: string; body: string; truncated?: true; timestampIso?: string }
  | { kind: "modelFallback"; id: string; originalModel: string; fallbackModel: string;
      reason: "highDemand" | "unavailable" | "lastResort" | "other"; timestampIso?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const MODEL = /^[a-zA-Z0-9][a-zA-Z0-9._:/@+-]{0,191}$/u;
const MAX_BODY_UNITS = 16_384;
const MAX_PARTS = 64;

export function isClaudeTranscriptNoticeId(value: unknown): value is string {
  return typeof value === "string" && /^cn-[a-f0-9]{32}$/u.test(value);
}

// Recognize envelope provenance even when a record is held, malformed or already displayed.
export function isClaudeTranscriptNoticeRecord(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  if (value.type === "system") {
    return value.subtype === "model_fallback" ||
      (value.subtype === "informational" && Object.hasOwn(value, "pluginRow"));
  }
  return value.type === "attachment" && isRecord(value.attachment) && value.attachment.type === "plugin_note";
}

// Project only displayable records. Held content, mod state and raw API errors are private to their producer.
export function readClaudeTranscriptNotice(value: unknown, seen: Set<string>): ClaudeTranscriptNotice | undefined {
  if (!isClaudeTranscriptNoticeRecord(value)) return undefined;
  const notice = readModelFallback(value) ?? readPluginNote(value);
  if (!notice || seen.has(notice.id)) return undefined;
  seen.add(notice.id);
  return notice;
}

function readPluginNote(record: Record<string, unknown>): ClaudeTranscriptNotice | undefined {
  if (record.type !== "system" && record.type !== "attachment") return undefined;
  const row = record.pluginRow;
  if (!isRecord(row) || typeof row.plugin !== "string" || !row.plugin || row.plugin.length >= 256 || row.plugin === "*" ||
      /[\s\u0000-\u001f\u007f]/u.test(row.plugin) || Object.hasOwn(Object.prototype, row.plugin) ||
      typeof row.name !== "string" || row.name.length > 256) return undefined;
  const component = row.name.slice(row.plugin.length + 1);
  if (!row.name.startsWith(row.plugin + ".") || !/^[a-z][A-Za-z0-9]{0,63}$/u.test(component) ||
      Object.hasOwn(Object.prototype, component)) return undefined;

  let uuid: unknown;
  let parts: string[];
  if (record.type === "system") {
    if (record.subtype !== "informational" || record.level !== "info" || typeof record.content !== "string") return undefined;
    uuid = record.uuid;
    parts = [record.content];
  } else {
    const attachment = record.attachment;
    if (!isRecord(attachment) || attachment.type !== "plugin_note" || attachment.plugin !== row.plugin ||
        !Array.isArray(attachment.content) || attachment.content.length > MAX_PARTS ||
        !attachment.content.every((part): part is string => typeof part === "string")) return undefined;
    uuid = attachment.rowUuid;
    parts = attachment.content;
  }
  if (typeof uuid !== "string" || !UUID.test(uuid)) return undefined;

  // Cap before joining so a history row cannot force an additional copy of every large part.
  let body = "";
  let truncated = false;
  for (const [index, part] of parts.entries()) {
    const remaining = MAX_BODY_UNITS - body.length;
    const separator = index === 0 ? "" : "\n";
    if (remaining < separator.length) { truncated = true; break; }
    body += separator + part.slice(0, remaining - separator.length);
    if (part.length + separator.length > remaining) { truncated = true; break; }
  }
  body = body.replace(/\r\n?/gu, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff]/gu, "").trim();
  if (!body) return undefined;
  return { kind: "pluginNote", ...buildIdentity("pluginNote", uuid, record.timestamp), body, ...(truncated ? { truncated: true } : {}) };
}

function readModelFallback(record: Record<string, unknown>): ClaudeTranscriptNotice | undefined {
  const { uuid, type, subtype, originalModel, fallbackModel, trigger } = record;
  if (type !== "system" || subtype !== "model_fallback" || typeof uuid !== "string" || !UUID.test(uuid) ||
      typeof originalModel !== "string" || !MODEL.test(originalModel) ||
      typeof fallbackModel !== "string" || !MODEL.test(fallbackModel) ||
      typeof trigger !== "string" || !/^[a-z][a-z0-9_]{0,63}$/u.test(trigger)) return undefined;
  const reason = trigger === "overloaded" || trigger === "server_error" ? "highDemand"
    : trigger === "model_not_found" || trigger === "permission_denied" || trigger === "model_blocked" ? "unavailable"
    : trigger === "last_resort" ? "lastResort" : "other";
  return { kind: "modelFallback", ...buildIdentity("modelFallback", uuid, record.timestamp), originalModel, fallbackModel, reason };
}

function buildIdentity(kind: ClaudeTranscriptNotice["kind"], uuid: string, timestamp: unknown): { id: string; timestampIso?: string } {
  const id = `cn-${createHash("sha256").update(`${kind}:${uuid.toLowerCase()}`, "utf8").digest("hex").slice(0, 32)}`;
  const time = typeof timestamp === "string" && timestamp.length <= 64 ? Date.parse(timestamp) : Number.NaN;
  return { id, ...(Number.isFinite(time) ? { timestampIso: new Date(time).toISOString() } : {}) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
