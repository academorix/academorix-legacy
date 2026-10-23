import {
  Bell,
  Book,
  Briefcase,
  Calendar,
  Clock,
  Code,
  CreditCard,
  FileText,
  Flag,
  Folder,
  Gear,
  Globe,
  Hierarchy,
  House,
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
  Sparkles,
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

export type SettingsLevel = "tenant" | "scope";

export interface SettingsItem {
  id: string;
  label: string;
  level: SettingsLevel;
  icon: typeof Gear;
  description: string;
  keywords?: readonly string[];
  /** Hidden while this plan capability (spec 042) is off. */
  flag?: "academyBranding";
  /** Where the section lives when it moved to its domain (spec 051 D1); default `/settings/<id>`. */
  href?: string;
}

export const SETTINGS_ITEMS: readonly SettingsItem[] = [
  // tenant
  {
    id: "organization",
    label: "Organization", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Briefcase,
    description: "Account, business entities and academies.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["account", "entity", "legal", "vat", "company"],
  },
  {
    id: "profile",
    label: "Academy profile", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: House,
    description: "Name, business type and reporting currency.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["name", "currency"],
  },
  {
    // Spec 043. Branding ships on every plan today; the capability flag can gate it per plan.
    id: "branding",
    flag: "academyBranding",
    label: "Branding", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Palette,
    description: "Logo, colours, typeface and corners.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["logo", "brand", "colour", "color", "theme", "font", "radius", "dark"],
  },
  {
    id: "users",
    label: "Users & access", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Persons,
    description: "Staff, roles and scoped grants.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["staff", "roles", "permissions", "grants", "invite"],
  },
  {
    id: "structure",
    label: "Structure", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Hierarchy,
    description: "Scope levels, their labels and the tree.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["scope", "levels", "tree", "organizations", "branches"],
  },
  {
    // Row 12.37: the academy's own registration and enrolment forms, versioned.
    id: "forms",
    label: "Forms", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: FileText,
    description: "Your own registration and enrolment forms.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["form", "registration", "enrolment", "questions", "fields", "builder"],
  },
  {
    id: "plan",
    label: "Plan", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Star,
    description: "Your Academorix plan and its limits.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["subscription", "tier", "limits"],
  },
  {
    id: "billing",
    label: "Billing", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: CreditCard,
    description: "How you pay Academorix: method, invoices.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["subscription", "invoices", "card"],
  },
  {
    id: "domains",
    label: "Domains & workspace", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Globe,
    description: "Workspace address and custom domains.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["subdomain", "domain", "url", "slug"],
  },
  {
    id: "security",
    label: "Security", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: ShieldCheck,
    description: "SSO, passkeys, two-factor policy and sessions.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["sso", "2fa", "mfa", "passkey", "sessions"],
  },
  {
    id: "sales-billing",
    label: "Sales & billing", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Receipt,
    description: "Numbering, late fees, tax, currency, payment methods, refunds and PDFs.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["invoice", "numbering", "late fee", "vat", "tax", "refund", "currency", "pdf"],
  },
  {
    id: "audit",
    label: "Audit log", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: ListUl,
    description: "Who changed what, and when.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["history", "log", "events"],
  },
  {
    id: "privacy",
    label: "Data & privacy", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Lock,
    description: "Retention, exports and the consents policy.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["gdpr", "pdpl", "retention", "export", "erasure"],
  },
  {
    // Spec 057 V.29: the academy's default + lock for each member key.
    id: "member-defaults",
    label: "Member defaults", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: PersonGear,
    description: "What members start with, and what they can't change.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["defaults", "lock", "members", "families", "preferences", "privacy"],
  },
  {
    id: "integrations",
    label: "Integrations & API", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Code,
    description: "Connected apps, API keys and webhooks.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["api", "webhooks", "xero", "keys", "connectors", "stripe", "footbar"],
  },
  {
    id: "ai",
    label: "AI", // i18n-ignore: English fallback, catalog key by id
    level: "tenant",
    icon: Sparkles,
    description: "Turn Academorix AI on or off, its provider and monthly limit.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["assistant", "ai", "provider", "limit", "bedrock", "anthropic"],
  },
  // scope
  {
    id: "appearance",
    label: "Appearance & language", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Globe,
    description: "Language and digits, for the academy and for you.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["language", "digits", "arabic", "numbers", "locale"],
  },
  {
    id: "general",
    label: "General", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Gear,
    description: "Name, contact, address and region.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["address", "contact", "timezone", "currency", "invoice prefix"],
  },
  {
    id: "sports",
    label: "Sports & programmes", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Flag,
    description: "Which sports run here and their words.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["terminology", "programmes"],
  },
  {
    id: "seasons",
    label: "Seasons & registration", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Calendar,
    description: "Seasons, windows and age cut-offs.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["registration", "age", "rollover"],
  },
  {
    id: "payments",
    label: "Payments", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: CreditCard,
    description: "Payment methods, payout account, Stripe status.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["stripe", "payout", "cards"],
  },
  {
    id: "wallets",
    label: "Wallets", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Wallet,
    description: "Payer wallet top-ups, minimums and low-balance alerts.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["wallet", "credit", "top-up", "balance"],
  },
  {
    id: "referrals",
    label: "Referrals", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Gift,
    description: "Reward families for inviting other families.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["invite", "reward", "free month"],
  },
  {
    id: "invoicing",
    label: "Invoicing & tax", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Receipt,
    description: "VAT, invoicing entity and e-invoicing (ZATCA).", // i18n-ignore: English fallback, catalog key by id
    keywords: ["vat", "tax", "zatca", "e-invoicing"],
  },
  {
    id: "memberships",
    label: "Membership plans & discounts", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Ticket,
    description: "Plans, sibling discounts and proration.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["plans", "discounts", "siblings"],
    href: "/finance/memberships/plans",
  },
  {
    id: "notifications",
    label: "Notifications", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Bell,
    description: "Templates and category defaults.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["email", "push", "sms", "templates"],
  },
  {
    id: "safeguarding",
    label: "Safeguarding", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Shield,
    description: "Ratios, pickup policy and the DSL.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["dsl", "ratio", "pickup", "child protection"],
    href: "/health/pickup",
  },
  {
    id: "documents",
    label: "Documents & consents", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: FileText,
    description: "Required documents and consents per age group.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["consent", "passport", "medical form"],
  },
  {
    id: "locations",
    label: "Locations & facilities", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: MapPin,
    description: "Venues, facilities and capacity.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["venues", "pitches", "pools"],
  },
  {
    id: "calendar",
    label: "Calendar sync", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Clock,
    description: "Calendar feeds for staff and families.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["ical", "google", "outlook"],
  },
  {
    id: "languages",
    label: "Languages", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Book,
    description: "Languages families and staff can use.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["arabic", "english", "rtl"],
  },
  {
    id: "website",
    label: "Website", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: LayoutHeaderCells,
    description: "Public site pages, menus and SEO.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["cms", "site", "pages", "seo"],
  },
  {
    id: "policies",
    label: "Policies", // i18n-ignore: English fallback, catalog key by id
    level: "scope",
    icon: Folder,
    description: "Terms, refund and privacy policies.", // i18n-ignore: English fallback, catalog key by id
    keywords: ["terms", "refund", "privacy"],
  },
];

/** The plan capabilities (spec 042) behind settings items: `(item) => shown`. */
export function useSettingsFlags(): (item: SettingsItem) => boolean {
  const academyBranding = useFlag("academyBranding");
  return (item) => !item.flag || { academyBranding }[item.flag];
}

export const settingsItem = (id: string | undefined) => SETTINGS_ITEMS.find((i) => i.id === id);

/** The URL a settings item opens. */
export const settingsHref = (i: SettingsItem) => i.href ?? `/settings/${i.id}`;
