import {
  ACADEMY_PLAN_IDS,
  DEFAULT_TRADEMARKS,
  FOUNDING_OFFER_BOUNDS,
  FOUNDING_OFFER_DEFAULT_PLAN,
  FOUNDING_OFFER_SETTING_KEYS,
  END_OF_SERVICE_FROM_KEY,
  endOfServiceFromProblem,
  LEGAL_GATE_KEYS,
  namePrefixesError,
  NAMING_RULE_KEYS,
  PRIVACY_LEAD_KEYS,
  privacyLeadEmailProblem,
  privacyLeadNameProblem,
  RETENTION_WINDOW_KEYS,
  RETENTION_WINDOWS,
  retentionWindowProblem,
  STAFF_PHOTO_NOTICE_VERSION,
  staffPhotoNoticeValueError,
  type LegalGateKey,
  type RetentionWindowKey,
  validateTrademarks,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

import {
  ADD_ON_TRIAL_DAYS_DEFAULT,
  ADD_ON_TRIAL_DAYS_MAX,
  trialDaysError,
} from "../../add_on/functions/add-on-trial-rule.function";

import {
  MAX_SOCIAL_LINKS,
  plainLine,
  sanitiseFromName,
  sanitiseHttpsUrl,
  sanitisePhone,
  sanitiseReplyTo,
  SHORT_NAME_RULE,
  shortNameOf,
  socialLinksOf,
} from "./branding-name.function";

/** #65: one email-footer contact field (public academy info, shown on every academy email). */
const footerField = (
  key: "address" | "phone" | "contactEmail" | "website" | "socials",
  order: number,
  ok: (v: string) => boolean,
  rule: string,
  keywords: string[],
) => ({
  type: "string" as const,
  default: "",
  scopes: ["tenant" as const],
  permission: { tenant: "settings.tenant.edit" },
  validate: (v: unknown) => (String(v).trim() === "" || ok(String(v)) ? null : rule),
  sensitivity: "public" as const,
  i18n: {
    label: `setting.branding.email.${key}`,
    description: `setting.branding.email.${key}.description`,
  },
  keywords: ["email", "footer", ...keywords],
  page: "branding",
  group: "email",
  order,
  surfaces: ["console" as const],
});

/*
 * tenancy's settings (spec 049 Definitions File — data only, never an Encore primitive; the
 * Settings Service and `pnpm academorix gen settings` import it).
 *
 * `units.system` (X.46, Settings → General → Units): how measured distances and speeds read
 * across the console (wearable sessions, team load). Values are stored in SI units everywhere;
 * this key only changes how they are shown, for everyone in the academy.
 *
 * `tenancy.naming.teamPrefixes` / `groupPrefixes` / `channelPrefixes` (L5, ACA-1841;
 * naming-rules.ts): the academy's name prefixes for new teams, chat groups and channels, offered as
 * a hint on create and never forced. Up to ten short prefixes per kind; a team prefix may hold
 * `{ageGroup}`. Empty by default (no sport-specific prefix in code). Written only by
 * PUT /tenancy/naming-rules (staff with `settings.tenant.edit` at the academy), which checks the
 * `tenancy.namingRules` flag first.
 */

/**
 * The coded settings pages of the console (`apps/academorix/console/.../settings/specs.tsx`, plus General),
 * saved as one JSON document per page (spec 049, row 2.8d: the former `scope_settings` store).
 * `GET|PATCH /settings/:key` (`<scopeId|tenant>:<page>`) read and write these keys at the
 * academy or the node. Add a page here when a new coded settings page ships.
 */
export const SETTINGS_PAGES = [
  "billing",
  "calendar",
  "documents",
  "domains",
  "general",
  "invoicing",
  "languages",
  "locations",
  "memberships",
  "notifications",
  "payments",
  "policies",
  "privacy",
  "profile",
  "seasons",
  "wallets",
  "website",
] as const;
export type SettingsPage = (typeof SETTINGS_PAGES)[number];

/** The Setting Key a page's values are stored under. */
export const pageSettingKey = (page: SettingsPage) => `pages.${page}` as const;

const MAX_PAGE_VALUES = 200;

/** A page document: a plain object of string | number | boolean | string[] | null values. */
function pageValuesError(v: unknown): string | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return "must be an object";
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length > MAX_PAGE_VALUES) return "has too many values";
  for (const [, x] of entries) {
    const ok =
      x === null ||
      typeof x === "string" ||
      typeof x === "number" ||
      typeof x === "boolean" ||
      (Array.isArray(x) && x.every((i) => typeof i === "string"));
    if (!ok) return "holds only text, numbers, yes/no and lists of text";
  }
  return null;
}

