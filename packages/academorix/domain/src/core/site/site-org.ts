import {
  WORKSPACE_SLUG_MAX,
  WORKSPACE_SLUG_MIN,
  workspaceSlugProblem,
  type WorkspaceSlugProblem,
} from "../platform/signup";
import { SITE_LOCALES, type SiteLocale } from "./site";
import type { PublicSiteDocument } from "./site-v2";

/*
 * The organisation hub page and the map with consent (sites revamp, boards SiteOrgHub and
 * SiteMapConsent; owner rule of 15 Nov: everything ships on day 1).
 *
 * Hub: an organisation's owners and admins can publish one page at `<hub slug>.<sites apex>` that
 * lists its academies with a published website and links to each. It shows names, sports, branch
 * count and towns, the age range and the academy's own address, nothing else (never people,
 * prices or anything an academy has not published). With exactly one listed academy whose site
 * is live the hub address forwards to that site; with none it does not exist (404).
 *
 * Storage and checks live in platform/tenancy (`org_site_hubs`, org-site-hub.ts); the public read
 * rides on marketing's `/sites/resolve` as a v2 document with no pages and an `orgHub` part, so the
 * sites Worker draws it as a generated page (apps/sites/renderer components/site/generated/org.tsx).
 *
 * Map: the static map drawn by the site stays the default (open decision D). An interactive map
 * loads only after the visitor's explicit yes, from a provider on the sub-processor list. No
 * provider is listed today, so `SITE_MAP_PROVIDER` is null and the site never offers one.
 */

// --- the hub: limits and checks --------------------------------------------------------------

export const ORG_HUB_LIMITS = {
  /** Academies one hub can list (the board's grid; an organisation rarely has more). */
  academies: 24,
} as const;

/** Why a hub address can't be used, or null. Same rules as a workspace address, plus taken. */
export type OrgHubSlugProblem = WorkspaceSlugProblem | "taken";

/** The address rules of a hub slug (lowercase, one label): the workspace rules, shared namespace. */
export function orgHubSlugProblem(slug: string): OrgHubSlugProblem | null {
  return workspaceSlugProblem(slug);
}

/** What an owner saves (`PUT /organizations/:id/website-hub`). */
export interface OrgHubSaveInput {
  enabled: boolean;
  /** The hub's address label (`horizon` → `horizon.<sites apex>`). */
  slug: string;
  /** The academies (`ten_…`) the hub lists, in the organisation's order. */
  academyIds: string[];
}

/** One academy of the organisation as the settings panel lists it. */
export interface OrgHubAcademyChoice {
  tenantId: string;
  name: string;
  /** Its public site address (primary host), or null when it has none. */
  host: string | null;
  /** Its website is published (only these can be listed). */
  published: boolean;
  /** Listed on the hub now. */
  listed: boolean;
}

/** How the hub address behaves for the academies it lists that have a live site. */
export type OrgHubMode = "none" | "forward" | "hub";

export const orgHubMode = (liveListed: number): OrgHubMode =>
  liveListed <= 0 ? "none" : liveListed === 1 ? "forward" : "hub";

/** `GET /organizations/:id/website-hub`: the settings panel (board SiteOrgHub, set-up cards). */
export interface OrgHubSettingsWire {
  organization: { id: string; name: string };
  enabled: boolean;
  /** The saved slug, or a suggestion from the organisation's name when never saved. */
  slug: string;
  /** `<slug>.<apex>`, or null when slug hosts are off in this environment. */
  host: string | null;
  apex: string;
  publishedAt: string | null;
  /** Every academy in the caller's reach, by name. */
  academies: OrgHubAcademyChoice[];
  /** What the address does now (from the listed academies with a published site). */
  mode: OrgHubMode;
  /** With one listed academy: the address it forwards to. */
  forwardsTo: string | null;
  /** Owner or admin of the organisation. */
  canEdit: boolean;
}

/**
 * Problems with a save, as message keys (pure; the endpoint maps them to coded errors). `known`
 * is every academy of the organisation the caller reaches, with whether its site is published.
 */
export function orgHubSaveProblems(
  input: OrgHubSaveInput,
  known: readonly { tenantId: string; published: boolean }[],
): string[] {
  const out: string[] = [];
  const slugProblem = orgHubSlugProblem(input.slug);
  if (slugProblem) out.push(`slug_${slugProblem}`);
  if (input.academyIds.length > ORG_HUB_LIMITS.academies) out.push("too_many_academies");
  if (new Set(input.academyIds).size !== input.academyIds.length) out.push("duplicate_academy");
  const byId = new Map(known.map((k) => [k.tenantId, k]));
  for (const id of input.academyIds) {
    const k = byId.get(id);
    if (!k) out.push("unknown_academy");
    else if (!k.published) out.push("academy_not_published");
  }
  if (input.enabled && !known.some((k) => k.published)) out.push("nothing_published");
  return [...new Set(out)];
}

