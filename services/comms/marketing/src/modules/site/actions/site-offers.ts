import {
  SITE_OFFER_RECENT_DAYS,
  SITE_V2_LIMITS,
  discountAmount,
  isWithin,
  type SiteChoice,
  type SiteDocumentV2,
  type SiteLiveItem,
  type SiteLiveOffer,
  type SiteOfferCamp,
  type SiteOfferScope,
  type SiteText,
} from "@academorix/domain";
import { api } from "encore.dev/api";
import { commerce, tenancy } from "~encore/clients";

import { can } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { inTenant, me } from "../../campaigns/services/shared";
import { tid } from "../../campaigns/services/tenant-sql";

/*
 * Offers on the academy website (sites revamp wave 3g; canvases EditorSectionFees, SiteOffers and
 * EditorAnnouncementBar). A fees section chooses offers (`sibling` or a discount of Finance) and
 * camps; commerce says what each is today (`siteOffers`), marketing turns that into the public
 * terms. The site only shows them: a label the academy typed, a share or an amount, what it
 * applies to and the days it runs. Never a code, a redemption count or a family's price.
 *
 *   liveOffers         the offers and camps of each fees section for `GET /sites/data` (pure
 *                      assembly in `offerItems`; the reads are commerce's and tenancy's). An offer
 *                      that ended within `SITE_OFFER_RECENT_DAYS` stays, `ended`, as "Recently
 *                      ended"; later it drops out by itself
 *   liveOfferKeys      the key of an announcement's offer, only while the offer is on the site
 *   GET /marketing/site/offers   the Choose offers drawer: what finance staff may choose from
 */

type FeesSection = {
  id: string;
  kind: "fees";
  items: SiteChoice[];
  offers?: SiteChoice[];
  camps?: SiteChoice[];
};

/** The fees sections of a document a visitor can see. */
export function shownFeesSections(doc: SiteDocumentV2): FeesSection[] {
  return doc.pages
    .filter((p) => !p.hidden)
    .flatMap((p) =>
      p.sections
        .filter((s) => !s.hidden && s.kind === "fees")
        .map((s) => s as unknown as FeesSection),
    );
}

/** The academy's day (`YYYY-MM-DD`) in its zone (pure). */
export function dayIn(zone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? "00";
  return `${p("year")}-${p("month")}-${p("day")}`;
}

/** Purchases of a course: the groups, as opposed to camps, kits and events. */
const COURSE_TARGETS = ["membership", "session_pack", "payg", "registration", "payment_plan"];

/** What an offer applies to, from the kinds it targets and the paths it is limited to (pure). */
export function scopeOf(targets: readonly string[], scopePaths: readonly string[]): SiteOfferScope {
  if (targets.length > 0 && targets.every((t) => t === "camp")) return "camps";
  if (scopePaths.length > 0) return "programmes";
  if (targets.some((t) => COURSE_TARGETS.includes(t))) return "all";
  return "other";
}

export interface OfferFactsIn {
  ref: string;
  type: "sibling" | "promotion" | "early_bird";
  state: "live" | "upcoming" | "ended";
  siblings?: { secondChildBps: number; thirdPlusBps: number };
  discount?: { kind: "percent" | "fixed"; value: number; currency: string | null };
  startsOn: string | null;
  endsOn: string | null;
  targets: string[];
  scopePaths: string[];
  /**
   * Commerce's word on whether check-out gives the discount at the listed price. Only an explicit
   * `false` lets the site print an "after" price; `true` (a code, a minimum order, a per-payer limit,
   * or a code-less discount check-out never applies) and an absent flag show the terms alone (SI28).
   */
  restricted?: boolean;
}

/**
 * The public offer for one fact (pure; exported for tests). `programmes` are the programmes the
 * site shows, by path and key; `camps` the section's camps, by key and list price.
 */
