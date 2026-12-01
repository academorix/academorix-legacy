import { createHash } from "node:crypto";

import { toPublicId } from "@academorix/db";
import { accountChangeLine, accountChangePushBody, emailLocale } from "@academorix/emails";
import { currentRequest } from "encore.dev";
import { warn } from "encore.dev/log";
import { notifications, support } from "~encore/clients";

import { edgeCountryCode } from "../../../../../../platform/service-kit/edge-country";
import { ACCOUNT_EVENTS, changeDedupe, type AccountEventKey } from "./account-events";
import { recordAccountAudit, type AccountAuditActor } from "../functions/audit-publish.function";
import { db } from "../../../database/database";
import { isOperatorCached } from "./impersonation.action";
import { sendAuthEmail, type DeviceLabel } from "../services/mailer.service";
import { activeMembershipsOf } from "../services/membership-store.service";
import {
  recordSecurityEvent,
  type SecurityEventInput,
} from "../../security/services/security-events-store.service";
import { deviceLabel } from "../../sign_in/services/sign-in-alert.service";
import { forgetAllDevices } from "./trusted-device-store";

/*
 * ACA-2772: tell an account change, once. `recordAccountChange` reads the event's row in the one
 * table (account-events.ts) and leaves exactly what the row says:
 *
 *   1. the change is CLAIMED by a hash of (the account, the event, its stable key) in
 *      `account_changes` (migration 53): a retried Better Auth hook, a retried request or a second
 *      instance finds it told and does nothing more, so the email, the push, the event and the audit
 *      lines are each made once; the same event and key on another account is never told already;
 *   2. the security event (ids and words; the dispatcher's own unless the row names the caller);
 *   3. one audit line in every academy the account is an active member of (an account change is a
 *      change to how each of them is reached), unless the row names the caller;
 *   4. the security email to the account's own, verified address (and to the previous address when
 *      the address itself changed), in the account's language, naming the change, the time, the
 *      device label and the coarse place, with "This wasn't me" → recovery (Ops for an operator);
 *   5. a value-free push to the person's devices when the row says so;
 *   6. the operator trail for an operator's own change.
 *
 * ACA-2770 (T6): first of all, an event in `VOIDS_TRUSTED_DEVICES` forgets every trusted device of
 * the account (a password changed or reset on any route, Better Auth's own included, an address
 * changed or put back, two-step turned off, a recovery started or finished), before the claim, so a
 * retried change forgets again rather than never. The flows that own a transaction forget inside it
 * as well (email-change.ts, operator-factor-reset.ts for every factor reset and recovery).
 *
 * Best effort after the claim: a failure in one step is logged (the step and the error's name) and
 * never fails the change it describes, nor stops the next step. A failed claim (the database) still
 * tells: telling twice is better than never. Never logs or stores an address, a credential id, a code,
 * a device or a place; only the email names the device and the place, to the account's own address.
 */

export interface AccountChangeInput {
  event: AccountEventKey;
  /** The account's internal id (Better Auth's `user.id`). */
  userUuid: string;
  /** This one change's stable key (a session id, a row id, the time the change carries). */
  dedupe: string;
  /**
   * Who made the change when it was not the person: an administrator (their public id and name), or
   * the system that saw something happen TO the account (a wrong password). Default: the person.
   */
  actor?: AccountAuditActor;
  /** The device it came from; default the calling request's (a coarse label), null for none. */
  device?: DeviceLabel | null;
  /** The ISO country code it came from; default the calling request's edge country, null for none. */
  country?: string | null;
  /** Words and counts for the security event (cleaned by security-events-store.ts). */
  details?: SecurityEventInput["details"];
  at?: Date;
  /** `email.changed` only: the address before the change, which is told too. */
  previousEmail?: string | null;
  /**
   * `email.changed` only (ACA-2771): the 7-day "This wasn't me" link for the PREVIOUS address, which
   * puts it back (email-change.ts `undoEmailChange`). Only the previous address's mail carries it;
   * the new address's keeps the recovery link. A credential: never logged.
   */
  undoUrl?: string | null;
  /** `sign_in.locked` only: what the "sign-in attempts" mail says. */
  lockout?: { attempts: number; minutes: number };
}

export type AccountChangeOutcome = "told" | "already_told" | "no_account";

/** ACA-2770: the account changes after which no device is trusted any more (T6). */
export const VOIDS_TRUSTED_DEVICES: ReadonlySet<AccountEventKey> = new Set<AccountEventKey>([
  "password.changed",
  "email.changed",
  "totp.disabled",
  "recovery.started",
  "recovery.finished",
]);

interface AccountRow {
  email: string;
  name: string;
  locale: string | null;
  emailVerified: boolean;
}

/** Most academies an account change is written to (an account in more is told in the first ones). */
const MAX_ACADEMIES = 50;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const errorName = (e: unknown) => (e instanceof Error ? e.name : "error");
const firstName = (name: string) => name.trim().split(/\s+/)[0] || null;

