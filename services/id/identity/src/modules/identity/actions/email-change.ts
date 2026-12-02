import { fragmentLink } from "@academorix/domain";
import { fromPublicId, toPublicId, uuidv7 } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import type { Transaction } from "encore.dev/storage/sqldb";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { caller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { hit, hitIp, type RateLimitRule } from "../../../../../../platform/service-kit/rate-limit";
import { requireFresh } from "../../../../../../platform/service-kit/step-up";
import { recordAccountChange } from "./account-change";
import { enrolledOf, refuseNonPerson, requireAccountChanges } from "./account-changes-flag";
import { getAuth, resetPageURL } from "../services/better-auth.service";
import { idempotencyStore, signupAttempts } from "../../../infra/cache";
import { db } from "../../../database/database";
import {
  cleanNewEmail,
  codeExpiry,
  confirmVerdict,
  EMAIL_CHANGE_CODE_MINUTES,
  newChangeCode,
  newUndoToken,
  UNDO_TOKEN,
  undoTokenHash,
  undoUntil,
  undoVerdict,
  type ChangeKind,
} from "./email-change-rule";
import {
  addressTaken,
  changeByUndoHash,
  codeHashFor,
  dropLinksFor,
  forgetTrustedDevices,
  pendingChangeOf,
  ssoOwnsAddress,
  undoableChangeOf,
} from "./email-change-store";
import { failureCode, raceToFloor } from "../functions/equal-timing.function";
import { isOperatorCached } from "./impersonation.action";
import { authPage, sendAuthEmail } from "../services/mailer.service";
import { isLocal } from "../services/secrets.service";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { revokeTokensBeforeIn } from "./token-revocation";
import {
  rotateCallerSession,
  sessionRotationGate,
  type RotatedCredential,
} from "./session-rotation";
import { sessionIdOf } from "./session-ref";

/*
 * Change email (ACA-2771; the rules and the threat model: email-change-rule.ts; the table: migration
 * 47). The person's own change and the undo:
 *
 *   GET    /identity/me/email/change       the waiting change (theirs or an academy's proposal) and
 *                                          the open undo window of the last change
 *   POST   /identity/me/email/change       { newEmail }: after a fresh second step, a code to the new
 *                                          address; nothing changes yet
 *   POST   /identity/me/email/confirm      { code }: the address changes (a proposal also needs the
 *                                          person's own fresh second step here)
 *   DELETE /identity/me/email/change       withdraw the waiting change
 *   POST   /identity/email/undo            { token }: "This wasn't me" from the previous address
 *
 * On the change, in one transaction: the new address, verified (the code proved the mailbox); the
 * previous one held for 7 days with a single-use undo link; the account's trusted devices forgotten;
 * sign-in links still waiting for the previous address dropped; every other session marked to replace
 * its token (ended instead while token rotation is switched off, so no session outlives the change
 * unrefreshed). After it: this session's token is replaced, and the change is told through the one
 * account-event table (`email.changed`: the security event, an audit line in every academy, the
 * security email to the new AND the previous address, which carries the undo link, the push and the
 * operator trail).
 *
 * The undo (no session: the previous mailbox is the proof), in one transaction: the previous address
 * back, every later change of the account voided with it (its link gone: a chain of changes is never
 * undone back to an address the attacker set), every session of the account ended, its trusted
 * devices forgotten, a waiting change withdrawn.
 * Then recovery opens: a member gets a password-reset link at the restored address (a password the
 * attacker set is replaced; the self-serve recovery of ACA-2768 takes this over), an operator is sent
 * to Ops recovery. Not behind the flag (account-changes-flag.ts): a kill switch never strands a change.
 *
 * Refused, one value-free answer each: the flag off (not found), a support session, an API key or a
 * job, no fresh second step, the same address, an address a single sign-on owns. An address already
 * taken answers exactly like a free one (no enumeration; account-changes README).
 */

/** Requests for a code per account: five an hour. */
export const EMAIL_CHANGE_ASK_LIMIT: RateLimitRule = {
  bucket: "email-change-ask",
  max: 5,
  windowMs: 60 * 60_000,
};

/** Confirm calls per account (each wrong code also counts on the change itself). */
export const EMAIL_CHANGE_CONFIRM_LIMIT: RateLimitRule = {
  bucket: "email-change-confirm",
  max: 10,
  windowMs: 15 * 60_000,
};

/** Undo calls per network. */
export const EMAIL_UNDO_LIMIT: RateLimitRule = {
  bucket: "email-undo-ip",
  max: 10,
  windowMs: 15 * 60_000,
};

/** LOCAL / TEST ONLY: the last code and undo token per account (read by tests; absent elsewhere). */
const devCodes = new Map<string, string>();
const devUndo = new Map<string, string>();
export function devEmailChangeCode(userId: string): string | null {
  return isLocal() ? (devCodes.get(userId) ?? null) : null;
}
export function devEmailUndoToken(userId: string): string | null {
  return isLocal() ? (devUndo.get(userId) ?? null) : null;
}

const errorName = (e: unknown) => (e instanceof Error ? e.name : "error");
const firstName = (name: string) => name.trim().split(/\s+/)[0] || null;

const NO_CHANGE = () =>
  coded.failedPrecondition(
    "identity_email_change_none",
    "there is no address change waiting; ask for a new code",
  );
const EXPIRED = () =>
  coded.failedPrecondition(
    "identity_email_change_expired",
    "this code has expired; ask for a new one",
  );
const WRONG_CODE = () =>
  coded.invalidArgument("identity_email_code_invalid", "that code didn't work; try again");
const SPENT = () =>
  coded.failedPrecondition("identity_email_code_spent", "too many wrong codes; ask for a new one");
const SSO_OWNED = () =>
  coded.failedPrecondition(
    "identity_email_managed_by_sso",
    "this address is managed by your organization's single sign-on; change it there",
  );
const SAME = () => coded.invalidArgument("identity_email_same", "that is already your address");
const INVALID = () =>
  coded.invalidArgument("identity_email_invalid", "enter a valid email address");
const UNDO_GONE = () =>
  coded.failedPrecondition("identity_email_undo_gone", "this link has expired or was already used");

/** Tell the owner of an address someone asked to move another account to (never the asker's). */
async function tellTakenOwner(ownerUuid: string | null, dedupe: string): Promise<void> {
  if (!ownerUuid) return;
  const owner = await db.queryRow<{ email: string; name: string; locale: string | null }>`
    SELECT email, name, locale FROM "user" WHERE id = ${ownerUuid}`;
  if (!owner) return;
  await sendAuthEmail({
    kind: "email_change_taken",
    to: owner.email,
    at: new Date(),
    firstName: firstName(owner.name),
    dedupe,
    locale: owner.locale,
  });
}

/** The academy's name for a proposal's mail and the person's view (null when it can't be read). */
export async function academyNameOf(tenantId: string): Promise<string | null> {
  try {
    const { tenants } = await tenancy.tenantSummaries({ ids: [tenantId] });
    return tenants.find((t) => t.id === tenantId)?.name ?? null;
  } catch (e) {
    warn("email change: academy name unreadable", { error: errorName(e) });
    return null;
  }
}

/**
 * Start a change for `userUuid` to `newEmail` (the caller checked who may): one pending change per
 * account (a newer one replaces it), the code to the new address (or, when it is taken, a note to its
 * owner and no code), answered at the same time either way. Shared with email-change-proposal.ts.
 */
export async function startEmailChange(input: {
  userUuid: string;
  newEmail: string;
  kind: ChangeKind;
  proposedBy: string | null;
  proposedTenantUuid: string | null;
  academyName: string | null;
  locale: string | null;
  firstName: string | null;
}): Promise<{ id: string; expiresAt: Date }> {
  const started = Date.now();
  const { taken, ownerUuid } = await addressTaken(input.newEmail, input.userUuid);
  const id = uuidv7();
  const code = newChangeCode();
  const expiresAt = codeExpiry(input.kind, started);
  const tx = await db.begin();
  try {
    await tx.exec`
      UPDATE email_changes SET status = 'cancelled', ended_at = now()
      WHERE user_id = ${input.userUuid} AND status = 'pending'`;
    await tx.exec`
      INSERT INTO email_changes (id, user_id, status, new_email, taken, code_hash, code_expires_at,
                                 proposed_by, proposed_tenant_id)
      VALUES (${id}, ${input.userUuid}, 'pending', ${input.newEmail}, ${taken},
              ${taken ? null : codeHashFor(id, code)}, ${expiresAt},
              ${input.proposedBy}, ${input.proposedTenantUuid}::uuid)`;
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
  const userId = toPublicId("user", input.userUuid);
  if (isLocal() && !taken) devCodes.set(userId, code);
  const work = taken
    ? tellTakenOwner(ownerUuid, `email-change-taken:${id}`)
    : sendAuthEmail({
        kind: "email_change_code",
        to: input.newEmail,
        code,
        validFor:
          input.kind === "self"
            ? { unit: "minutes", value: EMAIL_CHANGE_CODE_MINUTES }
            : { unit: "days", value: Math.round((expiresAt.getTime() - started) / 86_400_000) },
        academyName: input.kind === "proposal" ? input.academyName : null,
        firstName: input.firstName,
        dedupe: `email-change:${id}`,
        locale: input.locale,
      });
  // The same answer after the same time whether or not the address is free (equal-timing.ts).
  await raceToFloor(
    work.catch((e: unknown) => warn("email change: mail not sent", { code: failureCode(e) })),
    started,
  );
  return { id, expiresAt };
}

// --- the person's view ------------------------------------------------------------------------

export interface PendingEmailChangeWire {
  /** The address the change moves to (the person typed it, or their academy proposed it). */
  newEmail: string;
  /** `academy`: an owner or admin of one of their academies proposed it. */
  proposedBy: "self" | "academy";
  /** The proposing academy (`ten_…`) and its name; null for the person's own request. */
  academyId: string | null;
  academyName: string | null;
  /** The code stops working at this time (ISO). */
  expiresAt: string;
}

export interface MyEmailChangeWire {
  pending: PendingEmailChangeWire | null;
  /** The last change can still be undone from the previous address until this time (ISO). */
  undoUntil: string | null;
  /** The address is managed by a single sign-on: it can't be changed here. */
  managedBySso: boolean;
}

/** `GET /identity/me/email/change` — see the header. */
export const myEmailChange = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/identity/me/email/change" },
  async (): Promise<MyEmailChangeWire> =>
    guard(async () => {
      await requireAccountChanges();
      const a = caller();
      const uid = fromPublicId("user", a.userID);
      const user = await db.queryRow<{ email: string }>`SELECT email FROM "user" WHERE id = ${uid}`;
      const [row, undo, managed] = await Promise.all([
        pendingChangeOf(uid),
        undoableChangeOf(uid),
        user ? ssoOwnsAddress(user.email) : Promise.resolve(false),
      ]);
      const live = row && row.codeExpiresAt.getTime() > Date.now() ? row : null;
      const academyId = live?.proposedTenantId ? toPublicId("tenant", live.proposedTenantId) : null;
      return {
        pending: live
          ? {
              newEmail: live.newEmail,
              proposedBy: live.proposedBy ? "academy" : "self",
              academyId,
              academyName: academyId ? await academyNameOf(academyId) : null,
              expiresAt: live.codeExpiresAt.toISOString(),
            }
          : null,
        undoUntil: undo?.undoUntil ? undo.undoUntil.toISOString() : null,
        managedBySso: managed,
      };
    }),
);

// --- ask ----------------------------------------------------------------------------------------

export interface ChangeMyEmailRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  newEmail: string;
}

