#!/usr/bin/env node
// The deploy plan: which deployable units a change reaches and what would run for each (plan
// cbc6fc6270:docs/plans/deploy-units-2026-11-16.md, section 4). REPORT ONLY: it reads every runway.yaml and
// the git diff, prints a plan, exits 0, and never runs a deploy or any command a runway.yaml names.
//
//   node packages/academorix/cli/bin/academorix.mjs ci deploy-plan [--root <dir>] --base <rev> --head <rev> [--ref <branch>]
//        [--event push|pull_request|workflow_dispatch] [--env <env>] [--format text|json|markdown]
//        [--github-output]
//
// Environment, from ref and event (an explicit --env wins; "prod" means production):
//   push to main -> staging; push to integrate/launch -> dev; pull_request -> preview where the unit
//   defines one (else checks only); workflow_dispatch needs --env; production is planned ONLY for an
//   explicit --env production and is shown with its approval gate; any other ref -> checks only.
// A unit with deploy.by manual is shown as "manual: <command>" and never as a workflow (its listed
// workflows only check it, so `today` is empty). Odd path names or an unreadable diff plan every unit.
// Fan-out: units with deploy.fanOut that share their first workflow and script deploy together today
// (frontends.yml has no per-app split); `fanOut.today` is that group, `fanOut.plan` the matched ones.
// Exit 0 for every plan, 2 for a usage error. --github-output writes `units` (JSON array of keys).
//
// --format json is stable (version 1):
//   { version, context: { ref, event, env, all, reason },
//     units: [{ unit, kind, owner, reason: "changed"|"all",
//               matched: { files: [<=5 paths], count }, checks: [], build,
//               deploy: { environment|null, skip|null, trigger, target, hosts: [], approval|null,
//                         via, today: [workflow files] }, notes: [] }],
//     unchanged: [unit keys], fanOut: { today: [units], plan: [units] } | null, notes: [] }
//
// Version 2 units (runway.yaml `version: 2`, cbc6fc6270:docs/plans/runway-standard-implementation-2026-11-17.md section 5):
//   - triggers are DERIVED (own folders, workspace dependency closure, paths.extra: packages/academorix/cli/src/core/runway/src/functions/derive.function.mjs),
//     not read from paths.triggers; `today`, `via` and fan-out come from `legacy.deploy`;
//   - the unit entry gains version, runtime, driver (the root file's `drivers` map), stages ([{ stage, command }],
//     `pnpm --filter <package> <script>` from the root file's `stages` map; `checks` and `build` carry the same
//     commands) and, when the unit has a package closure, `packages`;
//   - its `deploy` gains account, region, data, state and refused. An environment whose AWS account is not in the
//     root file's list for its logical environment is not planned: `skip` reads
//     "refused: account <alias> is not allowed for <env>" and `refused` names both;
//   - a note names the -aws variant (staging-aws, production-aws) that a repository variable switches to.
// Version 1 units print exactly what they always did (no new keys); the plan's top-level keys never change.
//
// Exports `planDeploys({ units, changed, ref, event, env, project, derive })` (pure: no git, no fs; `project` is
// the root runway.yaml document, `derive(doc)` returns { globs, packages, extra, own } for a version 2 unit) and `render*`.

import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { changedFiles, isOddPath, writeGithubOutputs } from "./changed-files.script.mjs";
import { deriveTriggers, workspacePackages } from "../../runway/src/functions/derive.function.mjs";
import { loadRoot, loadUnits, matchesAny } from "../../runway/functions/runway-lib.function.mjs";

const EVENTS = ["push", "pull_request", "workflow_dispatch"];
const ENVS = ["dev", "preview", "staging", "staging-aws", "demo", "production", "production-aws"];
const FORMATS = ["text", "json", "markdown"];
const SHOWN_FILES = 5;

// ---------------------------------------------------------------------------------------------
// Which environment

