import { createHash, randomBytes } from "node:crypto";

import { fromPublicId, toPublicId, uuidv7 } from "@academorix/db";
import { normalizeEmail } from "@academorix/identity";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { caller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { hit, type RateLimitRule } from "../../../../../../platform/service-kit/rate-limit";
import { requireFresh } from "../../../../../../platform/service-kit/step-up";
import { recordAccountChange } from "./account-change";
import { enrolledOf, refuseNonPerson } from "./account-changes-flag";
import {
  accountRefusal,
  isOpenMerge,
  keepEmailOf,
  MERGE_ALIAS_DAYS,
  MERGE_TICKET_MINUTES,
  mergeEligibility,
  mergeStatusNow,
  OPERATOR_SEAT_NOT_CARRIED,
  ownCancelVerdict,
  proofVerdict,
  type KeepEmail,
  type MergeRefusal,
  type MergeStatus,
  type ProofRefusal,
} from "./account-merge-rule";
import {
  MERGE_COLUMNS,
  maskAddress,
  mergeById,
  mergeFactsOf,
  runMerge,
  type MergeRow,
} from "./account-merge-store";
import { idempotencyStore, signupAttempts } from "../../../infra/cache";
import { db } from "../../../database/database";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { sessionIdOf } from "./session-ref";
import { callerName } from "./caller-names";

/*
 * Duplicate accounts, link and merge (ACA-2777): the person's own merge. Rules and threat model in
 * account-merge-rule.ts; the move itself in account-merge-store.ts; the Ops-assisted merge in
 * account-merge-ops.ts.
 *
 *   POST /identity/me/merges                     signed in to A (kept), a fresh step-up: a one-time
 *                                                ticket for 15 minutes (a second ask replaces it)
 *   POST /identity/me/merges/prove               signed in to B (merged) in the same flow: the
 *                                                ticket and A's address typed; B's sign-in at most 10
 *                                                minutes old, with B's second step when B has one
 *   POST /identity/me/merges/:mergeId/confirm    signed in to A again, a fresh step-up: which address
 *                                                stays primary; the merge runs now
 *   GET  /identity/me/merges                     the caller's unfinished merge (either side), or null
 *   POST /identity/me/merges/:mergeId/cancel     either account, signed in as itself, until it runs
 *                                                (an assisted one too: both accounts are told)
 *
 * The web console signs in to B for the proof without touching A's session (its own request with the
 * bearer token Better Auth hands back; the phone app keeps two tokens). Every refusal is one word,
 * recorded as `account_merge.refused`; a ticket that is wrong, spent or lapsed, or an address that is
 * not A's, all answer `not_found` (nothing is said about any account). Never inside a support
 * session, with an API key or a narrowed token. Behind `identity.accountMerge`: off, or a store that
 * cannot be read, and every route here answers not_found (cancel stays open: switching the flag off
 * must not keep an approved merge from being stopped).
 */

export const ACCOUNT_MERGE_FLAG = "identity.accountMerge";

/** Asking for a ticket and redeeming one, per account. */
export const MERGE_ASK_LIMIT: RateLimitRule = {
  bucket: "merge-ask",
  max: 5,
  windowMs: 15 * 60_000,
};
export const MERGE_PROVE_LIMIT: RateLimitRule = {
  bucket: "merge-prove",
  max: 10,
  windowMs: 15 * 60_000,
};

/** Whether merging is switched on: only an answer from the flag store is a reading. */
async function readMergeFlag(): Promise<boolean> {
  try {
    const answer = await config.platformCapabilityFlag({ key: ACCOUNT_MERGE_FLAG });
    return answer.source === "store" && answer.on;
  } catch (e) {
    warn("account merge: flag unreadable; the endpoints stay dark", {
      error: e instanceof Error ? e.name : "error",
    });
    return false;
  }
}

/** Where the flag is read; a test switches it in its own process by replacing `flag`. */
export const accountMergeGate: { flag: () => Promise<boolean> } = { flag: readMergeFlag };

export async function requireAccountMerge(): Promise<void> {
  if (!(await accountMergeGate.flag()))
    throw coded.notFound("identity_merge_unavailable", "not found");
}

const NOT_FOUND = () => coded.notFound("identity_merge_not_found", "not found");

/** One value-free answer per refusal word (the person owns both accounts; nothing else is said). */
export const MERGE_REFUSALS: Record<MergeRefusal, () => Error> = {
  same_account: () =>
    coded.failedPrecondition(
      "identity_merge_same_account",
      "that is the account you're signed in to",
    ),
  closed: () => coded.notFound("identity_merge_not_found", "not found"),
  deletion: () =>
    coded.failedPrecondition(
      "identity_merge_deletion",
      "an account that is being deleted can't be merged",
    ),
  operator: () =>
    coded.failedPrecondition(
      "identity_merge_operator",
      "an Academorix staff or official account can't be merged",
    ),
  sso: () =>
    coded.failedPrecondition(
      "identity_merge_sso",
      "an account your organization's single sign-on manages can't be merged",
    ),
  recovery: () =>
    coded.failedPrecondition(
      "identity_merge_recovery",
      "finish the recovery or address change in progress first",
    ),
  national_identity: () =>
    coded.failedPrecondition(
      "identity_merge_national_identity",
      "these accounts are verified as two different people",
    ),
  unverified: () =>
    coded.failedPrecondition("identity_merge_unverified", "confirm both email addresses first"),
  busy: () =>
    coded.failedPrecondition(
      "identity_merge_busy",
      "one of these accounts is already in another merge",
    ),
};

const PROOF_REFUSALS: Record<ProofRefusal, () => Error> = {
  not_allowed: () =>
    coded.permissionDenied(
      "identity_merge_person_only",
      "only the person, signed in to the account, can do this",
    ),
  sign_in_again: () =>
    coded.failedPrecondition(
      "identity_merge_sign_in_again",
      "sign in to this account again to confirm it's yours",
    ),
  second_step: () =>
    coded.failedPrecondition(
      "identity_merge_second_step",
      "sign in to this account again with its second step",
    ),
};

async function refused(
  a: AuthData,
  word: string,
  details: Record<string, string> = {},
): Promise<void> {
  await recordSecurityEvent({
    action: "account_merge.refused",
    actorId: a.userID,
    details: { reason: word, ...details },
  });
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);

/** The caller's unfinished merge, either side, as it reads now. */
async function openMergeOf(userUuid: string): Promise<MergeRow | null> {
  const row = await db.rawQueryRow<MergeRow>(
    `SELECT ${MERGE_COLUMNS} FROM account_merges
      WHERE (kept_user_id = $1 OR merged_user_id = $1)
        AND status IN ('awaiting_proof', 'proved', 'pending_approval', 'waiting')
      ORDER BY created_at DESC LIMIT 1`,
    userUuid,
  );
  if (!row) return null;
  const now = mergeStatusNow({ status: row.status, expiresAt: row.expires_at, now: Date.now() });
  if (now === row.status) return row;
  await db.exec`
    UPDATE account_merges SET status = 'lapsed', ended_at = now()
    WHERE id = ${row.id}::uuid AND status = ${row.status}`;
  return null;
}

export interface MergeStartWire {
  mergeId: string;
  /** The one-time ticket B redeems (shown once; only its hash is kept). */
  ticket: string;
  expiresAt: string;
}

/** `POST /identity/me/merges` — see the header. */
export const startMerge = api(
  { expose: true, auth: true, method: "POST", path: "/identity/me/merges", sensitive: true },
  async (_req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<MergeStartWire> =>
    guard(async () => {
      await requireAccountMerge();
      const a = caller();
      refuseNonPerson(a);
      const uuid = fromPublicId("user", a.userID);
      await requireFresh(a, "standard", { enrolled: () => enrolledOf(uuid) });
      // Not replayed from the idempotency store: a ticket is never kept anywhere but as its hash.
      // A second ask (a retry included) replaces the first ticket.
      await hit(signupAttempts, MERGE_ASK_LIMIT, a.userID);
      const open = await openMergeOf(uuid);
      if (
        open &&
        !(open.kind === "self" && open.status === "awaiting_proof" && open.kept_user_id === uuid)
      ) {
        await refused(a, "busy");
        throw MERGE_REFUSALS.busy();
      }
      const facts = await mergeFactsOf(uuid, open?.id ?? null);
      const refusal = accountRefusal(facts);
      if (refusal) {
        await refused(a, refusal);
        throw MERGE_REFUSALS[refusal]();
      }
      const ticket = randomBytes(32).toString("base64url");
      const id = uuidv7();
      const expiresAt = new Date(Date.now() + MERGE_TICKET_MINUTES * 60_000);
      const tx = await db.begin();
      try {
        if (open)
          await tx.exec`
            UPDATE account_merges SET status = 'cancelled', ended_by = ${a.userID}, ended_at = now()
            WHERE id = ${open.id}::uuid AND status = 'awaiting_proof'`;
        await tx.exec`
          INSERT INTO account_merges (id, kind, status, kept_user_id, ticket_hash, requested_by, expires_at)
          VALUES (${id}::uuid, 'self', 'awaiting_proof', ${uuid}, ${sha(ticket)}, ${a.userID}, ${expiresAt})`;
        await tx.commit();
      } catch (e) {
        await tx.rollback().catch(() => undefined);
        throw e;
      }
      await recordSecurityEvent({
        action: "account_merge.started",
        actorId: a.userID,
        details: { merge: id },
      });
      return { mergeId: id, ticket, expiresAt: expiresAt.toISOString() };
    }),
);

export interface MergeProveRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  ticket: string;
  /** The kept account's address, typed by the person: B says where it is going. */
  intoEmail: string;
}

export interface MergeProvedWire {
  mergeId: string;
  /** The kept account's address, masked. */
  into: string;
  /** A must confirm by this time. */
  expiresAt: string;
}

/** `POST /identity/me/merges/prove` — see the header. Called by B's own session. */
export const proveMerge = api(
  { expose: true, auth: true, method: "POST", path: "/identity/me/merges/prove", sensitive: true },
  async (req: MergeProveRequest): Promise<MergeProvedWire> =>
    guard(async () => {
      await requireAccountMerge();
      const a = caller();
      if (a.actingFor || a.method === "api_key" || a.readOnly === true || a.purpose) {
        await refused(a, "not_allowed");
        throw PROOF_REFUSALS.not_allowed();
      }
      const ticket = req.ticket.trim();
      if (!ticket || ticket.length > 128) throw NOT_FOUND();
      const uuid = fromPublicId("user", a.userID);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `proveMerge:${a.userID}`,
          key: req.idempotencyKey,
        },
        async (): Promise<MergeProvedWire> => {
          await hit(signupAttempts, MERGE_PROVE_LIMIT, a.userID);
          const session = await db.queryRow<{ createdAt: Date; secondFactor: string | null }>`
            SELECT "createdAt", "secondFactor" FROM "session"
            WHERE id = ${sessionIdOf(a) ?? ""} AND "userId" = ${uuid} AND "expiresAt" > now()`;
          const proof = proofVerdict({
            method: a.method,
            sessionId: sessionIdOf(a) ?? null,
            actingFor: !!a.actingFor,
            readOnly: a.readOnly === true,
            purpose: !!a.purpose,
            sessionCreatedAt: session ? new Date(session.createdAt).getTime() : null,
            enrolled: (await enrolledOf(uuid)).enrolled,
            secondFactor: session?.secondFactor ?? null,
            now: Date.now(),
          });
          if (!proof.ok) {
            await refused(a, proof.refusal);
            throw PROOF_REFUSALS[proof.refusal]();
          }
          const m = await db.rawQueryRow<MergeRow>(
            `SELECT ${MERGE_COLUMNS} FROM account_merges
              WHERE ticket_hash = $1 AND kind = 'self' AND status = 'awaiting_proof'
                AND expires_at > now()`,
            sha(ticket),
          );
          const kept = m
            ? await db.queryRow<{
                email: string;
              }>`SELECT email FROM "user" WHERE id = ${m.kept_user_id}`
            : null;
          if (!m || !kept || normalizeEmail(kept.email) !== normalizeEmail(req.intoEmail)) {
            await refused(a, "not_found");
            throw NOT_FOUND();
          }
          const verdict = mergeEligibility(
            await mergeFactsOf(m.kept_user_id, m.id),
            await mergeFactsOf(uuid, m.id),
          );
          if (!verdict.ok) {
            await refused(a, verdict.refusal, { merge: m.id });
            throw MERGE_REFUSALS[verdict.refusal]();
          }
          const expiresAt = new Date(Date.now() + MERGE_TICKET_MINUTES * 60_000);
          // The ticket is spent here: a second redeem finds nothing.
          const moved = await db.queryRow<{ id: string }>`
            UPDATE account_merges
            SET status = 'proved', merged_user_id = ${uuid}, proved_at = now(), ticket_hash = NULL,
                expires_at = ${expiresAt}
            WHERE id = ${m.id}::uuid AND status = 'awaiting_proof' AND ticket_hash = ${sha(ticket)}
            RETURNING id::text AS id`;
          if (!moved) throw NOT_FOUND();
          const keptId = toPublicId("user", m.kept_user_id);
          for (const subject of [a.userID, keptId])
            await recordSecurityEvent({
              action: "account_merge.proved",
              actorId: a.userID,
              subjectId: subject === a.userID ? null : subject,
              details: { merge: m.id, other: subject === a.userID ? keptId : a.userID },
            });
          return {
            mergeId: m.id,
            into: maskAddress(kept.email),
            expiresAt: expiresAt.toISOString(),
          };
        },
      );
    }),
);