export interface EmailChangeStartedWire {
  /** Where the code went (the address the person typed). */
  sentTo: string;
  /** The code stops working at this time (ISO). */
  expiresAt: string;
}

/** `POST /identity/me/email/change` — see the header. */
export const changeMyEmail = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/identity/me/email/change" },
  async (req: ChangeMyEmailRequest): Promise<EmailChangeStartedWire> =>
    guard(async () => {
      await requireAccountChanges();
      const a = caller();
      refuseNonPerson(a);
      const newEmail = cleanNewEmail(req.newEmail);
      if (!newEmail) throw INVALID();
      const uid = fromPublicId("user", a.userID);
      // A fresh second step of the person's own (for an operator: a strong one, lib/step-up.ts).
      await requireFresh(a, "standard", { enrolled: () => enrolledOf(uid) });
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `changeMyEmail:${a.userID}`,
          key: req.idempotencyKey,
        },
        async (): Promise<EmailChangeStartedWire> => {
          await hit(signupAttempts, EMAIL_CHANGE_ASK_LIMIT, a.userID);
          const user = await db.queryRow<{ email: string; name: string; locale: string | null }>`
            SELECT email, name, locale FROM "user" WHERE id = ${uid}`;
          if (!user) throw NO_CHANGE();
          if (user.email.toLowerCase() === newEmail) throw SAME();
          if ((await ssoOwnsAddress(user.email)) || (await ssoOwnsAddress(newEmail))) {
            await recordSecurityEvent({
              action: "email.change_refused",
              actorId: a.userID,
              details: { reason: "sso" },
            });
            throw SSO_OWNED();
          }
          const started = await startEmailChange({
            userUuid: uid,
            newEmail,
            kind: "self",
            proposedBy: null,
            proposedTenantUuid: null,
            academyName: null,
            locale: user.locale,
            firstName: firstName(user.name),
          });
          await recordSecurityEvent({
            action: "email.change_requested",
            actorId: a.userID,
            details: { via: "self" },
          });
          return { sentTo: newEmail, expiresAt: started.expiresAt.toISOString() };
        },
      );
    }),
);