/** { env, skip }: the environment a ref and event plan, or why none is. */
export function chooseEnvironment({ ref = "", event = "push", env } = {}) {
  if (env) return { env: env === "prod" ? "production" : env, skip: null };
  const branch = ref.replace(/^refs\/heads\//, "");
  if (event === "workflow_dispatch") return { env: null, skip: "workflow_dispatch needs --env" };
  if (event === "pull_request") return { env: "preview", skip: null };
  if (event === "push" && branch === "main") return { env: "staging", skip: null };
  if (event === "push" && branch === "integrate/launch") return { env: "dev", skip: null };
  return { env: null, skip: "no deploy for this ref" };
}

// ---------------------------------------------------------------------------------------------
// Matching

/** The files `triggers` reach: positive globs minus any `!glob` exclusions. */
export function matchTriggers(files, triggers) {
  const include = triggers.filter((g) => !g.startsWith("!"));
  const exclude = triggers.filter((g) => g.startsWith("!")).map((g) => g.slice(1));
  return files.filter((f) => matchesAny(f, include) && !matchesAny(f, exclude));
}

/** Which workflow file would carry a deploy to `env`: previews.yml for a preview, else the first other. */
function pickWorkflow(deploy, env) {
  const list = deploy.workflows ?? [];
  if (env === "preview") return list.find((w) => w === "previews.yml") ?? list[0] ?? null;
  return list.find((w) => w !== "previews.yml") ?? list[0] ?? null;
}

/** What a real workflow does for the unit today: version 2 keeps it in `legacy.deploy`. */
const deployFacts = (doc) => (doc.version === 2 ? (doc.legacy?.deploy ?? {}) : (doc.deploy ?? {}));

/** The logical environment of a key: `staging-aws` is staging, `production-aws` is production. */
const logicalEnv = (name) => name.replace(/-aws$/, "");

/**
 * The account a unit's environment runs in when its file does not say: the root file's only account of the
 * provider the kind implies (a Worker -> `cloudflare`, an Expo app -> `expo`, ...). Null when the root has none
 * or several (AWS is never implied: A6 wants it written), so the plan shows where a deploy would land.
 */
function impliedAccount(project, doc, envName) {
  const provider = {
    "encore-service-group": envName.endsWith("-aws") ? null : "encore",
    "cloudflare-worker": "cloudflare",
    "expo-app": "expo",
    external: { sanity: "sanity", tauri: "cloudflare" }[doc.runtime] ?? null,
  }[doc.kind];
  if (!provider || !project?.accounts) return null;
  const aliases = Object.entries(project.accounts).filter(([, a]) => a?.provider === provider);
  return aliases.length === 1 ? aliases[0][0] : null;
}

/** The account rule (A1/A2): an AWS account that the root file does not allow for the logical environment. */
function accountRefusal(project, envName, account) {
  if (!account || !project) return null;
  const logical = logicalEnv(envName);
  const allowed = project.environments?.[logical]?.aws;
  if (!Array.isArray(allowed)) return null;
  if (project.accounts?.[account]?.provider !== "aws") return null; // the rule is about AWS accounts only
  return allowed.includes(account) ? null : { account, environment: logical };
}

function planDeploy(doc, envName, skip, byPush, project) {
  const deploy = deployFacts(doc);
  const v2 = doc.version === 2;
  const workflows = deploy.workflows ?? [];
  const base = {
    environment: null,
    skip: null,
    trigger: null,
    target: null,
    hosts: [],
    approval: null,
    via: null,
    today: deploy.by === "manual" ? [] : workflows,
    ...(v2 ? { account: null, region: null, data: null, state: null, refused: null } : {}),
  };
  const notes = [];
  if (skip) return { deploy: { ...base, skip: `${skip}: checks only` }, notes };

  const e = doc.environments?.[envName];
  if (!e) {
    const why =
      envName === "preview" ? "no preview environment: checks only" : `no ${envName} environment`;
    return { deploy: { ...base, skip: why }, notes };
  }
  // A push only starts what the environment says a push starts (desktop and mobile staging begin by hand).
  if (byPush && !/\bpush\b/i.test(e.trigger ?? "")) {
    // Still says where it would land when started by hand (version 2: account, region, data, state).
    const where = v2
      ? {
          account: e.account ?? impliedAccount(project, doc, envName),
          region: e.region ?? null,
          data: e.data ?? null,
          state: e.state ?? null,
        }
      : {};
    return {
      deploy: {
        ...base,
        ...where,
        trigger: e.trigger ?? null,
        skip: `${envName} is not started by a push (it starts by hand): checks only`,
      },
      notes,
    };
  }
  let via;
  if (deploy.by === "manual") via = `manual: ${deploy.manual ?? "(no command recorded)"}`;
  else if (deploy.by === "eas") via = "eas";
  else via = pickWorkflow(deploy, envName);

  const variant = `${envName}-aws`;
  if (envName === "staging" && doc.environments["staging-aws"]) {
    // A unit whose staging-aws trigger names a manual run of its own (the backend, #968) says so in the note.
    const alone = /workflow_dispatch env=staging-aws/.test(
      doc.environments["staging-aws"].trigger ?? "",
    );
    notes.push(
      `staging-aws (${doc.environments["staging-aws"].target ?? "?"}) replaces staging when STAGING_ENCORE_ENV is staging-aws${alone ? ", and, after #968, a manual run env=staging-aws starts it alone (no variable needed)" : ""}`,
    );
  } else if (v2 && envName === "production" && doc.environments[variant])
    notes.push(
      `production-aws (${doc.environments[variant].target ?? "?"}) replaces production when PROD_ENCORE_ENV is production-aws`,
    );
  if (v2 && e.state === "legacy")
    notes.push(`${envName} is a legacy path${e.endsWhen ? `, ends when ${e.endsWhen}` : ""}`);

  const planned = {
    ...base,
    environment: envName,
    trigger: e.trigger ?? null,
    target: e.target ?? null,
    hosts: e.hosts ?? [],
    approval: e.approval ?? null,
    via,
  };
  if (!v2) return { deploy: planned, notes };

  planned.account = e.account ?? impliedAccount(project, doc, envName);
  planned.region = e.region ?? null;
  planned.data = e.data ?? null;
  planned.state = e.state ?? null;
  const refused = accountRefusal(project, envName, e.account);
  if (refused) {
    planned.refused = refused;
    planned.via = null; // nothing is started for a refused environment
    planned.skip = `refused: account ${refused.account} is not allowed for ${refused.environment}`;
  }
  return { deploy: planned, notes };
}

/**
 * The version 2 view of a unit: derived triggers and the stage lines.
 * Without `derive` (a pure caller with no tree) the unit reacts to its own folders and paths.extra only.
 */
function version2View(doc, project, derive) {
  const notes = [];
  let derived = derive?.(doc);
  if (!derived) {
    const own = (doc.paths?.own ?? []).map((d) => d.replace(/\/+$/, ""));
    derived = {
      globs: [...own.map((d) => `${d}/**`), ...(doc.paths?.extra ?? [])],
      packages: [],
      extra: doc.paths?.extra ?? [],
      own: [],
    };
    notes.push(
      "triggers: the workspace dependency closure was not derived (own folders and paths.extra only)",
    );
  }
  const pkg = derived.own?.[0] ?? null;
  const stages = (doc.ci?.stages ?? []).map((stage) => {
    const script = project?.stages?.[stage];
    return { stage, command: pkg && script ? `pnpm --filter ${pkg} ${script}` : null };
  });
  if (!pkg && stages.some((s) => project?.stages?.[s.stage]))
    notes.push("no workspace package in paths.own: the stage commands are not derived");
  return { derived, stages, notes };
}

/** Units that deploy together today: fanOut true and the same first workflow and script. */
function fanOutGroups(docs) {
  const groups = new Map();
  for (const d of docs) {
    const facts = deployFacts(d);
    if (!facts.fanOut) continue;
    const key = `${facts.workflows?.[0] ?? ""}|${facts.script ?? ""}`;
    if (!groups.has(key)) groups.set(key, { workflow: facts.workflows?.[0] ?? "?", units: [] });
    groups.get(key).units.push(d.unit);
  }
  return [...groups.values()];
}

/** The derived globs (other than the unit's own folders and paths.extra) that matched a changed file. */
function reachedThrough(doc, derived, files) {
  const own = (doc.paths?.own ?? []).map((d) => `${d.replace(/\/+$/, "")}/**`);
  const skip = new Set([...own, ...(derived.extra ?? [])]);
  return derived.globs.filter(
    (g) => !g.startsWith("!") && !skip.has(g) && files.some((f) => matchesAny(f, [g])),
  );
}

/**
 * The plan. Pure: `units` are the parsed runway documents (or loadUnits entries), `changed` the
 * changed paths (null = the diff could not be read).
 * @returns {{ context, units, unchanged, fanOut, notes }}
 */
export function planDeploys({
  units = [],
  changed = [],
  ref = "",
  event = "push",
  env,
  readError,
  project = null,
  derive = null,
} = {}) {
  const root = project?.error ? null : (project?.doc ?? project); // the loadRoot entry or the bare root document
  const notes = [];
  const docs = [];
  for (const u of units) {
    if (u?.error) notes.push(`${u.file}: unreadable (${u.error}); that unit is not planned`);
    else if (u?.doc ?? u) docs.push(u.doc ?? u);
  }
  docs.sort((a, b) => String(a.unit).localeCompare(String(b.unit)));

  let all = false;
  let reason = null;
  if (changed === null) {
    all = true;
    reason = `the diff could not be read${readError ? ` (${readError})` : ""}`;
  } else {
    const odd = changed.filter(isOddPath);
    if (odd.length) {
      all = true;
      reason = `${odd.length} changed path(s) with unusual characters`;
    }
  }
  if (all) notes.push(`every unit is planned: ${reason}`);

  const chosen = chooseEnvironment({ ref, event, env });
  if (chosen.skip) notes.push(chosen.skip);

  const out = [];
  const unchanged = [];
  for (const doc of docs) {
    const v2 = doc.version === 2;
    const view = v2 ? version2View(doc, root, derive) : null;
    const files = all
      ? []
      : matchTriggers(changed, view ? view.derived.globs : (doc.paths?.triggers ?? []));
    if (!all && files.length === 0) {
      unchanged.push(doc.unit);
      continue;
    }
    const { deploy, notes: unitNotes } = planDeploy(
      doc,
      chosen.env,
      chosen.skip,
      event === "push" && !env,
      root,
    );
    const entry = {
      unit: doc.unit,
      kind: doc.kind,
      owner: doc.owner?.lane ?? null,
      reason: all ? "all" : "changed",
      matched: { files: files.slice(0, SHOWN_FILES), count: files.length },
      checks: doc.checks ?? [],
      build: doc.build?.command ?? null,
      deploy,
      notes: unitNotes,
    };
    if (view) {
      const line = (s) => s.command;
      const buildStage = view.stages.find((s) => s.stage === "build" && s.command);
      Object.assign(entry, {
        version: 2,
        runtime: doc.runtime ?? null,
        driver: root?.drivers?.[doc.kind] ?? null,
        stages: view.stages,
        packages: view.derived.packages,
        checks: view.stages.filter((s) => s.stage !== "build" && s.command).map(line),
        build: buildStage?.command ?? doc.legacy?.build?.command ?? null,
      });
      entry.notes = [...view.notes, ...unitNotes];
      const through = reachedThrough(doc, view.derived, files);
      if (through.length)
        entry.notes.push(`reached through workspace dependencies: ${through.join(", ")}`);
    }
    out.push(entry);
  }

  // Fan-out is about what a push deploys today: not shown for a pull request or a ref that deploys nothing.
  let fanOut = null;
  if (event !== "pull_request" && chosen.env) {
    const planned = new Set(out.map((u) => u.unit));
    for (const group of fanOutGroups(docs)) {
      const plan = group.units.filter((k) => planned.has(k));
      if (plan.length === 0) continue;
      fanOut ??= { today: [], plan: [], workflows: [] };
      fanOut.today.push(...group.units);
      fanOut.plan.push(...plan);
      fanOut.workflows.push(group.workflow);
    }
    if (fanOut) {
      const [first] = fanOut.workflows;
      const same = fanOut.today.length === fanOut.plan.length;
      notes.push(
        same
          ? `fan-out: today ${first} would deploy ${fanOut.today.join(", ")}; this plan: the same.`
          : `fan-out: today ${first} would deploy ${fanOut.today.join(", ")}; this plan: ${fanOut.plan.join(", ")}.`,
      );
      delete fanOut.workflows;
    }
  }

  return {
    context: { ref, event, env: chosen.env, all, reason },
    units: out,
    unchanged,
    fanOut,
    notes,
  };
}

// ---------------------------------------------------------------------------------------------
// Rendering

const gate = (d) =>
  d.approval && d.approval !== "none" ? `${d.approval} (gate)` : (d.approval ?? "-");
const deployWord = (d) => (d.skip ? d.skip : `${d.environment} -> ${d.target ?? "?"}`);
// `names` = how many matched paths to spell out beside the count (the JSON keeps up to five).
const filesWord = (u, names = 0) => {
  if (u.reason === "all") return "all (planned)";
  const { files, count } = u.matched;
  const shown = files.slice(0, names);
  return shown.length
    ? `${count}: ${shown.join(", ")}${count > shown.length ? ` +${count - shown.length}` : ""}`
    : `${count} file${count === 1 ? "" : "s"}`;
};

function headline(plan) {
  const c = plan.context;
  const env = c.env ? `, environment ${c.env}` : "";
  return `ref ${c.ref || "(none)"}, event ${c.event}${env}`;
}

export function renderText(plan) {
  const lines = [`deploy-plan (report only, nothing is deployed): ${headline(plan)}`];
  if (plan.units.length === 0) {
    lines.push("no deployable unit changed");
  } else {
    const rows = [["unit", "changed", "deploy", "approval", "via"]];
    for (const u of plan.units)
      rows.push([u.unit, filesWord(u), deployWord(u.deploy), gate(u.deploy), u.deploy.via ?? "-"]);
    const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
    for (const r of rows)
      lines.push(
        r
          .map((c, i) => c.padEnd(widths[i]))
          .join("  ")
          .trimEnd(),
      );
    for (const u of plan.units) {
      lines.push("", `${u.unit} (${u.kind}, lane ${u.owner ?? "?"})`);
      for (const f of u.matched.files) lines.push(`  file:   ${f}`);
      if (u.matched.count > u.matched.files.length)
        lines.push(`  file:   +${u.matched.count - u.matched.files.length} more`);
      if (u.build) lines.push(`  build:  ${u.build}`);
      for (const c of u.checks) lines.push(`  check:  ${c}`);
      if (u.version === 2) {
        lines.push(`  driver: ${u.driver ?? "(none)"}${u.runtime ? `, runtime ${u.runtime}` : ""}`);
        const where = [
          u.deploy.account && `account ${u.deploy.account}`,
          u.deploy.region && `region ${u.deploy.region}`,
          u.deploy.data && `data ${u.deploy.data}`,
        ].filter(Boolean);
        if (where.length) lines.push(`  where:  ${where.join(", ")}`);
      }
      if (u.deploy.trigger) lines.push(`  starts: ${u.deploy.trigger}`);
      if (u.deploy.hosts.length) lines.push(`  hosts:  ${u.deploy.hosts.join(", ")}`);
      lines.push(
        `  today:  ${u.deploy.today.length ? u.deploy.today.join(", ") : "no workflow deploys it"}`,
      );
      for (const n of u.notes) lines.push(`  note:   ${n}`);
    }
  }
  if (plan.unchanged.length) lines.push("", `unchanged: ${plan.unchanged.join(", ")}`);
  if (plan.notes.length) lines.push("", ...plan.notes.map((n) => `note: ${n}`));
  return `${lines.join("\n")}\n`;
}

const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\n/g, " ");

