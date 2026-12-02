#!/usr/bin/env node
// `academorix monitoring reconcile`: the committed monitoring plan (.generated/monitoring/plan.json) against Better
// Stack (monitors, heartbeats) and Sentry (projects, alert rules), READ-ONLY (ADR 0084 section 12.3, ACA-3026).
//
//   pnpm academorix monitoring reconcile                       both environments, text
//   pnpm academorix monitoring reconcile --env staging --json  one environment, JSON (what the hourly status reads)
//   … --fail-on-drift                                          exit 1 when anything is missing, changed or unmanaged
//
// Credentials come from the existing environment path only, for this command: BETTERSTACK_API_TOKEN (as
// infra/platform/scripts/betterstack-sync.mjs), SENTRY_AUTH_TOKEN with SENTRY_ORG and optionally SENTRY_URL (as the
// mobile build's Sentry plugin). A tool without its token is reported as "not read"; the other still runs. Every
// request is a GET through a read-only client that refuses anything else before sending. Nothing is printed or
// stored of a token or a heartbeat URL.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { MONITORING_ENVS, readPlan } from "../../runway/src/functions/monitoring.function.mjs";
import {
  betterStackList,
  createClient,
  diffBetterStack,
  diffLines,
  diffSentry,
  driftCount,
  SENTRY_DEFAULT_URL,
  sentryList,
} from "../../runway/src/functions/monitoring-tools.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const defaultRoot = resolve(here, "../../../../../../..");

/** Read the live side and diff it. `env` (process.env-like) and `fetchImpl` are injectable for tests. */
export async function reconcile({
  root = defaultRoot,
  envs = MONITORING_ENVS,
  env = process.env,
  fetchImpl,
} = {}) {
  const plan = readPlan(root);
  if (!plan)
    throw new Error(
      "no .generated/monitoring/plan.json: run `pnpm academorix gen monitoring` first",
    );

  let betterStack;
  if (!env.BETTERSTACK_API_TOKEN)
    betterStack = { error: "BETTERSTACK_API_TOKEN is not set in this environment; no read access" };
  else
    try {
      const client = createClient({
        fetchImpl,
        authorization: `Bearer ${env.BETTERSTACK_API_TOKEN}`,
      });
      const live = {
        monitors: await betterStackList(client, "/monitors"),
        heartbeats: await betterStackList(client, "/heartbeats"),
      };
      betterStack = diffBetterStack(plan, live, envs);
    } catch (e) {
      betterStack = { error: String(e.message ?? e) };
    }

  let sentry;
  if (!env.SENTRY_AUTH_TOKEN || !env.SENTRY_ORG)
    sentry = {
      error:
        "SENTRY_AUTH_TOKEN and SENTRY_ORG are not both set in this environment; no read access",
    };
  else
    try {
      const base = (env.SENTRY_URL || SENTRY_DEFAULT_URL).replace(/\/+$/, "");
      const org = encodeURIComponent(env.SENTRY_ORG);
      const client = createClient({ fetchImpl, authorization: `Bearer ${env.SENTRY_AUTH_TOKEN}` });
      const projects = await sentryList(client, `${base}/api/0/organizations/${org}/projects/`);
      const rules = {};
      for (const s of plan.sentry)
        if (projects.some((p) => p.slug === s.project))
          try {
            const r = await sentryList(
              client,
              `${base}/api/0/projects/${org}/${encodeURIComponent(s.project)}/rules/`,
            );
            rules[s.project] = r.length;
          } catch {
            /* a server without alert rules (GlitchTip): reported as not read */
          }
      sentry = diffSentry(plan, { projects, rules });
    } catch (e) {
      sentry = { error: String(e.message ?? e) };
    }

  const result = { envs, betterStack, sentry };
  return { ...result, drift: driftCount(result) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--env");
  const one = at > -1 ? args[at + 1] : null;
  if (one && !MONITORING_ENVS.includes(one)) {
    console.error(`--env must be one of ${MONITORING_ENVS.join(", ")}`);
    process.exit(2);
  }
  reconcile({ envs: one ? [one] : MONITORING_ENVS })
    .then((r) => {
      if (args.includes("--json")) console.log(JSON.stringify(r, null, 2));
      else {
        for (const l of diffLines(r)) console.log(l);
        console.log(
          `monitoring reconcile: ${r.drift} difference(s) (read-only; nothing was changed)`,
        );
      }
      process.exit(args.includes("--fail-on-drift") && r.drift > 0 ? 1 : 0);
    })
    .catch((e) => {
      console.error(`monitoring reconcile: ${e.message ?? e}`);
      process.exit(1);
    });
}
