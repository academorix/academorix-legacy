import { INTEGRATIONS, type IntegrationId } from "@academorix/domain";

/*
 * Providers the site may name, with the product's own status. The status is LOCKED: where the
 * provider is in the domain integrations catalogue (`INTEGRATIONS`) it is read from there (`soon`
 * -> coming, else live); otherwise it is declared here with the code that proves it. An operator
 * edits only the site fields (website_providers): wording, show on site, subprocessor facts.
 */

export const PROVIDER_GROUPS = [
  "payments",
  "messaging",
  "accounting",
  "support_desks",
  "sign_in",
  "automation",
  "ai",
  "infrastructure",
] as const;
export type ProviderGroup = (typeof PROVIDER_GROUPS)[number];
export type ProductStatus = "live" | "coming";

interface ProviderDef {
  key: string;
  name: string;
  group: ProviderGroup;
  /** The integrations catalogue entry that decides its status (locked). */
  integration?: IntegrationId;
  /** Declared when there is no catalogue entry; the comment names the evidence in code. */
  status?: ProductStatus;
}

export const PROVIDERS: readonly ProviderDef[] = [
  { key: "stripe", name: "Stripe", group: "payments", integration: "stripe" },
  { key: "unifonic", name: "Unifonic", group: "messaging", integration: "unifonic" },
  { key: "twilio", name: "Twilio", group: "messaging", integration: "twilio" },
  { key: "whatsapp", name: "WhatsApp", group: "messaging", integration: "whatsapp" },
  // Owner, 2026-11-16: Resend is OUR email provider (a subprocessor, shown as ours, Live): every
  // Academorix email is sent through it (services/platform/notifications email channel). Connecting
  // the academy's OWN Resend account stays Coming: that is the integrations catalogue's `resend`
  // entry (`soon`), listed separately as `resend_byo`.
  { key: "resend", name: "Resend", group: "messaging", status: "live" },
  {
    key: "resend_byo",
    name: "Resend (your own account)",
    group: "messaging",
    integration: "resend",
  },
  // Push: services/platform/notifications sends through Expo.
  { key: "expo", name: "Expo", group: "messaging", status: "live" },
  // The catalogue's `accounting` entry stands for Xero / QuickBooks (console connectors registry).
  { key: "quickbooks", name: "QuickBooks", group: "accounting", integration: "accounting" },
  { key: "xero", name: "Xero", group: "accounting", integration: "accounting" },
  { key: "odoo", name: "Odoo", group: "accounting", status: "coming" },
  { key: "zoho", name: "Zoho", group: "accounting", status: "coming" },
  // Support desks an academy may connect later. The outside support chat is out of the stack (owner,
  // 15 and 16 Nov, migration 6 removed its seeded row; declined for good on 23 Nov, ACA-2884); the
  // self-hosted support chat was retired on 29 Nov (ACA-2838, migration 11 removes its seeded row).
  { key: "zendesk", name: "Zendesk", group: "support_desks", status: "coming" },
  { key: "freshdesk", name: "Freshdesk", group: "support_desks", status: "coming" },
  { key: "tawk_to", name: "Tawk.to", group: "support_desks", status: "coming" },
  // packages/figentra/identity core/uae-pass.ts, console sign-in route.
  { key: "uae_pass", name: "UAE PASS", group: "sign_in", status: "live" },
  { key: "zapier", name: "Zapier", group: "automation", integration: "webhooks" },
  { key: "webhooks_api", name: "Webhooks and API", group: "automation", integration: "webhooks" },
  { key: "google_calendar", name: "Google Calendar", group: "automation", integration: "calendar" },
  { key: "footbar", name: "Footbar", group: "automation", integration: "footbar" },
  // ads_connector add-on: launchState "soon", off sale until it connects something (CTO 28 Nov).
  { key: "meta", name: "Meta", group: "automation", status: "coming" },
  { key: "tiktok", name: "TikTok", group: "automation", status: "coming" },
  { key: "snapchat", name: "Snapchat", group: "automation", status: "coming" },
  { key: "buffer", name: "Buffer", group: "automation", status: "coming" },
  { key: "youtube", name: "YouTube", group: "automation", status: "coming" },
  // services/platform/ai: @ai-sdk/anthropic and @ai-sdk/amazon-bedrock.
  { key: "anthropic", name: "Anthropic", group: "ai", status: "live" },
  { key: "amazon_bedrock", name: "Amazon Bedrock", group: "ai", status: "live" },
  // infra/selfhost on Hetzner Helsinki (ACA-4070): production hosting since 9 Dec 2026.
  { key: "hetzner", name: "Hetzner", group: "infrastructure", status: "live" },
  { key: "aws", name: "Amazon Web Services", group: "infrastructure", status: "live" },
  { key: "cloudflare", name: "Cloudflare", group: "infrastructure", status: "live" },
  { key: "twenty", name: "Twenty (self-hosted)", group: "infrastructure", status: "live" },
  { key: "glitchtip", name: "GlitchTip (self-hosted)", group: "infrastructure", status: "live" },
];

