import { api, APIError } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { notifications, tenancy } from "~encore/clients";
import { FOUNDING_OFFER_KEY } from "@academorix/domain";
import { emailLocale, renderEmail, type EmailLocale } from "@academorix/emails";

import type { AuthData } from "#lib/auth-data";
import { envConfig } from "#lib/env-config";
import { coded, guard } from "#lib/errors";
import {
  operatorWith,
  operatorWithStepUpPolicy,
} from "../../operator_roster/services/authority.service";
import { operatorReason } from "../../support_chat/services/settings-read.service";
import {
  logOperatorAction,
  trailPlacesRefusal,
} from "../../operator_roster/services/trail.service";

/*
 * Operator-issued academy invites (invite-only sign-up, row sec-invite-only). Same gate as the
 * other operator writes: the Operator Flag plus a roster entry with the `support` capability
 * (anything else answers not_found). The code is returned once, on issue, and never logged.
 *
 * The founder is also emailed (transactional, best effort): the code, the console's academy step
 * and the expiry. The code is safe to send because it only redeems for the signed-in account whose
 * verified email equals the invite's (`tenancy/academy-invites.ts` `redeemAcademyInvite`). The
 * code is in the email body only: not in the subject, the idempotency key or any log line, and
 * the notifications delivery path stores no body.
 */

export interface AcademyInviteWire {
  id: string;
  email: string | null;
  note: string;
  /** The founding offer the invite carries (backlog L13), or null. */
  offer: string | null;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  status: "open" | "redeemed" | "revoked" | "expired";
}

/**
 * `support` on the roster; issuing an invite (an academy can be founded from it, possibly at a
 * founding price) and freeing an offer place also need a fresh second factor.
 */
const gate = (stepUp = false): Promise<AuthData> => operatorWith("support", { stepUp });

/**
 * L13 review (finding 3): an invite that carries a founding offer is a price grant, so it lands in
 * the operator trail (platform-wide: no academy exists yet) with the operator as actor, the invite
 * id and the offer key. No email address, academy name or amount. Not best effort (L13 re-review):
 * the caller revokes the invite and fails the request when this throws, so no offer invite exists
 * without its record.
 */
export async function trailOfferInvite(
  a: AuthData,
  invite: { id: string; offer: string | null },
  write: typeof logOperatorAction = logOperatorAction,
): Promise<boolean> {
  if (!invite.offer) return false;
  await write(
    a,
    null,
    "academy_invite.offer_granted",
    `Academy invite ${invite.id} issued with the ${invite.offer} founding offer`,
  );
  return true;
}

export const operatorAcademyInvites = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/academy-invites",
  },
  async (): Promise<{ invites: AcademyInviteWire[] }> =>
    guard(async () => {
      await gate();
      return tenancy.opsListAcademyInvites();
    }),
);

export interface IssueInviteRequest {
  /** Required: the code is bound to this address, and the founder's account is created from it. */
  email: string;
  note?: string;
  /** Days until it expires (default 14, at most 90). */
  ttlDays?: number;
  /** The language of the founder's email: `en` (default), `ar` or `ru`. */
  language?: string;
  /** The founding offer key (L13, `@academorix/domain` FOUNDING_OFFER_KEY); tenancy checks it. */
  offer?: string | null;
}

export type InviteEmailSend = (req: {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
}) => Promise<{ status: string }>;

/**
 * Email the founder their invitation. Returns whether it went out; never throws (the invite is
 * issued either way). Logs the invite id and the provider status only, never the code or address.
 */