/** A slug suggestion from the organisation's name ("Horizon Sports Group" → "horizon-sports-group"). */
export function suggestOrgHubSlug(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, WORKSPACE_SLUG_MAX)
    .replace(/-+$/g, "");
  const slug = (/^[a-z]/.test(base) ? base : base ? `group-${base}` : "")
    .slice(0, WORKSPACE_SLUG_MAX)
    .replace(/-+$/g, "");
  return slug.length >= WORKSPACE_SLUG_MIN ? slug : "";
}

// --- the hub: what the public site gets --------------------------------------------------------

/** One listed academy with a live site, as the hub page shows it (public, published facts only). */
export interface PublicOrgHubAcademy {
  name: string;
  logoUrl: string | null;
  /** The academy's brand colour (its card's crest), already checked as a hex colour. */
  brandColor: string;
  /** The academy site's primary host (`elitesports.sites.academorix.com`). */
  host: string;
  /** Sport keys from the registry, in the academy's order. */
  sports: string[];
  /** Branches on its published site, or null when it shows none. */
  branches: number | null;
  /** The towns of those branches, deduplicated, in order. */
  cities: string[];
  /** Age range of the programmes its site shows, or null. */
  minAge: number | null;
  maxAge: number | null;
  /** The academy's trial page path on its own site (`/trial`), or null when it has none. */
  trialPath: string | null;
}

/** The hub as `/sites/resolve` carries it, on the v2 document (`OrgHubDocument.orgHub`). */
export interface PublicOrgHub {
  name: string;
  /** Hub address label and its host. */
  slug: string;
  host: string;
  academies: PublicOrgHubAcademy[];
  /** With exactly one listed academy: its site's origin (`https://…`); the hub page forwards. */
  forwardTo: string | null;
  /** The platform's privacy and terms pages (the hub collects nothing of its own). */
  policies: { privacy: string; terms: string };
}

/** A hub's public document: no pages of its own; the hub page is generated at `/`. */
export type OrgHubDocument = PublicSiteDocument & { orgHub: PublicOrgHub };

export const isOrgHubDocument = (doc: PublicSiteDocument): doc is OrgHubDocument => {
  const hub = (doc as { orgHub?: unknown }).orgHub;
  return !!hub && typeof hub === "object" && Array.isArray((hub as PublicOrgHub).academies);
};

/** The hub's languages: every language its academies publish in, English first. */
export function orgHubLocales(perAcademy: readonly (readonly SiteLocale[])[]): SiteLocale[] {
  const seen = new Set(perAcademy.flat());
  const out = SITE_LOCALES.filter((l) => seen.has(l));
  return out.length ? out : ["en"];
}

/** The hub's public document (pure; marketing builds it for `/sites/resolve`). */
export function orgHubDocument(hub: PublicOrgHub, locales: SiteLocale[]): OrgHubDocument {
  const defaultLocale = locales[0] ?? "en";
  return {
    schema: 2,
    defaultLocale,
    locales,
    design: { preset: "bold", mode: "system" },
    announcement: null,
    header: { links: [], button: null },
    footer: { links: [] },
    pages: [],
    seo: { title: { [defaultLocale]: hub.name } },
    orgHub: hub,
  };
}

// --- the map with consent ---------------------------------------------------------------------

/** An approved interactive map provider (on the sub-processor list). */
export interface SiteMapProvider {
  /** Its name as the consent question says it (`Mapbox`). */
  name: string;
  /** The credit line the interactive map carries. */
  credit: string;
}

/**
 * The approved interactive map provider, or null. Null today: no map provider is on the
 * sub-processor list (apps/academorix/landing legal content), so the site keeps the static map only and never
 * offers the interactive one. Setting it needs the listing, its DPA and the sites CSP first.
 */
export const SITE_MAP_PROVIDER: SiteMapProvider | null = null;

/** The visitor's map choice for this visit, from the page address (`?map=`): no cookie, no storage. */
export type SiteMapChoice = "ask" | "live" | "simple";

export function siteMapChoice(raw: string | null | undefined): SiteMapChoice | null {
  return raw === "live" || raw === "simple" || raw === "ask" ? raw : null;
}

/** How long a remembered "every visit" choice holds on the visitor's device (the board's 6 months). */
export const SITE_MAP_CHOICE_DAYS = 182;
