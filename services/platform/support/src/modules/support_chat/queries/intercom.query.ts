// Academorix file contract:
// Purpose: Intercom identity (GET /support/intercom/identity) and the shared chat-audience and guardian-consent rules.
// Boundary: what intercom.query declares and nothing the rest of the support_chat module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { api, type Query } from "encore.dev/api";
import type jsonwebtoken from "jsonwebtoken";
import { warn } from "encore.dev/log";
import { settings as settingsSvc, tenancy } from "~encore/clients";

import { lazyRequire } from "../../../../../../lib/lazy-require";

// jsonwebtoken loads when the first Intercom token is signed, not at startup (ACA-2096).
const loadJwt = lazyRequire<typeof jsonwebtoken>("jsonwebtoken");

import { consoleRoleOf } from "../../../../../../lib/audit";
import { caller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { intercomSecret } from "../services/secrets.service";
import { supportSettings } from "../services/settings-read.service";
import type { IntercomAttributes, IntercomIdentityWire } from "../../../../wire";

/*
 * Intercom Messenger identity for console staff (spec 046, criteria 6.7–6.9, 6.11; owner decision
 * 2026-10-04). `GET /support/intercom/identity` answers whether the console may load the
 * Messenger and, when it may, the `intercom_user_jwt` — JWT signed with the `IntercomIdentitySecret`
 * Messenger API secret, computed here so the secret never leaves the server — and the ONLY
 * attributes Intercom ever receives: user id, role, academy id and name, plan, locale. No
 * athlete, guardian, medical, safeguarding or message data; no free text.
 *
 * Intercom is one of two chat providers (`support.chat.provider`; Chatwoot is in chatwoot.ts). This
 * path stays working but is off unless an operator picks "intercom": with any other provider it
 * answers `not_configured`, and the apps load no Messenger.
 *
 * Off (enabled: false, with a reason) when `support.chat.enabled` is off for the academy, the
 * caller is not academy staff, the caller is inside an Impersonation Session (an operator never
 * chats as the member), the app id is not configured, or the secret is not set.
 *
 * Guardians (the mobile app, spec 046 criterion 6.10) get the Messenger only while their academy's
 * `support.chat.enabled` is on (owner decision 2026-11-13: the academy's switch covers its families),
 * the operator setting `support.chat.mobile` is on AND they recorded their own consent (`support.chat.consent`,
 * user scope, read here from the Settings Service: the app's copy is never trusted). Their role
 * attribute is `guardian`; the attributes stay the same allow-list.
 */

const GUARDIAN_ROLES = new Set(["guardian", "parent_guardian"]);
export const isGuardianRole = (r: string | null) => !!r && GUARDIAN_ROLES.has(r);

/**
 * Who may chat and why not (pure; exported for the policy test). Staff wins over guardian. The
 * academy's `support.chat.enabled` gates everyone in the academy, staff and families alike.
 */
export function chatAudience(input: {
  consoleRole: string | null;
  grantRoles: readonly (string | null)[];
  chatEnabled: boolean;
  chatMobile: boolean;
  guardianConsent: boolean;
}): { role: string } | { off: "not_staff" | "disabled" | "no_consent" } {
  if (input.consoleRole)
    return input.chatEnabled ? { role: input.consoleRole } : { off: "disabled" };
  if (!input.grantRoles.some(isGuardianRole)) return { off: "not_staff" };
  // Owner decision 2026-11-13: the academy's own switch covers its families too. A guardian
  // needs the academy's `support.chat.enabled`, the platform's mobile setting and their consent.
  if (!input.chatMobile || !input.chatEnabled) return { off: "disabled" };
  return input.guardianConsent ? { role: "guardian" } : { off: "no_consent" };
}

/** The caller's own `support.chat.consent` (false when unreadable: no consent, no chat). */
export async function guardianConsent(): Promise<boolean> {
  try {
    const r = await settingsSvc.userValuesInternal({ keys: ["support.chat.consent"] });
    return r.entries[0]?.value === true;
  } catch (e) {
    warn("support: chat consent unavailable", {
      error: e instanceof Error ? e.message : String(e),
    });
    return false;
  }
}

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

/** JWT of the allow-listed attributes (carries `user_id`), HS256, expires in 1 hour — Intercom's `intercom_user_jwt`. */
export function intercomJwt(secret: string, attributes: IntercomAttributes): string {
  return loadJwt().sign(attributes, secret, { expiresIn: "1h" });
}

/** Build the allow-listed attributes (pure; exported for the allow-list test). */
export function intercomAttributes(input: {
  userId: string;
  role: string;
  academyId: string;
  academyName: string;
  plan: string | null;
  locale: string;
}): IntercomAttributes {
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
        intercomUserJwt: null,
        attributes: null,
        region: settings.intercomRegion,
      });
      if (a.actingFor) return off("support_session");
      if (!a.tenantID) return off("no_academy");
      const consoleRole = consoleRoleOf(a);
      const grantRoles = a.grants.map((g) => g.role);
      const audience = chatAudience({
        consoleRole,
        grantRoles,
        chatEnabled: settings.chatEnabled,
        chatMobile: settings.chatMobile,
        // Only a non-staff guardian with the flag on costs the extra read.
        guardianConsent:
          !consoleRole &&
          settings.chatMobile &&
          settings.chatEnabled &&
          grantRoles.some(isGuardianRole)
            ? await guardianConsent()
            : false,
      });
      if ("off" in audience) return off(audience.off);
      const role = audience.role;
      if (settings.chatProvider !== "intercom") return off("not_configured");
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
      const attributes = intercomAttributes({
        userId: a.userID,
        role,
        academyId: a.tenantID,
        academyName: summaries.tenants[0]?.name ?? "",
        plan: plan.plan,
        locale: req.locale ?? "en",
      });
      return {
        enabled: true,
        reason: null,
        appId: settings.intercomAppId,
        intercomUserJwt: intercomJwt(secret, attributes),
        attributes,
        region: settings.intercomRegion,
      };
    }),
);
