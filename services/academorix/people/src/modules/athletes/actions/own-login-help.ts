import {
  guardianLoginHelpVerdict,
  isLoginHelpChannel,
  normalizeLoginHelpTarget,
  type LoginHelpChannel,
  type LoginHelpRefusal,
} from "@academorix/domain";
import { fromPublicId, newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, identity, safety } from "~encore/clients";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { GUARDIAN_LOGIN_HELP_FLAG } from "../../../../../../platform/service-kit/own-login";
import { requireFresh } from "../../../../../../platform/service-kit/step-up";
import type { Caller } from "../services/access.service";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { lockAthletesInOrder, retryOnDeadlock } from "../services/core.service";
import {
  AthleteHandoverRow,
  AthleteRow,
  FamilyInviteInboxRow,
  FamilyInviteRow,
  GuardianLinkRow,
  type FamilyInviteEntity,
} from "../../../database/entities/entities";
import { holdWhileNotLive } from "../../family_invites/services/held-rule.service";
import {
  DAY,
  deliver,
  deliverText,
  hash,
  liveInvite,
  maskEmail,
  newToken,
  TTL_DAYS,
} from "../../family_invites/actions/invites.action";
import {
  activeGuardianIds,
  localesOf,
  notifyAll,
  refuseOnBehalf,
  withdrawOpenInvites,
  type Lang,
  type Notice,
} from "./own-login-accept";
import { getOrm } from "../../../database/orm";
import {
  academyToday,
  athleteRef,
  inviteRef,
  requireOwnLogin,
  tenantRef,
  userRef,
} from "./own-login-gate";
import { callerName } from "./caller-name";

/*
 * A guardian helps a minor back into their own login (ACA-2776). From the family app, one of the
 * athlete's guardians, after a fresh step-up of their own:
 *
 *   POST /people/athletes/:athleteId/own-login/help
 *        { removePasskeys?, sendTo?: { channel: "email" | "phone", value } } + Idempotency-Key
 *
 *   - ends every session of the athlete's own login (always: a lost or shared device is signed out);
 *   - removes the athlete's passkeys when asked (and every trusted device with them);
 *   - sends a new sign-in invite (an `athlete_self` invite to the login the athlete already has) to
 *     the address or the VERIFIED number that login already holds, which the guardian types to
 *     confirm. A new address is never set: the guardian never sees or sets the athlete's
 *     credentials (identity refuses a value that is not the account's, before anything changes).
 *     By text the invite goes as a text only; when the academy's invite texts are off, none goes
 *     and the answer says so (`inviteNotSent`: use the address).
 *
 * Every other active guardian of the child is told (naming only this child), the athlete is told
 * in their inbox (they read it on their next sign-in), the act is audited (`athlete_login.helped`,
 * counts and the channel word only) and shown in the family's access log (safety
 * `recordLoginHelp`), and identity records `athlete_login.helped` on the athlete's account.
 *
 * Refused (one value-free answer each): a support session, an API key or a token that is not the
 * guardian's own (`people_own_login_guardian_own_act`); no fresh step-up (`step_up_required`);
 * anyone who is not an active guardian of this child (staff, a coach, a guardian of another child,
 * a former guardian: not_found, the same as no such athlete); an athlete who has left; an athlete of
 * 18 or older on the academy's day, or handed over (`people_login_help_adult`); a guardian the
 * academy recorded without parental authority under its custody notes (`parentalAuthority` on the
 * link, `people_login_help_no_parental_authority`); an athlete with no own login yet (the own-login
 * invite is the way in); a login used beyond the athlete's own account (identity, `account_wide`:
 * the academy helps with that one).
 *
 * Threat model (HIGH, children's data):
 *   - takeover of the child's login by a guardian or a stolen guardian session: the invite goes only
 *     to what the athlete's own account already holds (typed to confirm), a fresh step-up is asked,
 *     co-guardians and the athlete are told at once, and the act is in the access log and the audit;
 *   - a guardian without parental authority, a former guardian after the handover, a guardian of a
 *     sibling or another family, staff: refused (only the caller's own ACTIVE link to THIS athlete
 *     counts; the tenant and the caller come from the session, never from the request);
 *   - an adult's login (18+, handed over): refused; the athlete manages it themself;
 *   - reaching an account that is more than the child's login: identity refuses `account_wide`;
 *   - replay or race: an idempotency key, the athlete row locked for the invite, the login re-read
 *     in that transaction; identity locks the account row and writes its event in its transaction;
 *   - another academy: every read under the caller's tenant (RLS ENABLE + FORCE on guardian_links,
 *     athletes, family_invites); the access-log line is written by safety under the same tenant;
 *   - leaking another child: notices name only this athlete's first name to their own guardians and
 *     to the athlete; no notice names an address or a number.
 *
 * Behind `identity.guardianLoginHelp` AND `identity.athleteOwnLogin` (the invite is an own-login
 * invite): off, or a store that cannot be read, and the endpoint answers not_found.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** Where the help flag is read; a test switches it in its own process by replacing `flag`. */
