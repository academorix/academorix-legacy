#!/usr/bin/env node
// runway matrix: the job matrix ONE workflow runs for a change or a manual run, for a thin workflow to call.
// READ ONLY: it reads the runway files, the root file and the git diff, prints, and starts nothing. It never
// runs a command a runway.yaml names.
//
//   node packages/academorix/cli/src/core/runway/src/functions/matrix.function.mjs [--root <dir>] --workflow <file.yml> --event push|pull_request|workflow_dispatch
//        [--ref <branch>] [--env dev|preview|staging|production] [--target all|<target word>]
//        [--base <rev> --head <rev>] [--github-output] [--format json|text|markdown]
//
// Meaning: the units (version 2 only) whose legacy.deploy.workflows include <file.yml>, narrowed to what this run
// starts (design cbc6fc6270:docs/plans/runway-standard-design-2026-11-17.md section 7; implementation plan section 5).
//   push / pull_request   needs --base and --head. The diff is read as deploy-plan.mjs reads it (changedFiles,
//                         isOddPath: an unreadable diff or an odd path means every unit of the workflow, and the
//                         reason says why). The units reached are deploy-plan's (planDeploys with the derived
//                         triggers of the root file's workspace graph). Environment from ref and event as
//                         deploy-plan's chooseEnvironment: main -> staging, integrate/launch -> dev, pull_request
//                         -> preview; an explicit --env wins. A unit whose environment is missing, refused, not
//                         started by a push, or that deploys by hand is left out and listed in `skipped` with why.
//   workflow_dispatch     no diff. --env is required (staging, dev or production; "prod" is an alias).
//                         --target all (default) = every unit of the workflow that has that environment; any
//                         other word = exactly the unit whose legacy.deploy.target equals it (an unknown word, or
//                         a unit without that environment, is a usage error). Policies such as "production all does
//                         not include sites" are the thin workflow's to decide: this only reports availability.
// Order: legacy.deploy.order ascending (missing last), then the unit key. A unit with no legacy.deploy.target has
// the empty target "" (left out of `targets`).
//
// Output (--format json, stable, version 1; the --github-output keys are the same names, each value one line):
//   { version, workflow, event, env, matrix: { include: [{ unit, target, env, driver, order }] },
//     targets: [words], units: [keys], any: "true"|"false", reached: "true"|"false", count, summary, reason,
//     skipped: [{ unit, why }] }
//   reached is "true" when the change (or a manual run) reached at least one unit of the workflow, whether or not
//   that unit has an environment for this ref: `any` is false for a push to an integrate/** branch other than
//   integrate/launch (every reached unit is in `skipped`) while `reached` stays true, so a workflow that must still
//   TEST on such a push reads `reached`, not `any`. Equal to `any == "true" or skipped != []`.
//   env is the environment word the deploy script takes (staging, dev, preview, production), never staging-aws;
//   driver is the root file's `drivers` entry for the unit's kind (null when it has none); order may be null.
// Exit codes: 0 for every result, even an empty matrix (any=false); 2 for a usage error; 1 for any internal error
// (an unreadable runway file, a missing root file, a failed GITHUB_OUTPUT write), with the message on stderr: a
// deploy workflow that cannot compute its matrix must fail loudly, never skip silently.
//
// Exports `computeMatrix({ units, project, derive, workflow, event, env, target, changed, ref, readError })`
// (pure: no git, no fs), `UsageError` and `render*`.

import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { changedFiles, writeGithubOutputs } from "#core/scripts/ci/changed-files.script.mjs";
import { planDeploys } from "#core/scripts/ci/deploy-plan.script.mjs";
import { loadRoot, loadUnits } from "#core/runway/functions/runway-lib.function.mjs";
import { deriveTriggers, workspacePackages } from "./derive.function.mjs";

const EVENTS = ["push", "pull_request", "workflow_dispatch"];
const ENVS = ["dev", "preview", "staging", "production"];
const DISPATCH_ENVS = ["staging", "dev", "production"];
const FORMATS = ["json", "text", "markdown"];

