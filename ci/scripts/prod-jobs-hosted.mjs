#!/usr/bin/env node
/*
 * ACA-2115 part 1b: a job that can reach production never runs on one of our own CI boxes.
 *
 * Root on a self-hosted box is effectively reachable from any pull request (the docker group, and
 * passwordless sudo where it still exists), so production secrets and production deploys run only
 * on GitHub-hosted runners (ubuntu-*, macos-*, windows-*), which are fresh for every job.
 *
 * A job "can reach production" when its `environment` can resolve to a production environment
 * (any name containing "production"), when it references a production-only secret
 * (secrets.*PROD*), when its `if` runs it only for production (inputs.env == 'prod'), or when it is
 * a job of the shared approval workflow (approve-production.yml).
 *
 * A job that references a deploy credential (ENCORE_CLIENT_ID / ENCORE_CLIENT_SECRET,
 * CLOUDFLARE_API_TOKEN, EXPO_TOKEN, any SANITY_*TOKEN, any AWS key or deploy role, or Google Workload
 * Identity Federation: google-github-actions/auth with workload_identity_provider / service_account,
 * ACA-2103) must be GitHub-hosted on every path, whatever its environment: staging and production
 * share these credentials' reach.
 *
 * Its `runs-on` must then be GitHub-hosted on every path:
 *   - a literal hosted label;
 *   - `${{ matrix.<key> }}` whose matrix values are all hosted labels;
 *   - or `${{ <cond> && '<hosted>' || <anything> }}` where the job's environment is written
 *     `${{ <cond> && '<…production…>' || … }}` with the SAME condition: the production branch of
 *     the environment and the hosted branch of the runner are one and the same.
 * Anything naming a self-hosted label (academorix-ci, self-hosted) or a runner variable
 * (vars.CI_RUNNER, vars.CI_TEST_RUNNER, vars.APPROVAL_RUNNER) on a production path fails.
 *
 * Usage: node ci/scripts/prod-jobs-hosted.mjs   (exit 1 and one line per violation)
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

export const HOSTED = /^(ubuntu|macos|windows)-[A-Za-z0-9.-]+$/;
const SELF = /academorix-ci|self-hosted|vars\.(CI_RUNNER|CI_TEST_RUNNER|APPROVAL_RUNNER)\b/;
const PROD_SECRET = /secrets\.[A-Z0-9_]*PROD[A-Z0-9_]*/;
/** Deploy credentials: their holder can deploy, so they never sit on our own boxes (ACA-2115). */
export const DEPLOY_CREDENTIAL =
  /secrets\.(ENCORE_CLIENT_ID|ENCORE_CLIENT_SECRET|CLOUDFLARE_API_TOKEN|EXPO_TOKEN|SANITY_[A-Z0-9_]*TOKEN|[A-Z0-9_]*AWS[A-Z0-9_]*)\b|role-to-assume|workload_identity_provider|google-github-actions\/auth@/;
const APPROVAL_WORKFLOW = "approve-production.yml";
const PROD_ONLY_IF = /inputs\.env\s*==\s*'prod'/;

const norm = (s) => s.replace(/\s+/g, " ").trim();
const inner = (s) => {
  const m = /^\$\{\{([\s\S]*)\}\}$/.exec(String(s).trim());
  return m ? norm(m[1]) : null;
};

/** The condition that selects production in an environment expression, "always", or null. */
export function productionCondition(env) {
  if (env == null) return null;
  const name = typeof env === "object" ? env.name : env;
  if (name == null || !/production/.test(String(name))) return null;
  const expr = inner(name);
  if (!expr) return "always";
  // `<cond> && '<…production…>' || …`: the production branch has its own condition.
  const m = /^(.*?) && '([^']*production[^']*)'/.exec(expr);
  return m ? norm(m[1]) : "always";
}

/** Why `runsOn` can resolve to a non-hosted runner on the production path, or null if it can't. */
export function runsOnProblem(runsOn, job, prodCond) {
  if (runsOn == null) return "no runs-on";
  if (Array.isArray(runsOn))
    return runsOn.every((l) => HOSTED.test(String(l))) ? null : `labels ${JSON.stringify(runsOn)}`;
  if (typeof runsOn === "object") return `runs-on ${JSON.stringify(runsOn)} (a group or labels)`;
  const s = String(runsOn).trim();
  const expr = inner(s);
  if (!expr) return HOSTED.test(s) ? null : `runs-on "${s}"`;
  const mx = /^matrix\.([A-Za-z0-9_-]+)$/.exec(expr);
  if (mx) {
    const m = job.strategy?.matrix ?? {};
    const values = [
      ...(Array.isArray(m[mx[1]]) ? m[mx[1]] : []),
      ...(Array.isArray(m.include)
        ? m.include.map((i) => i?.[mx[1]]).filter((v) => v != null)
        : []),
    ];
    if (!values.length) return `matrix.${mx[1]} has no literal values`;
    const bad = values.filter((v) => !HOSTED.test(String(v)));
    return bad.length ? `matrix.${mx[1]} includes ${JSON.stringify(bad)}` : null;
  }
  // `<cond> && '<hosted>' || …` with the environment's own production condition.
  const c = /^(.*?) && '([^']+)' \|\| /.exec(expr);
  if (c && prodCond && prodCond !== "always" && norm(c[1]) === prodCond && HOSTED.test(c[2]))
    return null;
  if (SELF.test(expr)) return `runs-on ${s} can resolve to a self-hosted runner`;
  const literals = [...expr.matchAll(/'([^']*)'/g)].map((x) => x[1]);
  if (!literals.length || /\b(vars|inputs|github|needs|env)\./.test(expr))
    return `runs-on ${s} is not provably GitHub-hosted`;
  return literals.every((l) => HOSTED.test(l)) ? null : `runs-on ${s}`;
}

/** Every violation in the workflows folder, as "<file> job <id>: <why>". */
export function check(dir) {
  const out = [];
  for (const file of readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f))
    .sort()) {
    const wf = parse(readFileSync(join(dir, file), "utf8")) ?? {};
    for (const [id, job] of Object.entries(wf.jobs ?? {})) {
      if (!job || typeof job !== "object") continue;
      if (job.uses) continue; // a reusable workflow call: its own jobs are checked in their file
      const prodCond =
        productionCondition(job.environment) ??
        (file === APPROVAL_WORKFLOW ||
        PROD_SECRET.test(JSON.stringify(job)) ||
        PROD_ONLY_IF.test(String(job.if ?? ""))
          ? "always"
          : null);
      const credential = DEPLOY_CREDENTIAL.exec(JSON.stringify(job))?.[0];
      if (!prodCond && !credential) continue;
      // A deploy credential needs a hosted runner on EVERY path, not only the production branch.
      const why = runsOnProblem(job["runs-on"], job, credential ? "always" : prodCond);
      if (why) out.push(`${file} job ${id}: ${why}${credential ? ` (holds ${credential})` : ""}`);
    }
  }
  return out;
}

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const v = check(join(here, "..", "..", ".github", "workflows"));
  for (const line of v)
    console.error(`::error::production job not on a GitHub-hosted runner (ACA-2115): ${line}`);
  if (v.length) process.exit(1);
  console.log("prod-jobs-hosted: every production job runs on GitHub-hosted runners");
}
