import { createHash, randomBytes } from "node:crypto";

import { isEmail, isIsoDate } from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { emailLocale, renderEmail, type EmailLocale } from "@academorix/emails";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, iam, identity, notifications, tenancy } from "~encore/clients";

import { joinLink } from "../../athletes/actions/join-link";

import type { AuthData } from "#lib/auth-data";
import { can, caller, tenantCaller } from "#lib/authz";
import { emailFrameOf } from "#lib/email-frame";
import { envConfig } from "#lib/env-config";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { authAs } from "#lib/synthetic-auth";
import { legacyOpen } from "../../../../../../platform/service-kit/legacy-window";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { loadViewer, visibleAthlete, type Caller } from "../../athletes/services/access.service";
import { recordAudit, recordSystemAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  afterGuardianLinked,
  consentsFrom,
  liveAthlete,
  newLinkStatus,
  renumber,
  resolveGuardian,
  saveGuardian,
  publishAthleteUpdated,
  lockAthletesInOrder,
  retryOnDeadlock,
} from "../../athletes/services/core.service";
import {
  AthleteRow,
  FamilyInviteInboxRow,
  FamilyInviteRow,
  GuardianLinkRow,
  GuardianRow,
  type Athlete,
  type FamilyInviteEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  AWAITING_READMISSION,
  earlierEndView,
  returnConfirmTier,
  returnConfirmTierView,
  returnGateOpen,
  SAFEGUARDING_CONFIRM_PERMISSIONS,
  type EarlierEndView,
  type GuardianEndCause,
  type ReturnConfirmTier,
  type ReturnConfirmTierView,
} from "../../athletes/actions/guardian-return-rule";
import {
  addressMatchedReturnCauses,
  clearAddressKeysOnReturn,
} from "../../athletes/actions/return-hold-address-key";
import { holdWhileNotLive } from "../services/held-rule.service";
import {
  acceptOwnLoginInTx,
  afterOwnLoginAccepted,
  ownLoginAcceptChecks,
} from "../../athletes/actions/own-login-accept";
import { sendInviteText } from "../services/invite-text.service";
import { inviteRef } from "../../athletes/actions/own-login-gate";
import { limitPublic } from "../../crm/services/rate-limit.service";
import { gate } from "../../people/functions/gate.function";
import {
  attestationAuditChange,
  attestationOrRefuse,
  guardianAttestationOn,
  type GuardianAttestationWire,
} from "../../athletes/actions/guardian-attestation";
import { callerName } from "../../athletes/actions/caller-name";

/*
 * Family invites (spec 052, apps/academorix/docs/src/internal/specs/052-athlete-invite/plan.md). A staff-typed guardian
 * address gets a `pending_claim` link and an invite; the person behind the address proves the
 * inbox (magic link / OTP sign-in) and accepts, which turns every pending link of theirs in the
 * academy `active` — or says "This isn't me", which drops the links and tells the academy.
 *
 * The token is `<tenant id>.<random>` (the staff-invite shape): the tenant part only picks the
 * academy whose RLS-bound table is searched; only the SHA-256 of the whole token is stored and
 * the token is never logged. Tenant and user otherwise come from AuthData, never from a body.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

// --- a guardian's return after their access ended (ACA-2769 b1) ------------------------------------

/** The person's open return hold in the caller's academy (RLS), or null. */
async function openReturnHold(
  em: EntityManager,
  userId: string,
): Promise<{ endedAt: Date; endCause: string } | null> {
  const rows = await em.execute<{ ended_at: Date; end_cause: string }[]>(
    `SELECT ended_at, end_cause FROM guardian_return_holds
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND user_id = ?::uuid AND cleared_at IS NULL`,
    [fromPublicId("user", userId)],
  );
  const r = rows[0];
  return r ? { endedAt: new Date(r.ended_at), endCause: r.end_cause } : null;
}

/** The ids (`usr_…`) among `userIds` whose return is held in the caller's academy. */
async function heldUserIds(em: EntityManager, userIds: readonly string[]): Promise<Set<string>> {
  if (!userIds.length) return new Set();
  const rows = await em.execute<{ user_id: string }[]>(
    `SELECT user_id::text AS user_id FROM guardian_return_holds
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND cleared_at IS NULL AND user_id = ANY(?::uuid[])`,
    [`{${userIds.map((u) => fromPublicId("user", u)).join(",")}}`],
  );
  return new Set(rows.map((r) => toPublicId("user", r.user_id) as string));
}

/**
 * Whether the invite may go out or be used now (guardian-return-rule.ts `returnGateOpen`): always
 * for a person whose return is not held; while it is, only once staff confirmed it on this invite.
 */
async function returnGateOf(em: EntityManager, inv: FamilyInviteEntity): Promise<boolean> {
  const held = (await openReturnHold(em, inv.guardianUserId as string)) !== null;
  return returnGateOpen({ held, confirmedAt: inv.readmissionConfirmedAt ?? null });
}

/**
 * Close the person's return hold: they took up an invite staff confirmed. From here identity lets
 * their family membership become active again (core.ts `readmittedAtOf`), and the trigger of
 * migration 32 lets their links become effective. `by` is the staff member who confirmed.
 * ACA-2769 k1 ADDITION 2 (a): the confirmed return also clears the address key at once, on the
 * person's hold and on the deleted account's hold the invite's address matched (closed with it),
 * in the same transaction (return-hold-address-key.ts `clearAddressKeysOnReturn`). This is the only
 * place a hold closes; a declined or revoked invite never comes here, so its hold and key stay
 * until the 12-month window ends.
 */
async function closeReturnHold(
  em: EntityManager,
  inv: FamilyInviteEntity,
  now: Date,
): Promise<void> {
  const userId = inv.guardianUserId as string;
  const by = (inv.readmissionConfirmedBy as string | null | undefined) ?? null;
  await em.execute(
    `UPDATE guardian_return_holds SET cleared_at = ?, cleared_by = ?::uuid
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND user_id = ?::uuid AND cleared_at IS NULL`,
    [now, by ? fromPublicId("user", by) : null, fromPublicId("user", userId)],
  );
  await clearAddressKeysOnReturn(em, inv.tenantId as string, userId, inv.guardianEmail, by, now);
}

/**
 * The tier of the invite's return: the strictest of the invite's snapshot, the person's hold open
 * now and every other open hold the confirmed return will close (k1v). The one place the confirm
 * check and the payload's `confirmTier` read it, so the console is told exactly what the confirm
 * will ask for.
 */
async function returnTierOf(
  em: EntityManager,
  inv: FamilyInviteEntity,
): Promise<ReturnConfirmTier> {
  const open = await openReturnHold(em, inv.guardianUserId as string);
  const closedWithIt = await addressMatchedReturnCauses(
    em,
    inv.tenantId as string,
    inv.guardianUserId as string,
    inv.guardianEmail ?? null,
  );
  return returnConfirmTier(
    inv.readmissionCause ?? null,
    ...(open ? [open.endCause] : []),
    ...closedWithIt,
  );
}

/**
 * Whether anybody in the caller's academy holds a `dsl` grant in force now (iam's own answer, the
 * source safety's rota is kept from). Null when iam can't answer: the payload then says a lead is
 * needed, never that there is none. Presentation only; the confirm checks the confirmer itself.
 */
async function academyHasSafeguardingLead(a: AuthData): Promise<boolean | null> {
  try {
    return (await iam.safeguardingLeadHolders({ authData: a })).userIds.length > 0;
  } catch (e) {
    warn("people: safeguarding lead holders unavailable for a return's confirm tier", {
      code: (e as { code?: string }).code ?? "unknown",
    });
    return null;
  }
}

/**
 * ACA-2769 k1 ADDITION 2 (b), CTO 1 Dec 2026: a return is confirmed in tiers by the earlier end's
 * category (guardian-return-rule.ts `returnConfirmTier`). `guardians.manage` on every child is
 * checked by `managedInvite` for every tier; a `removed` return (or an unknown category; the
 * strictest of the invite's snapshot and the hold open now) also needs one of the DSL rota's keys
 * (`SAFEGUARDING_CONFIRM_PERMISSIONS`: `safeguarding.cases.manage` or `messages.oversee`) on every
 * child. Owner / admin hold them only through a `dsl` grant; front desk alone never does. This is
 * the one endpoint that sets `readmissionConfirmedAt`; the paper confirmation and the acceptance
 * only follow it. ACA-2769 k1v: the tier also counts every other open hold the confirmed return
 * will close (a deleted account's hold the invite's address matches, `clearAddressKeysOnReturn`),
 * so a weaker hold of the person's own never closes a `removed` one behind it.
 */
async function requireReturnConfirmer(
  em: EntityManager,
  a: AuthData,
  inv: FamilyInviteEntity,
  athletes: readonly { scopePath: string }[],
): Promise<void> {
  if ((await returnTierOf(em, inv)) === "standard") return;
  const ok =
    athletes.length > 0 &&
    athletes.every((x) => SAFEGUARDING_CONFIRM_PERMISSIONS.some((k) => can(a, k, x.scopePath)));
  if (!ok)
    throw coded.permissionDenied(
      "people_return_needs_safeguarding_lead",
      "A safeguarding lead must confirm this guardian's return",
    );
}

/**
 * ACA-2769 b1v (SAFEGUARDING): a guardian's return is confirmed by a member of staff signed in as
 * themself, never by an API key, a support session acting for someone, a read-only or purpose-bound
 * credential (a scheduled AI workflow) or a chat channel's approved write: any of those would make
 * the return as silent as the paths the hold closes.
 */
function refuseReturnOnBehalf(a: AuthData): void {
  if (a.actingFor || a.method === "api_key" || a.readOnly === true || a.purpose || a.aiChannelWrite)
    throw coded.permissionDenied(
      "people_return_confirmed_by_staff_themself",
      "Only a member of staff, signed in as themself, can confirm this guardian's return",
    );
}

/** Refused while the person's return is held and staff did not confirm it on this invite. */
const RETURN_NOT_CONFIRMED = () =>
  coded.failedPrecondition(
    "people_failed_precondition",
    "Confirm this guardian's return to the academy first",
  );

export const TTL_DAYS = 7;
export const DAY = 86_400_000;
/** Resends per invite per day. */
const MAX_RESENDS_PER_DAY = 5;
/** An open invite older than this is a family to chase. */
const CHASE_AFTER_MS = 2 * DAY;

