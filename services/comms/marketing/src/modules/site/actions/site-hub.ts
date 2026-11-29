import {
  isSiteV2,
  orgHubDocument,
  orgHubLocales,
  type SITE_LIVE_KINDS,
  type PublicOrgHub,
  type PublicOrgHubAcademy,
  type SiteChoice,
  type SiteDocument,
  type SiteDocumentV2,
  type SiteLocale,
  type SiteSectionV2,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { envConfig } from "../../../../../../lib/env-config";
import { guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";
import type { PublicSiteWire } from "./site";
import { platformExtras } from "./site-words";

/*
 * The organisation hub page, marketing's side (sites revamp, board SiteOrgHub;
 * @academorix/domain site-org.ts; storage and checks in platform/tenancy org-site-hub.ts).
 *
 *   siteHubStates   internal: which academies have a published website (tenancy's settings
 *                   panel lists only those as choosable)
 *   publicHub       `/sites/resolve` asks it when a host is no academy site: the published hub of
 *                   that slug host as a v2 document with no pages and an `orgHub` part (the sites
 *                   Worker draws it at `/`, components/site/generated/org.tsx)
 *
 * Every fact on a card comes from the academy's own PUBLISHED website (the branches, programmes
 * and trials it chose) and its public brand; never a person, a price or a record it did not
 * choose. Each academy is read under its own tenant context; the tenant ids come from tenancy's
 * host lookup, never from the request.
 */

interface LiveDoc {
  published: SiteDocument | SiteDocumentV2 | null;
}

async function publishedOf(tenantId: string): Promise<SiteDocument | SiteDocumentV2 | null> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<LiveDoc[]>(
      `SELECT published FROM site_documents WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    );
    return r?.published ?? null;
  });
}

/**
 * Which of these academies have a published website. Internal: tenancy passes the academies of
 * an organisation the caller reaches (it checked the caller's organisation role first).
 */
export const siteHubStates = api(
  { expose: false, method: "POST", path: "/internal/marketing/site-hub-states" },
  async (req: {
    tenantIds: string[];
  }): Promise<{ states: { tenantId: string; published: boolean }[] }> =>
    guard(async () => {
      const states: { tenantId: string; published: boolean }[] = [];
      for (const tenantId of req.tenantIds.slice(0, 100))
        states.push({ tenantId, published: !!(await publishedOf(tenantId)) });
      return { states };
    }),
);

/** The live sections a visitor sees on a published v2 document, by kind. */
function shownRefs(doc: SiteDocumentV2, kind: (typeof SITE_LIVE_KINDS)[number]): string[] {
  const refs: string[] = [];
  for (const p of doc.pages) {
    if (p.hidden) continue;
    for (const s of p.sections as (SiteSectionV2 & { items?: SiteChoice[] })[]) {
      if (s.hidden || s.kind !== kind || !Array.isArray(s.items)) continue;
      for (const c of s.items) if (c.ref && !refs.includes(c.ref)) refs.push(c.ref);
    }
  }
  return refs;
}

/** Whether the site has a trial page: one the academy wrote, or the generated one (a trials section). */
const hasTrialPage = (doc: SiteDocumentV2): boolean =>
  doc.pages.some(
    (p) =>
      !p.hidden &&
      (p.path === "/trial" || p.sections.some((s) => !s.hidden && s.kind === "trials")),
  );

const HEX = /^#[0-9a-f]{6}$/i;

/** One listed academy's card, or null when its site is not published or has no host. */
async function card(
  tenantId: string,
): Promise<{ card: PublicOrgHubAcademy; locales: SiteLocale[] } | null> {
  const doc = await publishedOf(tenantId);
  if (!doc) return null;
  const { academy } = await tenancy.academyProfile({ tenantId });
  if (!academy) return null;
  const { primary } = await tenancy.academySiteHosts({ tenantId });
  if (!primary) return null;
  const v2 = isSiteV2(doc) ? doc : null;
  const branchRefs = v2 ? shownRefs(v2, "branches") : [];
  const teamRefs = v2 ? shownRefs(v2, "programmes") : [];
  const [facts, teams] = await Promise.all([
    tenancy.orgHubFacts({ tenantId, refs: branchRefs }),
    teamRefs.length ? tenancy.siteTeams({ tenantId, refs: teamRefs }) : { teams: [] },
  ]);
  const mins = teams.teams.flatMap((t) => (t.minAge != null ? [t.minAge] : []));
  const maxes = teams.teams.flatMap((t) => (t.maxAge != null ? [t.maxAge] : []));
  return {
    card: {
      name: academy.name,
      logoUrl: academy.logoUrl,
      brandColor: HEX.test(academy.brandColor) ? academy.brandColor : "#1f7a4d",
      host: primary,
      sports: facts.sports,
      branches: branchRefs.length ? facts.count : null,
      cities: facts.cities,
      minAge: mins.length ? Math.min(...mins) : null,
      maxAge: maxes.length ? Math.max(...maxes) : null,
      trialPath: v2 && hasTrialPage(v2) ? "/trial" : null,
    },
    locales: v2 ? v2.locales : [doc.defaultLocale],
  };
}

/** The platform's policy pages (the hub collects nothing of its own). */
function policies(): PublicOrgHub["policies"] {
  const origin = envConfig().siteUrl.replace(/\/+$/, "");
  return { privacy: `${origin}/legal/privacy`, terms: `${origin}/legal/terms` };
}

/**
 * The published hub of a host as `/sites/resolve` answers it, or null (no hub, switched off, no
 * listed academy with a live site, or a caller that can't draw v2). With one live academy the
 * answer carries `forwardTo` and the page forwards there.
 */
export async function publicHub(host: string, acceptV2: boolean): Promise<PublicSiteWire | null> {
  if (!acceptV2) return null;
  const { hub } = await tenancy.orgHubForHost({ host });
  if (!hub) return null;
  const cards: PublicOrgHubAcademy[] = [];
  const locales: SiteLocale[][] = [];
  for (const id of hub.academyIds) {
    const c = await card(id);
    if (!c) continue;
    cards.push(c.card);
    locales.push(c.locales);
  }
  if (!cards.length) return null;
  const orgHub: PublicOrgHub = {
    name: hub.name,
    slug: hub.slug,
    host: hub.host,
    academies: cards,
    forwardTo: cards.length === 1 ? `https://${cards[0]!.host}` : null,
    policies: policies(),
  };
  const site = orgHubDocument(orgHub, orgHubLocales(locales));
  const first = cards[0]!;
  // The platform's own words: the hub is no academy's page (no override, no trial or VAT claim, no
  // academy policy). A catalogue that can not be read leaves them out and the site uses its last good copy.
  const extras = await platformExtras().catch(() => null);
  return {
    academy: {
      slug: hub.slug,
      name: hub.name,
      logoUrl: null,
      // The hub wears its first academy's colour (the board's hub is drawn in it).
      brandColor: first.brandColor,
      defaultLocale: site.defaultLocale,
      country: null,
      theme: null,
    },
    site,
    renderer: "v2",
    ...(extras ? { words: extras.words, terms: extras.terms, policies: extras.policies } : {}),
    primaryHost: hub.host,
    publishedAt: null,
    moved: false,
  };
}
