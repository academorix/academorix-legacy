// Academorix file contract:
// Purpose: applies the committed packages plan (ACA-2841): git mv of every planned file, then every relative import, re-export, vi.mock path, path literal and path string that the move changes is rewritten.
// Boundary: idempotent (a move whose source is gone is skipped); edits only tracked text outside docs/, .agents/, .claude/, .generated/ and fixtures; never changes an exports map or a public specifier, because a file those name is pinned by the plan.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyPlan,
  planMove,
  relativeSpecifiers,
  resolveSpecifier,
  unitFiles,
  verifyResolves,
} from "./move-engine.function.mjs";
import { pendingMoves } from "./packages-plan.function.mjs";
import { isFrozenRecordPath } from "./migration-record.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const FIXUPS_FILE = join(here, "../../../config/structure/packages-fixups.json");

const SCAN = ["services", "apps", "packages", "tools", "ci", "tests", "infra", "workers"];
const LITERAL_EXT = /\.(?:[cm]?tsx?|[cm]?jsx?|jsonc?)$/;
const LITERAL =
  /(["'`])(\.{1,2}\/[^"'`\n\r${}?]*?\.(?:[cm]?tsx?|[cm]?jsx?|jsonc?|css|svg|txt|md|ya?ml))(?:\?[A-Za-z]+)?\1/g;
/** Prose, generated and vendored trees keep their text: docs move in their own wave, .claude is generated from .agents, fixtures describe fake trees. */
const NO_REWRITE = [
  "docs/",
  ".generated/",
  ".agents/",
  ".claude/",
  "pnpm-lock.yaml",
  "packages/academorix/cli/__tests__/fixtures/",
  "packages/academorix/cli/src/config/structure/codemods/",
];
const posixPath = (p) => p.split(sep).join("/");

const tracked = (repoRoot) =>
  execFileSync("git", ["ls-files", "-z"], { cwd: repoRoot, maxBuffer: 256 * 1024 * 1024 })
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .filter((f) => !NO_REWRITE.some((p) => f.startsWith(p)) && !isFrozenRecordPath(f))
    // an applied migration is immutable, even in a comment
    .filter((f) => !/(^|\/)migrations\//.test(f));

const readText = (file) => {
  try {
    const text = readFileSync(file, "utf8");
    return text.includes("\0") ? undefined : text;
  } catch {
    return undefined;
  }
};

const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

/** String literals that name a file by a relative path outside import position (`new URL("../../x.json", import.meta.url)`, a readFileSync path, a tsconfig path), rewritten for the new place of the file or of the reader. */
export function literalEdits({ files, moves, skipStarts }) {
  const edits = new Map();
  for (const file of files) {
    const text = readText(file);
    if (!text || !text.includes("./")) continue;
    const taken = skipStarts(file, text);
    const newFile = moves.get(file) ?? file;
    for (const m of text.matchAll(LITERAL)) {
      const start = m.index + 1;
      if (taken.has(start)) continue;
      const literal = m[2];
      const old = resolve(dirname(file), literal);
      // only a path whose reader or target moves can change; one that stays valid is never normalised
      if (!moves.has(file) && !moves.has(old)) continue;
      if (!isFile(old) && !moves.has(old)) continue;
      const target = moves.get(old) ?? old;
      let next = posixPath(relative(dirname(newFile), target));
      if (!/^\.\.?\//.test(next)) next = `./${next}`;
      if (next !== literal) {
        const list = edits.get(file) ?? [];
        list.push({ spec: literal, start, length: literal.length, next });
        edits.set(file, list);
      }
    }
  }
  return edits;
}

/** Path strings in tracked text: `packages/<family>/<pkg>/src/<file>` anywhere, and `src/<file>` inside the package that owns it. */
export function rewritePathStrings(repoRoot, oldToNew, packageRoots) {
  const changed = [];
  const full = /packages\/[a-z0-9-]+\/[a-z0-9-]+\/src\/[A-Za-z0-9_./@-]+/g;
  const inner = /(?<![\w/.@-])src\/[A-Za-z0-9_./@-]+/g;
  const segments =
    /(["'`])packages\1\s*,\s*(["'`])([a-z0-9-]+)\2\s*,\s*(["'`])([a-z0-9-]+)\4\s*,\s*(["'`])src\6((?:\s*,\s*(["'`])[^"'`,]+\8)+)/g;
  const lookup = (key) => {
    let k = key;
    while (k && !oldToNew.has(k) && /[.-]$/.test(k)) k = k.slice(0, -1);
    return oldToNew.has(k) ? { k, next: oldToNew.get(k) } : undefined;
  };
  for (const rel of tracked(repoRoot)) {
    const abs = join(repoRoot, rel);
    const text = readText(abs);
    if (!text || !(text.includes("src/") || /"src"|'src'/.test(text))) continue;
    const owner = packageRoots.find((p) => rel.startsWith(`${p}/`));
    let out = text.replace(full, (m) => {
      const hit = lookup(m);
      return hit ? `${hit.next}${m.slice(hit.k.length)}` : m;
    });
    // the same path written as separate segments: join(root, "packages", "<family>", "<pkg>", "src", "<file>.ts")
    out = out.replace(segments, (m, q1, q2, fam, q4, pkg, q6, rest) => {
      const parts = [...rest.matchAll(/(["'`])([^"'`,]+)\1/g)];
      const key = `packages/${fam}/${pkg}/src/${parts.map((x) => x[2]).join("/")}`;
      const next = oldToNew.get(key);
      if (!next) return m;
      const q = parts[0][1];
      const tail = next.slice(`packages/${fam}/${pkg}/src/`.length).split("/");
      return `${q1}packages${q1}, ${q2}${fam}${q2}, ${q4}${pkg}${q4}, ${q6}src${q6}${tail.map((t) => `, ${q}${t}${q}`).join("")}`;
    });
    if (owner) {
      out = out.replace(inner, (m) => {
        const hit = lookup(`${owner}/${m}`);
        return hit
          ? `${hit.next.slice(owner.length + 1)}${m.slice(hit.k.length - owner.length - 1)}`
          : m;
      });
    }
    if (out !== text) {
      writeFileSync(abs, out);
      changed.push(rel);
    }
  }
  return changed;
}

const URL_LITERAL = /new URL\(\s*(["'`])(\.{1,2}(?:\/[^"'`$\n]*)?)/g;

/**
 * `new URL("../x/", import.meta.url)` (also a template that starts with a path) in a file that moved: the path is kept pointing at the same place, from the new folder.
 * Only a path that exists (or sits in an existing folder, a generated file) is touched. Idempotent.
 * @param moves - `[{ from, to }]` repo-relative; only moves already applied (source gone, target there) are repaired.
 * @returns the repo-relative files rewritten.
 */
export function repairMovedPaths(repoRoot, moves) {
  const table = new Map(moves.map((m) => [resolve(repoRoot, m.from), resolve(repoRoot, m.to)]));
  const changed = [];
  for (const [from, to] of table) {
    if (existsSync(from) || !existsSync(to) || dirname(from) === dirname(to)) continue;
    const text = readText(to);
    if (!text || !text.includes("import.meta.url")) continue;
    const edits = [];
    for (const m of text.matchAll(URL_LITERAL)) {
      const path = m[2];
      const end = m.index + m[0].length;
      if (!text.slice(end, end + 300).includes("import.meta.url")) continue;
      const old = resolve(dirname(from), path);
      const target = table.get(old) ?? old;
      // a folder prefix must exist; a file may not exist yet (a generated one) when its folder does
      if (!existsSync(target) && (path.endsWith("/") || !existsSync(dirname(target)))) continue;
      let next = posixPath(relative(dirname(to), target));
      if (next === "") next = ".";
      if (!/^\.\.?(\/|$)/.test(next)) next = `./${next}`;
      if (path.endsWith("/") && !next.endsWith("/")) next = `${next}/`;
      if (next !== path) edits.push({ start: end - path.length, length: path.length, next });
    }
    if (!edits.length) continue;
    let out = text;
    for (const e of edits.sort((a, b) => b.start - a.start))
      out = out.slice(0, e.start) + e.next + out.slice(e.start + e.length);
    writeFileSync(to, out);
    changed.push(posixPath(relative(repoRoot, to)));
  }
  return changed;
}

/**
 * The hand fixes a moved file needs that no rule can find (a test that joins its own folder with a name, a package root found by counting `..`): each is `{ file, find, replace, all? }` in packages-fixups.json, applied once (every occurrence with `all`).
 * @returns `{ applied, unmatched }`: files changed, and fixups whose file has neither the old nor the new text.
 */
export function applyFixups(
  repoRoot,
  fixups = JSON.parse(readFileSync(FIXUPS_FILE, "utf8")).fixups,
) {
  const applied = [];
  const unmatched = [];
  for (const f of fixups) {
    const abs = join(repoRoot, f.file);
    const text = readText(abs);
    if (text === undefined) continue; // the package is not moved yet
    if (text.includes(f.find)) {
      writeFileSync(
        abs,
        f.all ? text.split(f.find).join(f.replace) : text.replace(f.find, f.replace),
      );
      applied.push(f.file);
    } else if (!text.includes(f.replace)) unmatched.push(`${f.file}: ${f.find}`);
  }
  return { applied, unmatched };
}

/** Baselines (`.generated/*-baseline.json`) whose keys are repo paths: a moved file keeps its count under its new path; keys that were sorted stay sorted. */
const BASELINES = [".generated/query-keys-baseline.json", ".generated/shared-logic-baseline.json"];

function renameKeys(value, oldToNew) {
  if (Array.isArray(value)) return value.map((v) => renameKeys(v, oldToNew));
  if (!value || typeof value !== "object") return value;
  const keys = Object.keys(value);
  const sorted = keys.every((k, i) => i === 0 || keys[i - 1].localeCompare(k) <= 0);
  let entries = keys.map((k) => [oldToNew.get(k) ?? k, renameKeys(value[k], oldToNew)]);
  if (sorted) entries = entries.sort(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(entries);
}

export function rewriteBaselines(repoRoot, oldToNew) {
  const changed = [];
  for (const rel of BASELINES) {
    const abs = join(repoRoot, rel);
    const text = readText(abs);
    if (!text) continue;
    const out = `${JSON.stringify(renameKeys(JSON.parse(text), oldToNew), null, 2)}\n`;
    if (out !== text) {
      writeFileSync(abs, out);
      changed.push(rel);
    }
  }
  return changed;
}

/**
 * Applies the pending moves of a plan.
 * @returns what changed, for the command to print.
 */
export function applyPackageMoves(repoRoot, plan) {
  const pending = pendingMoves(repoRoot, plan);
  if (!pending.length) return { moved: 0 };
  const unitDir = join(repoRoot, "packages");
  const strip = (p) => p.slice("packages/".length);
  const moved = new Set(pending.map((m) => strip(m.from)));
  const map = {
    moves: pending.map((m) => ({ from: strip(m.from), to: strip(m.to) })),
    keep: unitFiles(unitDir).filter((f) => !moved.has(f)),
  };
  const engine = planMove({
    repo: repoRoot,
    unit: "packages",
    map,
    scan: SCAN,
    protectedPaths: [],
    headers: false,
  });
  const moves = new Map(engine.moves.map((m) => [m.from, m.to]));
  // path literals outside import position
  const files = new Set(moves.keys());
  for (const rel of tracked(repoRoot)) if (LITERAL_EXT.test(rel)) files.add(join(repoRoot, rel));
  // a specifier the engine resolved is rewritten by the engine; one it cannot resolve (`x.md?raw`) is a path literal
  const skipStarts = (file, text) =>
    new Set(
      relativeSpecifiers(text)
        .filter((s) => resolveSpecifier(file, s.spec))
        .map((s) => s.start),
    );
  const extra = literalEdits({ files, moves, skipStarts });
  const byFile = new Map(engine.edits.map((e) => [e.file, e]));
  for (const [file, changes] of extra) {
    const known = byFile.get(file);
    if (known) known.changes.push(...changes);
    else {
      const entry = { file, changes };
      engine.edits.push(entry);
      byFile.set(file, entry);
    }
  }
  applyPlan(engine, { repo: repoRoot });
  const oldToNew = new Map(pending.map((m) => [m.from, m.to]));
  const roots = [...new Set(pending.map((m) => m.from.split("/").slice(0, 3).join("/")))];
  const strings = rewritePathStrings(repoRoot, oldToNew, roots);
  const baselines = rewriteBaselines(repoRoot, oldToNew);
  const urls = repairMovedPaths(repoRoot, pending);
  const fixups = applyFixups(repoRoot);
  const finalOf = (f) => moves.get(f) ?? f;
  const touched = [
    ...new Set([...engine.edits.map((e) => finalOf(e.file)), ...moves.values()]),
  ].filter((f) => /\.(?:[cm]?tsx?|[cm]?jsx?)$/.test(f) && existsSync(f));
  // a Vite query (`x.md?raw`) is not part of the file name
  const broken = verifyResolves(repoRoot, touched).filter((entry) => {
    const at = entry.indexOf(": ");
    const spec = entry.slice(at + 2);
    if (!/\?[A-Za-z]+$/.test(spec)) return true;
    return !resolveSpecifier(
      resolve(repoRoot, entry.slice(0, at)),
      spec.replace(/\?[A-Za-z]+$/, ""),
    );
  });
  return {
    moved: pending.length,
    specifiersRewritten: engine.summary.specifiersRewritten,
    literalsRewritten: [...extra.values()].reduce((n, l) => n + l.length, 0),
    stringFilesRewritten: strings.length + baselines.length,
    urlsRepaired: urls.length,
    fixupsApplied: fixups.applied.length,
    fixupsUnmatched: fixups.unmatched,
    folderReaders: engine.folderReaders,
    unresolvedInMovedFiles: engine.unresolved,
    broken,
  };
}

export { posix };
