#!/usr/bin/env node
// Purpose: report where the tracked files drift from apps/academorix/help/src/internal/standards/repo-layout.md (ADR 0052); `--strict` is the blocking gate (ACA-2841, Window B).
// Boundary: reads `git ls-files` and the text of tracked files only; never writes, moves or edits a file.
// Runtime: Node 24, no dependencies (`pnpm academorix structure check --strict`, the ci.yml step "Repository layout (strict, blocking …)").
// Governing contract: apps/academorix/help/src/internal/standards/repo-layout.md sections 1 to 7 and 9.
//
//   node packages/academorix/cli/bin/academorix.mjs structure check                 a summary per rule, with counts
//   node packages/academorix/cli/bin/academorix.mjs structure check --json          every finding: [{ rule, path, message }]
//   node packages/academorix/cli/bin/academorix.mjs structure check --unit apps/academorix/console    findings under one path only
//   node packages/academorix/cli/bin/academorix.mjs structure check --strict        exit 1 on any finding
//   node packages/academorix/cli/bin/academorix.mjs structure check --root <dir>    another git checkout (the tests use it)
//
// Without --strict the exit code is 0 whatever it finds; with --strict any finding exits 1 (the CI step).
//
// The rules (RULES below):
//   banned-folder   a `lib`, `utils` or `helpers` folder inside apps/, packages/ or workers/
//   services-lib    the same inside services/ (services/lib is the services' shared code): it moves
//                   in stage 2, so it is its own rule and the number stays visible
//   root-folder     a root folder outside the section 1 list
//   root-file       a loose root file outside the section 1 keep-list (ROOT_FILES below)
//   kind-folder     a `<name>.<kind>.ts` file outside the folder of its kind (KINDS below); only files
//                   that already use the `<name>.<kind>` form are read, nothing is guessed from content
//   unit-file       a unit misses a section 2 file, has `turbo.json` (rename to `turbo.jsonc`), or has
//                   a LICENSE while it is not a package. `tsconfig.json` is asked for when the unit has
//                   TypeScript of its own (a PHP plugin or a static deck has none); `vitest.config.ts`
//                   when its tests run on Vitest (a `vitest` call in its package.json scripts), and
//                   only then: a unit whose tests run on `node --test`, jiti or Playwright has no such file
//   test-location   a `*.test.*` / `*.spec.*` file outside a `__tests__/` folder (fixtures skipped; the
//                   e2e unit, apps/academorix/journeys, is skipped: its specs sit in the folder of their journey)
//   service-database  a service whose database is not in the one form: declared in src/database/database.ts beside
//                   src/database/migrations, re-exported by src/infra/database.ts (core/structure/services-database-form.function.mjs);
//                   judged by path always, and by the text of the two files and a second `new SQLDatabase(` when
//                   the caller passes a reader (the command line does)
//   naming          a folder or file under apps, packages, services or workers that is not lowercase kebab-case
//                   (framework-required names only through config/structure/layout-rules.config.mjs)
//   kind-suffix     a code file below a kind folder (actions/, functions/, constants/ …) without its `.<kind>` suffix
//   layout          an entry at a unit's root or in its src/ that the layout of its kind does not hold: an app root keeps only
//                   tool config, package docs, public/, __tests__/ and scripts/ (owner rule b); services, packages and workers
//                   have their own src/ folders (core/structure/layout-units.function.mjs)
//   product-placement  a unit that is not at <layer>/<product>/<unit> with a product key of .generated/product-map.json
//                   (packages/figentra/* and packages/integrations/* are shared scopes; apps/academorix/journeys stays top-level)
//   stale-path      a tracked file that names a path a move has taken away (needs the reader: the command line has it)
//   shim            a temporary shim left at an old path
//
// What a unit is (decided from how the repo is laid out on 19 Nov 2026):
//   - an app: `apps/<name>` with a package.json (a package.json deeper inside an app, such as
//     apps/academorix/console/src-tauri/e2e, is part of that app, not a unit of its own);
//   - a worker: `workers/<name>` with a package.json (workers/academorix/vision-worker is Python today and has
//     none, so it is not read as a unit until it gets one);
//   - a package: any folder under packages/ with a package.json (the families nest:
//     packages/<family>/<name>, and deeper);
//   - a service: `services/<area>/<name>` with an encore.service.ts. The services share ONE
//     package.json, turbo.jsonc, tsconfig.json and test config at services/ (one Encore app), so a
//     service is checked for its own README.md, AGENTS.md and CHANGELOG.md only (and a LICENSE it
//     should not have); services/ itself is checked as the shared unit with the full section 2 list.
//   A test file counts for the nearest unit that has a package.json (a service's tests count for
//   services/), and that unit then needs a vitest.config.ts.
//   tests/, infra/, tools/ and ci/ hold no units here: tests/ and ci/ are root-folder findings, infra/
//   and tools/ are not units in the standard.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { databaseFormFindings } from "#core/structure/functions/services-database-form.function.mjs";
import {
  findUnits,
  layoutFindings,
  placementFindings,
  productKeys,
  productOfUnits,
} from "#core/structure/functions/layout-units.function.mjs";
import {
  kindSuffixFindings,
  namingFindings,
} from "#core/structure/functions/layout-naming.function.mjs";
import {
  shimFindings,
  stalePathFindings,
} from "#core/structure/functions/stale-paths.function.mjs";

