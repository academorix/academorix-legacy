/**
 * `appsLanding` — the landing's Apps page at /product/apps (ACA-2608; boards AppsStoreLanding,
 * AppsStoreLandingDark and AppsStoreLandingPhone P1-P2; apps/academorix/docs/src/internal/standards/ui.md "Landing Apps page"): a
 * short overview that sends people to the store.
 *
 *   the intro      eyebrow, the page's one h1, the lede, Book a demo (the page's lime action) and Open
 *                  the Apps store (secondary, external), two notes; at the end the app shelf: tiles with
 *                  their fact on the shelf's plan and a switch drawn on or off, then the switched-on
 *                  apps' amounts and their total;
 *   the cards      "How Apps works": search, price by plan and the request, each with a fragment built
 *                  on the catalogue;
 *   the strip      the Live connections with an approved mark, and "All <n> connections";
 *   the band       the lime slab with the store's counts and the ink Open the Apps store.
 *
 * Every fact comes from the catalogue when the page renders (`src/functions/apps-store/landing.function.ts`), for the
 * environment the page is served in (`storeEnv`; an app its pilot switch holds back there is Coming):
 * the apps and their status (`storePageApps` with the Ops record, read through the store kit's
 * `factSource`: the one source the landing's Coming badges use), each amount and the total (the price table's integer minor units for the price book's keys,
 * summed in one currency, printed by the landing's one money function), the search results (the
 * store's own search), the partners and the counts. A Coming app never shows a price and is never
 * drawn switched on. The apps' names, the status words, the plan names, the price lines and the
 * strip's words are the store home's (`appsStoreHome`), read through the store's kit, so the page and
 * the store say the same thing about the same app.
 *
 * The store's switch: every link to the store is drawn only where the store serves (`landingStore`:
 * production while `APPS_STORE_IN_PRODUCTION` is off draws none, and leaves the band out), so the page
 * never links to an address that answers 404.
 *
 * Motion (checklist C1): the shelf's tiles and the cards rise into place on entry (`Stagger`) and the
 * amounts roll (`Roll`), once per page view; reduced motion shows everything settled.
 */
