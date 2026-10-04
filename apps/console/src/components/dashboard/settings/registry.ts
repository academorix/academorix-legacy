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
  Palette,
  Persons,
  Receipt,
  Shield,
  ShieldCheck,
  Star,
  Ticket,
} from "@gravity-ui/icons";

/*
 * The settings IA (Shopify-admin style). Two blocks:
 *   tenant  — the academy as a whole; owners and admins only (access control hides it)
 *   scope   — the organization or branch picked in the scope block
 * Each item is a route: /settings/<id>.
 */

import { roleMayHave, type AcademorixPermission } from "@academorix/iam";

export type SettingsLevel = "tenant" | "scope";

export interface SettingsItem {
  id: string;
  label: string;
  level: SettingsLevel;
  icon: typeof Gear;
  description: string;
  keywords?: readonly string[];
  /** Only roles holding this permission see the item and its page (Plan and Billing: the owner). */
  requires?: AcademorixPermission;
}

export const SETTINGS_ITEMS: readonly SettingsItem[] = [
  // tenant
  {
    id: "organization",
    label: "Organization",
    level: "tenant",
    icon: Briefcase,
    description: "Account, business entities and academies.",
    keywords: ["account", "entity", "legal", "vat", "company"],
  },
  {
    id: "profile",
    label: "Academy profile",
    level: "tenant",
    icon: House,
    description: "Name, business type and reporting currency.",
    keywords: ["name", "currency"],
  },
  {
    // Spec 043. Branding ships on every plan; INTEGRATION(042): `requires` a plan flag later.
    id: "branding",
    label: "Branding",
    level: "tenant",
    icon: Palette,
    description: "Logo, colours, typeface and corners.",
    keywords: ["logo", "brand", "colour", "color", "theme", "font", "radius", "dark"],
  },
  {
    id: "users",
    label: "Users & access",
    level: "tenant",
    icon: Persons,
    description: "Staff, roles and scoped grants.",
    keywords: ["staff", "roles", "permissions", "grants", "invite"],
  },
  {
    id: "structure",
    label: "Structure",
    level: "tenant",
    icon: Hierarchy,
    description: "Scope levels, their labels and the tree.",
    keywords: ["scope", "levels", "tree", "organizations", "branches"],
  },
  {
    id: "plan",
    label: "Plan",
    level: "tenant",
    icon: Star,
    description: "Your Academorix plan and its limits.",
    keywords: ["subscription", "tier", "limits"],
    requires: "settings.billing.manage",
  },
  {
    id: "billing",
    label: "Billing",
    level: "tenant",
    icon: CreditCard,
    description: "How you pay Academorix: method, invoices.",
    keywords: ["subscription", "invoices", "card"],
    requires: "settings.billing.manage",
  },
  {
    id: "domains",
    label: "Domains & workspace",
    level: "tenant",
    icon: Globe,
    description: "Workspace address and custom domains.",
    keywords: ["subdomain", "domain", "url", "slug"],
  },
  {
    id: "security",
    label: "Security",
    level: "tenant",
    icon: ShieldCheck,
    description: "SSO, passkeys, two-factor policy and sessions.",
    keywords: ["sso", "2fa", "mfa", "passkey", "sessions"],
  },
  {
    id: "audit",
    label: "Audit log",
    level: "tenant",
    icon: ListUl,
    description: "Who changed what, and when.",
    keywords: ["history", "log", "events"],
  },
  {
    id: "privacy",
    label: "Data & privacy",
    level: "tenant",
    icon: Lock,
    description: "Retention, exports and the consents policy.",
    keywords: ["gdpr", "pdpl", "retention", "export", "erasure"],
  },
  {
    id: "integrations",
    label: "Integrations & API",
    level: "tenant",
    icon: Code,
    description: "Connected apps, API keys and webhooks.",
    keywords: ["api", "webhooks", "xero", "keys"],
  },
  // scope
  {
    id: "appearance",
    label: "Appearance & language",
    level: "scope",
    icon: Globe,
    description: "Language and digits, for the academy and for you.",
    keywords: ["language", "digits", "arabic", "numbers", "locale"],
  },
  {
    id: "general",
    label: "General",
    level: "scope",
    icon: Gear,
    description: "Name, contact, address and region.",
    keywords: ["address", "contact", "timezone", "currency", "invoice prefix"],
  },
  {
    id: "sports",
    label: "Sports & programmes",
    level: "scope",
    icon: Flag,
    description: "Which sports run here and their words.",
    keywords: ["terminology", "programmes"],
  },
  {
    id: "seasons",
    label: "Seasons & registration",
    level: "scope",
    icon: Calendar,
    description: "Seasons, windows and age cut-offs.",
    keywords: ["registration", "age", "rollover"],
  },
  {
    id: "payments",
    label: "Payments",
    level: "scope",
    icon: CreditCard,
    description: "Payment methods, payout account, Stripe status.",
    keywords: ["stripe", "payout", "cards"],
  },
  {
    id: "invoicing",
    label: "Invoicing & tax",
    level: "scope",
    icon: Receipt,
    description: "VAT, invoicing entity and e-invoicing (ZATCA).",
    keywords: ["vat", "tax", "zatca", "e-invoicing"],
  },
  {
    id: "memberships",
    label: "Membership plans & discounts",
    level: "scope",
    icon: Ticket,
    description: "Plans, sibling discounts and proration.",
    keywords: ["plans", "discounts", "siblings"],
  },
  {
    id: "notifications",
    label: "Notifications",
    level: "scope",
    icon: Bell,
    description: "Templates and category defaults.",
    keywords: ["email", "push", "sms", "templates"],
  },
  {
    id: "safeguarding",
    label: "Safeguarding",
    level: "scope",
    icon: Shield,
    description: "Ratios, pickup policy and the DSL.",
    keywords: ["dsl", "ratio", "pickup", "child protection"],
  },
  {
    id: "documents",
    label: "Documents & consents",
    level: "scope",
    icon: FileText,
    description: "Required documents and consents per age group.",
    keywords: ["consent", "passport", "medical form"],
  },
  {
    id: "locations",
    label: "Locations & facilities",
    level: "scope",
    icon: MapPin,
    description: "Venues, facilities and capacity.",
    keywords: ["venues", "pitches", "pools"],
  },
  {
    id: "calendar",
    label: "Calendar sync",
    level: "scope",
    icon: Clock,
    description: "Calendar feeds for staff and families.",
    keywords: ["ical", "google", "outlook"],
  },
  {
    id: "languages",
    label: "Languages",
    level: "scope",
    icon: Book,
    description: "Languages families and staff can use.",
    keywords: ["arabic", "english", "rtl"],
  },
  {
    id: "website",
    label: "Website",
    level: "scope",
    icon: LayoutHeaderCells,
    description: "Public site content (Sanity).",
    keywords: ["cms", "sanity", "site"],
  },
  {
    id: "policies",
    label: "Policies",
    level: "scope",
    icon: Folder,
    description: "Terms, refund and privacy policies.",
    keywords: ["terms", "refund", "privacy"],
  },
];

/** Whether a role sees a settings item (Plan and Billing: `settings.billing.manage`, the owner). */
export const settingsItemAllowed = (item: SettingsItem, role: string | null | undefined) =>
  !item.requires || roleMayHave(role, item.requires);

export const settingsItem = (id: string | undefined) => SETTINGS_ITEMS.find((i) => i.id === id);
