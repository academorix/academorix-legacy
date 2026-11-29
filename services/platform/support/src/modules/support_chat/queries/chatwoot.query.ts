// Academorix file contract:
// Purpose: Support chat identity for the apps (GET /support/chat/identity): Chatwoot identifier hash and the fixed attribute set, or not-configured.
// Boundary: what chatwoot.query declares and nothing the rest of the support_chat module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { createHmac } from "node:crypto";

import { pinnedChatwootOrigin } from "@academorix/api";
import { api, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { consoleRoleOf } from "../../../../../../lib/audit";
import { caller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { chatAudience, guardianConsent, isGuardianRole } from "./intercom.query";
import { chatwootSecret } from "../services/secrets.service";
import { supportSettings } from "../services/settings-read.service";
import type { ChatwootAttributes, SupportChatIdentityWire } from "../../../../wire";

/*
 * Support chat provider + Chatwoot widget identity (spec 046 criteria 6.7–6.11, applied to the
 * self-hosted Chatwoot, Figentra Desk at desk.figentra.com, in the UAE).
 *
 * `GET /support/chat/identity` tells the apps which chat the platform runs
 * (`support.chat.provider`: none | intercom | chatwoot, default none) and, for Chatwoot, whether
 * the widget may load for this member and with what identity:
 *
 *   - the same audience rule as Intercom (`chatAudience`): staff while the academy's
 *     `support.chat.enabled` is on; guardians on mobile only while that same academy switch is
 *     on, the operator setting `support.chat.mobile` is on AND their own `support.chat.consent`
 *     is recorded;
 *   - never inside an Impersonation Session (an operator never chats as the member);
 *   - HMAC identity validation: `identifier_hash` = HMAC-SHA256(identifier) with the inbox's
 *     `ChatwootIdentityValidationToken`, computed here so the token never leaves the server. The
 *     hash never expires (it is a function of the user id and the token): rotating the token is
 *     the only way to invalidate it (apps/docs/src/internal/runbooks/ops-integrations-uae.md, "Rotation");
 *   - only the pinned Chatwoot origin (`pinnedChatwootOrigin`): desk.figentra.com (Figentra Desk),
 *     for every environment (staging has its own test inbox there);
 *   - Chatwoot receives exactly what Intercom receives: the user id (as the identifier), role,
 *     academy id and name, plan, locale. No name, email, phone, athlete, guardian, medical,
 *     safeguarding or message data; no free text.
 *
 * "intercom" answers `enabled: false, reason: "intercom"` here: the apps then ask
 * `GET /support/intercom/identity` (intercom.ts), which is the Intercom path unchanged.
 */

/** The Chatwoot custom-attribute allow-list. Adding a key is a privacy change: DPO sign-off first. */
export const CHATWOOT_ATTRIBUTE_KEYS = [
  "role",
  "academy_id",
  "academy_name",
  "plan",
  "locale",
] as const;

const LOCALES = new Set(["en", "ar", "ru"]);

/** Chatwoot's `identifier_hash`: HMAC-SHA256 of the identifier with the inbox token, hex. */
export function chatwootIdentifierHash(token: string, identifier: string): string {
  return createHmac("sha256", token).update(identifier).digest("hex");
}

/** Build the allow-listed custom attributes (pure; exported for the allow-list test). */
export function chatwootAttributes(input: {
  role: string;
  academyId: string;
  academyName: string;
  plan: string | null;
  locale: string;
}): ChatwootAttributes {
  return {
    role: input.role,
    academy_id: input.academyId,
    academy_name: input.academyName,
    plan: input.plan,
    locale: LOCALES.has(input.locale) ? input.locale : "en",
  };
}

export const supportChatIdentity = api(
  { expose: true, auth: true, method: "GET", path: "/support/chat/identity" },
  async (req: { locale?: Query<string> }): Promise<SupportChatIdentityWire> =>
    guard(async () => {
      const a = caller();
      const settings = await supportSettings(a.tenantID);
      const provider = settings.chatProvider;
      const off = (reason: string): SupportChatIdentityWire => ({
        provider,
        enabled: false,
        reason,
        chatwoot: null,
      });
      if (provider === "none") return off("disabled");
      if (provider === "intercom") return off("intercom");
      if (a.actingFor) return off("support_session");
      if (!a.tenantID) return off("no_academy");
      const consoleRole = consoleRoleOf(a);
      const grantRoles = a.grants.map((g) => g.role);
      const audience = chatAudience({
        consoleRole,
        grantRoles,
        chatEnabled: settings.chatEnabled,
        chatMobile: settings.chatMobile,
        guardianConsent:
          !consoleRole &&
          settings.chatMobile &&
          settings.chatEnabled &&
          grantRoles.some(isGuardianRole)
            ? await guardianConsent()
            : false,
      });
      if ("off" in audience) return off(audience.off);
      // Only the pinned origin (desk.figentra.com, Figentra Desk): a value set
      // before the pin, or by hand in the store, never becomes a script or identity target.
      const baseUrl = pinnedChatwootOrigin(settings.chatwootBaseUrl);
      if (!baseUrl || !settings.chatwootWebsiteToken) return off("not_configured");
      const token = chatwootSecret();
      if (!token) return off("not_configured");
      const [summaries, plan] = await Promise.all([
        tenancy.tenantSummaries({ ids: [a.tenantID] }),
        tenancy.planLimits().catch((e: unknown) => {
          warn("support: plan unavailable for chatwoot", {
            error: e instanceof Error ? e.message : String(e),
          });
          return { plan: null, status: null };
        }),
      ]);
      return {
        provider,
        enabled: true,
        reason: null,
        chatwoot: {
          baseUrl,
          websiteToken: settings.chatwootWebsiteToken,
          identifier: a.userID,
          identifierHash: chatwootIdentifierHash(token, a.userID),
          attributes: chatwootAttributes({
            role: audience.role,
            academyId: a.tenantID,
            academyName: summaries.tenants[0]?.name ?? "",
            plan: plan.plan,
            locale: req.locale ?? "en",
          }),
        },
      };
    }),
);
