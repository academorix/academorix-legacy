#!/usr/bin/env node
// runway shadow: what the REAL workflows would start for a change, against what the deploy plan reaches.
// REPORT ONLY: it reads the runway files, the workflow files and the git diff, prints, and exits 0.
// It deploys nothing, calls no network and reads no secret.
//
//   node packages/academorix/cli/src/core/runway/src/functions/shadow.function.mjs [--root <dir>] --base <rev> --head <rev> [--ref <branch>]
//        [--event push|pull_request] [--format text|json|markdown]
//
// Per unit (design cbc6fc6270:docs/plans/runway-standard-design-2026-11-17.md, contract section 5 "Shadow"):
//   real     a workflow in the unit's legacy.deploy.workflows has a path filter for the event
//            (on.push.paths or on.pull_request.paths) that matches a changed file the way GitHub does:
//            patterns in order, a later `!` pattern excludes, `*` stops at `/`, `**` does not. A workflow
//            without a path filter for the event is skipped. Units that deploy together today (fan-out:
//            same first workflow and script, legacy.deploy.fanOut) start together, so one real member
//            makes the whole group real.
//   plan     the unit is in the deploy plan (deploy-plan.mjs `planDeploys`) for the same change
//   verdict  same | plan-narrower (real, not planned) | plan-wider (planned, not real)
//   unmatchedFiles   plan-narrower only, at most 5: files the real filter matched that no derived trigger
//            of the unit matched: the candidates for a missing workspace dependency.
//
// Two optional keys explain a difference that is expected, so only the unexplained ones need a look:
//   expected       a sentence, on a plan-narrower unit whose unmatched files all belong to a unit that deploys with it
//                  (fan-out) or lie in another unit's own folder; on a plan-wider unit that no path filter can
//                  start (by hand, EAS, no workflow, no path filter for the event)
//   planOnlyFiles  plan-wider only, at most 5: changed files the plan's triggers matched and the real filters did not
//                  (the plan reacts to a file the workflow ignores: a lockfile, say)
// Units that deploy by hand (deploy.by manual) or through EAS are never started by a path filter, so
// they are never real. When the diff cannot be read every unit is planned, and a unit with a path-filtered
// workflow counts as real (nothing can be compared).
// Exit 0 for every comparison, 2 for a usage error.
//
// --format json is stable (version 1):
//   { version, context: { ref, event, all }, units: [{ unit, real, realBy, plan, verdict, unmatchedFiles, fanOut?,
//                                                      expected?, planOnlyFiles? }],
//     notes: [] }
//
// Exports `shadowCompare({ units, changed, ref, event, workflows, project, derive })` (pure: no git, no fs),
// `workflowPathFilters(doc)`, `readWorkflows(root)`, `githubMatch(files, patterns)` and `render*`.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parse } from "yaml";

import { changedFiles } from "#core/scripts/ci/changed-files.script.mjs";
import { matchTriggers, planDeploys } from "#core/scripts/ci/deploy-plan.script.mjs";
import { loadRoot, loadUnits, matchesAny } from "#core/runway/functions/runway-lib.function.mjs";
import { deriveTriggers, workspacePackages } from "./derive.function.mjs";

const EVENTS = ["push", "pull_request"];
const FORMATS = ["text", "json", "markdown"];
const SHOWN_FILES = 5;

// ---------------------------------------------------------------------------------------------
// The real workflows' path filters

/** A filter value as a list: `[...]` or `{ paths: [...] }`; anything else is no filter. */
const pathsOf = (v) => (Array.isArray(v) ? v : Array.isArray(v?.paths) ? v.paths : null);

/**
 * The path filters of one parsed workflow file: { push, pull_request }, each a list or null.
 * `on` may be a word, a list or a map (YAML 1.1 readers turn the key into `true`: tolerated).
 */
