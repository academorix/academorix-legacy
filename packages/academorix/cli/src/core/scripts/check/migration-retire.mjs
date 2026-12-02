#!/usr/bin/env node
// Retire one roll-ledger record (ACA-2851 r4, CTO Idris 29 Nov 2026, FIG-88; apps/academorix/docs/src/internal/runbooks/ci.md 8a).
//
// The roll ledger (services/platform/config, POST/GET /internal/deploy/rolls) is append-only even for its owner. A bad
// record (a forged file list, a writer fault, a row a later reader cannot parse) is RETIRED: two different people from
// services/platform/config/src/modules/deploy_retire/functions/deploy-retire-approvers.ts each sign the retire's exact text with their own SSH key, and one
// of them submits it. From then on the migration-order guard ignores that record and says so.
//
//   1. find the record:  DEPLOY_GUARD_TOKEN=… node packages/academorix/cli/src/core/scripts/check/migration-retire.mjs show --env <env> --record <id>
//   2. the proposer writes the text:
//        node packages/academorix/cli/src/core/scripts/check/migration-retire.mjs text --env <env> --record <id> --record-digest <sha256> \
//          --reason "<one line, 10-500 printable ASCII>" --proposer <name> --approver <name> > retire.txt
//   3. each person signs that same file with their own key (the approver reads it first):
//        ssh-keygen -Y sign -f ~/.ssh/id_ed25519 -n deploy-retire@academorix.com retire.txt   (→ retire.txt.sig)
//      the proposer renames theirs to proposer.sig, the approver theirs to approver.sig;
//   4. submit: DEPLOY_GUARD_TOKEN=… node packages/academorix/cli/src/core/scripts/check/migration-retire.mjs submit --env <env> --text retire.txt \
//          --proposer-signature proposer.sig --approver-signature approver.sig
//   5. verify: `pnpm academorix check migration-guard --dry-run --env <env> --release <sha>` prints `ledger: record #<id> RETIRED …`.
//
// The token comes from the environment (DEPLOY_GUARD_TOKEN, as for the guard), never an argument, never printed. The
// signatures are public (they prove who signed; they open nothing). The base URL is the guard's: DEPLOY_GUARD_BASE_URL
// (an https origin) or https://<env>-<app>.encr.app. Exit: 0 done, 1 refused or failed, 2 a wrong command line.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  baseUrlOf,
  DEFAULT_APP,
  fetchLedger,
  scrub,
  TOKEN_HEADER,
} from "./migration-deploy-guard.mjs";

export const RETIRE_PATH = "/internal/deploy/retires";
export const RETIRE_NAMESPACE = "deploy-retire@academorix.com";
export const RETIRE_HEADER = "academorix deploy ledger retire v1";
const ENV_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const PERSON = /^[a-z][a-z0-9-]{1,31}$/;
const REASON = /^[\x20-\x7e]{10,500}$/;
const ISSUED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const KEYS = ["env", "record", "record-digest", "reason", "proposer", "approver", "issued"];

/**
 * The exact text both people sign (services/platform/config/src/modules/deploy_retire/functions/deploy-retire.ts `retireText` builds the same; both test
 * suites pin one vector).
 */
export function retireText(t) {
  return [
    RETIRE_HEADER,
    `env: ${t.env}`,
    `record: ${t.record}`,
    `record-digest: ${t.recordDigest}`,
    `reason: ${t.reason}`,
    `proposer: ${t.proposer}`,
    `approver: ${t.approver}`,
    `issued: ${t.issued}`,
    "",
  ].join("\n");
}

/** The fields, checked as the server checks them; throws with the first fault. */
export function checkFields(t) {
  if (!ENV_NAME.test(t.env ?? "")) throw new Error("--env is not an environment name");
  if (!Number.isSafeInteger(t.record) || t.record < 1)
    throw new Error("--record is not a ledger record id");
  if (!SHA256.test(t.recordDigest ?? ""))
    throw new Error("--record-digest is not the record's 64-hex digest");
  if (!REASON.test(t.reason ?? "") || t.reason !== t.reason.trim())
    throw new Error(
      "--reason must be one line of 10-500 printable ASCII characters, no leading or trailing space",
    );
  if (!PERSON.test(t.proposer ?? "") || !PERSON.test(t.approver ?? ""))
    throw new Error(
      "--proposer and --approver are handles from deploy-retire-approvers.ts (a-z, 0-9, -)",
    );
  if (t.proposer === t.approver)
    throw new Error("self-approval: the approver must be a second person");
  const at = Date.parse(t.issued ?? "");
  if (
    !ISSUED.test(t.issued ?? "") ||
    !Number.isFinite(at) ||
    `${new Date(at).toISOString().slice(0, 19)}Z` !== t.issued
  )
    throw new Error("issued is not a UTC time YYYY-MM-DDTHH:MM:SSZ");
  return t;
}