export const loginHelpGate: { flag: () => Promise<boolean> } = {
  flag: async () => {
    try {
      const answer = await config.platformCapabilityFlag({ key: GUARDIAN_LOGIN_HELP_FLAG });
      return answer.source === "store" && answer.on;
    } catch (e) {
      warn("login help: flag unreadable; the endpoint stays dark", {
        error: e instanceof Error ? e.name : "error",
      });
      return false;
    }
  },
};

async function requireLoginHelp(): Promise<void> {
  await requireOwnLogin();
  if (!(await loginHelpGate.flag()))
    throw coded.notFound("people_login_help_unavailable", "not found");
}

// --- wire -------------------------------------------------------------------------------------------

export interface LoginHelpInviteWire {
  inviteId: string;
  /** email | phone */
  channel: string;
  /** sent | held (held while the academy is not live) */
  status: string;
  /** Where it went, masked (`l•••@example.com`, `•••• 67`). */
  maskedTo: string;
  expiresAt: string;
}

export interface LoginHelpWire {
  athleteId: string;
  sessionsEnded: number;
  passkeysRemoved: number;
  /** The new sign-in invite, or null when none was asked for or none could go. */
  invite: LoginHelpInviteWire | null;
  /** A text was asked for, but the academy's invite texts are off: none went (use the address). */
  inviteNotSent: boolean;
}

interface HelpRequest extends Idem {
  athleteId: string;
  /** Remove every passkey of the athlete's login too. Default false. */
  removePasskeys?: boolean;
  /**
   * Send a new sign-in invite to the address (`email`) or the verified number (`phone`) the
   * athlete's own login already holds, typed by the guardian to confirm. Absent: no invite.
   */
  sendTo?: { channel: string; value: string };
}

// --- refusals -----------------------------------------------------------------------------------------

const REFUSALS: Record<LoginHelpRefusal, () => Error> = {
  not_guardian: () => coded.notFound("people_login_help_not_found", "athlete not found"),
  not_active: () =>
    coded.failedPrecondition(
      "people_login_help_athlete_not_active",
      "Only an athlete who is still with the academy can be helped back into their login",
    ),
  adult: () =>
    coded.failedPrecondition(
      "people_login_help_adult",
      "From 18 the athlete manages their own login; they can recover it themselves",
    ),
  no_parental_authority: () =>
    coded.permissionDenied(
      "people_login_help_no_parental_authority",
      "The academy's records don't give you parental authority for this child; ask the academy",
    ),
  no_login: () =>
    coded.failedPrecondition(
      "people_login_help_no_login",
      "This athlete has no login of their own yet; send them an own-login invite instead",
    ),
};

// --- notices (in-app; best effort) ------------------------------------------------------------------

type Done = { passkeys: boolean; invite: boolean };

