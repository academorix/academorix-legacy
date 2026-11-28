/**
 * The integrations directory as the product's code lists it: one entry per provider card on
 * `/integrations` and one detail page per entry at `/integrations/<slug>`.
 *
 * Source of truth is the product's own catalogue, `INTEGRATIONS` in `@academorix/domain`
 * (backlog 12.8: what an academy can connect, its category and whether it is `soon`), which the
 * console's Settings → Connectors reads too. That catalogue lists connectors by capability
 * ("calendar", "accounting", "webhooks"); the website names the providers behind each one, so an
 * entry here points at its catalogue id and only adds the provider's name, its card category and
 * its mark. Providers outside that catalogue are named with where they are (`code`): UAE PASS
 * sign-in and the Meta and TikTok ads connections of the marketing service, and the support desks
 * an academy may connect later (Zendesk, Freshdesk, Tawk.to: Coming, PAGE-TYPES 5).
 *
 * Status is the catalogue's (`soon` → Coming); a connection of an add-on the price book does not
 * sell yet (the Ads connector's Meta and TikTok, CTO 28 Nov) is Coming whatever else says. Where the
 * product check of 15 Nov (PAGE-TYPES.md section 5, CONTENT-MAP.md) differs from the catalogue's
 * flag, `checked` records the checked state and why; remove it once the catalogue carries the same
 * state.
 *
 * No words live here: names are product names (never translated). Every sentence is content in
 * the page documents (`docs/land/integrations.ts`). Plain data with no app imports, so the
 * documents and the routes can both read it.
 */
import { ADD_ONS, type AddOnId } from "../../../../lib/marketing/plan-facts";
import { INTEGRATIONS, type IntegrationId } from "@academorix/domain";

import { PROVIDER_MARKS, type ProviderMark } from "./marks";

/** The directory's categories, in the order the page lists them. */
export const INTEGRATION_CATEGORIES = [
  "payments",
  "messaging",
  "accounting",
  "calendar",
  "wearables",
  "ads",
  "signin",
  "support",
  "automation",
] as const;
export type IntegrationCategory = (typeof INTEGRATION_CATEGORIES)[number];

export type IntegrationStatus = "live" | "coming";

/** What connecting costs, read with the price book by the documents. */
export type IntegrationPrice =
  /** Free to connect on every plan; the provider bills for its own service. */
  | { kind: "free" }
  /** Part of every plan, nothing to connect. */
  | { kind: "included" }
  /** An add-on of the price book (its plans and prices are read from `ADD_ONS`). */
  | { kind: "addOn"; addOn: AddOnId };

type Source =
  | { kind: "catalogue"; id: IntegrationId }
  | { kind: "code"; status: IntegrationStatus; where: string };

interface EntryDef {
  slug: string;
  /** The provider's product name (never translated). */
  name: string;
  category: IntegrationCategory;
  source: Source;
  price: IntegrationPrice;
  /** The academy connects its own account at the provider. */
  ownAccount: boolean;
  /** The 15 Nov product check, where it differs from the catalogue's `soon` flag. */
  checked?: { status: IntegrationStatus; why: string };
}