export function workflowPathFilters(doc) {
  const on = doc?.on ?? doc?.[true];
  const out = { push: null, pull_request: null };
  if (on && typeof on === "object" && !Array.isArray(on))
    for (const event of EVENTS) out[event] = pathsOf(on[event]);
  return out;
}

/** Every workflow file of `.github/workflows`: file name -> { push, pull_request } (an unreadable file is left out). */
export function readWorkflows(root) {
  const dir = join(resolve(root), ".github", "workflows");
  const out = {};
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    if (!/\.ya?ml$/.test(name)) continue;
    try {
      out[name] = workflowPathFilters(parse(readFileSync(join(dir, name), "utf8")));
    } catch {
      // A workflow this tool cannot parse says nothing about the change.
    }
  }
  return out;
}

/**
 * The files a GitHub `paths` filter matches. Patterns apply in order per file: a match includes the
 * file, a later `!` match excludes it again. A filter of only `!` patterns matches nothing.
 */
export function githubMatch(files, patterns) {
  return files.filter((file) => {
    let matched = false;
    for (const p of patterns) {
      if (typeof p !== "string" || p === "") continue;
      if (p.startsWith("!")) {
        if (matched && matchesAny(file, [p.slice(1)])) matched = false;
      } else if (!matched && matchesAny(file, [p])) matched = true;
    }
    return matched;
  });
}

// ---------------------------------------------------------------------------------------------
// The comparison

/** What a real workflow does for the unit today: version 2 keeps it in `legacy.deploy`. */
const deployFacts = (doc) => (doc.version === 2 ? (doc.legacy?.deploy ?? {}) : (doc.deploy ?? {}));

/** The globs a unit's plan reacts to: version 2 derived, version 1 `paths.triggers`. */
function triggersOf(doc, derive) {
  if (doc.version !== 2) return doc.paths?.triggers ?? [];
  const derived = derive?.(doc);
  if (derived?.globs) return derived.globs;
  const own = (doc.paths?.own ?? []).map((d) => `${d.replace(/\/+$/, "")}/**`);
  return [...own, ...(doc.paths?.extra ?? [])];
}

/** The unit (other than `self`) whose own folder holds `file`, or null. */
const ownerOf = (file, ownFolders, self) =>
  ownFolders.find(
    (o) => o.unit !== self && o.dirs.some((d) => file === d || file.startsWith(`${d}/`)),
  )?.unit ?? null;

/**
 * Says why a plan-narrower unit is expected, when it is: every file the real filter matched and the unit's
 * triggers did not is covered by a unit that deploys together with it (fan-out) or lies in another unit's own
 * folder. A file nothing explains stays unexplained: it is a candidate for a missing dependency.
 */
function explainNarrower(entry, doc, unmatched, { docs, groupOf, ownFolders, derive }) {
  if (unmatched.length === 0) return;
  const siblings = (groupOf.get(doc.unit) ?? []).filter((m) => m !== doc.unit);
  const siblingGlobs = docs
    .filter((d) => siblings.includes(d.unit))
    .flatMap((d) => triggersOf(d, derive));
  const byFanOut = new Set(matchTriggers(unmatched, siblingGlobs));
  const owners = new Set();
  let explained = true;
  for (const f of unmatched) {
    if (byFanOut.has(f)) continue;
    const owner = ownerOf(f, ownFolders, doc.unit);
    if (owner) owners.add(owner);
    else explained = false;
  }
  if (!explained) return;
  entry.expected = byFanOut.size
    ? `fan-out: ${siblings.join(", ")} deploy${siblings.length === 1 ? "s" : ""} with it, these are their files`
    : `files of ${[...owners].join(", ")}: the workflow filter is wider than the unit`;
}

