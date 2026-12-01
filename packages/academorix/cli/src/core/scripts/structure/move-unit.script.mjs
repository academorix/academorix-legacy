#!/usr/bin/env node
// Academorix file contract:
// Purpose: moves one service to the unit-standard layout from its reviewed module map: plans the moves, rewrites every import, adds headers, and proves afterwards that no endpoint, topic, subscription, cron job, database or secret name changed.
// Boundary: whole-file moves only; refuses a service without a reviewed map, an unclean unit and any reference it may not edit; dry run unless --apply; never commits, pushes or touches a protected path.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md (section 5)
//
//   node packages/academorix/cli/bin/academorix.mjs units move academy/structure                 dry run from the module map in the service README
//   node packages/academorix/cli/bin/academorix.mjs units move academy/structure --apply         do it (git mv), then verify
//   node packages/academorix/cli/bin/academorix.mjs units move academy/structure --map map.json  a map from a file
//   ... --rewrite-paths    also rewrite old file paths that appear as strings in code under services/ (reported by default)
//   ... --rename-weights   also rename the moved tests' keys in services/scripts/test-weights.json (CI shard weights)
//
// The map is a ```module-map JSON block in the service README.md: { "reviewed": { "by", "on" }, "moves": [{ "from", "to", "purpose"? }],
// "keep": [paths that stay], "stubs": [moved files that keep a re-export at the old path for a reader another lane owns] }.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyPlan,
  applyStringPaths,
  planMove,
  verifyResolves,
} from "#core/structure/functions/move-engine.function.mjs";
import { inspect } from "./unit-inventory.script.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");

/**
 * The module map of a service: from a file, from the fenced `module-map` block of its README.md, or from
 * apps/academorix/help/src/internal/standards/member-standard-maps/<domain>-<service>.json (where reviewed maps are kept until a wave embeds them).
 */
export function loadMap(
  unitDir,
  file,
  mapsDir = join(repo, "apps/academorix/help/src/internal/standards/member-standard-maps"),
) {
  if (file) return JSON.parse(readFileSync(resolve(file), "utf8"));
  const readme = join(unitDir, "README.md");
  const block = existsSync(readme)
    ? readFileSync(readme, "utf8").match(/```module-map\n([\s\S]*?)\n```/)
    : null;
  if (block) return JSON.parse(block[1]);
  const stored = join(mapsDir, `${basename(dirname(unitDir))}-${basename(unitDir)}.json`);
  if (existsSync(stored)) return JSON.parse(readFileSync(stored, "utf8"));
  throw new Error(
    `no \`\`\`module-map block in ${relative(repo, readme)} and no ${relative(repo, stored)}`,
  );
}

/**
 * The keys of services/scripts/test-weights.json (CI shard weights, `<domain>/<service>/<file>`) that a plan renames.
 * @returns `{ file, renames: [[old key, new key]] }`; the keys of a test that moves follow it, so shards stay balanced.
 */
export function weightRenames(plan, servicesDir = join(repo, "services")) {
  const file = join(servicesDir, "scripts/test-weights.json");
  if (!existsSync(file)) return { file, renames: [] };
  const known = JSON.parse(readFileSync(file, "utf8")).files ?? {};
  const renames = [];
  for (const m of plan.moves) {
    const from = relative(servicesDir, m.from).split("\\").join("/");
    if (from in known) renames.push([from, relative(servicesDir, m.to).split("\\").join("/")]);
  }
  return { file, renames };
}

/** Writes the renames into the weights file, keeping the order and format of the file. */
export function applyWeightRenames({ file, renames }) {
  if (!renames.length) return;
  const doc = JSON.parse(readFileSync(file, "utf8"));
  const table = new Map(renames);
  doc.files = Object.fromEntries(Object.entries(doc.files).map(([k, v]) => [table.get(k) ?? k, v]));
  writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
}

/** What the wire and the runtime see of a service, without file paths: the proof that a move changed nothing they depend on. */
export function wireFacts(facts) {
  const sorted = (xs) => xs.slice().sort();
  return {
    endpoints: sorted(
      facts.endpoints.map(
        (e) => `${e.name} ${e.method} ${e.path} expose=${e.expose} auth=${e.auth}`,
      ),
    ),
    topics: sorted(facts.topics.map((t) => t.name)),
    subscriptions: sorted(facts.subscriptions.map((s) => `${s.name} <- ${s.topic}`)),
    crons: sorted(facts.crons.map((c) => c.name)),
    databases: sorted(facts.databases.map((d) => d.name)),
    secrets: sorted([...new Set(facts.secrets.map((x) => x.name))]),
    migrations: facts.migrations,
  };
}

