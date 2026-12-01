#!/usr/bin/env node
// Roll ledger writer (ACA-2851 r3, CTO Idris 29 Nov 2026, FIG-88): run by every deploy path right AFTER Encore reported
// the roll succeeded (backend.yml deploy job, packages/academorix/cli/src/core/scripts/box/academorix-deploy, packages/academorix/cli/src/core/scripts/deploy/deploy-backend.sh). It appends
// ONE record to the environment's roll ledger, which the deploy-time migration-order guard (migration-deploy-guard.mjs)
// reads back as each database's applied set:
//
//   node packages/academorix/cli/src/core/scripts/check/migration-roll-ledger.mjs --env <encore env> --release <full sha> --writer ci|box|hand \
//     [--app academorix-xt52] [--git-dir <dir>] [--wait-seconds 300]
//
// What it does:
//   1. reads the release from git (rev-parse, ls-tree, grep, cat-file only): every database it declares and that
//      database's up migration files, each with the SHA-256 of its contents;
//   2. waits until the environment's /health reports the release as its revision (a roll that did not finish never
//      serves its commit, so it is never recorded);
//   3. POSTs { env, sha, writer, databases } to <base>/internal/deploy/rolls with DEPLOY_GUARD_TOKEN (from the
//      environment only; never an argument, never printed) in X-Deploy-Guard-Token. The server checks that it is that
//      environment, that it serves exactly that commit, and keeps one record per Encore deploy; it adds the applied
//      version it reads from every database itself. A 409 (an instance of the old build answered) is retried;
//   4. compares the digest the server answers with its own: equal means recorded (or recorded before, by this or an
//      earlier run for the same deploy). A different digest means a record for this deploy already exists with OTHER
//      content: exit 1 and say so loudly (the guard then proves nothing from that record unless git confirms it).
// <base> is DEPLOY_GUARD_BASE_URL (an https origin) or https://<env>-<app>.encr.app, as for the guard.
//
// It never fails a roll: the callers run it after the roll and treat a non-zero exit as a warning (the roll stands; a
// missing record leaves a gap the guard judges from git history). It can be run again by hand while the same deploy
// serves. Exit: 0 recorded, 1 not recorded (reason printed), 2 a wrong command line.
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  DEFAULT_APP,
  LEDGER_PATH,
  TOKEN_HEADER,
  baseUrlOf,
  fetchRevision,
  scrub,
} from "./migration-deploy-guard.mjs";
import {
  makeBlobHasher,
  makeGit,
  resolveCommit,
  revLedgerDatabases,
  rollDigest,
  treeDigest,
} from "./migration-order-lib.mjs";

export const WRITERS = ["ci", "box", "hand"];
const ENV_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const SHA = /^[0-9a-f]{40}$/;
/** Tries of the POST while the environment still answers from the old build (409), and the pause between them. */
export const POST_TRIES = 6;
export const PAUSE_MS = 10_000;

/**
 * The record of `release`: every database it declares with its up files and their SHA-256, as the server takes it,
 * plus each database's tree digest and the record's content digest (the server answers the same when it stored it).
 */
export function recordOf(git, envName, release, writer) {
  const { databases, problems } = revLedgerDatabases(git, release);
  if (problems.length) throw new Error(problems.join("; "));
  if (databases.length === 0) throw new Error("the release declares no database");
  const hashes = makeBlobHasher(git)(databases.flatMap((d) => d.files.map((f) => f.blob)));
  const out = databases.map((d) => ({
    name: d.name,
    files: d.files.map((f) => {
      const sha256 = hashes.get(f.blob);
      if (!sha256) throw new Error(`${d.name}: ${f.file} could not be hashed`);
      return { file: f.file, sha256 };
    }),
  }));
  const digest = rollDigest(
    envName,
    release,
    writer,
    out.map((d) => ({ name: d.name, tree: treeDigest(d.files) })),
  );
  return { body: { env: envName, sha: release, writer, databases: out }, digest };
}

/**
 * The writer. Returns `{ code, lines }`.
 * @param {string[]} argv
 * @param {object} [deps] injectable for tests: env, fetch, git, sleep
 */
