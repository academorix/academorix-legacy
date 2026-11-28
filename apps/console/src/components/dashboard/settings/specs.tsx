import { formatBps } from "@/components/dashboard/format";
import type { AdminStructure, CapabilityKey, SettingsValues } from "@academorix/api";
import { BUSINESS_TYPES, type BusinessType } from "@academorix/domain";
import type { ReactNode } from "react";

import type { FormField, FormValues } from "../crud";
import { moduleOn } from "@/lib/config";
import type { useT } from "@/lib/i18n";

import type { SettingsScope } from "./scope";
import { AiCreditRows, InvoiceRows, SubscriptionRows, UsageRows } from "./billing-cards";
import { BalanceAndPayoutsEntry, StripeConnectRows } from "./connect-card";
import { PayEntryRows } from "./pay-parts";
import { BusinessVerificationRows } from "../people/verification-checks";
import { CustomDomainsBody } from "./domains-card";
import { WorkspaceAddressBody } from "./workspace-address-card";
import { WebsiteEditorLink } from "./website-link";
import { PracticeAcademyPanel } from "@/components/dashboard/sandbox/practice-academy-panel";
import { CloseAcademyBody, DataExportBody, DataRegionRows, RetentionRows } from "./privacy-cards";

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
  /** A button in the card's header that goes to where the thing is done (hidden when not allowed). */
  action?: { label: string; to: string };
}

