#!/usr/bin/env node
// A carve, as a dry-run report (product boundaries). Read only: it lists what leaves one service for another so a
// person can check it before the carve is made. Nothing is written.
//
//   node packages/academorix/cli/bin/academorix.mjs structure product-carve [--root <worktree>] [--json]      every clean carve of the placement table
//   node packages/academorix/cli/bin/academorix.mjs structure product-carve --only <unit>:<side>              one carve, e.g. services/comms/marketing:sites
//
// For each carve: files, tables with the migration files that create or touch them, endpoints (service.endpoint),
// topics and who subscribes, subscriptions, crons, secrets, the shared helper files both sides use, the foreign keys
// between the sides, callers through ~encore/clients, the erasure and cron-catalogue entries, and the lane steps
// (land/<lane>/<step> branches) that change any of those files.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildMap,
  splitReport,
  tableLinks,
} from "#core/structure/functions/product-map.function.mjs";
import { carveTarget } from "./product-move.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CODE = /\.(ts|tsx|mts|js|mjs)$/;
const TEST = /(\.|\/)(test|spec|int|contract|e2e)\.[a-z]+$|(^|\/)__tests__\//;

/** Declarations in one file's text: endpoints, topics, subscriptions, crons, secrets, each with its line. */
export function declarationsOf(text) {
  const out = { endpoints: [], topics: [], subscriptions: [], crons: [], secrets: [] };
  const line = (i) => text.slice(0, i).split("\n").length;
  for (const m of text.matchAll(/export\s+const\s+(\w+)\s*=\s*api(?:\.\w+)?\s*\(/g)) {
    const after = text.slice(m.index, m.index + 500);
    const path = /path:\s*["'`]([^"'`]+)["'`]/.exec(after)?.[1] ?? null;
    out.endpoints.push({
      name: m[1],
      path,
      expose: /expose:\s*true/.test(after),
      line: line(m.index),
    });
  }
  for (const m of text.matchAll(
    /(?:const|let)\s+(\w+)\s*=\s*new\s+Topic[^(]*\(\s*["'`]([^"'`]+)["'`]/g,
  ))
    out.topics.push({ var: m[1], name: m[2], line: line(m.index) });
  for (const m of text.matchAll(/new\s+Subscription\s*\(\s*([\w.]+)\s*,\s*["'`]([^"'`]+)["'`]/g))
    out.subscriptions.push({ topic: m[1], name: m[2], line: line(m.index) });
  for (const m of text.matchAll(/new\s+CronJob\s*\(\s*["'`]([^"'`]+)["'`]/g))
    out.crons.push({ name: m[1], line: line(m.index) });
  for (const m of text.matchAll(/\bsecret\s*\(\s*["'`]([^"'`]+)["'`]/g))
    out.secrets.push({ name: m[1], line: line(m.index) });
  return out;
}

const read = (root, f) => readFileSync(resolve(root, f), "utf8");

/**
 * The lane steps (land/<lane>/<step> branches) with commits that are NOT in the base yet (git cherry, by patch id: a
 * commit already landed as a cherry-pick does not count) and that change any of `paths`.
 */
export function unlandedSteps(root, base) {
  let branches = [];
  try {
    branches = execFileSync(
      "git",
      ["for-each-ref", "--format=%(refname:short)", "refs/heads/land"],
      { cwd: root, encoding: "utf8" },
    )
      .split("\n")
      .filter((b) => /^land\/[a-z0-9-]+\/[^/]+$/.test(b));
  } catch {
    return [];
  }
  const filesOf = new Map();
  const commitFiles = (sha) => {
    if (!filesOf.has(sha))
      filesOf.set(
        sha,
        execFileSync(
          "git",
          ["diff-tree", "--no-commit-id", "--name-only", "--no-renames", "-r", sha],
          { cwd: root, encoding: "utf8" },
        )
          .split("\n")
          .filter(Boolean),
      );
    return filesOf.get(sha);
  };
  const hits = [];
  for (const b of branches) {
    let fresh = [];
    try {
      fresh = execFileSync("git", ["cherry", base, b], {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      })
        .split("\n")
        .filter((l) => l.startsWith("+ "))
        .map((l) => l.slice(2).trim());
    } catch {
      continue;
    }
    const touched = new Set();
    for (const sha of fresh) for (const f of commitFiles(sha)) touched.add(f);
    if (touched.size) hits.push({ branch: b, files: touched, commits: fresh.length });
  }
  return hits;
}

/** Collapse stacked land branches (each holds the earlier steps' commits) to the lowest step per lane. */
function firstStepPerLane(rows) {
  const byLane = new Map();
  for (const r of rows) {
    const [, lane, step] = r.branch.split("/");
    const n = /^(\d+)/.exec(step)?.[1];
    const cur = byLane.get(lane) ?? { lane, first: null, steps: [], files: new Set() };
    cur.steps.push(step);
    if (n && (cur.first === null || Number(n) < cur.first)) cur.first = Number(n);
    for (const f of r.files) cur.files.add(f);
    byLane.set(lane, cur);
  }
  return [...byLane.values()].map((x) => ({
    lane: x.lane,
    firstStep: x.first === null ? x.steps[0] : String(x.first).padStart(2, "0"),
    stackedBranches: x.steps.length,
    files: [...x.files].slice(0, 6),
  }));
}

/** The report of one carve. */
export function carveReport(root, map, unitId, side, { base = "launch-base", steps = [] } = {}) {
  const { files, placement, placer, units } = map;
  const unit = units.find((u) => u.id === unitId);
  const spec = carveTarget(placement, unitId, side, "core");
  const sideFiles = files.filter(
    (f) =>
      f.startsWith(`${unitId}/`) &&
      placer.ofFile(unitId, f).rule &&
      placer.ofFile(unitId, f).product === side,
  );
  const code = sideFiles.filter((f) => CODE.test(f) && !TEST.test(f));
  const decl = { endpoints: [], topics: [], subscriptions: [], crons: [], secrets: [] };
  for (const f of code) {
    const d = declarationsOf(read(root, f));
    for (const k of Object.keys(decl))
      for (const x of d[k]) decl[k].push({ ...x, file: f.slice(unitId.length + 1) });
  }
  const tableRules = (placement.tableRules ?? [])
    .filter((r) => r.unit === unitId && r.product === side)
    .map((r) => new RegExp(r.match));
  const tables = (map.tables[unitId]?.tables ?? []).filter((t) =>
    tableRules.some((re) => re.test(t)),
  );
  const migs = files.filter((f) => f.startsWith(`${unitId}/migrations/`) && f.endsWith(".sql"));
  const tableFiles = Object.fromEntries(
    tables.map((t) => {
      const re = new RegExp(`\\b${t}\\b`);
      const created = migs.find((m) =>
        new RegExp(`create\\s+table\\s+(if\\s+not\\s+exists\\s+)?(\\w+\\.)?"?${t}"?\\b`, "i").test(
          read(root, m),
        ),
      );
      const touching = migs
        .filter((m) => re.test(read(root, m)) && m !== created)
        .map((m) => m.slice(unitId.length + 12));
      return [t, { created: created ? created.slice(unitId.length + 12) : null, alsoIn: touching }];
    }),
  );
  const sideMigs = new Set(
    Object.values(tableFiles).flatMap((v) => [v.created, ...v.alsoIn].filter(Boolean)),
  );
  // subscribers of the carved topics, elsewhere in the repo
  const subscribers = [];
  for (const t of decl.topics)
    for (const f of files) {
      if (!CODE.test(f) || (f.startsWith(`${unitId}/`) && sideFiles.includes(f))) continue;
      const text = read(root, f);
      if (!text.includes(t.var)) continue;
      for (const m of text.matchAll(
        new RegExp(
          `new\\s+Subscription\\s*\\(\\s*[\\w.]*${t.var}\\s*,\\s*["'\`]([^"'\`]+)["'\`]`,
          "g",
        ),
      ))
        subscribers.push({
          topic: t.name,
          subscription: m[1],
          at: `${f}:${text.slice(0, m.index).split("\n").length}`,
        });
    }
  // callers through ~encore/clients of the carved endpoints
  const carveSet = new Set(sideFiles);
  const callers = map.edges.filter(
    (e) =>
      e.via === "client" &&
      !e.test &&
      e.to === unitId &&
      e.toPaths.some((p) => carveSet.has(`${p}.ts`) || carveSet.has(p)),
  );
  const split = splitReport(root, map, unitId);
  const shared = [...new Set(split.edgesBetweenSides.map((e) => e.target).filter(Boolean))].sort();
  const fks = tableLinks(root, files, unit).filter(
    (l) => tables.includes(l.table) !== tables.includes(l.references),
  );
  const grepLines = (file, words) => {
    try {
      return read(root, file)
        .split("\n")
        .map((l, i) => [i + 1, l])
        .filter(([, l]) => words.some((w) => l.includes(w)))
        .map(([n, l]) => `${file}:${n}: ${l.trim().slice(0, 110)}`);
    } catch {
      return [];
    }
  };
  const svcName = unit.name ?? unitId.split("/").at(-1);
  const erasure = grepLines(
    "services/platform/identity/tenancy/src/modules/erasure/functions/erasure-services.ts",
    [`"${svcName}"`, `'${svcName}'`, unitId.split("/").at(-1)],
  );
  const cronLines = grepLines(
    "services/platform/support/src/modules/ops_monitoring/functions/cron-catalogue.function.ts",
    decl.crons.map((c) => c.name),
  );
  // A path is the carve's own when the rules place it on this side, new files of a lane step included.
  const isOwn = (f) =>
    f.startsWith(`${unitId}/`) &&
    ((placer.ofFile(unitId, f).rule && placer.ofFile(unitId, f).product === side) ||
      sideMigs.has(f.slice(unitId.length + 12)));
  const ownRows = steps
    .map((s) => ({ branch: s.branch, files: [...s.files].filter(isOwn) }))
    .filter((s) => s.files.length);
  const wiringRows = steps.filter(
    (s) =>
      !ownRows.some((o) => o.branch === s.branch) &&
      [...s.files].some((f) =>
        [
          "services/platform/identity/tenancy/src/modules/erasure/functions/erasure-services.ts",
          "services/platform/support/src/modules/ops_monitoring/functions/cron-catalogue.function.ts",
        ].includes(f),
      ),
  );
  // Steps that add or change a file of the unit, outside the carve, which names a carved table: they read or write it.
  const tableWords = tables.filter((t) => t.length >= 5).map((t) => new RegExp(`\\b${t}\\b`));
  const tableUserRows = [];
  for (const s of steps) {
    if (ownRows.some((o) => o.branch === s.branch)) continue;
    for (const f of s.files) {
      if (!f.startsWith(`${unitId}/`) || !CODE.test(f) || isOwn(f)) continue;
      let text = "";
      try {
        text = execFileSync("git", ["show", `${s.branch}:${f}`], {
          cwd: root,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
          maxBuffer: 16 * 1024 * 1024,
        });
      } catch {
        continue;
      }
      if (tableWords.some((re) => re.test(text)))
        tableUserRows.push({ branch: s.branch, files: [f] });
    }
  }
  // Steps that touch the same service somewhere else (a file the carve does not take).
  const sameServiceRows = steps
    .map((s) => ({
      branch: s.branch,
      files: [...s.files].filter((f) => f.startsWith(`${unitId}/`) && !isOwn(f)),
    }))
    .filter((s) => s.files.length);
  void base;
  return {
    carve: `${unitId}:${side}`,
    to: spec?.to ?? null,
    merge: spec?.merge ?? false,
    files: sideFiles.length,
    sourceFiles: code.length,
    testFiles: sideFiles.filter((f) => TEST.test(f)).length,
    tables,
    tableFiles,
    endpoints: decl.endpoints.map(
      (e) => `${svcName}.${e.name}${e.expose ? " (exposed)" : ""}${e.path ? ` ${e.path}` : ""}`,
    ),
    topics: decl.topics.map((t) => `${t.name} (${t.var}, ${t.file}:${t.line})`),
    subscriptions: decl.subscriptions.map((s) => `${s.name} on ${s.topic} (${s.file}:${s.line})`),
    subscribersElsewhere: subscribers,
    crons: decl.crons.map((c) => `${c.name} (${c.file}:${c.line})`),
    secrets: [...new Set(decl.secrets.map((s) => s.name))].sort(),
    sharedHelpers: shared,
    foreignKeysToDrop: fks.map((k) => `${k.table} -> ${k.references} (${k.file})`),
    callersThroughClients: {
      rows: callers.length,
      units: [...new Set(callers.map((c) => c.from))].sort(),
    },
    erasureEntries: erasure,
    cronCatalogueEntries: cronLines,
    laneStepsOwnFiles: firstStepPerLane(ownRows).map((r) => ({
      ...r,
      files: r.files.map((f) => f.slice(unitId.length + 1)),
    })),
    laneStepsInSameService: firstStepPerLane(sameServiceRows).map((r) => ({
      ...r,
      files: r.files.map((f) => f.slice(unitId.length + 1)),
    })),
    laneStepsUsingCarvedTables: firstStepPerLane(tableUserRows).map((r) => ({
      ...r,
      files: r.files.map((f) => f.slice(unitId.length + 1)),
    })),
    laneStepsWiringOnly: firstStepPerLane(wiringRows).map(
      (r) => `${r.lane} ${r.firstStep} (+${r.stackedBranches - 1} stacked)`,
    ),
  };
}

export const CARVES = [
  ["services/academy/front-desk", "academorix"],
  ["services/academy/attendance", "desk"],
  ["services/coaching/development", "competitions"],
  ["services/coaching/development", "showcase"],
  ["services/academorix/coaching/video-analysis", "showcase"],
  ["services/academorix/coaching/video-analysis", "academorix"],
  ["services/comms/marketing", "sites"],
];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const arg = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : null);
  const root = resolve(arg("--root") ?? resolve(here, "../../../../../../.."));
  const map = buildMap(root, { placementPath: resolve(here, "data/product-units.json") });
  const only = arg("--only");
  const list = CARVES.filter(([u, s]) => !only || only === `${u}:${s}`);
  const base = arg("--base") ?? "launch-base";
  const steps = unlandedSteps(root, base);
  const reports = list.map(([u, s]) => carveReport(root, map, u, s, { base, steps }));
  await new Promise((done) => process.stdout.write(`${JSON.stringify(reports, null, 1)}\n`, done));
}
