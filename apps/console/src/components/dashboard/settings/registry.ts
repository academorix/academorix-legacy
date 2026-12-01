import {
  Bell,
  Book,
  Briefcase,
  Calendar,
  Clock,
  Code,
  CreditCard,
  Cubes3,
  FileText,
  Flag,
  Folder,
  Envelope,
  Eye,
  Gear,
  Globe,
  Hierarchy,
  House,
  LayoutCellsLarge,
  LayoutHeaderCells,
  ListUl,
  Lock,
  MapPin,
  PersonGear,
  Palette,
  Persons,
  Receipt,
  Shield,
  ShieldCheck,
  Star,
  Ticket,
  Wallet,
  Gift,
} from "@gravity-ui/icons";

/*
 * The settings IA (Shopify-admin style). Two blocks:
 *   tenant  — the academy as a whole; owners and admins only (access control hides it)
 *   scope   — the organization or branch picked in the scope block
 * Each item is a route: /settings/<id>.
 */

import { useFlag } from "@academorix/api/react";
import { AiMarkIcon } from "@/components/platform/ai-mark";

export type SettingsLevel = "tenant" | "scope";

export const SETTINGS_GROUPS = [
  "academy",
  "branding",
  "people",
  "money",
  "programmes",
  "operations",
  "data",
] as const;
export type SettingsGroup = (typeof SETTINGS_GROUPS)[number];

export interface SettingsItem {
  id: string;
  group: SettingsGroup;
  label: string;
  level: SettingsLevel;
  icon: typeof Gear;
  description: string;
  keywords?: readonly string[];
  /** Hidden while this capability (spec 042 plan capability, or a feature switch) is off. */
  flag?: "academyBranding" | "moneyFolded" | "sites.widgets" | "console.layoutOverview";
  /** Where the section lives when it moved to its domain (spec 051 D1); default `/settings/<id>`. */
  href?: string;
}