export { findUnits };

/** Rule ids, their summary labels and what each one reports. */
export const RULES = [
  {
    id: "banned-folder",
    label: "banned-folder",
    about: "lib/, utils/, helpers/ in apps, packages, workers",
  },
  {
    id: "services-lib",
    label: "services-lib (stage 2)",
    about: "lib/, utils/, helpers/ in services",
  },
  { id: "root-folder", label: "root-folder", about: "a root folder outside the section 1 list" },
  { id: "root-file", label: "root-file", about: "a loose root file outside the keep-list" },
  {
    id: "kind-folder",
    label: "kind-folder",
    about: "a <name>.<kind>.ts file outside its kind's folder",
  },
  { id: "unit-file", label: "unit-file", about: "a missing, misnamed or unwanted unit file" },
  { id: "test-location", label: "test-location", about: "a test outside __tests__/" },
  {
    id: "service-database",
    label: "service-database",
    about: "a database not in src/database/database.ts + the src/infra/database.ts re-export",
  },
  { id: "naming", label: "naming", about: "a folder or file that is not lowercase kebab-case" },
  { id: "kind-suffix", label: "kind-suffix", about: "a file in a kind folder without its .<kind>" },
  {
    id: "layout",
    label: "layout",
    about: "an entry at a unit's root or in its src/ that its layout does not hold",
  },
  {
    id: "product-placement",
    label: "product-placement",
    about: "a unit not at <layer>/<product>/<unit> with a known product",
  },
  { id: "stale-path", label: "stale-path", about: "a reference to a path a move has taken away" },
  { id: "shim", label: "shim", about: "a temporary shim at an old path" },
];

/**
 * The kind → folder map (section 7 kinds that have a folder in sections 3 to 6). `folder` is the
 * folder the file must sit in (at any depth below it); `beside` names a sibling it must sit next to.
 */
export const KINDS = {
  action: { folder: "actions" },
  query: { folder: "queries" },
  model: { folder: "models" },
  schema: { folder: "schemas" },
  event: { folder: "events" },
  listener: { folder: "listeners" },
  error: { folder: "errors" },
  constant: { folder: "constants" },
  enum: { folder: "enums" },
  type: { folder: "types" },
  function: { folder: "functions" },
  store: { folder: "stores" },
  config: { folder: "config" }, // a tool config beside a package.json (vite.config.ts …) is not read
  plugin: { folder: "build" },
  props: { beside: "component" }, // <name>.props.ts next to <name>.tsx
};

/** Section 1: the root folders. */
export const ROOT_FOLDERS = [
  "apps",
  "services",
  "packages",
  "workers",
  "tools",
  "infra",
  "assets",
  ".agents",
  ".claude",
  ".github",
  // what a tool reads only at the root
  ".changeset", // changesets
  ".generated", // machine-written repo-level files
  "patches", // pnpm patchedDependencies
];

/** Where a root folder outside the list goes, when the standard says so. */
const ROOT_FOLDER_HINTS = {
  ci: "merges into tools/ci/ (section 8, stage 1)",
  docs: "goes: every document, the ADRs included, lives in apps/academorix/help/src/internal/ (sections 1 and 8)",
  ".opencode": "is deleted (section 8)",
  tests: "open point (section 10): recommended to become the apps/academorix/journeys unit",
};

/**
 * Section 1: the root keep-list. The standard names the files; "the lint and format configs" and
 * the files a tool needs at the root are spelled out here (marked).
 */
