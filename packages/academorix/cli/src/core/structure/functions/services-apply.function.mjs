// Academorix file contract:
// Purpose: applies the services plan: moves every file with git mv, rewrites every import, re-export, dynamic import and vi.mock specifier the move changes, and the path strings that name a moved file.
// Boundary: whole-file moves through the shared move engine (no behaviour change); only the files named in the plan move, and a second run finds nothing left to move.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import {
  applyPlan,
  applyStringPaths,
  planMove,
  relativeSpecifiers,
  unitFiles,
  verifyResolves,
} from "./move-engine.function.mjs";

import { loadTypescript } from "./services-resources.function.mjs";
import { isFrozenRecordPath } from "./migration-record.function.mjs";

const posix = (p) => p.split("\\").join("/");

/** Moves of the plan that still have a source on disk and no target yet. */
export function pendingServiceMoves(repo, plan) {
  const pending = [];
  for (const s of plan.services)
    for (const [from, to] of s.moves)
      if (
        existsSync(join(repo, "services", s.service, from)) &&
        !existsSync(join(repo, "services", s.service, to))
      )
        pending.push({ service: s.service, from, to });
  return pending;
}

/** The module map of the whole services folder: every move of the plan, everything else kept. */
export function servicesMap(repo, plan, only) {
  const servicesDir = join(repo, "services");
  const moves = [];
  const moved = new Set();
  for (const s of plan.services) {
    if (only && !only.includes(s.service)) continue;
    for (const [from, to] of s.moves) {
      if (!existsSync(join(servicesDir, s.service, from))) continue;
      moves.push({ from: `${s.service}/${from}`, to: `${s.service}/${to}` });
      moved.add(`${s.service}/${from}`);
    }
  }
  const keep = unitFiles(servicesDir).filter((f) => !moved.has(f));
  return { moves, keep };
}

/** Every `services/…` path token that names a moved file, outside the files the engine already rewrites. */
const TEXT_SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "encore.gen",
  ".turbo",
  "dist",
  ".next",
  ".expo",
]);
const TEXT_EXT = /\.(?:[cm]?[tj]sx?|json|jsonc|md|mdx|ya?ml|toml|sh|mjs|cjs|sql|txt|tf|py)$/;

function* textFiles(dir, skip) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (TEXT_SKIP_DIRS.has(e.name)) continue;
    const p = join(dir, e.name);
    if (skip(p)) continue;
    if (e.isDirectory()) yield* textFiles(p, skip);
    else if (TEXT_EXT.test(e.name) || e.name === ".gitignore") yield p;
  }
}

/**
 * Path strings: `services/<domain>/<service>/<old path>` written out in full (never a bare file name).
 * Docs and the generated plan files are not edited here.
 */
