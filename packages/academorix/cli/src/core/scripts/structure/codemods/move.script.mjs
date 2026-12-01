#!/usr/bin/env node
// Move files or folders and rewrite every import that points at them (ADR 0010: moves are scripts).
//
//   node packages/academorix/cli/bin/academorix.mjs structure move <moves.json> [--dry-run]
//
// moves.json:
//   {
//     "moves": [ { "from": "services/lib/retry.ts", "to": "packages/backend-kit/src/core/retry.ts" }, … ],
//     "packages": { "packages/backend-kit": "@academorix/backend-kit" },   // optional
//     "existing": ["services/encore.gen"],                                   // optional: untracked paths that exist
//     "rules": ["services"]                                                  // optional: tools/scripts/codemods/rules/<name>.mjs
//   }
// --dry-run prints every `git mv` and every rewritten line, and writes nothing.
//
// Each `from` (a tracked file or folder) is `git mv`-ed to `to`. Then every relative specifier in every
// tracked code file (and every relative Markdown link / backtick path) is resolved against the OLD tree,
// mapped through the moves, and rewritten from the file's NEW location. When the new target sits inside one
// of `packages` and the importer is outside that package, the specifier becomes the package name plus the
// path under src/ (`@academorix/backend-kit/core/retry`; `src/index.ts` → the bare name), so the package's
// `exports` must expose it ("./*": "./src/*.ts"). Prints every file it rewrote. Run typecheck and the
// tests afterwards; prove nothing else changed (generated client, API inventory) before committing.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../../..");
const specFile = process.argv[2];
const dry = process.argv.includes("--dry-run");
if (!specFile || specFile.startsWith("--")) {
  console.error("usage: move.mjs <moves.json> [--dry-run]");
  process.exit(2);
}
const spec = JSON.parse(readFileSync(resolve(specFile), "utf8"));
const moves = (spec.moves ?? []).map((m) => ({
  from: m.from.replace(/\/$/, ""),
  to: m.to.replace(/\/$/, ""),
}));
const pkgs = Object.entries(spec.packages ?? {}).map(([dir, name]) => ({
  dir: dir.replace(/\/$/, ""),
  name,
}));
const existing = spec.existing ?? [];
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
// Pluggable rewrite rules (agreed by product-boundaries and platform-foundations, 19 Nov): a plan names them in
// `"rules": ["services", "apps"]`; each is tools/scripts/codemods/rules/<name>.mjs and may export
//   rewriteFile(text, { oldFile, newFile, mapPath, dry }) -> text   per tracked file, after the relative-path pass
//   after({ root, dry, moves, mapPath, changed })                   once, after every file (string paths, configs, format)
const rules = [];
for (const name of spec.rules ?? [])
  rules.push(
    await import(
      new URL(`../../../structure/codemods/rules/functions/${name}.function.mjs`, import.meta.url)
        .href
    ),
  );

/** Old repo path → new repo path (longest matching move wins). */
function mapPath(p) {
  let best = null;
  for (const m of moves)
    if ((p === m.from || p.startsWith(m.from + "/")) && (!best || m.from.length > best.from.length))
      best = m;
  return best ? best.to + p.slice(best.from.length) : p;
}
const pkgOf = (p) => pkgs.find((k) => p === k.dir || p.startsWith(k.dir + "/"));
/** `@scope/pkg/subpath` for a file, from the package's exports ("." and "./x/*" patterns). */
function exportSpecifier(pkg, file) {
  let exp = {};
  try {
    exp = JSON.parse(readFileSync(join(root, pkg.dir, "package.json"), "utf8")).exports ?? {};
  } catch {}
  for (const [key, target] of Object.entries(exp)) {
    // `academorix-source` is the package's own source condition (src files); it is what a file path maps to.
    const t =
      typeof target === "string"
        ? target
        : (target?.["academorix-source"] ?? target?.import ?? target?.default);
    if (typeof t !== "string") continue;
    const abs = posix.join(pkg.dir, t);
    if (!t.includes("*")) {
      if (abs === file) return key === "." ? pkg.name : pkg.name + key.slice(1);
      continue;
    }
    const [pre, post] = abs.split("*");
    if (file.startsWith(pre) && file.endsWith(post))
      return (
        pkg.name + key.slice(1).replace("*", file.slice(pre.length, file.length - post.length))
      );
  }
  return null;
}

const oldFiles = git("ls-files").split("\n").filter(Boolean);
const oldSet = new Set(oldFiles);
const oldDirs = new Set();
for (const f of oldFiles)
  for (let d = posix.dirname(f); d !== "." && !oldDirs.has(d); d = posix.dirname(d)) oldDirs.add(d);
const EXT = [
  "",
  ".ts",
  ".tsx",
  ".mts",
  ".js",
  ".mjs",
  ".json",
  "/index.ts",
  "/index.tsx",
  "/index.js",
];
/** The tracked file a specifier resolves to (with its extension), a folder, or null. */
function resolveOld(p) {
  if (existing.some((e) => p === e || p.startsWith(e + "/"))) return { path: p, ext: "" };
  for (const e of EXT) if (oldSet.has(p + e)) return { path: p + e, ext: e };
  if (p.endsWith(".js") && oldSet.has(p.replace(/\.js$/, ".ts")))
    return { path: p.replace(/\.js$/, ".ts"), ext: "" };
  if (oldDirs.has(p)) return { path: p, ext: "" };
  return null;
}