// --- confirm ------------------------------------------------------------------------------------

export interface ConfirmMyEmailRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  code: string;
}

export interface EmailChangedWire extends RotatedCredential {
  /** The account's address now. */
  email: string;
  /** The previous address can undo the change until this time (ISO). */
  undoUntil: string;
}

type Confirmed = {
  email: string;
  previous: string;
  changeId: string;
  via: ChangeKind;
  undoUntil: Date;
  token: string;
};

type ConfirmRefusal = "none" | "expired" | "wrong" | "spent";
type ConfirmOutcome = { kind: "changed"; result: Confirmed } | { kind: ConfirmRefusal };

const REFUSED_CONFIRM: Record<ConfirmRefusal, () => Error> = {
  none: NO_CHANGE,
  expired: EXPIRED,
  wrong: WRONG_CODE,
  spent: SPENT,
};

/** Postgres' unique violation (another account took the address in the same instant). */
const uniqueViolation = (e: unknown) =>
  e instanceof Error && /duplicate key|unique constraint|23505/i.test(e.message);

/** The change, in one transaction (see the header); refusals commit their counted try. */
async function confirmIn(
  tx: Transaction,
  uid: string,
  code: string,
  callerSessionId: string | null,
  rotateOthers: boolean,
): Promise<ConfirmOutcome> {
  const user = await tx.queryRow<{ email: string }>`
    SELECT email FROM "user" WHERE id = ${uid} FOR UPDATE`;
  const row = await pendingChangeOf(uid, tx);
  if (!user || !row) return { kind: "none" };
  const now = Date.now();
  const verdict = confirmVerdict(row, code, codeHashFor, now);
  if (verdict.kind === "none") return { kind: "none" };
  if (verdict.kind === "expired") {
    await tx.exec`UPDATE email_changes SET status = 'cancelled', ended_at = now() WHERE id = ${row.id}::uuid`;
    return { kind: "expired" };
  }
  if (verdict.kind === "wrong") {
    await tx.exec`
      UPDATE email_changes
      SET attempts = ${verdict.attempts},
          status = CASE WHEN ${verdict.spent} THEN 'cancelled' ELSE status END,
          ended_at = CASE WHEN ${verdict.spent} THEN now() ELSE ended_at END
      WHERE id = ${row.id}::uuid`;
    return { kind: verdict.spent ? "spent" : "wrong" };
  }
  // The address was free when asked; it must still be (another account, or another account's undo).
  if ((await addressTaken(row.newEmail, uid, tx)).taken) {
    await tx.exec`UPDATE email_changes SET status = 'cancelled', ended_at = now() WHERE id = ${row.id}::uuid`;
    return { kind: "wrong" };
  }
  const token = newUndoToken();
  const until = undoUntil(now);
  await tx.exec`
    UPDATE "user" SET email = ${row.newEmail}, "emailVerified" = true, "updatedAt" = now()
    WHERE id = ${uid}`;
  await tx.exec`
    UPDATE email_changes
    SET status = 'confirmed', confirmed_at = now(), code_hash = NULL, previous_email = ${user.email},
        undo_token_hash = ${undoTokenHash(token)}, undo_until = ${until}
    WHERE id = ${row.id}::uuid`;
  await forgetTrustedDevices(tx, uid);
  await dropLinksFor(tx, user.email);
  // Every other session replaces its token on its next request (session-rotation.ts); while token
  // rotation is switched off they are ended instead: no session outlives the change unrefreshed.
  if (rotateOthers)
    await tx.exec`
      UPDATE "session" SET "rotateDue" = true
      WHERE "userId" = ${uid} AND "expiresAt" > now() AND "impersonationId" IS NULL
        AND "refreshBound" IS NOT TRUE
        AND (${callerSessionId}::text IS NULL OR id <> ${callerSessionId}::text)`;
  else
    await tx.exec`
      DELETE FROM "session"
      WHERE "userId" = ${uid} AND (${callerSessionId}::text IS NULL OR id <> ${callerSessionId}::text)`;
  return {
    kind: "changed",
    result: {
      email: row.newEmail,
      previous: user.email,
      changeId: row.id,
      via: row.proposedBy ? "proposal" : "self",
      undoUntil: until,
      token,
    },
  };
}