export interface MergeConfirmRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  mergeId: string;
  /** Which address stays primary: the kept account's own (`kept`) or the merged one's (`merged`). */
  keepEmail: KeepEmail;
}

export interface MergeDoneWire {
  status: "done";
  /** The primary address after the merge, masked. */
  primary: string;
  /** The other address, masked: an alias of this account for `aliasDays`. */
  alias: string;
  aliasDays: number;
  membershipsMoved: number;
  passkeysMoved: number;
  /** ACA-3117: an operator seat is never carried over (account-merge-rule.ts). Always false. */
  operatorSeatCarried: boolean;
  /** The statement the screen shows with the result (`OPERATOR_SEAT_NOT_CARRIED`). */
  notice: string;
}

/** `POST /identity/me/merges/:mergeId/confirm` — see the header. Called by A's own session. */
export const confirmMerge = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/identity/me/merges/:mergeId/confirm",
  },
  async (req: MergeConfirmRequest): Promise<MergeDoneWire> =>
    guard(async () => {
      await requireAccountMerge();
      const a = caller();
      refuseNonPerson(a);
      const uuid = fromPublicId("user", a.userID);
      await requireFresh(a, "standard", { enrolled: () => enrolledOf(uuid) });
      const keep = keepEmailOf(req.keepEmail);
      if (!keep)
        throw coded.invalidArgument(
          "identity_merge_keep_email_invalid",
          "keepEmail must be kept or merged",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `confirmMerge:${a.userID}:${req.mergeId}`,
          key: req.idempotencyKey,
        },
        async (): Promise<MergeDoneWire> => {
          const m = await mergeById(req.mergeId);
          if (!m || m.kind !== "self" || m.kept_user_id !== uuid || !m.merged_user_id)
            throw NOT_FOUND();
          const status = mergeStatusNow({
            status: m.status,
            expiresAt: m.expires_at,
            now: Date.now(),
          });
          if (status !== "proved") {
            await refused(a, "not_pending", { merge: m.id });
            throw coded.failedPrecondition(
              "identity_merge_not_pending",
              "this merge has lapsed or was stopped; start again",
            );
          }
          const verdict = mergeEligibility(
            await mergeFactsOf(m.kept_user_id, m.id),
            await mergeFactsOf(m.merged_user_id, m.id),
          );
          if (!verdict.ok) {
            await refused(a, verdict.refusal, { merge: m.id });
            throw MERGE_REFUSALS[verdict.refusal]();
          }
          await db.exec`
            UPDATE account_merges SET keep_email = ${keep}
            WHERE id = ${m.id}::uuid AND status = 'proved'`;
          const r = await runMerge(m.id, "proved", {
            userId: a.userID,
            name: (await callerName(a)) || "Member",
          });
          if (!r.ok) throw NOT_FOUND();
          return {
            status: "done",
            primary: maskAddress(r.primary),
            alias: maskAddress(r.alias),
            aliasDays: MERGE_ALIAS_DAYS,
            membershipsMoved: r.counts.memberships + r.counts.membershipsCombined,
            passkeysMoved: r.counts.passkeys,
            operatorSeatCarried: false,
            notice: OPERATOR_SEAT_NOT_CARRIED,
          };
        },
      );
    }),
);

