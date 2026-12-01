import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Bundle the portable decoder so older CommonJS extension hosts need no ESM loader or native addon.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outfile = process.argv[2] ?? path.join(root, "dist/vendor/zstd.cjs");
const vendor = path.join(root, "scripts/vendor/zstd");
const wasmPath = path.join(vendor, "zstd.wasm");
const provenance = JSON.parse(await readFile(path.join(vendor, "provenance.json"), "utf8"));
const wasm = await readFile(wasmPath);
const digest = createHash("sha256").update(wasm).digest("hex");
if (digest !== provenance.wasmSha256) throw new Error("The portable decoder does not match its recorded SHA-256.");
const module = await WebAssembly.compile(wasm);
if (WebAssembly.Module.imports(module).length !== 0) throw new Error("The portable decoder must not import host APIs.");
const api = new WebAssembly.Instance(module, {}).exports;
for (const name of ["_initialize", "malloc", "free", "ZSTD_versionNumber", "ZSTD_createDCtx", "ZSTD_isError", "ZSTD_compressBound",
  "ZSTD_compress", "ZSTD_DStreamOutSize", "chv_zstd_reset", "chv_zstd_decode", "chv_zstd_limit_error"]) {
  if (typeof api[name] !== "function") throw new Error("Missing portable decoder export: " + name);
}
if (!(api.memory instanceof WebAssembly.Memory)) throw new Error("Missing portable decoder memory.");
api._initialize();
const version = api.ZSTD_versionNumber();
const decoderVersion = [Math.floor(version / 10000), Math.floor(version / 100) % 100, version % 100].join(".");
if (decoderVersion !== provenance.zstandard.version) throw new Error("The portable decoder does not match its recorded Zstandard version.");
await build({
  absWorkingDir: root,
  entryPoints: [path.join(vendor, "codec.mjs")],
  outfile,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node18",
  minify: true,
  legalComments: "inline",
  // Embed the exact bytes checked above instead of reopening the file during bundling.
  plugins: [{
    name: "checked-zstandard-wasm",
    setup(buildApi) {
      buildApi.onLoad({ filter: /zstd\.wasm$/ }, ({ path: resolved }) => {
        if (resolved !== wasmPath) throw new Error("Unexpected portable decoder input.");
        return { contents: wasm, loader: "binary" };
      });
    },
  }],
  banner: { js: `/* Zstandard ${decoderVersion} (WASM SHA-256: ${digest}); licenses: resources/licenses/wasm-zstd.txt */` },
});
