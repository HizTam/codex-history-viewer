import { readFile } from "node:fs/promises";
import path from "node:path";

const bindings = new Map([
  ["cpp", "cpp"],
  ["cpp-macro", "cppMacro"],
  ["glsl", "glsl"],
  ["hcl", "hcl"],
  ["nginx", "nginx"],
  ["ssh-config", "sshConfig"],
  ["terraform", "terraform"],
  ["toml", "toml"],
  ["yaml", "yaml"],
]);

function normalizeYamlPattern(key, value) {
  if (typeof value === "string" && ["match", "begin", "end", "while"].includes(key)) {
    // These escapes are within character classes in the pinned YAML sources.
    return value.replace(/(?<!\\)\\x\{([0-9A-Fa-f]+(?: [0-9A-Fa-f]+)+)\}/gu, (_, codePoints) =>
      codePoints.split(" ").map(codePoint => "\\x{" + codePoint + "}").join(""));
  }
  const chomp = "(?(<chomp>)|\\g<chomp>)?+";
  if (typeof value?.begin === "string" && value.begin.endsWith(chomp)) {
    // YAML permits the block-scalar sign before or after its indentation digit.
    // Keep the existing capture for the leading sign and style the trailing one identically.
    value.begin = value.begin.replace(chomp, "(?:(?<![+-][0-9])([+-]))?+");
    value.beginCaptures[5] = value.beginCaptures[3];
  }
  return value;
}

export function rendererGrammarReplacementPlugin(root) {
  const scripts = path.join(root, "scripts");
  const yamlSources = path.join(scripts, "renderer-grammars");
  const shikiGrammars = path.join(root, "node_modules", "@shikijs", "langs", "dist");
  return {
    name: "renderer-grammar-replacements",
    setup(build) {
      build.onResolve({ filter: /^@shikijs\/langs\/[a-z-]+$|^\.\/[a-z-]+\.mjs$/ }, args => {
        // Shiki's published grammar modules also import each other by relative filename.
        const name = args.path.startsWith("@shikijs/langs/")
          ? args.path.slice("@shikijs/langs/".length)
          : path.dirname(args.importer) === shikiGrammars ? args.path.slice(2, -4) : "";
        const binding = bindings.get(name);
        if (binding) return { path: binding, namespace: "reviewed-textmate" };
      });
      build.onLoad({ filter: /^[A-Za-z]+$/, namespace: "reviewed-textmate" }, ({ path: binding }) => ({
        contents: "export { " + binding + " as default } from './renderer-grammars.mjs';",
        resolveDir: scripts,
        loader: "js",
      }));
      build.onLoad({ filter: /[\\/]yaml(?:-[\w.]+)?\.tmLanguage\.json$/ }, async args => {
        if (path.dirname(args.path) !== yamlSources) return;
        // RedCMD keeps explanatory notes in repeated "//" JSON properties.
        const grammar = JSON.parse(await readFile(args.path, "utf8"), normalizeYamlPattern);
        return { contents: JSON.stringify(grammar), loader: "json", watchFiles: [args.path] };
      });
    },
  };
}
