#!/usr/bin/env node
/*
 * ACA-2115 part 1b: a job that can reach production never runs on one of our own CI boxes.
 *
 * Root on a self-hosted box is effectively reachable from any pull request (the docker group, and
 * passwordless sudo where it still exists), so production secrets and production deploys run only
 * on GitHub-hosted runners (ubuntu-*, macos-*, windows-*), which are fresh for every job.
 *
 * A job "can reach production" when its `environment` can resolve to a production environment
 * (any name containing "production", in any case, or a name built from an input, a variable or any
 * other expression whose value isn't a literal, ACA-2148), when it references a production-only
 * secret (secrets.*PROD*), when its `if` runs it only for production (inputs.env == 'prod', either
 * way round), or when it is a job of the shared approval workflow (approve-production.yml).
 *
 * A job that HOLDS A CREDENTIAL must be GitHub-hosted on every path, whatever its environment:
 * staging and production share these credentials' reach. It holds one when the job, or the
 * workflow-level `env:` every job inherits (ACA-2148), references
 *   - a deploy credential: ENCORE_CLIENT_ID / ENCORE_CLIENT_SECRET, CLOUDFLARE_API_TOKEN, EXPO_TOKEN,
 *     any SANITY_*TOKEN, any AWS key or deploy role (role-to-assume, configure-aws-credentials), or
 *     Google Cloud credentials (google-github-actions/auth, workload_identity_provider,
 *     workloadIdentityPools, credentials_json; ACA-2103), in any case or quoting;
 *   - secrets it can't name: `secrets['X']` is read as secrets.X; `toJSON(secrets)`, `secrets[<expr>]`
 *     or `secrets: inherit` hand over every secret;
 *   - OIDC (ACA-2148): `id-token: write` (job or workflow permissions, or `write-all`; a workflow with
 *     no permissions block at all counts too), the vault-secrets action, another vault/OIDC login
 *     action, or a raw ACTIONS_ID_TOKEN_REQUEST_* call;
 *   - any of the above inside a local composite action it uses (.github/actions/<name>/action.yml,
 *     followed through nested local actions);
 *   - or it is a job of a local reusable workflow whose caller hands it one (secrets, inherit or
 *     id-token: write).
 * A job that calls an EXTERNAL reusable workflow (owner/repo/.github/workflows/x.yml@ref) is always
 * refused: its jobs can't be read here, and one can set `environment: production` (and so get this
 * repository's production environment secrets without being handed any) on a box runner.
 *
 * Its `runs-on` must then be GitHub-hosted on every path:
 *   - a literal hosted label;
 *   - `${{ matrix.<key> }}` whose matrix values are all hosted labels;
 *   - or `${{ <cond> && '<hosted>' || <anything> }}` where the job's environment is written
 *     `${{ <cond> && '<…production…>' || … }}` with the SAME condition (a comparison may be written
 *     either way round): the production branch of the environment and the hosted branch of the runner
 *     are one and the same. This only covers a production environment, never a held credential.
 * Anything naming a self-hosted label (academorix-ci, self-hosted, acx-deploy) or a runner variable
 * (vars.CI_RUNNER, vars.CI_TEST_RUNNER, vars.APPROVAL_RUNNER, vars.RUN_JOBS_RUNNER) on such a path fails.
 *
 * The deploy runner line (CI trim t5c, FIG-88; CTO security ruling, 1 Dec 2026): a deploy job may say
 * `runs-on: ${{ needs.box-gate.outputs.deploy-runner }}` (needing its box-gate job directly). That
 * resolves to the ONE line `deploy-runner:` in box-gate.yml (deploy-runner.script.mjs). It passes when
 * the line is GitHub-hosted (today), or when it is `acx-deploy` AND the job binds a GitHub Environment:
 * that runner is dedicated to deploys (its own service user on box 2, no sudo, `--ephemeral`: one job
 * per registration, the workspace wiped, `--no-default-labels`), so no pull request or test job ever
 * shares it, and its secrets come only from the Environment the job is bound to. Any other value fails.
 * `check(dir, actionsDir, { deployRunner })` simulates a state of the line.
 *
 * One exception, by name (SELF_HOSTED_OIDC): ci.yml `verify` keeps `id-token: write` on the box runner
 * because a push trades that token, audience `turbo-cache` only, for a Turbo cache write token. Only
 * the exact request `$ACTIONS_ID_TOKEN_REQUEST_URL&audience=turbo-cache` (with its bearer header and
 * the `${ACTIONS_ID_TOKEN_REQUEST_URL:-}` presence probe) is excused. Any other token request (no
 * audience, a variable one, another one, getIDToken) or any other credential in it still fails.
 * The AWS roles trust only their own workflow file (job_workflow_ref; ACA-2148 pins
 * academorix-infra-plan). The GCP tf-plan account does NOT yet: infra/gcp-bootstrap.sh binds it to
 * attribute.repository (any workflow, any ref), so verify's token could also reach that read-only
 * account until ACA-2440 pins the WIF pool to job_workflow_ref (an owner-run bootstrap step).
 *
 * Usage: node packages/academorix/cli/bin/academorix.mjs ci prod-jobs-hosted   (exit 1 and one line per violation)
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { DEPLOY_LABEL, readDeployRunner, takesLine } from "./deploy-runner.script.mjs";

export const HOSTED = /^(ubuntu|macos|windows)-[A-Za-z0-9.-]+$/;
const SELF =
  /academorix-ci|self-hosted|acx-deploy|vars\.(CI_RUNNER|CI_TEST_RUNNER|APPROVAL_RUNNER|RUN_JOBS_RUNNER)\b/;
const PROD_SECRET = /secrets\.[A-Z0-9_]*PROD[A-Z0-9_]*/i;
/** Deploy credentials: their holder can deploy, so they never sit on our own boxes (ACA-2115, ACA-2148). */
export const DEPLOY_CREDENTIAL = new RegExp(
  [
    String.raw`secrets\.(ENCORE_CLIENT_ID|ENCORE_CLIENT_SECRET|CLOUDFLARE_API_TOKEN|EXPO_TOKEN|SANITY_[A-Z0-9_]*TOKEN|[A-Z0-9_]*AWS[A-Z0-9_]*)\b`,
    "role-to-assume",
    String.raw`aws-actions/configure-aws-credentials\b`,
    "workload_identity_provider",
    "workloadIdentityPools",
    "credentials_json",
    String.raw`google-github-actions/auth\b`,
  ].join("|"),
  "i",
);
/** OIDC logins and vault reads: a token minted for this job (ACA-2148). */
export const OIDC_CREDENTIAL =
  /\.github\/actions\/vault-secrets\b|infisical\/secrets-action\b|hashicorp\/vault-action\b|azure\/login\b|ACTIONS_ID_TOKEN_REQUEST_(URL|TOKEN)\b|getIDToken\s*\(/i;
const OIDC_URL = /ACTIONS_ID_TOKEN_REQUEST_URL\b/i;
/** The `${ACTIONS_ID_TOKEN_REQUEST_URL:-}` presence probe (it requests nothing). */
const OIDC_PROBE = /\$\{ACTIONS_ID_TOKEN_REQUEST_URL:-\}/g;
/** The request's bearer header; excused only as often as an excused request appears. */
const OIDC_BEARER = /bearer \$\{?ACTIONS_ID_TOKEN_REQUEST_TOKEN\}?(?!\w)/gi;
/** The one exact token request for `audience` (nothing may follow it in the URL). */
const oidcRequest = (audience) => {
  const aud = audience.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    String.raw`\$\{?ACTIONS_ID_TOKEN_REQUEST_URL\}?&audience=${aud}(?![\w.:%&$/-])`,
    "g",
  );
};
const APPROVAL_WORKFLOW = "approve-production.yml";

