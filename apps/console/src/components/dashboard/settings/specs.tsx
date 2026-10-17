import { formatBps } from "@/components/dashboard/format";
import type { AdminStructure, CapabilityKey, SettingsValues } from "@academorix/api";
import { BUSINESS_TYPES, sport, type BusinessType } from "@academorix/domain";
import type { ReactNode } from "react";

import type { FormField, FormValues } from "../crud/types";
import type { useT } from "@/lib/i18n";
import { workspaceHost } from "@/lib/workspace-host";

import type { SettingsScope } from "./scope";
import { AiCreditRows, InvoiceRows, SubscriptionRows, UsageRows } from "./billing-cards";
import { MerchantWalletRows, PayoutRows, StripeConnectRows } from "./connect-card";
import { CustomDomainsBody } from "./domains-card";
import { DataExportBody, RetentionRows } from "./privacy-cards";

/*
 * Coded settings pages: each is cards of inline fields and clickable rows (a row with a
 * `drawer` opens a route drawer with its own fields). Values save to the settings store
 * (Refine `scope-settings` → the settings API). Pages with real domain data draw on it
 * (region, branch, sports, terminology); cards with their own endpoints render a component
 * (Stripe Connect, billing, API keys, custom domains, data export).
 */

type F = FormField<FormValues>;

export interface SpecContext {
  /** Null for a caller without `structure.view` (front desk, coach, medical). */
  structure: AdminStructure | null;
  /** The active academy's workspace slug (from the session), when known. */
  slug: string | null;
  scope: SettingsScope | null;
  values: SettingsValues;
}

export interface RowSpec {
  id: string;
  label: string;
  value?: (ctx: SpecContext) => ReactNode;
  description?: string;
  /** Opens /settings/<page>/<row> as a drawer with these fields. */
  drawer?: { title: string; description?: string; fields: readonly F[] };
  /** Or navigate somewhere else. */
  to?: string;
}

export interface CardSpec {
  id: string;
  title: string;
  helper?: string;
  fields?: (ctx: SpecContext) => readonly F[];
  rows?: (ctx: SpecContext) => readonly RowSpec[];
  render?: (ctx: SpecContext) => ReactNode;
  /** Edge-to-edge body (a `render` that draws its own rows). */
  flush?: boolean;
  /**
   * An entitlement (spec 042): the card's controls show only when the academy's Member Config
   * includes this capability (plan ∩ flags); otherwise `capabilityNote`. Display guidance — the
   * API decides on save.
   */
  capability?: CapabilityKey;
  capabilityNote?: string;
}

export interface PageSpec {
  id: string;
  title: string;
  description?: string;
  defaults?: (ctx: Omit<SpecContext, "values">) => SettingsValues;
  cards: readonly CardSpec[];
}

const text = (name: string, label: string, extra: Partial<F> = {}): F =>
  ({ name, label, kind: "text", ...extra }) as F;
const toggle = (name: string, label: string, description?: string): F => ({
  name,
  label,
  kind: "switch",
  description,
});
const num = (name: string, label: string, min = 0, description?: string): F => ({
  name,
  label,
  kind: "number",
  min,
  description,
});
const pick = (
  name: string,
  label: string,
  options: readonly [string, string][],
  description?: string,
): F => ({
  name,
  label,
  kind: "select",
  description,
  options: options.map(([id, l]) => ({ id, label: l })),
});
const many = (
  name: string,
  label: string,
  options: readonly [string, string][],
  description?: string,
): F => ({
  name,
  label,
  kind: "multiselect",
  description,
  options: options.map(([id, l]) => ({ id, label: l })),
  wide: true,
});

const pct = formatBps;
const AGE_GROUPS: [string, string][] = [
  "U6",
  "U8",
  "U10",
  "U12",
  "U14",
  "U16",
  "U18",
  "Adults",
].map((g) => [g, g]);

/** The catalog translator (`useT()`), passed in so this module stays hook-free. */
type Translate = ReturnType<typeof useT>;