async function runConfirm(
  uid: string,
  code: string,
  callerSessionId: string | null,
  rotateOthers: boolean,
): Promise<ConfirmOutcome> {
  const tx = await db.begin();
  try {
    const outcome = await confirmIn(tx, uid, code, callerSessionId, rotateOthers);
    if (outcome.kind === "none") await tx.rollback();
    else await tx.commit();
    return outcome;
  } catch (e) {
    await tx.rollback();
    // Another account took the address in the same instant: the same answer as a wrong code.
    if (uniqueViolation(e)) return { kind: "wrong" };
    throw e;
  }
}

/** After the change committed: tell it (the dispatcher writes the event, the audit lines and the mails). */
async function tellEmailChanged(a: AuthData, uid: string, c: Confirmed): Promise<void> {
  if (isLocal()) devUndo.set(a.userID, c.token);
  // ACA-2952: the token in the fragment, never the path or query.
  const undo = new URL(fragmentLink(authPage("/email/undo"), "", { token: c.token }));
  await recordAccountChange({
    event: "email.changed",
    userUuid: uid,
    dedupe: `email-change:${c.changeId}`,
    previousEmail: c.previous,
    undoUrl: undo.toString(),
    details: { via: c.via },
  });
}

/** `POST /identity/me/email/confirm` — see the header. */
export const confirmMyEmail = api(
  { expose: true, auth: true, method: "POST", path: "/identity/me/email/confirm", sensitive: true },
  async (req: ConfirmMyEmailRequest): Promise<EmailChangedWire> =>
    guard(async () => {
      await requireAccountChanges();
      const a = caller();
      refuseNonPerson(a);
      const code = typeof req.code === "string" ? req.code.trim() : "";
      if (!code || code.length > 16) throw WRONG_CODE();
      const uid = fromPublicId("user", a.userID);
      // A proposal is the person's consent moment: their own fresh second step, here.
      const peek = await pendingChangeOf(uid);
      if (peek?.proposedBy) await requireFresh(a, "standard", { enrolled: () => enrolledOf(uid) });
      const changed = await idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `confirmMyEmail:${a.userID}`,
          key: req.idempotencyKey,
        },
        async (): Promise<{ email: string; undoUntil: string }> => {
          await hit(signupAttempts, EMAIL_CHANGE_CONFIRM_LIMIT, a.userID);
          const rotateOthers = await sessionRotationGate.flag();
          const outcome = await runConfirm(uid, code, sessionIdOf(a), rotateOthers);
          if (outcome.kind !== "changed") throw REFUSED_CONFIRM[outcome.kind]();
          await tellEmailChanged(a, uid, outcome.result);
          return { email: outcome.result.email, undoUntil: outcome.result.undoUntil.toISOString() };
        },
      );
      // This session's token is replaced in the same answer (a cookie, or `sessionToken`).
      return { ...changed, ...(await rotateCallerSession(a, "email_change")) };
    }),
);