/**
 * Jobs that may hold `id-token: write` on a box runner, each for one OIDC audience only. Nothing
 * else they hold is excused.
 */
export const SELF_HOSTED_OIDC = [{ file: "ci.yml", job: "verify", audience: "turbo-cache" }];

const norm = (s) => String(s).replace(/\s+/g, " ").trim();
const inner = (s) => {
  const m = /^\$\{\{([\s\S]*)\}\}$/.exec(String(s).trim());
  return m ? norm(m[1]) : null;
};

/** A condition in one canonical form: whitespace folded, `'lit' == x` read as `x == 'lit'`. */
export function canon(cond) {
  return norm(cond).replace(/('[^']*')\s*(==|!=)\s*([A-Za-z_][\w.-]*)/g, "$3 $2 $1");
}

/** Splits `expr` on a top-level operator (`||` or `&&`), outside parentheses and string literals. */
function splitTop(expr, op) {
  const parts = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === "'") quoted = !quoted;
    else if (quoted) continue;
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (depth === 0 && expr.startsWith(op, i)) {
      parts.push(expr.slice(start, i).trim());
      start = i + op.length;
      i += op.length - 1;
    }
  }
  parts.push(expr.slice(start).trim());
  return parts;
}

/** `( … )` wrapping the whole expression, or null. */
function unwrap(expr) {
  if (!expr.startsWith("(") || !expr.endsWith(")")) return null;
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === "'") quoted = !quoted;
    else if (quoted) continue;
    else if (ch === "(") depth++;
    else if (ch === ")" && --depth === 0 && i < expr.length - 1) return null;
  }
  return expr.slice(1, -1).trim();
}

