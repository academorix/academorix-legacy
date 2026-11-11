import { api, APIError } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { notifications, tenancy } from "~encore/clients";
import { emailLocale, renderEmail, type EmailLocale } from "@academorix/emails";

import type { AuthData } from "../../lib/auth-data";
import { caller } from "../../lib/authz";
import { envConfig } from "../../lib/env-config";
import { guard } from "../../lib/errors";
import { requireOperatorFlag } from "./policy";
import { rosterOf } from "./operator";
import { logOperatorAction } from "./trail";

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

async function gate(): Promise<AuthData> {
  const a = caller();
  requireOperatorFlag(a);
  const roster = await rosterOf(a.userID);
  if (!roster?.capabilities.includes("support")) throw APIError.notFound("not found");
  return a;
}

/**
 * L13 review (finding 3): an invite that carries a founding offer is a price grant, so it lands in
 * the operator trail (platform-wide: no academy exists yet) with the operator as actor, the invite
 * id and the offer key. No email address, academy name or amount. The invite is already issued and
 * its code is shown only once, so a trail failure is logged loudly rather than losing the code.
 */
export async function trailOfferInvite(
  a: AuthData,
  invite: { id: string; offer: string | null },
  write: typeof logOperatorAction = logOperatorAction,
): Promise<boolean> {
  if (!invite.offer) return false;
  try {
    await write(
      a,
      null,
      "academy_invite.offer_granted",
      `Academy invite ${invite.id} issued with the ${invite.offer} founding offer`,
    );
    return true;
  } catch (e) {
    warn("support: founding offer invite not recorded in the operator trail", {
      operator: a.userID,
      invite: invite.id,
      offer: invite.offer,
      error: e instanceof Error ? e.constructor.name : "error",
    });
    return false;
  }
}

export const operatorAcademyInvites = api(
  { expose: true, auth: true, method: "GET", path: "/support/operator/academy-invites" },
  async (): Promise<{ invites: AcademyInviteWire[] }> =>
    guard(async () => {
      await gate();
      return tenancy.opsListAcademyInvites();
    }),
);

interface IssueInviteRequest {
  /** Required: the code is bound to this address, and the founder's account is created from it. */
  email: string;
  note?: string;
  /** Days until it expires (default 14, at most 90). */
  ttlDays?: number;
  /** The language of the founder's email: `en` (default), `ar` or `ru`. */
  language?: string;
  /** A founding offer key (L13, `@academorix/domain` FOUNDING_OFFERS); tenancy checks it. */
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

export const issueAcademyInvite = api(
  { expose: true, auth: true, method: "POST", path: "/support/operator/academy-invites" },
  async (
    req: IssueInviteRequest,
  ): Promise<{ invite: AcademyInviteWire; code: string; emailSent: boolean }> =>
    guard(async () => {
      const a = await gate();
      const operatorId = a.userID;
      // The founder gets their account from this address (invite-only sign-up), so it is required.
      if (!req.email || !req.email.trim())
        throw APIError.invalidArgument(
          "Enter the founder's email address: their account is created from it and they sign in with a link to it",
        );
      const r = await tenancy.opsIssueAcademyInvite({
        operatorId,
        email: req.email,
        note: req.note,
        ttlDays: req.ttlDays,
        offer: req.offer ?? null,
      });
      await trailOfferInvite(a, r.invite);
      const emailSent = await emailAcademyInvite(r.invite, r.code, req.language);
      info("support: operator issued an academy invite", {
        operator: operatorId,
        invite: r.invite.id,
        offer: r.invite.offer,
        emailSent,
      });
      return { ...r, emailSent };
    }),
);

export const revokeAcademyInvite = api(
  { expose: true, auth: true, method: "DELETE", path: "/support/operator/academy-invites/:id" },
  async (req: { id: string }): Promise<{ revoked: boolean }> =>
    guard(async () => {
      const operatorId = (await gate()).userID;
      const r = await tenancy.opsRevokeAcademyInvite({ id: req.id });
      info("support: operator revoked an academy invite", { operator: operatorId, invite: req.id });
      return r;
    }),
);
