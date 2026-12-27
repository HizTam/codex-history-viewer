import { build, context } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mermaidYamlDependencyPlugin } from "./mermaid-yaml-dependency.mjs";
import { rendererDependencyGuardPlugin } from "./renderer-dependency-guard.mjs";
import { rendererGrammarReplacementPlugin } from "./renderer-grammar-replacements.mjs";
import { verifyRendererRedistribution } from "./renderer-redistribution.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const buildOptions = {
  entryPoints: [path.join(__dirname, "chatViewShiki.entry.js")],
  outfile: path.join(rootDir, "media", "chatViewShiki.bundle.js"),
  bundle: true,
  charset: "utf8",
  format: "iife",
  globalName: "CodexHistoryViewerShikiBundle",
  legalComments: "eof",
  minify: true,
  platform: "browser",
  target: ["chrome114"],
  logLevel: "info",
  write: false,
  metafile: true,
  plugins: [
    mermaidYamlDependencyPlugin(rootDir),
    rendererGrammarReplacementPlugin(rootDir),
    rendererDependencyGuardPlugin(rootDir, path.join(rootDir, "media", "chatViewShiki.bundle.js"), verifyRendererRedistribution),
  ],
};

if (process.argv.includes("--watch")) {
  const ctx = await context(buildOptions);
  await ctx.watch();
  console.log("Watching Shiki webview bundle...");
} else {
  await build(buildOptions);
}