// --- withdraw -----------------------------------------------------------------------------------

export interface CancelMyEmailChangeRequest {
  idempotencyKey: Header<"Idempotency-Key">;
}

/** `DELETE /identity/me/email/change` — see the header. */
export const cancelMyEmailChange = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/identity/me/email/change",
  },
  async (req: CancelMyEmailChangeRequest): Promise<{ cancelled: boolean }> =>
    guard(async () => {
      await requireAccountChanges();
      const a = caller();
      refuseNonPerson(a);
      const uid = fromPublicId("user", a.userID);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `cancelMyEmailChange:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const rows = await db.queryAll<{ id: string }>`
            UPDATE email_changes SET status = 'cancelled', ended_at = now()
            WHERE user_id = ${uid} AND status = 'pending'
            RETURNING id::text AS id`;
          if (rows.length > 0)
            await recordSecurityEvent({
              action: "email.change_cancelled",
              actorId: a.userID,
              details: { via: "self" },
            });
          return { cancelled: rows.length > 0 };
        },
      );
    }),
);

// --- undo ---------------------------------------------------------------------------------------

export interface UndoEmailChangeRequest {
  /** The undo page's own key: a retried request answers what the first one did. */
  idempotencyKey: Header<"Idempotency-Key">;
  /** The token of the link mailed to the previous address. A credential: never logged. */
  token: string;
}

export interface EmailChangeUndoneWire {
  restored: true;
  /** `reset_link_sent`: a password-reset link went to the restored address; `ops_recovery`: Ops. */
  recovery: "reset_link_sent" | "ops_recovery";
}

type Undone = {
  userUuid: string;
  restored: string;
  replaced: string;
  changeId: string;
  sessions: number;
};

async function undoIn(tx: Transaction, hash: string): Promise<Undone | null> {
  // The account's row first, then its changes (the order confirmIn locks in): two undos of one
  // account queue on the account instead of deadlocking on each other's change rows, and the second
  // one then reads what the first one left (a voided link is no longer found by its hash).
  const owner = await tx.queryRow<{ userId: string }>`
    SELECT user_id AS "userId" FROM email_changes WHERE undo_token_hash = ${hash}`;
  if (!owner) return null;
  const user = await tx.queryRow<{ email: string }>`
    SELECT email FROM "user" WHERE id = ${owner.userId} FOR UPDATE`;
  if (!user) return null;
  const row = await changeByUndoHash(tx, hash);
  if (!row || row.userId !== owner.userId) return null;
  if (undoVerdict(row, Date.now()) === "gone" || !row.previousEmail) return null;
  await tx.exec`
    UPDATE "user" SET email = ${row.previousEmail}, "emailVerified" = true, "updatedAt" = now()
    WHERE id = ${row.userId}`;
  // Every change made after this one goes with it: the address goes back to before this change, so a
  // later change's link (mailed to an address the attacker set) must never move it again. Earlier
  // changes keep their links: undoing a later change first never takes the owner's undo away.
  await tx.exec`
    UPDATE email_changes SET status = 'undone', ended_at = now(), undo_token_hash = NULL
    WHERE user_id = ${row.userId} AND id <> ${row.id}::uuid AND status = 'confirmed'
      AND confirmed_at >= COALESCE(
        (SELECT confirmed_at FROM email_changes WHERE id = ${row.id}::uuid), '-infinity')`;
  await tx.exec`
    UPDATE email_changes SET status = 'undone', ended_at = now(), undo_token_hash = NULL
    WHERE id = ${row.id}::uuid`;
  await tx.exec`
    UPDATE email_changes SET status = 'cancelled', ended_at = now()
    WHERE user_id = ${row.userId} AND status = 'pending'`;
  // ACA-2919: the stamp in this transaction, before the rows go (token-revocation.ts).
  await revokeTokensBeforeIn(tx, {
    userId: toPublicId("user", row.userId),
    cause: "email_change_undone",
  });
  const ended = await tx.queryRow<{ n: number }>`
    WITH d AS (DELETE FROM "session" WHERE "userId" = ${row.userId} RETURNING 1)
    SELECT count(*)::int AS n FROM d`;
  await forgetTrustedDevices(tx, row.userId);
  await dropLinksFor(tx, user.email);
  return {
    userUuid: row.userId,
    restored: row.previousEmail,
    replaced: user.email,
    changeId: row.id,
    sessions: ended?.n ?? 0,
  };
}

/** Who an undo's lines name: nobody is signed in, the previous mailbox asked. */
const UNDO_ACTOR = { system: "Academorix account recovery" } as const;

/** `POST /identity/email/undo` — see the header. Public: the link's token is the only proof. */
export const undoEmailChange = api(
  { expose: true, auth: false, method: "POST", path: "/identity/email/undo", sensitive: true },
  async (req: UndoEmailChangeRequest): Promise<EmailChangeUndoneWire> =>
    guard(async () => {
      await hitIp(signupAttempts, EMAIL_UNDO_LIMIT, Date.now(), true);
      const token = typeof req.token === "string" ? req.token : "";
      if (!UNDO_TOKEN.test(token)) throw UNDO_GONE();
      const hash = undoTokenHash(token);
      // No session: the link's token (by its hash) is the actor, so a retried request with the same key
      // answers what the first one did, and nobody else's key can replay it.
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: `email-undo:${hash}`,
          op: "undoEmailChange",
          key: req.idempotencyKey,
        },
        () => undoOnce(hash),
      );
    }),
);

/** The undo itself, once (see the header). */
async function undoOnce(hash: string): Promise<EmailChangeUndoneWire> {
  const tx = await db.begin();
  let undone: Undone | null;
  try {
    undone = await undoIn(tx, hash);
    if (undone) await tx.commit();
    else await tx.rollback();
  } catch (e) {
    await tx.rollback();
    // The address came back to another account in the same instant (the hold forbids it).
    if (uniqueViolation(e)) throw UNDO_GONE();
    throw e;
  }
  if (!undone) throw UNDO_GONE();
  const userId = toPublicId("user", undone.userUuid);
  await recordSecurityEvent({
    action: "email.change_undone",
    subjectId: userId,
    details: { sessions: undone.sessions },
  });
  await recordAccountChange({
    event: "email.changed",
    userUuid: undone.userUuid,
    dedupe: `email-undo:${undone.changeId}`,
    actor: UNDO_ACTOR,
    previousEmail: undone.replaced,
    details: { via: "undo" },
  });
  if (await isOperatorCached(userId).catch(() => false))
    return { restored: true, recovery: "ops_recovery" };
  try {
    await getAuth().api.requestPasswordReset({
      body: { email: undone.restored, redirectTo: resetPageURL() },
    });
  } catch (e) {
    // The address is back and every session ended; the person can still ask for a reset.
    warn("email undo: reset link not sent", { code: failureCode(e) });
  }
  return { restored: true, recovery: "reset_link_sent" };
}