export const ROOT_FILES = [
  "README.md",
  "LICENSE",
  "SECURITY.md",
  "CONTRIBUTING.md",
  "AGENTS.md",
  "CLAUDE.md",
  "llms.txt",
  "package.json",
  "pnpm-workspace.yaml",
  "turbo.jsonc",
  "lefthook.yml",
  "mise.toml",
  "osv-scanner.toml",
  "runway.yaml",
  // the lint and format configs
  ".oxlintrc.jsonc",
  ".oxfmtrc.jsonc",
  ".editorconfig",
  ".commitlintrc.yaml",
  "cspell.config.yaml",
  "knip.jsonc",
  // what git and pnpm read only at the root
  ".gitignore",
  ".gitattributes",
  ".npmrc",
  "pnpm-lock.yaml",
  // what a tool reads only at the root (ACA-2841, section 1)
  ".mergify.yml", // Mergify
  ".easignore", // EAS Build
  ".actrc", // act (local CI)
];
/** `.gitleaks*` (section 1). */
const ROOT_FILE_PATTERNS = [/^\.gitleaks/];

/** Where a loose root file goes, when the standard says so. */
const ROOT_FILE_HINTS = {
  "REMAINING-TASKS.md": "goes: Linear is the work list and git keeps the history (section 1)",
};

/** Section 2: the files at a unit's top. */
const UNIT_FILES = [
  "package.json",
  "turbo.jsonc",
  "tsconfig.json",
  "README.md",
  "AGENTS.md",
  "CHANGELOG.md",
];
const SERVICE_FILES = ["README.md", "AGENTS.md", "CHANGELOG.md"];

/** The units whose whole job is tests: a spec sits in the folder of its journey, not in `__tests__/` (section 7). */
export const E2E_UNITS = new Set(["apps/academorix/journeys"]);

const BANNED = new Set(["lib", "utils", "helpers"]);
const TS_FILE = /\.[cm]?tsx?$/;
const CODE_EXT = /\.(?:[cm]?[jt]sx?)$/;
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const CODE_ROOTS = new Set(["apps", "packages", "workers", "services"]);

const dirOf = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const baseOf = (p) => p.slice(p.lastIndexOf("/") + 1);
const under = (p, d) => d === "" || p === d || p.startsWith(`${d}/`);

/** True when a unit's package.json runs its tests on Vitest (a script calls `vitest`). Unreadable text counts as yes. */
function runsOnVitest(text) {
  if (text === null || text === undefined) return true;
  try {
    return Object.values(JSON.parse(text).scripts ?? {}).some((s) => /\bvitest\b/.test(String(s)));
  } catch {
    return true;
  }
}

/**
 * Every finding for a list of tracked paths (repo-relative, forward slashes). `read(path)` (optional) gives the text
 * of a tracked file: with it the database files are also held to their exact shape.
 */