export const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export const newToken = (tenantId: string) =>
  `${tenantId}.${randomBytes(32).toString("base64url")}`;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** `m•••@example.com` — enough for the invitee to recognise their own address. */
export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}•••@${domain}`;
}

// Local runs keep the last token per invite so `encore test` can follow the email link.
const devTokens = new Map<string, string>();
const isLocal = () => appMeta().environment.cloud === "local";
/** Tests only (local environment): the token the last email for this invite carried. */
export const devInviteToken = (inviteId: string): string | null =>
  isLocal() ? (devTokens.get(inviteId) ?? null) : null;

// --- wire -------------------------------------------------------------------------------------

export interface InvitePreviewWire {
  inviteId: string;
  academyName: string;
  academyLogoUrl: string | null;
  /** The invited address, masked (`m•••@example.com`). */
  maskedEmail: string;
  /** guardian | athlete_self */
  kind: string;
  expiresAt: string;
}

export interface MyInviteWire extends InvitePreviewWire {
  tenantId: string;
  /** How many children the invite claims (no names before the address is claimed). */
  childCount: number;
}

export interface InviteAcceptedWire {
  inviteId: string;
  tenantId: string;
  athleteIds: string[];
  /** active | pending_confirmation (the account's address isn't verified yet). */
  status: string;
}

export interface FamilyInviteWire {
  id: string;
  /** guardian | athlete_self */
  kind: string;
  /** held | sent | accepted | revoked | expired */
  status: string;
  /** email | paper */
  channel: string;
  guardianUserId: string;
  guardianName: string;
  guardianEmail: string;
  athleteIds: string[];
  athleteNames: string[];
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  resendCount: number;
  paperReason: string | null;
}

export interface GuardianInviteStateWire {
  userId: string;
  name: string;
  /** pending_claim | pending_confirmation | active | suspended */
  linkStatus: string;
  invite: FamilyInviteWire | null;
}

/** The status an invite really has now (an open one past its date is expired). */
const effectiveStatus = (i: FamilyInviteEntity, now = new Date()) =>
  i.status === "sent" && i.expiresAt <= now ? "expired" : i.status;

function inviteWire(
  i: FamilyInviteEntity,
  guardian: { firstName: string; lastName: string } | null,
  names: Map<string, string>,
): FamilyInviteWire {
  const athleteIds = i.athleteIds.map((u) => toPublicId("athlete", u) as string);
  return {
    id: i.id,
    kind: i.kind,
    status: effectiveStatus(i),
    channel: i.channel,
    guardianUserId: i.guardianUserId,
    guardianName: guardian ? `${guardian.firstName} ${guardian.lastName}`.trim() : "",
    guardianEmail: i.guardianEmail,
    athleteIds,
    athleteNames: athleteIds.map((id) => names.get(id) ?? ""),
    createdAt: i.createdAt.toISOString(),
    expiresAt: i.expiresAt.toISOString(),
    acceptedAt: i.acceptedAt?.toISOString() ?? null,
    resendCount: i.resendCount,
    paperReason: i.paperReason ?? null,
  };
}

async function wiresOf(em: EntityManager, invites: FamilyInviteEntity[]) {
  const ids = [...new Set(invites.flatMap((i) => i.athleteIds))].map((u) =>
    toPublicId("athlete", u),
  );
  const athletes = ids.length
    ? await em.find(AthleteRow, { id: { $in: ids as never[] } }, { filters: { scope: false } })
    : [];
  const names = new Map(athletes.map((x) => [x.id as string, `${x.firstName} ${x.lastName}`]));
  const userIds = [...new Set(invites.map((i) => i.guardianUserId as string))];
  const guardians = userIds.length
    ? await em.find(GuardianRow, { userId: { $in: userIds as never[] } })
    : [];
  const g = new Map(guardians.map((x) => [x.userId as string, x]));
  return invites.map((i) => inviteWire(i, g.get(i.guardianUserId) ?? null, names));
}

// --- academy + delivery --------------------------------------------------------------------------

async function academyOf(tenantId: string) {
  const t = (await tenancy.tenantSummaries({ ids: [tenantId] })).tenants[0];
  if (!t || t.status === "suspended") return null;
  return {
    name: t.name,
    logoUrl: t.logoUrl ?? null,
    // #16: the public logo copy is the light logo, else the dark one.
    logoOn: !t.theme?.logo.light && t.theme?.logo.dark ? ("dark" as const) : ("light" as const),
    locale: emailLocale(t.defaultLocale),
  };
}

/**
 * ACA-2776: an invite by text only (a guardian's help sends the athlete's new sign-in invite to the
 * number their own account verified; notifications reads it and decides, as for every invite text).
 * The channel it went by, or null when the academy's texts are off or it could not be queued.
 */
export async function deliverText(
  tenantId: string,
  invite: FamilyInviteEntity,
  token: string,
): Promise<string | null> {
  if (isLocal()) devTokens.set(invite.id, token);
  return sendInviteText(tenantId, invite, await joinUrlFor(token));
}

/** The flag, read per call; unreadable reads off (the path form every app opens). */
async function appLinksInFragment(): Promise<boolean> {
  try {
    return (await config.platformCapabilityFlag({ key: "identity.appLinksInFragment" })).on;
  } catch {
    warn("family invite: the app-links flag is unreadable; it reads off");
    return false;
  }
}

async function joinUrlFor(token: string): Promise<string> {
  return joinLink(envConfig().siteUrl, token, await appLinksInFragment());
}

/** The join email (best effort: a delivery outage never undoes the invite — staff can resend). */
export async function deliver(
  tenantId: string,
  invite: FamilyInviteEntity,
  token: string,
): Promise<void> {
  if (isLocal()) devTokens.set(invite.id, token);
  // ACA-2776: a guardian's help sends the athlete's new sign-in invite by text only, to the number
  // their own account verified (notifications reads it at send time); no email goes.
  if (invite.channel === "sms") {
    await deliverText(tenantId, invite, token);
    return;
  }
  if (invite.channel !== "email") return;
  // NS11: the same link by SMS / WhatsApp where the academy turned it on (notifications decides).
  await sendInviteText(tenantId, invite, await joinUrlFor(token));
  try {
    const academy = (await academyOf(tenantId)) ?? {
      name: "Academorix",
      logoUrl: null,
      logoOn: "light" as const,
      locale: "en" as const,
    };
    const joinUrl = await joinUrlFor(token);
    // #65: the frame (logo pair, palette, footer contact) from tenancy's one branding read.
    const branding = await tenancy
      .brandingFor({ tenantId })
      .then((r) => r.branding)
      .catch(() => null);
    const mail = await renderEmail("family-invite", {
      academy: branding
        ? emailFrameOf(branding)
        : { name: academy.name, logoUrl: academy.logoUrl, logoOn: academy.logoOn },
      joinUrl,
      expiresInDays: TTL_DAYS,
      locale: academy.locale,
      // ACA-2775: an athlete's own login reads as theirs, not as a guardian's.
      forAthlete: invite.kind === "athlete_self",
    });
    const r = await notifications.sendTransactionalEmail({
      to: invite.guardianEmail,
      ...mail,
      // A resend carries a new token, so it is a new message.
      idempotencyKey: `family-invite-${invite.id}-${hash(token).slice(0, 16)}`,
      // Mail for an academy's family: the academy sender (sending subdomain), not account mail.
      // Replies go to the academy's verified reply-to (the branding read above); none: the root.
      sender: "academy",
      replyTo: branding?.email.replyTo ?? undefined,
    });
    if (r.status !== "sent")
      warn("family invite email not sent", { status: r.status, invite: invite.id });
  } catch (e) {
    warn("family invite email failed", {
      invite: invite.id,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

/** In-app notices (best effort). The tenant comes from a system AuthData for this academy. */
async function notify(
  tenantId: string,
  intents: {
    recipientUserId: string;
    kind: string;
    dedupeKey: string;
    title: string;
    body: string;
    athleteId?: string | null;
    data: Record<string, string>;
  }[],
): Promise<void> {
  if (!intents.length) return;
  try {
    await notifications.emitIntents(
      { intents: intents.map((i) => ({ category: "account", athleteId: null, ...i })) },
      { authData: authAs({ tenantID: tenantId, name: "Family invites" }) },
    );
  } catch (e) {
    warn("family invite notice not delivered", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

/** The family-invite notices per language, all fifteen (LANG-L04: the twelve beyond en / ar / ru stay Beta until read). */
const NOTICE = {
  en: {
    newGuardian: (name: string, child: string) => ({
      title: "New guardian added",
      body: `${name} is now a guardian of ${child}.`,
    }),
    declined: () => ({
      title: "A family invite was declined",
      body: "The person at the address you entered says it isn't them. Check the guardian's email.",
    }),
  },
  ar: {
    newGuardian: (name: string, child: string) => ({
      title: "تمت إضافة وليّ أمر",
      body: `أصبح ${name} وليّ أمر ${child}.`,
    }),
    declined: () => ({
      title: "رُفضت دعوة عائلة",
      body: "يقول صاحب العنوان الذي أدخلته إنه ليس المقصود. تحقّق من بريد وليّ الأمر.",
    }),
  },
  ru: {
    newGuardian: (name: string, child: string) => ({
      title: "Добавлен опекун",
      body: `${name} теперь опекун: ${child}.`,
    }),
    declined: () => ({
      title: "Приглашение семьи отклонено",
      body: "Владелец указанного адреса сообщает, что это не он. Проверьте email опекуна.",
    }),
  },
  hi: {
    newGuardian: (name: string, child: string) => ({
      title: "नया अभिभावक जोड़ा गया",
      body: `${name} अब ${child} के अभिभावक हैं।`,
    }),
    declined: () => ({
      title: "परिवार का एक आमंत्रण अस्वीकार हुआ",
      body: "आपके दर्ज किए गए पते वाले व्यक्ति का कहना है कि यह वे नहीं हैं। अभिभावक का ईमेल जाँचें।",
    }),
  },
  ur: {
    newGuardian: (name: string, child: string) => ({
      title: "نیا سرپرست شامل کیا گیا",
      body: `${name} اب ${child} کے سرپرست ہیں۔`,
    }),
    declined: () => ({
      title: "خاندان کی ایک دعوت مسترد ہو گئی",
      body: "آپ کے درج کردہ پتے والے شخص کا کہنا ہے کہ یہ وہ نہیں ہیں۔ سرپرست کی ای میل چیک کریں۔",
    }),
  },
  bn: {
    newGuardian: (name: string, child: string) => ({
      title: "নতুন অভিভাবক যোগ হয়েছে",
      body: `${name} এখন ${child}-এর অভিভাবক।`,
    }),
    declined: () => ({
      title: "একটি পারিবারিক আমন্ত্রণ প্রত্যাখ্যাত হয়েছে",
      body: "আপনার দেওয়া ঠিকানার মানুষটি বলছেন এটি তিনি নন। অভিভাবকের ইমেল যাচাই করুন।",
    }),
  },
  ml: {
    newGuardian: (name: string, child: string) => ({
      title: "പുതിയ രക്ഷിതാവിനെ ചേർത്തു",
      body: `${name} ഇപ്പോൾ ${child}-ന്റെ രക്ഷിതാവാണ്.`,
    }),
    declined: () => ({
      title: "ഒരു കുടുംബ ക്ഷണം നിരസിച്ചു",
      body: "നിങ്ങൾ നൽകിയ വിലാസത്തിലെ വ്യക്തി അത് താനല്ലെന്ന് പറയുന്നു. രക്ഷിതാവിന്റെ ഇമെയിൽ പരിശോധിക്കുക.",
    }),
  },
  fil: {
    newGuardian: (name: string, child: string) => ({
      title: "May bagong guardian",
      body: `Guardian na ngayon si ${name} ni ${child}.`,
    }),
    declined: () => ({
      title: "Tinanggihan ang isang family invite",
      body: "Sinasabi ng tao sa address na inilagay mo na hindi siya iyon. Tingnan ang email ng guardian.",
    }),
  },
  fa: {
    newGuardian: (name: string, child: string) => ({
      title: "سرپرست جدید افزوده شد",
      body: `${name} اکنون سرپرست ${child} است.`,
    }),
    declined: () => ({
      title: "یک دعوت خانوادگی رد شد",
      body: "صاحب نشانی‌ای که وارد کردید می‌گوید او نیست. ایمیل سرپرست را بررسی کنید.",
    }),
  },
  "zh-Hans": {
    newGuardian: (name: string, child: string) => ({
      title: "已添加新监护人",
      body: `${name} 现在是 ${child} 的监护人。`,
    }),
    declined: () => ({
      title: "一份家庭邀请被拒绝",
      body: "您填写的地址的主人表示不是本人。请检查监护人的邮箱。",
    }),
  },
  fr: {
    newGuardian: (name: string, child: string) => ({
      title: "Nouveau responsable ajouté",
      body: `${name} est désormais responsable de ${child}.`,
    }),
    declined: () => ({
      title: "Une invitation famille a été refusée",
      body: "La personne à l'adresse saisie indique que ce n'est pas elle. Vérifiez l'e-mail du responsable.",
    }),
  },
  es: {
    newGuardian: (name: string, child: string) => ({
      title: "Nuevo tutor añadido",
      body: `${name} es ahora tutor de ${child}.`,
    }),
    declined: () => ({
      title: "Se rechazó una invitación familiar",
      body: "La persona de la dirección que indicó dice que no es ella. Revise el correo del tutor.",
    }),
  },
  "pt-BR": {
    newGuardian: (name: string, child: string) => ({
      title: "Novo responsável adicionado",
      body: `${name} agora é responsável por ${child}.`,
    }),
    declined: () => ({
      title: "Um convite de família foi recusado",
      body: "A pessoa no endereço informado diz que não é ela. Confira o e-mail do responsável.",
    }),
  },
  de: {
    newGuardian: (name: string, child: string) => ({
      title: "Neuer Erziehungsberechtigter hinzugefügt",
      body: `${name} ist jetzt erziehungsberechtigt für ${child}.`,
    }),
    declined: () => ({
      title: "Eine Familieneinladung wurde abgelehnt",
      body: "Die Person unter der eingegebenen Adresse sagt, dass sie es nicht ist. Prüfen Sie die E-Mail-Adresse des Erziehungsberechtigten.",
    }),
  },
  tr: {
    newGuardian: (name: string, child: string) => ({
      title: "Yeni veli eklendi",
      body: `${name} artık ${child} için veli.`,
    }),
    declined: () => ({
      title: "Bir aile daveti reddedildi",
      body: "Girdiğiniz adresteki kişi kendisi olmadığını söylüyor. Velinin e-posta adresini kontrol edin.",
    }),
  },
} as const satisfies Record<EmailLocale, unknown>;

async function localesOf(userIds: string[]): Promise<Map<string, keyof typeof NOTICE>> {
  const out = new Map<string, keyof typeof NOTICE>();
  if (!userIds.length) return out;
  const { contacts } = await identity.contacts({ userIds }).catch(() => ({ contacts: [] }));
  for (const c of contacts as { userId: string; locale: string | null }[])
    out.set(c.userId, emailLocale(c.locale));
  return out;
}

// --- creating invites ------------------------------------------------------------------------------

/**
 * Invite every `pending_claim` guardian of the athlete (after-commit). A guardian with an open
 * invite in this academy gets the child added to it — one email per family, not per child.
 */
export async function inviteGuardians(
  tenantId: string,
  athleteId: string,
  by: { userId: string | null; name: string },
  a: AuthData | null = null,
  opts: { hold?: boolean } = {},
): Promise<void> {
  // V6: while the academy is not live every family invite is held, whatever the import said.
  const hold = opts.hold === true || (await holdWhileNotLive(tenantId));
  const orm = await getOrm();
  const now = new Date();
  const made = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const athlete = await em.findOne(
      AthleteRow,
      { id: athleteId as never },
      { filters: { scope: false } },
    );
    if (!athlete) return [];
    const links = await em.find(GuardianLinkRow, {
      athleteId: athleteId as never,
      status: "pending_claim",
    });
    const uuid = fromPublicId("athlete", athleteId);
    const out: {
      invite: FamilyInviteEntity;
      token: string;
      athlete: Athlete;
      awaiting: boolean;
    }[] = [];
    for (const l of links) {
      const g = await em.findOne(GuardianRow, { userId: l.userId });
      if (!g) continue;
      // ACA-2769 b1: the person's access here ended. Their invite waits for staff to confirm the
      // return (no email, no usable token); a second child joins the one already waiting.
      const returnHold = await openReturnHold(em, l.userId as string);
      if (returnHold) {
        const waiting = await em.findOne(FamilyInviteRow, {
          guardianUserId: l.userId,
          kind: "guardian",
          status: AWAITING_READMISSION,
        });
        if (waiting) {
          if (!waiting.athleteIds.includes(uuid)) {
            waiting.athleteIds = [...waiting.athleteIds, uuid];
            waiting.updatedAt = now;
          }
          continue;
        }
        const invite = em.create(FamilyInviteRow, {
          id: newInviteId(),
          tenantId: tenantId as never,
          kind: "guardian",
          athleteIds: [uuid],
          guardianUserId: l.userId,
          guardianEmail: g.email,
          channel: "email",
          // Never usable: confirming the return mints the token that goes out.
          tokenHash: hash(newToken(tenantId)),
          expiresAt: new Date(now.getTime() + TTL_DAYS * DAY),
          status: AWAITING_READMISSION,
          resendCount: 0,
          resendDay: null,
          paperReason: null,
          createdBy: (by.userId ?? null) as never,
          createdAt: now,
          updatedAt: now,
          acceptedAt: null,
          revokedAt: null,
          guardianAttestation: null,
          readmissionEndedAt: returnHold.endedAt,
          readmissionCause: returnHold.endCause,
        });
        out.push({ invite, token: "", athlete, awaiting: true });
        continue;
      }
      const open = await em.findOne(FamilyInviteRow, {
        guardianUserId: l.userId,
        kind: "guardian",
        // A held import joins the family's open invite (held or sent); a normal one never
        // folds a child into an invite that nobody has sent.
        status: hold ? { $in: ["sent", "held"] } : "sent",
        expiresAt: { $gt: now },
      });
      if (open) {
        if (!open.athleteIds.includes(uuid)) {
          open.athleteIds = [...open.athleteIds, uuid];
          open.updatedAt = now;
        }
        continue;
      }
      const token = newToken(tenantId);
      const invite = em.create(FamilyInviteRow, {
        id: newInviteId(),
        tenantId: tenantId as never,
        kind: "guardian",
        athleteIds: [uuid],
        guardianUserId: l.userId,
        guardianEmail: g.email,
        channel: "email",
        tokenHash: hash(token),
        expiresAt: new Date(now.getTime() + TTL_DAYS * DAY),
        // Held: no email, and the token above is thrown away; sending mints a fresh one.
        status: hold ? "held" : "sent",
        resendCount: 0,
        resendDay: null,
        paperReason: null,
        createdBy: (by.userId ?? null) as never,
        createdAt: now,
        updatedAt: now,
        acceptedAt: null,
        revokedAt: null,
        guardianAttestation: null,
      });
      em.create(FamilyInviteInboxRow, {
        inviteId: invite.id,
        tenantId: tenantId as never,
        userId: l.userId,
      });
      out.push({ invite, token, athlete, awaiting: false });
    }
    await em.flush();
    return out;
  });
  for (const m of made) {
    if (m.awaiting) {
      const audit = {
        action: "family_invite.awaiting_readmission",
        scopePath: m.athlete.scopePath,
        target: { type: "family_invite", id: m.invite.id, label: null, athleteId },
        changes: [
          { field: "guardianUserId", after: m.invite.guardianUserId, class: "internal" as const },
          { field: "status", after: AWAITING_READMISSION, class: "public" as const },
        ],
      };
      if (a) await recordAudit(a, tenantId, audit);
      else await recordSystemAudit(tenantId, by.name || "Family invites", audit);
      await liveInvite(tenantId, m.athlete.scopePath, m.invite.id);
      continue;
    }
    if (hold) {
      await liveInvite(tenantId, m.athlete.scopePath, m.invite.id);
      continue;
    }
    await deliver(tenantId, m.invite, m.token);
    const audit = {
      action: "family_invite.sent",
      scopePath: m.athlete.scopePath,
      target: { type: "family_invite", id: m.invite.id, label: null, athleteId },
      changes: [
        { field: "guardianUserId", after: m.invite.guardianUserId, class: "internal" as const },
        { field: "channel", after: m.invite.channel, class: "public" as const },
      ],
    };
    if (a) await recordAudit(a, tenantId, audit);
    else await recordSystemAudit(tenantId, by.name || "Family invites", audit);
    await liveInvite(tenantId, m.athlete.scopePath, m.invite.id);
  }
}

const newInviteId = () => newPublicId("familyInvite") as string;

/** Live: invite chips and the families-to-chase list refresh (ids only). */
export function liveInvite(tenantId: string, scopePath: string, inviteId: string): Promise<void> {
  return announce(
    recordChanged.publish(recordChange(tenantId, scopePath, "family_invite", inviteId, "update")),
  );
}

/** A child left a guardian (link removed): drop it from their open invite; empty → revoked. */
export async function dropFromInvites(
  em: EntityManager,
  athleteId: string,
  userId: string,
): Promise<void> {
  const uuid = fromPublicId("athlete", athleteId);
  const open = await em.find(FamilyInviteRow, {
    guardianUserId: userId as never,
    status: { $in: ["sent", "held"] },
  });
  for (const i of open) {
    if (!i.athleteIds.includes(uuid)) continue;
    i.athleteIds = i.athleteIds.filter((x) => x !== uuid);
    i.updatedAt = new Date();
    if (!i.athleteIds.length) {
      i.status = "revoked";
      i.revokedAt = new Date();
      await em.nativeDelete(FamilyInviteInboxRow, { inviteId: i.id });
    }
  }
}

// --- public preview -------------------------------------------------------------------------------

function tenantOfToken(token: string): string {
  const [tenantPart, secret] = token.split(".");
  if (!tenantPart || !secret) throw coded.notFound("people_invite_not_found", "invite not found");
  try {
    fromPublicId("tenant", tenantPart);
  } catch {
    throw coded.notFound("people_invite_not_found", "invite not found");
  }
  return tenantPart;
}

/** The preview of an open invite, by its token; unknown, expired, revoked or used → not_found. */
async function inviteByToken(token: string): Promise<InvitePreviewWire> {
  const tenantId = tenantOfToken(token);
  await limitPublic(tenantId, "invite");
  const academy = await academyOf(tenantId);
  if (!academy) throw coded.notFound("people_invite_not_found", "invite not found");
  const inv = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.findOne(FamilyInviteRow, { tokenHash: hash(token) }),
  );
  if (!inv || effectiveStatus(inv) !== "sent")
    throw coded.notFound("people_invite_not_found", "invite not found");
  return {
    inviteId: inv.id,
    academyName: academy.name,
    academyLogoUrl: academy.logoUrl,
    maskedEmail: maskEmail(inv.guardianEmail),
    kind: inv.kind,
    expiresAt: inv.expiresAt.toISOString(),
  };
}

/**
 * `POST /people/invites/preview` — what the join page shows before sign-in: the academy and the
 * masked address. The token travels in the BODY, never the path (ACA-2952 R1: an API path lands in
 * request logs and traces). Public by design (the invitee has no account yet); rate-limited per
 * network; never a child's data. A read: it changes nothing. Unknown, expired, revoked or used →
 * not_found. `sensitive`: the token is redacted from the request's trace (ACA-2952 v2).
 */
export const previewFamilyInvite = api(
  { expose: true, auth: false, method: "POST", path: "/people/invites/preview", sensitive: true },
  async ({ token }: { token: string }): Promise<InvitePreviewWire> =>
    guard(() => inviteByToken(token)),
);

/**
 * The words of the legacy GET once the body form is the only one: a redirect hint, never the data.
 * Exported for tests.
 */
export const PREVIEW_MOVED =
  "This invite preview moved to POST /people/invites/preview (token in the body): update the app.";

/**
 * `GET /people/invites/preview/:token` — LEGACY (ACA-2952 R1), for app builds released before the
 * body form, which read a path link (`/join/<token>`) and call this. The window: while the platform
 * flag `identity.appLinksInFragment` is OFF (production until the app that reads the fragment and
 * calls the POST is out), emails still carry `/join/<token>` and older apps still open it, so this
 * answers as before. Once the flag is ON it answers ONLY a redirect hint (`failed_precondition`,
 * PREVIEW_MOVED), never the academy or the address. Trace leak f2: whatever the flag, the window
 * ends on 2026-12-15 (lib/legacy-window.ts `invitePreview`, policy `tokenPaths.legacy`); after it the
 * row answers only the hint and the route is deleted. While the flag is OFF in production it still
 * answers the preview (the released app reads only this path): the flag is the production gate. The
 * path it is called on is recorded by Encore: its trace sampling is 0% for the window
 * (apps/academorix/docs/src/internal/runbooks/trace-leak-legacy-rows.md).
 */
export const previewFamilyInviteByPath = api(
  {
    expose: true,
    auth: false,
    method: "GET",
    path: "/people/invites/preview/:token",
    sensitive: true,
  },
  async ({ token }: { token: string }): Promise<InvitePreviewWire> =>
    guard(async () => {
      if (!legacyOpen("invitePreview") || (await appLinksInFragment()))
        throw coded.failedPrecondition("people_invite_not_found", PREVIEW_MOVED);
      return inviteByToken(token);
    }),
);

// --- the invitee --------------------------------------------------------------------------------------

async function routeOf(inviteId: string, userId: string): Promise<string> {
  try {
    fromPublicId("familyInvite", inviteId);
  } catch {
    throw coded.notFound("people_invite_not_found", "invite not found");
  }
  const orm = await getOrm();
  // guard-queries: global family_invite_inbox is global by design (ids only): which academy holds an invite for which user.
  const r = await orm.em.fork().findOne(FamilyInviteInboxRow, { inviteId: inviteId as never });
  if (!r || r.userId !== userId)
    throw coded.notFound("people_invite_not_found", "invite not found");
  return r.tenantId as string;
}

/** `GET /people/invites/mine` — the signed-in account's open invites, across academies. */
export const myFamilyInvites = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/invites/mine" },
  async (): Promise<{ invites: MyInviteWire[] }> =>
    guard(async () => {
      const a = caller();
      const orm = await getOrm();
      // guard-queries: global family_invite_inbox is global by design (ids only): which academy holds an invite for which user.
      const routes = await orm.em
        .fork()
        .find(FamilyInviteInboxRow, { userId: a.userID as never }, { limit: 50 });
      const out: MyInviteWire[] = [];
      for (const tenantId of new Set(routes.map((r) => r.tenantId as string))) {
        const academy = await academyOf(tenantId);
        if (!academy) continue;
        const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
          em.find(FamilyInviteRow, {
            guardianUserId: a.userID as never,
            status: "sent",
            expiresAt: { $gt: new Date() },
          }),
        );
        for (const i of rows)
          out.push({
            inviteId: i.id,
            tenantId,
            academyName: academy.name,
            academyLogoUrl: academy.logoUrl,
            maskedEmail: maskEmail(i.guardianEmail),
            kind: i.kind,
            expiresAt: i.expiresAt.toISOString(),
            childCount: i.athleteIds.length,
          });
      }
      return { invites: out };
    }),
);

interface AcceptRequest extends Idem {
  id: string;
  /** Optional proof: one of the children's dates of birth (YYYY-MM-DD). */
  dateOfBirth?: string;
  /**
   * ACA-2550: the guardian's "I am 18 or older and can act for this child" (`GUARDIAN_ATTESTATION_TEXT`,
   * both ticked, and the text version shown). When the acceptance claims a guardian link: required
   * while `people.guardianAttestation` is on, stored as evidence whenever valid. An own login that
   * claims no guardian link is never asked.
   */
  guardianAttestation?: GuardianAttestationWire | null;
}

/**
 * `PUT /people/invites/:id/accept` — the invitee claims. Only the account the invite was made
 * for (the address's account, signed in through the emailed code / link) — anyone else is
 * not_found. Every pending link of theirs in the academy (siblings too) is claimed: `active`
 * when the address is verified, else `pending_confirmation` until it is. Idempotent.
 */
export const acceptFamilyInvite = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/people/invites/:id/accept" },
  async (req: AcceptRequest): Promise<InviteAcceptedWire> =>
    guard(async () => {
      const a = caller();
      const tenantId = await routeOf(req.id, a.userID);
      if (req.dateOfBirth && !isIsoDate(req.dateOfBirth))
        throw coded.invalidArgument(
          "people_dateofbirth_must_be_yyyy_mm_dd",
          "dateOfBirth must be YYYY-MM-DD",
        );
      const attestationRequired = await guardianAttestationOn();
      return idempotent(
        idempotencyStore,
        {
          tenant: tenantId,
          actor: idempotencyActor(a),
          op: `acceptFamilyInvite:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const bound: AuthData & { tenantID: string } = { ...a, tenantID: tenantId };
          const now = new Date();
          // ACA-2775: an athlete's own login is checked against the academy's age rule on its own
          // day; read before the transaction (no RPC while rows are locked).
          const kind = await withTenant(orm, bound, (em) =>
            em.findOne(FamilyInviteRow, { id: inviteRef(req.id) }),
          ).then((i) => i?.kind ?? null);
          const ownLogin =
            kind === "athlete_self" ? await ownLoginAcceptChecks(tenantId, now) : null;
          const { inv, fresh, scopePath, self, linked } = await retryOnDeadlock(() =>
            withTenant(orm, bound, async (em) => {
              const invite = await em.findOne(FamilyInviteRow, { id: req.id as never });
              if (!invite || invite.guardianUserId !== a.userID)
                throw coded.notFound("people_invite_not_found", "invite not found");
              const athletes = await em.find(
                AthleteRow,
                { id: { $in: invite.athleteIds.map((u) => toPublicId("athlete", u)) as never[] } },
                { filters: { scope: false } },
              );
              const athletesScope = athletes[0]?.scopePath ?? "";
              if (invite.kind === "athlete_self" && !ownLogin)
                throw coded.notFound("people_invite_not_found", "invite not found");
              if (invite.status === "accepted")
                return {
                  inv: invite,
                  fresh: false,
                  scopePath: athletesScope,
                  self: null,
                  linked: false,
                };
              if (effectiveStatus(invite, now) !== "sent") {
                if (invite.status === "sent") {
                  invite.status = "expired";
                  invite.updatedAt = now;
                  await em.flush();
                }
                throw coded.notFound("people_invite_not_found", "invite not found");
              }
              // ACA-2769 b1: the person's access here ended. Only an invite staff confirmed brings
              // them back, and taking it up closes the hold (value-free not_found otherwise).
              if (invite.kind === "guardian" && !(await returnGateOf(em, invite)))
                throw coded.notFound("people_invite_not_found", "invite not found");
              // ACA-2550: accepting claims every pending guardian link of this address here, so an
              // acceptance that claims any (a guardian invite, or an own-login invite with guardian
              // links pending) needs the 18+ and authority attestation while the flag is on: refused
              // after not_found (nothing leaks) and before anything is written. The evidence goes on
              // every invite this acceptance claims.
              const claimsGuardian =
                invite.kind === "guardian" ||
                (await em.count(GuardianLinkRow, {
                  userId: a.userID as never,
                  status: "pending_claim",
                })) > 0;
              const attestation = claimsGuardian
                ? attestationOrRefuse(
                    req.guardianAttestation,
                    attestationRequired,
                    a.userID,
                    "family_invite",
                    now,
                  )
                : null;
              const needsDob = invite.kind === "athlete_self";
              if (needsDob && !req.dateOfBirth)
                throw coded.invalidArgument(
                  "people_enter_your_date_of_birth",
                  "Enter your date of birth to confirm it's you",
                );
              if (req.dateOfBirth && !athletes.some((x) => x.dateOfBirth === req.dateOfBirth))
                throw coded.invalidArgument(
                  "people_that_date_of_birth_does_not",
                  "That date of birth doesn't match our records",
                );
              // ACA-2775: the athlete's own login is linked, never a guardian link claimed.
              if (needsDob && ownLogin) {
                const own = await acceptOwnLoginInTx(em, invite, athletes, a.userID, ownLogin, now);
                return {
                  inv: invite,
                  fresh: true,
                  scopePath: athletesScope,
                  self: own.athlete,
                  linked: own.linked,
                };
              }
              // Every pending claim of this address here — siblings invited separately too. Their
              // athlete rows are locked in id order first (a link write locks its athlete row).
              if (invite.readmissionConfirmedAt) await closeReturnHold(em, invite, now);
              const pending = await em.find(GuardianLinkRow, {
                userId: a.userID as never,
                status: "pending_claim",
              });
              await lockAthletesInOrder(em, [
                ...new Set(pending.map((l) => l.athleteId as string)),
              ]);
              await em.nativeUpdate(
                GuardianLinkRow,
                { userId: a.userID as never, status: "pending_claim" },
                { status: "pending_confirmation", updatedAt: now },
              );
              const open = await em.find(FamilyInviteRow, {
                guardianUserId: a.userID as never,
                status: "sent",
              });
              for (const o of open) {
                o.status = "accepted";
                o.acceptedAt = now;
                o.updatedAt = now;
                if (attestation) o.guardianAttestation = attestation;
              }
              await em.flush();
              return {
                inv: invite,
                fresh: true,
                scopePath: athletesScope,
                self: null,
                linked: false,
              };
            }),
          );
          if (inv.kind === "athlete_self") {
            if (fresh && self) {
              // ACA-2776: a guardian's help re-invites the login the athlete already has (not linked anew).
              await afterOwnLoginAccepted(a, tenantId, inv, self, req.idempotencyKey, linked);
              await liveInvite(tenantId, self.scopePath, inv.id);
            }
            return {
              inviteId: inv.id,
              tenantId,
              athleteIds: inv.athleteIds.map((u) => toPublicId("athlete", u)),
              status: "active",
            };
          }
          if (fresh) {
            const activated = await confirmLinks(tenantId, a.userID);
            await alertCoGuardians(tenantId, a.userID, activated);
            await recordAudit(bound, tenantId, {
              action: "family_invite.accepted",
              scopePath,
              target: { type: "family_invite", id: inv.id, label: null },
              changes: [
                { field: "children", after: inv.athleteIds.length, class: "internal" },
                // ACA-2550: the attestation text version agreed to (who and when are the audit's own).
                ...attestationAuditChange(inv.guardianAttestation),
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await liveInvite(tenantId, scopePath, inv.id);
          }
          const links = await withTenant(orm, bound, (em) =>
            em.find(GuardianLinkRow, {
              userId: a.userID as never,
              athleteId: { $in: inv.athleteIds.map((u) => toPublicId("athlete", u)) as never[] },
            }),
          );
          return {
            inviteId: inv.id,
            tenantId,
            athleteIds: inv.athleteIds.map((u) => toPublicId("athlete", u) as string),
            status:
              links.length && links.every((l) => l.status === "active")
                ? "active"
                : "pending_confirmation",
          };
        },
      );
    }),
);

