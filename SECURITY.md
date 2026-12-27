# Security Policy

Last updated: 2026-12-27

## Supported Versions

Use the latest published release of Codex History Viewer whenever possible. Older VSIX files may contain bundled dependencies that have since received security fixes.

| Version | Security status |
| --- | --- |
| 3.2.1 and later | Recommended. Uses the official Codex App Server for local Codex history deletion and includes the dependency fixes below. |
| 3.2.0 | Includes the [build-only `semver` fix](#development-dependency-advisories) along with the earlier security updates below. |
| 3.0.3 through 3.1.x | Includes the DOMPurify security update, the Zstandard fix for CVE-2026-124851, and the [build-only `minimatch` fix](#development-dependency-advisories). |
| 3.0.2 | Includes the Zstandard and packaging fixes. Upgrade to 3.0.3 or later for the DOMPurify update. |
| 3.0.1 | Includes the Zstandard fix for CVE-2026-124851 and the renderer updates. The 3.0.1 source uses `minimatch@10.2.6` for VSIX packaging. Use 3.0.2 or later for the packaging fix. |
| 2.19.0 through 3.0.0 | Includes the previous Markdown, diagram-rendering, and development toolchain updates. Upgrade to 3.0.1 or later for the Zstandard fix. |
| 2.15.0 through 2.18.x | Predates the Markdown reference-parsing and diagram dependency updates in 2.19.0; upgrade to 3.0.1 or later. Source builds also require a patched Node.js toolchain. |
| 2.14.2 | Includes the js-yaml replacement and earlier rendering safeguards, but predates the dependency updates in 2.15.0; upgrade to 3.0.1 or later. |
| 2.13.0 through 2.14.1 | Includes the earlier renderer dependency updates and mitigations, but not the js-yaml replacement introduced in 2.14.2; upgrade to 3.0.1 or later. |
| 2.11.0 through 2.12.0 | Includes the Mermaid and DOMPurify dependency updates and the earlier Markdown rendering mitigations, but bundles the older KaTeX and Markdown renderer versions noted below; upgrade to 3.0.1 or later. |
| 2.10.0 | Bundles Mermaid and DOMPurify versions covered by the advisories noted below; upgrade to 3.0.1 or later. |
| 2.8.0 through 2.9.x | Includes the earlier Markdown rendering mitigations and does not include Mermaid rendering, but bundles the older KaTeX and Markdown renderer versions noted below; upgrade to 3.0.1 or later. |
| 1.2.2 through 2.7.x | Does not include all current Markdown and KaTeX dependency security updates; upgrade to 3.0.1 or later. |
| 1.2.1 and earlier | Do not install or redistribute historical VSIX files. |

## Dependencies Bundled in 3.2.1

| Component | Bundled version | Use |
| --- | --- | --- |
| markdown-it | 14.3.3 | Markdown rendering in the Session Viewer. |
| KaTeX | 0.18.9 | Directly vendored math renderer, CSS, and fonts. The fonts and parts of the stretchy artwork use SIL OFL 1.1. |
| Shiki | 4.4.3 | Local syntax highlighting with reviewed TextMate grammars and themes. |
| Mermaid | 11.17.2 | Diagram rendering. |
| KaTeX used by Mermaid | 0.18.9 | Diagram math, using the same version as the directly vendored renderer. |
| DOMPurify | 3.5.1 | Included in the generated diagram-rendering bundle. |
| js-yaml | 4.3.2 | Replaces Mermaid's embedded YAML parser at build time. |
| Zstandard | 1.6.0 | Portable WebAssembly compression and decompression for Codex histories. |
| wasi-libc | `2e6fb9d8ee0cdf9e431fbcabe8af3115de000a13` | Runtime linked into the WebAssembly decoder by WASI SDK 34.0. |

Resolved npm dependencies are recorded in `package-lock.json`. Embedded components are also listed in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt), with the portable Zstandard component versions and full licenses in [resources/licenses/wasm-zstd.txt](resources/licenses/wasm-zstd.txt).

The VSIX includes [the Webview package notices](resources/licenses/webview-npm.txt), [the TextMate notices and sources](resources/licenses/shiki-textmate.txt), and [the KaTeX font and artwork notice](resources/licenses/katex-ofl-1.1.txt). The MPL-2.0 grammar source files and license are in [resources/licenses/hashicorp-syntax](resources/licenses/hashicorp-syntax/NOTICE.txt).

## Security Notes

### Official history deletion and Codex unarchive

Version 3.2.1 offers permanent deletion for verified Codex histories in trusted workspaces. The viewer checks the selection and requires confirmation. It verifies the history inventory, target identity, and storage location again before handing deletion to the provider. If the result is uncertain, the viewer refreshes the history and checks what remains before updating its metadata. Deletion bypasses the trash and cannot be undone or restored.

Codex deletion sends `thread/delete` to the App Server bundled with the official Codex extension. The viewer verifies the Codex home, thread ID, and path reported by the server. It checks both active and archived histories for independent saved sessions that still reference the deletion targets. **Move to Codex History** verifies the archived target and uses the server's `thread/unarchive` operation. [Codex App Server reference](https://learn.chatgpt.com/docs/app-server#delete-a-thread)

### Node.js security updates and the development toolchain

Development and builds use **Node.js 24.24.0**, which includes the December 2026 security fixes. The pinned release also includes the Brotli fix for CVE-2026-111497, first adopted in Codex History Viewer v2.19.0. Use the version specified in `.node-version` for source builds. [December 2026 security release](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases) · [Brotli advisory](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases#nodejs-brotli-decoder-out-of-bounds-write-permits-remote-code-execution-cve-2026-111497---high)

This notice concerns the development/build runtime. Installed extensions run on the host runtime supplied by VS Code or the remote VS Code Server, whose security updates are provided independently. Compressed Codex histories (`.jsonl.zst`) are decoded using bundled Zstandard WebAssembly.

### Development dependency advisories

The VSIX packaging tool, `@vscode/vsce`, uses the following patched development dependencies:

- The Codex History Viewer 3.2.1 source lockfile resolves `parse5` to 8.1.1 for VSIX packaging, which fixes the denial of service described in [CVE-2026-133245 / GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84).
- Codex History Viewer 3.2.0 resolves `semver` to 7.8.6, which fixes the range-parsing denial of service described in [CVE-2026-137201 / GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6).
- Codex History Viewer 3.0.2 pins `minimatch@11.0.10` through an override scoped to `@vscode/vsce`. This version is outside the affected ranges for [CVE-2026-118764](https://github.com/advisories/GHSA-g3hv-75wg-m249) and [CVE-2026-140006](https://github.com/advisories/GHSA-c859-jr93-m5j4).
- `qs`, used through `typed-rest-client`, is updated from 6.16.0 to 6.17.1 in Codex History Viewer 2.20.2, resolving [GHSA-6pq8-jhm2-2vcw](https://github.com/advisories/GHSA-6pq8-jhm2-2vcw). The updated version is outside the advisory's affected range.

The packaging tool and these dependencies are used at build time. Release verification checks the resolved lock file and compares the full VSIX file list when a packaging dependency changes.

### Remote Codex App Server maintenance (experimental)

The remote server maintenance feature is available in trusted Linux Remote SSH workspaces with the Codex history source enabled. Discovery is user-initiated and limited to supported, same-user Codex App Server processes from standard VS Code Server extension installations. Each stop requires confirmation, and the process identity and host ancestry are checked again before requesting normal termination through a Linux pidfd. Targets with unverifiable ancestry remain protected. The feature does not perform bulk or forced termination.

Stopping a server can interrupt every conversation or running task handled by that server. Stopping the server used by the current VS Code causes the official Codex extension to show an error; its **Try again** action reloads the entire VS Code window. The confirmation dialog warns about the effects of stopping the selected server.

### KaTeX math rendering

Codex History Viewer v1.3.0 introduced KaTeX-based rendering for inline and block math in the Session Viewer. Releases from v1.3.0 through v2.12.0 bundled `katex@0.16.8`.

KaTeX 0.16.8 is within the affected ranges for the [`\edef` expansion-limit bypass (GHSA-64fm-8hw2-v72w)](https://github.com/KaTeX/KaTeX/security/advisories/GHSA-64fm-8hw2-v72w) and the [Unicode subscript/superscript expansion-limit bypass (GHSA-cvr6-37gx-v8wc)](https://github.com/KaTeX/KaTeX/security/advisories/GHSA-cvr6-37gx-v8wc), both fixed in 0.16.10. Malicious untrusted math input can use these issues to consume memory, block the main thread, or overflow the stack. It also predates the [`\htmlData` attribute-name validation fix (GHSA-cg87-wmx4-v546)](https://github.com/KaTeX/KaTeX/security/advisories/GHSA-cg87-wmx4-v546) released in 0.16.21.

The Session Viewer renders session math as untrusted input with `trust: false`. This prevents trusted-only commands such as `\htmlData` from being enabled, but it does not replace the expansion-limit fixes. Codex History Viewer v2.13.0 updates the direct `media/vendor/katex` renderer to `katex@0.18.5`, which also includes the [own-property checks introduced in KaTeX 0.18.2](https://github.com/KaTeX/KaTeX/pull/4260) to prevent polluted prototypes from influencing renderer settings or inherited macros.

Codex History Viewer v2.15.0 further updates the direct renderer to [`katex@0.18.9`](https://github.com/KaTeX/KaTeX/releases/tag/v0.18.9), with matching vendored assets and the same untrusted-input settings.

Earlier releases used Mermaid 11.17.2's separate `katex@0.16.47` dependency. That version is covered by [GHSA-238p-pmpm-9mq7](https://github.com/KaTeX/KaTeX/security/advisories/GHSA-238p-pmpm-9mq7): existing prototype pollution elsewhere can influence inherited renderer settings. KaTeX does not itself create that pollution.

Version 2.19.0 also updates Mermaid's math renderer to `katex@0.18.9`. Existing SVG validation and export restrictions remain enabled, including removal of `foreignObject` content from displayed diagrams.

Users of Codex History Viewer v1.3.0 through v2.12.0 should upgrade to v3.0.1 or later before opening untrusted session files containing math expressions.

### Mermaid diagram rendering and export

Codex History Viewer v2.10.0 introduced fenced Mermaid rendering in the Session Viewer and bundled `mermaid@11.16.0` with `dompurify@3.4.12`. These dependency versions are covered by upstream advisories for prototype pollution (`GHSA-c4c3-pg64-4m4v`, `GHSA-3rrr-jr9j-h3q3`), CSS injection (`GHSA-6x64-9x62-f2gx`), denial of service (`GHSA-2v8p-3f2j-5mp7`, `GHSA-rhh3-jpg6-66xh`), and XSS (`GHSA-55q2-fjhq-7xh7`). Codex History Viewer v2.11.0 updates the bundled dependencies to `mermaid@11.16.1` and `dompurify@3.4.13`, and v2.13.0 further updates Mermaid to `11.17.2`. Version 2.15.0 retains Mermaid 11.17.2 and updates the bundled sanitizer to [`dompurify@3.4.16`](https://github.com/cure53/DOMPurify/releases/tag/3.4.16). Users of v2.10.0 should upgrade to v3.0.1 or later.

Version 2.19.0 updates the bundled sanitizer to [DOMPurify 3.4.17](https://github.com/cure53/DOMPurify/releases/tag/3.4.17), which fixes `GHSA-cg2g-xh64-v4q7`, `GHSA-mrv2-3pqr-j5jr`, and `GHSA-c6gr-qvv4-5v3f`. These concern template handling with shadow roots and DOM-returning modes, in-place sanitization, and XHTML parsing. The diagram renderer does not enable those modes, but the patched dependency is bundled as well as the existing rendering safeguards.

Version 3.0.3 bundles DOMPurify 3.5.1, which includes both fixes for template protection when sanitized HTML is parsed again. [GHSA-qm7q-q8h9-jg8q](https://github.com/advisories/GHSA-qm7q-q8h9-jg8q) · [GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j)

Mermaid source from session files is treated as untrusted input. Rendering uses fixed security settings with `htmlLabels: false` and removes frontmatter configuration overrides, initialization directives, and click directives before the source reaches Mermaid. These controls reduce exposure to unsafe diagram content but do not replace dependency updates.

Generated SVG is parsed and validated before it is inserted into the Session Viewer. Executable or externally loaded content, event-handler attributes, unsafe URLs, and unsafe CSS are rejected. XML Base attributes are removed so that internal fragment references cannot be resolved as external resources. SVG export is independently validated again by the extension host, which rejects XML Base attributes and link elements without trusting the Session Viewer's sanitizer. PNG export is bounded by dimension and pixel-count limits, and files are written only to a location selected through the VS Code save dialog.

Rendering and export also enforce limits on Mermaid source length, diagrams per message, graph edges, generated SVG structure, and exported image size. Inputs that exceed rendering limits fall back to source display or a bounded error state instead of bypassing these checks.

The 3.2.1 Webview bundle uses `lodash-es@4.18.1` and includes modules from `lodash-es@4.17.23` embedded by `@mermaid-js/parser`. The newer version is outside the affected ranges. Source maps for the hash-matched bundle and the upstream parser confirm that the affected `template`, `unset`, `omit`, and `pullAt` implementations and their affected helpers from 4.17.23 are absent from the shipped bundle. [CVE-2026-4800](https://github.com/advisories/GHSA-r5fr-rjxr-66jc) · [CVE-2026-2950](https://github.com/advisories/GHSA-f23m-r3pf-42rh)

The 3.2.1 Webview bundle includes modules from `es-toolkit@1.52.0`. The advisory affects the `es-toolkit/compat` `template` implementation in versions `>=1.26.0 <1.53.1`. Version `1.53.1` fixes it. The build inventory for `chatViewShiki.bundle.js` (SHA-256 `8602d736cefe564be00f24a9aaef2e1784de123e0948dc9f9bc7741ea60f5f9f`) lists 28 emitted es-toolkit modules and excludes the affected `template` implementation. [GHSA-mc5p-3gj7-h877](https://github.com/advisories/GHSA-mc5p-3gj7-h877)

### js-yaml used by Mermaid

Mermaid 11.17.2 embeds `js-yaml@4.3.0` in its distributed JavaScript. This embedded copy was included in the Codex History Viewer v2.14.1 VSIX; updating an npm dependency without replacing that embedded code would not update the shipped parser.

js-yaml 4.3.0 is within the affected ranges for the [empty merge-source CPU limit bypass (GHSA-2883-xcg3-v3hh)](https://github.com/advisories/GHSA-2883-xcg3-v3hh), fixed in 4.3.2, and [quadratic CPU consumption while resolving ordered maps (GHSA-5p4m-2wfm-xmqj)](https://github.com/advisories/GHSA-5p4m-2wfm-xmqj), fixed in 4.3.1. These are upstream YAML parsing denial-of-service issues. The Session Viewer's configuration filtering, input limits, and Mermaid's use of `JSON_SCHEMA` restrict exposure; the affected dependency version alone does not establish that either advisory's payload is reachable through the viewer.

Codex History Viewer v2.14.2 replaces Mermaid's embedded copy with `js-yaml@4.3.2`, retaining Mermaid 11.17.2 and the existing rendering safeguards.

Users of v2.14.1 or earlier should upgrade to v3.0.1 or later to receive the current dependency fixes. Existing rendering safeguards remain enabled and are not a substitute for dependency updates.

### markdown-it GHSA-38c4-r59v-3vqw / CVE-2026-2327

Codex History Viewer uses `markdown-it` to render Markdown content in the Session Viewer.

The `markdown-it` ReDoS advisory GHSA-38c4-r59v-3vqw / CVE-2026-2327 affects `markdown-it` versions `>=13.0.0 <14.1.1`. Codex History Viewer v1.2.2 and later bundle `markdown-it@14.1.1` or newer, which includes the upstream fix.

Do not install or redistribute Codex History Viewer v1.2.1 or earlier from local VSIX files, because those historical packages may bundle `markdown-it@14.1.0`. If you installed an older VSIX manually, upgrade to v3.0.1 or later.

### linkify-it GHSA-v245-v573-v5vm / CVE-2026-59887

The browser distribution used through Codex History Viewer v2.7.x was based on `markdown-it@14.1.1` and contained `linkify-it` mail-address detection code from before the upstream `5.0.2` fix. Repeated `mailto:` prefixes can cause quadratic CPU usage while linkifying untrusted Markdown text.

Codex History Viewer v2.8.0 updates the distributed browser implementation to `markdown-it@14.3.0` with `linkify-it@5.0.2`. It also keeps defense-in-depth initialization: Markdown auto-linking starts in a fail-closed state, both fuzzy email detection and the `mailto:` auto-detection schema are disabled, and only then is ordinary URL linkification enabled. Explicit Markdown mail links such as `[mail](mailto:user@example.com)` and `<user@example.com>` remain available.

Upgrade older installations to v3.0.1 or later. Do not open untrusted or unusually large history files in versions that do not include this mitigation.

### markdown-it 14.3.1 linkification performance fixes

The [`markdown-it@14.3.1` release](https://github.com/markdown-it/markdown-it/releases/tag/14.3.1) backports the security fixes from [`markdown-it@15.0.1`](https://github.com/markdown-it/markdown-it/blob/15.0.1/CHANGELOG.md#1501---2026-08-27) for quadratic-complexity behavior while replacing fuzzy links and while scanning backward for URL schemes in the inline linkification rule. Codex History Viewer processes session Markdown as untrusted input and keeps ordinary URL linkification enabled, so disabling fuzzy email and `mailto:` auto-detection alone does not replace these upstream fixes.

Codex History Viewer v2.13.0 updates the distributed browser implementation from `markdown-it@14.3.0` to `markdown-it@14.3.1` while retaining the existing fail-closed initialization and link validation. The v14 security backport is used instead of the breaking v15 renderer migration.

### markdown-it 14.3.2 smartquotes performance fix

The [`markdown-it@14.3.2` release](https://github.com/markdown-it/markdown-it/blob/14.3.2/CHANGELOG.md) backports the [15.0.2 security fix](https://github.com/markdown-it/markdown-it/blob/15.0.2/CHANGELOG.md#1502---2026-09-11) for quadratic processing of mismatched quote types. The upstream fix also bounds the stack of unmatched opening quotes.

Codex History Viewer v2.15.0 ships the updated browser renderer. The Session Viewer keeps markdown-it's optional `typographer` setting disabled, and retains link validation and the existing linkification safeguards.

### markdown-it 14.3.3 reference and inline HTML parsing fixes

Version 2.19.0 ships `markdown-it@14.3.3`, addressing [CVE-2026-111758 / GHSA-gfr2-rv44-r23c](https://github.com/markdown-it/markdown-it/security/advisories/GHSA-gfr2-rv44-r23c) and [GHSA-vfgh-jcmw-g37q](https://github.com/markdown-it/markdown-it/security/advisories/GHSA-vfgh-jcmw-g37q).

The reference-definition issue can cause quadratic processing of an unclosed multi-line label or title with default options, including with `html: false`. It can block the Session Viewer's rendering thread when a history contains crafted Markdown. The inline HTML issue requires `html: true`, which the viewer does not enable. Both fixes are included while retaining the existing safe linkification and URL validation. Upgrade to 3.0.1 or later before opening untrusted histories.

Version 3.2.1 supplements automatic linking for HTTP and HTTPS URLs with an explicit port followed by Japanese text. The supplemental rule runs only when the existing safe linkification setup succeeds. It checks the candidate with the bundled matcher, the browser URL parser, and the existing link validator before generating a link. It leaves existing links and text with ambiguous URL boundaries intact.

### Compressed Codex histories

Version 3.0.1 bundles [Zstandard 1.6.0](https://github.com/meta/zstd/releases/tag/v1.6.0), which fixes [CVE-2026-124851](https://github.com/advisories/GHSA-8hpw-86q9-rgx9), an information disclosure issue in streaming decompression. Upgrade to 3.0.1 or later from releases that bundle Zstandard 1.5.7, including 3.0.0.

Support for `.jsonl.zst` histories is experimental and disabled by default. When enabled, compressed session content is treated as untrusted input and decoded locally using bundled WebAssembly. Reading does not launch an external decompression command, download executable code, or write a decompressed copy of the history to disk. Existing search and analysis caches still retain derived data.

The reader processes compressed input incrementally, enforces a 1 GiB decoded-data limit per file read, and sets a 128 MiB maximum window. The WASM module imports no host APIs and has a 256 MiB linear memory limit. The reader checks cancellation, yields between decoding work, and stops on invalid or truncated streams. Parsed session models and indexes have separate memory costs. The setting carries a resource-impact badge.

### Search indexes and local cached data

Search and analysis caches contain derived history data, which may include message text, configured tool content, and file paths. These caches are not encrypted by the extension and should be protected like the source histories.

Version 2.20.2 reads and writes local file-backed search caches incrementally, including local `vscode-userdata` storage, and retains indexed message text in segmented byte buffers until it is needed. Other storage providers retain the provider-based read and write fallback. These changes reduce JavaScript heap pressure; they do not impose a limit on total RAM or disk usage. Large individual sessions and concurrent readers retaining older index snapshots may temporarily require additional memory. Source history files are not rewritten by search indexing.

**Delete Legacy Data** operates inside the extension's verified local storage. It covers files set aside by older releases, obsolete generations of generated caches, and stale temporary files that match the extension's known naming rules. The command asks for confirmation and verifies each target's identity again before removing it.

### SQLite cache mode

File-based caching is the default. The SQLite cache is opt-in and stores generated history, search, and analysis data in the extension's local storage on its host. The editor's extension host supplies SQLite through `node:sqlite`. The extension checks the host's SQLite version, Worker support, and required FTS5 features. It accepts SQLite 3.51.3 and later and the patched releases 3.44.6 and 3.50.7 for the SQLite version check. [SQLite WAL-reset fix](https://sqlite.org/wal.html#the_wal_reset_bug)

If SQLite mode is enabled but cannot be used, the extension falls back to file-based caching. The settings page shows the active cache mode and the reason for the fallback. The cache database uses the same data protection precautions described above.

### Antigravity history databases

The extension reads supported local Antigravity databases through a dedicated Worker using read-only connections. It validates the file location and expected database structure and disables SQLite extension loading. SQLite can create or update WAL and shared-memory sidecar files during read-only access to a WAL-mode database. The extension treats those sidecar operations as part of SQLite's normal access. [SQLite read-only WAL databases](https://sqlite.org/wal.html#read_only_databases)

Reading Antigravity history and writing a generated SQLite cache are separate operations. Antigravity histories can be read in file-based cache mode when the host supports the reader. Extension-managed annotations and generated data are stored separately from the source database.

### Exported files

Antigravity JSONL exports preserve the conversation title and user and assistant messages without masking. The files may contain sensitive information such as email addresses and tokens. Both Antigravity-only and mixed original-data exports write these files to `antigravity/<session-id>.jsonl`. The original-data manifest covers the Codex and Claude Code history files.

When exporting from a History date group, the export uses the current History filters and checks the selection again after the destination picker. Original Data for that group requires all referenced Codex history files to be in the resulting selection.

Markdown exports mask recognized email addresses, secrets, and certain local path patterns, including supported quoted Unix paths and forward-slash Windows paths. Unquoted paths can be partially masked at spaces or punctuation. Paths with ambiguous quote boundaries, network and relative paths, local paths in `file://` URLs, and unfamiliar secret formats may remain. Additional path masking leaves lines with space-containing angle-bracket destinations at the established masking level. Review Markdown files and their filenames before sharing them.

### Metadata-only Codex sessions

The optional History filter reads local Codex records and hides a session only when it can verify that the file contains a single valid standalone metadata record. The filter controls visibility in the History view and stores its toggle in VS Code workspace state.

### Codex conversation links

The extension resolves Codex thread links through the verified local history inventory. It checks that both sessions are within enabled Codex history locations and reads the destination and any inherited history through file handles verified against those locations.

### Codex usage-limit and credit displays

The optional usage-limit and credit displays read values already recorded in local Codex session history. These displays do not access provider APIs or authentication files. The values are recorded snapshots and may differ from the current remaining allowance or credit balance.

### Claude Code histories copied by session forks

When reading histories copied by a Claude Code session fork, the reader verifies the agent's relationship using the current parent history and matching tool-call metadata. Files used for verification must be regular files inside the configured Claude Code history root.

### Claude Code bookmarks, progress text, additional user input, and notifications

**Display Claude Code bookmarks** is disabled by default. When enabled, the extension reads bookmark data from the Claude Code extension's local storage as read-only marks. The reader validates session identifiers, resolved paths, regular-file status, UTF-8 encoding, and the bookmark schema. Reads are limited to 1 MiB per file and checked for file changes during the read. Invalid or inconsistent data is not accepted. These marks remain separate from extension-managed bookmarks and are not included in metadata exports.

Saved progress updates and thinking text use the existing untrusted-content rendering safeguards. Stored signatures and redacted thinking payloads are not passed to the Session Viewer, search index, clipboard, or Markdown output.

Queued text is displayed as additional user input only when its saved origin explicitly identifies a human and its fields pass validation. Internal notifications, forwarded input, metadata-only records, and rendered system-reminder wrappers are excluded. Accepted text is rendered as plain text and may be included in search, clipboard content, Markdown output, and generated Resume and Handoff context. Raw correlation identifiers remain in the extension host; cards and search navigation use derived identifiers.

Delivered internal task notifications are accepted only when their saved origin identifies a supported task notification, and remain separate from human input. Notification details and raw text are displayed as bounded plain text. Recorded output-file and worktree paths are not opened, linked, or read to display these details.

### Claude Code plugin notes and model switch notices

The extension checks the saved note structure and the agreement of its plugin ownership fields. It uses bounded plain text for delivered note bodies in the Session Viewer, search index, and Markdown output. The extension's virtual Markdown document link provider skips the note body when scanning for file links.

Held note text and internal plugin data are excluded from those outputs. Automatic model switch notices use validated model identifiers and localized text for recognized reasons. Raw provider error details are excluded. Codex original-data exports contain the provider's session files as stored.

### Claude Code voice call transcripts and Advisor records

Voice call cards display text from saved local records. They keep transcripts separate from ordinary requests and turn counts and let you copy the text or include it in Markdown. Advisor cards show saved call and result status and may display available plain-text advice in the detailed view.

### Files sent by Claude Code

Recorded file names, descriptions, and delivery notices are treated as untrusted content and displayed as bounded plain text. File contents, including images, are not loaded automatically for these cards. URL schemes, control characters, and oversized paths are not accepted as local-file links.

Opening a file requires an explicit click. The extension host resolves the target from an attachment identifier in the current session model and validates the session and its revision; it does not accept an arbitrary path supplied by the Webview. Requests from stale cards or another session are rejected. File names containing `#` are resolved literally rather than treated as line-number fragments.

### Bundled translations

Translation files are validated at build time and packaged with the extension. At runtime, the extension reads only bundled locale files listed in the generated catalog and verifies their hashes. It does not load language packs from external paths or download translations.

## Reporting a Vulnerability

Please report suspected security vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/HizTam/codex-history-viewer/security/advisories/new).

Do not post vulnerability details, reproduction steps, exploit code, secrets, tokens, personal data, or other sensitive information in GitHub Discussions or other public channels.

For non-security bug reports, questions, and feature requests, use [GitHub Discussions](https://github.com/HizTam/codex-history-viewer/discussions).

When reporting a vulnerability, include:

- The affected extension version.
- The operating system and VS Code version.
- Reproduction steps using non-sensitive sample data.
- The expected and actual behavior.
- Any relevant dependency or VSIX version information.

Security-related fixes should avoid logging secrets, credentials, tokens, local file contents, or personally identifiable information.