export type MergeRole = "kept" | "merged";

export interface MyMergeWire {
  id: string;
  kind: "self" | "assisted";
  status: MergeStatus;
  /** Which side the caller is. */
  role: MergeRole;
  /** The other account's address, masked (null while B has not proved it). */
  other: string | null;
  expiresAt: string | null;
  /** An approved assisted merge runs at this time. */
  dueAt: string | null;
  /** Presentation only (the server decides again): the caller may stop it now. */
  canCancel: boolean;
  /** ACA-3117: what the merge never carries over, shown before it runs (`OPERATOR_SEAT_NOT_CARRIED`). */
  notice: string;
}

/** `GET /identity/me/merges` — the caller's unfinished merge, or null. */
export const myMerge = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/identity/me/merges" },
  async (): Promise<{ merge: MyMergeWire | null }> =>
    guard(async () => {
      await requireAccountMerge();
      const a = caller();
      refuseNonPerson(a);
      const uuid = fromPublicId("user", a.userID);
      const m = await openMergeOf(uuid);
      if (!m) return { merge: null };
      const role: MergeRole = m.kept_user_id === uuid ? "kept" : "merged";
      const otherUuid = role === "kept" ? m.merged_user_id : m.kept_user_id;
      const other = otherUuid
        ? await db.queryRow<{ email: string }>`SELECT email FROM "user" WHERE id = ${otherUuid}`
        : null;
      return {
        merge: {
          id: m.id,
          kind: m.kind,
          status: m.status,
          role,
          other: other ? maskAddress(other.email) : null,
          expiresAt: iso(m.expires_at),
          dueAt: iso(m.due_at),
          canCancel: isOpenMerge(m.status),
          notice: OPERATOR_SEAT_NOT_CARRIED,
        },
      };
    }),
);

