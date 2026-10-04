import {
  DEFAULT_CONSENT_TEXT_VERSION,
  MARKETING_DEFAULTS,
  validatePolicy,
  type MarketingPolicy,
} from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

/*
 * Marketing Settings (7.1) as `marketing.*` keys — the shape spec 049's `defineSettings`
 * declares, so the settings service's registry imports this file unchanged.
 *
 * INTEGRATION(049): `defineSettings` below is a local stand-in with 049's signature (module,
 * defs) → definitions; replace the import with `@academorix/settings`. `readSettings` /
 * `writeSettings` stand in for `settingOf(auth, key)` / `PUT /settings/values` and keep values
 * in `marketing_settings` until 049's "move" migrates them. Callers use only the three
 * functions here, so the swap touches this file alone.
 */

type Scope = "platform" | "plan" | "tenant" | "node" | "user";

/** INTEGRATION(049): the subset of `SettingDefinition` this module uses. */
interface SettingDefinition<T = unknown> {
  key: `${string}.${string}`;
  type: "boolean" | "integer" | "string" | "time" | "json";
  default: T;
  scopes: Scope[];
  permission: Partial<Record<Scope, string>>;
  sensitivity: "public" | "pii" | "secret";
  i18n: { label: string; description?: string };
  page: string;
  group: string;
  surfaces: ("console" | "mobile")[];
  validate?(value: T): string | null;
  ui?: { control?: string; min?: number; max?: number };
}

/** INTEGRATION(049): `defineSettings` from `@academorix/settings`. */
function defineSettings<const D extends Record<string, Omit<SettingDefinition, "key">>>(
  module: string,
  defs: D,
): { [K in keyof D]: SettingDefinition } {
  return Object.fromEntries(
    Object.entries(defs).map(([k, d]) => [k, { ...d, key: `${module}.${k}` }]),
  ) as { [K in keyof D]: SettingDefinition };
}

const EDIT = { tenant: "settings.tenant.edit" } as const;

export const DEFAULT_CONSENT_TEXT = {
  en: "I agree to receive news, offers and event invitations from the academy by the channels I choose. I can unsubscribe at any time.",
  ar: "أوافق على تلقي الأخبار والعروض ودعوات الفعاليات من الأكاديمية عبر القنوات التي أختارها، ويمكنني إلغاء الاشتراك في أي وقت.",
};

export default defineSettings("marketing", {
  emailFromName: {
    type: "string",
    default: "",
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.emailFromName" },
    page: "marketing",
    group: "senders",
    surfaces: ["console"],
    validate: (v) => (String(v).length > 60 ? "Use at most 60 characters" : null),
  },
  emailReplyTo: {
    type: "string",
    default: null,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.emailReplyTo" },
    page: "marketing",
    group: "senders",
    surfaces: ["console"],
    validate: (v) =>
      v === null || v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v))
        ? null
        : "Enter an email address",
  },
  consentText: {
    type: "json",
    default: DEFAULT_CONSENT_TEXT,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.consentText" },
    page: "marketing",
    group: "consent",
    surfaces: ["console"],
  },
  consentTextVersion: {
    type: "string",
    default: DEFAULT_CONSENT_TEXT_VERSION,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.consentTextVersion" },
    page: "marketing",
    group: "consent",
    surfaces: ["console"],
  },
  quietHours: {
    type: "json",
    default: MARKETING_DEFAULTS.quietHours,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.quietHours" },
    page: "marketing",
    group: "delivery",
    surfaces: ["console"],
  },
  frequencyCap: {
    type: "integer",
    default: MARKETING_DEFAULTS.frequencyCap,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.frequencyCap" },
    page: "marketing",
    group: "delivery",
    surfaces: ["console"],
    ui: { control: "number", min: 1, max: 7 },
  },
  approvalThreshold: {
    type: "integer",
    default: MARKETING_DEFAULTS.approvalThreshold,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.approvalThreshold" },
    page: "marketing",
    group: "delivery",
    surfaces: ["console"],
    ui: { control: "number", min: 1, max: 100000 },
  },
  timezone: {
    type: "string",
    default: MARKETING_DEFAULTS.timezone,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.timezone" },
    page: "marketing",
    group: "delivery",
    surfaces: ["console"],
  },
});

export interface MarketingSettings extends MarketingPolicy {
  emailFromName: string;
  emailReplyTo: string | null;
  consentText: { en: string; ar: string };
  consentTextVersion: string;
  version: number;
  updatedBy: string | null;
}