export function publicOffer(
  f: OfferFactsIn,
  shown: {
    programmes: readonly { key: string; path: string }[];
    camps: readonly { key: string; amountMinor: number; currency: string }[];
  },
): SiteLiveOffer {
  const scope = f.type === "sibling" ? "all" : scopeOf(f.targets, f.scopePaths);
  const covered: SiteOfferCamp[] =
    // Fail closed: a price check-out will not give is never shown, so a missing flag counts as restricted.
    f.discount && f.targets.includes("camp") && f.restricted === false
      ? shown.camps.flatMap((c) =>
          // A fixed amount only comes off a price in its own currency.
          f.discount!.kind === "fixed" && f.discount!.currency !== c.currency
            ? []
            : [
                {
                  key: c.key,
                  listMinor: c.amountMinor,
                  afterMinor:
                    c.amountMinor -
                    discountAmount(
                      { kind: f.discount!.kind, value: f.discount!.value },
                      c.amountMinor,
                    ),
                  currency: c.currency,
                },
              ],
        )
      : [];
  return {
    type: f.type,
    state: f.state,
    ...(f.siblings ? { siblings: f.siblings } : {}),
    ...(f.discount ? { discount: f.discount } : {}),
    startsOn: f.startsOn,
    endsOn: f.endsOn,
    appliesTo: {
      scope,
      programmes:
        scope === "programmes"
          ? shown.programmes
              .filter((p) => f.scopePaths.some((sp) => isWithin(p.path, sp)))
              .map((p) => p.key)
          : [],
      camps: covered,
    },
  };
}

const words = (c: SiteChoice) => ({
  label: c.label as SiteText,
  description: (c.description ?? null) as SiteText | null,
  place: null,
  address: null,
});

/** One fees section's offers and camps as live items, in the academy's order (pure). */
export function offerItems(
  s: FeesSection,
  facts: ReadonlyMap<string, OfferFactsIn>,
  camps: ReadonlyMap<string, { amountMinor: number; currency: string }>,
  paths: ReadonlyMap<string, string>,
  programmeRefs: readonly string[],
  key: (ref: string) => string,
): { offers: SiteLiveItem[]; camps: SiteLiveItem[] } {
  const campItems = (s.camps ?? []).flatMap((c): SiteLiveItem[] => {
    const k = camps.get(c.ref);
    return k
      ? [
          {
            key: key(c.ref),
            ...words(c),
            fee: { amountMinor: k.amountMinor, currency: k.currency, cadence: null },
          },
        ]
      : [];
  });
  const shownCamps = (s.camps ?? []).flatMap((c) => {
    const k = camps.get(c.ref);
    return k ? [{ key: key(c.ref), ...k }] : [];
  });
  const programmes = programmeRefs.flatMap((r) => {
    const path = paths.get(r);
    return path ? [{ key: key(r), path }] : [];
  });
  const offers = (s.offers ?? []).flatMap((c): SiteLiveItem[] => {
    const f = facts.get(c.ref);
    if (!f) return [];
    return [
      { key: key(c.ref), ...words(c), offer: publicOffer(f, { programmes, camps: shownCamps }) },
    ];
  });
  return { offers, camps: campItems };
}

/**
 * The offers and camps of each shown fees section for the live payload, keyed by section id. A
 * failed read leaves the offers out (the plans still show), never the whole payload. Offers past
 * their end, switched off or used up are not in commerce's answer, so they are not here either.
 */