/** A wrong command line or an impossible request (exit 2), as opposed to a broken tree (exit 1). */
export class UsageError extends Error {}

/** What a real workflow does for the unit today: version 2 keeps it in `legacy.deploy`. */
const deployFacts = (doc) => doc.legacy?.deploy ?? {};

/** One line, no control characters: the value of a step output. */
const oneLine = (s) =>
  [...String(s)]
    .map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c))
    .join("")
    .trim();

const byOrderThenKey = (a, b) =>
  (a.order ?? Infinity) - (b.order ?? Infinity) || a.unit.localeCompare(b.unit);

// ---------------------------------------------------------------------------------------------
// The matrix

/**
 * The matrix of one workflow. Pure.
 * @param {object} p
 * @param {Array} p.units loadUnits entries (or bare documents); version 1 documents are ignored
 * @param {object} p.project the loadRoot entry (or the bare root document): needed for the account rule and drivers
 * @param {(doc: object) => object} [p.derive] deriveTriggers for a version 2 document
 * @param {string} p.workflow workflow file name, for example "frontends.yml"
 * @param {string} p.event push | pull_request | workflow_dispatch
 * @param {string} [p.env] explicit environment (required for workflow_dispatch)
 * @param {string} [p.target] workflow_dispatch only: "all" (default) or a target word
 * @param {string[]|null} [p.changed] changed paths (null = the diff could not be read); push and pull_request only
 * @returns {{ version, workflow, event, env, matrix, targets, units, any, reached, count, summary, reason, skipped }}
 */
export function computeMatrix({
  units = [],
  project = null,
  derive = null,
  workflow,
  event = "push",
  env,
  target = "all",
  changed = [],
  ref = "",
  readError,
} = {}) {
  if (!workflow) throw new UsageError("--workflow is required");
  if (!EVENTS.includes(event)) throw new UsageError(`unknown event ${event}`);
  const dispatch = event === "workflow_dispatch";
  const envWord = env === "prod" ? "production" : env;
  if (dispatch && !DISPATCH_ENVS.includes(envWord))
    throw new UsageError(
      `workflow_dispatch needs --env ${DISPATCH_ENVS.join(", ")} ("prod" means production)`,
    );

  const root = project?.error ? null : (project?.doc ?? project);
  if (!root)
    throw new Error(
      `the root runway.yaml is missing or unreadable${project?.error ? ` (${project.error})` : ""}`,
    );

  // A runway file that does not parse could be this workflow's unit: fail rather than plan without it.
  const bad = units.filter((u) => u?.error);
  if (bad.length) throw new Error(bad.map((u) => `${u.file}: unreadable (${u.error})`).join("; "));
  const docs = units.map((u) => u.doc ?? u).filter((d) => d?.version === 2);
  const mine = docs.filter((d) => (deployFacts(d).workflows ?? []).includes(workflow));
  if (mine.length === 0)
    throw new UsageError(`no version 2 unit lists ${workflow} in legacy.deploy.workflows`);
  const byKey = new Map(mine.map((d) => [d.unit, d]));

  // The plan does the reaching, the environment and the refusals; a manual run has no diff, so every unit is reached.
  const plan = planDeploys({
    units: mine,
    project,
    derive,
    changed: dispatch ? null : changed,
    ref,
    event,
    env: envWord,
    readError,
  });

  const included = [];
  const skipped = [];
  for (const u of plan.units) {
    const doc = byKey.get(u.unit);
    const facts = deployFacts(doc);
    if (facts.by === "manual") {
      skipped.push({ unit: u.unit, why: "deploys by hand: no workflow starts it" });
      continue;
    }
    if (u.deploy.skip || !u.deploy.environment) {
      skipped.push({
        unit: u.unit,
        why: u.deploy.skip ?? `no ${plan.context.env ?? "matching"} environment`,
      });
      continue;
    }
    included.push({
      unit: u.unit,
      target: facts.target ?? "",
      env: u.deploy.environment,
      driver: root.drivers?.[doc.kind] ?? null,
      order: Number.isFinite(facts.order) ? facts.order : null,
    });
  }

  let rows = included;
  let reason;
  if (dispatch) {
    if (target !== "all") {
      const doc = mine.find((d) => deployFacts(d).target === target);
      if (!doc) {
        const known = [...new Set(mine.map((d) => deployFacts(d).target).filter(Boolean))].sort();
        throw new UsageError(
          `unknown target ${target} for ${workflow} (known: ${known.join(", ") || "none"})`,
        );
      }
      const row = included.find((r) => r.unit === doc.unit);
      if (!row) {
        const why = skipped.find((s) => s.unit === doc.unit)?.why ?? "no such environment";
        throw new UsageError(`target ${target} cannot run on ${envWord}: ${why}`);
      }
      rows = [row];
      skipped.length = 0; // the other units were not asked for
    }
    reason = `manual run of ${workflow}: env ${envWord}, target ${target}`;
  } else if (plan.context.all) {
    reason = `every unit of ${workflow} is considered: ${plan.context.reason}`;
  } else if (!plan.context.env) {
    reason = `no deploy for ref ${oneLine(ref) || "(none)"}`;
  } else {
    const reached = plan.units.length;
    reason = `${changed.length} changed file(s) reach ${reached} of ${mine.length} unit(s) of ${workflow}, environment ${plan.context.env}`;
  }

  rows = [...rows].sort(byOrderThenKey);
  return {
    version: 1,
    workflow,
    event,
    env: plan.context.env ?? null,
    matrix: { include: rows },
    targets: rows.map((r) => r.target).filter(Boolean),
    units: rows.map((r) => r.unit),
    any: rows.length > 0 ? "true" : "false",
    // Every unit the plan reached is either a row or in `skipped`; a target-narrowed manual run has its row.
    reached: rows.length > 0 || skipped.length > 0 ? "true" : "false",
    count: rows.length,
    summary: rows.length ? rows.map((r) => `${r.unit} (${r.env})`).join(", ") : "none",
    reason: oneLine(reason),
    skipped: skipped.sort((a, b) => a.unit.localeCompare(b.unit)),
  };
}

