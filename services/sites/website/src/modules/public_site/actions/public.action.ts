import { withGlobal } from "@academorix/db";
import { type FoundingOffer } from "@academorix/domain";
import { api, type Header, type Query } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import {
  catalogueWire,
  type CatalogueWire,
} from "../../catalogue/functions/catalogue-wire.function";
import { billingCatalogueAt } from "./billing-catalogue.action";
import { catalogueInForce } from "../../catalogue/services/catalogue-resolver.service";
import { limited } from "../services/limit.service";
import { PUBLIC_RULE } from "../services/limit-rule.service";
import { ProviderRow, PromotionRow, StatusChipRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  PROVIDERS,
  PROVIDER_GROUPS,
  productStatus,
  subprocessorOf,
} from "../../providers/functions/provider-catalogue.function";
import {
  placeholderValues,
  promotionCurrencyOf,
  sentenceByCurrency,
  type PriceBooksAt,
  type PromotionCurrency,
} from "../../promotions/functions/placeholders.function";
import {
  foundingLive,
  signupInviteOnlyOrOpen,
} from "../../promotions/functions/public-values.function";
import {
  asLocale,
  linksToPath,
  normalizePath,
  pickForPath,
  type Locale,
  type RankedPromotion,
} from "../../promotions/functions/promotion-rule.function";

/*
 * The public endpoints the marketing site reads. No sign-in, no personal data, no operator id in
 * any answer, cacheable for 60 s (`Cache-Control: public, max-age=60`), and limited per visitor
 * (a salted hash of the address, `platform/service-kit/rate-limit.ts`; the Worker's forwarded address counts only
 * with our edge proof, like every public endpoint). The answer for a page is the same for everyone.
 */

const CACHE = "public, max-age=60";

// --- promotions ----------------------------------------------------------------------------------

export interface PublicPromotion {
  key: string;
  kind: string;
  priority: number;
  /** The locale the words are in (English where the asked one has none). */
  locale: Locale;
  tag: string;
  text: string;
  linkLabel: string;
  href: string;
  dismissLabel: string;
  ariaLabel: string;
  endsAt: string | null;
  /** Changes when the promotion is revised: a visitor who dismissed an earlier one sees the new one. */
  dismissKey: string;
  /**
   * The sentence in each currency the site prices in (ACA-2488), placeholders filled like `text`:
   * the landing draws the visitor's currency from ONE read. A currency whose sentence cannot be
   * written (a placeholder with no value there) is absent.
   */
  textByCurrency: PromotionTextByCurrency;
}

/** A promotion's sentence per currency; `text` is the one in the asked currency. */
export interface PromotionTextByCurrency {
  AED?: string;
  SAR?: string;
  USD?: string;
  QAR?: string;
  KWD?: string;
  BHD?: string;
  OMR?: string;
}

export interface PublicPromotions {
  path: string;
  locale: Locale;
  generatedAt: string;
  promotions: PublicPromotion[];
  /** `public, max-age=60`. */
  cacheControl: Header<"Cache-Control">;
}

/** Pure-ish builder, exported for the tests: what shows on `path` at `now`. */
export async function promotionsFor(
  path: string,
  locale: Locale,
  currency: PromotionCurrency,
  now: Date,
): Promise<PublicPromotion[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.find(PromotionRow, { state: "approved" }),
  );
  const byId = new Map(rows.map((r) => [r.id as string, r]));
  const shown = pickForPath(
    rows
      // A bar never shows on the page its own link leads to (the founding bar on /founding).
      .filter((r) => !(r.kind === "announcement_bar" && linksToPath(r.linkHref, path)))
      .map((r): RankedPromotion => ({
        id: r.id as string,
        key: r.key,
        kind: r.kind,
        state: r.state,
        priority: r.priority,
        startsAt: r.startsAt ?? null,
        endsAt: r.endsAt ?? null,
        supersededAt: r.supersededAt ?? null,
        targets: r.targets,
      })),
    path,
    now,
  );
  if (shown.length === 0) return [];
  // AED, SAR and USD from the catalogue in force; QAR, KWD, BHD and OMR from the price books
  // billing charges from (the same stored versions laid over the code's), read at the same instant.
  const [{ book }, { versions }] = await Promise.all([
    catalogueInForce(now),
    billingCatalogueAt(now),
  ]);
  const books: PriceBooksAt = { versions, at: now };
  const lives = new Map<string, Awaited<ReturnType<typeof foundingLive>>>();
  const out: PublicPromotion[] = [];
  for (const s of shown) {
    const r = byId.get(s.id)!;
    const useLocale: Locale = r.copy[locale]?.text ? locale : "en";
    const c = r.copy[useLocale];
    if (!c?.text) continue;
    // ACA-2135: the founding offer's terms in force (Ops settings) fill every placeholder; places
    // left only for a promotion that shows them.
    if (!lives.has(r.offerKey)) lives.set(r.offerKey, await foundingLive(r.offerKey));
    const live = lives.get(r.offerKey) ?? null;
    const left = r.liveSource === "founding_places_left" ? (live?.left ?? null) : null;
    const textByCurrency = sentenceByCurrency(c.text, (inCurrency) =>
      placeholderValues(book, r.offerKey, useLocale, inCurrency, left, live?.terms ?? null, books),
    );
    const text = textByCurrency[currency];
    if (!text) continue;
    const end =
      s.endsAt && (!s.supersededAt || s.endsAt < s.supersededAt)
        ? s.endsAt
        : (s.supersededAt ?? s.endsAt);
    out.push({
      key: r.key,
      kind: r.kind,
      priority: r.priority,
      locale: useLocale,
      tag: c.tag ?? "",
      text,
      linkLabel: c.linkLabel ?? "",
      href: r.linkHref,
      dismissLabel: c.dismissLabel ?? "",
      ariaLabel: c.ariaLabel ?? "",
      endsAt: end ? end.toISOString() : null,
      dismissKey: `${r.key}:${r.revision}`,
      textByCurrency,
    });
  }
  return out;
}