/** Says why a plan-wider unit is expected (no path filter can start it) or which changed files only the plan reacts to. */
function explainWider(entry, doc, filtered, { changed, derive, event }) {
  const facts = deployFacts(doc);
  if (facts.by === "manual" || facts.by === "eas")
    entry.expected = `deploys ${facts.by === "eas" ? "through EAS" : "by hand"}: no path filter starts it`;
  else if (!(facts.workflows ?? []).length) entry.expected = "no workflow deploys it";
  else if (filtered.length === 0)
    entry.expected = `no workflow has a path filter for ${event}: it starts by hand, by tag or from the branch alone`;
  else if (changed !== null) {
    const reached = new Set(filtered.flatMap((r) => r.files ?? []));
    entry.planOnlyFiles = matchTriggers(changed, triggersOf(doc, derive))
      .filter((f) => !reached.has(f))
      .slice(0, SHOWN_FILES);
  }
}

/**
 * Compare the real workflows with the plan.
 * @param {object} args
 * @param {object[]} args.units       parsed runway documents (or loadUnits entries)
 * @param {string[]|null} args.changed changed paths; null = the diff could not be read
 * @param {string} [args.ref]
 * @param {"push"|"pull_request"} [args.event]
 * @param {Record<string, { push?: string[]|null, pull_request?: string[]|null }>} args.workflows
 *   workflow file name -> its on.push.paths / on.pull_request.paths (see workflowPathFilters)
 * @param {object} [args.project]     the root runway.yaml document (or loadRoot entry), for the plan
 * @param {Function} [args.derive]    derive(doc) -> { globs, ... } for version 2 units
 * @returns {{ unit: string, real: boolean, realBy: string[], plan: boolean,
 *   verdict: "same"|"plan-narrower"|"plan-wider", unmatchedFiles: string[], fanOut?: true }[]}
 */
