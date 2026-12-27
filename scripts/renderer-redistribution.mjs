import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export function verifyRendererRedistribution(root, metafile) {
  const readJson = file => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
  const reviewed = readJson("scripts/renderer-redistribution-inventory.json");
  for (const notice of [
    "THIRD_PARTY_NOTICES.txt",
    "resources/licenses/webview-npm.txt",
    "resources/licenses/shiki-textmate.txt",
    "resources/licenses/katex-ofl-1.1.txt",
    "resources/licenses/hashicorp-syntax/LICENSE.txt",
    "resources/licenses/hashicorp-syntax/NOTICE.txt",
  ]) {
    if (!fs.readFileSync(path.join(root, notice), "utf8").trim()) {
      throw new Error("Missing Webview license notice: " + notice);
    }
  }
  const emitted = Object.values(metafile.outputs)[0].inputs;
  const packageVersions = new Map();
  const grammars = new Set();
  const themes = new Set();
  const grammarSources = new Set();
  for (const [input, { bytesInOutput }] of Object.entries(emitted)) {
    if (bytesInOutput <= 0) continue;
    const normalized = input.replaceAll("\\", "/");
    const grammar = /(?:^|\/)node_modules\/@shikijs\/(langs|themes)\/dist\/([^/]+)\.mjs$/u.exec(normalized);
    if (grammar) (grammar[1] === "langs" ? grammars : themes).add(grammar[2]);
    if (/^(?:scripts\/renderer-grammars\/|resources\/licenses\/hashicorp-syntax\/).*\.json$/u.test(normalized)) {
      grammarSources.add(normalized);
    }
    const modules = /(?:^|\/)node_modules\/(?:@[^/]+\/)?[^/]+/gu;
    const packageMatch = [...normalized.matchAll(modules)].at(-1);
    if (packageMatch) {
      const directory = normalized.slice(0, packageMatch.index + packageMatch[0].length);
      if (!packageVersions.has(directory)) packageVersions.set(directory, readJson(directory + "/package.json").version);
    }
  }

  function checkSet(label, actual, expected) {
    const required = new Set(expected);
    const changed = [...actual].filter(item => !required.has(item)).concat(expected.filter(item => !actual.has(item)));
    if (changed.length) throw new Error("Unreviewed Webview " + label + ": " + changed.join(", ") + ". Review bundled licenses before building.");
  }

  checkSet("packages", new Set([...packageVersions].map(([name, version]) => name + "@" + version)),
    Object.entries(reviewed.packages).map(([name, version]) => name + "@" + version));
  checkSet("grammars", grammars, reviewed.grammars);
  checkSet("themes", themes, reviewed.themes);
  checkSet("grammar sources", grammarSources, Object.keys(reviewed.grammarSources));
  for (const [source, expected] of Object.entries({ ...reviewed.grammarSources, ...reviewed.redistributionSources })) {
    const digest = createHash("sha256").update(fs.readFileSync(path.join(root, source))).digest("hex");
    if (digest !== expected) throw new Error("Grammar source does not match its reviewed revision: " + source);
  }
}
