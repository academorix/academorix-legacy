#!/usr/bin/env node
// Make the Better Stack uptime monitors match infra/platform/config/betterstack.json (ACA-8): the
// production checks, their staging twins and the alert policy (2 regions confirm; production by
// phone call + email, staging by email + push). A HUMAN runs it with a Better Stack Uptime API token
// in the environment for this one command; the token is never written anywhere.
//
//   BETTERSTACK_API_TOKEN=… node infra/platform/scripts/betterstack-sync.mjs            # plan only
//   BETTERSTACK_API_TOKEN=… node infra/platform/scripts/betterstack-sync.mjs --apply    # create + update
//   … --env staging                                                                     # one environment
//
// Never deletes or pauses a monitor: one the config doesn't name is listed as "unmanaged" for a person
// to look at. Heartbeats are only checked (a new heartbeat needs its URL put in an Encore secret by a
// human, services/README.md), never created. Log alerts (`logAlerts`) are printed for a person to
// set in Better Stack Telemetry on the backend's logs source, never created.
import { pathToFileURL } from "node:url";

import {
  heartbeatDrift,
  loadMonitoring,
  logAlertPlan,
  planSync,
  validateMonitoring,
} from "./monitoring.mjs";

const API = "https://uptime.betterstack.com/api/v2";

async function call(token, method, path, body) {
  const res = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok)
    throw new Error(`${method} ${path.replace(/\?.*$/, "")}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

async function list(token, path) {
  const out = [];
  let next = `${API}${path}?per_page=250`;
  while (next) {
    const page = await call(token, "GET", next);
    out.push(...(page.data ?? []));
    next = page.pagination?.next ?? null;
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const envAt = args.indexOf("--env");
  const env = envAt >= 0 ? args[envAt + 1] : undefined;
  const token = process.env.BETTERSTACK_API_TOKEN;
  if (!token) throw new Error("set BETTERSTACK_API_TOKEN for this command only");

  const cfg = loadMonitoring();
  const problems = validateMonitoring(cfg);
  if (problems.length) throw new Error(`betterstack.json: ${problems.join("; ")}`);

  const { steps, unmanaged } = planSync(cfg, await list(token, "/monitors"), { env });
  for (const s of steps) {
    if (s.action === "ok") console.log(`ok      ${s.name}`);
    else if (s.action === "create") console.log(`create  ${s.name} ${s.attributes.url}`);
    else console.log(`update  ${s.name}: ${Object.keys(s.changes).join(", ")}`);
  }
  for (const u of unmanaged)
    console.log(`unmanaged ${u.name} ${u.url} (not in the config; left as it is)`);
  for (const h of heartbeatDrift(cfg, await list(token, "/heartbeats")))
    console.log(
      `heartbeat ${h.name}: ${h.problem} (fix by hand, apps/academorix/docs/src/internal/runbooks/incident.md §1)`,
    );
  for (const a of logAlertPlan(cfg, { env })) {
    const by = Object.entries(a.notify)
      .filter(([, on]) => on)
      .map(([channel]) => channel)
      .join(" + ");
    console.log(
      `log alert ${a.name}: ${a.level} "${a.message}" ${a.threshold}+ in ${a.window}s, page ${a.onCall} by ${by}; runbook ${a.runbook} (set by hand in Better Stack Telemetry)`,
    );
  }

  const todo = steps.filter((s) => s.action !== "ok");
  if (!apply) {
    console.log(
      todo.length
        ? `\n${todo.length} change(s). Run again with --apply to make them.`
        : "\nNothing to change.",
    );
    return;
  }
  for (const s of todo) {
    if (s.action === "create") await call(token, "POST", "/monitors", s.attributes);
    else await call(token, "PATCH", `/monitors/${s.id}`, s.changes);
    console.log(`done    ${s.action} ${s.name}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main().catch((e) => {
    console.error(`betterstack-sync: ${e.message}`);
    process.exit(1);
  });
