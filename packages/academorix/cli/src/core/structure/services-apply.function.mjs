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
      (rel.startsWith("services/") && !rel.startsWith("services/scripts/")) ||
      rel.startsWith("docs/") ||
      rel.startsWith(".generated/structure/") ||
      rel.startsWith("packages/academorix/cli/src/config/structure/") ||
      rel.startsWith(".agents/specs/") ||
      rel === "pnpm-lock.yaml" ||
      rel.startsWith("apps/e2e/api/__fixtures__/")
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

/**
 * Edits for the string literals of a file that reads its neighbours by path (`join(__dirname, "stream.ts")`, `new URL("../..", import.meta.url)`):
 * each literal that names a moved file or folder, or climbs out of a folder that moved, is rewritten to reach the same target from the new folder.
 * Module specifiers are the move engine's business and are skipped here.
 */
export function readerEdits(file, text, movesAbs) {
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
      if (
        !skipAt.has(start) &&
        !ts.isImportDeclaration(node.parent) &&
        !ts.isExportDeclaration(node.parent)
      ) {
        const dotted = v.startsWith(".");
        const trailing = v.endsWith("/");
        const bare = !dotted && (FILE_EXT.test(v) || v === "migrations");
        if (dotted || bare) {
          const target = resolve(oldDir, v);
          const moved = movesAbs.get(target);
          const exists = moved !== undefined || existsSync(target);
          const movedDir = !moved && [...movesAbs.keys()].some((k) => k.startsWith(`${target}/`));
          if (exists || movedDir) {
            let nextTarget = moved ?? target;
            if (movedDir) {
              // a folder whose files all moved to one new folder keeps its identity through its files
              const hit = [...movesAbs].find(([k]) => k.startsWith(`${target}/`));
              const tail = hit[0].slice(target.length + 1);
              nextTarget = hit[1].slice(0, hit[1].length - tail.length - 1);
            }
            let rel = posix(relative(newDir, nextTarget)) || ".";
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
  const byFile = new Map(moved.edits.map((e) => [e.file, e]));
  for (const rel of moved.folderReaders) {
    const file = join(repo, rel);
    const found = readerEdits(file, readFileSync(file, "utf8"), movesAbs);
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
