import {
  isLoginHelpChannel,
  loginHelpTargetMatches,
  type LoginHelpChannel,
} from "@academorix/domain";
import { toPublicId, tryFromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import type { Transaction } from "encore.dev/storage/sqldb";
import { config, iam, support } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { GUARDIAN_LOGIN_HELP_FLAG } from "../../../../../../platform/service-kit/own-login";
import {
  helpCallerVerdict,
  helpDetails,
  helpTargetVerdict,
  type AthleteHelpRefusal,
  type HelpMembershipFact,
} from "./athlete-login-help-rule";
import { db } from "../../../database/database";
import { forgetFactorAnswers } from "../services/factor-enforcement.service";
import { withUser } from "../services/membership-store.service";
import {
  recordSecurityEvent,
  recordSecurityEventIn,
} from "../../security/services/security-events-store.service";
import { revokeTokensBeforeIn } from "./token-revocation";
import { isStaffMember } from "./staff-factor-reset-rule";
import { forgetAllDevicesIn } from "./trusted-device-store";

/*
 * A guardian helps a minor back into their own login (ACA-2776): identity's half. The rules and the
 * threat model are in athlete-login-help-rule.ts; the guardian's side (an active guardian of THIS
 * child with parental authority, under 18, a fresh step-up, the access log, the notices and the new
 * sign-in invite) is people's (`POST /people/athletes/:athleteId/own-login/help`, own-login-help.ts),
 * the only caller.
 *
 *   POST /internal/identity/athlete-login-help   { athleteUserId, removePasskeys, confirm }
 *
 * Called with the guardian's own AuthData (Encore forwards it). In one transaction, with the account
 * row locked: every session of the athlete's account ends (a refresh token dies with its session),
 * their passkeys go when asked (and every trusted device with them, so no device skips a new
 * factor's first ask), and `athlete_login.helped` is written on the account (the guardian is the
 * actor; counts and the channel word only). The guardian never sees or sets a credential: `confirm`
 * (where the new invite goes) must be the address or the verified number the account already holds,
 * else `not_on_record` and nothing changes. The account's address comes back to people (internal
 * only) for the invite row and its email; it never reaches a client (people masks it).
 *
 * Refused (one value-free answer each, recorded as `athlete_login.help_refused` with the word):
 * an API key, a read-only or purpose-bound token, a support session or the account itself
 * (`not_allowed`); no such account (`not_found`); an account used beyond the athlete's own login
 * (`account_wide`); a confirm that is not the account's (`not_on_record`).
 *
 * Behind `identity.guardianLoginHelp` (read here too: people's gate is not the only one). Off, or a
 * store that cannot be read, and this answers not_found.
 */

export interface AthleteLoginHelpRequest {
  /** The athlete's own login (`usr_…`), from people's record; never a client field. */
  athleteUserId: string;
  /** Remove every passkey of the account too (and every trusted device). */
  removePasskeys: boolean;
  /** Where the new sign-in invite will go, as the guardian typed it; absent for no invite. */
  confirm?: { channel: "email" | "phone"; value: string };
}

export interface AthleteLoginHelpResult {
  sessionsEnded: number;
  passkeysRemoved: number;
  /** The account's address (internal: people stores and mails the invite; masked to clients). */
  email: string;
  /** The invite's channel after the check, or null when none was asked for. */
  channel: "email" | "phone" | null;
}

const REFUSALS: Record<AthleteHelpRefusal, () => Error> = {
  not_allowed: () =>
    coded.permissionDenied(
      "identity_athlete_help_not_allowed",
      "only the guardian, signed in as themself, can do this",
    ),
  not_found: () => coded.notFound("identity_athlete_help_not_found", "not found"),
  account_wide: () =>
    coded.failedPrecondition(
      "identity_athlete_help_account_wide",
      "this login is used beyond the athlete's own account; the academy helps with it",
    ),
  not_on_record: () =>
    coded.failedPrecondition(
      "identity_athlete_help_not_on_record",
      "that isn't the address or verified number on the athlete's own login",
    ),
};

/** Whether the help is switched on: only an answer from the flag store is a reading. */
async function readHelpFlag(): Promise<boolean> {
  try {
    const answer = await config.platformCapabilityFlag({ key: GUARDIAN_LOGIN_HELP_FLAG });
    return answer.source === "store" && answer.on;
  } catch (e) {
    warn("athlete login help: flag unreadable; the endpoint stays dark", {
      error: e instanceof Error ? e.name : "error",
    });
    return false;
  }
}

/**
 * What the endpoint reaches outside its own rules. Tests replace `flag` (the kill switch, in this
 * process only) and `roster` (the Ops roster); nothing else is swapped.
 */
export const athleteHelpPorts = {
  flag: readHelpFlag,
  roster: async (userId: string): Promise<boolean | "unknown"> => {
    try {
      return (await support.isOperator({ userId })).operator;
    } catch (e) {
      warn("athlete login help: roster unavailable; treating the account as account-wide", {
        error: e instanceof Error ? e.name : "error",
      });
      return "unknown";
    }
  },
};

async function refused(
  a: AuthData & { tenantID: string },
  subjectId: string | null,
  refusal: AthleteHelpRefusal,
): Promise<Error> {
  await recordSecurityEvent({
    action: "athlete_login.help_refused",
    actorId: a.userID,
    subjectId,
    realm: { kind: "academy", id: a.tenantID },
    details: { reason: refusal },
  });
  return REFUSALS[refusal]();
}

/** The account's memberships that are not `left`, read through its own key of the RLS policy. */
async function membershipsOf(
  target: { uuid: string; id: string },
  tenantUuid: string,
): Promise<HelpMembershipFact[]> {
  return withUser(target.id, async (em) => {
    const rows = await em.execute<{ here: boolean; personas: string[] | null }[]>(
      `SELECT tenant_id = ?::uuid AS here, personas FROM memberships
        WHERE user_id = ?::uuid AND status <> 'left'`,
      [tenantUuid, target.uuid],
    );
    return rows.map((r) => ({ here: r.here === true, personas: r.personas ?? [] }));
  });
}

interface Account {
  email: string;
  phone: string | null;
  phoneVerified: boolean | null;
}

type Applied = { sessionsEnded: number; passkeysRemoved: number };

async function helpIn(
  tx: Transaction,
  a: AuthData & { tenantID: string },
  target: { uuid: string; id: string },
  req: AthleteLoginHelpRequest,
  channel: LoginHelpChannel | null,
): Promise<Applied | null> {
  const locked = await tx.queryRow<{ id: string }>`
    SELECT id FROM "user" WHERE id = ${target.uuid} FOR UPDATE`;
  if (!locked) return null;
  let passkeysRemoved = 0;
  if (req.removePasskeys) {
    const keys = await tx.queryRow<{ n: number }>`
      WITH d AS (DELETE FROM "passkey" WHERE "userId" = ${target.uuid} RETURNING 1)
      SELECT count(*)::int AS n FROM d`;
    passkeysRemoved = keys?.n ?? 0;
    // No device skips the first ask of whatever factor the athlete sets up next.
    await forgetAllDevicesIn(tx, target.uuid);
  }
  // ACA-2919: the minor's stamp in this transaction, before the rows go (token-revocation.ts).
  await revokeTokensBeforeIn(tx, { userId: target.id, cause: "login_help", actorId: a.userID });
  const ended = await tx.queryRow<{ n: number }>`
    WITH d AS (DELETE FROM "session" WHERE "userId" = ${target.uuid} RETURNING 1)
    SELECT count(*)::int AS n FROM d`;
  const sessionsEnded = ended?.n ?? 0;
  await recordSecurityEventIn(tx, {
    action: "athlete_login.helped",
    actorId: a.userID,
    subjectId: target.id,
    realm: { kind: "academy", id: a.tenantID },
    details: helpDetails({ sessionsEnded, passkeysRemoved, channel }),
  });
  return { sessionsEnded, passkeysRemoved };
}

async function applyHelp(
  a: AuthData & { tenantID: string },
  target: { uuid: string; id: string },
  req: AthleteLoginHelpRequest,
  channel: LoginHelpChannel | null,
): Promise<Applied | null> {
  const tx = await db.begin();
  try {
    const applied = await helpIn(tx, a, target, req, channel);
    if (applied) await tx.commit();
    else await tx.rollback();
    if (applied) forgetFactorAnswers(target.id);
    return applied;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

/** `POST /internal/identity/athlete-login-help` — see the header. */
export const athleteLoginHelp = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/identity/athlete-login-help",
    sensitive: true,
  },
  async (req: AthleteLoginHelpRequest): Promise<AthleteLoginHelpResult> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(await athleteHelpPorts.flag()))
        throw coded.notFound("identity_athlete_help_unavailable", "not found");
      const uuid = tryFromPublicId("user", req.athleteUserId);
      if (!uuid) throw await refused(a, null, "not_found");
      const target = { uuid, id: toPublicId("user", uuid) };
      const callerVerdict = helpCallerVerdict({
        method: a.method,
        readOnly: a.readOnly === true,
        actingFor: !!a.actingFor,
        purpose: !!a.purpose,
        callerId: a.userID,
        targetId: target.id,
      });
      if (!callerVerdict.ok) throw await refused(a, null, callerVerdict.refusal);
      const confirm = req.confirm ?? null;
      const channel: LoginHelpChannel | null = confirm ? confirm.channel : null;
      if (confirm && !isLoginHelpChannel(confirm.channel))
        throw await refused(a, null, "not_on_record");
      const account = await db.queryRow<Account>`
        SELECT email, "phoneNumber" AS phone, "phoneNumberVerified" AS "phoneVerified"
        FROM "user" WHERE id = ${target.uuid}`;
      if (!account) throw await refused(a, null, "not_found");
      const tenantUuid = tryFromPublicId("tenant", a.tenantID);
      if (!tenantUuid) throw await refused(a, null, "not_found");
      const [memberships, grants, operator, authority] = await Promise.all([
        membershipsOf(target, tenantUuid),
        iam.resolve({ userID: target.id, tenantID: a.tenantID }).then((r) => r.grants),
        athleteHelpPorts.roster(target.id),
        db.queryRow<{ found: boolean }>`
          SELECT EXISTS (SELECT 1 FROM authority_members WHERE user_id = ${target.id}) AS found`.then(
          (r) => r?.found === true,
        ),
      ]);
      const targetVerdict = helpTargetVerdict({
        memberships,
        staff: isStaffMember(grants, Date.now()),
        operator,
        authority,
      });
      if (!targetVerdict.ok) throw await refused(a, target.id, targetVerdict.refusal);
      // Where the invite goes must already be the account's own: checked before anything changes.
      if (confirm && !loginHelpTargetMatches(confirm.channel, confirm.value, account))
        throw await refused(a, target.id, "not_on_record");
      const applied = await applyHelp(a, target, req, channel);
      if (!applied) throw await refused(a, null, "not_found");
      return {
        sessionsEnded: applied.sessionsEnded,
        passkeysRemoved: applied.passkeysRemoved,
        email: account.email,
        channel,
      };
    }),
);
