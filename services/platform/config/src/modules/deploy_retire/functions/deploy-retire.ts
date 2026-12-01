import {
  NOT_FOUND,
  TOO_MANY,
  tokenRefusal,
  type RunningBuild,
  type TokenDeps,
} from "../../deploy/functions/deploy-ledger";
import type { RetireApprover } from "./deploy-retire-approvers";
import {
  readPublicKeyLine,
  sameKeyMaterial,
  SIGNATURE_MAX_CHARS,
  verifySshSignature,
  type SshPublicKey,
} from "./deploy-retire-signature";

/*
 * The roll ledger's retire list (ACA-2851 r4, CTO Idris 29 Nov 2026, FIG-88), the pure half: no Encore import.
 * `deploy-guard.ts` wires `POST /internal/deploy/retires`, `deploy-ledger-store.ts` holds the SQL (table
 * `deploy_roll_retires`, config migration 5).
 *
 * Why: the ledger is append-only even for its owner. Once the migration-order guard blocks, one bad record (a forged
 * file list, a writer fault, a row a later reader cannot parse) would block every deploy for ever. A retire names one
 * record; from then on the guard ignores that record and says so.
 *
 * Threat model (the brief's; the tests verify only against it):
 *   - one person cannot retire a record: a retire names a proposer and a SECOND approver, two different names from
 *     deploy-retire-approvers.ts with two different keys, and carries both people's SSH signatures over its exact text
 *     (deploy-retire-signature.ts). A key is its CANONICAL KEY MATERIAL (the 32 Ed25519 bytes with the sign bit, the
 *     top bit of byte 31, cleared), never its type prefix, sign bit, application, comment or name (r5, r7): whoever
 *     holds one private key can sign as `ssh-ed25519` and as `sk-ssh-ed25519@openssh.com` alike, and as A and as -A
 *     (scalars a and -a). Self-approval (one name twice) is refused before any signature is read; one canonical key
 *     material listed under two names (under either type, with either sign bit) is refused with the whole list when it
 *     loads; a retire whose two keys are one canonical key material is refused again before any signature is checked;
 *     and the table refuses the same name, key fingerprint or canonical key material twice (migration 5). Only
 *     `ssh-ed25519` and `sk-ssh-ed25519@openssh.com` keys are accepted: an ECDSA, sk-ECDSA, RSA, DSA, certificate or
 *     unknown key type makes the whole list unusable, so it signs nothing (r7), and so does an Ed25519 key outside the
 *     prime-order subgroup (A + T, T of small order: A's own scalar signs for it, r7). Signatures are still verified
 *     under the exact listed key: the canonical material is for comparing identities only;
 *   - the approver identity is really checked: each signature must verify under THAT name's listed key, in the retire
 *     namespace, over exactly this retire (environment, record id, record digest, reason, both names, issue time);
 *   - a retire never makes an UNAPPLIED file pass: the guard uses nothing a retired record says, and no range recorded
 *     before it proves a file ran any more (its refusals stay; packages/academorix/cli/src/core/scripts/check/migration-order-lib.mjs `ledgerView`). So
 *     every file the guard counts as applied afterwards is one git history alone (round 2) counts as applied, or one a
 *     remaining, git-confirmed record later than the retire had already proved (packages/academorix/cli/__tests__/ci/migration-retire.test.mjs
 *     proves this over generated ledgers, and that no earlier refusal is lost);
 *   - append-only: no route changes or removes a retire or a record, and the table refuses UPDATE, DELETE and TRUNCATE
 *     for everyone, its owner included; one retire per record (a replay appends nothing);
 *   - the same DeployGuardToken as the ledger, compared in constant time: unset (or shorter than 32), missing, repeated or
 *     wrong answers the identical 404 before the body is read and before any database is read or written; a per-address
 *     limit answers 429 before the token is compared;
 *   - no token is in an answer or an audit line; the audit names the two people only once both signatures verified.
 */

export const RETIRE_PATH = "/internal/deploy/retires";
export const RETIRE_EVENT = "deploy.retires.record";
/** The first line of a retire's text: a signature over another kind of text never verifies as a retire. */
export const RETIRE_HEADER = "academorix deploy ledger retire v1";
/** The largest request body read (two signatures and a reason). */
export const RETIRE_MAX_BODY_BYTES = 16_384;
export const RETIRE_REASON_MIN = 10;
export const RETIRE_REASON_MAX = 500;
/** How long a signed retire may wait for its POST (two people in two time zones), and the clock skew allowed. */
export const RETIRE_MAX_AGE_MS = 72 * 3_600_000;
export const RETIRE_MAX_SKEW_MS = 5 * 60_000;

