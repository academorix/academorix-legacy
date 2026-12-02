#!/usr/bin/env node
// Academorix file contract:
// Purpose: the frozen-records gate (ACA-2958 C4 m2): every applied migration and every file of a versioned legal record folder is pinned by its SHA-256 in .generated/frozen-records.sha256 (checked in); the check fails on any byte change to, or the removal of, a pinned file, and on an unpinned migration numbered at or below its service's pinned set. New migration files above the pinned set, new legal versions and new files pass. Window B rewrote the comments of 34 applied migrations (a roll would have recorded new hashes in the deploy roll ledger for files production already applied); this gate fails such a change at merge time.
// Boundary: reads the working tree's migration folders (services/**/migrations/*.sql, either layout) and legal version folders, and the base revision's manifest through read-only git (rev-parse, show); --write rewrites the manifest, adding new files only (it never re-pins a changed or missing file).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
//
//   node packages/academorix/cli/src/core/scripts/check/check-frozen-records.script.mjs [--base <rev>] [--write]
//   academorix check frozen-records [--base <rev>] [--write]       (also step 2 of `academorix check migrations`)
//
//   --base   the revision whose manifest every pin must survive unchanged (a pin is never edited away by hand). Default:
//            $FROZEN_RECORDS_BASE, else $MIGRATION_ORDER_BASE (CI: HEAD^1), else origin/development, else development.
//            A base that has no manifest yet (the manifest's first landing) is noted and skipped; an explicit --base that
//            does not resolve fails.
//   --write  pin the files the manifest does not hold yet (a new migration, a new legal version). Refuses, writing
//            nothing, while a pinned file is changed or missing: that is never re-pinned by the tool.
//
// Pins survive a folder move: a migration is pinned under its service (migration-order-lib serviceOf: development's
// service path, in either layout) and its file name; a legal file under its version folder (v1.0, v2.2 ...) and its file
// name. The manifest is sha256sum-shaped text, one `<sha256>  migrations/<service>/<file>` or `<sha256>  legal/<version>/<file>`
// line per file, hash first: a JSON `"<file>": "<sha256>"` pair reads as a credential to gitleaks' generic rule
// whenever a file name holds a word such as "key" or "token".
// Exit: 0 fine, 1 a problem, 2 a wrong command line.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { migrationFolders } from "./check-migration-numbers.script.mjs";
import { MIGRATION_FILE, makeGit, resolveCommit, serviceOf } from "./migration-order-lib.mjs";

/** The checked-in manifest, repository-relative. */
export const MANIFEST_PATH = ".generated/frozen-records.sha256";

/** Where the versioned legal record folders live: Window B's layout, then development's. */
export const LEGAL_ROOTS = ["apps/academorix/docs/src/internal/policies/legal", "docs/legal"];

/** A versioned legal record folder name: v1.0, v1.0.2, v2.2 (drafts/ and loose files are not records). */
const LEGAL_VERSION = /^v\d+(?:\.\d+)*$/;

const DEFAULT_BASES = ["origin/development", "refs/heads/development"];

/** The manifest's header (comment lines). Words gitleaks reads as a credential's name are kept out of it. */
const HEADER = [
  "# Frozen records (ACA-2958 C4): the SHA-256 of every applied migration (by service and file name) and of every file",
  "# in a versioned legal record folder (by version and file name). `academorix check frozen-records` (step 2 of",
  "# `academorix check migrations`) fails on a byte change to, or the removal of, a pinned file. New files are pinned",
  "# with --write, which never re-pins a changed one. Never edit a line by hand to let a changed file through.",
];
/** One pin line: `<sha256>  <migrations|legal>/<group>/<file>` (the group may hold slashes; the file never does). */
const PIN_LINE = /^([0-9a-f]{64}) {2}(migrations|legal)\/(.+)\/([^/]+)$/;

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const toPosix = (p) => p.split("\\").join("/");

/** The number and direction of a migration file name, or null. */
function migrationName(file) {
  const m = MIGRATION_FILE.exec(file);
  return m ? { number: Number(m[1]), direction: m[2] } : null;
}