/** A signed text back into its fields, strictly: it must be exactly what `retireText` writes for them. */
export function parseRetireText(text) {
  const lines = text.split("\n");
  if (
    lines.length !== KEYS.length + 2 ||
    lines[0] !== RETIRE_HEADER ||
    lines[lines.length - 1] !== ""
  )
    throw new Error("the text is not a retire written by `migration-retire.mjs text`");
  const v = {};
  KEYS.forEach((k, i) => {
    const line = lines[i + 1] ?? "";
    if (!line.startsWith(`${k}: `)) throw new Error(`line ${i + 2} is not '${k}: …'`);
    v[k] = line.slice(k.length + 2);
  });
  const t = checkFields({
    env: v.env,
    record: /^\d{1,15}$/.test(v.record) ? Number(v.record) : Number.NaN,
    recordDigest: v["record-digest"],
    reason: v.reason,
    proposer: v.proposer,
    approver: v.approver,
    issued: v.issued,
  });
  if (retireText(t) !== text)
    throw new Error("the text is not in its exact form (re-create it with `text`)");
  return t;
}

/** The POST body for a checked text and two armored signatures. */
export function retireBody(t, proposerSignature, approverSignature) {
  for (const [who, sig] of [
    ["proposer", proposerSignature],
    ["approver", approverSignature],
  ])
    if (!/^-----BEGIN SSH SIGNATURE-----\r?\n[\s\S]+\r?\n-----END SSH SIGNATURE-----\s*$/.test(sig))
      throw new Error(`the ${who} signature is not an armored SSH signature (ssh-keygen -Y sign)`);
  if (proposerSignature.trim() === approverSignature.trim())
    throw new Error("the two signatures are the same: each person signs with their own key");
  return {
    env: t.env,
    record: t.record,
    recordDigest: t.recordDigest,
    reason: t.reason,
    issued: t.issued,
    proposer: { name: t.proposer, signature: proposerSignature.trim() },
    approver: { name: t.approver, signature: approverSignature.trim() },
  };
}

/** Now, to the second, as the text writes it. */
function nowIssued(now) {
  return `${new Date(now).toISOString().slice(0, 19)}Z`;
}

/**
 * The tool. Returns `{ code, lines }` (stdout lines; `text` puts exactly the signed text there).
 * @param {string[]} argv
 * @param {object} [deps] injectable for tests: env, fetch, readFile, now
 */