const DEFS: readonly EntryDef[] = [
  {
    slug: "stripe",
    name: "Stripe",
    category: "payments",
    source: { kind: "catalogue", id: "stripe" },
    price: { kind: "free" },
    ownAccount: true,
  },
  {
    slug: "unifonic",
    name: "Unifonic",
    category: "messaging",
    source: { kind: "catalogue", id: "unifonic" },
    price: { kind: "free" },
    ownAccount: true,
  },
  {
    slug: "twilio",
    name: "Twilio",
    category: "messaging",
    source: { kind: "catalogue", id: "twilio" },
    price: { kind: "free" },
    ownAccount: true,
  },
  {
    slug: "whatsapp",
    name: "WhatsApp",
    category: "messaging",
    source: { kind: "catalogue", id: "whatsapp" },
    price: { kind: "free" },
    // Owner, 2026-11-16: WhatsApp is Coming. The catalogue's `soon` flag says the same.
    ownAccount: true,
  },
  {
    slug: "resend",
    name: "Resend",
    category: "messaging",
    source: { kind: "catalogue", id: "resend" },
    price: { kind: "included" },
    ownAccount: false,
    // Owner, 2026-11-16: Resend is OUR email provider (listed as a subprocessor, shown as ours, Live)
    // while "connect your own Resend" stays Coming. The catalogue's `soon` flag is the second one.
    checked: {
      status: "live",
      why: "every Academorix email is sent through Resend today; connecting the academy's own Resend account is what is still `soon`",
    },
  },
  {
    slug: "quickbooks",
    name: "QuickBooks",
    category: "accounting",
    source: { kind: "catalogue", id: "accounting" },
    price: { kind: "free" },
    ownAccount: true,
  },
  {
    slug: "xero",
    name: "Xero",
    category: "accounting",
    source: { kind: "catalogue", id: "accounting" },
    price: { kind: "free" },
    ownAccount: true,
  },
  {
    slug: "odoo",
    name: "Odoo",
    category: "accounting",
    source: { kind: "catalogue", id: "accounting" },
    price: { kind: "free" },
    ownAccount: true,
  },
  {
    slug: "google-calendar",
    name: "Google Calendar",
    category: "calendar",
    source: { kind: "catalogue", id: "calendar" },
    price: { kind: "free" },
    // Owner, 2026-11-16: Google Calendar is Live. The catalogue agrees (not `soon`).
    ownAccount: true,
  },
  {
    slug: "footbar",
    name: "Footbar",
    category: "wearables",
    source: { kind: "catalogue", id: "footbar" },
    price: { kind: "addOn", addOn: "wearables" },
    ownAccount: true,
  },
  // Checked against production 28 Nov (landing round 5, CTO ruling 3): Coming is right. An academy
  // cannot connect its own Meta account: no connector exists in the product's code and `INTEGRATIONS`
  // has no Meta entry. What production does run is Academorix's OWN sign-up conversions to Meta
  // (services/comms/marketing/ad-conversions.ts, `MetaConversionsApiToken` set in production), which
  // is the company's marketing, not an academy's integration. The Ads connector add-on is on sale
  // (`launchState: "live"`, owner 16 Nov) with nothing to connect yet: reported, not shown as Live.
  {
    slug: "meta",
    name: "Meta",
    category: "ads",
    source: {
      kind: "code",
      status: "coming",
      where:
        "no academy Meta connector in code (ad-conversions.ts sends Academorix's own sign-ups only)",
    },
    // A connection of the Ads connector add-on (off sale until it connects something, CTO 28 Nov):
    // never "Free · every plan"; the documents read its launch state from the price book.
    price: { kind: "addOn", addOn: "ads_connector" },
    ownAccount: true,
  },
  {
    slug: "tiktok",
    name: "TikTok",
    category: "ads",
    source: {
      kind: "code",
      status: "coming",
      where: "services/comms/marketing (the ads app is not built)",
    },
    price: { kind: "addOn", addOn: "ads_connector" },
    ownAccount: true,
  },
  {
    slug: "uae-pass",
    name: "UAE PASS",
    category: "signin",
    source: {
      kind: "code",
      status: "live",
      where: "services/platform/identity (ADR 0011, `verifiedIdentity`)",
    },
    price: { kind: "included" },
    ownAccount: false,
  },
  // Support desks an academy may connect later through Apps (PAGE-TYPES section 5, owner 15 Nov;
  // Intercom is out, owner 15 and 16 Nov): always Coming, never Live, and never a provider or
  // processor of Academorix's own. No connector exists in the product's code yet.
  {
    slug: "zendesk",
    name: "Zendesk",
    category: "support",
    source: { kind: "code", status: "coming", where: "not built: an academy's own support desk" },
    price: { kind: "free" },
    ownAccount: true,
  },
  {
    slug: "freshdesk",
    name: "Freshdesk",
    category: "support",
    source: { kind: "code", status: "coming", where: "not built: an academy's own support desk" },
    price: { kind: "free" },
    ownAccount: true,
  },
  {
    slug: "tawk-to",
    name: "Tawk.to",
    category: "support",
    source: { kind: "code", status: "coming", where: "not built: an academy's own support desk" },
    price: { kind: "free" },
    ownAccount: true,
  },
  {
    slug: "zapier",
    name: "Zapier",
    category: "automation",
    source: { kind: "catalogue", id: "webhooks" },
    price: { kind: "free" },
    ownAccount: true,
  },
  {
    slug: "webhooks-api",
    name: "Webhooks and API",
    category: "automation",
    source: { kind: "catalogue", id: "webhooks" },
    price: { kind: "addOn", addOn: "developer_api" },
    ownAccount: false,
  },
];