// ---------------------------------------------------------------------------------------------
// Rendering

export const renderJson = (m) => `${JSON.stringify(m, null, 2)}\n`;

export function renderText(m) {
  const lines = [
    `runway matrix (report only, nothing is deployed): ${m.workflow}, event ${m.event}${m.env ? `, environment ${m.env}` : ""}`,
    `reason: ${m.reason}`,
  ];
  lines.push(`reached: ${m.reached}`);
  if (m.count === 0) lines.push("matrix: empty (any=false)");
  else {
    const rows = [["unit", "target", "env", "driver", "order"]];
    for (const r of m.matrix.include)
      rows.push([r.unit, r.target || "-", r.env, r.driver ?? "-", String(r.order ?? "-")]);
    const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
    for (const r of rows)
      lines.push(
        r
          .map((c, i) => c.padEnd(widths[i]))
          .join("  ")
          .trimEnd(),
      );
  }
  for (const s of m.skipped) lines.push(`skipped: ${s.unit}: ${s.why}`);
  return `${lines.join("\n")}\n`;
}

const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\n/g, " ");

export function renderMarkdown(m) {
  const lines = [
    "## Deploy matrix",
    "",
    `Report only, nothing is deployed here. \`${m.workflow}\`, event ${m.event}${m.env ? `, environment ${m.env}` : ""}. ${cell(m.reason)}. Reached: ${m.reached}.`,
    "",
  ];
  if (m.count === 0) lines.push("The matrix is empty: nothing to deploy.");
  else {
    lines.push("| Unit | Target | Env | Driver | Order |", "| --- | --- | --- | --- | --- |");
    for (const r of m.matrix.include)
      lines.push(
        `| ${[`\`${r.unit}\``, r.target || "-", r.env, r.driver ?? "-", r.order ?? "-"].map(cell).join(" | ")} |`,
      );
  }
  if (m.skipped.length) {
    lines.push("", "Left out:");
    for (const s of m.skipped) lines.push(`- \`${s.unit}\`: ${cell(s.why)}`);
  }
  return `${lines.join("\n")}\n`;
}