/**
 * Make the user's confirmable links effective (afterGuardianLinked: membership, events, the
 * pending → active flip when the address is verified). Returns the athletes that are now active.
 */
async function confirmLinks(tenantId: string, userId: string): Promise<string[]> {
  const orm = await getOrm();
  const links = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(GuardianLinkRow, { userId: userId as never, status: "pending_confirmation" }),
  );
  const out: string[] = [];
  for (const l of links)
    if (await afterGuardianLinked(tenantId, l.athleteId as string, userId, "linked"))
      out.push(l.athleteId as string);
  return out;
}

/** "New guardian": the child's other active guardians hear the newcomer's name (and nothing else). */
async function alertCoGuardians(tenantId: string, userId: string, athleteIds: string[]) {
  if (!athleteIds.length) return;
  const orm = await getOrm();
  const { me, others, kids } = await withTenant(orm, { tenantID: tenantId }, async (em) => ({
    me: await em.findOne(GuardianRow, { userId: userId as never }),
    others: await em.find(GuardianLinkRow, {
      athleteId: { $in: athleteIds as never[] },
      status: "active",
      userId: { $ne: userId as never },
    }),
    kids: await em.find(
      AthleteRow,
      { id: { $in: athleteIds as never[] } },
      { filters: { scope: false } },
    ),
  }));
  if (!me || !others.length) return;
  const name = `${me.firstName} ${me.lastName}`.trim();
  const child = new Map(kids.map((k) => [k.id as string, k.firstName]));
  const locales = await localesOf([...new Set(others.map((o) => o.userId as string))]);
  await notify(
    tenantId,
    others.map((o) => {
      const n = NOTICE[locales.get(o.userId as string) ?? "en"].newGuardian(
        name,
        child.get(o.athleteId as string) ?? "",
      );
      return {
        recipientUserId: o.userId as string,
        kind: "guardian_added",
        dedupeKey: `guardian-added:${o.athleteId}:${userId}:${o.userId}`,
        athleteId: o.athleteId as string,
        ...n,
        data: { athleteId: o.athleteId as string },
      };
    }),
  );
}