import { Clock, Magnifier, Persons, Tag } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import { DEFAULT_LOCALE, type Locale } from "@/src/functions/i18n/locale.function";
import {
  getPage,
  type AppsLandingSection,
  type AppsStoreHomeSection,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";
import { PHOTOS, type PhotoMeta } from "@/src/functions/marketing/photos.function";
import { priceTable } from "@/src/constants/marketing/prices/book.constant";
import { defaultCurrencyFor } from "@/src/constants/marketing/prices/currency.constant";
import type { PriceContext } from "@/src/constants/marketing/prices/resolve.constant";
import {
  priceLineText,
  storeEnv,
  storeShelves,
} from "@/src/constants/marketing/content/apps-store.constant";
import type { PlanRow } from "@/src/functions/apps-store/app-page.function";
import { storePageApps } from "@/src/functions/apps-store/catalogue.function";
import {
  storeTagline,
  type StoreAppEntry,
} from "@/src/functions/apps-store/catalogue-model.function";
import { storeListedApps } from "@/src/functions/apps-store/category.function";
import {
  landingCounts,
  landingPartners,
  landingPlanRows,
  landingSearch,
  landingShelf,
  landingStore,
  requestPrice,
  shelfAmount,
  shelfTotal,
  type ShelfTile,
} from "@/src/functions/apps-store/landing.function";
import type { StoreSearchIndex } from "@/src/functions/apps-store/search.function";
import { INTEGRATION_DIRECTORY } from "@/src/components/land/sections/integrations/catalogue";
import { getCatalogue } from "@/src/constants/website/catalogue.constant";
import { getStatusMap } from "@/src/functions/website/status.function";

import { Eyebrow, More, Section, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Roll, Stagger } from "../../kit/motion";
import { hasPhoto, Photo } from "../../kit/photo";
import { makeStoreKit, type StoreKit } from "./kit";

/** The shelf's tiles are drawn at 48 px (apps/academorix/docs/src/internal/standards/ui.md "App icon tile", sizes). */
const SHELF_TILE = 48;

/** A named adult of the photo library: the library names the person only on an adult's portrait. */
function namedAdult(id: string): boolean {
  if (!hasPhoto(id)) return false;
  const meta: PhotoMeta = PHOTOS[id];
  return meta.person !== undefined;
}

const isStoreHome = (s: { _type: string }): s is AppsStoreHomeSection =>
  s._type === "appsStoreHome";

export async function AppsLanding({
  section,
  locale,
}: {
  section: AppsLandingSection;
  locale: Locale;
}) {
  const [record, { catalogue }, storeDoc] = await Promise.all([
    getStatusMap(),
    getCatalogue(),
    getPage("page", "apps-store", locale),
  ]);
  const store = storeDoc?.sections.find(isStoreHome) ?? null;
  // The environment the page is served in, read as the store reads it: an app its pilot switch holds
  // back there is Coming (never drawn on, never priced, never in the strip).
  const env = storeEnv({
    ACADEMORIX_APP_ENV: process.env.ACADEMORIX_APP_ENV,
    NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
  });
  const ctx: PriceContext = { currency: defaultCurrencyFor(locale), table: priceTable(catalogue) };
  const apps = storePageApps(record);
  const kit = store ? makeStoreKit({ section: store, apps, env, ctx, locale }) : null;
  // The search card asks the store's own index: the shelves' apps, then every app the store lists.
  const index = kit
    ? kit.search(
        storeShelves(record, { env }),
        storeListedApps(apps, env).map((a) => a.entry),
      ).index
    : null;
  const { href: storeHref, host } = landingStore(locale, DEFAULT_LOCALE, {
    appEnv: process.env.NEXT_PUBLIC_APP_ENV,
    storeUrl: process.env.NEXT_PUBLIC_APPS_STORE_URL,
  });

  const anchor = section.anchor ?? section._key;
  const hero = section.hero;
  const cards = section.cards;
  const band = section.band;
  const counts = landingCounts(apps, env);

  return (
    <>
      <Section
        ownHead
        head={false}
        id={anchor}
        section={{ _key: section._key, anchor, title: hero.title }}
      >
        <div className="al-hero">
          <div className="al-hero-words">
            <Eyebrow>{hero.eyebrow}</Eyebrow>
            <Title as="h1" id={`${anchor}-heading`} mark={hero.titleMark} size="hero">
              {hero.title}
            </Title>
            <p className="ld-lead text-muted">{hero.lede}</p>
            <Actions>
              <Cta href={hero.demo.href} size="lg" track="cta.apps.demo" variant="primary">
                {hero.demo.label}
              </Cta>
              {storeHref ? (
                <Cta
                  href={storeHref}
                  size="lg"
                  track="cta.apps.store"
                  variant="secondary"
                  volt={false}
                >
                  {hero.store}
                </Cta>
              ) : null}
            </Actions>
            <ul className="al-notes">
              <li>
                <Tag aria-hidden="true" />
                {hero.notes.price}
              </li>
              <li>
                <Persons aria-hidden="true" />
                {hero.notes.ask}
              </li>
            </ul>
          </div>
          {kit ? <Shelf ctx={ctx} entries={apps} kit={kit} section={section} /> : null}
        </div>
      </Section>

      <Section
        section={{ _key: "how", anchor: cards.anchor, title: cards.title, lede: cards.lede }}
        tight
      >
        <Stagger as="ul" className="al-cards">
          <li>
            <LandingCard
              body={cards.search.body}
              stage={
                kit && store && index ? (
                  <SearchFragment
                    entries={apps}
                    index={index}
                    kit={kit}
                    locale={locale}
                    section={section}
                    store={store}
                  />
                ) : null
              }
              title={cards.search.title}
            />
          </li>
          <li>
            <LandingCard
              body={cards.price.body}
              stage={
                kit && store ? (
                  <PriceFragment
                    ctx={ctx}
                    entries={apps}
                    kit={kit}
                    section={section}
                    store={store}
                  />
                ) : null
              }
              title={cards.price.title}
            />
          </li>
          <li>
            <LandingCard
              body={cards.request.body}
              stage={
                kit && store ? (
                  <RequestFragment
                    ctx={ctx}
                    entries={apps}
                    kit={kit}
                    locale={locale}
                    section={section}
                    store={store}
                  />
                ) : null
              }
              title={cards.request.title}
            />
          </li>
        </Stagger>
      </Section>

      {kit && store ? <WorksStrip entries={apps} kit={kit} store={store} /> : null}

      {storeHref ? (
        <Section head={false} kind="lk-cta" label={band.title} section={{ _key: "store" }}>
          <div className="as-request">
            <div className="flex flex-col gap-4">
              <Eyebrow>{band.eyebrow}</Eyebrow>
              <Title as="h2" size="display">
                {band.title}
              </Title>
              <p className="ld-lead">
                {fill(band.body, { apps: counts.apps, categories: counts.categories })}
              </p>
            </div>
            <div className="as-request-act">
              <Cta block href={storeHref} size="lg" track="cta.apps.store.band" variant="primary">
                {band.action}
              </Cta>
              {host ? <p className="as-request-fine al-band-host">{host}</p> : null}
            </div>
          </div>
        </Section>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------------------- the shelf */

/**
 * The app shelf (a picture of the console: hidden from assistive technology but for its one
 * sentence): each tile with its fact on the shelf's plan and a switch, then the switched-on apps'
 * amounts and their total, all from the price table in one currency.
 */
function Shelf({
  section,
  entries,
  kit,
  ctx,
}: {
  section: AppsLandingSection;
  entries: readonly StoreAppEntry[];
  kit: StoreKit;
  ctx: PriceContext;
}) {
  const shelf = section.shelf;
  const tiles = landingShelf(shelf.apps, entries, kit.factSource, shelf.plan);
  if (tiles.length === 0) return null;
  const total = shelfTotal(tiles, ctx);
  const plan = kit.planName(shelf.plan);
  const nameOf = (id: string) => {
    const tile = tiles.find((t) => t.entry.id === id);
    return tile ? kit.appName(tile.entry) : id;
  };
  const totalText = total ? shelfAmount(total.minor, total.currency) : "";
  const label = total
    ? fill(shelf.label, {
        count: tiles.length,
        names: total.lines.map((l) => nameOf(l.id)).join(", "),
        total: totalText,
        plan,
      })
    : fill(shelf.labelNone, { count: tiles.length });

  return (
    <div aria-label={label} className="al-shelf" role="img">
      <div aria-hidden="true" className="al-shelf-in">
        <Stagger as="ul" className="al-shelf-grid">
          {tiles.map((t) => (
            <li className={cn("al-tile", t.on && "is-on")} key={t.entry.id}>
              <ShelfTileView kit={kit} tile={t} />
            </li>
          ))}
        </Stagger>
        {total ? (
          <div className="al-sum">
            {total.lines.map((l) => (
              <p className="al-sum-row" key={l.id}>
                <span>{nameOf(l.id)}</span>
                <span className="al-sum-amt">
                  <Roll value={shelfAmount(l.minor, total.currency)} />
                </span>
              </p>
            ))}
            <p className="al-sum-total">
              <span>{fill(shelf.total, { plan })}</span>
              <span className="al-sum-big">
                <Roll value={totalText} />
              </span>
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** One tile: the app's icon tile or partner mark, its name, its fact (or Coming chip) and a switch. */
function ShelfTileView({ tile, kit }: { tile: ShelfTile; kit: StoreKit }) {
  const fact = tile.fact ? kit.factText(tile.fact) : "";
  return (
    <>
      <span className="al-tile-ico">{kit.tileOf(tile.entry, SHELF_TILE)}</span>
      <span className="al-tile-body">
        <span className="al-tile-name">{kit.appName(tile.entry)}</span>
        {tile.status === "coming" ? (
          kit.statusOf("coming")
        ) : fact ? (
          <span className="al-tile-fact">
            {tile.fact?.kind === "price" ? <Roll value={fact} /> : fact}
          </span>
        ) : null}
      </span>
      <span className="al-switch" data-on={tile.on ? "" : undefined}>
        <i />
      </span>
    </>
  );
}

/* ------------------------------------------------------------------------------- the cards */

/** A card of "How Apps works": the soft stage with its fragment (when built), the title and the line. */
function LandingCard({ title, body, stage }: { title: string; body: string; stage: ReactNode }) {
  return (
    <article className="al-card">
      {stage ? (
        <div aria-hidden="true" className="al-card-stage">
          {stage}
        </div>
      ) : null}
      <div className="al-card-body">
        <h3 className="al-card-t">{title}</h3>
        <p className="al-card-p">{body}</p>
      </div>
    </article>
  );
}

/** The search card's fragment: the field with the sample query and the store's own first results. */
function SearchFragment({
  section,
  store,
  entries,
  index,
  kit,
  locale,
}: {
  section: AppsLandingSection;
  store: AppsStoreHomeSection;
  entries: readonly StoreAppEntry[];
  /** The store's own search index (the kit's `search`). */
  index: StoreSearchIndex;
  kit: StoreKit;
  locale: Locale;
}) {
  const words = section.cards.search;
  const found = landingSearch(index, words.query);
  const lang = locale === "ar" ? "ar" : "en";
  const rows = found.hits.flatMap((hit) => {
    const entry = entries.find((e) => e.id === hit.id);
    const status = kit.appStatus(hit.id);
    return entry && status ? [{ entry, status }] : [];
  });
  if (rows.length === 0) return null;
  return (
    <div className="as-frag al-frag">
      <div className="al-search">
        <Magnifier />
        <span>{words.query}</span>
      </div>
      {rows.map(({ entry, status }) => (
        <div className="as-frag-row" key={entry.id}>
          <span className="al-frag-app">
            {kit.tileOf(entry, 32)}
            <span className="flex min-w-0 flex-col">
              <span className="as-frag-strong">{kit.appName(entry)}</span>
              <span className="as-frag-note">{storeTagline(entry, status)[lang]}</span>
            </span>
          </span>
          {status === "live" ? null : kit.statusOf(status)}
        </div>
      ))}
      <div className="al-frag-foot">
        <span className="as-frag-strong">{fill(store.search.count, { count: found.count })}</span>
        <span className="as-frag-note">{words.foot}</span>
      </div>
    </div>
  );
}

/** The price-by-plan card's fragment: the app's head, then each plan that has it, from the price book. */
function PriceFragment({
  section,
  store,
  entries,
  kit,
  ctx,
}: {
  section: AppsLandingSection;
  store: AppsStoreHomeSection;
  entries: readonly StoreAppEntry[];
  kit: StoreKit;
  ctx: PriceContext;
}) {
  const entry = entries.find((e) => e.id === section.cards.price.app);
  if (!entry) return null;
  const rows = landingPlanRows(kit.factSource(entry));
  if (rows.length === 0) return null;
  const value = (row: PlanRow): string => {
    if (row.kind === "price")
      return priceLineText(store.priceLines[row.parts.line], row.parts, ctx);
    if (row.kind === "included") return store.appPage.plans.included;
    if (row.kind === "free") return store.cards.free;
    return store.appPage.plans.contract;
  };
  return (
    <div className="as-frag al-frag">
      <div className="as-frag-row as-frag-head">
        <span className="as-frag-strong">{kit.appName(entry)}</span>
        {kit.tileOf(entry, 32)}
      </div>
      {rows.map((row) => (
        <div className="as-frag-row al-frag-plan" key={row.plan}>
          <span className="as-frag-note">{kit.planName(row.plan)}</span>
          <span className="as-frag-strong">{value(row)}</span>
        </div>
      ))}
    </div>
  );
}

/** The request card's fragment: a named adult asks for a priced app, waiting for the owner. */
function RequestFragment({
  section,
  store,
  entries,
  kit,
  ctx,
  locale,
}: {
  section: AppsLandingSection;
  store: AppsStoreHomeSection;
  entries: readonly StoreAppEntry[];
  kit: StoreKit;
  ctx: PriceContext;
  locale: Locale;
}) {
  const words = section.cards.request;
  const plan = section.shelf.plan;
  const entry = entries.find((e) => e.id === words.app);
  if (!entry || !namedAdult(words.photo)) return null;
  const parts = requestPrice(kit.factSource(entry), plan);
  if (!parts) return null;
  return (
    <div className="as-frag al-frag al-ask">
      <div className="al-ask-head">
        <Photo className="al-ask-av" id={words.photo} locale={locale} ratio="1 / 1" sizes="40px" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="as-frag-strong">
            {fill(words.asks, { name: words.name, app: kit.appName(entry) })}
          </span>
          <span className="as-frag-note">{words.who}</span>
        </span>
        <span className="al-ask-chip">
          <Clock />
          {words.waiting}
        </span>
      </div>
      <div className="al-ask-price">
        <span className="as-frag-note">{fill(words.priceOn, { plan: kit.planName(plan) })}</span>
        <span className="as-frag-strong">
          {priceLineText(store.priceLines[parts.line], parts, ctx)}
        </span>
      </div>
      <div className="al-ask-acts">
        <span className="al-ask-yes">{words.review}</span>
        <span className="al-ask-no">{words.decline}</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------- the strip */

/** "Works with the services you already use": the Live connections with an approved mark. */
function WorksStrip({
  store,
  entries,
  kit,
}: {
  store: AppsStoreHomeSection;
  entries: readonly StoreAppEntry[];
  kit: StoreKit;
}) {
  const partners = landingPartners(entries, kit.factSource);
  if (partners.length === 0) return null;
  return (
    <Section
      headAside={
        <More href={store.partners.all.href} track="cta.apps.connections">
          {fill(store.partners.all.label, { count: INTEGRATION_DIRECTORY.length })}
        </More>
      }
      section={{ _key: "works", title: store.partners.title, lede: store.footer.worksWith }}
      tight
    >
      <ul className="as-chips">
        {partners.map((e) => (
          <li className="as-chip-partner" key={e.id}>
            {kit.tileOf(e, 28)}
            <span>{e.name.en}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
