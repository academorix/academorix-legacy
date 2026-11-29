#!/usr/bin/env node
// IAM Conditions accept a small part of CEL: on resource.name only startsWith, endsWith and extract, plus
// resource.type / resource.service / request.time, comparisons, &&, || and !. A function outside that set
// (`resource.name.contains("/jobs/x/")`) is refused by Google when the binding is written ("undeclared reference
// to 'contains'"), so a bootstrap stops half-way on the owner's machine and Terraform fails at apply, never at
// validate or plan. The staging run of infra/stacks/academorix/vision/scripts/bootstrap.sh stopped that way on 28 Nov (ACA-2506).
//
// This check lists every IAM condition under infra/ and fails on a function IAM Conditions reject:
//   - *.sh: every `expression=...` (the value of `--condition=` or a variable that holds one), every YAML
//     `expression:` line a script writes, the file a literal `--condition-from-file` names, and any other line
//     holding CEL (`resource.name`, `request.time`, ...);
//   - *.tf: every `expression = ...` attribute (IAM `condition { }` blocks and the object literals that feed
//     them) and every string literal holding CEL (a local the expression refers to).
// Terraform's own contains() in a validation block or a local is not CEL and is never read. Workload Identity
// attribute conditions (`--attribute-condition`, `assertion.*`) are a different CEL dialect and are not IAM
// Conditions, so they are out of scope.
//
//   node packages/academorix/cli/bin/academorix.mjs check iam-conditions [<root>] [--list]   (default root: the repository's infra/;
//   --list prints every site; the test runs in `pnpm academorix test ci`)
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SKIP = new Set(["node_modules", ".terraform", ".git", "dist", "cdk.out", ".turbo"]);

