import { createHmac } from "node:crypto";

import { api, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { consoleRoleOf } from "../../lib/audit";
import { caller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { intercomSecret } from "./secrets";
import { supportSettings } from "./settings-read";
import type { IntercomIdentityWire } from "./wire";

/*
 * Intercom Messenger identity for console staff (spec 046, criteria 6.7–6.9, 6.11; owner decision
 * 2026-10-04). `GET /support/intercom/identity` answers whether the console may load the
 * Messenger and, when it may, the `user_hash` — HMAC-SHA256 of the user id with the
 * `IntercomIdentitySecret` application secret, computed here so the secret never leaves the
 * server — and the ONLY attributes Intercom ever receives: user id, role, academy id and name,
 * plan, locale. No athlete, guardian, medical, safeguarding or message data; no free text.
 *
 * Off (enabled: false, with a reason) when `support.chat.enabled` is off for the academy, the
 * caller is not academy staff, the caller is inside an Impersonation Session (an operator never
 * chats as the member), the app id is not configured, or the secret is not set.
 */

/** The Intercom Attributes allow-list (criterion 6.9). The console's sentinel test uses it too. */
export const INTERCOM_ATTRIBUTE_KEYS = [
  "user_id",
  "role",
  "academy_id",
  "academy_name",
  "plan",
  "locale",
] as const;

const LOCALES = new Set(["en", "ar", "ru"]);

/** HMAC-SHA256(secret, userId), hex — Intercom's identity verification `user_hash`. */
export function intercomUserHash(secret: string, userId: string): string {
  return createHmac("sha256", secret).update(userId).digest("hex");
}

/** Build the allow-listed attributes (pure; exported for the allow-list test). */
export function intercomAttributes(input: {
  userId: string;
  role: string;
  academyId: string;
  academyName: string;
  plan: string | null;
  locale: string;
}): NonNullable<IntercomIdentityWire["attributes"]> {
  return {
    user_id: input.userId,
    role: input.role,
    academy_id: input.academyId,
    academy_name: input.academyName,
    plan: input.plan,
    locale: LOCALES.has(input.locale) ? input.locale : "en",
  };
}

export const intercomIdentity = api(
  { expose: true, auth: true, method: "GET", path: "/support/intercom/identity" },
  async (req: { locale?: Query<string> }): Promise<IntercomIdentityWire> =>
    guard(async () => {
      const a = caller();
      const settings = await supportSettings(a.tenantID);
      const off = (reason: string): IntercomIdentityWire => ({
        enabled: false,
        reason,
        appId: null,
        userHash: null,
        attributes: null,
        region: settings.intercomRegion,
      });
      if (a.actingFor) return off("support_session");
      if (!a.tenantID) return off("no_academy");
      const role = consoleRoleOf(a);
      if (!role) return off("not_staff");
      if (!settings.chatEnabled) return off("disabled");
      if (!settings.intercomAppId) return off("not_configured");
      const secret = intercomSecret();
      if (!secret) return off("not_configured");
      const [summaries, plan] = await Promise.all([
        tenancy.tenantSummaries({ ids: [a.tenantID] }),
        tenancy.planLimits().catch((e: unknown) => {
          warn("support: plan unavailable for intercom", {
            error: e instanceof Error ? e.message : String(e),
          });
          return { plan: null, status: null };
        }),
      ]);
      return {
        enabled: true,
        reason: null,
        appId: settings.intercomAppId,
        userHash: intercomUserHash(secret, a.userID),
        attributes: intercomAttributes({
          userId: a.userID,
          role,
          academyId: a.tenantID,
          academyName: summaries.tenants[0]?.name ?? "",
          plan: plan.plan,
          locale: req.locale ?? "en",
        }),
        region: settings.intercomRegion,
      };
    }),
);
