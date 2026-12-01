import {
  CONTACT_CONFIRM_DAYS_DEFAULT,
  DEFAULT_CONSENT_TEXT_VERSION,
  editorPanelsError,
  MARKETING_DEFAULTS,
  REFERRAL_DEFAULTS,
  REFERRAL_MAX_REWARD_MONTHS,
  validatePolicy,
  validateReferralProgramme,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Marketing Settings (7.1) as `marketing.*` keys — spec 049's Definitions File: data and pure
 * validators only (the Settings Service's registry and `pnpm academorix gen settings` import it). The values
 * live in the Settings Service; `./settings.ts` reads and writes them.
 */

const EDIT = { tenant: "settings.tenant.edit" } as const;

/*
 * The consent and delivery keys are written only through marketing's own `PUT /marketing/settings`
 * (validatePatch, the consent-text version bump, marketing's audit). `operatorOnly` closes the
 * generic `PUT /settings/values` path for academy members; the validators still bound what an
 * operator may write there.
 */
const OWNED = { operatorOnly: true, permission: EDIT } as const;

const policyError = (p: Partial<Parameters<typeof validatePolicy>[0]>) =>
  validatePolicy({ ...MARKETING_DEFAULTS, ...p })[0] ?? null;

const consentTextError = (v: unknown): string | null => {
  const t = v as { en?: unknown; ar?: unknown } | null;
  if (!t || typeof t.en !== "string" || typeof t.ar !== "string" || !t.en.trim() || !t.ar.trim())
    return "Write the consent text in English and Arabic";
  return t.en.length > 1000 || t.ar.length > 1000
    ? "The consent text is at most 1,000 characters"
    : null;
};

export const DEFAULT_CONSENT_TEXT = {
  en: "I agree to receive news, offers and event invitations from the academy by the channels I choose. I can unsubscribe at any time.",
  ar: "أوافق على تلقي الأخبار والعروض ودعوات الفعاليات من الأكاديمية عبر القنوات التي أختارها، ويمكنني إلغاء الاشتراك في أي وقت.",
};

export default defineSettings("marketing", {
  "marketing.emailFromName": {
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
  "marketing.emailReplyTo": {
    type: "string",
    default: "", // "" = no reply-to (settings.ts answers null)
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
  "marketing.consentText": {
    type: "json",
    default: DEFAULT_CONSENT_TEXT,
    scopes: ["tenant"],
    ...OWNED,
    sensitivity: "public",
    i18n: { label: "marketing.settings.consentText" },
    page: "marketing",
    group: "consent",
    surfaces: ["console"],
    validate: consentTextError,
  },
  "marketing.consentTextVersion": {
    type: "string",
    default: DEFAULT_CONSENT_TEXT_VERSION,
    scopes: ["tenant"],
    ...OWNED,
    sensitivity: "public",
    i18n: { label: "marketing.settings.consentTextVersion" },
    page: "marketing",
    group: "consent",
    surfaces: ["console"],
  },
  "marketing.quietHours": {
    type: "json",
    default: MARKETING_DEFAULTS.quietHours,
    scopes: ["tenant"],
    ...OWNED,
    sensitivity: "public",
    i18n: { label: "marketing.settings.quietHours" },
    page: "marketing",
    group: "delivery",
    surfaces: ["console"],
    validate: (v) => policyError({ quietHours: v as typeof MARKETING_DEFAULTS.quietHours }),
  },
  "marketing.frequencyCap": {
    type: "integer",
    default: MARKETING_DEFAULTS.frequencyCap,
    scopes: ["tenant"],
    ...OWNED,
    sensitivity: "public",
    i18n: { label: "marketing.settings.frequencyCap" },
    page: "marketing",
    group: "delivery",
    surfaces: ["console"],
    validate: (v) => policyError({ frequencyCap: v as number }),
    ui: { control: "number", min: 1, max: 7 },
  },
  "marketing.approvalThreshold": {
    type: "integer",
    default: MARKETING_DEFAULTS.approvalThreshold,
    scopes: ["tenant"],
    ...OWNED,
    sensitivity: "public",
    i18n: { label: "marketing.settings.approvalThreshold" },
    page: "marketing",
    group: "delivery",
    surfaces: ["console"],
    validate: (v) => policyError({ approvalThreshold: v as number }),
    ui: { control: "number", min: 1, max: 100000 },
  },
  "marketing.timezone": {
    type: "string",
    default: MARKETING_DEFAULTS.timezone,
    scopes: ["tenant"],
    ...OWNED,
    sensitivity: "public",
    i18n: { label: "marketing.settings.timezone" },
    page: "marketing",
    group: "delivery",
    surfaces: ["console"],
  },
  /*
   * Boost approval (ACA-1521 round 2, CTO ruling 29 Nov): off by default, the member who made or sent a
   * boost may approve it themselves after a step-up (their second factor, proved just now), audited.
   * On: two different people always (another member approves; an own boost is refused even with a
   * step-up). Read by marketing's approval (boost-approval.ts, a failed read counts as on); owners and
   * admins edit it, and the key's history records who changed it and when.
   */
  "marketing.boost.requireSecondApprover": {
    type: "boolean",
    default: false,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.marketing.boost.requireSecondApprover",
      description: "setting.marketing.boost.requireSecondApprover.description",
    },
    keywords: ["boost", "approval", "approver", "two people", "meta", "ads", "step-up"],
    page: "marketing",
    group: "boost",
    surfaces: ["console"],
  },
  // CSV contact import (row 2.75): how long the double opt-in link in the confirmation email works.
  "marketing.importConfirmDays": {
    type: "integer",
    default: CONTACT_CONFIRM_DAYS_DEFAULT,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.importConfirmDays" },
    page: "marketing",
    group: "consent",
    surfaces: ["console"],
    validate: (v) =>
      Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 30
        ? null
        : "The confirmation link works for 1 to 30 days",
    ui: { control: "number", min: 1, max: 30 },
  },
  /*
   * The member's own yes to the academy's public website (FA-12g, ACA-714): a staff member's
   * approved official photo may appear on the academy's site only while this is on. Per academy
   * (`perTenantUser`), off until the person turns it on, and only the person sets it (user scope;
   * nobody can turn it on for them). The key's history is the consent record (who, when,
   * before -> after); a site block that shows staff reads it per person and leaves the photo out
   * when it is off.
   */
  "privacy.website.staffPhoto": {
    type: "boolean",
    default: false,
    scopes: ["user"],
    permission: {},
    perTenantUser: true,
    sensitivity: "public",
    i18n: {
      label: "setting.privacy.website.staffPhoto",
      description: "setting.privacy.website.staffPhoto.description",
    },
    keywords: ["website", "photo", "consent", "privacy", "public"],
    page: "privacy",
    group: "websitePhoto",
    order: 1,
    surfaces: ["mobile"],
  },
  // Referral programme (row 15.25): plain settings, edited on the console's Referrals page.
  "marketing.referralsEnabled": {
    type: "boolean",
    default: REFERRAL_DEFAULTS.enabled,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "console.settings.specs.referrals.enabled",
      description: "console.settings.specs.referrals.enabledHelp",
    },
    page: "referrals",
    group: "programme",
    surfaces: ["console", "mobile"],
  },
  "marketing.referralRewardMonths": {
    type: "integer",
    default: REFERRAL_DEFAULTS.rewardMonths,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "console.settings.specs.referrals.months",
      description: "console.settings.specs.referrals.monthsHelp",
    },
    page: "referrals",
    group: "programme",
    surfaces: ["console", "mobile"],
    validate: (v) => validateReferralProgramme({ rewardMonths: v as number }),
    ui: { control: "number", min: 1, max: REFERRAL_MAX_REWARD_MONTHS },
  },
  "marketing.referralQualify": {
    type: "enum",
    default: REFERRAL_DEFAULTS.qualify,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "console.settings.specs.referrals.qualify" },
    page: "referrals",
    group: "programme",
    surfaces: ["console"],
    validate: (v) => validateReferralProgramme({ qualify: v as "first_payment" }),
    ui: {
      options: [
        { id: "first_payment", i18n: "console.settings.specs.referrals.onFirstPayment" },
        { id: "registration", i18n: "console.settings.specs.referrals.onRegistration" },
      ],
    },
  },
  /**
   * Coaches on the academy website (sites revamp, content contract §4): the staff member's own
   * "Show me on the academy website" answer, per academy (off until they turn it on). Nobody else
   * may set it; an editor can choose a coach for the site, but `site-coaches.ts` shows them only
   * while this is true. The key's history is the record of who answered and when.
   */
  "marketing.website.showMe": {
    type: "boolean",
    default: false,
    scopes: ["user"],
    permission: {},
    perTenantUser: true,
    sensitivity: "public",
    i18n: {
      label: "setting.marketing.website.showMe",
      description: "setting.marketing.website.showMe.description",
    },
    keywords: ["website", "coach", "public", "profile", "privacy"],
    page: "privacy",
    group: "website",
    order: 1,
    ui: { customPage: "profile" },
    surfaces: ["console"],
  },
  /**
   * The Website editor remembers a person's panels (rail, pages list, aside, their widths) as one JSON
   * text of at most 400 characters, per person across academies (a layout preference, not personal
   * data). "" = no choice yet. The shape is `EditorPanelsPref` (domain `site-editor-panels.ts`). No
   * settings page lists it: the group below is rendered nowhere; the editor reads and writes it
   * through the usual settings hooks.
   */
  "website.editor.panels": {
    type: "string",
    default: "",
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.website.editor.panels",
      description: "setting.website.editor.panels.description",
    },
    keywords: ["website", "editor", "panels", "layout", "sidebar"],
    page: "website",
    group: "editorLayout",
    order: 1,
    surfaces: ["console"],
    validate: editorPanelsError,
  },
  // ACA-929 / ACA-1104: how many "connect my shop" requests of ONE shop address may wait for an
  // academy's yes at the same time (`site-widget-connect.ts`, read through `platform/service-kit/platform-settings.ts`).
  // Platform scope, operators only: no academy override.
  "marketing.website.connect.maxPendingPerShop": {
    type: "integer",
    default: 5,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 20
        ? null
        : "Choose a whole number from 1 to 20",
    sensitivity: "public",
    i18n: {
      label: "setting.marketing.website.connect.maxPendingPerShop",
      description: "setting.marketing.website.connect.maxPendingPerShop.description",
    },
    keywords: ["connect", "shop", "widget", "request", "limit", "wordpress", "shopify"],
    page: "platform",
    group: "websites",
    order: 1,
    ui: { control: "number", min: 1, max: 20 },
    surfaces: ["console"],
  },
});