/** The calling request's coarse device label, or null outside a request. */
function requestDevice(): DeviceLabel | null {
  const req = currentRequest();
  if (!req || req.type !== "api-call") return null;
  const ua = req.headers["user-agent"];
  const value = Array.isArray(ua) ? ua[0] : ua;
  return value ? deviceLabel(value) : null;
}

/** Claim the change; false when it was told already. Throws only for the database. */
async function claim(hash: string, userUuid: string, event: AccountEventKey): Promise<boolean> {
  const row = await db.queryRow<{ dedupe_hash: string }>`
    INSERT INTO account_changes (dedupe_hash, user_id, event)
    VALUES (${hash}, ${userUuid}, ${event})
    ON CONFLICT (dedupe_hash) DO NOTHING
    RETURNING dedupe_hash`;
  return row !== null;
}

async function step(name: string, event: AccountEventKey, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (e) {
    warn("account change: a step failed", { step: name, event, error: errorName(e) });
  }
}

/** Tell one account change, once (see the header). Never throws. */
export async function recordAccountChange(
  input: AccountChangeInput,
): Promise<AccountChangeOutcome> {
  const spec = ACCOUNT_EVENTS[input.event];
  const userId = toPublicId("user", input.userUuid);
  if (VOIDS_TRUSTED_DEVICES.has(input.event))
    await step("trusted_devices", input.event, () => forgetAllDevices(input.userUuid));
  let row: AccountRow | null;
  try {
    row = await db.queryRow<AccountRow>`
      SELECT email, name, locale, "emailVerified" FROM "user" WHERE id = ${input.userUuid}`;
  } catch (e) {
    warn("account change: account not read", { event: input.event, error: errorName(e) });
    return "no_account";
  }
  if (!row) return "no_account";
  const account = row;
  const hash = sha(changeDedupe(input.userUuid, input.event, input.dedupe));
  try {
    if (!(await claim(hash, input.userUuid, input.event))) return "already_told";
  } catch (e) {
    warn("account change: not claimed, telling anyway", {
      event: input.event,
      error: errorName(e),
    });
  }

  const at = input.at ?? new Date();
  const actor: AccountAuditActor = input.actor ?? {
    userId,
    name: account.name.trim() || "Member",
  };
  const actorId = "userId" in actor ? actor.userId : null;
  const operator = await isOperatorCached(userId).catch(() => false);
  const memberships = await activeMembershipsOf(userId).catch((e: unknown) => {
    warn("account change: academies not read", { event: input.event, error: errorName(e) });
    return [];
  });
  const tenantIds = memberships.slice(0, MAX_ACADEMIES).map((m) => String(m.tenantId));

  if (spec.by.security === "dispatcher")
    await recordSecurityEvent({
      action: spec.security,
      actorId,
      subjectId: actorId === userId ? null : userId,
      details: { ...input.details, event: input.event },
    });

  const auditAction = spec.audit;
  if (auditAction && spec.by.audit === "dispatcher")
    for (const tenantId of tenantIds)
      await step("audit", input.event, () =>
        recordAccountAudit(tenantId, actor, {
          action: auditAction,
          userId,
          event: input.event,
          dedupeKey: `account:${hash}`,
        }),
      );

  const email = spec.email;
  if (email && account.emailVerified) {
    const device = input.device !== undefined ? input.device : requestDevice();
    const country = input.country !== undefined ? input.country : edgeCountryCode();
    if (email.kind === "sign_in_attempts") {
      const lockout = input.lockout;
      if (lockout)
        await step("email", input.event, () =>
          sendAuthEmail({
            kind: "sign_in_attempts",
            to: account.email,
            attempts: lockout.attempts,
            minutes: lockout.minutes,
            firstName: firstName(account.name),
            dedupe: input.dedupe,
            locale: account.locale,
          }),
        );
    } else {
      const recipients = [account.email];
      if (input.previousEmail && input.previousEmail.toLowerCase() !== account.email.toLowerCase())
        recipients.push(input.previousEmail);
      for (const [i, to] of recipients.entries())
        await step("email", input.event, () =>
          sendAuthEmail({
            kind: "account_change",
            to,
            change: email.change,
            at,
            device,
            country,
            operator,
            firstName: firstName(account.name),
            dedupe: `${hash}:${i}`,
            locale: account.locale,
            // The previous address (the second recipient) gets the undo link, when there is one.
            undoUrl: i > 0 ? (input.undoUrl ?? null) : null,
          }),
        );
    }
  }

  if (spec.push && email?.kind === "account_change" && tenantIds.length > 0) {
    const locale = emailLocale(account.locale);
    await step("push", input.event, () =>
      notifications.sendSecurityPush({
        userId,
        tenantIds,
        title: accountChangeLine(email.change, locale),
        body: accountChangePushBody(locale),
        idempotencyKey: `account-change:${hash}`,
      }),
    );
  }

  if (spec.trail && operator)
    await step("trail", input.event, () =>
      support.recordOperatorAccountChange({ operatorUserId: userId, event: input.event }),
    );

  return "told";
}