export const SETTINGS_ITEMS: readonly SettingsItem[] = [
  // tenant
  {
    id: "organization",
    group: "academy",
    label: "Organization", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Briefcase,
    description: "Organization, legal entities and academies.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["account", "entity", "legal", "vat", "company"],
  },
  {
    // R1-107: the organization's one plan across its academies (board OrgBilling).
    id: "organization-billing",
    group: "academy",
    label: "Organization billing", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: CreditCard,
    description: "Usage across the academies, add-on seats and the next invoices.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["organization", "billing", "add-on", "seats", "invoice", "usage", "limits"],
    href: "/settings/organization/billing",
  },
  {
    // R1-107: the academies in reach on one map (board OrgAcademiesMap).
    id: "organization-map",
    group: "academy",
    label: "Organization map", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: MapPin,
    description: "The academies you can see, placed on one map.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["organization", "map", "academies", "locations", "pins"],
    href: "/settings/organization/map",
  },
  {
    id: "profile",
    group: "academy",
    label: "Academy profile", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: House,
    description: "Name, business type and reporting currency.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["name", "currency"],
  },
  {
    // Spec 043. Branding ships on every plan today; the capability flag can gate it per plan.
    id: "branding",
    group: "branding",
    flag: "academyBranding",
    label: "Branding", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Palette,
    description: "Logo, colours, typeface and corners.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["logo", "brand", "branding", "colour", "color", "theme", "font", "radius", "dark"],
  },
  {
    // Backlog E14: the emails families and staff get, in the academy's frame (it moved here
    // from the notifications page; the one Branding area now holds all three).
    id: "email-branding",
    group: "branding",
    flag: "academyBranding",
    label: "Email", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Envelope,
    description: "How emails look: sign-in links, invites, invoices and receipts.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["email", "branding", "logo", "footer", "template", "preview", "test"],
    href: "/settings/branding/email",
  },
  {
    id: "users",
    group: "people",
    label: "Roles and permissions", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Persons,
    description: "Staff, roles and scoped grants.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["staff", "roles", "permissions", "grants", "invite"],
  },
  {
    id: "structure",
    group: "academy",
    label: "Structure", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Hierarchy,
    description: "Scope levels, their labels and the tree.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["scope", "levels", "tree", "organizations", "branches"],
  },
  {
    // Row 12.37: the academy's own registration and enrolment forms, versioned.
    id: "forms",
    group: "people",
    label: "Forms", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: FileText,
    description: "Your own registration and enrolment forms.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["form", "registration", "enrolment", "questions", "fields", "builder"],
  },
  {
    id: "plan",
    group: "money",
    label: "Plan and billing", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Star,
    description: "Your Academorix plan, usage, payment method and invoices.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["subscription", "tier", "limits", "billing", "invoices", "card"],
  },
  {
    id: "requirements",
    group: "academy",
    label: "Requirements", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: ListUl,
    description: "What your academy still needs before it can go live.", // i18n-ignore: English fallback, catalog key by id
    keywords: [
      "requirements",
      "checklist",
      "go live",
      "set-up",
      "setup",
      "compliance",
      "documents",
      "trade licence",
      "proof of address",
      "verification",
    ],
  },
  {
    id: "domains",
    group: "academy",
    label: "Web address", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Globe,
    description: "Academorix address and your own domain.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["subdomain", "domain", "url", "slug"],
  },
  {
    id: "security",
    group: "people",
    label: "Sign-in rules", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: ShieldCheck,
    description: "Password, two-step sign-in and session rules for staff.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["sso", "2fa", "mfa", "passkey", "sessions"],
  },
  {
    id: "sales-billing",
    group: "money",
    flag: "moneyFolded",
    label: "Invoices and tax", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Receipt,
    description: "Numbering, late fees, tax, currency, payment methods, refunds and PDFs.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["invoice", "numbering", "late fee", "vat", "tax", "refund", "currency", "pdf"],
  },
  {
    id: "audit",
    group: "people",
    label: "Audit log", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: ListUl,
    description: "Who changed what, and when.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["history", "log", "events"],
  },
  {
    id: "privacy",
    group: "data",
    label: "Data and privacy", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Lock,
    description: "Retention, exports and the consents policy.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["gdpr", "pdpl", "retention", "export", "erasure"],
  },
  {
    // G5 (ACA-1249): what the academy changed from the standard console, with where to customise
    // each. Behind `console.layoutOverview` (off); the server checks the flag and settings.tenant.edit.
    id: "layout",
    group: "academy",
    flag: "console.layoutOverview",
    label: "Layout", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: LayoutCellsLarge,
    description: "What the academy changed from the standard console.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["layout", "rail", "dashboards", "views", "widgets", "customise", "roles"],
  },
  {
    // Spec 057 V.29: the academy's default + lock for each member key.
    id: "member-defaults",
    group: "people",
    label: "What members start with", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: PersonGear,
    description: "What members start with, and what they can't change.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["defaults", "lock", "members", "families", "preferences", "privacy"],
  },
  {
    id: "integrations",
    group: "data",
    label: "Integrations", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Code,
    description: "Services your academy connects, API keys and webhooks.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["api", "webhooks", "xero", "keys", "connectors", "stripe", "footbar"],
  },
  {
    // K3 (ACA-1202): one page per module: its switch, settings, command centre actions and AI tools.
    id: "modules",
    group: "academy",
    label: "Modules", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Cubes3,
    description: // i18n-ignore: English fallback, catalog key by id
      "Each module: on or off, its settings, its command centre actions and its Assistant tools.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["module", "features", "switch", "launcher", "shortcuts", "assistant", "tools"],
  },
  {
    id: "ai",
    group: "data",
    label: "AI", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: AiMarkIcon,
    description: "Turn Academorix AI on or off, its provider and monthly limit.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["assistant", "ai", "provider", "limit", "bedrock", "anthropic"],
  },
  // scope
  {
    id: "appearance",
    group: "academy",
    label: "Language and formats", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Globe,
    description: "What new members start with: language, digits, formats.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["language", "digits", "arabic", "numbers", "locale"],
  },
  {
    id: "general",
    group: "academy",
    label: "Academy basics", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Gear,
    description: "Name, contact, address and region.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["address", "contact", "timezone", "currency", "invoice prefix"],
  },
  {
    id: "sports",
    group: "programmes",
    label: "Sports and terminology", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Flag,
    description: "Which sports run here and their words.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["terminology", "programmes"],
  },
  {
    id: "seasons",
    group: "programmes",
    label: "Seasons and registration", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Calendar,
    description: "Seasons, windows and age cut-offs.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["registration", "age", "rollover"],
  },
  {
    id: "payments",
    group: "money",
    label: "Taking payments", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: CreditCard,
    description: "Payment methods, payout account, Stripe status.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["stripe", "payout", "cards"],
  },
  {
    id: "wallets",
    group: "money",
    label: "Family wallet", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Wallet,
    description: "Family wallet top-ups, minimums and low-balance reminders.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["wallet", "credit", "top-up", "balance"],
  },
  {
    id: "referrals",
    group: "money",
    label: "Referrals", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Gift,
    description: "Reward families for inviting other families.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["invite", "reward", "free month"],
  },
  {
    id: "invoicing",
    group: "money",
    label: "Tax and currency", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Receipt,
    description: "VAT number, invoicing entity and e-invoicing (ZATCA).", // i18n-ignore: English fallback, catalog key by id
    keywords: ["vat", "tax", "zatca", "e-invoicing"],
  },
  {
    id: "memberships",
    group: "money",
    label: "Membership rules", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Ticket,
    description: "Sibling discounts, freezes, late payments and proration. Plans are in Finance.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["plans", "discounts", "siblings"],
    href: "/finance/memberships/plans",
  },
  {
    id: "pricing",
    group: "money",
    label: "Pricing", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Ticket,
    description: "Plan, pack and pay-as-you-go prices with their versions.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["price", "pack", "pay as you go", "credit rule", "schedule"],
    href: "/finance/pricing",
  },
  {
    id: "booking-policies",
    group: "money",
    label: "Booking rules", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Ticket,
    description: "Cancellation, no-show, extras and funding rules, versioned.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["cancellation", "no-show", "extras", "override", "policy"],
    href: "/finance/booking-policies",
  },
  {
    id: "notifications",
    group: "operations",
    label: "Messages", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Bell,
    description: "Notification defaults and templates for the academy. Yours are in Notifications.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["email", "push", "sms", "templates"],
  },
  {
    id: "safeguarding",
    group: "operations",
    label: "Ratios and pickup rules", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Shield,
    description: "Ratios, pickup rules and the DSL.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["dsl", "ratio", "pickup", "child protection"],
    href: "/health/pickup",
  },
  {
    id: "documents",
    group: "programmes",
    label: "Documents and consents", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: FileText,
    description: "Required documents and consents per age group.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["consent", "passport", "medical form"],
  },
  {
    id: "locations",
    group: "operations",
    label: "Venues and facilities", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: MapPin,
    description: "Venues, facilities and capacity.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["venues", "pitches", "pools"],
  },
  {
    id: "calendar",
    group: "operations",
    label: "Calendar sync", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Clock,
    description: "Calendar feeds for staff and families.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["ical", "google", "outlook"],
  },
  {
    id: "languages",
    group: "academy",
    label: "Languages offered", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Book,
    description: "Languages families and staff can use.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["arabic", "english", "rtl"],
  },
  {
    id: "website",
    group: "branding",
    label: "Website", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: LayoutHeaderCells,
    description: "Public site pages, menus and SEO.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["cms", "site", "pages", "seo"],
  },
  {
    // Who sees the website (Website → Visibility): coming soon, password, live, maintenance. The
    // screen lives at /website/visibility (who may edit the website: `site.content.edit`, the
    // `/website` console area; the server also needs `sites.builder`).
    id: "website-visibility",
    group: "branding",
    label: "Website visibility", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Eye,
    description: "Coming soon, password, live or maintenance.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["coming soon", "password", "maintenance", "launch", "private", "preview"],
    href: "/website/visibility",
  },
  {
    // Website widgets (study 03-embed-widgets §12): the academy's booking form, timetable and
    // more on a site it already runs. The screens live at /website/widgets (who may edit the
    // website: `site.content.edit`, the `/website` console area); shown while `sites.widgets` is on.
    id: "website-widgets",
    group: "branding",
    flag: "sites.widgets",
    label: "Website widgets", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: LayoutHeaderCells,
    description: "Your booking form and timetable on sites you already run.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["widget", "embed", "snippet", "wordpress", "shopify", "iframe", "own site"],
    href: "/website/widgets",
  },
  {
    id: "policies",
    group: "data",
    label: "Legal texts", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Folder,
    description: "Terms, refund and privacy texts.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["terms", "refund", "privacy"],
  },
];

/** The plan capabilities (spec 042) behind settings items: `(item) => shown`. */
export function useSettingsFlags(): (item: SettingsItem) => boolean {
  const academyBranding = useFlag("academyBranding");
  // R1-19: under the new shell Sales & invoicing is the Invoicing tab of Money, not its own item.
  const moneyFolded = !useFlag("console.shell.v2");
  const siteWidgets = useFlag("sites.widgets");
  const layoutOverview = useFlag("console.layoutOverview");
  return (item) =>
    !item.flag ||
    {
      academyBranding,
      moneyFolded,
      "sites.widgets": siteWidgets,
      "console.layoutOverview": layoutOverview,
    }[item.flag];
}

export const settingsItem = (id: string | undefined) => SETTINGS_ITEMS.find((i) => i.id === id);

/** The URL a settings item opens. */
export const settingsHref = (i: SettingsItem) => i.href ?? `/settings/${i.id}`;