export async function main(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const readFile = deps.readFile ?? ((p) => readFileSync(p, "utf8"));
  const now = deps.now ?? (() => Date.now());
  const lines = [];
  const say = (l) => lines.push(`migration-retire: ${l}`);
  const [command, ...rest] = argv;
  let values;
  try {
    ({ values } = parseArgs({
      args: rest,
      options: {
        env: { type: "string" },
        app: { type: "string", default: DEFAULT_APP },
        record: { type: "string" },
        "record-digest": { type: "string" },
        reason: { type: "string" },
        proposer: { type: "string" },
        approver: { type: "string" },
        issued: { type: "string" },
        text: { type: "string" },
        "proposer-signature": { type: "string" },
        "approver-signature": { type: "string" },
      },
    }));
  } catch (e) {
    say(e instanceof Error ? e.message : String(e));
    return { code: 2, lines };
  }
  const envName = values.env ?? "";
  if (!ENV_NAME.test(envName)) {
    say(`--env must be an Encore environment name (got '${envName}')`);
    return { code: 2, lines };
  }
  if (command === "text") {
    try {
      const t = checkFields({
        env: envName,
        record: /^\d{1,15}$/.test(values.record ?? "") ? Number(values.record) : Number.NaN,
        recordDigest: values["record-digest"],
        reason: values.reason,
        proposer: values.proposer,
        approver: values.approver,
        issued: values.issued ?? nowIssued(now()),
      });
      return { code: 0, lines: [retireText(t).slice(0, -1)] };
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
      return { code: 2, lines };
    }
  }
  if (command !== "show" && command !== "submit") {
    say("usage: migration-retire.mjs text | show | submit (see the header of this file)");
    return { code: 2, lines };
  }
  const token = (env.DEPLOY_GUARD_TOKEN ?? "").trim();
  if (token === "") {
    say("no DEPLOY_GUARD_TOKEN in the environment (Infisical <env>:/ci or <env>:/box/deploy)");
    return { code: 1, lines };
  }
  let base;
  try {
    base = baseUrlOf(envName, values.app ?? DEFAULT_APP, env.DEPLOY_GUARD_BASE_URL);
  } catch (e) {
    say(scrub(e instanceof Error ? e.message : String(e), [token]));
    return { code: 1, lines };
  }
  if (command === "show") {
    const id = /^\d{1,15}$/.test(values.record ?? "") ? Number(values.record) : Number.NaN;
    if (!Number.isSafeInteger(id) || id < 1) {
      say("--record must be a ledger record id");
      return { code: 2, lines };
    }
    let got;
    try {
      got = await fetchLedger(base, envName, token, fetchImpl);
    } catch (e) {
      say(`cannot read the ledger: ${scrub(e instanceof Error ? e.message : String(e), [token])}`);
      return { code: 1, lines };
    }
    if (got.missing) {
      say(`the deployed build of ${envName} has no ledger (404 on /internal/deploy/rolls)`);
      return { code: 1, lines };
    }
    const r = got.records.find((x) => x.id === id);
    const u = got.unreadable.find((x) => x.id === id);
    const x = got.retired.find((y) => y.id === id);
    if (r)
      say(
        `record #${id} of ${envName}: digest ${r.digest}, sha ${r.sha}, writer ${r.writer}, at ${r.at}`,
      );
    else if (u)
      say(
        `record #${id} of ${envName}: UNREADABLE by the deployed build, digest ${u.digest ?? "unknown"}`,
      );
    else if (x)
      say(
        `record #${id} of ${envName}: already RETIRED (retire #${x.retire}, ${x.at}, proposed by ${x.proposer}, approved by ${x.approver})`,
      );
    else {
      say(`${envName} has no ledger record #${id}`);
      return { code: 1, lines };
    }
    return { code: 0, lines };
  }
  // submit
  let body;
  try {
    if (!values.text || !values["proposer-signature"] || !values["approver-signature"])
      throw new Error("submit needs --text, --proposer-signature and --approver-signature");
    const t = parseRetireText(readFile(values.text));
    if (t.env !== envName) throw new Error(`the text is for ${t.env}, not ${envName}`);
    body = retireBody(
      t,
      readFile(values["proposer-signature"]),
      readFile(values["approver-signature"]),
    );
  } catch (e) {
    say(e instanceof Error ? e.message : String(e));
    return { code: 2, lines };
  }
  let failure = "";
  const res = await fetchImpl(`${base}${RETIRE_PATH}`, {
    method: "POST",
    redirect: "error",
    headers: {
      [TOKEN_HEADER]: token,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  }).catch((e) => {
    failure = scrub(e instanceof Error ? e.message : String(e), [token]);
    return null;
  });
  if (res === null) {
    say(`the retire request failed: ${failure}`);
    return { code: 1, lines };
  }
  let answer = null;
  try {
    answer = await res.json();
  } catch {
    answer = null;
  }
  const message = scrub(answer && typeof answer.message === "string" ? answer.message : "", [
    token,
  ]);
  if (
    res.status === 200 &&
    answer &&
    typeof answer.retired === "boolean" &&
    Number.isSafeInteger(answer.id)
  ) {
    say(
      answer.retired
        ? `RETIRED record #${body.record} of ${envName} (retire #${answer.id}, proposed by ${body.proposer.name}, approved by ${body.approver.name}); verify with the guard's dry run`
        : `record #${body.record} of ${envName} was already retired (retire #${answer.id}); nothing appended`,
    );
    return { code: 0, lines };
  }
  if (res.status === 404)
    say(
      `404 from ${base}${RETIRE_PATH}: the token is not this environment's, or the deployed build has no retire route`,
    );
  else say(`REFUSED (HTTP ${res.status}): ${message || "no message"}`);
  return { code: 1, lines };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = await main(process.argv.slice(2));
  for (const l of r.lines) (r.code ? console.error : console.log)(l);
  process.exit(r.code);
}