/** Migration file names in Encore's order: number, then name. */
function byMigrationOrder(a, b) {
  const x = migrationName(a);
  const y = migrationName(b);
  if (x && y && x.number !== y.number) return x.number - y.number;
  if (x && !y) return -1;
  if (!x && y) return 1;
  return byCodePoint(a, b);
}

/**
 * The frozen records of the tree at `root`: each migration file (by service key, file name) and each legal record file
 * (by version, file name), with its repository path and SHA-256.
 * @param {string} root repository root
 * @returns {{ migrations: Map<string, Map<string, { path: string, sha256: string }>>, legal: Map<string, Map<string, { path: string, sha256: string }>>, problems: string[] }}
 */
export function treeRecords(root) {
  const migrations = new Map();
  const legal = new Map();
  const problems = [];
  const folderOf = new Map();
  const services = join(root, "services");
  if (existsSync(services))
    for (const folder of migrationFolders(services)) {
      const dir = toPosix(relative(root, folder));
      const key = serviceOf(dir);
      if (folderOf.has(key)) {
        problems.push(
          `${key}: two migration folders read as one service (${folderOf.get(key)} and ${dir}); keep one`,
        );
        continue;
      }
      folderOf.set(key, dir);
      const files = new Map();
      for (const f of readdirSync(folder)
        .filter((n) => n.endsWith(".sql"))
        .sort(byMigrationOrder))
        files.set(f, { path: `${dir}/${f}`, sha256: sha256(readFileSync(join(folder, f))) });
      migrations.set(key, files);
    }
  for (const legalRoot of LEGAL_ROOTS) {
    const base = join(root, legalRoot);
    if (!existsSync(base)) continue;
    for (const v of readdirSync(base).sort(byCodePoint)) {
      const dir = join(base, v);
      if (!LEGAL_VERSION.test(v) || !statSync(dir).isDirectory()) continue;
      if (legal.has(v)) {
        problems.push(`legal ${v}: found under two legal folders; keep one`);
        continue;
      }
      const files = new Map();
      for (const f of readdirSync(dir).sort(byCodePoint)) {
        const p = join(dir, f);
        if (statSync(p).isFile())
          files.set(f, { path: `${legalRoot}/${v}/${f}`, sha256: sha256(readFileSync(p)) });
      }
      legal.set(v, files);
    }
  }
  return { migrations, legal, problems };
}

/** The highest pinned up-migration number per service key. */
function pinnedHighest(files) {
  let top = null;
  for (const f of Object.keys(files ?? {})) {
    const m = migrationName(f);
    if (m && m.direction === "up" && (top === null || m.number > top)) top = m.number;
  }
  return top;
}

/**
 * The tree against the manifest.
 * @param {{ manifest: { migrations?: Record<string, Record<string, string>>, legal?: Record<string, Record<string, string>> }, tree: ReturnType<typeof treeRecords> }} p
 * @returns {{ problems: string[], added: string[] }} problems fail the gate; added are files the manifest does not pin yet
 */
export function compareRecords({ manifest, tree }) {
  const problems = [...tree.problems];
  const added = [];
  const pinnedMigrations = manifest.migrations ?? {};
  for (const [key, files] of Object.entries(pinnedMigrations)) {
    const now = tree.migrations.get(key);
    for (const [file, pinned] of Object.entries(files)) {
      const f = now?.get(file);
      if (!f)
        problems.push(
          `${key}/${file}: a pinned migration is missing. An applied migration is never deleted or renamed; restore it.`,
        );
      else if (f.sha256 !== pinned)
        problems.push(
          `${f.path}: the bytes of an applied migration changed (pinned ${pinned.slice(0, 12)}, now ${f.sha256.slice(0, 12)}). Restore its exact bytes (a comment counts) and put the change in a new migration.`,
        );
    }
  }
  for (const [key, files] of tree.migrations) {
    const pinned = pinnedMigrations[key] ?? {};
    const top = pinnedHighest(pinned);
    for (const [file, f] of files) {
      if (file in pinned) continue;
      const m = migrationName(file);
      if (m && m.direction === "up" && top !== null && m.number <= top)
        problems.push(
          `${f.path}: not pinned, but numbered at or below ${key}'s pinned migrations (highest ${top}). Only a migration above the applied set may be added.`,
        );
      else added.push(f.path);
    }
  }
  const pinnedLegal = manifest.legal ?? {};
  for (const [version, files] of Object.entries(pinnedLegal)) {
    const now = tree.legal.get(version);
    for (const [file, pinned] of Object.entries(files)) {
      const f = now?.get(file);
      if (!f)
        problems.push(
          `legal ${version}/${file}: a pinned legal record file is missing. A published version is never edited; restore it.`,
        );
      else if (f.sha256 !== pinned)
        problems.push(
          `${f.path}: the bytes of a published legal record changed (pinned ${pinned.slice(0, 12)}, now ${f.sha256.slice(0, 12)}). A change is a new version folder approved by the owner; restore the exact bytes.`,
        );
    }
  }
  for (const [version, files] of tree.legal)
    for (const [file, f] of files) if (!(file in (pinnedLegal[version] ?? {}))) added.push(f.path);
  return { problems, added };
}

