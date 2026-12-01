// Academorix file contract:
// Purpose: applies the committed apps layout plan to one app: git mv through the move engine (imports, re-exports, dynamic import() and vi.mock specifiers, `@/` aliases), then the paths a move changes that are not imports (`new URL("./x", import.meta.url)`, `join(root, "lib", "x.ts")`, CSS @import/@source/url(), exact file paths named as strings), then the configured fixups, then the generated files a move makes stale (rebuilt by their own tool); idempotent.
// Boundary: edits only what a move makes stale (paths, never logic); record documents, the lockfile and the structure plans are never edited; what it cannot rewrite safely (a folder named in a script, a path built from segments) is reported for a fixup in apps-layout.json.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/repo-layout.md (section 4) and packages/academorix/cli/AGENTS.md (structure commands)
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { skipFile } from "../codemods/rules/functions/apps.function.mjs";
import { TEST as TEST_FILE } from "./apps-plan.function.mjs";
import {
  applyPlan,
  codeFiles,
  planMove,
  unitFiles,
  verifyResolves,
} from "./move-engine.function.mjs";

const posix = (p) => p.split(sep).join("/");
const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const git = (root, ...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};
const isDir = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/**
 * The moves of a plan still to do: the source is there and the target is not. `rel` is the unit's folder when it is not
 * `apps/<name>` (the refine stage runs after the products pass, in the placed folder).
 */
export function pendingMoves(repoRoot, name, moves, rel = `apps/${name}`) {
  const appDir = join(repoRoot, rel);
  return moves.filter((m) => existsSync(join(appDir, m.from)) && !existsSync(join(appDir, m.to)));
}

/** Fixups whose `from` text is still in their file. */
export function pendingFixups(repoRoot, fixups = []) {
  return fixups.filter((f) => {
    const p = join(repoRoot, f.file);
    if (!existsSync(p)) return false;
    const text = readFileSync(p, "utf8");
    return text.includes(f.from) && !(f.unless && text.includes(f.unless));
  });
}

/**
 * Runs one regeneration step: a generated file that a move makes stale and that its own tool rebuilds
 * (`{ file, env, argv }`: the repo-relative file, the environment variable that points the tool at the file
 * it reads and writes, the node arguments, run from the repo root). The tool works on a copy, so a dry run
 * writes nothing. True when the rebuilt file differs from the one in the tree; with `write` the tree's file
 * is replaced.
 */