export function analyse(files, { read = null } = {}) {
  const set = new Set(files);
  const out = [];
  const add = (rule, path, message) => out.push({ rule, path, message });

  // (a) root folders and loose root files
  const rootFolders = new Set();
  for (const f of files) {
    if (f.includes("/")) rootFolders.add(f.split("/")[0]);
    else if (!ROOT_FILES.includes(f) && !ROOT_FILE_PATTERNS.some((re) => re.test(f)))
      add("root-file", f, `loose root file not in the keep-list${hint(ROOT_FILE_HINTS[f])}`);
  }
  for (const d of [...rootFolders].sort())
    if (!ROOT_FOLDERS.includes(d))
      add("root-folder", d, `root folder not in the section 1 list${hint(ROOT_FOLDER_HINTS[d])}`);

  // (a) lib / utils / helpers folders: one finding per folder, with its file count
  const banned = new Map();
  for (const f of files) {
    const parts = f.split("/");
    if (!CODE_ROOTS.has(parts[0])) continue;
    for (let i = 1; i < parts.length - 1; i++)
      if (BANNED.has(parts[i])) {
        const folder = parts.slice(0, i + 1).join("/");
        banned.set(folder, (banned.get(folder) ?? 0) + 1);
      }
  }
  for (const [folder, count] of [...banned].sort(([a], [b]) => a.localeCompare(b))) {
    const word = baseOf(folder);
    const counted = `${count} file${count === 1 ? "" : "s"}`;
    if (folder.startsWith("services/"))
      add(
        "services-lib",
        folder,
        folder === "services/lib"
          ? `the services' shared code (${counted}); moves into modules in stage 2`
          : `${word}/ folder (${counted}); moves into modules in stage 2`,
      );
    else
      add(
        "banned-folder",
        folder,
        `${word}/ folder (${counted}): a file goes in the folder for its kind`,
      );
  }

  // (b) kind / folder mismatches
  for (const f of files) {
    if (!CODE_ROOTS.has(f.split("/")[0]) || !CODE_EXT.test(f) || f.endsWith(".d.ts")) continue;
    const bits = baseOf(f).replace(CODE_EXT, "").split(".");
    if (bits.length < 2) continue;
    const kind = bits.at(-1);
    const rule = KINDS[kind];
    if (!rule) continue;
    const dir = dirOf(f);
    const ext = f.slice(f.lastIndexOf("."));
    if (rule.beside) {
      const stem = bits.slice(0, -1).join(".");
      if (![".tsx", ".jsx"].some((e) => set.has(`${dir}/${stem}${e}`)))
        add("kind-folder", f, `.props${ext} sits beside its component (${stem}.tsx not found)`);
      continue;
    }
    if (
      kind === "config" &&
      (set.has(`${dir}/package.json`) || set.has(`${dir}/encore.service.ts`))
    )
      continue; // a tool config at a unit's top
    if (!dir.split("/").includes(rule.folder))
      add("kind-folder", f, `.${kind}${ext} belongs in a ${rule.folder}/ folder`);
  }

  // (c) the files at each unit's top
  const units = findUnits(files);
  const packageUnits = units.filter((u) => u.kind !== "service" && !u.python);
  // the unit that owns each TypeScript file: its nearest folder with a package.json (a nested package is its own)
  const packageDirs = new Set(files.filter((f) => baseOf(f) === "package.json").map(dirOf));
  const typeScriptOwners = new Set();
  for (const f of files) {
    if (!TS_FILE.test(f) || f.endsWith(".d.ts")) continue;
    let d = dirOf(f);
    while (d !== "" && !packageDirs.has(d)) d = dirOf(d);
    typeScriptOwners.add(d);
  }
  const testedUnits = new Set();
  for (const f of files) {
    if (!TEST_FILE.test(f)) continue;
    const owner = nearest(packageUnits, f);
    if (owner) testedUnits.add(owner.path);
  }
  for (const u of units) {
    if (u.python) continue; // a Python worker follows its language's layout, not section 2
    const has = (name) => set.has(`${u.path}/${name}`);
    const at = (name) => `${u.path}/${name}`;
    if (u.kind === "service") {
      for (const name of SERVICE_FILES)
        if (!has(name)) add("unit-file", at(name), `service misses ${name} (section 2)`);
    } else {
      for (const name of UNIT_FILES) {
        if (has(name)) continue;
        if (name === "tsconfig.json" && !typeScriptOwners.has(u.path)) continue; // no TypeScript of its own
        if (name === "turbo.jsonc" && has("turbo.json"))
          add("unit-file", at("turbo.json"), "rename to turbo.jsonc");
        else add("unit-file", at(name), `${u.kind} misses ${name} (section 2)`);
      }
      if (
        testedUnits.has(u.path) &&
        !has("vitest.config.ts") &&
        (read === null || runsOnVitest(read(at("package.json"))))
      ) {
        const other = ["vite.config.ts", "vitest.config.mts", "vitest.config.js"].find(has);
        add(
          "unit-file",
          at("vitest.config.ts"),
          other
            ? `has tests; the test config is ${other}, the standard names it vitest.config.ts`
            : "has tests but no vitest.config.ts (section 2)",
        );
      }
    }
    if (u.kind === "package" && !has("LICENSE"))
      add("unit-file", at("LICENSE"), "package misses LICENSE (section 2)");
    if (u.kind !== "package" && has("LICENSE"))
      add("unit-file", at("LICENSE"), `LICENSE is for packages only; this is ${article(u.kind)}`);
  }

  // (d) tests outside __tests__/
  for (const f of files) {
    if (!CODE_ROOTS.has(f.split("/")[0]) || !TEST_FILE.test(f)) continue;
    const dirs = dirOf(f).split("/");
    if (dirs.includes("__tests__") || dirs.includes("fixtures") || dirs.includes("__fixtures__"))
      continue;
    if (E2E_UNITS.has(nearest(packageUnits, f)?.path)) continue; // a journey's spec sits in its journey's folder
    add("test-location", f, "test outside a __tests__/ folder beside its subject");
  }

  // (e) the database of a service: one form (services-database-form.function.mjs)
  for (const f of databaseFormFindings({
    services: units.filter((u) => u.kind === "service").map((u) => u.path),
    files,
    read,
  }))
    add("service-database", f.path, f.message);

  // (f) Window B: names, kind suffixes, layout, placement, stale references, shims (ACA-2841)
  const keys = productKeys(read);
  const skipUnits = units.filter((u) => u.python).map((u) => u.path);
  out.push(
    ...namingFindings({ files, skipUnits }),
    ...kindSuffixFindings({ files, units, skipUnits }),
    ...layoutFindings({ files, units, keys }),
    ...placementFindings({ units, keys, productOf: productOfUnits(read) }),
    ...stalePathFindings({ files, read, productOf: productOfUnits(read) }),
    ...shimFindings({ files, read }),
  );

  return out;
}