const defaults = (): MarketingSettings => ({
  emailFromName: "",
  emailReplyTo: null,
  consentText: DEFAULT_CONSENT_TEXT,
  consentTextVersion: DEFAULT_CONSENT_TEXT_VERSION,
  ...MARKETING_DEFAULTS,
  version: 0,
  updatedBy: null,
});

/** INTEGRATION(049): `settingOf(auth, "marketing.*")` — effective values with defaults. */
export async function readSettings(em: EntityManager): Promise<MarketingSettings> {
  const rows = await em.execute<
    { values: Partial<MarketingSettings>; version: number; updated_by: string | null }[]
  >(`SELECT "values", version, updated_by::text AS updated_by FROM marketing_settings`);
  const r = rows[0];
  const d = defaults();
  if (!r) return d;
  const v = r.values;
  return {
    emailFromName: v.emailFromName ?? d.emailFromName,
    emailReplyTo: v.emailReplyTo ?? d.emailReplyTo,
    consentText: v.consentText ?? d.consentText,
    consentTextVersion: v.consentTextVersion ?? d.consentTextVersion,
    quietHours: v.quietHours ?? d.quietHours,
    frequencyCap: v.frequencyCap ?? d.frequencyCap,
    approvalThreshold: v.approvalThreshold ?? d.approvalThreshold,
    timezone: v.timezone ?? d.timezone,
    version: r.version,
    updatedBy: r.updated_by ? toPublicId("user", r.updated_by) : null,
  };
}

export type SettingsPatch = Partial<
  Pick<
    MarketingSettings,
    | "emailFromName"
    | "emailReplyTo"
    | "consentText"
    | "quietHours"
    | "frequencyCap"
    | "approvalThreshold"
  >
>;

/** Validation of a patch against the current values (legal bounds, formats). */
export function validatePatch(current: MarketingSettings, patch: SettingsPatch): string[] {
  const next = { ...current, ...patch };
  const out = validatePolicy(next);
  if (next.emailFromName.length > 60) out.push("The sender name is at most 60 characters");
  if (next.emailReplyTo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.emailReplyTo))
    out.push("Enter a reply-to email address");
  if (!next.consentText.en.trim() || !next.consentText.ar.trim())
    out.push("Write the consent text in English and Arabic");
  if (next.consentText.en.length > 1000 || next.consentText.ar.length > 1000)
    out.push("The consent text is at most 1,000 characters");
  return out;
}

/**
 * INTEGRATION(049): `PUT /settings/values` per key. Optimistic on `version`; a changed consent
 * text gets a new version (records keep the version the person agreed to). Returns null on a
 * version conflict.
 */
export async function writeSettings(
  em: EntityManager,
  current: MarketingSettings,
  patch: SettingsPatch,
  expectedVersion: number,
  by: string,
): Promise<MarketingSettings | null> {
  const textChanged =
    patch.consentText &&
    (patch.consentText.en !== current.consentText.en ||
      patch.consentText.ar !== current.consentText.ar);
  const values = {
    emailFromName: patch.emailFromName ?? current.emailFromName,
    emailReplyTo:
      patch.emailReplyTo === undefined ? current.emailReplyTo : patch.emailReplyTo || null,
    consentText: patch.consentText ?? current.consentText,
    consentTextVersion: textChanged
      ? `${new Date().toISOString().slice(0, 10)}-v${current.version + 1}`
      : current.consentTextVersion,
    quietHours: patch.quietHours ?? current.quietHours,
    frequencyCap: patch.frequencyCap ?? current.frequencyCap,
    approvalThreshold: patch.approvalThreshold ?? current.approvalThreshold,
    timezone: current.timezone,
  };
  const res = await em.execute<{ version: number }[]>(
    `INSERT INTO marketing_settings (tenant_id, "values", version, updated_by, updated_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?::jsonb, 1, ?, now())
     ON CONFLICT (tenant_id) DO UPDATE
       SET "values" = EXCLUDED."values", version = marketing_settings.version + 1,
           updated_by = EXCLUDED.updated_by, updated_at = now()
       WHERE marketing_settings.version = ?
     RETURNING version`,
    [JSON.stringify(values), fromPublicId("user", by), expectedVersion],
  );
  if (res.length === 0) return null;
  if (expectedVersion === 0 && res[0]!.version !== 1) return null;
  return readSettings(em);
}