export function renderMarkdown(plan) {
  const lines = ["## Deploy plan", "", `Report only, nothing is deployed. ${headline(plan)}.`, ""];
  if (plan.units.length === 0) {
    lines.push("No deployable unit changed.");
  } else {
    // Version 2 units add the driver and where the deploy lands; a plan of version 1 units keeps its old table.
    const v2 = plan.units.some((u) => u.version === 2);
    const where = (u) =>
      [u.deploy.account, u.deploy.region, u.deploy.data && `data ${u.deploy.data}`]
        .filter(Boolean)
        .join(", ") || "-";
    lines.push(
      `| Unit | Changed | Deploy | Approval | Via | Today |${v2 ? " Driver | Where |" : ""}`,
      `| --- | --- | --- | --- | --- | --- |${v2 ? " --- | --- |" : ""}`,
    );
    for (const u of plan.units)
      lines.push(
        `| ${[
          `\`${u.unit}\``,
          filesWord(u, 3),
          deployWord(u.deploy),
          gate(u.deploy),
          u.deploy.via ?? "-",
          u.deploy.today.join(", ") || "none",
          ...(v2
            ? [u.version === 2 ? (u.driver ?? "none") : "-", u.version === 2 ? where(u) : "-"]
            : []),
        ]
          .map(cell)
          .join(" | ")} |`,
      );
  }
  const fan = plan.notes.find((n) => n.startsWith("fan-out:"));
  const rest = plan.notes.filter((n) => n !== fan);
  if (fan) lines.push("", fan);
  if (plan.unchanged.length) lines.push("", `Unchanged: ${plan.unchanged.join(", ")}.`);
  for (const n of rest) lines.push("", `Note: ${n}.`);
  return `${lines.join("\n")}\n`;
}

export const renderJson = (plan) => `${JSON.stringify({ version: 1, ...plan }, null, 2)}\n`;

// ---------------------------------------------------------------------------------------------
// CLI

const usage = () => {
  console.error(
    "usage: deploy-plan.mjs [--root <dir>] --base <rev> --head <rev> [--ref <branch>] [--event push|pull_request|workflow_dispatch] [--env <env>] [--format text|json|markdown] [--github-output]",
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
        base: { type: "string" },
        head: { type: "string" },
        ref: { type: "string" },
        event: { type: "string" },
        env: { type: "string" },
        format: { type: "string" },
        "github-output": { type: "boolean" },
      },
      strict: true,
    }));
  } catch (e) {
    console.error(String(e.message));
    return usage();
  }
  const root = resolve(
    values.root ??
      resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..", "..", ".."),
  );
  const event = values.event ?? "push";
  const format = values.format ?? "text";
  const env = values.env === "prod" ? "production" : values.env;
  if (!values.base || !values.head) return usage();
  if (!EVENTS.includes(event) || !FORMATS.includes(format)) return usage();
  if (env && !ENVS.includes(env)) return usage();
  if (event === "workflow_dispatch" && !env) {
    console.error(
      "workflow_dispatch needs --env (production is only planned for an explicit --env production)",
    );
    return usage();
  }

  let changed;
  let readError;
  try {
    changed = changedFiles(root, values.base, values.head);
  } catch (e) {
    changed = null;
    readError = String(e.message).split("\n")[0];
  }
  // The workspace graph is read once for every version 2 unit.
  const packages = workspacePackages(root);
  const plan = planDeploys({
    units: loadUnits(root),
    project: loadRoot(root),
    derive: (doc) => deriveTriggers(root, doc, packages),
    changed,
    ref: values.ref ?? currentBranch(root),
    event,
    env,
    readError,
  });
  const render = { text: renderText, json: renderJson, markdown: renderMarkdown }[format];
  process.stdout.write(render(plan));
  if (values["github-output"])
    writeGithubOutputs({ units: JSON.stringify(plan.units.map((u) => u.unit)) });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