/** The differences between two wireFacts() as readable lines; empty means identical. */
export function diffFacts(before, after) {
  const lines = [];
  for (const key of Object.keys(before)) {
    const a = JSON.stringify(before[key]);
    const b = JSON.stringify(after[key]);
    if (a === b) continue;
    if (!Array.isArray(before[key])) lines.push(`${key}: ${a} -> ${b}`);
    else {
      for (const x of before[key]) if (!after[key].includes(x)) lines.push(`${key}: lost ${x}`);
      for (const x of after[key]) if (!before[key].includes(x)) lines.push(`${key}: new ${x}`);
    }
  }
  return lines;
}

function main(argv) {
  const service = argv.find((a) => /^[a-z-]+\/[a-z-]+$/.test(a));
  if (!service)
    throw new Error(
      "usage: move-unit.mjs <domain>/<service> [--map file.json] [--apply] [--no-git]",
    );
  const mapFile = argv.includes("--map") ? argv[argv.indexOf("--map") + 1] : undefined;
  const apply = argv.includes("--apply");
  const renameWeights = argv.includes("--rename-weights");
  const rewritePaths = argv.includes("--rewrite-paths");
  const git = !argv.includes("--no-git");
  // `apps/<name>` moves an app (no endpoints, so no wire facts); anything else is a service.
  const isApp = service.startsWith("apps/");
  const unit = isApp ? service : `services/${service}`;
  const unitDir = join(repo, unit);
  const map = loadMap(unitDir, mapFile);
  if (!map.reviewed?.by)
    throw new Error(
      `the module map of ${service} has no "reviewed": { "by", "on" }: a second agent reads every map before a file moves`,
    );

  const plan = planMove({ repo, unit, map });
  const s = plan.summary;
  console.log(
    `${service}: ${s.moved} files move, ${s.filesEdited} files edited, ${s.specifiersRewritten} specifiers rewritten, ${s.headersAdded} headers added, ${s.stubsLeft} stubs left`,
  );
  const weights = isApp ? { file: "", renames: [] } : weightRenames(plan);
  if (weights.renames.length)
    console.log(
      `  ${weights.renames.length} test-weights.json keys ${renameWeights ? "will be renamed" : "go stale (add --rename-weights to rename them)"}`,
    );
  if (plan.stringPaths.length) {
    console.log(
      `  ${s.stringPaths} old file paths appear as strings in code under services/ (${rewritePaths ? "will be rewritten" : "add --rewrite-paths to rewrite them"}):`,
    );
    for (const f of plan.stringPaths)
      console.log(`    ${relative(repo, f.file)}: ${f.old} (${f.count})`);
  }
  if (plan.folderReaders.length) {
    console.log(
      `  ${plan.folderReaders.length} moved files read their own folder (readdirSync, __dirname or import.meta.url): check each after the move, they now look somewhere else:`,
    );
    for (const f of plan.folderReaders) console.log(`    ${f}`);
  }
  for (const u of plan.unresolved)
    console.log(`  warning: ${u.file} already imported a missing file: ${u.spec}`);
  if (plan.blocked.length) {
    console.error(
      'refused: these files belong to another lane and name a file that moves; keep the file\'s path, or list it under "stubs":',
    );
    for (const b of plan.blocked) console.error(`  ${b.file}: ${b.specs.join(", ")}`);
    process.exit(1);
  }
  if (!apply) {
    console.log("dry run: nothing written (add --apply)");
    return;
  }
  if (
    git &&
    execFileSync("git", ["status", "--porcelain", "--", unit], {
      cwd: repo,
      encoding: "utf8",
    }).trim()
  ) {
    throw new Error(
      `${unit} has uncommitted changes: commit or discard them first, so the move is one clean commit`,
    );
  }
  const before = isApp ? undefined : wireFacts(inspect({ key: service, dir: unitDir }));
  applyPlan(plan, { repo, git });
  if (renameWeights) applyWeightRenames(weights);
  if (rewritePaths)
    applyStringPaths(plan.stringPaths, new Map(plan.moves.map((m) => [m.from, m.to])));
  const finalPath = new Map(plan.moves.map((m) => [m.from, m.to]));
  const touched = [
    ...new Set([
      ...plan.edits.map((e) => finalPath.get(e.file) ?? e.file),
      ...plan.moves.map((m) => m.to),
    ]),
  ].filter((f) => /\.[cm]?[tj]sx?$/.test(f));
  const broken = verifyResolves(repo, touched);
  const differences = isApp
    ? []
    : diffFacts(before, wireFacts(inspect({ key: service, dir: unitDir })));
  if (broken.length)
    console.error(`${broken.length} relative imports no longer resolve:\n  ${broken.join("\n  ")}`);
  if (differences.length) console.error(`the wire facts changed:\n  ${differences.join("\n  ")}`);
  if (broken.length || differences.length) process.exit(1);
  console.log(
    isApp
      ? "done: every relative import resolves (typecheck and the unit tests are the rest of the proof)"
      : `done: every import resolves; endpoints, topics, subscriptions, cron jobs, databases, secrets and migrations are identical (${before.endpoints.length} endpoints)`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
