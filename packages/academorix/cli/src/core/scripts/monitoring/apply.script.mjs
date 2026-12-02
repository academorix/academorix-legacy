#!/usr/bin/env node
// `academorix monitoring apply --env staging|production`: make Better Stack match the committed monitoring plan
// (ADR 0084 section 12.3, ACA-3026). The SEPARATE, explicit write step: never run by CI or by a lane.
//
//   pnpm academorix monitoring apply --env staging                         prints what it would do; changes nothing
//   pnpm academorix monitoring apply --env staging --yes                   staging: only after the CTO's go at apply time
//   pnpm academorix monitoring apply --env production --yes --owner-approved   production: only with the owner's word
//
// Creates missing monitors and heartbeats and updates changed monitors; never deletes anything (an unmanaged item
// is listed for a person). A monitor whose plan state is `maintenance` (every production one, until the cutover
// runbook's step E3) is created and kept paused (`paused: true`); at E3 the plan says `active` and apply unpauses it. Monitors are created in the plan's keep order (the Better Stack free plan,
// `gen monitoring`), and only the kept ones unless --all. A new heartbeat's URL is never printed: a person copies it
// from Better Stack into the named secret through the owner's Infisical sync. Sentry projects and alert rules are
// listed for a person to create. Token: BETTERSTACK_API_TOKEN, for this command only; never printed or stored.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  budgetOf,
  MONITORING_ENVS,
  readPlan,
} from "../../runway/src/functions/monitoring.function.mjs";
import {
  BETTER_STACK_API,
  betterStackList,
  createClient,
  diffBetterStack,
} from "../../runway/src/functions/monitoring-tools.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const defaultRoot = resolve(here, "../../../../../../..");

/**
 * The steps apply would take for `envName`, from a reconcile-style diff. Pure, for tests and the dry run.
 * Returns [{ kind, id?, body?, note }].
 */
export function applySteps(plan, diff, envName, { all = false } = {}) {
  const keep = new Set(budgetOf(plan).keep);
  const steps = [];
  for (const m of diff.monitors.filter((x) => x.env === envName)) {
    const id = `${envName}/${m.key}`;
    if (m.state === "missing") {
      if (!all && !keep.has(id)) {
        steps.push({
          kind: "skip",
          note: `monitor ${id}: over the free plan (gen monitoring); --all creates it`,
        });
        continue;
      }
      steps.push({ kind: "create-monitor", body: m.want, note: `create monitor ${id} ${m.url}` });
    } else if (m.state === "changed")
      steps.push({
        kind: "update-monitor",
        id: m.id,
        body: m.change,
        note: `update monitor ${id} (${Object.keys(m.change).join(", ")})`,
      });
  }
  for (const h of diff.heartbeats.filter((x) => x.env === envName)) {
    if (h.state === "missing")
      steps.push({
        kind: "create-heartbeat",
        body: h.want,
        secret: h.secret,
        note: `create heartbeat "${h.name}" (cron ${h.cron}); its URL goes into the secret ${h.secret} through the owner's Infisical sync, never into a file`,
      });
    else if (h.state === "changed")
      steps.push({
        kind: "update-heartbeat",
        id: h.id,
        body: h.change,
        note: `update heartbeat "${h.name}" (${Object.keys(h.change).join(", ")})`,
      });
  }
  for (const u of diff.unmanaged.monitors)
    steps.push({
      kind: "note",
      note: `monitor ${u.id} "${u.name}" is not in the plan: left as it is (never deleted)`,
    });
  for (const u of diff.unmanaged.heartbeats)
    steps.push({
      kind: "note",
      note: `heartbeat ${u.id} "${u.name}" is not in the plan: left as it is (never deleted)`,
    });
  for (const s of plan.sentry)
    steps.push({
      kind: "note",
      note: `Sentry: project ${s.project} (${s.platform}, ${s.unit}) with an issue alert to the on-call; its DSN goes into the build variable ${s.dsn} (a person does this in Sentry)`,
    });
  return steps;
}

async function main(args) {
  const at = args.indexOf("--env");
  const envName = at > -1 ? args[at + 1] : null;
  if (!MONITORING_ENVS.includes(envName ?? ""))
    throw new Error(`--env ${MONITORING_ENVS.join("|")} is required`);
  const yes = args.includes("--yes");
  if (yes && envName === "production" && !args.includes("--owner-approved"))
    throw new Error(
      "production apply needs the owner's word: add --owner-approved only when he gave it",
    );
  const token = process.env.BETTERSTACK_API_TOKEN;
  if (!token) throw new Error("set BETTERSTACK_API_TOKEN for this command only");
  const plan = readPlan(defaultRoot);
  if (!plan)
    throw new Error(
      "no .generated/monitoring/plan.json: run `pnpm academorix gen monitoring` first",
    );

  const reader = createClient({ authorization: `Bearer ${token}` });
  const live = {
    monitors: await betterStackList(reader, "/monitors"),
    heartbeats: await betterStackList(reader, "/heartbeats"),
  };
  const steps = applySteps(plan, diffBetterStack(plan, live, [envName]), envName, {
    all: args.includes("--all"),
  });
  for (const s of steps) console.log(`${yes ? "" : "(dry run) "}${s.note}`);
  if (!yes) {
    console.log("monitoring apply: dry run, nothing changed; add --yes to apply");
    return;
  }
  const writer = createClient({ authorization: `Bearer ${token}`, readOnly: false });
  for (const s of steps) {
    if (s.kind === "create-monitor")
      await writer.request("POST", `${BETTER_STACK_API}/monitors`, s.body);
    if (s.kind === "update-monitor")
      await writer.request("PATCH", `${BETTER_STACK_API}/monitors/${s.id}`, s.body);
    if (s.kind === "create-heartbeat")
      await writer.request("POST", `${BETTER_STACK_API}/heartbeats`, s.body); // the response's URL is dropped
    if (s.kind === "update-heartbeat")
      await writer.request("PATCH", `${BETTER_STACK_API}/heartbeats/${s.id}`, s.body);
  }
  console.log(
    `monitoring apply: ${envName} done; run \`pnpm academorix monitoring reconcile --env ${envName}\``,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`monitoring apply: ${e.message ?? e}`);
    process.exit(1);
  });
}