/**
 * Every pin of the base manifest must be in the head manifest, unchanged: a pin is never edited or dropped to let a
 * changed file through.
 */
export function compareManifests(base, head) {
  const problems = [];
  for (const kind of ["migrations", "legal"])
    for (const [group, files] of Object.entries(base?.[kind] ?? {}))
      for (const [file, pinned] of Object.entries(files)) {
        const now = head?.[kind]?.[group]?.[file];
        if (now === undefined)
          problems.push(
            `${MANIFEST_PATH}: the base pins ${kind === "legal" ? "legal " : ""}${group}/${file}; the pin was removed`,
          );
        else if (now !== pinned)
          problems.push(
            `${MANIFEST_PATH}: the pin of ${kind === "legal" ? "legal " : ""}${group}/${file} was changed (base ${pinned.slice(0, 12)}, now ${now.slice(0, 12)})`,
          );
      }
  return problems;
}

/** The manifest of a tree (every file it holds), sorted: services and versions by code point, files in Encore's order. */
export function manifestOf(tree) {
  const group = (m) =>
    Object.fromEntries(
      [...m]
        .sort(([a], [b]) => byCodePoint(a, b))
        .map(([k, files]) => [k, Object.fromEntries([...files].map(([f, e]) => [f, e.sha256]))]),
    );
  return { migrations: group(tree.migrations), legal: group(tree.legal) };
}

/** The manifest's text as written to disk: the header, then one line per pin (migrations, then legal), in manifestOf's order. */
export function renderManifest(manifest) {
  const lines = [...HEADER];
  for (const kind of ["migrations", "legal"])
    for (const [group, files] of Object.entries(manifest[kind] ?? {}))
      for (const [file, pinned] of Object.entries(files))
        lines.push(`${pinned}  ${kind}/${group}/${file}`);
  return `${lines.join("\n")}\n`;
}

/**
 * The manifest's text → `{ migrations, legal }`. Throws on a line that is neither a comment, blank, nor a pin, and on a
 * file pinned twice.
 * @param {string} text
 */
export function parseManifest(text) {
  const manifest = { migrations: {}, legal: {} };
  for (const [i, line] of text.split("\n").entries()) {
    if (line === "" || line.startsWith("#")) continue;
    const m = PIN_LINE.exec(line);
    if (!m) throw new Error(`line ${i + 1} is not \`<sha256>  <migrations|legal>/<group>/<file>\``);
    const files = (manifest[m[2]][m[3]] ??= {});
    if (m[4] in files) throw new Error(`line ${i + 1}: ${m[2]}/${m[3]}/${m[4]} is pinned twice`);
    files[m[4]] = m[1];
  }
  return manifest;
}