/** The step outputs of --github-output: every value on one line. */
export const githubOutputs = (m) => ({
  matrix: JSON.stringify(m.matrix),
  targets: JSON.stringify(m.targets),
  units: JSON.stringify(m.units),
  any: m.any,
  reached: m.reached,
  count: m.count,
  summary: m.summary,
  reason: m.reason,
  skipped: JSON.stringify(m.skipped),
});

// ---------------------------------------------------------------------------------------------
// CLI

const usage = (message) => {
  if (message) console.error(message);
  console.error(
    "usage: matrix.mjs [--root <dir>] --workflow <file.yml> --event push|pull_request|workflow_dispatch [--ref <branch>] [--env dev|preview|staging|production] [--target all|<target word>] [--base <rev> --head <rev>] [--github-output] [--format json|text|markdown]",
  );
  process.exit(2);
};

function currentBranch(root) {
  const r = spawnSync("git", ["-C", root, "rev-parse", "--abbrev-ref", "HEAD"], {
    encoding: "utf8",
  });
  return r.status === 0 ? r.stdout.trim() : "";
}

function main() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        root: { type: "string" },
        workflow: { type: "string" },
        event: { type: "string" },
        ref: { type: "string" },
        env: { type: "string" },
        target: { type: "string" },
        base: { type: "string" },
        head: { type: "string" },
        format: { type: "string" },
        "github-output": { type: "boolean" },
      },
      strict: true,
    }));
  } catch (e) {
    return usage(String(e.message));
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
  const workflow = (values.workflow ?? "").replace(/^(\.github\/workflows\/)/, "");
  const event = values.event;
  const format = values.format ?? "json";
  const env = values.env === "prod" ? "production" : values.env;
  if (!workflow) return usage("--workflow is required");
  if (!EVENTS.includes(event ?? ""))
    return usage("--event must be push, pull_request or workflow_dispatch");
  if (!FORMATS.includes(format)) return usage(`--format must be ${FORMATS.join(", ")}`);
  if (env && !ENVS.includes(env)) return usage(`--env must be ${ENVS.join(", ")} (or prod)`);
  const dispatch = event === "workflow_dispatch";
  if (dispatch && !DISPATCH_ENVS.includes(env ?? ""))
    return usage('workflow_dispatch needs --env staging, dev or production ("prod" is an alias)');
  if (!dispatch && (!values.base || !values.head))
    return usage(`${event} needs --base and --head (the diff decides which units run)`);
  if (!dispatch && values.target) return usage("--target is for workflow_dispatch only");

  try {
    let changed = [];
    let readError;
    if (!dispatch) {
      try {
        changed = changedFiles(root, values.base, values.head);
      } catch (e) {
        changed = null; // every unit of the workflow is then considered; the reason says so
        readError = String(e.message).split("\n")[0];
      }
    }
    const packages = workspacePackages(root);
    const result = computeMatrix({
      units: loadUnits(root),
      project: loadRoot(root),
      derive: (doc) => deriveTriggers(root, doc, packages),
      workflow,
      event,
      env,
      target: values.target ?? "all",
      changed,
      ref: values.ref ?? (dispatch ? "" : currentBranch(root)),
      readError,
    });
    const render = { json: renderJson, text: renderText, markdown: renderMarkdown }[format];
    process.stdout.write(render(result));
    if (values["github-output"]) writeGithubOutputs(githubOutputs(result));
  } catch (e) {
    if (e instanceof UsageError) return usage(e.message);
    console.error(`runway matrix: ${e.message ?? e}`);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