/**
 * The production condition of an environment expression's VALUE: null (never production),
 * "always" (production, or a value it can't read: an input, a variable, a function), or the one
 * condition under which it is production (`<cond> && '<…production…>' || …`).
 */
function expressionProduction(expr) {
  let found = null; // the condition of the only production branch
  let branches = 0;
  for (const part of splitTop(expr, "||")) {
    const ands = splitTop(part, "&&");
    const value = ands.at(-1);
    const cond = ands.length > 1 ? ands.slice(0, -1).join(" && ") : null;
    const lit = /^'([^']*)'$/.exec(value);
    let r;
    if (lit) r = /production/i.test(lit[1]) ? "always" : null;
    else {
      const sub = unwrap(value);
      r = sub == null ? "always" : expressionProduction(sub);
    }
    if (r == null) continue;
    // Only a literal production branch keeps its own condition; anything else is production always.
    if (!lit || !cond) return "always";
    branches++;
    found = canon(cond);
  }
  if (!branches) return null;
  return branches === 1 ? found : "always";
}

/** The condition that selects production in an environment (name or expression), "always", or null. */
export function productionCondition(env) {
  if (env == null) return null;
  const name = typeof env === "object" ? env.name : env;
  if (name == null) return null;
  const s = String(name);
  if (!s.includes("${{")) return /production/i.test(s) ? "always" : null;
  const expr = inner(s);
  // Text around an expression (`${{ inputs.target }}-deploy`): its value can't be read.
  if (expr == null) return "always";
  return expressionProduction(expr);
}

/** True when an `if:` runs the job only for production (inputs.env == 'prod', either way round). */
export function productionOnlyIf(cond) {
  return /\b(github\.event\.)?inputs\.env == 'prod(uction)?'/.test(canon(cond ?? ""));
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
  if (c && prodCond && prodCond !== "always" && canon(c[1]) === prodCond && HOSTED.test(c[2]))
    return null;
  if (SELF.test(expr)) return `runs-on ${s} can resolve to a self-hosted runner`;
  const literals = [...expr.matchAll(/'([^']*)'/g)].map((x) => x[1]);
  if (!literals.length || /\b(vars|inputs|github|needs|env)\./.test(expr))
    return `runs-on ${s} is not provably GitHub-hosted`;
  return literals.every((l) => HOSTED.test(l)) ? null : `runs-on ${s}`;
}