/** `POST /identity/me/merges/:mergeId/cancel` — either account, until it runs. */
export const cancelMyMerge = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/identity/me/merges/:mergeId/cancel",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    mergeId: string;
  }): Promise<{ status: MergeStatus }> =>
    guard(async () => {
      const a = caller();
      refuseNonPerson(a);
      const uuid = fromPublicId("user", a.userID);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `cancelMyMerge:${a.userID}:${req.mergeId}`,
          key: req.idempotencyKey,
        },
        async (): Promise<{ status: MergeStatus }> => {
          const m = await mergeById(req.mergeId);
          if (!m) throw NOT_FOUND();
          const verdict = ownCancelVerdict({
            callerId: uuid,
            keptUserId: m.kept_user_id,
            mergedUserId: m.merged_user_id,
            status: mergeStatusNow({ status: m.status, expiresAt: m.expires_at, now: Date.now() }),
          });
          if (!verdict.ok) {
            if (verdict.refusal === "not_found") throw NOT_FOUND();
            throw coded.failedPrecondition(
              "identity_merge_not_pending",
              "this merge has already run, lapsed or was stopped",
            );
          }
          const ended = await db.queryRow<{ id: string }>`
            UPDATE account_merges SET status = 'cancelled', ended_by = ${a.userID}, ended_at = now()
            WHERE id = ${m.id}::uuid AND status = ${m.status}
            RETURNING id::text AS id`;
          if (!ended) throw NOT_FOUND();
          await tellCancelled(m, a.userID, {
            userId: a.userID,
            name: (await callerName(a)) || "Member",
          });
          return { status: "cancelled" };
        },
      );
    }),
);

/**
 * A merge stopped: the security event on each account it names; an approved assisted one (both
 * accounts were told it was coming) also tells both that it stopped (`"merge.cancelled"`).
 */
export async function tellCancelled(
  m: MergeRow,
  byId: string,
  actor: Parameters<typeof recordAccountChange>[0]["actor"],
): Promise<void> {
  const accounts = [m.kept_user_id, m.merged_user_id].filter((u): u is string => !!u);
  for (const u of accounts) {
    const subject = toPublicId("user", u);
    await recordSecurityEvent({
      action: "account_merge.cancelled",
      actorId: byId,
      subjectId: subject === byId ? null : subject,
      details: { merge: m.id, kind: m.kind },
    });
    // Both accounts were told when the second operator approved it (account-merge-ops.ts).
    if (m.kind === "assisted" && m.status === "waiting")
      await recordAccountChange({
        event: "merge.cancelled",
        userUuid: u,
        dedupe: m.id,
        ...(actor ? { actor } : {}),
        details: { merge: m.id },
      });
  }
}