function hint(text) {
  return text ? `; ${text}` : "";
}

const ARTICLE = {
  app: "an app",
  worker: "a worker",
  service: "a service",
  services: "the shared services unit",
};
function article(kind) {
  return ARTICLE[kind] ?? kind;
}

/** The deepest unit that contains a path. */
function nearest(units, path) {
  let best = null;
  for (const u of units)
    if (under(path, u.path) && (!best || u.path.length > best.path.length)) best = u;
  return best;
}

/** Findings limited to one path (a unit, a folder or a file). */
export function limitTo(findings, unit) {
  const d = unit.replace(/^\.\/+/, "").replace(/\/+$/, "");
  return findings.filter((f) => under(f.path, d));
}

/** The text summary: one line per rule with its count, and up to `examples` paths under it. */
export function summary(findings, { examples = 3, strict = false } = {}) {
  const lines = [
    strict
      ? "Repository layout (strict; apps/academorix/help/src/internal/standards/repo-layout.md)"
      : "Repository layout (report only; apps/academorix/help/src/internal/standards/repo-layout.md)",
  ];
  const width = Math.max(...RULES.map((r) => r.label.length));
  for (const r of RULES) {
    const mine = findings.filter((f) => f.rule === r.id);
    lines.push(`  ${r.label.padEnd(width)}  ${String(mine.length).padStart(5)}  ${r.about}`);
    for (const f of mine.slice(0, examples)) lines.push(`      ${f.path}: ${f.message}`);
    if (mine.length > examples)
      lines.push(`      … ${mine.length - examples} more (--json for the list)`);
  }
  lines.push(`  ${"total".padEnd(width)}  ${String(findings.length).padStart(5)}`);
  return lines.join("\n");
}

/** The tracked files of a checkout. */
export function trackedFiles(root) {
  const r = spawnSync("git", ["-C", root, "ls-files", "-z"], {
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (r.status !== 0) throw new Error(`git ls-files failed in ${root}: ${r.stderr.trim()}`);
  return r.stdout.split("\0").filter(Boolean);
}

/** Parse the command line; an unknown flag is an error (exit 2), never a guess. */
export function parseArgs(argv) {
  const opts = { json: false, strict: false, unit: null, root: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") opts.json = true;
    else if (a === "--strict") opts.strict = true;
    else if (a === "--unit" || a === "--root") {
      const v = argv[++i];
      if (!v || v.startsWith("--")) throw new Error(`${a} needs a path`);
      opts[a.slice(2)] = v;
    } else throw new Error(`unknown argument: ${a}`);
  }
  return opts;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`repo-layout-check: ${e.message}`);
    console.error(
      "usage: repo-layout-check.mjs [--json] [--unit <path>] [--strict] [--root <dir>]",
    );
    process.exit(2);
  }
  const root = opts.root
    ? resolve(opts.root)
    : resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
  let findings = analyse(trackedFiles(root), {
    read: (path) => {
      try {
        return readFileSync(join(root, path), "utf8");
      } catch {
        return undefined;
      }
    },
  });
  if (opts.unit) findings = limitTo(findings, opts.unit);
  // set the exit code and let the stream drain: process.exit() cuts a piped --json at 64 KB
  process.stdout.write(
    `${opts.json ? JSON.stringify(findings, null, 2) : summary(findings, { strict: opts.strict })}\n`,
  );
  process.exitCode = opts.strict && findings.length > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
