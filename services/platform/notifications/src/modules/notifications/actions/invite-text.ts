import { createHash } from "node:crypto";

import { notificationIntent } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { settings } from "~encore/clients";

import { tenantCaller } from "../../../../../../lib/authz";
import { envConfig } from "../../../../../../lib/env-config";
import { coded, guard } from "../../../../../../lib/errors";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { academySwitchesFrom, channelAvailability, deliverIntent } from "../services/core";
import { getOrm } from "../../../database/orm";
import { shorten } from "./short-links";
import { textNotice } from "../functions/text-copy";

/*
 * NS11: a family invite also goes by SMS and / or WhatsApp (owner, 2026-11-11), next to the email
 * people sends itself. Off by default in every environment: a channel is used only when the
 * academy turned it on (settings `notifications.familyInvites.sms` / `.whatsapp`) AND it is set up
 * here (SMS: the academy's verified provider, managed or BYO; WhatsApp: Academorix's number) —
 * `channelAvailability`, the same answer every notification reader uses.
 *
 * It is one notification through the ordinary pipeline (`deliverIntent`), never a second one:
 * the setup-mode / sandbox hold (non-staff get nothing outside the inbox), quiet hours (an invite
 * isn't mandatory, so it waits), the managed-send quota, STOP on either channel, and the number
 * the academy entered for that guardian (or the one they verified) all apply as for any notice.
 * WhatsApp goes first when both are on; SMS then follows only if WhatsApp can't deliver.
 *
 * The text is kind-only (`text-copy.ts`): never a child's name. The join link travels as a secure
 * go.academorix.com short link that expires with the invite; its target holds the invite token,
 * so the short link is the credential (as for a pay reminder's). The raw token is never stored
 * here, logged or returned.
 */

export interface FamilyInviteTextResult {
  /** The channel the text was queued on (`whatsapp` | `sms`), or null when none is on. */
  channel: string | null;
  /** Why nothing was queued: `off` (the academy hasn't turned it on / not set up). */
  reason: string | null;
  duplicate: boolean;
}

/** Pure: which channel an invite text goes on first, and whether SMS follows a failed WhatsApp. */
export function inviteTextPlan(
  on: { sms: boolean; whatsapp: boolean },
  available: { sms: boolean; whatsapp: boolean },
): { channel: "whatsapp" | "sms" | null; smsFallback: boolean } {
  const wa = on.whatsapp && available.whatsapp;
  const sms = on.sms && available.sms;
  if (wa) return { channel: "whatsapp", smsFallback: sms };
  return { channel: sms ? "sms" : null, smsFallback: false };
}

/** Only the public site's own join page (people builds it from `envConfig().siteUrl`). */
export function isJoinUrl(u: string, siteUrl = envConfig().siteUrl): boolean {
  try {
    const url = new URL(u);
    return url.origin === new URL(siteUrl).origin && /^\/join\/[^/]+$/.test(url.pathname);
  } catch {
    return false;
  }
}

/**
 * Internal (people's family invites, after the invite is sent — never while held): queue the
 * invite's text for its guardian. The tenant is the caller's (AuthData); the guardian is a user of
 * that academy, and the number is read at send time, never passed in.
 */
export const familyInviteText = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/notifications/family-invite-text",
    sensitive: true,
  },
  async (req: {
    inviteId: string;
    guardianUserId: string;
    joinUrl: string;
    expiresAt: string;
  }): Promise<FamilyInviteTextResult> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("user", req.guardianUserId);
      fromPublicId("familyInvite", req.inviteId);
      const expires = new Date(req.expiresAt);
      if (!isJoinUrl(req.joinUrl) || Number.isNaN(expires.getTime()))
        throw coded.invalidArgument(
          "notifications_that_address_cannot_be_shortened",
          "Not an invite link",
        );
      const switches = await settings
        .effectiveInternal(
          { scope: "tenant" },
          { authData: authAs({ tenantID: a.tenantID, name: "Notifications" }) },
        )
        .then((r) => academySwitchesFrom(r.entries))
        .catch(() => academySwitchesFrom([]));
      const orm = await getOrm();
      const available = await withTenant(orm, { tenantID: a.tenantID }, (em) =>
        channelAvailability(em),
      );
      const plan = inviteTextPlan(switches.familyInvites, available);
      if (!plan.channel) return { channel: null, reason: "off", duplicate: false };
      const link = await withTenant(orm, { tenantID: a.tenantID }, (em) =>
        shorten(em, {
          target: req.joinUrl,
          channel: plan.channel!,
          expiresAt: expires,
          secure: true,
        }),
      );
      const now = new Date();
      // A resend carries a new token (a new join URL), so it is a new notice.
      const tokenTag = createHash("sha256").update(req.joinUrl).digest("hex").slice(0, 16);
      const r = await deliverIntent(
        a.tenantID,
        notificationIntent("announcements", "family_invite", {
          dedupeKey: `family-invite:${req.inviteId}:${tokenTag}`,
          recipientUserId: req.guardianUserId,
          title: textNotice({ category: "announcements", kind: "family_invite" }, "en"),
          body: textNotice({ category: "announcements", kind: "family_invite" }, "en"),
          createdAt: now.toISOString(),
          channels: [plan.channel],
          data: {
            inviteId: req.inviteId,
            link,
            expiresAt: expires.toISOString(),
            smsFallback: plan.smsFallback,
          },
        }),
        now,
      );
      return { channel: plan.channel, reason: null, duplicate: r.duplicate };
    }),
);