const HELP_NOTICE: Record<
  Lang,
  {
    coGuardian: (child: string, by: string, d: Done) => Notice;
    athlete: (by: string, d: Done) => Notice;
  }
> = {
  en: {
    coGuardian: (child, by, d) => ({
      title: `${child}'s login`,
      body: `${by} signed ${child} out everywhere${d.passkeys ? ", removed their passkeys" : ""}${
        d.invite ? " and sent them a new sign-in invite" : ""
      }.`,
    }),
    athlete: (by, d) => ({
      title: "Your login was reset",
      body: `Your guardian ${by} signed you out everywhere${
        d.passkeys ? ", removed your passkeys" : ""
      }${d.invite ? " and sent you a new sign-in invite" : ""}. If you didn't expect this, tell the academy.`,
    }),
  },
  ar: {
    coGuardian: (child, by, d) => ({
      title: `حساب ${child}`,
      body: `أنهى ${by} جميع جلسات ${child}${d.passkeys ? " وأزال مفاتيح المرور الخاصة به" : ""}${
        d.invite ? " وأرسل إليه دعوة دخول جديدة" : ""
      }.`,
    }),
    athlete: (by, d) => ({
      title: "أُعيد ضبط حسابك",
      body: `أنهى وليّ أمرك ${by} جميع جلساتك${d.passkeys ? " وأزال مفاتيح المرور الخاصة بك" : ""}${
        d.invite ? " وأرسل إليك دعوة دخول جديدة" : ""
      }. إن لم تكن تتوقع ذلك فأخبر الأكاديمية.`,
    }),
  },
  ru: {
    coGuardian: (child, by, d) => ({
      title: "Помощь со входом",
      body: `Учётная запись: ${child}. По запросу опекуна ${by} все сеансы завершены${
        d.passkeys ? ", ключи доступа удалены" : ""
      }${d.invite ? ", отправлено новое приглашение для входа" : ""}.`,
    }),
    athlete: (by, d) => ({
      title: "Ваш вход сброшен",
      body: `По запросу вашего опекуна ${by} все ваши сеансы завершены${
        d.passkeys ? ", ключи доступа удалены" : ""
      }${d.invite ? ", отправлено новое приглашение для входа" : ""}. Если вы этого не ожидали, сообщите в академию.`,
    }),
  },
};

/** A number masked to its last two digits (the guardian typed it; the answer never repeats it). */
export function maskPhone(e164: string): string {
  return `•••• ${e164.slice(-2)}`;
}

// --- the help -----------------------------------------------------------------------------------------

interface Checked {
  athleteId: string;
  athleteUserId: string;
  firstName: string;
  scopePath: string;
  coGuardians: string[];
}

/** The caller's own active link to THIS athlete and the rules on the academy's day, or a refusal. */
async function checkedFor(a: Caller, athleteId: string, today: string): Promise<Checked> {
  if (!tryFromPublicId("athlete", athleteId)) throw REFUSALS.not_guardian();
  return withTenant(await getOrm(), a, async (em) => {
    const athlete = await em.findOne(
      AthleteRow,
      { id: athleteRef(athleteId) },
      { filters: { scope: false } },
    );
    const link = athlete
      ? await em.findOne(GuardianLinkRow, {
          athleteId: athleteRef(athleteId),
          userId: userRef(a.userID),
        })
      : null;
    if (!athlete || !link) throw REFUSALS.not_guardian();
    const handedOver = await em.findOne(AthleteHandoverRow, {
      athleteId: athleteRef(athleteId),
      stage: "handed_over",
    });
    const verdict = guardianLoginHelpVerdict({
      linkStatus: link.status,
      parentalAuthority: link.parentalAuthority,
      athleteStatus: athlete.status,
      hasLogin: !!athlete.userId,
      dateOfBirth: athlete.dateOfBirth,
      today,
      handedOver: !!handedOver,
    });
    if (!verdict.ok) throw REFUSALS[verdict.refusal]();
    const athleteUserId = athlete.userId;
    if (!athleteUserId) throw REFUSALS.no_login();
    const guardians = await activeGuardianIds(em, athlete.id);
    return {
      athleteId: athlete.id,
      athleteUserId,
      firstName: athlete.firstName,
      scopePath: athlete.scopePath,
      coGuardians: guardians.filter((g) => g !== a.userID),
    };
  });
}