for (const m of moves) {
  if (!oldSet.has(m.from) && !oldDirs.has(m.from)) {
    console.error(`not tracked: ${m.from}`);
    process.exit(2);
  }
}
if (!dry)
  for (const m of moves) {
    mkdirSync(join(root, posix.dirname(m.to)), { recursive: true });
    if (existsSync(join(root, m.to)) && oldDirs.has(m.from)) {
      // The target folder already exists (an untracked node_modules, a placeholder): `git mv dir dir` would nest the
      // folder inside it, so the tracked files move one by one.
      for (const f of oldFiles.filter((x) => x.startsWith(`${m.from}/`))) {
        const dest = m.to + f.slice(m.from.length);
        if (existsSync(join(root, dest))) throw new Error(`target exists: ${dest}`);
        mkdirSync(join(root, posix.dirname(dest)), { recursive: true });
        git("mv", f, dest);
      }
    } else git("mv", m.from, m.to);
  }

const CODE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;
const DATA = /\.(json|jsonc|ya?ml|sh|toml)$/;
// A relative path token anywhere in a line (JSON/YAML/shell/script strings, `new URL("../x/${y}")`); it stops at
// quotes, whitespace and `${`, so the static prefix is resolved and the rest is left alone.
const TOKEN = /(?<![\w./@~-])(\.{1,2}\/[\w@.\-/*]*)/g;
const MD = /\.(md|mdx)$/;
const changed = [];
const lines = [];
for (const oldFile of oldFiles) {
  if (!CODE.test(oldFile) && !MD.test(oldFile) && !DATA.test(oldFile)) continue;
  const newFile = mapPath(oldFile);
  let src;
  try {
    src = readFileSync(join(root, dry ? oldFile : newFile), "utf8");
  } catch {
    continue;
  }
  const oldDir = posix.dirname(oldFile);
  const newDir = posix.dirname(newFile);
  const fix = (s) => {
    const cut = s.search(/[#?]/);
    const pathPart = cut === -1 ? s : s.slice(0, cut);
    const tail = cut === -1 ? "" : s.slice(cut);
    const trailing = pathPart.endsWith("/") && pathPart.length > 2 ? "/" : "";
    const target = posix.normalize(posix.join(oldDir, pathPart));
    if (target.startsWith("..")) return s;
    const hit = resolveOld(target);
    if (!hit) return s;
    const newTarget = mapPath(target);
    const pkg = pkgOf(mapPath(hit.path));
    if (pkg && CODE.test(oldFile) && !pkgOf(newFile)?.dir?.startsWith(pkg.dir)) {
      // A package's file seen from outside it: import by name, through the package's exports map.
      const named = exportSpecifier(pkg, mapPath(hit.path));
      if (named) return named;
      // A deep relative import into a package that exports no such path: keep it relative and say so.
      console.log(
        `  note: ${oldFile} reaches ${mapPath(hit.path)}, which ${pkg.name} does not export; kept relative`,
      );
    }
    if (newTarget === target && newDir === oldDir) return s;
    // A specifier without its extension keeps naming the same file when a folder of that name sits beside it
    // (`../land` is land.ts; from inside land/ the bare relative path would be "." = the folder): the relative path is
    // made to the file, then the extension is cut off.
    const toFile = hit.ext
      ? posix.relative(newDir, mapPath(hit.path)).slice(0, -hit.ext.length)
      : null;
    let rel = (toFile ?? posix.relative(newDir, newTarget)) || ".";
    if (!rel.startsWith(".")) rel = `./${rel}`;
    return rel + trailing + tail;
  };
  let next;
  if (CODE.test(oldFile) || DATA.test(oldFile)) next = src.replace(TOKEN, (m, s) => fix(s));
  else
    next = src
      .replace(/\]\((\.{1,2}\/[^)\s]+)\)/g, (m, s) => (fix(s) === s ? m : `](${fix(s)})`))
      .replace(/`(\.{1,2}\/[^`\s]+)`/g, (m, s) => (fix(s) === s ? m : `\`${fix(s)}\``));
  for (const r of rules) next = r.rewriteFile?.(next, { oldFile, newFile, mapPath, dry }) ?? next;
  if (next !== src) {
    changed.push(newFile);
    if (dry) {
      // The dry run shows every rewritten line, so the plan can be read before it is applied.
      const was = src.split("\n");
      next.split("\n").forEach((line, i) => {
        if (line !== was[i])
          lines.push(`${newFile}:${i + 1}  ${(was[i] ?? "").trim()}  ->  ${line.trim()}`);
      });
    } else writeFileSync(join(root, newFile), next);
  }
}
if (dry) for (const m of moves) console.log(`git mv ${m.from} ${m.to}`);
console.log(
  `${dry ? "would move" : "moved"} ${moves.length}, ${dry ? "would rewrite" : "rewrote"} ${changed.length} file(s)`,
);
for (const c of changed) console.log("  " + c);
if (dry) for (const l of lines) console.log("    " + l);
for (const r of rules) await r.after?.({ root, dry, moves, mapPath, changed });