/**
 * Why a job taking the deploy runner line can't run there, or null: the line is GitHub-hosted, or it is
 * the dedicated ephemeral `acx-deploy` runner and the job binds a GitHub Environment (header, t5c).
 */
export function deployRunnerProblem(line, job) {
  if (line != null && HOSTED.test(String(line))) return null;
  if (line === DEPLOY_LABEL)
    return job.environment ? null : `runs-on ${DEPLOY_LABEL} without a GitHub Environment`;
  return `the deploy runner line in box-gate.yml is ${JSON.stringify(line)}, neither GitHub-hosted nor ${DEPLOY_LABEL}`;
}

/** `secrets['X']` read as `secrets.X`, so a bracket can't hide a credential's name. */
const namedSecrets = (text) => text.replace(/secrets\s*\[\s*'([^']*)'\s*\]/gi, "secrets.$1");

/** An expression that reaches secrets without naming one: toJSON(secrets), secrets[<expr>], … */
function everySecret(text) {
  for (const m of text.matchAll(/\$\{\{([\s\S]*?)\}\}/g)) {
    // Outside string literals, and not a property (`needs.secrets.result`, `steps.secrets.outputs`).
    const code = m[1].replace(/\\[nrt]/g, " ").replace(/'[^']*'/g, "''");
    if (/(?<![\w.-])secrets\b(?!\s*\.\s*[A-Za-z_])/i.test(code)) return true;
  }
  return false;
}

/** True when a permissions value grants `id-token: write`. */
function idTokenWrite(p) {
  if (p === "write-all") return true;
  return p != null && typeof p === "object" && String(p["id-token"]).trim() === "write";
}

/**
 * The local composite actions (by path under .github/actions, nested folders too) and the
 * credential each one holds, or null.
 */
export function loadActions(actionsDir) {
  const raw = {};
  const walk = (rel) => {
    const dir = rel ? join(actionsDir, rel) : actionsDir;
    for (const f of ["action.yml", "action.yaml"]) {
      const p = join(dir, f);
      if (rel && existsSync(p)) {
        // Only what the action RUNS: its description may name a credential it doesn't hold.
        raw[rel] = parse(readFileSync(p, "utf8"))?.runs ?? {};
        break;
      }
    }
    for (const e of readdirSync(dir, { withFileTypes: true }))
      if (e.isDirectory() && e.name !== "node_modules") walk(rel ? `${rel}/${e.name}` : e.name);
  };
  if (existsSync(actionsDir)) walk("");
  const memo = {};
  const resolve = (name, seen) => {
    if (name in memo) return memo[name];
    if (!(name in raw) || seen.has(name)) return null;
    seen.add(name);
    const text = namedSecrets(JSON.stringify(raw[name]));
    let held = DEPLOY_CREDENTIAL.exec(text)?.[0] ?? OIDC_CREDENTIAL.exec(text)?.[0] ?? null;
    if (!held)
      for (const u of localActions(raw[name])) {
        const via = resolve(u, seen);
        if (via) {
          held = `${via} via ./.github/actions/${u}`;
          break;
        }
      }
    memo[name] = held;
    return held;
  };
  return Object.fromEntries(Object.keys(raw).map((n) => [n, resolve(n, new Set())]));
}

/** The local actions (`./.github/actions/<path>`) a job or composite uses, by path. */
function localActions(node) {
  return [...JSON.stringify(node).matchAll(/"uses":"\.\/\.github\/actions\/([^"@]+?)\/?"/g)].map(
    (m) => m[1],
  );
}

/**
 * The credential a job holds (see the header), or null. `oidcAudience` excuses this job's own
 * `id-token: write` and its exact token requests for that audience, when it makes no other request.
 */