export async function liveOffers(
  tenantId: string,
  sections: readonly FeesSection[],
  programmeRefs: readonly string[],
  zone: string,
  key: (ref: string) => string,
  now: Date = new Date(),
): Promise<Map<string, { offers: SiteLiveItem[]; camps: SiteLiveItem[] }>> {
  const out = new Map<string, { offers: SiteLiveItem[]; camps: SiteLiveItem[] }>();
  const refs = [...new Set(sections.flatMap((s) => (s.offers ?? []).map((c) => c.ref)))];
  const campRefs = [...new Set(sections.flatMap((s) => (s.camps ?? []).map((c) => c.ref)))];
  if (!refs.length && !campRefs.length) return out;
  try {
    const { offers, camps } = await commerce.siteOffers({
      tenantId,
      refs,
      campRefs,
      today: dayIn(zone, now),
      // An offer that ended lately stays as "Recently ended" (board SiteOffers).
      endedWithinDays: SITE_OFFER_RECENT_DAYS,
    });
    const needPaths =
      programmeRefs.length > 0 &&
      offers.some((o) => o.scopePaths.length > 0 && o.type !== "sibling");
    const { teams } = needPaths
      ? await tenancy.siteTeamPaths({ tenantId, refs: [...programmeRefs] })
      : { teams: [] };
    const facts = new Map(offers.map((o) => [o.ref, o as OfferFactsIn]));
    const campMap = new Map(camps.map((c) => [c.ref, c]));
    const paths = new Map(teams.map((t) => [t.ref, t.path]));
    for (const s of sections)
      out.set(s.id, offerItems(s, facts, campMap, paths, programmeRefs, key));
  } catch {
    out.clear();
  }
  return out;
}

/**
 * The announcement's offer, as `publicSiteView` wants it: its ref to the key its live item
 * carries, only while the offer is on the site now (chosen in a shown fees section, running
 * today). An empty map otherwise: the bar's link then opens the fees section alone.
 */
export async function liveOfferKeys(
  tenantId: string,
  doc: SiteDocumentV2,
  zone: string,
  key: (ref: string) => string,
  now: Date = new Date(),
): Promise<Map<string, string>> {
  const ref = doc.announcement?.offerRef;
  if (!ref) return new Map();
  const chosen = shownFeesSections(doc).some((s) => (s.offers ?? []).some((c) => c.ref === ref));
  if (!chosen) return new Map();
  try {
    // The public host lookup keeps the zone back (member payload only), so `zone` there is the
    // fallback: the academy's own day comes from its profile by tenant, as the live data's does.
    const { academy } = await tenancy.academyProfile({ tenantId });
    const { offers } = await commerce.siteOffers({
      tenantId,
      refs: [ref],
      today: dayIn(academy?.timezone ?? zone, now),
    });
    // Running or starting later: the card is on the site. An ended one is not a link target.
    return offers.some((o) => o.ref === ref && o.state !== "ended")
      ? new Map([[ref, key(ref)]])
      : new Map();
  } catch {
    return new Map();
  }
}

// --- the Choose offers drawer ---------------------------------------------------------------------

export interface SiteOfferChoiceView {
  /** `sibling` or `dsc_…`. */
  ref: string;
  type: "sibling" | "promotion" | "early_bird";
  /** The name staff gave it; empty for the sibling rule. */
  name: string;
  /** `live` and `upcoming` can be chosen; `ended` and `off` cannot. */
  status: "live" | "upcoming" | "ended" | "off";
  siblings: { secondChildBps: number; thirdPlusBps: number } | null;
  discount: { kind: "percent" | "fixed"; value: number; currency: string | null } | null;
  startsOn: string | null;
  endsOn: string | null;
  appliesTo: {
    scope: SiteOfferScope;
    /** For `programmes`: the names of the groups it is limited to, as staff know them. */
    names: string[];
  };
}

export interface SiteCampChoiceView {
  /** `prd_…` */
  ref: string;
  name: string;
  amountMinor: number;
  currency: string;
}

export interface SiteOfferChoicesWire {
  /** False for staff who may not change offers (the drawer is closed; the panel says why). */
  allowed: boolean;
  /** How many offers and camps one fees section can show. */
  limits: { offers: number; camps: number };
  offers: SiteOfferChoiceView[];
  camps: SiteCampChoiceView[];
}