export function rewritePathStrings(repo, table, { dryRun = false } = {}) {
  // keys are service-relative (`care/safety/db.ts`)
  const byOld = new Map(
    table.map((m) => [m.old.slice("services/".length), m.next.slice("services/".length)]),
  );
  const skip = (p) => {
    const rel = posix(relative(repo, p));
    return (
      rel === "docs" ||
      isFrozenRecordPath(rel) || // an applied migration or a legal record is never rewritten
      (rel.startsWith("services/") && !rel.startsWith("services/scripts/")) ||
      rel.startsWith("docs/") ||
      rel.startsWith(".generated/structure/") ||
      rel.startsWith("packages/academorix/cli/src/config/structure/") ||
      // the move tools quote example paths in their own comments
      rel.startsWith("packages/academorix/cli/src/core/structure/") ||
      rel.startsWith(".agents/specs/") ||
      rel === "pnpm-lock.yaml" ||
      rel.startsWith("apps/e2e/src/__tests__/api/__fixtures__/")
    );
  };
  const changed = [];
  // `services/<domain>/<service>/<path>` and the bare `<domain>/<service>/<path>` that tools and gates list
  const re =
    /(?<![\w./-])(services\/)?((?:academy|care|coaching|comms|insights|money|platform|venue|vision)\/[a-z][a-z0-9-]*\/[A-Za-z0-9_./@()-]+)/g;
  for (const file of textFiles(repo, skip)) {
    let text;
    try {
      if (statSync(file).size > 2_000_000) continue;
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    if (!/(?:academy|care|coaching|comms|insights|money|platform|venue|vision)\//.test(text))
      continue;
    const next = text.replace(re, (tok, prefix, bare) => {
      const trimmed = bare.replace(/[.,;:)]+$/, "");
      const hit = byOld.get(trimmed);
      return hit ? (prefix ?? "") + hit + bare.slice(trimmed.length) : tok;
    });
    if (next !== text) {
      changed.push(posix(relative(repo, file)));
      if (!dryRun) writeFileSync(file, next);
    }
  }
  return changed;
}

/** `{ old: "services/a/b/x.ts", next: "services/a/b/src/…" }` for every move. */
export function moveTable(plan, only) {
  const table = [];
  for (const s of plan.services) {
    if (only && !only.includes(s.service)) continue;
    for (const [from, to] of s.moves)
      table.push({ old: `services/${s.service}/${from}`, next: `services/${s.service}/${to}` });
  }
  return table;
}

const PATH_TOKEN = /^[\w@./-]+$/;
const FILE_EXT = /\.(?:tsx?|mjs|json|sql|md|ya?ml)$/;
/** Calls whose string arguments are names to compare or titles, never paths to read. */
const NAME_METHODS = new Set([
  "startsWith",
  "endsWith",
  "includes",
  "indexOf",
  "lastIndexOf",
  "has",
  "test",
  "match",
  "matchAll",
  "replace",
  "replaceAll",
  "split",
  "localeCompare",
]);
const TITLE_CALLS = new Set(["describe", "it", "test", "suite", "bench", "expect"]);

/** Whether a literal is compared with a name, passed to a string method or used as a title (not a path that is read). */
function isNameContext(ts, node) {
  const p = node.parent;
  if (ts.isBinaryExpression(p)) {
    const k = p.operatorToken.kind;
    if (
      k === ts.SyntaxKind.EqualsEqualsToken ||
      k === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      k === ts.SyntaxKind.ExclamationEqualsToken ||
      k === ts.SyntaxKind.ExclamationEqualsEqualsToken
    )
      return true;
  }
  if (ts.isCaseClause(p)) return true;
  if (ts.isCallExpression(p) && p.arguments.includes(node)) {
    const c = p.expression;
    if (ts.isIdentifier(c) && TITLE_CALLS.has(c.text)) return true;
    if (ts.isPropertyAccessExpression(c)) {
      const n = c.name.text;
      if (NAME_METHODS.has(n) || /^to[A-Z]/.test(n) || TITLE_CALLS.has(n)) return true;
    }
  }
  return false;
}

/** Old files under a folder that moved with all of its files (`migrations`), else null. */
function movedFolderTarget(target, movesAbs, allOld) {
  const under = [...allOld].filter((f) => f.startsWith(`${target}/`));
  if (!under.length || !under.every((f) => movesAbs.has(f))) return null;
  const first = under[0];
  const tail = first.slice(target.length + 1);
  const to = movesAbs.get(first);
  const dir = to.slice(0, to.length - tail.length - 1);
  // every file keeps its place under that one new folder
  return under.every((f) => movesAbs.get(f) === `${dir}/${f.slice(target.length + 1)}`)
    ? dir
    : null;
}

/**
 * Edits for the string literals of a file that reads its neighbours by path (`join(__dirname, "stream.ts")`, `new URL("../../..", import.meta.url)`):
 * each literal that names a moved file or a folder that moved whole, or climbs out of a folder, is rewritten to reach the same target from the new folder.
 * Module specifiers are the move engine's business, and a literal that is compared with a name or is a title is left alone.
 * @param allOld - every file of the old tree (absolute), to tell a folder that moved whole from one that only lost files.
 */
export function readerEdits(file, text, movesAbs, allOld = new Set(movesAbs.keys())) {
  const ts = loadTypescript();
  const oldDir = dirname(file);
  const newDir = dirname(movesAbs.get(file) ?? file);
  const skipAt = new Set(relativeSpecifiers(text).map((s) => s.start));
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const edits = [];
  const visit = (node) => {
    const lit = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node : null;
    if (lit && lit.text.length < 200 && PATH_TOKEN.test(lit.text)) {
      const start = lit.getStart(sf) + 1;
      const v = lit.text;
      const spec =
        skipAt.has(start) ||
        ts.isImportDeclaration(node.parent) ||
        ts.isExportDeclaration(node.parent);
      if (!spec && !isNameContext(ts, lit)) {
        const dotted = v.startsWith(".");
        const trailing = v.endsWith("/");
        const bare = !dotted && (FILE_EXT.test(v) || v === "migrations");
        if (dotted || bare) {
          const target = resolve(oldDir, v.replace(/\/$/, ""));
          const moved = movesAbs.get(target);
          const folder = moved === undefined ? movedFolderTarget(target, movesAbs, allOld) : null;
          if (moved !== undefined || folder !== null || existsSync(target) || allOld.has(target)) {
            const next = moved ?? folder ?? target;
            let rel = posix(relative(newDir, next)) || ".";
            if (dotted && !rel.startsWith(".")) rel = `./${rel}`;
            if (trailing && !rel.endsWith("/")) rel += "/";
            if (rel !== v) edits.push({ spec: v, start, length: v.length, next: rel });
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return edits;
}

/**
 * Plans (writes nothing) the whole move: files, specifier edits, folder readers and what could not be rewritten.
 * @param only - limit to these services (the pilot).
 */
export function planServicesMove(repo, plan, only) {
  const map = servicesMap(repo, plan, only);
  const moved = planMove({
    repo,
    unit: "services",
    map: { moves: map.moves, keep: map.keep },
    scan: ["services", "apps", "packages", "workers", "infra", "tools", "ci", "tests"],
    protectedPaths: [],
    headers: false,
  });
  // folder readers: literal paths that name a moved neighbour, or climb out of a moved folder
  const movesAbs = new Map(moved.moves.map((m) => [m.from, m.to]));
  const allOld = new Set(unitFiles(join(repo, "services")).map((f) => join(repo, "services", f)));
  const byFile = new Map(moved.edits.map((e) => [e.file, e]));
  for (const rel of moved.folderReaders) {
    const file = join(repo, rel);
    const found = readerEdits(file, readFileSync(file, "utf8"), movesAbs, allOld);
    if (!found.length) continue;
    const entry = byFile.get(file);
    if (entry) entry.changes.push(...found);
    else {
      const e = { file, changes: found };
      moved.edits.push(e);
      byFile.set(file, e);
    }
    moved.summary.readerLiterals = (moved.summary.readerLiterals ?? 0) + found.length;
  }
  return moved;
}

/** Runs the move: git mv, specifier rewrites, then the path strings. Returns what changed. */
export function applyServicesMove(repo, plan, only) {
  const moved = planServicesMove(repo, plan, only);
  if (moved.blocked.length)
    throw new Error(`blocked references:\n${JSON.stringify(moved.blocked, null, 2)}`);
  const finalPath = new Map(moved.moves.map((m) => [m.from, m.to]));
  applyPlan(moved, { repo, git: true });
  applyStringPaths(moved.stringPaths, finalPath);
  const table = moveTable(plan, only);
  const strings = rewritePathStrings(repo, table);
  const touched = new Set(moved.edits.map((e) => e.file));
  const broken = verifyResolves(
    repo,
    [...touched].filter((f) => existsSync(f)),
  );
  return {
    summary: moved.summary,
    folderReaders: moved.folderReaders,
    strings,
    broken,
    unresolved: moved.unresolved,
  };
}

/** git: files of services/ that the plan moved, staged by `git mv`; nothing else to do here. */
export function gitHasChanges(repo) {
  return (
    execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" }).trim().length >
    0
  );
}