export function heldCredential(wf, job, actions = {}, oidcAudience = null) {
  let text = namedSecrets(JSON.stringify({ env: wf.env ?? null, job }));
  let excuseToken = false;
  if (oidcAudience) {
    const requests = text.match(oidcRequest(oidcAudience))?.length ?? 0;
    const rest = text.replace(oidcRequest(oidcAudience), "").replace(OIDC_PROBE, "");
    const bearers = rest.match(OIDC_BEARER)?.length ?? 0;
    const left = rest.replace(OIDC_BEARER, "");
    // Any request left (no audience, `$AUD`, another audience) keeps the whole job unexcused.
    if (requests > 0 && bearers <= requests && !OIDC_URL.test(left)) {
      excuseToken = true;
      text = left;
    }
  }
  const named = DEPLOY_CREDENTIAL.exec(text)?.[0] ?? OIDC_CREDENTIAL.exec(text)?.[0];
  if (named) return named;
  if (job.secrets === "inherit") return "secrets: inherit";
  if (everySecret(text)) return "every secret (an expression over secrets)";
  const perms = "permissions" in job ? job.permissions : wf.permissions;
  if (perms === undefined) return "id-token (no permissions block: the default token)";
  if (!excuseToken && idTokenWrite(perms)) return "id-token: write";
  for (const name of localActions(job))
    if (actions[name]) return `${actions[name]} via ./.github/actions/${name}`;
  return null;
}

const LOCAL_WORKFLOW = /^\.\/\.github\/workflows\/([^/@]+\.ya?ml)$/;

/**
 * Every violation in the workflows folder, as "<file> job <id>: <why>". `deployRunner` simulates the
 * deploy runner line's value (default: what box-gate.yml says).
 */
export function check(dir, actionsDir = join(dir, "..", "actions"), { deployRunner } = {}) {
  const out = [];
  const actions = loadActions(actionsDir);
  const workflows = readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f))
    .sort()
    .map((file) => [file, parse(readFileSync(join(dir, file), "utf8")) ?? {}]);
  const jobs = (wf) =>
    Object.entries(wf.jobs ?? {}).filter(([, job]) => job && typeof job === "object");
  const line = deployRunner ?? readDeployRunner(workflows).value;

  // Reusable workflow calls: what a caller hands a local workflow's jobs; every external call refused.
  const handed = {};
  for (const [file, wf] of workflows)
    for (const [id, job] of jobs(wf)) {
      if (typeof job.uses !== "string") continue;
      const held = heldCredential(wf, job, actions);
      const local = LOCAL_WORKFLOW.exec(job.uses.trim());
      if (local) {
        if (held) handed[local[1]] ??= `${held} handed over by ${file} job ${id}`;
        continue;
      }
      out.push(
        `${file} job ${id}: calls the external reusable workflow ${job.uses}, whose runners and environment can't be checked here${held ? ` (holds ${held})` : ""}`,
      );
    }

  for (const [file, wf] of workflows)
    for (const [id, job] of jobs(wf)) {
      if (job.uses) continue; // a reusable workflow call: handled above
      const text = namedSecrets(JSON.stringify({ env: wf.env ?? null, job }));
      const prodCond =
        productionCondition(job.environment) ??
        (file === APPROVAL_WORKFLOW || PROD_SECRET.test(text) || productionOnlyIf(job.if)
          ? "always"
          : null);
      const audience = SELF_HOSTED_OIDC.find((e) => e.file === file && e.job === id)?.audience;
      const credential = heldCredential(wf, job, actions, audience) ?? handed[file] ?? null;
      if (!prodCond && !credential) continue;
      // A credential needs a hosted runner on EVERY path, not only the production branch.
      const why = takesLine(wf, job)
        ? deployRunnerProblem(line, job)
        : runsOnProblem(job["runs-on"], job, credential ? "always" : prodCond);
      if (why) out.push(`${file} job ${id}: ${why}${credential ? ` (holds ${credential})` : ""}`);
    }
  return out;
}

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const v = check(join(here, "..", "..", "..", "..", "..", "..", "..", ".github", "workflows"));
  for (const line of v)
    console.error(`::error::production job not on a GitHub-hosted runner (ACA-2115): ${line}`);
  if (v.length) process.exit(1);
  console.log("prod-jobs-hosted: every production job runs on GitHub-hosted runners");
}