/** The offer and camp refs named by a draft's fees sections (pure; exported for the test). */
export function chosenFees(draft: unknown): { refs: string[]; campRefs: string[] } {
  const refs = new Set<string>();
  const campRefs = new Set<string>();
  const pages = (draft as { pages?: { sections?: unknown[] }[] } | null | undefined)?.pages;
  for (const p of Array.isArray(pages) ? pages : [])
    for (const s of Array.isArray(p?.sections) ? p.sections : []) {
      const sec = s as { offers?: { ref?: unknown }[]; camps?: { ref?: unknown }[] };
      for (const o of Array.isArray(sec.offers) ? sec.offers : [])
        if (typeof o?.ref === "string") refs.add(o.ref);
      for (const c of Array.isArray(sec.camps) ? sec.camps : [])
        if (typeof c?.ref === "string") campRefs.add(c.ref);
    }
  return { refs: [...refs], campRefs: [...campRefs] };
}

/**
 * `GET /marketing/site/offers` — what the Choose offers drawer lists (canvas EditorSectionFees): the
 * sibling rule, promotions and early-bird offers of Finance, ended ones marked, and the camps an
 * offer can name. Only staff who may change fees (`discounts.manage` / `finance.manage`, asked of
 * commerce) get `allowed: true` and the names they gave the discounts; every other editor gets
 * `allowed: false` and the offers' public terms read-only (never a staff name), for "Only finance
 * staff can change offers".
 */
export const siteOfferChoices = api(
  { expose: true, auth: true, method: "GET", path: "/marketing/site/offers" },
  async (): Promise<SiteOfferChoicesWire> =>
    guard(async () => {
      const a = me();
      // The same permission as editing the site; commerce decides who may choose fees.
      if (!can(a, "site.content.edit", null))
        return { allowed: false, limits: LIMITS, offers: [], camps: [] };
      const zone =
        (await tenancy.academyProfile({ tenantId: a.tenantID })).academy?.timezone ?? "UTC";
      // The offers and camps the saved site already names: staff who may not change offers see the
      // terms of those only (commerce ignores the lists for finance staff).
      const chosen = await inTenant(a, async (em) => {
        const [row] = await em.execute<{ draft: unknown }[]>(
          `SELECT draft FROM site_documents WHERE tenant_id = ?::uuid`,
          [tid(em)],
        );
        return chosenFees(row?.draft);
      });
      const r = await commerce.siteOfferChoices({ today: dayIn(zone), ...chosen });
      // Staff who may not change offers still see the terms (read-only): no staff name, no group names.
      const names = r.allowed
        ? await scopeNames(r.offers.flatMap((o) => o.scopePaths))
        : new Map<string, string>();
      return {
        allowed: r.allowed,
        limits: LIMITS,
        offers: r.offers.map((o) => ({
          ref: o.ref,
          type: o.type,
          name: o.name,
          status: o.status,
          siblings: o.siblings ?? null,
          discount: o.discount ?? null,
          startsOn: o.startsOn,
          endsOn: o.endsOn,
          appliesTo: {
            scope: o.type === "sibling" ? "all" : scopeOf(o.targets, o.scopePaths),
            names: o.scopePaths.flatMap((p) => names.get(p) ?? []),
          },
        })),
        camps: r.camps.map((c) => ({
          ref: c.ref,
          name: c.name,
          amountMinor: c.amountMinor,
          currency: c.currency,
        })),
      };
    }),
);

const LIMITS = { offers: SITE_V2_LIMITS.offers, camps: SITE_V2_LIMITS.camps };

/** The staff-facing names of the scope paths an offer is limited to (a node that is gone: no name). */
async function scopeNames(paths: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  await Promise.all(
    [...new Set(paths)].slice(0, 30).map(async (path) => {
      try {
        out.set(path, (await tenancy.resolveScopePath({ path })).name);
      } catch {
        // archived or not visible to this caller: no name
      }
    }),
  );
  return out;
}