export async function emailAcademyInvite(
  invite: { id: string; email: string | null; expiresAt: string },
  code: string,
  language: string | undefined,
  send: InviteEmailSend = (r) => notifications.sendTransactionalEmail(r),
): Promise<boolean> {
  if (!invite.email) return false;
  try {
    const locale: EmailLocale = emailLocale(language);
    const mail = await renderEmail("academy-invite", {
      code,
      signUpUrl: `${envConfig().consoleUrl}/sign-up?step=academy`,
      expiresOn: new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, {
        dateStyle: "long",
        timeZone: "UTC",
      }).format(new Date(invite.expiresAt)),
      locale,
    });
    const r = await send({
      to: invite.email,
      ...mail,
      idempotencyKey: `academy-invite-${invite.id}`,
    });
    if (r.status === "sent") return true;
    warn("support: academy invite email not sent", { invite: invite.id, status: r.status });
  } catch (e) {
    warn("support: academy invite email failed", {
      invite: invite.id,
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
  return false;
}

/**
 * Issue an academy invite as operator `a` (already gated with `support` and a fresh second factor):
 * tenancy issues it, the operator trail records it (an offer invite before anything else), and
 * the founder is emailed. Shared by `issueAcademyInvite` and a sales lead's Send invitation
 * (`sales-leads.ts`, ACA-2636), so both refuse, record and email the same way.
 */
export async function issueInviteAs(
  a: AuthData,
  req: IssueInviteRequest,
): Promise<{ invite: AcademyInviteWire; code: string; emailSent: boolean }> {
  const operatorId = a.userID;
  // The founder gets their account from this address (invite-only sign-up), so it is required.
  if (!req.email || !req.email.trim())
    throw coded.invalidArgument(
      "support_enter_founder_email_address_their_account",
      "Enter the founder's email address: their account is created from it and they sign in with a link to it",
    );
  const r = await tenancy
    .opsIssueAcademyInvite({
      operatorId,
      email: req.email,
      note: req.note,
      ttlDays: req.ttlDays,
      offer: req.offer ?? null,
    })
    .catch(async (e: unknown) => {
      // ACA-2135: a founding offer invite refused because the places are used up is recorded.
      await trailPlacesRefusal(a, null, e, req.note?.trim() || "Founding offer invite");
      throw e;
    });
  try {
    await trailOfferInvite(a, r.invite);
  } catch (e) {
    // No offer invite without its record: take it back (its place is freed) and fail.
    await tenancy.opsRevokeAcademyInvite({ id: r.invite.id }).catch(() => undefined);
    warn("support: founding offer invite revoked, operator trail not written", {
      operator: a.userID,
      invite: r.invite.id,
      error: e instanceof Error ? e.constructor.name : "error",
    });
    throw APIError.unavailable(
      "The invitation could not be recorded, so it was not issued. Try again in a moment.",
    );
  }
  // Every invite is in the operator trail (an offer invite is recorded above, before this).
  if (!r.invite.offer)
    await logOperatorAction(
      a,
      null,
      "academy_invite.issued",
      `Academy invite ${r.invite.id} issued`,
    ).catch((e: unknown) =>
      warn("support: academy invite not written to the operator trail", {
        invite: r.invite.id,
        error: e instanceof Error ? e.constructor.name : "error",
      }),
    );
  const emailSent = await emailAcademyInvite(r.invite, r.code, req.language);
  info("support: operator issued an academy invite", {
    operator: operatorId,
    invite: r.invite.id,
    offer: r.invite.offer,
    emailSent,
  });
  return { ...r, emailSent };
}

export const issueAcademyInvite = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/support/operator/academy-invites",
    sensitive: true,
  },
  async (
    req: IssueInviteRequest,
  ): Promise<{ invite: AcademyInviteWire; code: string; emailSent: boolean }> =>
    guard(async () => issueInviteAs(await gate(true), req)),
);

/** The Founding Academies offer as the operator sees it (ACA-2135): places and the terms in force. */
export interface FoundingPlacesWire {
  key: string;
  /** Places used: academies holding the offer plus open invites carrying it. */
  used: number;
  /** Places in total (`foundingOffer.places`). */
  total: number;
  /** True when no place remains: a grant or an offer invite is refused. */
  full: boolean;
  /** The plan the offer covers, its free months, the price during it (minor units) and the notice. */
  plan: string;
  freeMonths: number;
  monthlyPriceMinor: number;
  noticeDays: number;
}

/** `GET /support/operator/founding-places` — places used / places total and the offer's terms. */
export const operatorFoundingPlaces = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/founding-places",
  },
  async (): Promise<FoundingPlacesWire> =>
    guard(async () => {
      await gate();
      const r = await tenancy.foundingPlaces({ key: FOUNDING_OFFER_KEY });
      if (r.maxGrants === null || r.held === null || !r.terms)
        throw coded.notFound("support_founding_offer_not_found", "founding offer not found");
      return {
        key: r.key,
        used: r.held,
        total: r.maxGrants,
        full: !r.open,
        plan: r.terms.plan,
        freeMonths: r.terms.freeMonths,
        monthlyPriceMinor: r.terms.monthlyPriceMinor,
        noticeDays: r.terms.noticeDays,
      };
    }),
);

export const revokeAcademyInvite = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/support/operator/academy-invites/:id",
  },
  async (req: { id: string }): Promise<{ revoked: boolean }> =>
    guard(async () => {
      const a = await operatorWithStepUpPolicy("inviteRevoke");
      const operatorId = a.userID;
      const r = await tenancy.opsRevokeAcademyInvite({ id: req.id });
      // L13 re-review: revoking an offer invite frees a founding place, so it is recorded too.
      if (r.offer)
        await logOperatorAction(
          a,
          null,
          "academy_invite.offer_revoked",
          `Academy invite ${req.id} with the ${r.offer} founding offer revoked`,
        );
      else if (r.revoked)
        await logOperatorAction(
          a,
          null,
          "academy_invite.revoked",
          `Academy invite ${req.id} revoked`,
        );
      info("support: operator revoked an academy invite", { operator: operatorId, invite: req.id });
      return { revoked: r.revoked };
    }),
);

/**
 * L13 re-review: free a founding offer place held by a grant no academy's plan holds: the academy
 * was never created (founding failed after the invite was redeemed), or its plan record does not
 * carry the offer. Operator + support capability, a reason, recorded in the operator trail.
 * Answers whether a place was freed.
 */
export const releaseFoundingOfferPlace = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/academy-invites/:id/release-offer-place",
  },
  async (req: { id: string; reason: string }): Promise<{ released: boolean }> =>
    guard(async () => {
      const a = await gate(true);
      const reason = await operatorReason(req.reason);
      const r = await tenancy.opsReleaseOrphanGrant({ inviteId: req.id });
      if (r.released)
        await logOperatorAction(
          a,
          null,
          "academy_invite.offer_place_released",
          `Founding offer place of invite ${req.id} released: ${reason}`,
        );
      return r;
    }),
);