/*
 * Words per language: an editor writes promotion copy in en, ar and ru. The site has fifteen languages
 * (`locales.ts`): `locale` may be any of their ids (or anything else) and never fails; a language with no
 * words of its own for a promotion reads the English ones (`locale` in each promotion says which).
 */
export const publicWebsitePromotions = api(
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/website/public/promotions" },
  async (req: {
    /** The page path, e.g. /pricing (a leading language prefix such as /en /ar /hi /ru, a query and a hash are ignored). */
    path: Query<string>;
    locale?: Query<string>;
    /** AED (default), SAR, USD, QAR, KWD, BHD or OMR: the currency `text`'s prices are written in. */
    currency?: Query<string>;
  }): Promise<PublicPromotions> =>
    guard(async () => {
      await limited(PUBLIC_RULE);
      const path = normalizePath(req.path ?? "");
      if (!path)
        throw coded.invalidArgument(
          "website_path_invalid",
          "path must be a page path such as /pricing",
        );
      const locale = asLocale(req.locale);
      const now = new Date();
      return {
        path,
        locale,
        generatedAt: now.toISOString(),
        promotions: await promotionsFor(path, locale, promotionCurrencyOf(req.currency), now),
        cacheControl: CACHE,
      };
    }),
);

// --- catalogue -----------------------------------------------------------------------------------

export interface PublicCatalogue extends CatalogueWire {
  /**
   * ACA-2135: the sign-up policy the landing follows. `inviteOnly` is the Ops-global setting
   * `signup.inviteOnly` in force (off by default): while it is on, every "Start free trial" call to
   * action on the site reads "Book a demo".
   */
  signup: { inviteOnly: boolean };
  /** `public, max-age=60`. */
  cacheControl: Header<"Cache-Control">;
}

export const publicWebsiteCatalogue = api(
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/website/public/catalogue" },
  async (): Promise<PublicCatalogue> =>
    guard(async () => {
      await limited(PUBLIC_RULE);
      const now = new Date();
      const { book, meta } = await catalogueInForce(now);
      const { versions } = await billingCatalogueAt(now);
      // Places left: only a number the founding count returns (tenancy), never a guess; the terms
      // are the Ops-global settings in force (ACA-2135).
      const left: Record<string, number | null> = {};
      const terms: Record<string, FoundingOffer> = {};
      for (const key of Object.keys(book.foundingOffers)) {
        const live = await foundingLive(key);
        left[key] = live?.left ?? null;
        if (live?.terms) terms[key] = live.terms;
      }
      return {
        ...catalogueWire(book, meta, left, now, versions, terms),
        signup: { inviteOnly: await signupInviteOnlyOrOpen() },
        cacheControl: CACHE,
      };
    }),
);

// --- status chips --------------------------------------------------------------------------------

export interface PublicStatus {
  key: string;
  kind: string;
  status: string;
  note: Partial<Record<Locale, string>>;
}

export interface PublicStatuses {
  statuses: PublicStatus[];
  /** `public, max-age=60`. */
  cacheControl: Header<"Cache-Control">;
}

export const publicWebsiteStatuses = api(
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/website/public/status" },
  async (): Promise<PublicStatuses> =>
    guard(async () => {
      await limited(PUBLIC_RULE);
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(StatusChipRow, {}, { orderBy: { key: "asc" } }),
      );
      return {
        statuses: rows.map((r) => ({ key: r.key, kind: r.kind, status: r.status, note: r.notes })),
        cacheControl: CACHE,
      };
    }),
);

// --- providers -----------------------------------------------------------------------------------

export interface PublicProvider {
  key: string;
  name: string;
  /** Display wording per locale (the name where an operator wrote none). */
  wording: Record<Locale, string>;
  /** The product's own status (locked; from the integrations catalogue or the code). */
  status: "live" | "coming";
  subprocessor: boolean;
  processingLocation: string | null;
  purpose: Partial<Record<Locale, string>>;
}

export interface PublicProviderGroup {
  group: string;
  providers: PublicProvider[];
}

export interface PublicProviders {
  groups: PublicProviderGroup[];
  /** `public, max-age=60`. */
  cacheControl: Header<"Cache-Control">;
}

export const publicWebsiteProviders = api(
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/website/public/providers" },
  async (): Promise<PublicProviders> =>
    guard(async () => {
      await limited(PUBLIC_RULE);
      const rows = await withGlobal(await getOrm(), (em) => em.find(ProviderRow, {}));
      const site = new Map(rows.map((r) => [r.key, r]));
      const groups = PROVIDER_GROUPS.map((group) => ({
        group,
        providers: PROVIDERS.filter((d) => d.group === group)
          .map((d) => ({ d, r: site.get(d.key) }))
          .filter(({ r }) => r?.showOnSite)
          .map(({ d, r }) => ({
            key: d.key,
            name: d.name,
            wording: {
              en: r!.wording.en || d.name,
              ar: r!.wording.ar || r!.wording.en || d.name,
              ru: r!.wording.ru || r!.wording.en || d.name,
            },
            status: productStatus(d),
            subprocessor: subprocessorOf(d.key, r!.subprocessor),
            processingLocation: r!.processingLocation ?? null,
            purpose: r!.purpose,
          })),
      })).filter((g) => g.providers.length > 0);
      return { groups, cacheControl: CACHE };
    }),
);