export async function main(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const lines = [];
  const say = (l) => lines.push(`migration-roll-ledger: ${l}`);
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        env: { type: "string" },
        release: { type: "string" },
        writer: { type: "string" },
        app: { type: "string", default: DEFAULT_APP },
        "git-dir": { type: "string" },
        "wait-seconds": { type: "string", default: "300" },
      },
    }));
  } catch (e) {
    say(e instanceof Error ? e.message : String(e));
    return { code: 2, lines };
  }
  const envName = values.env ?? "";
  const release = values.release ?? "";
  const writer = values.writer ?? "";
  const app = values.app ?? DEFAULT_APP;
  const waitSeconds = Number(values["wait-seconds"]);
  if (!ENV_NAME.test(envName)) {
    say(`--env must be an Encore environment name (got '${envName}')`);
    return { code: 2, lines };
  }
  if (!SHA.test(release)) {
    say(`--release must be a full 40-hex commit sha (got '${release}')`);
    return { code: 2, lines };
  }
  if (!WRITERS.includes(writer)) {
    say(`--writer must be one of ${WRITERS.join(", ")} (got '${writer}')`);
    return { code: 2, lines };
  }
  if (!ENV_NAME.test(app)) {
    say(`--app must be an Encore app id (got '${app}')`);
    return { code: 2, lines };
  }
  if (!Number.isSafeInteger(waitSeconds) || waitSeconds < 0 || waitSeconds > 3600) {
    say(`--wait-seconds must be 0 to 3600 (got '${values["wait-seconds"]}')`);
    return { code: 2, lines };
  }
  const token = (env.DEPLOY_GUARD_TOKEN ?? "").trim();
  const actions = env.GITHUB_ACTIONS === "true";
  const fail = (why) => {
    const text = `NOT RECORDED: ${scrub(why, [token])}. The roll of ${release.slice(0, 10)} to ${envName} stands; the ledger has a gap here that the migration guard judges from git history. Run this again while ${release.slice(0, 10)} serves to close it.`;
    say(text);
    if (actions) lines.push(`::warning title=Migration roll ledger::${text.replace(/%/g, "%25")}`);
    return { code: 1, lines };
  };
  const git = deps.git ?? makeGit({ gitDir: values["git-dir"] });
  if (resolveCommit(git, release) !== release) return fail("git does not have the release commit");
  let base;
  try {
    base = baseUrlOf(envName, app, env.DEPLOY_GUARD_BASE_URL);
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
  if (token === "") return fail("no DEPLOY_GUARD_TOKEN in the deploy environment");
  let record;
  try {
    record = recordOf(git, envName, release, writer);
  } catch (e) {
    return fail(
      `cannot read the release's migrations: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  const fileCount = record.body.databases.reduce((n, d) => n + d.files.length, 0);

  // Wait until the environment serves the release: only a finished roll is recorded.
  const healthUrl = `${base}/health`;
  const deadline = Date.now() + waitSeconds * 1000;
  let serving = "";
  for (;;) {
    try {
      serving = await fetchRevision(healthUrl, fetchImpl);
    } catch {
      serving = "";
    }
    if (serving === release || Date.now() >= deadline) break;
    await sleep(PAUSE_MS);
  }
  if (serving !== release)
    return fail(
      `${healthUrl} does not report ${release.slice(0, 10)} as its revision (it reports ${serving ? serving.slice(0, 10) : "nothing readable"}); only a roll that serves is recorded`,
    );

  const url = `${base}${LEDGER_PATH}`;
  for (let attempt = 1; attempt <= POST_TRIES; attempt++) {
    let failure = "";
    const res = await fetchImpl(url, {
      method: "POST",
      redirect: "error",
      headers: {
        [TOKEN_HEADER]: token,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(record.body),
      signal: AbortSignal.timeout(60_000),
    }).catch((e) => {
      failure = e instanceof Error ? e.message : String(e);
      return null;
    });
    if (res === null) return fail(`the request failed (${failure || "no answer"})`);
    if (res.status === 409 && attempt < POST_TRIES) {
      say(
        `the environment still answers from another build (409); try ${attempt + 1} of ${POST_TRIES} in ${PAUSE_MS / 1000} s`,
      );
      await sleep(PAUSE_MS);
      continue;
    }
    if (res.status === 404)
      return fail(
        `${url} answered 404: DeployGuardToken is unset on that environment, DEPLOY_GUARD_TOKEN does not match it, or the build has no ledger route`,
      );
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (res.status !== 200) {
      const message =
        body && typeof body === "object" && typeof body.message === "string" ? body.message : "";
      return fail(`${url} answered HTTP ${res.status}${message ? `: ${message}` : ""}`);
    }
    if (
      !body ||
      typeof body !== "object" ||
      typeof body.recorded !== "boolean" ||
      !Number.isSafeInteger(body.id) ||
      typeof body.digest !== "string"
    )
      return fail(`${url} did not answer { recorded, id, digest }`);
    if (body.digest !== record.digest)
      return fail(
        `a record for this deploy already exists (#${body.id}) with OTHER content (digest ${body.digest.slice(0, 12)}, this release ${record.digest.slice(0, 12)}): something other than this deploy path wrote it; investigate before trusting the ledger`,
      );
    say(
      `${body.recorded ? "RECORDED" : "ALREADY RECORDED"} ledger #${body.id} for ${envName}: ${release.slice(0, 10)}, ${record.body.databases.length} databases, ${fileCount} migration files (digest ${record.digest.slice(0, 12)}, writer ${writer})`,
    );
    return { code: 0, lines };
  }
  return fail(`the environment kept answering from another build (409 ${POST_TRIES} times)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = await main(process.argv.slice(2));
  for (const l of r.lines) (r.code ? console.error : console.log)(l);
  process.exit(r.code);
}