/** The new sign-in invite to the login the athlete already has, the athlete row locked. */
async function makeInvite(
  a: Caller,
  c: Checked,
  channel: LoginHelpChannel,
  email: string,
  held: boolean,
  now: Date,
): Promise<{ invite: FamilyInviteEntity; token: string }> {
  const orm = await getOrm();
  return retryOnDeadlock(() =>
    withTenant(orm, a, async (em) => {
      await lockAthletesInOrder(em, [c.athleteId]);
      const athlete = await em.findOne(
        AthleteRow,
        { id: athleteRef(c.athleteId) },
        { filters: { scope: false } },
      );
      // The login moved or went while identity worked: no invite to a login that is not the athlete's.
      if (!athlete || athlete.userId !== c.athleteUserId) throw REFUSALS.not_guardian();
      await withdrawOpenInvites(em, fromPublicId("athlete", athlete.id), now, null);
      const token = newToken(a.tenantID);
      const invite = em.create(FamilyInviteRow, {
        id: newPublicId("familyInvite"),
        tenantId: tenantRef(a.tenantID),
        kind: "athlete_self",
        athleteIds: [fromPublicId("athlete", athlete.id)],
        guardianUserId: userRef(c.athleteUserId),
        guardianEmail: email,
        channel: channel === "phone" ? "sms" : "email",
        tokenHash: hash(token),
        expiresAt: new Date(now.getTime() + TTL_DAYS * DAY),
        status: held ? "held" : "sent",
        resendCount: 0,
        resendDay: null,
        paperReason: null,
        createdBy: userRef(a.userID),
        createdAt: now,
        updatedAt: now,
        acceptedAt: null,
        revokedAt: null,
        // The guardian asking is the guardian's yes (a minor's own-login invite needs one).
        approvedBy: userRef(a.userID),
        approvedAt: now,
      });
      em.create(FamilyInviteInboxRow, {
        inviteId: invite.id,
        tenantId: tenantRef(a.tenantID),
        userId: userRef(c.athleteUserId),
      });
      await em.flush();
      return { invite, token };
    }),
  );
}

/** A text the academy can't send: the invite is withdrawn, so no token waits unused. */
async function withdrawUnsent(a: Caller, inviteId: string, now: Date): Promise<void> {
  await withTenant(await getOrm(), a, async (em) => {
    const inv = await em.findOne(FamilyInviteRow, { id: inviteRef(inviteId) });
    if (!inv || inv.status !== "sent") return;
    inv.status = "revoked";
    inv.revokedAt = now;
    inv.updatedAt = now;
    await em.nativeDelete(FamilyInviteInboxRow, { inviteId: inv.id });
    await em.flush();
  });
}