/** Read a manifest's text, or a problem. */
function readManifest(text, where) {
  try {
    return { manifest: parseManifest(text) };
  } catch (e) {
    return { problem: `${where}: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/**
 * Run the gate (or --write). Never throws for a git problem.
 * @param {object} p
 * @param {string} p.root repository root
 * @param {boolean} [p.write]
 * @param {string} [p.base] explicit base revision
 * @param {Record<string, string | undefined>} [p.env]
 * @param {ReturnType<typeof makeGit>} [p.git]
 * @returns {{ code: number, lines: string[] }}
 */
export function runFrozenRecords({ root, write = false, base, env = process.env, git }) {
  const lines = [];
  const file = join(root, MANIFEST_PATH);
  const tree = treeRecords(root);
  const read = existsSync(file) ? readManifest(readFileSync(file, "utf8"), MANIFEST_PATH) : null;
  if (read?.problem) {
    lines.push(`frozen-records: ${read.problem}`);
    return { code: 1, lines };
  }
  const manifest = read?.manifest ?? null;
  if (write) {
    const { problems, added } = compareRecords({
      manifest: manifest ?? { migrations: {}, legal: {} },
      tree,
    });
    if (problems.length) {
      for (const p of problems) lines.push(`frozen-records: ${p}`);
      lines.push(
        `frozen-records: --write refused (${problems.length} problem(s)); a changed or missing pinned file is never re-pinned. ${MANIFEST_PATH} is unchanged.`,
      );
      return { code: 1, lines };
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, renderManifest(manifestOf(tree)));
    lines.push(`frozen-records: wrote ${MANIFEST_PATH} (${added.length} file(s) newly pinned)`);
    return { code: 0, lines };
  }
  if (!manifest) {
    lines.push(
      `frozen-records: ${MANIFEST_PATH} is missing; run academorix check frozen-records --write`,
    );
    return { code: 1, lines };
  }
  const { problems, added } = compareRecords({ manifest, tree });

  const candidates = base
    ? [base]
    : env.FROZEN_RECORDS_BASE
      ? [env.FROZEN_RECORDS_BASE]
      : env.MIGRATION_ORDER_BASE
        ? [env.MIGRATION_ORDER_BASE]
        : DEFAULT_BASES;
  const g = git ?? makeGit({ cwd: root });
  let baseNote = "";
  let baseTip = null;
  let baseName = "";
  try {
    for (const c of candidates) {
      baseTip = resolveCommit(g, c);
      if (baseTip) {
        baseName = c;
        break;
      }
    }
  } catch {
    baseTip = null;
  }
  if (!baseTip) {
    if (base) problems.push(`cannot resolve the base ${base}`);
    else baseNote = `; no base resolved (tried ${candidates.join(", ")}), pins not compared`;
  } else {
    const shown = g(["show", `${baseTip}:${MANIFEST_PATH}`], { allowFail: true });
    if (shown.status !== 0)
      baseNote = `; ${baseName} has no ${MANIFEST_PATH} yet (its first landing), pins not compared`;
    else {
      const baseRead = readManifest(shown.stdout, `${baseName}:${MANIFEST_PATH}`);
      if (baseRead.problem) problems.push(baseRead.problem);
      else problems.push(...compareManifests(baseRead.manifest, manifest));
      baseNote = `; every pin of ${baseName} ${baseTip.slice(0, 10)} kept`;
    }
  }

  if (problems.length) {
    for (const p of problems) lines.push(`frozen-records: ${p}`);
    lines.push(
      `frozen-records: ${problems.length} problem(s). Applied migrations and published legal texts are records: their bytes never change (ACA-2958 C4).`,
    );
    return { code: 1, lines };
  }
  const count = (m) => [...m.values()].reduce((n, files) => n + files.size, 0);
  lines.push(
    `frozen-records: ok (${count(tree.migrations)} migration file(s) in ${tree.migrations.size} service(s), ${count(tree.legal)} legal record file(s) in ${tree.legal.size} version(s); ${added.length} new, not pinned yet${baseNote})`,
  );
  if (added.length)
    lines.push(
      `frozen-records: pin the new file(s) with academorix check frozen-records --write: ${added.slice(0, 5).join(", ")}${added.length > 5 ? ` and ${added.length - 5} more` : ""}`,
    );
  return { code: 0, lines };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let values;
  try {
    ({ values } = parseArgs({
      options: { base: { type: "string" }, write: { type: "boolean", default: false } },
    }));
  } catch (e) {
    console.error(`frozen-records: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(2);
  }
  const root = resolve(fileURLToPath(new URL("../../../../../../..", import.meta.url)));
  const r = runFrozenRecords({ root, write: values.write, base: values.base });
  for (const l of r.lines) (r.code ? console.error : console.log)(l);
  process.exit(r.code);
}
