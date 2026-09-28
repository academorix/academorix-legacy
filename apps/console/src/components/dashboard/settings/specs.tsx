import type { AdminStructure } from "@academorix/api";
import { BUSINESS_TYPES, sport, type BusinessType } from "@academorix/domain";
import type { ReactNode } from "react";

import type { SettingsValues } from "@/lib/fixture-settings";

import type { FormField, FormValues } from "../crud/types";
import type { SettingsScope } from "./scope";

/*
 * Coded settings pages: each is cards of inline fields and clickable rows (a row with a
 * `drawer` opens a route drawer with its own fields). Values save to the settings store
 * (fixture adapter via Refine `scope-settings`). Pages with real domain data draw on it
 * (region, branch, sports, terminology); everything else is stated as what it will be.
 */

type F = FormField<FormValues>;

export interface SpecContext {
  structure: AdminStructure;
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

const pct = (bps: number) => `${(bps / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;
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

export const SETTINGS_SPECS: Readonly<Record<string, PageSpec>> = {
  profile: {
    id: "profile",
    title: "Academy profile",
    description: "How your academy appears to staff, families and athletes.",
    defaults: ({ structure }) => ({
      name: structure.tenant.name,
      businessType: structure.tenant.businessType,
      brandColor: "#0E7C66",
      reportingCurrency: structure.tenant.reportingCurrency,
    }),
    cards: [
      {
        id: "identity",
        title: "Academy",
        helper: "The name and type shown across the apps and on invoices.",
        fields: () => [
          text("name", "Academy name", { required: true, wide: true }),
          pick(
            "businessType",
            "Business type",
            (Object.keys(BUSINESS_TYPES) as BusinessType[]).map((k) => [
              k,
              BUSINESS_TYPES[k].label,
            ]),
            "Sets the default words (branch, team, athlete…) and modules.",
          ),
          text("reportingCurrency", "Reporting currency", {
            description: "Totals across regions report in this currency.",
          }),
        ],
      },
      {
        id: "brand",
        title: "Brand",
        helper: "Tints the family and coach apps. Volt stays the action colour.",
        fields: () => [text("brandColor", "Brand colour (hex)", { placeholder: "#0E7C66" })],
        rows: () => [
          {
            id: "logo",
            label: "Logo",
            value: () => "Not uploaded",
            description: "Uploads arrive with the files service.",
          },
        ],
      },
    ],
  },
  plan: {
    id: "plan",
    title: "Plan",
    description: "Your Academorix plan and what it includes.",
    cards: [
      {
        id: "current",
        title: "Current plan",
        rows: ({ structure }) => [
          { id: "plan", label: "Plan", value: () => "Growth · monthly" },
          {
            id: "branches",
            label: "Branches",
            value: () =>
              `${structure.organizations.reduce((n, o) => n + o.branches.length, 0)} of 5`,
          },
          {
            id: "athletes",
            label: "Active athletes",
            value: () =>
              `${structure.organizations.reduce((n, o) => n + o.athleteCount, 0)} of 500`,
          },
        ],
      },
      {
        id: "change",
        title: "Change plan",
        helper: "Upgrades apply straight away and are prorated; downgrades apply at renewal.",
        rows: () => [
          {
            id: "compare",
            label: "Compare plans",
            drawer: {
              title: "Change plan",
              fields: [
                pick("targetPlan", "Plan", [
                  ["starter", "Starter"],
                  ["growth", "Growth"],
                  ["pro", "Pro"],
                ]),
              ],
            },
          },
        ],
      },
    ],
  },
  billing: {
    id: "billing",
    title: "Billing",
    description: "How your academy pays Academorix. (Families' payments are under Payments.)",
    defaults: () => ({ billingEmail: "accounts@elite.academy" }),
    cards: [
      {
        id: "method",
        title: "Payment method",
        rows: () => [
          {
            id: "card",
            label: "Card",
            value: () => "Visa •••• 4242 · expires 08/28",
            drawer: {
              title: "Update card",
              description: "Card details are collected by Stripe; they never touch Academorix.",
              fields: [text("cardholder", "Name on card")],
            },
          },
        ],
      },
      {
        id: "contact",
        title: "Billing contact",
        helper: "Receipts and renewal notices go here.",
        fields: () => [
          { name: "billingEmail", label: "Billing email", kind: "email", required: true },
        ],
      },
      {
        id: "invoices",
        title: "Invoices",
        helper: "Your Academorix invoices will list here, downloadable as PDF.",
      },
    ],
  },
  domains: {
    id: "domains",
    title: "Domains & workspace",
    description: "Where staff sign in to your academy.",
    defaults: () => ({ customDomain: "" }),
    cards: [
      {
        id: "workspace",
        title: "Workspace address",
        helper:
          "Signing in here pre-selects your academy. It's a hint only — access always comes from the member's account.",
        rows: ({ structure }) => [
          {
            id: "slug",
            label: "Address",
            value: () => (
              <span className="font-mono">{`${structure.tenant.id === "ten_elite" ? "elite" : "academy"}.academorix.app`}</span>
            ),
          },
        ],
      },
      {
        id: "custom",
        title: "Custom domain",
        helper: "Point a CNAME at workspaces.academorix.app; we issue the certificate.",
        fields: () => [
          text("customDomain", "Domain", { placeholder: "console.elite.academy", wide: true }),
        ],
      },
    ],
  },
  security: {
    id: "security",
    title: "Security",
    description: "How staff sign in, and for how long.",
    defaults: () => ({
      passwords: true,
      passkeys: true,
      magicLinks: true,
      twoFactor: "admins",
      sessionHours: 12,
    }),
    cards: [
      {
        id: "methods",
        title: "Sign-in methods",
        fields: () => [
          toggle("passwords", "Passwords"),
          toggle("passkeys", "Passkeys"),
          toggle("magicLinks", "Magic links"),
        ],
      },
      {
        id: "2fa",
        title: "Two-factor authentication",
        fields: () => [
          pick("twoFactor", "Require two-factor for", [
            ["off", "No one"],
            ["admins", "Owners and admins"],
            ["everyone", "All staff"],
          ]),
        ],
      },
      {
        id: "sso",
        title: "Single sign-on",
        rows: () => [
          {
            id: "sso",
            label: "SAML / OIDC",
            value: () => "Not configured",
            drawer: {
              title: "Single sign-on",
              fields: [
                pick("ssoProtocol", "Protocol", [
                  ["saml", "SAML 2.0"],
                  ["oidc", "OpenID Connect"],
                ]),
                text("ssoIssuer", "Issuer / metadata URL", { wide: true }),
                text("ssoDomain", "Email domain", { placeholder: "elite.academy" }),
              ],
            },
          },
        ],
      },
      {
        id: "sessions",
        title: "Sessions",
        fields: () => [num("sessionHours", "Sign out after (hours idle)", 1)],
      },
    ],
  },
  audit: {
    id: "audit",
    title: "Audit log",
    description: "Every change to settings, money and people's data — who, what and when.",
    cards: [
      {
        id: "log",
        title: "Recent activity",
        helper:
          "The audit service lands with the Encore backend; events are recorded from day one.",
        render: () => (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="text-muted">
                <tr>
                  {["When", "Who", "What", "Record"].map((h) => (
                    <th key={h} className="py-2 text-start font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="py-6 text-center text-muted" colSpan={4}>
                    No events in this demo.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        ),
      },
    ],
  },
  privacy: {
    id: "privacy",
    title: "Data & privacy",
    description: "How long records are kept, exports, and the consent policy.",
    defaults: () => ({
      attendanceYears: 7,
      medicalYears: 7,
      inactiveMonths: 24,
      consentReview: "yearly",
    }),
    cards: [
      {
        id: "retention",
        title: "Retention",
        helper:
          "After this, records are anonymised; financial records follow the law of each region.",
        fields: () => [
          num("attendanceYears", "Attendance (years)", 1),
          num("medicalYears", "Medical notes (years)", 1),
          num("inactiveMonths", "Close inactive profiles after (months)", 6),
        ],
      },
      {
        id: "consents",
        title: "Consents policy",
        fields: () => [
          pick("consentReview", "Guardians re-confirm consents", [
            ["season", "Every season"],
            ["yearly", "Every year"],
            ["never", "Only when they change"],
          ]),
        ],
      },
      {
        id: "exports",
        title: "Exports",
        rows: () => [
          {
            id: "export",
            label: "Export all academy data",
            value: () => "ZIP of CSVs",
            description: "Owners only; the link is emailed.",
          },
        ],
      },
    ],
  },
  integrations: {
    id: "integrations",
    title: "Integrations & API",
    description: "Connected apps, API keys and webhooks.",
    cards: [
      {
        id: "apps",
        title: "Connected apps",
        rows: () => [
          { id: "xero", label: "Xero", value: () => "Not connected" },
          { id: "google", label: "Google Calendar", value: () => "Not connected" },
          { id: "stripe", label: "Stripe", value: () => "See Payments", to: "/settings/payments" },
          { id: "footbar", label: "Footbar", value: () => "Academy fleet", to: "/settings/integrations/footbar" },
        ],
      },
      {
        id: "api",
        title: "API",
        rows: () => [
          {
            id: "keys",
            label: "API keys",
            value: () => "None",
            drawer: {
              title: "New API key",
              fields: [
                text("keyName", "Name", { required: true }),
                pick("keyScope", "Access", [
                  ["read", "Read only"],
                  ["write", "Read and write"],
                ]),
              ],
            },
          },
          {
            id: "webhooks",
            label: "Webhooks",
            value: () => "None",
            drawer: {
              title: "New webhook",
              fields: [text("webhookUrl", "Endpoint URL", { required: true, wide: true })],
            },
          },
        ],
      },
    ],
  },
  seasons: {
    id: "seasons",
    title: "Seasons & registration",
    description: "Seasons, registration windows and age cut-offs for this organization.",
    defaults: () => ({ defaultCutoff: "12-31", waitlist: true }),
    cards: [
      {
        id: "manage",
        title: "Seasons",
        rows: () => [
          {
            id: "open",
            label: "Manage seasons",
            description: "Create seasons, windows and age rules; roll teams over.",
            to: "/seasons",
          },
        ],
      },
      {
        id: "defaults",
        title: "Registration defaults",
        fields: () => [
          text("defaultCutoff", "Default age cut-off (MM-DD)", { placeholder: "12-31" }),
          toggle("waitlist", "Offer a waitlist when a window is full"),
        ],
      },
    ],
  },
  payments: {
    id: "payments",
    title: "Payments",
    description: "How families pay this organization or branch.",
    defaults: () => ({ methods: ["card", "apple_pay"] }),
    cards: [
      {
        id: "stripe",
        title: "Stripe",
        helper: "Payments run on Stripe Connect; Academorix never holds your money.",
        rows: () => [
          {
            id: "connect",
            label: "Stripe account",
            value: () => "Not connected",
            drawer: {
              title: "Connect Stripe",
              description: "You'll finish onboarding on Stripe (identity and bank details).",
              fields: [text("legalName", "Legal name", { required: true, wide: true })],
            },
          },
          {
            id: "payout",
            label: "Payout account",
            value: () => "—",
            description: "Set during Stripe onboarding.",
          },
        ],
      },
      {
        id: "methods",
        title: "Payment methods",
        fields: () => [
          many("methods", "Accepted", [
            ["card", "Cards"],
            ["apple_pay", "Apple Pay"],
            ["bank_transfer", "Bank transfer"],
            ["cash", "Cash at reception"],
          ]),
        ],
      },
    ],
  },
  invoicing: {
    id: "invoicing",
    title: "Invoicing & tax",
    description: "VAT, the invoicing entity and e-invoicing.",
    defaults: () => ({ showTaxNumber: true, zatca: false }),
    cards: [
      {
        id: "tax",
        title: "Tax",
        helper: "VAT comes from the region the branch is in.",
        rows: ({ scope }) => [
          {
            id: "region",
            label: "Region",
            value: () => (scope?.region ? `${scope.region.name} · ${scope.region.currency}` : "—"),
          },
          {
            id: "vat",
            label: "VAT rate",
            value: () => (scope?.region ? pct(scope.region.taxBps) : "—"),
          },
          {
            id: "entity",
            label: "Invoicing entity",
            value: () => "See Organization",
            to: "/settings/organization",
          },
        ],
        fields: () => [toggle("showTaxNumber", "Print the entity's tax number on invoices")],
      },
      {
        id: "einvoicing",
        title: "E-invoicing",
        helper: "ZATCA (Fatoora) phase 2 applies to branches billing in Saudi Arabia.",
        fields: ({ scope }) => [
          toggle(
            "zatca",
            "Clear invoices with ZATCA",
            scope?.region?.currency === "SAR" ? undefined : "Only for SAR branches.",
          ),
        ],
      },
    ],
  },
  memberships: {
    id: "memberships",
    title: "Membership plans & discounts",
    description: "How memberships are priced and prorated here.",
    defaults: () => ({ siblingPct: 10, proration: "daily" }),
    cards: [
      {
        id: "plans",
        title: "Plans",
        rows: () => [{ id: "plans", label: "Membership plans", to: "/finance/plans" }],
      },
      {
        id: "discounts",
        title: "Discounts & proration",
        fields: () => [
          num("siblingPct", "Sibling discount (%)", 0),
          pick("proration", "Joining mid-cycle", [
            ["daily", "Prorate by day"],
            ["none", "Charge the full period"],
            ["next", "Start next period"],
          ]),
        ],
      },
    ],
  },
  notifications: {
    id: "notifications",
    title: "Notifications",
    description: "What families and staff hear about, and how.",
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
        title: "Category defaults",
        helper: "People can turn categories off for themselves; safety messages always go out.",
        fields: () => [
          toggle("sessionPush", "Sessions — push"),
          toggle("sessionEmail", "Sessions — email"),
          toggle("paymentPush", "Payments — push"),
          toggle("paymentEmail", "Payments — email"),
          num("reminderHours", "Session reminder (hours before)", 1),
        ],
      },
      {
        id: "templates",
        title: "Templates",
        rows: () =>
          [
            "Session reminder",
            "Session cancelled",
            "Invoice issued",
            "Payment received",
            "Welcome",
          ].map((t) => ({
            id: t.toLowerCase().replace(/\W+/g, "-"),
            label: t,
            value: () => "EN · AR",
            drawer: {
              title: t,
              fields: [
                text("subjectEn", "Subject (English)", { wide: true }),
                text("subjectAr", "Subject (Arabic)", { wide: true }),
              ],
            },
          })),
      },
    ],
  },
  safeguarding: {
    id: "safeguarding",
    title: "Safeguarding",
    description: "Supervision ratios, pickup and the designated safeguarding lead.",
    defaults: () => ({ ratioU8: 6, ratioU12: 10, ratioOlder: 15, pickup: "guardian_list" }),
    cards: [
      {
        id: "ratios",
        title: "Coach-to-athlete ratios",
        helper: "Sessions over the ratio are flagged before they start.",
        fields: () => [
          num("ratioU8", "Under 8 — athletes per coach", 1),
          num("ratioU12", "Under 12", 1),
          num("ratioOlder", "12 and over", 1),
        ],
      },
      {
        id: "pickup",
        title: "Pickup policy",
        fields: () => [
          pick("pickup", "Who may collect a child", [
            ["guardian_list", "Guardians and named adults only"],
            ["guardian_only", "Guardians only"],
            ["self_12", "Guardians; 12+ may leave alone with consent"],
          ]),
        ],
      },
      {
        id: "dsl",
        title: "Designated safeguarding lead",
        fields: () => [
          text("dslName", "Name"),
          { name: "dslPhone", label: "Phone", kind: "phone" },
        ],
      },
    ],
  },
  documents: {
    id: "documents",
    title: "Documents & consents",
    description: "What each age group must have on file before training.",
    defaults: () => ({
      docsYoung: ["birth_certificate", "medical"],
      docsOlder: ["id", "medical"],
      consents: ["photo", "medical", "transport"],
    }),
    cards: [
      {
        id: "required",
        title: "Required documents",
        fields: () => [
          many("docsYoung", "Under 12", [
            ["birth_certificate", "Birth certificate"],
            ["id", "ID / passport"],
            ["medical", "Medical form"],
            ["insurance", "Insurance"],
          ]),
          many("docsOlder", "12 and over", [
            ["id", "ID / passport"],
            ["medical", "Medical form"],
            ["insurance", "Insurance"],
          ]),
        ],
      },
      {
        id: "consents",
        title: "Consents asked at registration",
        fields: () => [
          many("consents", "Consents", [
            ["photo", "Photos and video"],
            ["medical", "Emergency medical"],
            ["transport", "Transport"],
            ["ai", "AI insights (when available)"],
          ]),
        ],
      },
      {
        id: "groups",
        title: "Age groups",
        helper: `Groups follow the season's age rules (${AGE_GROUPS.map(([g]) => g).join(", ")}).`,
      },
    ],
  },
  locations: {
    id: "locations",
    title: "Locations & facilities",
    description: "Where sessions happen.",
    cards: [
      {
        id: "venues",
        title: "Venues",
        rows: ({ structure, scope }) =>
          structure.organizations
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
              description: b.branch.facilities.join(" · ") || "No facilities listed",
              value: () => (b.branch.capacity ? `${b.branch.capacity} athletes` : "—"),
              to: `/structure/branches/${b.branch.scopeId}`,
            })),
      },
    ],
  },
  calendar: {
    id: "calendar",
    title: "Calendar sync",
    description: "Subscribe-able calendars for staff and families.",
    defaults: () => ({ staffFeed: true, familyFeed: true }),
    cards: [
      {
        id: "feeds",
        title: "Calendar feeds",
        helper: "iCal links work with Google, Apple and Outlook calendars.",
        fields: () => [
          toggle("staffFeed", "Coaches get a feed of their sessions"),
          toggle("familyFeed", "Families get a feed per child"),
        ],
      },
    ],
  },
  languages: {
    id: "languages",
    title: "Languages",
    description: "The languages people can use here.",
    defaults: () => ({ languages: ["en", "ar"], defaultLanguage: "en" }),
    cards: [
      {
        id: "langs",
        title: "Languages",
        helper: "Arabic switches the apps to right-to-left.",
        fields: () => [
          many("languages", "Available", [
            ["en", "English"],
            ["ar", "Arabic"],
          ]),
          pick("defaultLanguage", "Default for new families", [
            ["en", "English"],
            ["ar", "Arabic"],
          ]),
        ],
      },
    ],
  },
  website: {
    id: "website",
    title: "Website",
    description: "Your public pages — programmes, schedules and registration.",
    cards: [
      {
        id: "site",
        title: "Site content",
        helper:
          "Edited in the content studio (Sanity); programmes and fees come from here automatically.",
        rows: ({ structure }) => [
          { id: "studio", label: "Open the content studio", value: () => "Coming with the CMS" },
          {
            id: "programmes",
            label: "Programmes shown",
            value: () =>
              [
                ...new Set(
                  structure.organizations.flatMap((o) =>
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
    title: "Policies",
    description: "Shown at registration and linked from every invoice.",
    cards: [
      {
        id: "docs",
        title: "Policies",
        fields: () => [
          { name: "terms", label: "Terms of membership", kind: "textarea" },
          { name: "refund", label: "Refund policy", kind: "textarea" },
          { name: "privacy", label: "Privacy notice", kind: "textarea" },
        ],
      },
    ],
  },
};