/** CEL functions IAM Conditions reject (the method form `.f(`). */
export const REJECTED = [
  "contains",
  "matches",
  "size",
  "exists",
  "exists_one",
  "all",
  "map",
  "filter",
  "lowerAscii",
  "upperAscii",
  "indexOf",
  "lastIndexOf",
  "substring",
  "replace",
  "split",
  "join",
  "trim",
  "charAt",
];
const METHOD = new RegExp(`\\.\\s*(${REJECTED.join("|")})\\s*\\(`, "g");
// The global forms CEL also has (`size(x)`, `matches(s, re)`), and a bare contains( in CEL text.
const GLOBAL = /(?<![.\w])(size|matches|contains)\s*\(/g;
const CEL = /\b(resource\.(name|type|service)|request\.time)\b/;

/** The rejected functions an expression uses, e.g. [".contains("]; [] when it is fine. */
export function rejectedFunctions(expression) {
  const found = new Set();
  for (const m of expression.matchAll(METHOD)) found.add(`.${m[1]}(`);
  for (const m of expression.matchAll(GLOBAL)) found.add(`${m[1]}(`);
  return [...found];
}

const lineAt = (text, index) => text.slice(0, index).split("\n").length;
const unescape = (s) => s.replace(/\\(["'\\])/g, "$1");

/** Expressions in a gcloud condition file (YAML `expression:` lines or JSON "expression" values). */
function conditionFile(path) {
  const text = readFileSync(path, "utf8");
  const found = [];
  for (const m of text.matchAll(/^\s*expression:\s*(.+)$/gm))
    found.push({ line: lineAt(text, m.index), expression: m[1].trim() });
  for (const m of text.matchAll(/"expression"\s*:\s*"((?:\\.|[^"\\])*)"/g))
    found.push({ line: lineAt(text, m.index), expression: unescape(m[1]) });
  return found;
}

/** The expression that starts at `from` in a shell line, up to its closing quote and before ,title=. */
function shellValue(line, from, quote) {
  let end = line.length;
  if (quote === '"') {
    for (let i = from; i < line.length; i++) {
      if (line[i] === "\\") i++;
      else if (line[i] === '"') {
        end = i;
        break;
      }
    }
  } else if (quote === "'") {
    const i = line.indexOf("'", from);
    if (i >= 0) end = i;
  } else {
    const m = /\s/.exec(line.slice(from));
    if (m) end = from + m.index;
  }
  return line.slice(from, end).split(/,(?:title|description)=/)[0];
}

function shellSites(root, file, text) {
  const sites = [];
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    if (line.trim().startsWith("#")) return;
    const at = { file: relative(root, file), line: i + 1 };
    let hit = false;
    for (const m of line.matchAll(/(["']?)(?<![\w-])expression=/g)) {
      const quote = m[1] || (/(["'])[^"']*$/.exec(line.slice(0, m.index))?.[1] ?? "");
      const expression = unescape(shellValue(line, m.index + m[0].length, quote));
      sites.push({ ...at, kind: "gcloud --condition", expression });
      hit = true;
    }
    const yaml = /^\s*expression:\s*(.+)$/.exec(line);
    if (yaml) {
      sites.push({ ...at, kind: "condition file (heredoc)", expression: yaml[1].trim() });
      hit = true;
    }
    for (const m of line.matchAll(/--condition-from-file[= ]["']?([^"'\s$]+)["']?/g)) {
      const target = [join(root, "..", m[1]), join(root, m[1]), join(dirname(file), m[1])].find(
        (p) => existsSync(p),
      );
      if (!target) continue;
      for (const c of conditionFile(target))
        sites.push({
          file: relative(root, target),
          line: c.line,
          kind: "condition file",
          expression: c.expression,
        });
      hit = true;
    }
    if (!hit && CEL.test(line))
      sites.push({ ...at, kind: "CEL in a script", expression: line.trim() });
  });
  return sites;
}

/** Every HCL string literal (quoted or heredoc) outside comments: { start, line, content }, where the
 * content has each ${...} interpolation replaced by "…" (Terraform functions in it are not CEL). */
export function hclStrings(text) {
  const out = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    const c = text[i];
    if (c === "#" || (c === "/" && text[i + 1] === "/")) {
      while (i < n && text[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      const e = text.indexOf("*/", i + 2);
      i = e < 0 ? n : e + 2;
      continue;
    }
    if (c === "<" && text[i + 1] === "<") {
      const m = /^<<-?([A-Za-z_][A-Za-z0-9_]*)[ \t]*\n/.exec(text.slice(i, i + 200));
      if (m) {
        const bodyStart = i + m[0].length;
        const close = new RegExp(`^[ \\t]*${m[1]}[ \\t]*$`, "m").exec(text.slice(bodyStart));
        const body = close ? text.slice(bodyStart, bodyStart + close.index) : text.slice(bodyStart);
        out.push({ start: i, line: lineAt(text, i), content: body.replace(/\$\{[^}]*\}/g, "…") });
        i = close ? bodyStart + close.index + close[0].length : n;
        continue;
      }
    }
    if (c === '"') {
      let j = i + 1;
      let depth = 0;
      let content = "";
      while (j < n) {
        const d = text[j];
        if (depth === 0) {
          if (d === "\\") {
            content += d + (text[j + 1] ?? "");
            j += 2;
            continue;
          }
          if (d === '"' || d === "\n") break;
          if (d === "$" && text[j + 1] === "{") {
            depth = 1;
            content += "…";
            j += 2;
            continue;
          }
          content += d;
          j++;
        } else {
          if (d === "{") depth++;
          else if (d === "}") depth--;
          else if (d === '"') {
            j++;
            while (j < n && text[j] !== '"' && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
          }
          j++;
        }
      }
      out.push({ start: i, line: lineAt(text, i), content });
      i = j + 1;
      continue;
    }
    i++;
  }
  return out;
}

function terraformSites(root, file, text) {
  const sites = [];
  const at = (line) => ({ file: relative(root, file), line });
  const lineStart = (index) => text.lastIndexOf("\n", index - 1) + 1;
  for (const s of hclStrings(text)) {
    const before = text.slice(lineStart(s.start), s.start);
    const isExpression = /(^|[\s{,])expression\s*=\s*$/.test(before);
    const content = unescape(s.content);
    if (isExpression)
      sites.push({ ...at(s.line), kind: "terraform condition", expression: content });
    else if (CEL.test(content))
      sites.push({ ...at(s.line), kind: "terraform CEL literal", expression: content });
  }
  // `expression = local.x` (a reference): listed; the literal it names is a site of its own above.
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    const m = /^\s*expression\s*=\s*([^"\s<#].*)$/.exec(line);
    if (m)
      sites.push({
        ...at(i + 1),
        kind: "terraform condition (reference)",
        expression: m[1].trim(),
        reference: true,
      });
  });
  return sites;
}

/** Every IAM condition site under `root`, each with `rejected` (the functions IAM refuses; [] = fine). */
export function iamConditionSites(root) {
  const sites = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (SKIP.has(e.name)) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".sh")) sites.push(...shellSites(root, p, readFileSync(p, "utf8")));
      else if (e.name.endsWith(".tf"))
        sites.push(...terraformSites(root, p, readFileSync(p, "utf8")));
    }
  };
  walk(root);
  return sites.map((s) => ({ ...s, rejected: s.reference ? [] : rejectedFunctions(s.expression) }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const list = args.includes("--list");
  const rootArg = args.find((a) => !a.startsWith("--"));
  const root = resolve(
    rootArg ?? fileURLToPath(new URL("../../../../../../infra", import.meta.url)),
  );
  const sites = iamConditionSites(root);
  const bad = sites.filter((s) => s.rejected.length);
  for (const s of list ? sites : bad) {
    const verdict = s.rejected.length ? `REJECTED ${s.rejected.join(" ")}` : "ok";
    console.log(`${s.file}:${s.line}\t${s.kind}\t${verdict}\t${s.expression}`);
  }
  if (bad.length) {
    console.error(
      `check-iam-conditions: ${bad.length} IAM condition(s) use a function IAM Conditions reject. ` +
        'Use startsWith / endsWith / extract and ==: resource.name.extract("/jobs/{job}/") == "<job>".',
    );
    process.exit(1);
  }
  console.log(`check-iam-conditions: ok (${sites.length} IAM condition sites under ${root})`);
}