/** `POST /people/athletes/:athleteId/own-login/help` — see the header. */
export const helpAthleteLogin = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/people/athletes/:athleteId/own-login/help",
  },
  async (req: HelpRequest): Promise<LoginHelpWire> =>
    guard(async () => {
      await requireLoginHelp();
      const a = tenantCaller();
      refuseOnBehalf(a);
      const removePasskeys = req.removePasskeys === true;
      const sendTo = req.sendTo ?? null;
      const channel: LoginHelpChannel | null = sendTo
        ? isLoginHelpChannel(sendTo.channel)
          ? sendTo.channel
          : null
        : null;
      const typed = sendTo && channel ? normalizeLoginHelpTarget(channel, sendTo.value) : null;
      if (sendTo && (!channel || !typed))
        throw coded.invalidArgument(
          "people_login_help_invalid_target",
          "Enter the athlete's own email address or their verified phone number",
        );
      // A fresh factor of the guardian's own (an emailed code counts for a member).
      await requireFresh(a, "standard", { enrolled: () => identity.secondFactorEnrolled() });
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `helpAthleteLogin:${req.athleteId}`,
          key: req.idempotencyKey,
        },
        async (): Promise<LoginHelpWire> => {
          const now = new Date();
          const [today, held] = await Promise.all([
            academyToday(a.tenantID, now),
            holdWhileNotLive(a.tenantID),
          ]);
          const c = await checkedFor(a, req.athleteId, today);
          // Identity ends the sessions and removes the passkeys, and refuses a target that is not
          // the account's own before it changes anything.
          const done = await identity.athleteLoginHelp({
            athleteUserId: c.athleteUserId,
            removePasskeys,
            confirm: channel && typed ? { channel, value: typed } : undefined,
          });
          let invite: LoginHelpInviteWire | null = null;
          let inviteNotSent = false;
          if (channel && typed) {
            const made = await makeInvite(a, c, channel, done.email, held, now);
            let went = true;
            if (made.invite.status === "sent") {
              if (channel === "phone")
                went = (await deliverText(a.tenantID, made.invite, made.token)) !== null;
              else await deliver(a.tenantID, made.invite, made.token);
            }
            if (went)
              invite = {
                inviteId: made.invite.id,
                channel,
                status: made.invite.status,
                maskedTo: channel === "phone" ? maskPhone(typed) : maskEmail(done.email),
                expiresAt: made.invite.expiresAt.toISOString(),
              };
            else {
              await withdrawUnsent(a, made.invite.id, now);
              inviteNotSent = true;
            }
            await liveInvite(a.tenantID, c.scopePath, made.invite.id);
          }
          await recordAudit(a, a.tenantID, {
            action: "athlete_login.helped",
            scopePath: c.scopePath,
            target: { type: "athlete", id: c.athleteId, label: null, athleteId: c.athleteId },
            changes: [
              { field: "sessionsEnded", after: String(done.sessionsEnded), class: "public" },
              { field: "passkeysRemoved", after: String(done.passkeysRemoved), class: "public" },
              { field: "invite", after: invite ? invite.channel : "none", class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          try {
            await safety.recordLoginHelp({
              athleteId: c.athleteId,
              passkeysRemoved: done.passkeysRemoved > 0,
              invite: invite !== null,
            });
          } catch (e) {
            // The help stands; the audit line above already records it.
            warn("login help: access-log line not written", {
              error: e instanceof Error ? e.name : "error",
            });
          }
          const d: Done = { passkeys: done.passkeysRemoved > 0, invite: invite !== null };
          const by = (await callerName(a)).replace(/\s+/g, " ").trim().slice(0, 80) || "A guardian";
          const locales = await localesOf([...c.coGuardians, c.athleteUserId]);
          await notifyAll(a.tenantID, [
            ...c.coGuardians.map((g) => ({
              recipientUserId: g,
              kind: "own_login_helped",
              dedupeKey: `own-login-helped:${c.athleteId}:${req.idempotencyKey}:${g}`,
              ...HELP_NOTICE[locales.get(g) ?? "en"].coGuardian(c.firstName, by, d),
              athleteId: c.athleteId,
              data: { athleteId: c.athleteId },
            })),
            {
              recipientUserId: c.athleteUserId,
              kind: "own_login_helped_self",
              dedupeKey: `own-login-helped-self:${c.athleteId}:${req.idempotencyKey}`,
              ...HELP_NOTICE[locales.get(c.athleteUserId) ?? "en"].athlete(by, d),
              athleteId: c.athleteId,
              data: { athleteId: c.athleteId },
            },
          ]);
          return {
            athleteId: c.athleteId,
            sessionsEnded: done.sessionsEnded,
            passkeysRemoved: done.passkeysRemoved,
            invite,
            inviteNotSent,
          };
        },
      );
    }),
);