export function shadowCompare({
  units = [],
  changed = [],
  ref = "",
  event = "push",
  workflows = {},
  project = null,
  derive = null,
} = {}) {
  const docs = [];
  for (const u of units) if (!u?.error && (u?.doc ?? u)) docs.push(u.doc ?? u);
  docs.sort((a, b) => String(a.unit).localeCompare(String(b.unit)));

  const planned = new Set(
    planDeploys({ units: docs, changed, ref, event, project, derive }).units.map((u) => u.unit),
  );

  // The workflows a unit has that filter paths for this event, and the files each one matches.
  // A workflow that several units list starts for all of them, but deploys a unit only when the change is
  // in the unit's own scope or the unit is in the started fan-out group; a workflow only one unit lists is
  // that unit's own, so any start counts.
  const unitsOf = new Map(); // workflow -> number of units that list it (path-triggered ones)
  for (const doc of docs) {
    const facts = deployFacts(doc);
    if (facts.by === "manual" || facts.by === "eas") continue;
    for (const workflow of new Set(facts.workflows ?? []))
      unitsOf.set(workflow, (unitsOf.get(workflow) ?? 0) + 1);
  }
  const reach = new Map(); // unit -> [{ workflow, files, shared, own }]
  for (const doc of docs) {
    const facts = deployFacts(doc);
    const list = [];
    if (facts.by !== "manual" && facts.by !== "eas")
      for (const workflow of facts.workflows ?? []) {
        const patterns = pathsOf(workflows[workflow]?.[event]);
        if (!patterns) continue; // no path filter for this event: not a path-triggered start
        const files = changed === null ? null : githubMatch(changed, patterns);
        list.push({
          workflow,
          files,
          shared: (unitsOf.get(workflow) ?? 0) > 1,
          own: files === null ? null : matchTriggers(files, triggersOf(doc, derive)),
        });
      }
    reach.set(doc.unit, list);
  }

  // Units that deploy together: same first workflow and script, fanOut true.
  const groups = new Map();
  for (const doc of docs) {
    const facts = deployFacts(doc);
    if (!facts.fanOut) continue;
    const key = `${facts.workflows?.[0] ?? ""}|${facts.script ?? ""}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(doc.unit);
  }
  const groupOf = new Map();
  for (const members of groups.values()) for (const m of members) groupOf.set(m, members);

  // Every unit's own folders, to tell "a file of another unit" from "a file nothing owns".
  const ownFolders = docs.map((d) => ({
    unit: d.unit,
    dirs: (d.paths?.own ?? []).map((o) => o.replace(/\/+$/, "")),
  }));

  const startedBy = (unit) =>
    (reach.get(unit) ?? []).filter(
      (r) => r.files === null || (r.files.length > 0 && (!r.shared || r.own.length > 0)),
    );

  const out = [];
  for (const doc of docs) {
    let hits = startedBy(doc.unit);
    let viaGroup = false;
    if (hits.length === 0 && groupOf.has(doc.unit)) {
      const groupHits = groupOf
        .get(doc.unit)
        .filter((m) => m !== doc.unit)
        .flatMap(startedBy);
      if (groupHits.length) {
        hits = groupHits;
        viaGroup = true;
      }
    }
    const real = hits.length > 0;
    const plan = planned.has(doc.unit);
    const verdict = real === plan ? "same" : real ? "plan-narrower" : "plan-wider";

    let unmatchedFiles = [];
    let allUnmatched = [];
    if (verdict === "plan-narrower" && changed !== null) {
      const matched = [...new Set(hits.flatMap((h) => h.files ?? []))];
      const covered = new Set(matchTriggers(matched, triggersOf(doc, derive)));
      allUnmatched = matched.filter((f) => !covered.has(f));
      unmatchedFiles = allUnmatched.slice(0, SHOWN_FILES);
    }
    const entry = {
      unit: doc.unit,
      real,
      realBy: [...new Set(hits.map((h) => h.workflow))],
      plan,
      verdict,
      unmatchedFiles,
    };
    if (viaGroup) entry.fanOut = true;
    if (verdict === "plan-narrower" && changed !== null)
      explainNarrower(entry, doc, allUnmatched, { docs, groupOf, ownFolders, derive });
    if (verdict === "plan-wider")
      explainWider(entry, doc, reach.get(doc.unit) ?? [], { changed, derive, event });
    out.push(entry);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Rendering

const headline = (c) =>
  `ref ${c.ref || "(none)"}, event ${c.event}${c.all ? ", diff unreadable (every unit planned)" : ""}`;

const startedBy = (r) =>
  r.realBy.length ? `${r.fanOut ? "fan-out with " : ""}${r.realBy.join(", ")}` : "-";

/** The units whose difference nothing explains: the list to read. */
const toLookAt = (results) =>
  results.filter((r) => r.verdict !== "same" && !r.expected && (r.real || r.plan));

const lookLine = (results) => {
  const list = toLookAt(results);
  return list.length
    ? `to look at: ${list.map((r) => `${r.unit} (${r.verdict})`).join(", ")}`
    : "to look at: nothing, every difference is expected";
};

const noteOf = (r) =>
  r.expected ?? (r.planOnlyFiles?.length ? `plan only: ${r.planOnlyFiles.join(", ")}` : "");

const summaryLine = (results) => {
  const same = results.filter((r) => r.verdict === "same" && (r.real || r.plan)).length;
  const narrower = results.filter((r) => r.verdict === "plan-narrower").length;
  const wider = results.filter((r) => r.verdict === "plan-wider").length;
  const quiet = results.filter((r) => !r.real && !r.plan).length;
  return `same ${same}, plan-narrower ${narrower}, plan-wider ${wider}, not reached ${quiet}`;
};

export function renderText(results, context) {
  const lines = [`runway shadow (report only, nothing is deployed): ${headline(context)}`];
  const shown = results.filter((r) => r.real || r.plan);
  if (shown.length === 0) lines.push("no unit is reached by the real workflows or by the plan");
  else {
    const rows = [["unit", "real", "plan", "verdict", "started by", "note"]];
    for (const r of shown)
      rows.push([
        r.unit,
        r.real ? "yes" : "no",
        r.plan ? "yes" : "no",
        r.verdict,
        startedBy(r),
        noteOf(r),
      ]);
    const widths = rows[0].map((_, i) => Math.max(...rows.map((row) => row[i].length)));
    for (const row of rows)
      lines.push(
        row
          .map((c, i) => c.padEnd(widths[i]))
          .join("  ")
          .trimEnd(),
      );
    for (const r of shown.filter((x) => x.unmatchedFiles.length && !x.expected))
      lines.push(
        "",
        `${r.unit}: the real workflow matched files no derived trigger reaches`,
        ...r.unmatchedFiles.map((f) => `  file: ${f}`),
      );
  }
  lines.push("", summaryLine(results), lookLine(results));
  return `${lines.join("\n")}\n`;
}

const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\n/g, " ");

export function renderMarkdown(results, context) {
  const lines = [
    "## Shadow check",
    "",
    `Report only, nothing is deployed. What the real workflows would start against what the plan reaches. ${headline(context)}.`,
    "",
  ];
  const shown = results.filter((r) => r.real || r.plan);
  if (shown.length === 0) lines.push("No unit is reached by the real workflows or by the plan.");
  else {
    lines.push(
      "| Unit | Real workflows | Plan | Verdict | Files the plan misses | Note |",
      "| --- | --- | --- | --- | --- | --- |",
    );
    for (const r of shown)
      lines.push(
        `| ${[
          `\`${r.unit}\``,
          startedBy(r),
          r.plan ? "yes" : "no",
          r.verdict,
          r.unmatchedFiles.join(", ") || "-",
          noteOf(r) || "-",
        ]
          .map(cell)
          .join(" | ")} |`,
      );
  }
  lines.push("", `${summaryLine(results)}.`, "", `${lookLine(results)}.`);
  return `${lines.join("\n")}\n`;
}

export const renderJson = (results, context) =>
  `${JSON.stringify({ version: 1, context, units: results, notes: [] }, null, 2)}\n`;

// ---------------------------------------------------------------------------------------------
// CLI

const usage = () => {
  console.error(
    "usage: shadow.mjs [--root <dir>] --base <rev> --head <rev> [--ref <branch>] [--event push|pull_request] [--format text|json|markdown]",
  );
  process.exit(2);
};

function main() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        root: { type: "string" },
        base: { type: "string" },
        head: { type: "string" },
        ref: { type: "string" },
        event: { type: "string" },
        format: { type: "string" },
      },
      strict: true,
    }));
  } catch (e) {
    console.error(String(e.message));
    return usage();
  }
  const root = resolve(
    values.root ??
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "..",
        "..",
        "..",
        "..",
        "..",
        "..",
        "..",
        "..",
      ),
  );
  const event = values.event ?? "push";
  const format = values.format ?? "text";
  if (!values.base || !values.head) return usage();
  if (!EVENTS.includes(event) || !FORMATS.includes(format)) return usage();

  let changed;
  try {
    changed = changedFiles(root, values.base, values.head);
  } catch {
    changed = null; // the plan then covers every unit; the header says so
  }
  let ref = values.ref;
  if (ref === undefined) {
    const r = spawnSync("git", ["-C", root, "rev-parse", "--abbrev-ref", "HEAD"], {
      encoding: "utf8",
    });
    ref = r.status === 0 ? r.stdout.trim() : "";
  }
  const packages = workspacePackages(root);
  const results = shadowCompare({
    units: loadUnits(root),
    project: loadRoot(root),
    derive: (doc) => deriveTriggers(root, doc, packages),
    workflows: readWorkflows(root),
    changed,
    ref,
    event,
  });
  const context = { ref, event, all: changed === null };
  const render = { text: renderText, json: renderJson, markdown: renderMarkdown }[format];
  process.stdout.write(render(results, context));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