export interface PageSpec {
  id: string;
  title: string;
  /**
   * What the page saves to, for its header (ACA-2645 r3; required, never assumed): `"settings-scope"`
   * when its fields and drawers save through `useScopeKey(…, "scope")` (the line names the settings
   * scope), `"academy-wide"` for an academy-level page or one whose cards are the academy's own
   * (the Stripe account), `"none"` when it saves nothing here (a link onward).
   */
  edits: "settings-scope" | "academy-wide" | "none";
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
      edits: "academy-wide",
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
          title: t("console.settings.specs.profile.brandingRow"),
          fields: () => [],
          rows: () => [
            {
              id: "branding",
              label: t("settings.item.branding.description"),
              value: () => t("console.settings.specs.profile.brandingValue"),
              description: t("console.settings.specs.profile.brandingDescription"),
              to: "/settings/branding",
            },
          ],
        },
        {
          id: "sandbox",
          title: t("console.sandbox.title"),
          helper: t("console.sandbox.cardHelper"),
          flush: true,
          render: () => <PracticeAcademyPanel />,
        },
      ],
    },
    billing: {
      id: "billing",
      edits: "academy-wide",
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
      edits: "academy-wide",
      title: t("console.settings.specs.domains.title"),
      description: t("console.settings.specs.domains.description"),
      cards: [
        {
          id: "workspace",
          title: t("console.settings.specs.domains.workspaceTitle"),
          helper: t("console.settings.specs.domains.workspaceHelper"),
          flush: true,
          render: ({ slug }) => <WorkspaceAddressBody slug={slug} />,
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
      edits: "academy-wide",
      title: t("console.settings.specs.privacy.title"),
      description: t("console.settings.specs.privacy.description"),
      cards: [
        {
          id: "region",
          title: t("console.settings.privacy.regionTitle"),
          helper: t("console.settings.privacy.regionHelper"),
          flush: true,
          render: () => <DataRegionRows />,
        },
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
            {
              id: "workflows",
              label: t("console.settings.privacy.workflowsRow"),
              description: t("console.settings.privacy.workflowsRowBody"),
              to: "/settings/workflows",
            },
          ],
        },
        {
          id: "close",
          title: t("console.settings.privacy.close.title"),
          render: () => <CloseAcademyBody />,
        },
      ],
    },
    seasons: {
      id: "seasons",
      edits: "settings-scope",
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
      // The academy's Stripe account (`/commerce/admin/connect`): a branch has none of its own.
      edits: "academy-wide",
      title: t("console.settings.specs.payments.title"),
      description: t("console.settings.specs.payments.description"),
      cards: [
        {
          id: "pay",
          title: t("console.pay.title"),
          helper: t("console.pay.description"),
          flush: true,
          render: () => <PayEntryRows />,
        },
        {
          id: "kyb",
          title: t("console.verification.business.cardTitle"),
          helper: t("console.verification.business.cardHelper"),
          flush: true,
          // The anchor "Create one for me" scrolls to when the business check comes first.
          render: () => (
            <div className="scroll-mt-24" id="business-verification">
              <BusinessVerificationRows />
            </div>
          ),
        },
        {
          id: "stripe",
          title: t("console.pay.own.title"),
          helper: t("console.pay.own.helper"),
          flush: true,
          render: () => <StripeConnectRows />,
        },
        {
          id: "balance",
          title: t("console.money.r117.title"),
          helper: t("console.money.r117.description"),
          flush: true,
          render: () => <BalanceAndPayoutsEntry />,
        },
      ],
    },
    wallets: {
      id: "wallets",
      // The rules fields save at the settings scope; the credit-rules card below is academy-wide.
      edits: "settings-scope",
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
      ],
    },
    invoicing: {
      id: "invoicing",
      edits: "settings-scope",
      title: t("console.settings.specs.invoicing.title"),
      description: t("console.settings.specs.invoicing.description"),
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
              to: "/settings/invoicing",
            },
          ],
        },
      ],
    },
    memberships: {
      id: "memberships",
      edits: "settings-scope",
      title: t("console.settings.specs.memberships.title"),
      description: t("console.settings.specs.memberships.description"),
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
      ],
    },
    notifications: {
      id: "notifications",
      edits: "settings-scope",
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
      edits: "settings-scope",
      title: t("console.settings.specs.documents.title"),
      description: t("console.settings.specs.documents.description"),
      // Identity documents (birth certificate, ID / passport) only while that module is on
      // (owner decision P-2 keeps it off for pilot academies).
      defaults: () => ({
        docsYoung: moduleOn("identityDocuments") ? ["birth_certificate", "medical"] : ["medical"],
        docsOlder: moduleOn("identityDocuments") ? ["id", "medical"] : ["medical"],
        consents: ["photo", "medical", "transport"],
      }),
      cards: [
        {
          id: "required",
          title: t("console.settings.specs.documents.requiredTitle"),
          fields: () => {
            const identityOn = moduleOn("identityDocuments");
            const id: [string, string][] = identityOn
              ? [["id", t("console.settings.specs.documents.idPassport")]]
              : [];
            const birth: [string, string][] = identityOn
              ? [["birth_certificate", t("console.settings.specs.documents.birthCertificate")]]
              : [];
            return [
              many("docsYoung", t("console.settings.specs.documents.under12"), [
                ...birth,
                ...id,
                ["medical", t("console.settings.specs.documents.medicalForm")],
                ["insurance", t("console.settings.specs.documents.insurance")],
              ]),
              many("docsOlder", t("console.settings.specs.documents.over12"), [
                ...id,
                ["medical", t("console.settings.specs.documents.medicalForm")],
                ["insurance", t("console.settings.specs.documents.insurance")],
              ]),
            ];
          },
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
      edits: "settings-scope",
      title: t("console.settings.specs.locations.title"),
      description: t("console.settings.specs.locations.description"),
      cards: [
        {
          id: "venues",
          title: t("console.settings.specs.locations.venuesTitle"),
          helper: t("console.settings.specs.locations.venuesHelper"),
          action: {
            label: t("console.settings.specs.locations.add"),
            to: "/academy/organizations/branches/new",
          },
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
        {
          id: "facilities",
          title: t("console.settings.specs.locations.facilitiesTitle"),
          rows: () => [
            {
              id: "facilities",
              label: t("console.settings.specs.locations.facilitiesRow"),
              description: t("console.settings.specs.locations.facilitiesDescription"),
              to: "/academy/facilities",
            },
          ],
        },
      ],
    },
    calendar: {
      id: "calendar",
      edits: "settings-scope",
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
      edits: "settings-scope",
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
      // A link to the website editor; nothing is saved on this page.
      edits: "none",
      title: t("console.settings.specs.website.title"),
      description: t("console.settings.specs.website.description"),
      cards: [
        {
          id: "site",
          title: t("console.settings.specs.website.siteTitle"),
          helper: t("console.settings.specs.website.siteHelper"),
          render: () => <WebsiteEditorLink />,
        },
      ],
    },
  };
}
