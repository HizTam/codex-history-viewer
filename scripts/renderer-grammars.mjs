import c from "@shikijs/langs/c";
import lua from "@shikijs/langs/lua";
import regexp from "@shikijs/langs/regexp";
import cppSource from "./renderer-grammars/cpp.tmLanguage.json";
import cppMacroSource from "./renderer-grammars/cpp.embedded.macro.tmLanguage.json";
import yamlBase from "./renderer-grammars/yaml.tmLanguage.json";
import yaml10 from "./renderer-grammars/yaml-1.0.tmLanguage.json";
import yaml11 from "./renderer-grammars/yaml-1.1.tmLanguage.json";
import yaml12 from "./renderer-grammars/yaml-1.2.tmLanguage.json";
import yaml13 from "./renderer-grammars/yaml-1.3.tmLanguage.json";
import yamlEmbedded from "./renderer-grammars/yaml-embedded.tmLanguage.json";
import hclSource from "../resources/licenses/hashicorp-syntax/hcl.tmGrammar.json";
import terraformSource from "../resources/licenses/hashicorp-syntax/terraform.tmGrammar.json";

// These four definitions are maintained here. Their patterns describe language syntax,
// independently of the upstream definitions replaced at bundle time.
export const glsl = [...c, {
  name: "glsl",
  scopeName: "source.glsl",
  patterns: [
    { match: "^\\s*#\\s*(?:version|extension|line|pragma)\\b", name: "keyword.control.directive.glsl" },
    { match: "\\b(?:precision|lowp|mediump|highp|uniform|buffer|shared|attribute|varying|layout|inout|flat|smooth|noperspective|centroid|coherent|readonly|writeonly)\\b", name: "storage.modifier.glsl" },
    { match: "\\b(?:[bdiu]?vec[234]|d?mat[234](?:x[234])?|[iu]?sampler\\w*|[iu]?image[123]\\w*|uint|atomic_uint)\\b", name: "storage.type.glsl" },
    { match: "\\bgl_[A-Za-z0-9_]+\\b", name: "support.variable.glsl" },
    { include: "source.c" },
  ],
}];

export const cppMacro = [...glsl, ...regexp, { ...cppMacroSource, name: "cpp-macro" }];
export const cpp = [...cppMacro, { ...cppSource, name: "cpp", aliases: ["c++"] }];

const configNumber = {
  match: "(?<![\\w.-])[+-]?\\d+(?:\\.\\d+)?(?:ms|[smhdwkKMGT])?(?![\\w.-])",
  name: "constant.numeric",
};
const configEscapes = { match: "\\\\.", name: "constant.character.escape" };
const configComment = { match: "#.*$", name: "comment.line.number-sign" };
const nginxVariable = { match: "\\$(?:\\{[A-Za-z_]\\w*\\}|[A-Za-z_]\\w*|[0-9]+)", name: "variable.other.nginx" };
const nginxDirectiveStart = "(?:^|(?<=[{};]))[ \\t]*";

export const nginx = [...lua, {
  name: "nginx",
  scopeName: "source.nginx",
  patterns: [
    { include: "#lua-embeddings" },
    configComment,
    { begin: '"', end: '"', name: "string.quoted.double.nginx", patterns: [configEscapes, nginxVariable] },
    { begin: "'", end: "'", name: "string.quoted.single.nginx", patterns: [configEscapes, nginxVariable] },
    nginxVariable,
    { match: nginxDirectiveStart + "([A-Za-z_][\\w-]*)(?=[ \\t;{])", captures: { 1: { name: "keyword.other.directive.nginx" } } },
    { match: "\\b(?:on|off)\\b", name: "constant.language.nginx" },
    configNumber,
    { match: "[{};]", name: "punctuation.separator.nginx" },
  ],
  repository: {
    "lua-embeddings": {
      patterns: [
        {
          begin: nginxDirectiveStart + "([A-Za-z][A-Za-z0-9_]*_by_lua_block)[ \\t]*(\\{)",
          beginCaptures: { 1: { name: "keyword.other.directive.nginx" }, 2: { name: "punctuation.section.block.begin.nginx" } },
          end: "\\}",
          endCaptures: { 0: { name: "punctuation.section.block.end.nginx" } },
          contentName: "meta.embedded.block.lua",
          patterns: [{ include: "#lua-braces" }, { include: "source.lua" }],
        },
        {
          begin: nginxDirectiveStart + "([A-Za-z][A-Za-z0-9_]*_by_lua)[ \\t]+([\"'])",
          beginCaptures: { 1: { name: "keyword.other.directive.nginx" }, 2: { name: "punctuation.definition.string.begin.nginx" } },
          end: "\\2",
          endCaptures: { 0: { name: "punctuation.definition.string.end.nginx" } },
          contentName: "meta.embedded.inline.lua",
          patterns: [configEscapes, { include: "source.lua" }],
        },
      ],
    },
    "lua-braces": { begin: "\\{", end: "\\}", patterns: [{ include: "#lua-braces" }, { include: "source.lua" }] },
  },
}];