export function runRegeneration(repoRoot, step, write) {
  const file = join(repoRoot, step.file);
  const dir = mkdtempSync(join(tmpdir(), "apps-regen-"));
  try {
    const copy = join(dir, "file");
    const before = existsSync(file) ? readFileSync(file, "utf8") : null;
    if (before !== null) writeFileSync(copy, before);
    execFileSync(process.execPath, step.argv, {
      cwd: repoRoot,
      env: { ...process.env, [step.env]: copy },
      stdio: ["ignore", "ignore", "pipe"],
    });
    const after = existsSync(copy) ? readFileSync(copy, "utf8") : null;
    if (after === before) return false;
    if (write && after !== null) writeFileSync(file, after);
    return true;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Regeneration steps whose rebuilt file differs from the tree's. */
export function pendingRegenerations(repoRoot, steps = []) {
  return steps.filter((s) => runRegeneration(repoRoot, s, false));
}

/** A relative path written the way a file names another: `./x` or `../x`, a trailing slash kept. */
export function relativeRef(fromDir, target, wantSlash) {
  let rel = posix(relative(fromDir, target)) || ".";
  if (!/^\.\.?(\/|$)/.test(rel)) rel = `./${rel}`;
  if (wantSlash && !rel.endsWith("/")) rel += "/";
  return rel;
}

/**
 * Rewrites the relative references of one text that are resolved against the file's own folder.
 * `refs(text)` yields `{ start, length, spec }`; `oldDir` is the folder the file was in, `newDir` the one it is in now;
 * `newOf(abs)` maps an old absolute path to its new one (or undefined when it did not move). A glob keeps its pattern:
 * only the part before the first wildcard segment is mapped. Returns `{ text, changed, missing }`.
 */
export function rewriteRelativeRefs(text, refs, oldDir, newDir, newOf) {
  const edits = [];
  const missing = [];
  for (const r of refs(text)) {
    // a reference to a root variable (`join(app, "lib", "x.ts")`) resolves against that root, not the file's folder
    const fromDir = r.baseOld ?? oldDir;
    const toDir = r.baseNew ?? newDir;
    const segs = r.spec.split("/");
    const globAt = segs.findIndex((s) => /[*{}[\]?]/.test(s));
    const head = globAt === -1 ? r.spec : segs.slice(0, globAt).join("/") || ".";
    const tail = globAt === -1 ? "" : segs.slice(globAt).join("/");
    const oldTarget = resolve(fromDir, head);
    const moved = newOf(oldTarget);
    const now = moved ?? oldTarget;
    if (!isFile(now) && !isDir(now)) {
      if (oldDir !== newDir || moved) missing.push(r.spec);
      continue;
    }
    let next = relativeRef(toDir, now, head.endsWith("/"));
    if (tail) next = `${next.replace(/\/$/, "")}/${tail}`;
    if (r.bare) next = next.replace(/^\.\//, "");
    if (next !== r.spec && next !== `./${r.spec}`) edits.push({ ...r, next });
  }
  let out = text;
  for (const e of edits.sort((a, b) => b.start - a.start))
    out =
      out.slice(0, e.start) +
      (e.render ? e.render(e.next) : e.next) +
      out.slice(e.start + e.length);
  return { text: out, changed: edits.length, missing };
}

/** Writes a relative path back as the string arguments of a `join(…)` / `resolve(…)` call, after its first one. */
const segmentArgs = (quote) => (next) =>
  next === "."
    ? ""
    : next
        .replace(/\/$/, "")
        .split("/")
        .filter((x) => x !== ".")
        .map((x) => `, ${quote}${x}${quote}`)
        .join("");

/**
 * The file's own folder written in place: import.meta.dirname, __dirname, `dirname(fileURLToPath(import.meta.url))` or
 * `fileURLToPath(new URL(".", import.meta.url))`.
 */
const SELF_DIRS = [
  "import\\.meta\\.dirname",
  "__dirname",
  "dirname\\(\\s*fileURLToPath\\(\\s*import\\.meta\\.url\\s*\\)\\s*\\)",
  "fileURLToPath\\(\\s*new\\s+URL\\(\\s*[\"']\\.\\/?[\"']\\s*,\\s*import\\.meta\\.url\\s*\\)\\s*\\)",
];

/** The names bound to the file's own folder (`const here = dirname(fileURLToPath(import.meta.url))`). */
function selfNames(text) {
  const ids = [...SELF_DIRS];
  for (const m of text.matchAll(
    /\b(?:const|let)\s+(\w+)\s*=\s*(?:dirname\(\s*fileURLToPath\(\s*import\.meta\.url\s*\)\s*\)|import\.meta\.dirname|fileURLToPath\(\s*new\s+URL\(\s*["']\.\/?["']\s*,\s*import\.meta\.url\s*\)\s*\))/g,
  ))
    ids.push(m[1]);
  return ids;
}

/** The string arguments of a call's argument list (`, "a", "b"`), or null when one is built (`${…}`). */
function stringArgs(list) {
  const parts = [...list.matchAll(/(["'])([^"'\n]*)\1/g)].map((x) => x[2]);
  return !parts.length || parts.some((x) => x.includes("${")) ? null : parts;
}

/**
 * Paths resolved against the file's own folder: `new URL("./x", import.meta.url)` and `new URL("..", import.meta.url)`
 * (a template literal's static folder prefix too: `new URL(`../src/${p}`, import.meta.url)`), and the literal segments of
 * `join(import.meta.dirname, "..", "x")` / `resolve(__dirname, …)` / `resolve(dirname(fileURLToPath(import.meta.url)), …)` /
 * `join(here, …)` where `here` is the file's folder. `new URL(".", …)` (the file's own folder) is left alone.
 */
export function urlRefs(text) {
  const out = [];
  const lit =
    /new\s+URL\(\s*(["'`])(\.\.(?:\/[^"'`$]*)?|\.\/[^"'`$]*)\1\s*,\s*import\.meta\.url\s*\)/g;
  for (const m of text.matchAll(lit)) {
    const start = m.index + m[0].indexOf(m[2], m[0].indexOf(m[1]));
    out.push({ start, length: m[2].length, spec: m[2] });
  }
  const tpl =
    /new\s+URL\(\s*`(\.\.?\/(?:[^`$]*\/)?)[^`$/]*\$\{[^`]*`\s*,\s*import\.meta\.url\s*\)/g;
  for (const m of text.matchAll(tpl)) {
    const start = m.index + m[0].indexOf("`") + 1;
    out.push({ start, length: m[1].length, spec: m[1] });
  }
  // a relative template prefix outside new URL: read(`../src/components/${p}`) (read from the file's folder)
  for (const m of text.matchAll(/`(\.\.?\/(?:[^`$]*\/)?)[^`$/]*\$\{/g)) {
    const start = m.index + 1;
    if (out.some((r) => r.start === start)) continue;
    out.push({ start, length: m[1].length, spec: m[1], tpl: true });
  }
  // a template path on the file's own folder: `${import.meta.dirname}/registry.ts`, `${dir}/../x`
  const own = new RegExp(`\`\\$\\{(?:${selfNames(text).join("|")})\\}/([^\`$]+)(?=\`|\\$\\{)`, "g");
  for (const m of text.matchAll(own)) {
    const path = m[1];
    const end = m.index + m[0].length;
    const closed = text[end] === "`";
    const head = closed ? path : path.slice(0, path.lastIndexOf("/") + 1);
    if (!head) continue;
    out.push({
      start: end - path.length,
      length: head.length,
      spec: head.replace(/\/$/, "") || ".",
      tpl: true,
      render: (next) => next.replace(/^\.\//, "") + (head.endsWith("/") ? "/" : ""),
    });
  }
  const seg = new RegExp(
    `\\b(?:join|resolve)\\(\\s*(?:${selfNames(text).join("|")})((?:\\s*,\\s*(["'])[^"'\\n]*\\2)+)`,
    "g",
  );
  for (const m of text.matchAll(seg)) {
    const parts = stringArgs(m[1]);
    if (!parts) continue;
    out.push({
      start: m.index + m[0].length - m[1].length,
      length: m[1].length,
      spec: parts.join("/"),
      render: segmentArgs(m[2]),
    });
  }
  return out;
}

/**
 * Paths joined to a root variable: `const app = resolve(dirname(fileURLToPath(import.meta.url)), "..")` (or
 * `fileURLToPath(new URL("..", import.meta.url))`, or `new URL("../..", import.meta.url).pathname`), then `join(app, "components", "x.tsx")` or `resolve(app, "lib/y.ts")`.
 * Each reference carries the root's folder before the move (`baseOld`, from the file's old folder) and after it (`baseNew`:
 * the same folder, or where it moved), so its segments are mapped from that root, not from the file's own folder. Only a
 * path written whole is mapped: `join(app, "components", name)` names a folder plus a built part, which a move can split,
 * so it is mapped only when `whole(folder)` says the folder moved as a whole (every file below it keeps its path).
 * A reader that joins its arguments to the root (`const read = (...p) => readFileSync(join(app, ...p))`) is followed
 * the same way: `read("lib", "site.ts")`.
 */
export function rootRefs(text, oldDir, newOf, whole = () => false) {
  const roots = new Map();
  const self = selfNames(text).join("|");
  const def = new RegExp(
    `\\b(?:const|let)\\s+(\\w+)\\s*=\\s*(?:(?:join|resolve)\\(\\s*(?:${self})((?:\\s*,\\s*(["'])[^"'\\n]*\\3)+)\\s*\\)|(?:fileURLToPath\\(\\s*)?new\\s+URL\\(\\s*(["'])(\\.\\.(?:\\/[^"'\\n]*)?)\\4\\s*,\\s*import\\.meta\\.url\\s*\\)(?:\\.pathname|\\s*\\)))`,
    "g",
  );
  for (const m of text.matchAll(def)) {
    const parts = m[2] ? stringArgs(m[2]) : [m[5]];
    if (!parts) continue;
    const base = resolve(oldDir, ...parts);
    if (base === oldDir) continue; // the file's own folder: urlRefs has it
    roots.set(m[1], base);
  }
  const out = [];
  // a path written whole is mapped; a folder followed by a built part only when that folder moved as a whole
  const add = (m, list, render, base) => {
    const parts = stringArgs(list);
    if (!parts) return;
    const end = m.index + m[0].length;
    const closed = /^\s*,?\s*\)/.test(text.slice(end, end + 8));
    if (!closed && !whole(resolve(base, ...parts))) return;
    out.push({
      start: end - list.length,
      length: list.length,
      spec: parts.join("/"),
      render,
      baseOld: base,
      baseNew: newOf(base) ?? base,
    });
  };
  const plainArgs = (quote) => (next) =>
    next
      .replace(/\/$/, "")
      .split("/")
      .filter((x, i, all) => x !== "." || all.length === 1)
      .map((x) => `${quote}${x}${quote}`)
      .join(", ");
  for (const [name, base] of roots) {
    const use = new RegExp(
      `\\b(?:join|resolve)\\(\\s*${name}((?:\\s*,\\s*(["'])[^"'\\n]*\\2)+)`,
      "g",
    );
    for (const m of text.matchAll(use)) add(m, m[1], segmentArgs(m[2]), base);
    // a template path on the root: `${WEB}/components/land/x.tsx` (a folder followed by `${…}` only when it moved whole)
    const tpl = new RegExp(`\`\\$\\{${name}\\}/([^\`$]+)(?=\`|\\$\\{)`, "g");
    for (const m of text.matchAll(tpl)) {
      const path = m[1];
      const end = m.index + m[0].length;
      const closed = text[end] === "`";
      const head = closed ? path : path.slice(0, path.lastIndexOf("/") + 1);
      if (!head) continue;
      const spec = head.replace(/\/$/, "");
      if (!closed && !whole(resolve(base, spec))) continue;
      out.push({
        start: end - path.length,
        length: head.length,
        spec,
        render: (next) => next.replace(/^\.\//, "") + (head.endsWith("/") ? "/" : ""),
        baseOld: base,
        baseNew: newOf(base) ?? base,
      });
    }
    // a reader that joins its arguments to the root: `const read = (...p) => readFileSync(join(SITES, ...p), "utf8")`
    const helpers = new Set();
    for (const re of [
      new RegExp(
        `\\b(?:const|let)\\s+(\\w+)\\s*=\\s*(?:async\\s*)?\\(\\s*\\.\\.\\.(\\w+)[^)]*\\)[^=\\n]*=>[^\\n]*?\\b(?:join|resolve)\\(\\s*${name}\\s*,\\s*\\.\\.\\.\\2\\s*\\)`,
        "g",
      ),
      new RegExp(
        `\\bfunction\\s+(\\w+)\\s*\\(\\s*\\.\\.\\.(\\w+)[^)]*\\)[^{]*\\{[^}]*?\\b(?:join|resolve)\\(\\s*${name}\\s*,\\s*\\.\\.\\.\\2\\s*\\)`,
        "g",
      ),
    ])
      for (const m of text.matchAll(re)) helpers.add(m[1]);
    for (const helper of helpers) {
      const call = new RegExp(
        `(?<![\\w.$])${helper}\\(\\s*((["'])[^"'\\n]*\\2(?:\\s*,\\s*(["'])[^"'\\n]*\\3)*)`,
        "g",
      );
      for (const m of text.matchAll(call)) add(m, m[1], plainArgs(m[2]), base);
    }
  }
  return out;
}

/** The folders a file's bare path strings may be written from: its own folder, root variables, template URL prefixes. */
function literalBases(text, oldDir, newDir, newOf) {
  const bases = [{ old: oldDir, now: newDir }];
  for (const r of rootRefs(text, oldDir, newOf).filter((x) => x.baseOld))
    if (!bases.some((b) => b.old === r.baseOld)) bases.push({ old: r.baseOld, now: r.baseNew });
  const self = selfNames(text).join("|");
  const def = new RegExp(
    `\\b(?:const|let)\\s+\\w+\\s*=\\s*(?:(?:join|resolve)\\(\\s*(?:${self})((?:\\s*,\\s*(["'])[^"'\\n]*\\2)+)\\s*\\)|(?:fileURLToPath\\(\\s*)?new\\s+URL\\(\\s*(["'])(\\.\\.(?:\\/[^"'\\n]*)?)\\3\\s*,\\s*import\\.meta\\.url\\s*\\)(?:\\.pathname|\\s*\\)))`,
    "g",
  );
  for (const m of text.matchAll(def)) {
    const parts = m[1] ? stringArgs(m[1]) : [m[4]];
    if (!parts) continue;
    const old = resolve(oldDir, ...parts);
    if (!bases.some((b) => b.old === old)) bases.push({ old, now: newOf(old) ?? old });
  }
  for (const m of text.matchAll(/new\s+URL\(\s*`(\.\.?\/(?:[^`$]*\/)?)\$\{/g)) {
    const old = resolve(oldDir, m[1]);
    if (!bases.some((b) => b.old === old)) bases.push({ old, now: newOf(old) ?? old });
  }
  return bases;
}

/**
 * Bare path strings handed to a reader (`read("../app.tsx")`, `read("components/panel.tsx")`): a string with a folder and a
 * file extension that names a file of the tree before the move from exactly one of the file's bases (`literalBases`). Import
 * specifiers are left to the move engine. `oldExists(abs)` says whether a file was there before the move. A relative
 * folder string (`"../lib/marketing/content"`, a prefix for built paths) is mapped from the file's own folder when that
 * folder moved as one, or kept pointing at the same folder when the file itself moved.
 */
export function literalRefs(text, oldDir, newDir, newOf, oldExists) {
  const bases = literalBases(text, oldDir, newDir, newOf);
  const out = [];
  const re =
    /(["'`])((?:\.\.?\/)*[\w@[\]().-]+(?:\/[\w@[\]().-]+)+\.(?:[cm]?tsx?|[cm]?jsx?|css|json|jsonc|html|md|mdx))\1/g;
  for (const m of text.matchAll(re)) {
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    if (/(?:\bfrom|\bimport|\brequire|\.mock|\bexport\s*\*\s*from)\s*\(?\s*$/.test(before))
      continue;
    let hits = bases.filter((b) => oldExists(resolve(b.old, m[2])));
    // a ./ or ../ string handed to `new URL(p, import.meta.url)` is read from the file's own folder first
    if (hits.length > 1 && /^\.\.?\//.test(m[2]) && hits[0] === bases[0]) hits = [bases[0]];
    if (hits.length !== 1) continue;
    out.push({
      start: m.index + 1,
      length: m[2].length,
      spec: m[2],
      baseOld: hits[0].old,
      baseNew: hits[0].now,
      bare: !/^\.\.?\//.test(m[2]),
    });
  }
  // a relative folder a file builds paths from (`const C = "../lib/marketing/content"`, then `${C}/local.ts`)
  const dirs = /(["'`])(\.\.?\/(?:[\w@[\]().-]+\/)*[\w@[\]()-][\w@[\]().-]*)\/?\1/g;
  for (const m of text.matchAll(dirs)) {
    if (/\.[a-z0-9]+$/i.test(m[2])) continue;
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    if (/(?:\bfrom|\bimport|\brequire|\.mock|\bexport\s*\*\s*from)\s*\(?\s*$/.test(before))
      continue;
    const abs = resolve(oldDir, m[2]);
    if (!newOf(abs) && !(isDir(abs) && oldDir !== newDir)) continue;
    out.push({ start: m.index + 1, length: m[2].length, spec: m[2] });
  }
  return out;
}

/** References found by more than one pass: the first one found keeps its place. */
export function withoutOverlaps(refs) {
  const kept = [];
  for (const r of refs)
    if (!kept.some((k) => r.start < k.start + k.length && k.start < r.start + r.length))
      kept.push(r);
  return kept;
}

/** Relative paths in CSS: @import, @source, @plugin, @config, @reference and url(). */
export function cssRefs(text) {
  const out = [];
  const re =
    /(@(?:import|source|plugin|config|reference)\s+(?:url\()?\s*|url\(\s*)(["']?)(\.\.?\/[^"')\s;]*)\2/g;
  for (const m of text.matchAll(re)) {
    const start = m.index + m[1].length + m[2].length;
    out.push({ start, length: m[3].length, spec: m[3] });
  }
  return out;
}

/**
 * Replaces exact path tokens in a text. `pairs` are `[old, new]` repo- or app-relative paths with an extension; a token
 * is not part of a longer path (`old` followed by a word character, `/` or `.ext` does not match). When `appName` is
 * given the tokens are app-relative and may follow `./`, `../` or the unit's own folder (`rel`, default `apps/<appName>`) only; with
 * `viaRelative` false (a file that moved, whose relative paths the path passes already mapped) they may follow the unit's folder only.
 * A token written root-absolute right after a quote (`"/src/lib/x.ts"`, a Vite URL) is mapped too.
 */
export function replacePathTokens(
  text,
  pairs,
  appName,
  viaRelative = true,
  rel = `apps/${appName}`,
  fileDir = null,
) {
  let out = text;
  let count = 0;
  for (const [from, to] of pairs) {
    if (!out.includes(from)) continue;
    const re = new RegExp(`(?<![\\w@-])${escapeRe(from)}(?![\\w/-]|\\.[\\w])`, "g");
    out = out.replace(re, (match, offset, whole) => {
      if (appName !== undefined && whole[offset - 1] === "/") {
        const before = whole.slice(Math.max(0, offset - 200), offset);
        const chain = viaRelative ? /(?:^|[^\w.-])((?:\.\.?\/)+)$/.exec(before) : null;
        // a relative path that already reaches an existing file was written by the relative pass (the file's own folder is the base): it stays
        const resolved = chain && fileDir && existsSync(resolve(fileDir, chain[1], match));
        const afterRelative = Boolean(chain) && !resolved;
        // root-absolute, as Vite names a module of the app: `"/src/lib/x.ts"`
        const rootAbsolute = /["'`(]\/$/.test(before);
        if (!afterRelative && !rootAbsolute && !before.endsWith(`${rel}/`)) return match;
      }
      count += 1;
      return to;
    });
  }
  return { text: out, count };
}

/**
 * The specifiers of moved files as a test pins them in a regular expression (`/from "\.\/lib\/embed\.ts"/`,
 * `/@\/lib\/registry-sport/`): `./<path>` from the app's root and each `@/` alias, with and without the extension, written
 * with `\.` and `\/`. Returns `[old, new]` pairs.
 */
export function escapedSpecPairs(moves, aliases = []) {
  const esc = (p) => p.replace(/\./g, "\\.").replace(/\//g, "\\/");
  const bare = (p) => p.replace(/\.[cm]?[jt]sx?$/, "");
  const pairs = new Map();
  for (const m of moves) {
    const forms = [["./", ""]];
    for (const a of aliases)
      forms.push([a.prefix, a.root === "." ? "" : `${a.root.replace(/\/$/, "")}/`]);
    for (const [prefix, root] of forms) {
      if (!m.from.startsWith(root) || !m.to.startsWith(root)) continue;
      const of = (p) => prefix + p.slice(root.length);
      pairs.set(esc(of(m.from)), esc(of(m.to)));
      if (bare(m.from) !== m.from) pairs.set(esc(of(bare(m.from))), esc(of(bare(m.to))));
    }
  }
  return [...pairs];
}

/** Replaces the escaped specifiers of `pairs` in a text, longest first, each match once. */
export function replaceEscapedSpecs(text, pairs) {
  if (!pairs.length) return { text, count: 0 };
  const map = new Map(pairs);
  const re = new RegExp(
    `(?:${[...map.keys()]
      .sort((a, b) => b.length - a.length)
      .map(escapeRe)
      .join("|")})(?![\\w-])`,
    "g",
  );
  let count = 0;
  const out = text.replace(re, (hit) => {
    count += 1;
    return map.get(hit) ?? hit;
  });
  return { text: out, count };
}

/** The `@/` alias specifiers of moved files (`@/lib/x`, `@/lib/x.ts`) as `[old, new]` pairs. */
export function aliasSpecPairs(moves, aliases = []) {
  const bare = (p) => p.replace(/\.[cm]?[jt]sx?$/, "");
  const pairs = new Map();
  for (const m of moves)
    for (const a of aliases) {
      const root = a.root === "." ? "" : `${a.root.replace(/\/$/, "")}/`;
      if (!m.from.startsWith(root) || !m.to.startsWith(root)) continue;
      const of = (p) => a.prefix + p.slice(root.length);
      pairs.set(of(m.from), of(m.to));
      if (bare(m.from) !== m.from) pairs.set(of(bare(m.from)), of(bare(m.to)));
    }
  return [...pairs];
}

/** Replaces whole quoted strings that are one of `pairs`' old specifiers (`"@/lib/x"` in a list a test checks). */
export function replaceQuotedSpecs(text, pairs) {
  if (!pairs.length) return { text, count: 0 };
  const map = new Map(pairs);
  const re = new RegExp(
    `(["'\`])(${[...map.keys()]
      .sort((a, b) => b.length - a.length)
      .map(escapeRe)
      .join("|")})\\1`,
    "g",
  );
  let count = 0;
  const out = text.replace(re, (whole, q, spec) => {
    count += 1;
    return `${q}${map.get(spec) ?? spec}${q}`;
  });
  return { text: out, count };
}

/** `[old, new]` repo paths of the gone folders that moved whole (`newOfDir(rel)` gives the new absolute folder or undefined). */
export function folderRenames(repoRoot, appRel, goneDirs, newOfDir) {
  const pairs = [];
  for (const d of goneDirs) {
    const to = newOfDir(d);
    if (to) pairs.push([`${appRel}/${d}`, posix(relative(repoRoot, to))]);
  }
  return pairs.sort((a, b) => b[0].length - a[0].length);
}

/** Replaces repo paths of moved folders (and of anything below them), never a longer name: `…/content-x` stays. */
export function replaceFolderPaths(text, pairs) {
  if (!pairs.length) return { text, count: 0 };
  const map = new Map(pairs);
  const re = new RegExp(
    `(?<![\\w@-])(?:${pairs.map(([from]) => escapeRe(from)).join("|")})(?![\\w-]|\\.[\\w])`,
    "g",
  );
  let count = 0;
  const out = text.replace(re, (hit) => {
    count += 1;
    return map.get(hit) ?? hit;
  });
  return { text: out, count };
}

const TEXT_EXT =
  /\.(?:[cm]?[jt]sx?|json|jsonc|ya?ml|md|mdx|css|html|sh|toml|txt|swift|py|rb|kt|gradle|plist|xml)$/;

/** Files to search for repo-relative path tokens: tracked text files that are not records. */
function candidates(repoRoot, patterns) {
  if (!patterns.length) return [];
  const listed = (() => {
    try {
      return git(repoRoot, "grep", "-lIzF", ...patterns.flatMap((p) => ["-e", p]), "--", ".");
    } catch {
      return "";
    }
  })();
  return listed
    .split("\0")
    .filter(Boolean)
    .filter((f) => !skipFile(f) && !f.startsWith(".generated/structure/") && TEXT_EXT.test(f));
}

const STRING_LITERAL = /(?:"[^"\n]*"|'[^'\n]*')/;
const LITERAL_RUN = new RegExp(
  `${STRING_LITERAL.source}(?:\\s*,\\s*${STRING_LITERAL.source})+`,
  "g",
);
const LITERAL_ITEM = /"([^"\n]*)"|'([^'\n]*)'/g;

/**
 * Paths written as a run of string arguments (`join(root, "src", "functions", "x.ts")`, `read("src", "x.ts")`, `["app", "[locale]", "layout.tsx"]`):
 * the longest tail of a run that spells the path of a moved file is written again with its new path. `same` maps the old path of a file of
 * the unit to its new path (read in a file of the unit only), `cross` maps `<unit>/<old path>` to `<unit>/<new path>` (read in any file: a
 * test of another app that names this app's file). A run is a list of two or more string literals; a template string or a variable ends it.
 * @returns {{ text: string, count: number }}
 */
export function rewriteSegmentRuns(text, same, cross) {
  let count = 0;
  const out = text.replace(LITERAL_RUN, (run) => {
    const items = [...run.matchAll(LITERAL_ITEM)].map((m) => ({
      value: m[1] ?? m[2],
      quote: m[0][0],
      start: m.index,
    }));
    for (let i = 0; i < items.length - 1; i++) {
      const key = items
        .slice(i)
        .map((x) => x.value)
        .join("/");
      const hit = same?.get(key) ?? cross.get(key);
      if (!hit || hit === key) continue;
      count += 1;
      const quote = items[i].quote;
      return `${run.slice(0, items[i].start)}${hit
        .split("/")
        .map((seg) => `${quote}${seg}${quote}`)
        .join(", ")}`;
    }
    return run;
  });
  return { text: out, count };
}

/**
 * Applies configured fixups (`{ file, from, to }`: exact text, applied once, idempotent) and records the outcome in `report`
 * (`fixups` counts the files changed, `unmatchedFixups` lists a fixup whose text is gone and whose result is not there either);
 * every file written is added to `touched`.
 */
export function runFixups(repoRoot, fixups = [], report, touched) {
  for (const fx of fixups) {
    // an insertion keeps its anchor in `to`: `unless` is the text that tells it was made (a second run skips it)
    if (fx.to.includes(fx.from) && !fx.unless)
      throw new Error(
        `fixup in ${fx.file}: "to" contains "from", so it would apply twice (give an "unless")`,
      );
    const p = join(repoRoot, fx.file);
    if (!existsSync(p)) {
      report.unmatchedFixups.push(`${fx.file}: file missing`);
      continue;
    }
    const text = readFileSync(p, "utf8");
    if (fx.unless && text.includes(fx.unless)) continue;
    if (text.includes(fx.from)) {
      writeFileSync(p, text.split(fx.from).join(fx.to));
      touched.add(p);
      report.fixups += 1;
    } else if (!text.includes(fx.to)) report.unmatchedFixups.push(`${fx.file}: ${fx.from}`);
  }
}

/**
 * Applies the pending moves of one app and every rewrite they need; returns a report.
 * `rel` is the unit's folder when it is not `apps/<name>`: the refine stage (src/ folders, kind suffixes, kebab-case names) runs after
 * the products pass, in the folder the unit was placed in (`apps/academorix/landing`, `workers/platform/edge`, `packages/shared/integrations/shopify`).
 * `runs` also rewrites the paths written as a run of string arguments (the refine stage: it renames files by their name, which an import does not name).
 * @param {{ repoRoot: string, name: string, config: object, moves: {from: string, to: string}[], format?: boolean, rel?: string, runs?: boolean }} opts
 */
export function applyApp({
  repoRoot,
  name,
  config,
  moves,
  format = true,
  rel = `apps/${name}`,
  runs = false,
}) {
  const appRel = rel;
  const unitName = appRel.split("/").at(-1); // a sibling unit names this one as `../<unitName>/…`
  const appDir = join(repoRoot, appRel);
  const pending = pendingMoves(repoRoot, name, moves, appRel);
  const report = {
    app: name,
    moved: pending.length,
    specifiers: 0,
    urls: 0,
    css: 0,
    strings: 0,
    fixups: 0,
    regenerated: 0,
    unmatchedFixups: [],
    folderReaders: [],
    unresolved: [],
    blocked: [],
    missing: [],
    broken: [],
    staleDirs: [],
  };
  const touched = new Set();
  const gone = new Set();
  if (pending.length) {
    const movedFrom = new Set(pending.map((m) => m.from));
    const keep = unitFiles(appDir).filter((f) => !movedFrom.has(f));
    const plan = planMove({
      repo: repoRoot,
      unit: appRel,
      map: { moves: pending, keep, aliases: config.aliases ?? [] },
      scan: config.scan ?? ["apps", "packages", "services", "workers", "infra"],
      protectedPaths: [],
      headers: false,
    });
    report.specifiers = plan.summary.specifiersRewritten;
    report.folderReaders = plan.folderReaders;
    report.unresolved = plan.unresolved.map((u) => `${u.file}: ${u.spec}`);
    report.blocked = plan.blocked.map((b) => `${b.file}: ${b.specs.join(", ")}`);
    const newOfAbs = new Map(plan.moves.map((m) => [m.from, m.to]));
    const oldOfAbs = new Map(plan.moves.map((m) => [m.to, m.from]));
    // Folders: an old folder whose files all moved under one new folder (with the same paths below it) maps as a whole;
    // a flat file that got its own folder (`components/x.tsx` -> `src/components/x/x.tsx`) maps its old folder one level up.
    const dirMap = new Map();
    const base = (p) => posix(p).split("/").pop();
    for (const [from, to] of newOfAbs) {
      for (const lift of [0, 1]) {
        let f = dirname(from);
        let t = dirname(to);
        for (let i = 0; i < lift; i++) t = dirname(t);
        while (f.startsWith(`${appDir}${sep}`) && base(f) === base(t)) {
          if (!dirMap.has(f)) dirMap.set(f, new Set());
          dirMap.get(f).add(t);
          f = dirname(f);
          t = dirname(t);
        }
      }
    }
    // a folder that moved as a whole: it is gone, and every file below it sits at the same path below its new place
    // (tests aside: each moves into __tests__ beside its subject)
    const whole = (abs) => {
      const to = newOf(abs);
      if (!to) return false;
      const pre = `${abs}${sep}`;
      let any = false;
      for (const [from, dest] of newOfAbs) {
        if (!from.startsWith(pre) || TEST_FILE.test(from)) continue;
        any = true;
        if (dest !== join(to, from.slice(pre.length))) return false;
      }
      return any;
    };
    // a file of the tree before the move: a moved file's old place, or a file that is there and was not moved in
    const oldExists = (abs) => newOfAbs.has(abs) || (isFile(abs) && !oldOfAbs.has(abs));
    const newOf = (abs) => {
      const hit = newOfAbs.get(abs);
      if (hit) return hit;
      const only = dirMap.get(abs);
      return only && only.size === 1 && !isDir(abs) ? [...only][0] : undefined;
    };
    applyPlan(plan, { repo: repoRoot });
    // git mv leaves the emptied folders on disk: remove them (an empty folder only), and note them as gone (before the path passes, which map a gone folder to its new place)
    for (const m of pending) {
      let d = dirname(m.from);
      while (d !== ".") {
        const abs = join(appDir, d);
        if (existsSync(abs)) {
          try {
            rmdirSync(abs);
          } catch {
            break; // not empty: it stays, and so do its parents
          }
        }
        gone.add(d);
        d = dirname(d);
      }
    }
    for (const e of plan.edits) touched.add(newOfAbs.get(e.file) ?? e.file);
    for (const m of plan.moves) touched.add(m.to);
    // `new URL("./x", import.meta.url)` and CSS references, resolved against the file's own folder
    const cssFiles = git(repoRoot, "ls-files", "-z", "--", appRel)
      .split("\0")
      .filter((f) => /\.(?:css|scss)$/.test(f))
      .map((f) => join(repoRoot, f));
    for (const file of [...codeFiles(appDir), ...cssFiles]) {
      const old = oldOfAbs.get(file) ?? file;
      const text = readFileSync(file, "utf8");
      const isCss = /\.(?:css|scss)$/.test(file);
      const refs = isCss
        ? cssRefs
        : (t) =>
            withoutOverlaps([
              ...urlRefs(t),
              ...rootRefs(t, dirname(old), newOf, whole),
              ...literalRefs(t, dirname(old), dirname(file), newOf, oldExists),
            ]);
      if (!refs(text).length) continue;
      const r = rewriteRelativeRefs(text, refs, dirname(old), dirname(file), newOf);
      for (const m of r.missing) report.missing.push(`${posix(relative(repoRoot, file))}: ${m}`);
      if (!r.changed) continue;
      writeFileSync(file, r.text);
      touched.add(file);
      if (isCss) report.css += r.changed;
      else report.urls += r.changed;
    }
    // exact paths named as strings: repo-relative everywhere, app-relative inside the app
    const repoPairs = pending.map((m) => [`${appRel}/${m.from}`, `${appRel}/${m.to}`]);
    const appPairs = pending.filter((m) => m.from.includes("/")).map((m) => [m.from, m.to]);
    for (const f of candidates(
      repoRoot,
      repoPairs.map((p) => p[0]),
    )) {
      const p = join(repoRoot, f);
      const r = replacePathTokens(readFileSync(p, "utf8"), repoPairs);
      if (!r.count) continue;
      writeFileSync(p, r.text);
      touched.add(p);
      report.strings += r.count;
    }
    for (const f of candidates(
      repoRoot,
      appPairs.map((p) => p[0]),
    )) {
      if (!f.startsWith(`${appRel}/`)) continue;
      const p = join(repoRoot, f);
      const r = replacePathTokens(
        readFileSync(p, "utf8"),
        appPairs,
        name,
        !oldOfAbs.has(p),
        appRel,
        dirname(p),
      );
      if (!r.count) continue;
      writeFileSync(p, r.text);
      touched.add(p);
      report.strings += r.count;
    }
    // import specifiers a test pins in a regular expression: `/from "\\.\\/lib\\/embed\\.ts"/`
    // and `@/` specifiers named as whole strings outside an import (a list of specifiers a test checks)
    const escPairs = escapedSpecPairs(pending, config.aliases ?? []);
    const quotedPairs = aliasSpecPairs(pending, config.aliases ?? []);
    for (const file of codeFiles(appDir)) {
      const r1 = replaceEscapedSpecs(readFileSync(file, "utf8"), escPairs);
      const r2 = replaceQuotedSpecs(r1.text, quotedPairs);
      if (!r1.count && !r2.count) continue;
      writeFileSync(file, r2.text);
      touched.add(file);
      report.strings += r1.count + r2.count;
    }
    // paths written as a run of string arguments: `join(root, "src", "functions", "x.ts")` (this app's files), `"mobile", "app", "x.tsx"` (another app's)
    const sameTable = new Map();
    const crossTable = new Map();
    for (const m of pending) {
      if (m.from.split("/").length < 2 || m.from === m.to) continue;
      sameTable.set(m.from, m.to);
      crossTable.set(`${name}/${m.from}`, `${name}/${m.to}`);
    }
    for (const f of runs
      ? git(repoRoot, "ls-files", "-z", "--", "apps", "workers", "packages/integrations")
          .split("\0")
          .filter(Boolean)
      : []) {
      if (!/\.(?:[cm]?[jt]sx?)$/.test(f)) continue;
      const p = join(repoRoot, f);
      if (!existsSync(p)) continue;
      const r = rewriteSegmentRuns(
        readFileSync(p, "utf8"),
        f.startsWith(`${appRel}/`) ? sameTable : null,
        crossTable,
      );
      if (!r.count) continue;
      writeFileSync(p, r.text);
      touched.add(p);
      report.strings += r.count;
    }
    // another app naming this one's files relatively: `../landing/lib/x.ts`
    const crossPairs = pending.map((m) => [`${unitName}/${m.from}`, `${unitName}/${m.to}`]);
    for (const f of candidates(
      repoRoot,
      crossPairs.map((p) => `../${p[0]}`),
    )) {
      if (f.startsWith(`${appRel}/`)) continue;
      const p = join(repoRoot, f);
      const r = replacePathTokens(readFileSync(p, "utf8"), crossPairs, name, true, appRel);
      if (!r.count) continue;
      writeFileSync(p, r.text);
      touched.add(p);
      report.strings += r.count;
    }
    // a folder that moved as a whole is renamed wherever the repo names it (an old `apps/<app>/lib/<folder>` path)
    const folderPairs = folderRenames(repoRoot, appRel, [...gone], (d) => {
      const abs = join(appDir, d);
      return whole(abs) ? newOf(abs) : undefined;
    });
    for (const f of candidates(
      repoRoot,
      folderPairs.map((p) => p[0]),
    )) {
      const p = join(repoRoot, f);
      const r = replaceFolderPaths(readFileSync(p, "utf8"), folderPairs);
      if (!r.count) continue;
      writeFileSync(p, r.text);
      touched.add(p);
      report.strings += r.count;
    }
  }
  // a folder renamed as a whole (an `assets` rule, `tests/` to `__tests__/`): its repo path is rewritten everywhere
  const folder = (p) => p.replace(/\/$/, "");
  const renames = [
    ...(config.rules ?? [])
      .filter((r) => r.kind === "assets" && !existsSync(join(appDir, r.from)))
      .map((r) => [`${appRel}/${folder(r.from)}`, `${appRel}/${folder(r.to)}`]),
    // a folder the refine stage moves as a whole (`app/` to `src/app/`, `.maestro/` to `__tests__/maestro/`) is renamed wherever the repo names it
    ...(config.refine?.move ?? [])
      .filter((m) => m.from.endsWith("/") && !existsSync(join(appDir, m.from)))
      .map((m) => [`${appRel}/${folder(m.from)}`, `${appRel}/${folder(m.to)}`]),
  ];
  for (const [from, to] of renames)
    if (to.startsWith(`${from}/`)) throw new Error(`rename ${from} -> ${to} would apply twice`);
  for (const f of candidates(
    repoRoot,
    renames.map((r) => r[0]),
  )) {
    const p = join(repoRoot, f);
    const before = readFileSync(p, "utf8");
    let text = before;
    for (const [from, to] of renames)
      text = text.replace(new RegExp(`(?<![\\w@-])${escapeRe(from)}(?![\\w-])`, "g"), to);
    if (text === before) continue;
    writeFileSync(p, text);
    touched.add(p);
    report.strings += 1;
  }
  // configured fixups (package.json globs, test includes, lint roots): exact text, applied once
  runFixups(repoRoot, config.fixups, report, touched);
  // generated files a move makes stale (a baseline that now counts files it did not scan): rebuilt by their own tool
  for (const step of config.regenerate ?? []) {
    if (!runRegeneration(repoRoot, step, true)) continue;
    touched.add(join(repoRoot, step.file));
    report.regenerated += 1;
  }
  // folders that are gone: every place that still names one is reported (a fixup in apps-layout.json fixes it)
  const goneRepo = [...gone].map((d) => `${appRel}/${d}`);
  for (const f of candidates(repoRoot, goneRepo)) {
    const text = readFileSync(join(repoRoot, f), "utf8");
    for (const d of goneRepo)
      if (new RegExp(`${escapeRe(d)}(?![\\w-])`).test(text)) report.staleDirs.push(`${f}: ${d}`);
  }
  const goneCross = [...gone].map((d) => `../${unitName}/${d}`);
  for (const f of candidates(repoRoot, goneCross)) {
    if (f.startsWith(`${appRel}/`)) continue;
    const text = readFileSync(join(repoRoot, f), "utf8");
    for (const d of goneCross)
      if (new RegExp(`${escapeRe(d)}(?![\\w-])`).test(text)) report.staleDirs.push(`${f}: ${d}`);
  }
  const configs = git(repoRoot, "ls-files", "-z", "--", appRel)
    .split("\0")
    .filter(
      (f) =>
        /(?:^|\/)(?:package\.json|tsconfig[\w.-]*\.json|[\w.-]+\.config\.[cm]?[jt]s|turbo\.jsonc|wrangler\.jsonc|eas\.json|app\.json)$/.test(
          f,
        ) || /\/scripts\/[^/]+\.[cm]?[jt]s$/.test(f),
    );
  for (const f of configs) {
    const text = readFileSync(join(repoRoot, f), "utf8");
    for (const d of gone)
      if (new RegExp(`(?<![\\w/.-])(?:\\./)?${escapeRe(d)}(?=[/"'\\s*]|$)`, "m").test(text))
        report.staleDirs.push(`${f}: ${d}`);
  }
  report.broken = verifyResolves(
    repoRoot,
    [...touched].filter((f) => /\.(?:[cm]?tsx?|[cm]?jsx?)$/.test(f) && existsSync(f)),
  );
  const formatter = join(repoRoot, "node_modules/.bin/oxfmt");
  const list = [...touched]
    .map((f) => posix(relative(repoRoot, f)))
    .filter((f) => /\.(?:[cm]?[jt]sx?|json)$/.test(f) && existsSync(join(repoRoot, f)));
  if (format && existsSync(formatter))
    for (let i = 0; i < list.length; i += 100)
      try {
        execFileSync(formatter, ["-c", ".oxfmtrc.jsonc", ...list.slice(i, i + 100)], {
          cwd: repoRoot,
          stdio: ["ignore", "ignore", "pipe"],
        });
      } catch (e) {
        if (!String(e.stderr).includes("Expected at least one target file"))
          report.unmatchedFixups.push("formatter: run oxfmt on the touched files");
      }
  report.staleDirs = [...new Set(report.staleDirs)].sort();
  return report;
}