const pageKeys = Object.fromEntries(
  SETTINGS_PAGES.map((page, i) => [
    pageSettingKey(page),
    {
      type: "json" as const,
      default: {},
      scopes: ["tenant" as const, "node" as const],
      permission: { tenant: "settings.tenant.edit", node: "settings.tenant.edit" },
      validate: pageValuesError,
      sensitivity: "public" as const,
      i18n: {
        label: `setting.pages.${page}`,
        description: "setting.pages.description",
      },
      keywords: ["settings page", page],
      page: "general",
      group: "savedPages",
      order: 100 + i,
      ui: { customPage: "settings-pages" },
      surfaces: ["console" as const],
    },
  ]),
);

export const GRACE_DAYS_RANGE = { min: 1, max: 14 } as const;
export const WATCH_DAYS_RANGE = { min: 7, max: 30 } as const;
export const UNKNOWN_FLAG_DAYS_RANGE = { min: 1, max: 14 } as const;

const days = (range: { min: number; max: number }) => (v: unknown) =>
  Number.isInteger(v) && Number(v) >= range.min && Number(v) <= range.max
    ? null
    : `Choose a whole number of days from ${range.min} to ${range.max}`;

export default defineSettings("tenancy", {
  ...pageKeys,
  [NAMING_RULE_KEYS.team]: {
    type: "string[]",
    default: [],
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    writtenBy: "PUT /tenancy/naming-rules",
    validate: (v) => namePrefixesError("team", v),
    sensitivity: "public",
    i18n: {
      label: "setting.tenancy.naming.teamPrefixes",
      description: "setting.tenancy.naming.teamPrefixes.description",
    },
    keywords: ["naming", "prefix", "name", "team"],
    page: "general",
    group: "naming",
    order: 1,
    // Its own screen waits for its board; the console offers the keys only with the flag on.
    ui: { customPage: "namingRules" },
    surfaces: ["console"],
  },
  [NAMING_RULE_KEYS.group]: {
    type: "string[]",
    default: [],
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    writtenBy: "PUT /tenancy/naming-rules",
    validate: (v) => namePrefixesError("group", v),
    sensitivity: "public",
    i18n: {
      label: "setting.tenancy.naming.groupPrefixes",
      description: "setting.tenancy.naming.groupPrefixes.description",
    },
    keywords: ["naming", "prefix", "name", "group", "chat"],
    page: "general",
    group: "naming",
    order: 2,
    // Its own screen waits for its board; the console offers the keys only with the flag on.
    ui: { customPage: "namingRules" },
    surfaces: ["console"],
  },
  [NAMING_RULE_KEYS.channel]: {
    type: "string[]",
    default: [],
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    writtenBy: "PUT /tenancy/naming-rules",
    validate: (v) => namePrefixesError("channel", v),
    sensitivity: "public",
    i18n: {
      label: "setting.tenancy.naming.channelPrefixes",
      description: "setting.tenancy.naming.channelPrefixes.description",
    },
    keywords: ["naming", "prefix", "name", "channel", "announcement"],
    page: "general",
    group: "naming",
    order: 3,
    // Its own screen waits for its board; the console offers the keys only with the flag on.
    ui: { customPage: "namingRules" },
    surfaces: ["console"],
  },
  "units.system": {
    type: "enum",
    default: "metric",
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: { label: "setting.units.system", description: "setting.units.system.description" },
    keywords: ["units", "metric", "imperial", "km", "miles"],
    page: "general",
    group: "units",
    order: 1,
    ui: {
      options: [
        { id: "metric", i18n: "setting.option.units.metric" },
        { id: "imperial", i18n: "setting.option.units.imperial" },
      ],
    },
    surfaces: ["console"],
  },
  // Staff official photos (owner decision 2026-11-14, staff-photos.ts): what happens to a staff
  // member without an approved photo. `warn` (default): lists show "Photo needed". `block`: the
  // vetting gate (safety `staffClearance`) also refuses NEW team / session / private-session
  // assignments; nobody already assigned is removed. Read with `staffPhotoMode` (unknown = warn).
  "staff.officialPhoto.missing": {
    type: "enum",
    default: "warn",
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.staff.officialPhoto.missing",
      description: "setting.staff.officialPhoto.missing.description",
    },
    keywords: ["staff", "photo", "official photo", "approval", "coach", "vetting"],
    page: "general",
    group: "staffPhotos",
    order: 1,
    ui: {
      customPage: "users-access",
      options: [
        { id: "warn", i18n: "setting.option.staffPhoto.warn" },
        { id: "block", i18n: "setting.option.staffPhoto.block" },
      ],
    },
    surfaces: ["console"],
  },
  // The staff notice line before an official photo is shown (ACA-683, SP-4; CTO decision
  // 2026-11-26; rules in `@academorix/domain` staff-photos.ts). `staff.photo.requireAcknowledgement`
  // (academy, on by default): a staff member's approved photo is shown to others only once they
  // acknowledged the notice line. `staff.photo.noticeAcknowledged` (the member's own value in this
  // academy): the notice version they acknowledged, `""` until then; its settings history is the
  // record (who + when).
  "staff.photo.requireAcknowledgement": {
    type: "boolean",
    default: true,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.staff.photo.requireAcknowledgement",
      description: "setting.staff.photo.requireAcknowledgement.description",
    },
    keywords: ["staff", "photo", "official photo", "notice", "acknowledge", "families"],
    page: "general",
    group: "staffPhotos",
    order: 2,
    ui: { customPage: "users-access" },
    surfaces: ["console"],
  },
  "staff.photo.noticeAcknowledged": {
    type: "string",
    default: "",
    scopes: ["user"],
    permission: {},
    perTenantUser: true,
    validate: (v) => staffPhotoNoticeValueError(v),
    sensitivity: "public",
    i18n: {
      label: "setting.staff.photo.noticeAcknowledged",
      description: "setting.staff.photo.noticeAcknowledged.description",
    },
    keywords: ["staff", "photo", "notice", "acknowledge", STAFF_PHOTO_NOTICE_VERSION],
    page: "general",
    group: "staffPhotos",
    order: 3,
    ui: { customPage: "users-access" },
    surfaces: ["console"],
  },
  // Spec 057 §4.7 (V.7). `brandingFor` applies the `academyBranding` plan gate to all of them, so
  // no `planGate` here (the Settings Service's gate ranks plans, not capabilities).
  // E15: DNS providers (the host in their `_domainconnect` TXT record) that accepted our Domain
  // Connect template (apps/academorix/docs/src/internal/domain-connect). EMPTY by default: no one-click DNS offer until set.
  "domains.connect.providers": {
    type: "json",
    default: [],
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Array.isArray(v) &&
      v.every(
        (h) =>
          typeof h === "string" &&
          /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/.test(h),
      )
        ? null
        : "Use a list of lower-case provider hosts, for example domainconnect.api.example.com",
    sensitivity: "public",
    i18n: {
      label: "setting.domains.connect.providers",
      description: "setting.domains.connect.providers.description",
    },
    keywords: ["dns", "domain connect", "provider", "domains"],
    page: "platform",
    group: "domains",
    order: 1,
    surfaces: ["console"],
  },
  // ACA-2114: the filings behind the trade mark sign. EMPTY by default: every claimed mark shows
  // the trade mark sign, and a record with a certificate date AND number (a person checked the
  // certificate) flips only that mark, type, country and class to the registered sign. The code
  // seed of claimed marks and the one helper are in `@academorix/domain` `trademarks.ts`.
  "platform.trademarks": {
    type: "json",
    default: DEFAULT_TRADEMARKS,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) => validateTrademarks(v),
    sensitivity: "public",
    i18n: {
      label: "setting.platform.trademarks",
      description: "setting.platform.trademarks.description",
    },
    keywords: ["trademark", "trade mark", "brand", "registered", "certificate", "symbol"],
    page: "platform",
    group: "brand",
    order: 1,
    surfaces: ["console"],
  },
  // ACA-193: the residency guard (platform/service-kit/region-guard.ts). Off: a cross-region request is logged
  // (region and cell, no tenant). On: it is refused. Dev and staging may turn it on; production
  // only through the owner's production approval.
  "platform.residency.enforce": {
    type: "boolean",
    default: false,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: {
      label: "setting.platform.residency.enforce",
      description: "setting.platform.residency.enforce.description",
    },
    keywords: ["residency", "data region", "cell", "cross-region", "kill switch"],
    page: "platform",
    group: "residency",
    order: 1,
    surfaces: ["console"],
  },
  "branding.email.fromName": {
    type: "string",
    default: "", // "" = the academy name
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      String(v) === "" || sanitiseFromName(String(v)) === String(v).trim()
        ? null
        : "Use a plain name: no addresses, links or quotes, at most 64 characters, and not Academorix or a mail provider",
    sensitivity: "public",
    i18n: {
      label: "setting.branding.email.fromName",
      description: "setting.branding.email.fromName.description",
    },
    keywords: ["email", "sender", "from", "name"],
    page: "branding",
    group: "email",
    order: 1,
    surfaces: ["console"],
  },
  "branding.email.replyTo": {
    type: "string",
    default: "", // "" = no Reply-To
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      String(v).trim() === "" || sanitiseReplyTo(String(v)) !== null
        ? null
        : "Use one email address the academy reads, not an Academorix address",
    // Saving it mails a one-time code to the address (reply-to.ts); `brandingFor` uses it only
    // once that code was entered. The validator checks the format, the code proves the mailbox.
    // May be a named person's mailbox: masked in the settings audit like other personal data.
    sensitivity: "pii",
    i18n: {
      label: "setting.branding.email.replyTo",
      description: "setting.branding.email.replyTo.description",
    },
    keywords: ["email", "reply", "reply-to", "address"],
    page: "branding",
    group: "email",
    order: 2,
    surfaces: ["console"],
  },
  "branding.email.address": footerField(
    "address",
    3,
    (v) => plainLine(v, 200) === v.replace(/\s+/g, " ").trim(),
    "Use one line of up to 200 characters",
    ["address", "location"],
  ),
  "branding.email.phone": footerField(
    "phone",
    4,
    (v) => sanitisePhone(v) !== null,
    "Use a phone number: digits, spaces and + ( ) -",
    ["phone", "contact"],
  ),
  "branding.email.contactEmail": footerField(
    "contactEmail",
    5,
    (v) => sanitiseReplyTo(v) !== null,
    "Use one email address the academy reads, not an Academorix address",
    ["contact", "address"],
  ),
  "branding.email.website": footerField(
    "website",
    6,
    (v) => sanitiseHttpsUrl(v) !== null,
    "Use a full https:// link",
    ["website", "link"],
  ),
  "branding.email.socials": footerField(
    "socials",
    7,
    (v) => socialLinksOf(v) !== null,
    `Use up to ${MAX_SOCIAL_LINKS} full https:// links, separated by spaces`,
    ["social", "instagram", "facebook", "tiktok", "links"],
  ),
  // V.18: the name on push for members of 2+ academies ("" = the academy name). Always the
  // academy's own name: it is shown with or without the branding entitlement.
  "branding.shortName": {
    type: "string",
    default: "",
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) => (shortNameOf(String(v)) === String(v).trim() ? null : SHORT_NAME_RULE),
    sensitivity: "public",
    i18n: {
      label: "setting.branding.shortName",
      description: "setting.branding.shortName.description",
    },
    keywords: ["short name", "push", "abbreviation", "nickname"],
    page: "branding",
    group: "push",
    order: 0,
    surfaces: ["console"],
  },
  "branding.push.academyName": {
    type: "boolean",
    default: true,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.branding.push.academyName",
      description: "setting.branding.push.academyName.description",
    },
    keywords: ["push", "notification", "short name"],
    page: "branding",
    group: "push",
    order: 1,
    surfaces: ["console"],
  },
  // Row 2.71 (owner decision D-10): days an Academorix renewal may stay unpaid before the academy
  // turns read-only for staff, and before it is suspended (dunning.ts). Platform settings an
  // operator may override per academy; never the academy's own to change.
  "billing.dunning.readOnlyDays": {
    type: "integer",
    default: 14,
    scopes: ["platform", "tenant"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 90 ? null : "Choose 1 to 90 days",
    sensitivity: "public",
    i18n: {
      label: "setting.billing.dunning.readOnlyDays",
      description: "setting.billing.dunning.readOnlyDays.description",
    },
    keywords: ["billing", "unpaid", "read-only", "dunning"],
    page: "platform",
    group: "billing",
    order: 1,
    surfaces: ["console"],
  },
  // P21 (ACA-764): how many days an academy's own trial of an add-on runs (add-on-trials.ts). Platform
  // value an operator may set; the code's 14 days are the seed and the fallback.
  "billing.addOns.trialDays": {
    type: "integer",
    default: ADD_ON_TRIAL_DAYS_DEFAULT,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: trialDaysError,
    sensitivity: "public",
    i18n: {
      label: "setting.billing.addOns.trialDays",
      description: "setting.billing.addOns.trialDays.description",
    },
    keywords: ["add-on", "trial", "days", "apps"],
    page: "platform",
    group: "billing",
    order: 3,
    ui: { min: 1, max: ADD_ON_TRIAL_DAYS_MAX, unit: "setting.unit.days" },
    surfaces: ["console"],
  },
  "billing.dunning.suspendDays": {
    type: "integer",
    default: 30,
    scopes: ["platform", "tenant"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 180 ? null : "Choose 1 to 180 days",
    sensitivity: "public",
    i18n: {
      label: "setting.billing.dunning.suspendDays",
      description: "setting.billing.dunning.suspendDays.description",
    },
    keywords: ["billing", "unpaid", "suspend", "dunning"],
    page: "platform",
    group: "billing",
    order: 2,
    surfaces: ["console"],
  },
  // ACA-2135 (owner "founding yes", 23 Nov 2026): the Founding Academies offer's terms. Ops-global
  // (platform scope, operators only); read by tenancy through `founding-terms.ts`. Defaults and
  // bounds are `FOUNDING_OFFER_BOUNDS` in @academorix/domain (one list with the reader).
  [FOUNDING_OFFER_SETTING_KEYS.places]: foundingNumber("places", 1, null, [
    "founding",
    "places",
    "invitation",
  ]),
  [FOUNDING_OFFER_SETTING_KEYS.freeMonths]: foundingNumber("freeMonths", 2, "setting.unit.months", [
    "founding",
    "free",
    "months",
  ]),
  [FOUNDING_OFFER_SETTING_KEYS.monthlyPriceMinor]: foundingNumber("monthlyPriceMinor", 3, null, [
    "founding",
    "price",
  ]),
  [FOUNDING_OFFER_SETTING_KEYS.plan]: {
    type: "enum",
    default: FOUNDING_OFFER_DEFAULT_PLAN,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: {
      label: "setting.foundingOffer.plan",
      description: "setting.foundingOffer.plan.description",
    },
    keywords: ["founding", "plan"],
    page: "platform",
    group: "foundingOffer",
    order: 4,
    ui: {
      options: ACADEMY_PLAN_IDS.map((id) => ({
        id,
        i18n: `setting.option.foundingOffer.plan.${id}`,
      })),
    },
    surfaces: ["console"],
  },
  [FOUNDING_OFFER_SETTING_KEYS.noticeDays]: foundingNumber("noticeDays", 5, "setting.unit.days", [
    "founding",
    "notice",
    "first charge",
  ]),
  // Row E10: the starter policy texts (policies.ts). Off everywhere until Figentra's counsel has
  // approved the wording; an operator turns it on. Drafting and publishing never depend on it.
  "policies.starterTemplates": {
    type: "boolean",
    default: false,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: {
      label: "setting.policies.starterTemplates",
      description: "setting.policies.starterTemplates.description",
    },
    keywords: ["policies", "terms", "refund", "privacy", "starter", "counsel"],
    page: "platform",
    group: "policies",
    order: 1,
    surfaces: ["console"],
  },
  // ACA-2165: the founding agreement (the order form) is signed in the app against these three
  // values, which the owner sets when the signed-off text is published: its version, the SHA-256 of
  // the approved file, and the page that shows it. None set = it cannot be accepted
  // (`tenancy_requirements_agreement_unavailable`); the Terms, DPA and privacy notice live in code.
  "legal.foundingAgreement.version": {
    type: "string",
    default: "",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      String(v).trim() === "" || (String(v).trim().length <= 40 && !/\s/.test(String(v).trim()))
        ? null
        : "Enter a version such as 1.5 (no spaces, at most 40 characters), or leave it empty",
    sensitivity: "public",
    i18n: {
      label: "setting.legal.foundingAgreement.version",
      description: "setting.legal.foundingAgreement.version.description",
    },
    keywords: ["founding", "agreement", "order form", "legal", "version"],
    page: "platform",
    group: "legal",
    order: 1,
    surfaces: ["console"],
  },
  "legal.foundingAgreement.sha256": {
    type: "string",
    default: "",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      String(v).trim() === "" || /^[0-9a-f]{64}$/.test(String(v).trim())
        ? null
        : "Enter the SHA-256 of the approved file: 64 lowercase hexadecimal characters, or leave it empty",
    sensitivity: "public",
    i18n: {
      label: "setting.legal.foundingAgreement.sha256",
      description: "setting.legal.foundingAgreement.sha256.description",
    },
    keywords: ["founding", "agreement", "order form", "legal", "hash", "sha256"],
    page: "platform",
    group: "legal",
    order: 2,
    surfaces: ["console"],
  },
  "legal.foundingAgreement.path": {
    type: "string",
    default: "",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      String(v).trim() === "" || /^(\/[A-Za-z0-9._~\-/]*|https:\/\/[^\s]+)$/.test(String(v).trim())
        ? null
        : "Enter a path on the site such as /legal/founding-agreement, or an https address, or leave it empty",
    sensitivity: "public",
    i18n: {
      label: "setting.legal.foundingAgreement.path",
      description: "setting.legal.foundingAgreement.path.description",
    },
    keywords: ["founding", "agreement", "order form", "legal", "link", "path"],
    page: "platform",
    group: "legal",
    order: 3,
    surfaces: ["console"],
  },
  // Legal v2.2 T09 / T11 (`@academorix/domain` end-of-service.ts): the day the end-of-service
  // lifecycle is in force from (export days 1–30, archive 31–90, deletion by day 90 for an expired
  // trial). EMPTY by default: an expired trial stays read-only and nothing is deleted until an
  // operator sets the day the v2.2 terms take effect.
  [END_OF_SERVICE_FROM_KEY]: {
    type: "string",
    default: "",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: endOfServiceFromProblem,
    sensitivity: "public",
    i18n: {
      label: "setting.legal.endOfService.from",
      description: "setting.legal.endOfService.from.description",
    },
    keywords: ["trial", "retention", "archive", "delete", "export", "legal", "lifecycle"],
    page: "platform",
    group: "legal",
    order: 4,
    surfaces: ["console"],
  },
  // Legal v2.2 product gates (`@academorix/domain` legal-gates.ts): OFF in production until legal
  // clears them, ON elsewhere ("default"); an operator's "on" / "off" wins. Changes are audited.
  ...Object.fromEntries(LEGAL_GATE_KEYS.map((key, i) => [key, legalGate(key, 5 + i)])),
  // Owner decision 17 (C), ACA-2014: the internal Privacy Lead, shown where a DPO's contact would
  // be. A role and a role address only; EMPTY by default, nothing seeded, no DPO named.
  [PRIVACY_LEAD_KEYS.name]: {
    type: "string",
    default: "",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: privacyLeadNameProblem,
    sensitivity: "public",
    i18n: {
      label: "setting.legal.privacyLead.name",
      description: "setting.legal.privacyLead.name.description",
    },
    keywords: ["privacy", "privacy lead", "dpo", "data protection", "contact", "legal"],
    page: "platform",
    group: "legal",
    order: 7,
    surfaces: ["console"],
  },
  [PRIVACY_LEAD_KEYS.email]: {
    type: "string",
    default: "",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: privacyLeadEmailProblem,
    sensitivity: "public",
    i18n: {
      label: "setting.legal.privacyLead.email",
      description: "setting.legal.privacyLead.email.description",
    },
    keywords: ["privacy", "privacy lead", "dpo", "data protection", "email", "contact", "legal"],
    page: "platform",
    group: "legal",
    order: 8,
    surfaces: ["console"],
  },
  // Row 2.8 (spec 043 / 049): the academy's Tenant Theme Input (logo pair, tab icon, colours,
  // radius, typeface, default mode), formerly the `tenants.theme` column. Edited only through
  // `PATCH /tenancy/theme` (plan gate, @academorix/theming validation, logo attach, audit); this
  // key is its storage, so the Settings page shows it as the Branding Custom Page.
  "branding.theme": {
    type: "json",
    default: null,
    scopes: ["tenant"],
    permission: {},
    // Every member write goes through `PATCH /tenancy/theme` (its checks); the generic settings
    // route is closed to academies so it cannot skip them.
    operatorOnly: true,
    validate: (v) =>
      v === null || (typeof v === "object" && !Array.isArray(v))
        ? null
        : "must be a theme object or null",
    sensitivity: "public",
    i18n: {
      label: "setting.branding.theme",
      description: "setting.branding.theme.description",
    },
    keywords: ["branding", "theme", "logo", "colour", "color", "font", "radius"],
    page: "branding",
    group: "theme",
    order: 0,
    ui: { customPage: "branding" },
    surfaces: ["console"],
  },
  // Plan sites-builder §7.2 (review F7): the theme staged in the Website editor's Brand tab,
  // `{ version: 1, theme, baseVersion, base }`, applied to `branding.theme` at the website's
  // Publish. Written only through `/tenancy/theme/draft` (permission, plan, `sites.builder` and
  // the same validation as `PATCH /tenancy/theme`); the generic route is closed to academies.
  "branding.themeDraft": {
    type: "json",
    default: null,
    scopes: ["tenant"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      v === null || (typeof v === "object" && !Array.isArray(v))
        ? null
        : "must be a staged theme object or null",
    sensitivity: "public",
    i18n: {
      label: "setting.branding.themeDraft",
      description: "setting.branding.themeDraft.description",
    },
    keywords: ["branding", "theme", "website", "staged", "draft"],
    page: "branding",
    group: "theme",
    order: 1,
    ui: { customPage: "website" },
    surfaces: ["console"],
  },
  "branding.fallback": {
    type: "boolean",
    default: false,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: {
      label: "setting.branding.fallback",
      description: "setting.branding.fallback.description",
    },
    keywords: ["branding", "incident", "kill switch"],
    page: "branding",
    group: "platform",
    order: 1,
    surfaces: ["console"],
  },
  // Row 2.72 (owner decision 8.13): usage credits are one pool per organization; each academy may
  // be capped per calendar month. 0 = no cap (the default: the academy shares the whole pool).
  // Keys mirror CREDIT_CAP_SETTING in @academorix/domain.
  ...creditCap("ai", 1),
  ...creditCap("sms", 2),
  ...creditCap("whatsapp", 3),
  // Video Analytics (owner decision 2026-11-12): videos a month, pooled like the others.
  ...creditCap("video", 4),
  // Tenant erasure (row 7.10, apps/academorix/docs/src/internal/policies/tenant-erasure.md): how long the statutory carve-outs
  // are kept after the academy is erased. The platform defaults are floors — an academy may
  // lengthen a period, never shorten it below the minimum (owner decision P-7: financial
  // records five years from the end of the VAT period each belongs to; safeguarding 7 years after the case closes, or the child's 25th
  // birthday when later; the audit log outlives the academy for its own 7 years).
  // Integration decision (launch batch F): the carve-out retention sweeps (commerce, finance,
  // safety, audit `retention.ts`) hard-delete an erased academy's ledger, sealed safeguarding
  // cases and audit log. OFF everywhere until the owner turns retention purges on: while it is
  // off `retentionTargets` (erasure.ts) answers no academy, so every sweep deletes nothing.
  "retention.purge.enabled": {
    type: "boolean",
    default: false,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: {
      label: "setting.retention.purge.enabled",
      description: "setting.retention.purge.enabled.description",
    },
    keywords: ["retention", "purge", "erasure", "ledger", "safeguarding", "audit", "kill switch"],
    page: "platform",
    group: "retention",
    order: 1,
    surfaces: ["console"],
  },
  "retention.financial.years": {
    type: "integer",
    default: 5,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 5 && Number(v) <= 25
        ? null
        : "Choose at least 5 years (the minimum, counted from the end of each record's VAT period)",
    sensitivity: "public",
    i18n: {
      label: "setting.retention.financial.years",
      description: "setting.retention.financial.years.description",
    },
    keywords: ["retention", "financial", "invoices", "statutory", "delete"],
    page: "privacy",
    group: "retention",
    order: 1,
    ui: { control: "number", min: 5, max: 25, unit: "setting.unit.years" },
    surfaces: ["console"],
  },
  "retention.safeguarding.yearsAfterClose": {
    type: "integer",
    default: 7,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 7 && Number(v) <= 25
        ? null
        : "Choose at least 7 years (the statutory minimum)",
    sensitivity: "public",
    i18n: {
      label: "setting.retention.safeguarding.yearsAfterClose",
      description: "setting.retention.safeguarding.yearsAfterClose.description",
    },
    keywords: ["retention", "safeguarding", "sealed", "statutory", "delete"],
    page: "privacy",
    group: "retention",
    order: 2,
    ui: { control: "number", min: 7, max: 25, unit: "setting.unit.years" },
    surfaces: ["console"],
  },
  "retention.audit.years": {
    type: "integer",
    default: 7,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 7 && Number(v) <= 25
        ? null
        : "Choose at least 7 years (the statutory minimum)",
    sensitivity: "public",
    i18n: {
      label: "setting.retention.audit.years",
      description: "setting.retention.audit.years.description",
    },
    keywords: ["retention", "audit log", "history", "delete"],
    page: "privacy",
    group: "retention",
    order: 3,
    ui: { control: "number", min: 7, max: 25, unit: "setting.unit.years" },
    surfaces: ["console"],
  },
  // DPIA C7: per-call AI usage detail (who, which capability, token counts) is folded into
  // monthly totals after this many months; the totals stay for billing. 13 by default so a
  // month can always be compared with the same month last year.
  "retention.ai.usageMonths": {
    type: "integer",
    default: 13,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 13 && Number(v) <= 120
        ? null
        : "Choose from 13 to 120 months",
    sensitivity: "public",
    i18n: {
      label: "setting.retention.ai.usageMonths",
      description: "setting.retention.ai.usageMonths.description",
    },
    keywords: ["retention", "ai", "usage", "delete"],
    page: "privacy",
    group: "retention",
    order: 4,
    ui: { control: "number", min: 13, max: 120, unit: "setting.unit.months" },
    surfaces: ["console"],
  },
  // HARDCODED-SCAN-PLAN move 8 (ACA-1547): the fixed day-count windows (grace periods, 30 and 90
  // day purges) an operator can set. Defaults, bounds and what each one covers: `RETENTION_WINDOWS`
  // in @academorix/domain, which the services' fallback and the privacy notice read too.
  ...Object.fromEntries(RETENTION_WINDOW_KEYS.map((key, i) => [key, retentionWindow(key, 10 + i)])),

  "tenancy.domains.graceDays": {
    type: "integer",
    default: 7,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: days(GRACE_DAYS_RANGE),
    sensitivity: "public",
    i18n: {
      label: "setting.tenancy.domains.graceDays",
      description: "setting.tenancy.domains.graceDays.description",
    },
    keywords: ["domain", "custom domain", "grace", "hostname", "dns"],
    page: "platform",
    group: "domains",
    order: 1,
    ui: {
      control: "number",
      min: GRACE_DAYS_RANGE.min,
      max: GRACE_DAYS_RANGE.max,
      unit: "setting.unit.days",
    },
    surfaces: ["console"],
  },
  "tenancy.domains.watchDays": {
    type: "integer",
    default: 14,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: days(WATCH_DAYS_RANGE),
    sensitivity: "public",
    i18n: {
      label: "setting.tenancy.domains.watchDays",
      description: "setting.tenancy.domains.watchDays.description",
    },
    keywords: ["domain", "custom domain", "watch", "health", "dns"],
    page: "platform",
    group: "domains",
    order: 2,
    ui: {
      control: "number",
      min: WATCH_DAYS_RANGE.min,
      max: WATCH_DAYS_RANGE.max,
      unit: "setting.unit.days",
    },
    surfaces: ["console"],
  },
  "tenancy.domains.unknownFlagDays": {
    type: "integer",
    default: 3,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: days(UNKNOWN_FLAG_DAYS_RANGE),
    sensitivity: "public",
    i18n: {
      label: "setting.tenancy.domains.unknownFlagDays",
      description: "setting.tenancy.domains.unknownFlagDays.description",
    },
    keywords: ["domain", "custom domain", "unknown", "health check", "flag"],
    page: "platform",
    group: "domains",
    order: 3,
    ui: {
      control: "number",
      min: UNKNOWN_FLAG_DAYS_RANGE.min,
      max: UNKNOWN_FLAG_DAYS_RANGE.max,
      unit: "setting.unit.days",
    },
    surfaces: ["console"],
  },
});

function retentionWindow(key: RetentionWindowKey, order: number) {
  const w = RETENTION_WINDOWS[key];
  return {
    type: "integer",
    default: w.default,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v: unknown) => retentionWindowProblem(key, v),
    sensitivity: "public",
    i18n: { label: `setting.${key}`, description: `setting.${key}.description` },
    keywords: ["retention", "delete", "purge", "days", "privacy"],
    page: "platform",
    group: "retention",
    order,
    ui: { control: "number", min: w.min, max: w.max, unit: "setting.unit.days" },
    surfaces: ["console"],
  } as const;
}