const ENV_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const SHA256 = /^[0-9a-f]{64}$/;
export const PERSON = /^[a-z][a-z0-9-]{1,31}$/;
/** One line of printable ASCII: nothing can hide a second line or a look-alike character in a signed text. */
const REASON = /^[\x20-\x7e]+$/;
const ISSUED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** What both people sign. */
export interface RetireText {
  env: string;
  record: number;
  recordDigest: string;
  reason: string;
  proposer: string;
  approver: string;
  issued: string;
}

export interface RetireSubmission extends RetireText {
  proposerSignature: string;
  approverSignature: string;
}

/**
 * The exact text both people sign, one `key: value` per line and a final newline (packages/academorix/cli/src/core/scripts/check/migration-retire.mjs
 * `retireText` writes the same; both test suites pin one vector).
 */
export function retireText(t: RetireText): string {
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

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function hasExactKeys(v: Record<string, unknown>, keys: readonly string[]): boolean {
  const have = Object.keys(v).sort();
  const want = [...keys].sort();
  return have.length === want.length && have.every((k, i) => k === want[i]);
}

/** A UTC second as `YYYY-MM-DDTHH:MM:SSZ` that names a real instant, or null. */
export function issuedAt(text: string): number | null {
  if (!ISSUED.test(text)) return null;
  const t = Date.parse(text);
  if (!Number.isFinite(t) || `${new Date(t).toISOString().slice(0, 19)}Z` !== text) return null;
  return t;
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; why: string };

function person(v: unknown, role: string): Parsed<{ name: string; signature: string }> {
  if (!isObject(v) || !hasExactKeys(v, ["name", "signature"]))
    return { ok: false, why: `${role} is not exactly { name, signature }` };
  const { name, signature } = v;
  if (typeof name !== "string" || !PERSON.test(name))
    return { ok: false, why: `${role}.name is not a handle (2-32: a-z, 0-9, -)` };
  if (
    typeof signature !== "string" ||
    signature.length === 0 ||
    signature.length > SIGNATURE_MAX_CHARS
  )
    return { ok: false, why: `${role}.signature is not an armored SSH signature` };
  return { ok: true, value: { name, signature } };
}

/**
 * The POST body, strictly: exactly `{ env, record, recordDigest, reason, issued, proposer: { name, signature }, approver:
 * { name, signature } }`.
 */
export function parseRetire(body: unknown): Parsed<RetireSubmission> {
  if (
    !isObject(body) ||
    !hasExactKeys(body, [
      "env",
      "record",
      "recordDigest",
      "reason",
      "issued",
      "proposer",
      "approver",
    ])
  )
    return {
      ok: false,
      why: "the body is not exactly { env, record, recordDigest, reason, issued, proposer, approver }",
    };
  const { env, record, recordDigest, reason, issued } = body;
  if (typeof env !== "string" || !ENV_NAME.test(env))
    return { ok: false, why: "env is not an environment name" };
  if (typeof record !== "number" || !Number.isSafeInteger(record) || record < 1)
    return { ok: false, why: "record is not a ledger record id" };
  if (typeof recordDigest !== "string" || !SHA256.test(recordDigest))
    return { ok: false, why: "recordDigest is not the record's lower-case SHA-256 digest" };
  if (
    typeof reason !== "string" ||
    !REASON.test(reason) ||
    reason !== reason.trim() ||
    reason.length < RETIRE_REASON_MIN ||
    reason.length > RETIRE_REASON_MAX
  )
    return {
      ok: false,
      why: `reason is not one line of ${RETIRE_REASON_MIN}-${RETIRE_REASON_MAX} printable ASCII characters`,
    };
  if (typeof issued !== "string" || issuedAt(issued) === null)
    return { ok: false, why: "issued is not a UTC time YYYY-MM-DDTHH:MM:SSZ" };
  const p = person(body.proposer, "proposer");
  if (!p.ok) return p;
  const a = person(body.approver, "approver");
  if (!a.ok) return a;
  return {
    ok: true,
    value: {
      env,
      record,
      recordDigest,
      reason,
      issued,
      proposer: p.value.name,
      approver: a.value.name,
      proposerSignature: p.value.signature,
      approverSignature: a.value.signature,
    },
  };
}

/**
 * The approver list → name → key, or why it cannot be used: every name a handle and listed once, every key an accepted
 * SSH public key (`ssh-ed25519` or `sk-ssh-ed25519@openssh.com`; every other type is refused outright, r7), and every
 * CANONICAL key material listed once (one person, one entry): the same 32 key bytes with the sign bit cleared, so A and
 * -A, under another type prefix, another FIDO application, another comment or another name, are the same key (r5, r7).
 * A list with a fault signs nothing at all.
 */
export function approverTable(
  list: readonly RetireApprover[],
): { ok: true; keys: Map<string, SshPublicKey> } | { ok: false; why: string } {
  const keys = new Map<string, SshPublicKey>();
  const seen = new Set<string>();
  for (const entry of list) {
    if (!PERSON.test(entry.name))
      return { ok: false, why: `approver ${JSON.stringify(entry.name)} is not a handle` };
    if (keys.has(entry.name)) return { ok: false, why: `approver ${entry.name} is listed twice` };
    const read = readPublicKeyLine(entry.key);
    if (!read.ok)
      return {
        ok: false,
        why: `approver ${entry.name} has no accepted SSH public key: ${read.why}`,
      };
    const key = read.key;
    // The canonical material (sign bit cleared): A and -A, under either type, are one key.
    if (seen.has(key.material))
      return {
        ok: false,
        why: `approver ${entry.name}'s key material is listed under another name too (one key, whatever its type or sign bit)`,
      };
    seen.add(key.material);
    keys.set(entry.name, key);
  }
  return { ok: true, keys };
}

// ---- the endpoint -----------------------------------------------------------------------------------------------------

export type RetireRefusal =
  | "unset"
  | "missing"
  | "mismatch"
  | "rate_limited"
  | "too_large"
  | "invalid"
  | "wrong_env"
  | "expired"
  | "self_approval"
  | "approvers_invalid"
  | "unknown_person"
  | "bad_signature"
  | "no_record";

export interface RetireAuditLine {
  audit: typeof RETIRE_EVENT;
  outcome: "retired" | "duplicate" | "refused";
  reason: RetireRefusal | null;
  /** The retire's id (retired / duplicate). */
  id: number | null;
  /** The ledger record named, once the body parsed. */
  record: number | null;
  /** The two people: only once both signatures verified (never an unproven name). */
  proposer: string | null;
  approver: string | null;
  revision: string;
}

/**
 * What the store appends: the retire, both people's key fingerprints (as `ssh-keygen -l` prints them), their canonical
 * key materials (sign bit cleared: the identity the table compares) and their signatures (re-verifiable later).
 */
export interface NewRetire {
  env: string;
  record: number;
  recordDigest: string;
  reason: string;
  issued: string;
  proposer: string;
  approver: string;
  proposerKey: string;
  approverKey: string;
  proposerKeyMaterial: string;
  approverKeyMaterial: string;
  proposerSignature: string;
  approverSignature: string;
}

export type RetireAppend =
  | { kind: "inserted"; id: number }
  | { kind: "duplicate"; id: number }
  | { kind: "no_record" };

export interface RetiredBody {
  retired: boolean;
  id: number;
  record: number;
}

type ErrorBody<C extends string> = { code: C; message: string };

export type RetireAnswer =
  | { status: 200; body: RetiredBody }
  | { status: 400; body: ErrorBody<"invalid_argument"> }
  | { status: 403; body: ErrorBody<"permission_denied"> }
  | { status: 404; body: { code: "not_found"; message: "not found" } }
  | { status: 409; body: ErrorBody<"failed_precondition"> }
  | { status: 413; body: ErrorBody<"invalid_argument"> }
  | { status: 429; body: { code: "resource_exhausted"; message: "too many requests" } };

export interface RetireDeps extends TokenDeps {
  /** The request body, read only after the token matched. */
  readBody: () => Promise<
    { ok: true; text: string } | { ok: false; reason: "too_large" | "unreadable" }
  >;
  running: RunningBuild;
  now: () => number;
  /** The approver list of this release (deploy-retire-approvers.ts). */
  approvers: readonly RetireApprover[];
  /** Appends the retire when this environment holds the record with that digest; one retire per record. */
  append: (r: NewRetire) => Promise<RetireAppend>;
  audit: (line: RetireAuditLine) => void;
}

const denied = (message: string): RetireAnswer => ({
  status: 403,
  body: { code: "permission_denied", message },
});

/**
 * POST: append one retire. Order: the token (404 / 429, nothing read); the body (413 / 400); this environment (409); the
 * issue time (400); two different people (403, before any signature is read); both on this release's list with two
 * different canonical key materials (403); both signatures over this exact retire (403); then the store appends it
 * only when this environment holds the record with that digest (409 otherwise). A second retire of the same record
 * appends nothing and answers the first one's id (`retired: false`). Every call writes exactly one audit line, never a
 * token.
 */
export async function serveRecordRetire(d: RetireDeps): Promise<RetireAnswer> {
  let record: number | null = null;
  const refuse = (reason: RetireRefusal, answer: RetireAnswer): RetireAnswer => {
    d.audit({
      audit: RETIRE_EVENT,
      outcome: "refused",
      reason,
      id: null,
      record,
      proposer: null,
      approver: null,
      revision: d.running.revision,
    });
    return answer;
  };
  const refused = await tokenRefusal(d);
  if (refused !== null) return refuse(refused, refused === "rate_limited" ? TOO_MANY : NOT_FOUND);
  const body = await d.readBody();
  if (!body.ok)
    return body.reason === "too_large"
      ? refuse("too_large", {
          status: 413,
          body: { code: "invalid_argument", message: "the body is too large" },
        })
      : refuse("invalid", {
          status: 400,
          body: { code: "invalid_argument", message: "the body could not be read" },
        });
  let json: unknown;
  try {
    json = JSON.parse(body.text);
  } catch {
    return refuse("invalid", {
      status: 400,
      body: { code: "invalid_argument", message: "the body is not JSON" },
    });
  }
  const parsed = parseRetire(json);
  if (!parsed.ok)
    return refuse("invalid", {
      status: 400,
      body: { code: "invalid_argument", message: parsed.why },
    });
  const s = parsed.value;
  record = s.record;
  if (s.env !== d.running.env)
    return refuse("wrong_env", {
      status: 409,
      body: {
        code: "failed_precondition",
        message: `this is environment ${d.running.env}, not ${s.env}`,
      },
    });
  const at = issuedAt(s.issued) ?? Number.NaN;
  const now = d.now();
  if (!(at <= now + RETIRE_MAX_SKEW_MS && at >= now - RETIRE_MAX_AGE_MS))
    return refuse("expired", {
      status: 400,
      body: {
        code: "invalid_argument",
        message: "issued is more than 72 hours old or in the future: sign a fresh retire",
      },
    });
  if (s.proposer === s.approver)
    return refuse("self_approval", denied("self-approval: the approver must be a second person"));
  const table = approverTable(d.approvers);
  if (!table.ok)
    return refuse("approvers_invalid", denied(`the approver list cannot be used: ${table.why}`));
  const proposerKey = table.keys.get(s.proposer);
  const approverKey = table.keys.get(s.approver);
  if (proposerKey === undefined || approverKey === undefined)
    return refuse(
      "unknown_person",
      denied("the proposer and the approver must both be on the approver list"),
    );
  // The list refuses one canonical key material twice when it loads; this is the same rule again for the two keys of
  // THIS retire (A and -A, under either type, are one key).
  if (sameKeyMaterial(proposerKey, approverKey))
    return refuse(
      "self_approval",
      denied("self-approval: the approver must sign with a second key"),
    );
  const text = retireText(s);
  if (!verifySshSignature(text, s.proposerSignature, proposerKey))
    return refuse(
      "bad_signature",
      denied("the proposer's signature does not verify for this retire"),
    );
  if (!verifySshSignature(text, s.approverSignature, approverKey))
    return refuse(
      "bad_signature",
      denied("the approver's signature does not verify for this retire"),
    );
  const out = await d.append({
    env: s.env,
    record: s.record,
    recordDigest: s.recordDigest,
    reason: s.reason,
    issued: s.issued,
    proposer: s.proposer,
    approver: s.approver,
    proposerKey: proposerKey.fingerprint,
    approverKey: approverKey.fingerprint,
    proposerKeyMaterial: proposerKey.material,
    approverKeyMaterial: approverKey.material,
    proposerSignature: s.proposerSignature,
    approverSignature: s.approverSignature,
  });
  if (out.kind === "no_record")
    return refuse("no_record", {
      status: 409,
      body: {
        code: "failed_precondition",
        message: `environment ${s.env} holds no ledger record #${s.record} with digest ${s.recordDigest.slice(0, 12)}…`,
      },
    });
  d.audit({
    audit: RETIRE_EVENT,
    outcome: out.kind === "inserted" ? "retired" : "duplicate",
    reason: null,
    id: out.id,
    record: s.record,
    proposer: s.proposer,
    approver: s.approver,
    revision: d.running.revision,
  });
  return { status: 200, body: { retired: out.kind === "inserted", id: out.id, record: s.record } };
}