/**
 * `PUT /people/invites/:id/decline` — "This isn't me". The invite is revoked, the pending links
 * made for this address are removed (the child is no longer tied to a stranger's account) and
 * the staff member who sent it is told. Idempotent.
 */
export const declineFamilyInvite = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/people/invites/:id/decline" },
  async (req: Idem & { id: string }): Promise<{ declined: boolean }> =>
    guard(async () => {
      const a = caller();
      const tenantId = await routeOf(req.id, a.userID);
      return idempotent(
        idempotencyStore,
        {
          tenant: tenantId,
          actor: idempotencyActor(a),
          op: `declineFamilyInvite:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const bound: AuthData & { tenantID: string } = { ...a, tenantID: tenantId };
          const now = new Date();
          const r = await retryOnDeadlock(() =>
            withTenant(orm, bound, async (em) => {
              const inv = await em.findOne(FamilyInviteRow, { id: req.id as never });
              if (!inv || inv.guardianUserId !== a.userID)
                throw coded.notFound("people_invite_not_found", "invite not found");
              if (inv.status === "accepted" || inv.status === "revoked")
                throw coded.notFound("people_invite_not_found", "invite not found");
              const declinedReturn = inv.status === AWAITING_READMISSION;
              inv.status = "revoked";
              inv.revokedAt = now;
              inv.updatedAt = now;
              const athleteIds = inv.athleteIds.map((u) => toPublicId("athlete", u) as string);
              await lockAthletesInOrder(em, athleteIds);
              let scopePath = "";
              const unlinked: string[] = [];
              for (const athleteId of athleteIds) {
                const links = await em.find(GuardianLinkRow, { athleteId: athleteId as never });
                const mine = links.find(
                  (l) => l.userId === a.userID && l.status === "pending_claim",
                );
                if (!mine) continue;
                unlinked.push(athleteId);
                em.remove(mine);
                renumber(links.filter((l) => l !== mine));
                const x = await em.findOne(
                  AthleteRow,
                  { id: athleteId as never },
                  { filters: { scope: false } },
                );
                scopePath ||= x?.scopePath ?? "";
              }
              await em.nativeDelete(FamilyInviteInboxRow, { inviteId: inv.id });
              await em.flush();
              // No child left here: the contact record held an address that isn't theirs.
              if ((await em.count(GuardianLinkRow, { userId: a.userID as never })) === 0)
                await em.nativeDelete(GuardianRow, { userId: a.userID as never });
              return { inv, scopePath, unlinked, declinedReturn };
            }),
          );
          // A removed link changes the athlete's snapshot (photo consent): publish after commit.
          for (const athleteId of r.unlinked) await publishAthleteUpdated(tenantId, athleteId);
          await recordAudit(bound, tenantId, {
            action: "family_invite.declined",
            scopePath: r.scopePath,
            target: { type: "family_invite", id: r.inv.id, label: null },
            changes: [{ field: "children", after: r.inv.athleteIds.length, class: "internal" }],
            reason: "This isn't me",
            idempotencyKey: req.idempotencyKey,
          });
          if (r.declinedReturn)
            await auditReadmissionDeclined(bound, tenantId, r.inv, r.scopePath, req.idempotencyKey);
          await liveInvite(tenantId, r.scopePath, r.inv.id);
          const staff = r.inv.createdBy as string | null;
          if (staff) {
            const locale = (await localesOf([staff])).get(staff) ?? "en";
            await notify(tenantId, [
              {
                recipientUserId: staff,
                kind: "family_invite_declined",
                dedupeKey: `family-invite-declined:${r.inv.id}`,
                ...NOTICE[locale].declined(),
                data: { inviteId: r.inv.id },
              },
            ]);
          }
          return { declined: true };
        },
      );
    }),
);

// --- staff ------------------------------------------------------------------------------------------

/** The invite, when the caller manages guardians of every child on it (else not_found / denied). */
async function managedInvite(em: EntityManager, a: Caller, id: string) {
  try {
    fromPublicId("familyInvite", id);
  } catch {
    throw coded.notFound("people_invite_not_found", "invite not found");
  }
  const inv = await em.findOne(FamilyInviteRow, { id: id as never });
  if (!inv) throw coded.notFound("people_invite_not_found", "invite not found");
  const v = await loadViewer(em, a);
  const athletes: Athlete[] = [];
  for (const u of inv.athleteIds) {
    const { athlete } = await visibleAthlete(em, v, toPublicId("athlete", u));
    if (!can(a, "guardians.manage", athlete.scopePath))
      throw coded.permissionDenied(
        "people_your_role_cannot_manage_guardians",
        "your role can't manage guardians",
      );
    athletes.push(athlete);
  }
  return { inv, athletes, scopePath: athletes[0]?.scopePath ?? "" };
}

/** `GET /people/athletes/:athleteId/invites` — the onboarding chip: each guardian's claim state. */
export const athleteInvites = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/people/athletes/:athleteId/invites",
  },
  async ({ athleteId }: { athleteId: string }): Promise<{ guardians: GuardianInviteStateWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("families", a.tenantID);
      return withTenant(await getOrm(), a, async (em) => {
        const v = await loadViewer(em, a);
        const { athlete } = await visibleAthlete(em, v, athleteId);
        if (!can(a, "guardians.manage", athlete.scopePath))
          throw coded.permissionDenied(
            "people_your_role_cannot_manage_guardians",
            "your role can't manage guardians",
          );
        const links = await em.find(
          GuardianLinkRow,
          { athleteId: athlete.id as never },
          { orderBy: { order: "asc" } },
        );
        const uuid = fromPublicId("athlete", athlete.id);
        const invites = links.length
          ? await em.find(
              FamilyInviteRow,
              { guardianUserId: { $in: links.map((l) => l.userId) as never[] } },
              { orderBy: { createdAt: "desc" } },
            )
          : [];
        const mine = invites.filter((i) => i.athleteIds.includes(uuid));
        const wires = await wiresOf(em, mine);
        const guardians = await em.find(GuardianRow, {
          userId: { $in: links.map((l) => l.userId) as never[] },
        });
        return {
          guardians: links.map((l) => {
            const g = guardians.find((x) => x.userId === l.userId);
            return {
              userId: l.userId as string,
              name: g ? `${g.firstName} ${g.lastName}`.trim() : "",
              linkStatus: l.status,
              invite: wires.find((w) => w.guardianUserId === l.userId) ?? null,
            };
          }),
        };
      });
    }),
);

/**
 * `GET /people/invites/to-chase` — "Families to chase": invites still open after two days, or
 * expired unclaimed, for children the caller manages guardians of. Oldest first.
 */
export const familiesToChase = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/invites/to-chase" },
  async (): Promise<{ invites: FamilyInviteWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("families", a.tenantID);
      return withTenant(await getOrm(), a, async (em) => {
        const cutoff = new Date(Date.now() - CHASE_AFTER_MS);
        const rows = await em.find(
          FamilyInviteRow,
          { status: { $in: ["sent", "expired"] }, createdAt: { $lt: cutoff } },
          { orderBy: { createdAt: "asc" }, limit: 500 },
        );
        const athletes = await em.find(
          AthleteRow,
          {
            id: {
              $in: [...new Set(rows.flatMap((r) => r.athleteIds))].map((u) =>
                toPublicId("athlete", u),
              ) as never[],
            },
          },
          { filters: { scope: false } },
        );
        const scope = new Map(athletes.map((x) => [fromPublicId("athlete", x.id), x.scopePath]));
        const mine = rows.filter(
          (r) =>
            r.athleteIds.length > 0 &&
            r.athleteIds.every((u) => {
              const p = scope.get(u);
              return p !== undefined && can(a, "guardians.manage", p);
            }),
        );
        return { invites: (await wiresOf(em, mine)).slice(0, 200) };
      });
    }),
);

/** `PUT /people/invites/:id/resend` — a new link (the old one stops working), 7 more days. */
export const resendFamilyInvite = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/people/invites/:id/resend" },
  async (req: Idem & { id: string }): Promise<FamilyInviteWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("families", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "resendFamilyInvite",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const now = new Date();
          const token = newToken(a.tenantID);
          const { inv, scopePath } = await withTenant(orm, a, async (em) => {
            const { inv: invite, scopePath: inviteScope } = await managedInvite(em, a, req.id);
            if (invite.status === "accepted" || invite.status === "revoked")
              throw coded.failedPrecondition(
                "people_this_invite_was_already_answered",
                "This invite was already answered",
              );
            // ACA-2769 b1: an invite waiting for the return to be confirmed goes out only through
            // the confirmation, and none goes to a held person unconfirmed.
            if (invite.status === AWAITING_READMISSION || !(await returnGateOf(em, invite)))
              throw RETURN_NOT_CONFIRMED();
            const today = isoDay(now);
            const count = invite.resendDay === today ? invite.resendCount : 0;
            if (count >= MAX_RESENDS_PER_DAY)
              throw coded.resourceExhausted(
                "people_this_invite_was_resent_5_times",
                "This invite was resent 5 times today. Try again tomorrow.",
              );
            invite.tokenHash = hash(token);
            invite.expiresAt = new Date(now.getTime() + TTL_DAYS * DAY);
            invite.status = "sent";
            invite.channel = "email";
            invite.resendCount = count + 1;
            invite.resendDay = today;
            invite.updatedAt = now;
            const has = await em.count(FamilyInviteInboxRow, { inviteId: invite.id as never });
            if (!has)
              em.create(FamilyInviteInboxRow, {
                inviteId: invite.id,
                tenantId: a.tenantID as never,
                userId: invite.guardianUserId,
              });
            await em.flush();
            return { inv: invite, scopePath: inviteScope };
          });
          await deliver(a.tenantID, inv, token);
          await recordAudit(a, a.tenantID, {
            action: "family_invite.sent",
            scopePath,
            target: { type: "family_invite", id: inv.id, label: null },
            changes: [{ field: "resend", after: inv.resendCount, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          await liveInvite(a.tenantID, scopePath, inv.id);
          return withTenant(orm, a, async (em) => (await wiresOf(em, [inv]))[0]!);
        },
      );
    }),
);

const MAX_SEND_HELD = 100;

export interface SendHeldInvitesResultWire {
  /** Held invites sent by this call. */
  sent: number;
  /** Held invites you may send that are still waiting (a call sends at most 100). */
  remaining: number;
}

/**
 * `POST /people/invites/send-held` (backlog J6) — send the invites an import held back. Every
 * held invite for children the caller manages guardians of goes out with a fresh link and 7 days,
 * exactly as a resend would (same email, same audit entry), up to 100 per call: repeat while
 * `remaining` is above zero. `athleteIds` narrows it to some children. A held invite is never
 * counted against the five-resends-a-day limit: it was never sent.
 */
export const sendHeldFamilyInvites = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/invites/send-held" },
  async (req: Idem & { athleteIds?: string[] }): Promise<SendHeldInvitesResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("families", a.tenantID);
      const only = req.athleteIds?.length
        ? new Set(req.athleteIds.map((id) => fromPublicId("athlete", id) as string))
        : null;
      // `guardians.manage` on some node, as the counter's `canSend` (held-invites.ts), before any
      // stored outcome is looked at; each invite then needs it on every athlete it names (`mine`).
      if (!a.grantedPaths.some((p) => can(a, "guardians.manage", p)))
        throw coded.permissionDenied(
          "people_missing_permission_guardians_manage",
          "missing permission guardians.manage",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "sendHeldFamilyInvites",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const now = new Date();
          const batch = await withTenant(orm, a, async (em) => {
            const rows = await em.find(
              FamilyInviteRow,
              { status: "held" },
              { orderBy: { createdAt: "asc" }, limit: 2000 },
            );
            const athletes = await em.find(
              AthleteRow,
              {
                id: {
                  $in: [...new Set(rows.flatMap((r) => r.athleteIds))].map((u) =>
                    toPublicId("athlete", u),
                  ) as never[],
                },
              },
              { filters: { scope: false } },
            );
            const scope = new Map(
              athletes.map((x) => [fromPublicId("athlete", x.id) as string, x.scopePath]),
            );
            // ACA-2769 b1: never a held person's invite that staff did not confirm.
            const heldPeople = await heldUserIds(
              em,
              rows.filter((r) => !r.readmissionConfirmedAt).map((r) => r.guardianUserId as string),
            );
            const mine = rows.filter(
              (r) =>
                r.athleteIds.length > 0 &&
                !(heldPeople.has(r.guardianUserId as string) && !r.readmissionConfirmedAt) &&
                (!only || r.athleteIds.some((u) => only.has(u))) &&
                r.athleteIds.every((u) => {
                  const p = scope.get(u);
                  return p !== undefined && can(a, "guardians.manage", p);
                }),
            );
            const take = mine.slice(0, MAX_SEND_HELD);
            const out: { inv: FamilyInviteEntity; token: string; scopePath: string }[] = [];
            for (const inv of take) {
              const token = newToken(a.tenantID);
              inv.tokenHash = hash(token);
              inv.expiresAt = new Date(now.getTime() + TTL_DAYS * DAY);
              inv.status = "sent";
              inv.channel = "email";
              inv.updatedAt = now;
              const has = await em.count(FamilyInviteInboxRow, { inviteId: inv.id as never });
              if (!has)
                em.create(FamilyInviteInboxRow, {
                  inviteId: inv.id,
                  tenantId: a.tenantID as never,
                  userId: inv.guardianUserId,
                });
              out.push({ inv, token, scopePath: scope.get(inv.athleteIds[0]!) ?? "" });
            }
            await em.flush();
            return { out, remaining: mine.length - take.length };
          });
          for (const m of batch.out) {
            await deliver(a.tenantID, m.inv, m.token);
            await recordAudit(a, a.tenantID, {
              action: "family_invite.sent",
              scopePath: m.scopePath,
              target: { type: "family_invite", id: m.inv.id, label: null },
              changes: [{ field: "released_from_hold", after: true, class: "internal" }],
              idempotencyKey: `${req.idempotencyKey}:${m.inv.id}`,
            });
            await liveInvite(a.tenantID, m.scopePath, m.inv.id);
          }
          return { sent: batch.out.length, remaining: batch.remaining };
        },
      );
    }),
);

/** `PUT /people/invites/:id/revoke` — the link can't be used; the guardian stays unclaimed. */
export const revokeFamilyInvite = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/people/invites/:id/revoke" },
  async (req: Idem & { id: string }): Promise<FamilyInviteWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("families", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "revokeFamilyInvite",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { inv, scopePath, declinedReturn } = await withTenant(orm, a, async (em) => {
            const r = await managedInvite(em, a, req.id);
            if (r.inv.status === "accepted")
              throw coded.failedPrecondition(
                "people_this_invite_was_already_accepted",
                "This invite was already accepted",
              );
            const waiting = r.inv.status === AWAITING_READMISSION;
            if (r.inv.status !== "revoked") {
              r.inv.status = "revoked";
              r.inv.revokedAt = new Date();
              r.inv.updatedAt = new Date();
              await em.nativeDelete(FamilyInviteInboxRow, { inviteId: r.inv.id });
              await em.flush();
            }
            return { ...r, declinedReturn: waiting };
          });
          await recordAudit(a, a.tenantID, {
            action: "family_invite.revoked",
            scopePath,
            target: { type: "family_invite", id: inv.id, label: null },
            idempotencyKey: req.idempotencyKey,
          });
          if (declinedReturn)
            await auditReadmissionDeclined(a, a.tenantID, inv, scopePath, req.idempotencyKey);
          await liveInvite(a.tenantID, scopePath, inv.id);
          return withTenant(orm, a, async (em) => (await wiresOf(em, [inv]))[0]!);
        },
      );
    }),
);

interface ChangeEmailRequest extends Idem {
  id: string;
  email: string;
  /** The guardian's name for the new address (defaults to the current contact's name). */
  firstName?: string;
  lastName?: string;
}

/**
 * `PATCH /people/invites/:id/email` — the address was wrong: the unclaimed links move to the
 * new address's account, the old invite is revoked and a new one goes out. Audited (both
 * addresses, as PII). The moved link keeps the old link's (frozen) consent ticks, except on a link
 * to the athlete's own login (hotfix #6): that one takes none.
 */
export const changeFamilyInviteEmail = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/people/invites/:id/email" },
  async (req: ChangeEmailRequest): Promise<FamilyInviteWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("families", a.tenantID);
      const email = req.email?.trim().toLowerCase() ?? "";
      if (!isEmail(email))
        throw coded.invalidArgument("people_enter_valid_email", "Enter a valid email");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "changeFamilyInviteEmail",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const before = await withTenant(orm, a, async (em) => {
            const r = await managedInvite(em, a, req.id);
            if (r.inv.status === "accepted")
              throw coded.failedPrecondition(
                "people_this_invite_was_already_accepted",
                "This invite was already accepted",
              );
            const g = await em.findOne(GuardianRow, { userId: r.inv.guardianUserId });
            return { ...r, guardian: g };
          });
          if (before.inv.guardianEmail === email)
            throw coded.invalidArgument(
              "people_that_s_address_invite",
              "That's the address the invite already went to",
            );
          const firstName = req.firstName?.trim() || before.guardian?.firstName || "";
          const lastName = req.lastName?.trim() || before.guardian?.lastName || "";
          if (!firstName || !lastName)
            throw coded.invalidArgument(
              "people_new_guardian_needs_first",
              "A new guardian needs a first and last name",
            );
          const next = await resolveGuardian(a.tenantID, { firstName, lastName, email });
          const oldUser = before.inv.guardianUserId as string;
          const now = new Date();
          await retryOnDeadlock(() =>
            withTenant(orm, a, async (em) => {
              await lockAthletesInOrder(
                em,
                before.athletes.map((x) => x.id as string),
              );
              const inv = (await em.findOne(FamilyInviteRow, { id: before.inv.id as never }))!;
              await saveGuardian(em, a.tenantID, next);
              const status = await newLinkStatus(em, next.userId, "staff");
              for (const x of before.athletes) {
                const links = await em.find(GuardianLinkRow, { athleteId: x.id as never });
                const old = links.find((l) => l.userId === oldUser && l.status === "pending_claim");
                if (!old) continue;
                // Hotfix #6 (ACA-2584): a link to the athlete's own login, or one made by it (staff
                // re-addressing their own record), takes no consent ticks; the old link's are not
                // carried over. Read from the locked row (any status, any age), not from the copy
                // read before the transaction.
                const ownLogin = (
                  await em.findOne(AthleteRow, { id: x.id as never }, { filters: { scope: false } })
                )?.userId;
                const ticks =
                  ownLogin != null && (ownLogin === next.userId || ownLogin === a.userID)
                    ? consentsFrom(undefined)
                    : { consents: { ...old.consents }, consentLog: { ...old.consentLog } };
                if (!links.some((l) => l.userId === next.userId))
                  links.push(
                    em.create(GuardianLinkRow, {
                      tenantId: a.tenantID as never,
                      athleteId: x.id as never,
                      userId: next.userId as never,
                      relationship: old.relationship,
                      isPrimary: old.isPrimary,
                      order: old.order,
                      consents: ticks.consents,
                      consentLog: ticks.consentLog,
                      custodyNote: old.custodyNote ?? null,
                      canPickUp: old.canPickUp,
                      communication: { ...old.communication },
                      status,
                      createdAt: now,
                      updatedAt: now,
                    }),
                  );
                em.remove(old);
                renumber(links.filter((l) => l !== old));
              }
              inv.status = "revoked";
              inv.revokedAt = now;
              inv.updatedAt = now;
              await em.nativeDelete(FamilyInviteInboxRow, { inviteId: inv.id });
              await em.flush();
              if ((await em.count(GuardianLinkRow, { userId: oldUser as never })) === 0)
                await em.nativeDelete(GuardianRow, { userId: oldUser as never });
            }),
          );
          for (const x of before.athletes) {
            await inviteGuardians(
              a.tenantID,
              x.id,
              { userId: a.userID, name: await callerName(a) },
              a,
            );
            // The link moved to another address: the snapshot (photo consent) may differ.
            await publishAthleteUpdated(a.tenantID, x.id);
            await afterGuardianLinked(a.tenantID, x.id, next.userId, "linked");
          }
          await recordAudit(a, a.tenantID, {
            action: "family_invite.email_changed",
            scopePath: before.scopePath,
            target: { type: "family_invite", id: before.inv.id, label: null },
            changes: [
              { field: "email", before: before.inv.guardianEmail, after: email, class: "pii" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await liveInvite(a.tenantID, before.scopePath, before.inv.id);
          return withTenant(orm, a, async (em) => {
            const fresh = await em.findOne(
              FamilyInviteRow,
              { guardianUserId: next.userId as never },
              { orderBy: { createdAt: "desc" } },
            );
            return (await wiresOf(em, [fresh ?? before.inv]))[0]!;
          });
        },
      );
    }),
);

/**
 * `PUT /people/invites/:id/paper` — paper-form mode: the guardian confirmed in person at the
 * desk (ID seen, form signed). The links become active and the invite is closed; the reason is
 * required and audited. Access still needs the guardian's address verified at first sign-in.
 */
export const confirmFamilyInviteOnPaper = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/people/invites/:id/paper" },
  async (req: Idem & { id: string; reason: string }): Promise<FamilyInviteWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("families", a.tenantID);
      const reason = req.reason?.trim() ?? "";
      if (reason.length < 3)
        throw coded.invalidArgument(
          "people_say_how_guardian_confirmed",
          "Say how the guardian confirmed",
        );
      if (reason.length > 300)
        throw coded.invalidArgument(
          "people_keep_reason_under_300_characters",
          "Keep the reason under 300 characters",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "confirmFamilyInviteOnPaper",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const now = new Date();
          const { inv, athletes, scopePath } = await retryOnDeadlock(() =>
            withTenant(orm, a, async (em) => {
              const r = await managedInvite(em, a, req.id);
              if (r.inv.status === "accepted" || r.inv.status === "revoked")
                throw coded.failedPrecondition(
                  "people_this_invite_was_already_answered",
                  "This invite was already answered",
                );
              // ACA-2769 b1: on paper too, a held person comes back only once staff confirmed the
              // return on this invite; confirming on paper then closes the hold.
              if (!(await returnGateOf(em, r.inv))) throw RETURN_NOT_CONFIRMED();
              if (r.inv.readmissionConfirmedAt) await closeReturnHold(em, r.inv, now);
              await lockAthletesInOrder(
                em,
                r.athletes.map((x) => x.id as string),
              );
              for (const x of r.athletes)
                await em.nativeUpdate(
                  GuardianLinkRow,
                  {
                    athleteId: x.id as never,
                    userId: r.inv.guardianUserId,
                    status: "pending_claim",
                  },
                  { status: "active", updatedAt: now },
                );
              r.inv.status = "accepted";
              r.inv.channel = "paper";
              r.inv.paperReason = reason;
              r.inv.acceptedAt = now;
              r.inv.updatedAt = now;
              await em.nativeDelete(FamilyInviteInboxRow, { inviteId: r.inv.id });
              await em.flush();
              return r;
            }),
          );
          for (const x of athletes)
            await afterGuardianLinked(a.tenantID, x.id, inv.guardianUserId as string, "linked");
          await recordAudit(a, a.tenantID, {
            action: "family_invite.paper_confirmed",
            scopePath,
            target: { type: "family_invite", id: inv.id, label: null },
            reason,
            idempotencyKey: req.idempotencyKey,
          });
          await liveInvite(a.tenantID, scopePath, inv.id);
          return withTenant(orm, a, async (em) => (await wiresOf(em, [inv]))[0]!);
        },
      );
    }),
);

interface LinkStatusRequest extends Idem {
  athleteId: string;
  userId: string;
  reason?: string;
}

async function setLinkStatus(
  req: LinkStatusRequest,
  to: "suspended" | "active",
): Promise<{ linkStatus: string }> {
  const a = tenantCaller();
  await gate.requireModule("families", a.tenantID);
  fromPublicId("user", req.userId);
  const from = to === "suspended" ? "active" : "suspended";
  return idempotent(
    idempotencyStore,
    {
      tenant: a.tenantID,
      actor: idempotencyActor(a),
      op: `guardianLink:${to}`,
      key: req.idempotencyKey,
    },
    async () => {
      const orm = await getOrm();
      const athlete = await withTenant(orm, a, async (em) => {
        const v = await loadViewer(em, a);
        const { athlete: visible } = await visibleAthlete(em, v, req.athleteId);
        if (!can(a, "guardians.manage", visible.scopePath))
          throw coded.permissionDenied(
            "people_your_role_cannot_manage_guardians",
            "your role can't manage guardians",
          );
        const link = await em.findOne(GuardianLinkRow, {
          athleteId: visible.id as never,
          userId: req.userId as never,
        });
        if (!link)
          throw coded.notFound(
            "people_guardian_not_linked_to_this_athlete",
            "guardian not linked to this athlete",
          );
        if (link.status === to) return visible;
        if (link.status !== from)
          throw coded.failedPrecondition(
            "people_failed_precondition",
            to === "suspended"
              ? "Only an active guardian can be suspended"
              : "Only a suspended guardian can be reactivated",
          );
        link.status = to;
        link.updatedAt = new Date();
        await em.flush();
        return visible;
      });
      await publishAthleteUpdated(a.tenantID, athlete.id);
      await afterGuardianLinked(
        a.tenantID,
        athlete.id,
        req.userId,
        to === "active" ? "linked" : "unlinked",
      );
      await recordAudit(a, a.tenantID, {
        action: to === "active" ? "guardian_link.reactivated" : "guardian_link.suspended",
        scopePath: athlete.scopePath,
        target: {
          type: "guardian_link",
          id: `${athlete.id}:${req.userId}`,
          label: null,
          athleteId: athlete.id,
          parent: { type: "guardian", id: req.userId },
        },
        changes: [{ field: "status", before: from, after: to, class: "public" }],
        reason: req.reason?.trim() || null,
        idempotencyKey: req.idempotencyKey,
      });
      await liveAthlete(a.tenantID, athlete);
      return { linkStatus: to };
    },
  );
}

/** `PUT …/guardians/:userId/suspend` — the guardian loses access to this child until reactivated. */
export const suspendGuardianLink = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/athletes/:athleteId/guardians/:userId/suspend",
  },
  async (req: LinkStatusRequest): Promise<{ linkStatus: string }> =>
    guard(() => setLinkStatus(req, "suspended")),
);

/** `PUT …/guardians/:userId/reactivate` — a suspended guardian's access comes back. */
export const reactivateGuardianLink = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/athletes/:athleteId/guardians/:userId/reactivate",
  },
  async (req: LinkStatusRequest): Promise<{ linkStatus: string }> =>
    guard(() => setLinkStatus(req, "active")),
);

// --- confirming a guardian's return (ACA-2769 b1, SAFEGUARDING) -----------------------------------

/**
 * A guardian's return as staff see it before confirming: the earlier end of the person's access to
 * the academy as a DATE and a CATEGORY only (removed | left | deprovisioned | account_deleted),
 * never a time, a
 * reason or anything about why.
 */
export interface GuardianReturnWire {
  inviteId: string;
  /** The person the invite is for (`usr_…`). */
  guardianUserId: string;
  /** The earlier end of their access here. */
  earlierEnd: EarlierEndView;
  /** `awaiting_readmission` until staff confirm; then the invite's own status. */
  status: string;
  /** When staff confirmed the return (ISO), or null. */
  confirmedAt: string | null;
  /**
   * What the confirm surface says up front (ACA-2769 k2 ADDITIONS (1)): `standard` (the normal
   * confirm permission), `safeguarding_lead` ("This return needs your safeguarding lead") or
   * `no_safeguarding_lead` (the academy has none yet: assign one first). Value-free; the server
   * works it out so the console never recomputes a permission.
   */
  confirmTier: ReturnConfirmTierView;
}

/** The invite's return view without its confirm tier, or not_found (not made for a held person). */
function returnBase(inv: FamilyInviteEntity): Omit<GuardianReturnWire, "confirmTier"> {
  if (inv.kind !== "guardian" || !inv.readmissionEndedAt)
    throw coded.notFound("people_invite_not_found", "invite not found");
  return {
    inviteId: inv.id,
    guardianUserId: inv.guardianUserId as string,
    earlierEnd: earlierEndView(
      new Date(inv.readmissionEndedAt),
      (inv.readmissionCause ?? null) as GuardianEndCause | null,
    ),
    status: effectiveStatus(inv),
    confirmedAt: inv.readmissionConfirmedAt
      ? new Date(inv.readmissionConfirmedAt).toISOString()
      : null,
  };
}

/**
 * The earlier end's category on a readmission audit line (ACA-2769 k2 ADDITIONS (2)): the word
 * only (removed | left | deprovisioned | account_deleted, an unknown value as `removed`, as staff
 * see it), never a reason or a date. Classed `pii` (it is about the person), so the full audit log
 * masks it; the DSL's readmission view (audit `readmissionAudit`) shows it.
 */
function readmissionCategoryChange(inv: FamilyInviteEntity) {
  return {
    field: "category",
    after: earlierEndView(new Date(0), (inv.readmissionCause ?? null) as string | null).category,
    class: "pii" as const,
  };
}

/**
 * A staff revoke or the person's decline of an invite that was waiting for staff to confirm the
 * person's return (`awaiting_readmission`): the return was declined, so the hold and its key stay
 * to the end of their window (k1 ADDITION 2 (a)). Audited as `family_invite.readmission_declined`
 * with ids and the category only, for the DSL's readmission view.
 */
async function auditReadmissionDeclined(
  a: AuthData,
  tenantId: string,
  inv: FamilyInviteEntity,
  scopePath: string,
  idempotencyKey: string,
): Promise<void> {
  await recordAudit(a, tenantId, {
    action: "family_invite.readmission_declined",
    scopePath,
    target: { type: "family_invite", id: inv.id, label: null },
    changes: [readmissionCategoryChange(inv)],
    idempotencyKey,
  });
}

/**
 * The return view staff see, with its confirm tier: the invite's tier read in the caller's
 * transaction (`returnTierOf`); the academy's safeguarding lead read from iam afterwards, outside
 * it, and only when the tier needs one.
 */
async function returnWireIn(
  a: AuthData,
  inTenant: <T>(fn: (em: EntityManager) => Promise<T>) => Promise<T>,
  pick: (em: EntityManager) => Promise<FamilyInviteEntity>,
): Promise<GuardianReturnWire> {
  const { base, tier } = await inTenant(async (em) => {
    const inv = await pick(em);
    return { base: returnBase(inv), tier: await returnTierOf(em, inv) };
  });
  const lead = tier === "standard" ? true : await academyHasSafeguardingLead(a);
  return { ...base, confirmTier: returnConfirmTierView(tier, lead) };
}

/**
 * `GET /people/invites/:id/readmission` — what the confirmation shows: the earlier end's date and
 * category. `guardians.manage` on every child the invite names; an invite that was not made for a
 * held person is not_found.
 */
export const guardianReturn = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/people/invites/:id/readmission",
    sensitive: true,
  },
  async ({ id }: { id: string }): Promise<GuardianReturnWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("families", a.tenantID);
      const orm = await getOrm();
      return returnWireIn(
        a,
        (fn) => withTenant(orm, a, fn),
        async (em) => (await managedInvite(em, a, id)).inv,
      );
    }),
);

/**
 * `PUT /people/invites/:id/readmission/confirm` — staff confirm the return of a guardian whose
 * access to the academy ended, after seeing the earlier end's date and category. The invite goes
 * out with a fresh link (held instead while the academy is not live); only the person's acceptance
 * of it brings them back (invites.ts `acceptFamilyInvite` closes the hold, identity then lets the
 * family membership become active). Audited: who confirmed, never a detail. Idempotent.
 */
export const confirmGuardianReturn = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/people/invites/:id/readmission/confirm",
    sensitive: true,
  },
  async (req: Idem & { id: string }): Promise<GuardianReturnWire> =>
    guard(async () => {
      const a = tenantCaller();
      refuseReturnOnBehalf(a);
      await gate.requireModule("families", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `confirmGuardianReturn:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const holdInvites = await holdWhileNotLive(a.tenantID);
          const orm = await getOrm();
          const now = new Date();
          const token = newToken(a.tenantID);
          const done = await withTenant(orm, a, async (em) => {
            const r = await managedInvite(em, a, req.id);
            returnBase(r.inv);
            if (r.inv.readmissionConfirmedAt) return { ...r, fresh: false };
            if (r.inv.status !== AWAITING_READMISSION)
              throw coded.failedPrecondition(
                "people_this_invite_was_already_answered",
                "This invite was already answered",
              );
            await requireReturnConfirmer(em, a, r.inv, r.athletes);
            r.inv.readmissionConfirmedBy = a.userID as never;
            r.inv.readmissionConfirmedAt = now;
            r.inv.tokenHash = hash(token);
            r.inv.expiresAt = new Date(now.getTime() + TTL_DAYS * DAY);
            r.inv.status = holdInvites ? "held" : "sent";
            r.inv.channel = "email";
            r.inv.updatedAt = now;
            const has = await em.count(FamilyInviteInboxRow, { inviteId: r.inv.id as never });
            if (!has)
              em.create(FamilyInviteInboxRow, {
                inviteId: r.inv.id,
                tenantId: a.tenantID as never,
                userId: r.inv.guardianUserId,
              });
            await em.flush();
            return { ...r, fresh: true };
          });
          if (done.fresh) {
            if (done.inv.status === "sent") await deliver(a.tenantID, done.inv, token);
            await recordAudit(a, a.tenantID, {
              action: "family_invite.readmission_confirmed",
              scopePath: done.scopePath,
              target: { type: "family_invite", id: done.inv.id, label: null },
              changes: [
                {
                  field: "status",
                  before: AWAITING_READMISSION,
                  after: done.inv.status,
                  class: "public",
                },
                readmissionCategoryChange(done.inv),
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await liveInvite(a.tenantID, done.scopePath, done.inv.id);
          }
          return returnWireIn(
            a,
            (fn) => withTenant(orm, a, fn),
            async (em) => (await managedInvite(em, a, req.id)).inv,
          );
        },
      );
    }),
);