/** One Legal v2.2 product gate (platform, operators only): default / on / off. */
function legalGate(key: LegalGateKey, order: number) {
  return {
    type: "enum",
    default: "default",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: { label: `setting.${key}`, description: `setting.${key}.description` },
    keywords: ["legal", "gate", "pause", "production", "privacy"],
    page: "platform",
    group: "legal",
    order,
    ui: {
      options: [
        { id: "default", i18n: "setting.option.legalGate.default" },
        { id: "on", i18n: "setting.option.legalGate.on" },
        { id: "off", i18n: "setting.option.legalGate.off" },
      ],
    },
    surfaces: ["console"],
  } as const;
}

/** ACA-2135: one numeric founding offer setting (platform scope, operators only). */
function foundingNumber(
  name: keyof typeof FOUNDING_OFFER_BOUNDS,
  order: number,
  unit: string | null,
  keywords: string[],
) {
  const b = FOUNDING_OFFER_BOUNDS[name];
  return {
    type: "integer" as const,
    default: b.default,
    scopes: ["platform" as const],
    permission: {},
    operatorOnly: true,
    validate: (v: unknown) =>
      Number.isInteger(v) && Number(v) >= b.min && Number(v) <= b.max
        ? null
        : `Choose ${b.min} to ${b.max}`,
    sensitivity: "public" as const,
    i18n: {
      label: `setting.foundingOffer.${name}`,
      description: `setting.foundingOffer.${name}.description`,
    },
    keywords,
    page: "platform",
    group: "foundingOffer",
    order,
    ui: { control: "number" as const, min: b.min, max: b.max, ...(unit ? { unit } : {}) },
    surfaces: ["console" as const],
  };
}

function creditCap(channel: "ai" | "sms" | "whatsapp" | "video", order: number) {
  return {
    [`billing.credits.${channel}.academyCap`]: {
      type: "integer",
      default: 0,
      scopes: ["tenant"],
      permission: { tenant: "settings.billing.manage" },
      sensitivity: "public",
      i18n: {
        label: `setting.billing.credits.${channel}.academyCap`,
        description: "setting.billing.credits.academyCap.description",
      },
      keywords: ["credits", "cap", "limit", "organization", channel],
      page: "billing",
      group: "credits",
      order,
      ui: { control: "number", min: 0 },
      surfaces: ["console"],
    },
  } as const;
}