/** The coded settings pages, in the reader's language. Build once per `t` (useMemo). */
export function settingsSpecs(t: Translate): Readonly<Record<string, PageSpec>> {
  return {
    profile: {
      id: "profile",
      title: t("console.settings.specs.profile.title"),
      description: t("console.settings.specs.profile.description"),
      defaults: ({ structure }) => ({
        name: structure?.tenant.name ?? null,
        businessType: structure?.tenant.businessType ?? null,
        reportingCurrency: structure?.tenant.reportingCurrency ?? null,
      }),
      cards: [
        {
          id: "identity",
          title: t("console.settings.specs.profile.identityTitle"),
          helper: t("console.settings.specs.profile.identityHelper"),
          fields: () => [
            text("name", t("console.settings.specs.profile.name"), { required: true, wide: true }),
            pick(
              "businessType",
              t("console.settings.specs.profile.businessType"),
              (Object.keys(BUSINESS_TYPES) as BusinessType[]).map((k) => [
                k,
                t.dynamic(`console.onb.businessType.${k}`, BUSINESS_TYPES[k].label),
              ]),
              t("console.settings.specs.profile.businessTypeHint"),
            ),
            text("reportingCurrency", t("console.settings.specs.profile.reportingCurrency"), {
              description: t("console.settings.specs.profile.reportingCurrencyHint"),
            }),
          ],
        },
        {
          // Spec 043: logo, colours, typeface and corners moved to their own page.
          id: "brand",
          title: t("console.settings.specs.profile.brandTitle"),
          helper: t("console.settings.specs.profile.brandHelper"),
          fields: () => [],
          rows: () => [
            {
              id: "branding",
              label: t("console.settings.specs.profile.brandingRow"),
              value: () => t("console.settings.specs.profile.brandingValue"),
              description: t("console.settings.specs.profile.brandingDescription"),
            },
          ],
        },
      ],
    },
    billing: {
      id: "billing",
      title: t("console.settings.specs.billing.title"),
      description: t("console.settings.specs.billing.description"),
      cards: [
        {
          id: "subscription",
          title: t("console.settings.billing.subscriptionTitle"),
          flush: true,
          render: () => <SubscriptionRows />,
        },
        {
          id: "usage",
          title: t("console.settings.billing.usageTitle"),
          helper: t("console.settings.billing.usageHelper"),
          flush: true,
          render: () => <UsageRows />,
        },
        {
          id: "ai-credits",
          title: t("console.settings.billing.ai.title"),
          helper: t("console.settings.billing.ai.helper"),
          flush: true,
          render: () => <AiCreditRows />,
        },
        {
          id: "invoices",
          title: t("console.settings.billing.invoicesTitle"),
          flush: true,
          render: () => <InvoiceRows />,
        },
      ],
    },
    domains: {
      id: "domains",
      title: t("console.settings.specs.domains.title"),
      description: t("console.settings.specs.domains.description"),
      cards: [
        {
          id: "workspace",
          title: t("console.settings.specs.domains.workspaceTitle"),
          helper: t("console.settings.specs.domains.workspaceHelper"),
          rows: ({ slug }) => [
            {
              id: "slug",
              label: t("console.settings.specs.domains.address"),
              value: () => (
                <span className="font-mono" dir="ltr">
                  {(slug && workspaceHost(slug)) || "—"}
                </span>
              ),
            },
          ],
        },
        {
          id: "custom",
          title: t("console.settings.specs.domains.customTitle"),
          helper: t("console.settings.domains.helper"),
          flush: true,
          render: () => <CustomDomainsBody />,
        },
      ],
    },
    privacy: {
      id: "privacy",
      title: t("console.settings.specs.privacy.title"),
      description: t("console.settings.specs.privacy.description"),
      cards: [
        {
          id: "retention",
          title: t("console.settings.privacy.retentionTitle"),
          helper: t("console.settings.privacy.retentionHelper"),
          flush: true,
          render: () => <RetentionRows />,
        },
        {
          id: "export",
          title: t("console.settings.privacy.exportTitle"),
          render: () => <DataExportBody />,
        },
        {
          id: "consents",
          title: t("console.settings.privacy.consentsTitle"),
          rows: () => [
            {
              id: "registration",
              label: t("console.settings.privacy.consentsRow"),
              description: t("console.settings.privacy.consentsRowBody"),
              to: "/settings/documents",
            },
            {
              id: "audit",
              label: t("console.settings.privacy.auditRow"),
              description: t("console.settings.privacy.auditRowBody"),
              to: "/settings/audit",
            },
          ],
        },
      ],
    },
    integrations: {
      id: "integrations",
      title: t("console.settings.specs.integrations.title"),
      description: t("console.settings.specs.integrations.description"),
      cards: [
        {
          id: "apps",
          title: t("console.settings.specs.integrations.appsTitle"),
          rows: () => [
            {
              id: "stripe",
              label: "Stripe", // i18n-ignore: product name
              description: t("console.settings.specs.integrations.stripeUnlocks"),
              value: () => t("console.settings.specs.integrations.stripeValue"),
              to: "/settings/payments",
            },
            {
              id: "sms",
              label: "Unifonic / Twilio", // i18n-ignore: product names
              description: t("console.settings.specs.integrations.smsUnlocks"),
              value: () => t("console.settings.specs.integrations.smsValue"),
              to: "/marketing/settings",
            },
            {
              id: "calendar",
              label: t("console.settings.specs.integrations.calendarLabel"),
              description: t("console.settings.specs.integrations.calendarUnlocks"),
              value: () => t("console.settings.specs.integrations.calendarValue"),
              to: "/settings/calendar",
            },
            {
              id: "footbar",
              label: "Footbar", // i18n-ignore: product name
              description: t("console.settings.specs.integrations.footbarUnlocks"),
              value: () => t("console.settings.specs.integrations.footbarValue"),
              to: "/settings/integrations/footbar",
            },
          ],
        },
        {
          id: "api",
          title: t("console.settings.specs.integrations.apiTitle"),
          helper: t("console.settings.apiKeys.helper"),
          // The keys table + create drawer live under Users & access (row 20.33).
          rows: () => [
            {
              id: "api-keys",
              label: t("console.settings.apiKeys.manage"),
              description: t("console.settings.apiKeys.manageHint"),
              to: "/settings/users?tab=api-keys",
            },
          ],
        },
      ],
    },
    seasons: {
      id: "seasons",
      title: t("console.settings.specs.seasons.title"),
      description: t("console.settings.specs.seasons.description"),
      defaults: () => ({ defaultCutoff: "12-31", waitlist: true }),
      cards: [
        {
          id: "manage",
          title: t("console.settings.specs.seasons.manageTitle"),
          rows: () => [
            {
              id: "open",
              label: t("console.settings.specs.seasons.manage"),
              description: t("console.settings.specs.seasons.manageDescription"),
              to: "/academy/seasons",
            },
          ],
        },
        {
          id: "defaults",
          title: t("console.settings.specs.seasons.defaultsTitle"),
          fields: () => [
            text("defaultCutoff", t("console.settings.specs.seasons.defaultCutoff"), {
              placeholder: "12-31",
            }),
            toggle("waitlist", t("console.settings.specs.seasons.waitlist")),
          ],
        },
      ],
    },
    payments: {
      id: "payments",
      title: t("console.settings.specs.payments.title"),
      description: t("console.settings.specs.payments.description"),
      defaults: () => ({ methods: ["card", "apple_pay"] }),
      cards: [
        {
          id: "stripe",
          title: "Stripe", // i18n-ignore: product name
          helper: t("console.settings.specs.payments.stripeHelper"),
          flush: true,
          render: () => <StripeConnectRows />,
        },
        {
          id: "wallet",
          title: t("console.settings.connect.walletTitle"),
          helper: t("console.settings.connect.walletHelper"),
          flush: true,
          render: () => <MerchantWalletRows />,
        },
        {
          id: "payouts",
          title: t("console.settings.connect.payoutsTitle"),
          flush: true,
          render: () => <PayoutRows />,
        },
        {
          id: "methods",
          title: t("console.settings.specs.payments.methodsTitle"),
          fields: () => [
            many("methods", t("console.settings.specs.payments.accepted"), [
              ["card", t("console.settings.specs.payments.cards")],
              ["apple_pay", "Apple Pay"],
              ["bank_transfer", t("console.settings.specs.payments.bankTransfer")],
              ["cash", t("console.settings.specs.payments.cash")],
            ]),
          ],
        },
      ],
    },
    wallets: {
      id: "wallets",
      title: t("console.settings.specs.wallets.title"),
      description: t("console.settings.specs.wallets.description"),
      defaults: () => ({ topUp: true, minTopUp: 1000, lowBalance: 0 }),
      cards: [
        {
          id: "rules",
          title: t("console.settings.specs.wallets.rulesTitle"),
          fields: () => [
            toggle(
              "topUp",
              t("console.settings.specs.wallets.topUp"),
              t("console.settings.specs.wallets.topUpHelp"),
            ),
            num("minTopUp", t("console.settings.specs.wallets.minTopUp")),
            num(
              "lowBalance",
              t("console.settings.specs.wallets.lowBalance"),
              0,
              t("console.settings.specs.wallets.lowBalanceHelp"),
            ),
          ],
        },
        {
          id: "merchant",
          title: t("console.settings.specs.wallets.balances"),
          flush: true,
          render: () => <MerchantWalletRows />,
        },
      ],
    },
    referrals: {
      id: "referrals",
      title: t("console.settings.specs.referrals.title"),
      description: t("console.settings.specs.referrals.description"),
      defaults: () => ({ enabled: false, months: 1, qualify: "first_payment" }),
      cards: [
        {
          id: "programme",
          title: t("console.settings.specs.referrals.programTitle"),
          fields: () => [
            toggle(
              "enabled",
              t("console.settings.specs.referrals.enabled"),
              t("console.settings.specs.referrals.enabledHelp"),
            ),
            num(
              "months",
              t("console.settings.specs.referrals.months"),
              1,
              t("console.settings.specs.referrals.monthsHelp"),
            ),
            pick("qualify", t("console.settings.specs.referrals.qualify"), [
              ["first_payment", t("console.settings.specs.referrals.onFirstPayment")],
              ["registration", t("console.settings.specs.referrals.onRegistration")],
            ]),
          ],
        },
      ],
    },
    invoicing: {
      id: "invoicing",
      title: t("console.settings.specs.invoicing.title"),
      description: t("console.settings.specs.invoicing.description"),
      defaults: () => ({ showTaxNumber: true, zatca: false }),
      cards: [
        {
          id: "tax",
          title: t("console.settings.specs.invoicing.taxTitle"),
          helper: t("console.settings.specs.invoicing.taxHelper"),
          rows: ({ scope }) => [
            {
              id: "region",
              label: t("console.settings.specs.invoicing.region"),
              value: () =>
                scope?.region ? `${scope.region.name} · ${scope.region.currency}` : "—",
            },
            {
              id: "vat",
              label: t("console.settings.specs.invoicing.vatRate"),
              value: () => (scope?.region ? pct(scope.region.taxBps) : "—"),
            },
            {
              id: "entity",
              label: t("console.settings.specs.invoicing.entity"),
              value: () => t("console.settings.specs.invoicing.entityValue"),
              to: "/settings/organization",
            },
          ],
          fields: () => [
            toggle("showTaxNumber", t("console.settings.specs.invoicing.showTaxNumber")),
          ],
        },
        {
          id: "einvoicing",
          title: t("console.settings.specs.invoicing.einvoicingTitle"),
          helper: t("console.settings.specs.invoicing.einvoicingHelper"),
          fields: ({ scope }) => [
            toggle(
              "zatca",
              t("console.settings.specs.invoicing.zatca"),
              scope?.region?.currency === "SAR"
                ? undefined
                : t("console.settings.specs.invoicing.zatcaSarOnly"),
            ),
          ],
        },
      ],
    },
    memberships: {
      id: "memberships",
      title: t("console.settings.specs.memberships.title"),
      description: t("console.settings.specs.memberships.description"),
      defaults: () => ({ siblingPct: 10, proration: "daily" }),
      cards: [
        {
          id: "plans",
          title: t("console.settings.specs.memberships.plansTitle"),
          rows: () => [
            {
              id: "plans",
              label: t("console.settings.specs.memberships.plansRow"),
              to: "/finance/plans",
            },
          ],
        },
        {
          id: "discounts",
          title: t("console.settings.specs.memberships.discountsTitle"),
          fields: () => [
            num("siblingPct", t("console.settings.specs.memberships.siblingPct"), 0),
            pick("proration", t("console.settings.specs.memberships.proration"), [
              ["daily", t("console.settings.specs.memberships.prorateDaily")],
              ["none", t("console.settings.specs.memberships.prorateNone")],
              ["next", t("console.settings.specs.memberships.prorateNext")],
            ]),
          ],
        },
      ],
    },
    notifications: {
      id: "notifications",
      title: t("console.settings.specs.notifications.title"),
      description: t("console.settings.specs.notifications.description"),
      defaults: () => ({
        sessionPush: true,
        sessionEmail: false,
        paymentEmail: true,
        paymentPush: true,
        reminderHours: 24,
      }),
      cards: [
        {
          id: "defaults",
          title: t("console.settings.specs.notifications.defaultsTitle"),
          helper: t("console.settings.specs.notifications.defaultsHelper"),
          fields: () => [
            toggle("sessionPush", t("console.settings.specs.notifications.sessionPush")),
            toggle("sessionEmail", t("console.settings.specs.notifications.sessionEmail")),
            toggle("paymentPush", t("console.settings.specs.notifications.paymentPush")),
            toggle("paymentEmail", t("console.settings.specs.notifications.paymentEmail")),
            num("reminderHours", t("console.settings.specs.notifications.reminderHours"), 1),
          ],
        },
        {
          id: "templates",
          title: t("console.settings.specs.notifications.templatesTitle"),
          rows: () =>
            (
              [
                [
                  "session-reminder",
                  t("console.settings.specs.notifications.template.sessionReminder"),
                ],
                [
                  "session-cancelled",
                  t("console.settings.specs.notifications.template.sessionCancelled"),
                ],
                [
                  "invoice-issued",
                  t("console.settings.specs.notifications.template.invoiceIssued"),
                ],
                [
                  "payment-received",
                  t("console.settings.specs.notifications.template.paymentReceived"),
                ],
                ["welcome", t("console.settings.specs.notifications.template.welcome")],
              ] as const
            ).map(([id, label]) => ({
              id,
              label,
              value: () => "EN · AR",
              drawer: {
                title: label,
                fields: [
                  text("subjectEn", t("console.settings.specs.notifications.subjectEn"), {
                    wide: true,
                  }),
                  text("subjectAr", t("console.settings.specs.notifications.subjectAr"), {
                    wide: true,
                  }),
                ],
              },
            })),
        },
      ],
    },
    documents: {
      id: "documents",
      title: t("console.settings.specs.documents.title"),
      description: t("console.settings.specs.documents.description"),
      defaults: () => ({
        docsYoung: ["birth_certificate", "medical"],
        docsOlder: ["id", "medical"],
        consents: ["photo", "medical", "transport"],
      }),
      cards: [
        {
          id: "required",
          title: t("console.settings.specs.documents.requiredTitle"),
          fields: () => [
            many("docsYoung", t("console.settings.specs.documents.under12"), [
              ["birth_certificate", t("console.settings.specs.documents.birthCertificate")],
              ["id", t("console.settings.specs.documents.idPassport")],
              ["medical", t("console.settings.specs.documents.medicalForm")],
              ["insurance", t("console.settings.specs.documents.insurance")],
            ]),
            many("docsOlder", t("console.settings.specs.documents.over12"), [
              ["id", t("console.settings.specs.documents.idPassport")],
              ["medical", t("console.settings.specs.documents.medicalForm")],
              ["insurance", t("console.settings.specs.documents.insurance")],
            ]),
          ],
        },
        {
          id: "consents",
          title: t("console.settings.specs.documents.consentsTitle"),
          fields: () => [
            many("consents", t("console.settings.specs.documents.consents"), [
              ["photo", t("console.settings.specs.documents.consentPhoto")],
              ["medical", t("console.settings.specs.documents.consentMedical")],
              ["transport", t("console.settings.specs.documents.consentTransport")],
              ["ai", t("console.settings.specs.documents.consentAi")],
            ]),
          ],
        },
        {
          id: "groups",
          title: t("console.settings.specs.documents.groupsTitle"),
          helper: t("console.settings.specs.documents.groupsHelper", {
            groups: AGE_GROUPS.map(([g]) => g).join(", "),
          }),
        },
      ],
    },
    locations: {
      id: "locations",
      title: t("console.settings.specs.locations.title"),
      description: t("console.settings.specs.locations.description"),
      cards: [
        {
          id: "venues",
          title: t("console.settings.specs.locations.venuesTitle"),
          rows: ({ structure, scope }) =>
            (structure?.organizations ?? [])
              .flatMap((o) => o.branches)
              .filter((b) =>
                !scope
                  ? true
                  : scope.kind === "organization"
                    ? b.branch.organizationScopeId === scope.organizationId
                    : b.branch.scopeId === scope.id,
              )
              .map((b) => ({
                id: b.branch.scopeId,
                label: b.branch.name,
                description:
                  b.branch.facilities.join(" · ") ||
                  t("console.settings.specs.locations.noFacilities"),
                value: () =>
                  b.branch.capacity
                    ? t("console.settings.specs.locations.capacity", { count: b.branch.capacity })
                    : "—",
                to: `/academy/organizations/branches/${b.branch.scopeId}`,
              })),
        },
      ],
    },
    calendar: {
      id: "calendar",
      title: t("console.settings.specs.calendar.title"),
      description: t("console.settings.specs.calendar.description"),
      defaults: () => ({ staffFeed: true, familyFeed: true }),
      cards: [
        {
          id: "feeds",
          title: t("console.settings.specs.calendar.feedsTitle"),
          helper: t("console.settings.specs.calendar.feedsHelper"),
          fields: () => [
            toggle("staffFeed", t("console.settings.specs.calendar.staffFeed")),
            toggle("familyFeed", t("console.settings.specs.calendar.familyFeed")),
          ],
        },
      ],
    },
    languages: {
      id: "languages",
      title: t("console.settings.specs.languages.title"),
      description: t("console.settings.specs.languages.description"),
      defaults: () => ({ languages: ["en", "ar"], defaultLanguage: "en" }),
      cards: [
        {
          id: "langs",
          title: t("console.settings.specs.languages.title"),
          helper: t("console.settings.specs.languages.helper"),
          fields: () => [
            many("languages", t("console.settings.specs.languages.available"), [
              ["en", t("console.settings.specs.languages.english")],
              ["ar", t("console.settings.specs.languages.arabic")],
            ]),
            pick("defaultLanguage", t("console.settings.specs.languages.default"), [
              ["en", t("console.settings.specs.languages.english")],
              ["ar", t("console.settings.specs.languages.arabic")],
            ]),
          ],
        },
      ],
    },
    website: {
      id: "website",
      title: t("console.settings.specs.website.title"),
      description: t("console.settings.specs.website.description"),
      cards: [
        {
          id: "site",
          title: t("console.settings.specs.website.siteTitle"),
          helper: t("console.settings.specs.website.siteHelper"),
          rows: ({ structure }) => [
            {
              id: "studio",
              label: t("console.settings.specs.website.studio"),
              value: () => t("console.settings.specs.website.studioValue"),
            },
            {
              id: "programmes",
              label: t("console.settings.specs.website.programmes"),
              value: () =>
                [
                  ...new Set(
                    (structure?.organizations ?? []).flatMap((o) =>
                      o.branches.flatMap((b) => b.branch.sports),
                    ),
                  ),
                ]
                  .map((k) => sport(k).name)
                  .join(", "),
            },
          ],
        },
      ],
    },
    policies: {
      id: "policies",
      title: t("console.settings.specs.policies.title"),
      description: t("console.settings.specs.policies.description"),
      cards: [
        {
          id: "docs",
          title: t("console.settings.specs.policies.title"),
          fields: () => [
            { name: "terms", label: t("console.settings.specs.policies.terms"), kind: "textarea" },
            {
              name: "refund",
              label: t("console.settings.specs.policies.refund"),
              kind: "textarea",
            },
            {
              name: "privacy",
              label: t("console.settings.specs.policies.privacy"),
              kind: "textarea",
            },
          ],
        },
      ],
    },
  };
}