/** One provider of the directory, as the cards and the detail pages show it. */
export interface IntegrationEntry {
  slug: string;
  name: string;
  category: IntegrationCategory;
  status: IntegrationStatus;
  price: IntegrationPrice;
  ownAccount: boolean;
  /** The catalogue id it belongs to (absent for a provider named elsewhere in the code). */
  catalogueId?: IntegrationId;
  /** The provider's mark, or `null` for a name tile. */
  mark: ProviderMark | null;
}

function statusOf(def: EntryDef): IntegrationStatus {
  if (def.price.kind === "addOn" && ADD_ONS[def.price.addOn].launchState !== "live")
    return "coming";
  if (def.checked) return def.checked.status;
  if (def.source.kind === "code") return def.source.status;
  const id = def.source.id;
  const item = INTEGRATIONS.find((i) => i.id === id);
  return item && !item.soon ? "live" : "coming";
}

/** Every provider, in the directory's order (category by category, as the page lists them). */
export const INTEGRATION_DIRECTORY: readonly IntegrationEntry[] = INTEGRATION_CATEGORIES.flatMap(
  (category) =>
    DEFS.filter((d) => d.category === category).map((d): IntegrationEntry => ({
      slug: d.slug,
      name: d.name,
      category: d.category,
      status: statusOf(d),
      price: d.price,
      ownAccount: d.ownAccount,
      ...(d.source.kind === "catalogue" ? { catalogueId: d.source.id } : {}),
      mark: PROVIDER_MARKS[d.slug] ?? null,
    })),
);

export const integrationBySlug = (slug: string): IntegrationEntry | undefined =>
  INTEGRATION_DIRECTORY.find((e) => e.slug === slug);

export const integrationsIn = (category: IntegrationCategory): IntegrationEntry[] =>
  INTEGRATION_DIRECTORY.filter((e) => e.category === category);

export const countByStatus = (status: IntegrationStatus): number =>
  INTEGRATION_DIRECTORY.filter((e) => e.status === status).length;

/**
 * The previous and next provider of the same category (wrapping inside it); a category of one
 * steps to its neighbours in the whole directory.
 */
export function integrationNeighbours(slug: string): {
  prev: IntegrationEntry;
  next: IntegrationEntry;
} | null {
  const entry = integrationBySlug(slug);
  if (!entry) return null;
  const same = integrationsIn(entry.category);
  const list = same.length > 2 ? same : INTEGRATION_DIRECTORY;
  const i = list.findIndex((e) => e.slug === slug);
  const at = (n: number) => list[(n + list.length) % list.length]!;
  return { prev: at(i - 1), next: at(i + 1) };
}

/**
 * Three providers to suggest beside one: the rest of its category first, then live providers
 * of the payments category, then the directory's order.
 */
export function integrationsAlike(slug: string, count = 3): IntegrationEntry[] {
  const entry = integrationBySlug(slug);
  if (!entry) return [];
  const others = INTEGRATION_DIRECTORY.filter((e) => e.slug !== slug);
  const ranked = [
    ...others.filter((e) => e.category === "payments" && e.status === "live"),
    ...others.filter((e) => e.category === entry.category),
    ...others,
  ];
  const seen = new Set<string>();
  const out: IntegrationEntry[] = [];
  for (const e of ranked) {
    if (seen.has(e.slug)) continue;
    seen.add(e.slug);
    out.push(e);
    if (out.length === count) break;
  }
  return out;
}

/** Slug of the `page` document served at `/integrations/<slug>`. */
export const INTEGRATION_DOC_PREFIX = "integration-";