export const providerDef = (key: string) => PROVIDERS.find((p) => p.key === key);

/** The product's status for a provider: from the integrations catalogue where it is listed. */
export function productStatus(def: ProviderDef): ProductStatus {
  if (def.integration) {
    const i = INTEGRATIONS.find((x) => x.id === def.integration);
    return i?.soon ? "coming" : "live";
  }
  return def.status ?? "coming";
}

/**
 * The owner's rules the code is checked against; a mismatch is reported, never overridden. Set on
 * 2026-11-15 and updated on 2026-11-16: WhatsApp is Coming, Resend is ours (Live) while connecting
 * your own Resend is Coming, Google Calendar is Live. The outside support chat is out of the stack: it has
 * no row and no entry here (migration 6 removes the seeded row).
 */
export const OWNER_STATUS: Readonly<Record<string, ProductStatus | "never_shown">> = {
  stripe: "live",
  unifonic: "live",
  twilio: "live",
  whatsapp: "coming",
  resend: "live",
  resend_byo: "coming",
  footbar: "live",
  uae_pass: "live",
  zapier: "live",
  webhooks_api: "live",
  quickbooks: "coming",
  xero: "coming",
  odoo: "coming",
  google_calendar: "live",
  meta: "coming",
  tiktok: "coming",
  zendesk: "coming",
  freshdesk: "coming",
  tawk_to: "coming",
  zoho: "never_shown",
  snapchat: "never_shown",
  buffer: "never_shown",
  youtube: "never_shown",
};

/** Where the code's status differs from the owner's rule (for the report and the Ops screen). */
export function ownerDisagreements(): { key: string; code: ProductStatus; owner: string }[] {
  return PROVIDERS.flatMap((d) => {
    const owner = OWNER_STATUS[d.key];
    const code = productStatus(d);
    return owner && owner !== "never_shown" && owner !== code ? [{ key: d.key, code, owner }] : [];
  });
}

/*
 * Subprocessor facts that come from the code, not from the Ops board. `value` is what the product
 * proves; `lock` says an operator cannot change it:
 *   never       the owner's rule: never a subprocessor of ours (CRM Twenty, errors GlitchTip:
 *               self-hosted tools are not outside processors).
 *   from_code   Academorix sends through its OWN (managed) account, proven by an Encore `secret()` the
 *               code reads, so the provider processes personal data for us. Unifonic and Twilio:
 *               services/platform/notifications/src/modules/notifications/services/sms-config.service.ts (SMS) and services/id/identity/
 *               secrets.ts (Twilio Verify sign-in codes). An academy's own account (BYO) is the
 *               academy's processor, not ours; the managed one is ours.
 * Providers not listed are decided by an operator (site fields), with the seed's value as the start.
 */
export interface SubprocessorFact {
  value: boolean;
  lock: "never" | "from_code";
  evidence: string;
}

export const SUBPROCESSOR_FROM_CODE: Readonly<Record<string, SubprocessorFact>> = {
  twenty: {
    value: false,
    lock: "never",
    evidence: "Self-hosted (Figentra CRM, crm.figentra.com, UAE)",
  },
  glitchtip: {
    value: false,
    lock: "never",
    evidence: "Self-hosted (Figentra Errors, errors.figentra.com, UAE)",
  },
  unifonic: {
    value: true,
    lock: "from_code",
    evidence: "Managed account: secret UnifonicAppSid, notifications/sms-config.ts",
  },
  twilio: {
    value: true,
    lock: "from_code",
    evidence:
      "Managed account: secrets TwilioAccountSid / TwilioAuthToken, notifications/sms-config.ts and identity/secrets.ts",
  },
};

/** The effective subprocessor flag: the code's where it has a fact, else the operator's row. */
export const subprocessorOf = (key: string, row: boolean | undefined): boolean =>
  SUBPROCESSOR_FROM_CODE[key]?.value ?? row ?? false;
