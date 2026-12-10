import { randomBytes } from "node:crypto";
import { parseCodexThreadLink } from "../sessions/codexHistoryThreadLink";
import type { TranscriptLiteralLineRange } from "./transcriptRenderer";

export interface CodexTranscriptLink {
  readonly start: number;
  readonly end: number;
  readonly id: string;
}

interface MarkdownToken {
  readonly type: string;
  readonly content: string;
  readonly markup: string;
  readonly children?: readonly MarkdownToken[];
  attrGet(name: string): string | null;
}

type MarkdownEnvironment = { references?: Record<string, { href: string }> };
type MarkdownParser = { parse(text: string, environment: MarkdownEnvironment): MarkdownToken[] };

const SCHEME = /(?:c|&#(?:0*99|0*67|x0*63|x0*43);)(?:o|&#(?:0*111|0*79|x0*6f|x0*4f);)(?:d|&#(?:0*100|0*68|x0*64|x0*44);)(?:e|&#(?:0*101|0*69|x0*65|x0*45);)(?:x|&#(?:0*120|0*88|x0*78|x0*58);)(?:\\?:|&colon;|&#(?:0*58|x0*3a);)/giu;
const HTML_ATTRIBUTE = /\s+([a-z][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s<>"'`=]+))/giu;
const THREAD_HREF_LENGTH = "codex://threads/".length + 36;
let markdown: MarkdownParser | undefined;

function parseMarkdown(text: string, environment: MarkdownEnvironment): MarkdownToken[] {
  if (!markdown) {
    // The same standalone Markdown parser is packaged for the Webview.
    const create = require("markdown-it/dist/markdown-it.min.js") as (options: { html: boolean }) => MarkdownParser;
    markdown = create({ html: true });
  }
  return markdown.parse(text, environment);
}

function findInlineLabelRange(before: string, minimum: number): { start: number; end: number } | undefined {
  const match = /\]\([\t ]*<?$/u.exec(before.slice(minimum));
  if (!match) return undefined;
  const close = minimum + match.index;
  let depth = 1;
  for (let index = close - 1; index >= minimum; index--) {
    const character = before[index];
    if (character === "`" || character === "<" || character === ">") return undefined;
    if (character === "]" || character === "[") {
      let escapes = 0;
      while (before[index - escapes - 1] === "\\") escapes++;
      if (escapes % 2) continue;
      depth += character === "]" ? 1 : -1;
      if (depth === 0) return { start: index, end: close + 1 };
    }
  }
  return undefined;
}

export function prepareCodexTranscriptLinks(content: string, literalRanges: readonly TranscriptLiteralLineRange[]): {
  content: string;
  links: ReadonlyMap<number, readonly CodexTranscriptLink[]>;
} {
  const links = new Map<number, CodexTranscriptLink[]>();
  const matches = [...content.matchAll(SCHEME)];
  if (!matches.length) return { content, links };
  // Mark every possible scheme during a separate parse. Only markers that actually start a
  // destination are rewritten, so a URL parameter, a code example, and ordinary prose survive.
  const prefix = `chv${randomBytes(6).toString("hex")}-`;
  const probe = content.replace(SCHEME, (_value, offset: number) => `${prefix}${offset}:`);
  const destinations = new Set<number>();
  const inlineThreads = new Map<number, string>();
  const addDestination = (value: string | null | undefined, kind?: "inline" | "reference"): void => {
    if (!value?.startsWith(prefix)) return;
    const marker = /^(\d+):/u.exec(value.slice(prefix.length));
    if (!marker) return;
    const position = Number(marker[1]);
    destinations.add(position);
    if (kind === "reference") inlineThreads.delete(position);
    if (kind === "inline") {
      const id = parseCodexThreadLink(`codex:${value.slice(prefix.length + marker[0].length)}`);
      if (id) inlineThreads.set(position, id);
    }
  };
  const scan = (tokens: readonly MarkdownToken[]): void => {
    for (const token of tokens) {
      if (token.type === "link_open") addDestination(token.attrGet("href"), token.markup === "autolink" ? undefined : "inline");
      if (token.type === "image") addDestination(token.attrGet("src"));
      if (token.type === "html_inline" || token.type === "html_block") {
        for (const attribute of token.content.matchAll(HTML_ATTRIBUTE)) {
          if (/^(?:href|src|action|formaction|poster|data)$/iu.test(attribute[1]!)) addDestination(attribute[2] ?? attribute[3] ?? attribute[4]);
        }
      }
      if (token.type !== "image" && token.children) scan(token.children);
    }
  };
  const environment: MarkdownEnvironment = {};
  scan(parseMarkdown(probe, environment));
  for (const reference of Object.values(environment.references ?? {})) addDestination(reference.href, "reference");
  if (!destinations.size) return { content, links };

  let literalIndex = 0, candidateIndex = 0, lineOffset = 0;
  const lines = content.split("\n").map((line, lineNumber) => {
    const startOfLine = lineOffset;
    lineOffset += line.length + 1;
    if (!matches[candidateIndex] || matches[candidateIndex]!.index! >= lineOffset) return line;
    while (literalRanges[literalIndex] && literalRanges[literalIndex]![1] <= lineNumber) literalIndex++;
    const literal = literalRanges[literalIndex];
    let cursor = 0, before = "";
    while (matches[candidateIndex] && matches[candidateIndex]!.index! < lineOffset) {
      const candidate = matches[candidateIndex++]!;
      if (!destinations.has(candidate.index!)) continue;
      const offset = candidate.index! - startOfLine;
      const startOfUnchangedText = before.length;
      before += line.slice(cursor, offset);
      const id = !literal || lineNumber < literal[0] ? inlineThreads.get(candidate.index!) : undefined;
      if (id && parseCodexThreadLink(line.slice(offset, offset + THREAD_HREF_LENGTH)) === id) {
        const fragment = `#codex-history-viewer-thread-${id}`;
        const range = findInlineLabelRange(before, startOfUnchangedText) ?? { start: before.length, end: before.length + fragment.length };
        const records = links.get(lineNumber) ?? [];
        records.push({ ...range, id });
        links.set(lineNumber, records);
        before += fragment;
        cursor = offset + THREAD_HREF_LENGTH;
      } else {
        before += "#codex-history-viewer-unavailable-";
        cursor = offset + candidate[0].length;
      }
    }
    return cursor ? before + line.slice(cursor) : line;
  });
  return { content: lines.join("\n"), links };
}