const sshSubstitution = {
  match: "%[%A-Za-z]|\\$\\{[A-Za-z_]\\w*\\}",
  name: "constant.other.placeholder.ssh-config",
};
export const sshConfig = [{
  name: "ssh-config",
  scopeName: "source.ssh-config",
  patterns: [
    configComment,
    { match: "^[ \\t]*((?i:host|match))(?=[ \\t=])", captures: { 1: { name: "keyword.control.ssh-config" } } },
    { match: "^[ \\t]*([A-Za-z][A-Za-z0-9]*)(?=[ \\t=])", captures: { 1: { name: "keyword.other.directive.ssh-config" } } },
    { begin: '"', end: '"', name: "string.quoted.double.ssh-config", patterns: [configEscapes, sshSubstitution] },
    sshSubstitution,
    { match: "\\b(?i:yes|no|none|ask|accept-new)\\b", name: "constant.language.ssh-config" },
    configNumber,
    { match: "[!*?,=]", name: "punctuation.separator.ssh-config" },
  ],
}];

const tomlKeyPart = "(?:[A-Za-z0-9_-]+|\"(?:[^\"\\\\]|\\\\.)*\"|'[^'\\r\\n]*')";
const tomlKey = tomlKeyPart + "(?:[ \\t]*\\.[ \\t]*" + tomlKeyPart + ")*";
export const toml = [{
  name: "toml",
  scopeName: "source.toml",
  patterns: [
    configComment,
    {
      match: "^[ \\t]*(\\[\\[?)[ \\t]*(" + tomlKey + ")[ \\t]*(\\]\\]?)(?=[ \\t]*(?:#|$))",
      captures: {
        1: { name: "punctuation.definition.table.begin.toml" },
        2: { name: "entity.name.section.toml" },
        3: { name: "punctuation.definition.table.end.toml" },
      },
    },
    { match: "(?<![A-Za-z0-9_-])" + tomlKey + "(?=[ \\t]*=)", name: "variable.other.key.toml" },
    { begin: '"""', end: '"{3,5}', name: "string.quoted.triple.double.toml", patterns: [configEscapes] },
    { begin: "'''", end: "'{3,5}", name: "string.quoted.triple.single.toml" },
    { begin: '"', end: '"|$', name: "string.quoted.double.toml", patterns: [configEscapes] },
    { begin: "'", end: "'|$", name: "string.quoted.single.toml" },
    { match: "\\b(?:true|false)\\b", name: "constant.language.boolean.toml" },
    {
      match: "(?<![\\w.+-])(?:\\d{4}-\\d{2}-\\d{2}(?:[Tt ]\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?(?:[Zz]|[+-]\\d{2}:\\d{2})?)?|\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?)(?![\\w.])",
      name: "constant.other.datetime.toml",
    },
    {
      match: "(?<![\\w.+-])(?:0x[\\dA-Fa-f_]+|0o[0-7_]+|0b[01_]+|[+-]?(?:inf|nan|\\d[\\d_]*(?:\\.[\\d_]+)?(?:[eE][+-]?[\\d_]+)?))(?![\\w.])",
      name: "constant.numeric.toml",
    },
    { match: "[\\[\\]{},.=]", name: "punctuation.separator.toml" },
  ],
}];

// Shiki identifiers are registration metadata; the upstream grammar JSON is unmodified.
export const yaml = [
  { ...yamlBase, name: "yaml", aliases: ["yml"] },
  { ...yaml10, name: "yaml-1.0" },
  { ...yaml11, name: "yaml-1.1" },
  { ...yaml12, name: "yaml-1.2" },
  { ...yaml13, name: "yaml-1.3" },
  { ...yamlEmbedded, name: "yaml-embedded" },
];
export const hcl = [{ ...hclSource, name: "hcl" }];
export const terraform = [{ ...terraformSource, name: "terraform", aliases: ["tf", "tfvars"] }];
