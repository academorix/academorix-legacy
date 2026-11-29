/**
 * `appsStoreHome` — the Apps store home at apps.academorix.com (ACA-2603; boards AppsStoreHome
 * P1-P2, Dark, Ar and Phone P1-P4, the app icon family of AppsStoreIcons; docs/standards/ui.md
 * "Apps store patterns"):
 *
 *   the store's header   the wordmark with "Apps", Request an app, the plan the prices are for
 *                        (one choice for the whole page, ./plan.tsx), the language, Sign in and
 *                        Book a demo (external marks: the landing and the console);
 *   the ink band         eyebrow, title, lede and the search (wave a3, ./store-search.tsx), and the
 *                        picture with a sample academy's "Your apps" panel and its toast;
 *   the categories       seven cards with their brand illustration, the number of apps the catalogue
 *                        files there and their tiles, then "All apps" with the 3D A;
 *   the shelves          built on facts: free on every plan, add-ons on your invoice (each card's
 *                        price for the chosen plan, from the price book) and coming next;
 *   the spotlights       Live apps only, each with a named adult of the photo library and a product
 *                        fragment of sample words;
 *   the partners         the services the apps work with, each with its own mark;
 *   the request slab     the lime closing band (the request dialog is ACA-2607), and the footer.
 *
 * Every fact comes from the catalogue when the page renders, for the environment the page is served
 * in (`storeEnv`; an app its pilot switch holds back there is Coming): the apps (`storePageApps`,
 * the generator's own build with the Ops record), their status (the one source the landing's Coming
 * badges use, `storeAvailabilityIn`), their partners and their prices (the price book, integer minor
 * units through the landing's one money function). Nothing ranks, rates or counts installs. A Coming
 * app shows no price and no Install. Every word is the section's; provider and plan names are
 * product names.
 *
 * Install (ACA-2606): a priced Live or Beta add-on carries an Install link to the console's app
 * drawer (`/apps/<appId>`, the id only: `lib/apps-store/install.ts`), per plan.
 *
 * Motion (checklist C1): the cards rise into place on entry (`Stagger`) and the prices roll
 * (`Roll`), once per page view; reduced motion shows everything settled.
 *
 * The store is its own site: links back to the landing are absolute (a relative address on the
 * store host would open a store page), and the landing's header and footer step aside
 * (`PlainShell bare`) for the store's own header and footer.
 */
import { Link } from "@heroui/react";
import { installOffer, storeShowsInstall } from "@academorix/domain";
import type { AppIconName } from "@academorix/brand/app-icons";
import Image from "next/image";
import type { ReactNode } from "react";

import { ACADEMY_PLAN_IDS, type AcademyPlanId } from "@/lib/marketing/plan-facts";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/locale";
import type { AppsStoreHomeSection } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";
import { PHOTOS, type PhotoMeta } from "@/lib/marketing/photos";
import { priceTable } from "@/lib/marketing/prices/book";
import { defaultCurrencyFor } from "@/lib/marketing/prices/currency";
import { resolveText, type PriceContext } from "@/lib/marketing/prices/resolve";
import { price } from "@/lib/marketing/prices/tokens";
import { SITE_URL } from "@/lib/marketing/site";
import {
  addOnKey,
  priceLineText,
  pricedOnSomePlan,
  storeCategoryCounts,
  storeEnv,
  storeFact,
  storeSampleRows,
  storeShelves,
  storeSpotlights,
  type StoreEntry,
  type StoreFact,
  type StoreFactSource,
  type StoreStatus,
} from "@/lib/marketing/content/apps-store";
import { storeAvailabilityIn, storePageApps } from "@/lib/apps-store/catalogue";
import type { StoreAppEntry } from "@/lib/apps-store/catalogue-model";
import { storeOrigin, storeUrl } from "@/lib/apps-store/hosts.mjs";
import { storeInstallHref } from "@/lib/apps-store/install";
import { storeAppLine, storeSearchExamples, storeSearchIndex } from "@/lib/apps-store/search-data";
import { INTEGRATION_DIRECTORY } from "@/components/land/sections/integrations/catalogue";
import { getCatalogue } from "@/lib/website/catalogue";
import { getStatusMap } from "@/lib/website/status";

import { Wordmark } from "../../brand/wordmark";
import { AppTile } from "../../kit/app-tile";
import { Eyebrow, More, Section, Status, Title, type StatusKind } from "../../kit/base";
import { Cta } from "../../kit/cta";
import { SiteLink } from "../../kit/link";
import { Stagger } from "../../kit/motion";
import { hasPhoto, Photo } from "../../kit/photo";
import { PROVIDER_MARKS, ProviderTile, type TileSize } from "../../kit/provider";
import { PlainShell } from "../../shell/plain-shell";
import { LanguageSwitch } from "../../util/preferences";
import {
  CATEGORY_ILLUSTRATION,
  CategoryArt,
  CategoryCard,
  FACT_ICON,
  FactChip,
  PlanVariants,
  SamplePanel,
  SampleToast,
  Spotlight,
  StoreCard,
  StoreFragment,
  WorksWith,
  type PlanVariant,
  type SampleRowView,
  type StorePartnerView,
} from "./parts";
import { StorePlan, StorePlanPicker } from "./plan";
import { StoreSearch, type StoreSearchCard, type StoreSearchExample } from "./store-search";

const STATUS_KIND: Record<StoreStatus, StatusKind> = {
  live: "ok",
  beta: "beta",
  coming: "coming",
};

/** A landing address as an absolute one: on the store host a relative address is a store page. */
const onLanding = (href: string): string =>
  href.startsWith("/") && !href.startsWith("//") ? `${SITE_URL}${href}` : href;

/** The plan the prices open on (the board prices on Pro). */
const FIRST_PLAN: AcademyPlanId = "pro";

/** The provider tile's size class for a tile of `px`. */
const markSize = (px: number): TileSize => (px >= 52 ? "lg" : px >= 36 ? "sm" : "xs");

/** The copyright year, read once per process (the page renders on the server). */
const YEAR = new Date().getFullYear();

/** A named adult of the photo library: the library names the person only on an adult's portrait. */
function adultPhoto(id: string): boolean {
  if (!hasPhoto(id)) return false;
  const meta: PhotoMeta = PHOTOS[id];
  return meta.person !== undefined;
}

export async function AppsStoreHome({
  section,
  locale,
}: {
  section: AppsStoreHomeSection;
  locale: Locale;
}) {
  const [record, { catalogue }] = await Promise.all([getStatusMap(), getCatalogue()]);
  // The environment the page is served in: an app its pilot switch holds back there is Coming
  // (never priced, never spotlighted), read by the same status source as the catalogue.
  const env = storeEnv({
    ACADEMORIX_APP_ENV: process.env.ACADEMORIX_APP_ENV,
    NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
  });
  const shelves = storeShelves(record, { env });
  const apps = storePageApps(record);
  const appById = new Map(apps.map((a) => [a.id, a]));
  const ctx: PriceContext = { currency: defaultCurrencyFor(locale), table: priceTable(catalogue) };
  const prefix = locale === DEFAULT_LOCALE ? "" : `/${locale}`;
  const home = storeUrl("/", prefix, storeOrigin(process.env.NEXT_PUBLIC_APPS_STORE_URL));
  const anchor = section.anchor ?? section._key;
  const lang = locale === "ar" ? "ar" : "en";
  const s = section.shelves;
  const cardWords = section.cards;
  const requestHref = section.request.action.href;

  const statusOf = (status: StoreStatus) => (
    <Status kind={STATUS_KIND[status]}>{section.statusWords[status]}</Status>
  );
  const planName = (plan: AcademyPlanId) =>
    section.plans.find((p) => p.plan === plan)?.name ?? plan;
  const plans = ACADEMY_PLAN_IDS.map((plan) => ({ key: plan, name: planName(plan) }));
  /** What the store can say about an app where the page is served: one answer, status and offers. */
  const factSource = (app: StoreAppEntry): StoreFactSource => ({
    availability: storeAvailabilityIn(app, env),
    requirements: app.requirements,
  });
  const appStatus = (id: string): StoreStatus | null => {
    const app = appById.get(id);
    return app ? storeAvailabilityIn(app, env).status : null;
  };

  /** An app's name as the store says it: the section's name of an add-on, a provider's own name. */
  const appName = (app: StoreAppEntry): string =>
    app.ref.kind === "addOn"
      ? (section.addOnNames.find((n) => n.addOn === app.id)?.name ?? app.name[lang])
      : app.name.en;

  /** The app's tile (ours), its partner's mark, or nothing (the name stands alone). */
  const tileOf = (app: StoreAppEntry, px: number): ReactNode => {
    if (app.icon.kind === "app") return <AppTile name={app.icon.name} size={px} />;
    if (app.icon.kind === "mark") {
      const mark = Object.hasOwn(PROVIDER_MARKS, app.icon.partner)
        ? PROVIDER_MARKS[app.icon.partner]
        : null;
      return <ProviderTile entry={{ name: appName(app), mark }} size={markSize(px)} />;
    }
    return null;
  };

  /** "Works with" a card shows: every partner but the provider the app itself is. */
  const partnersOf = (app: StoreAppEntry): StorePartnerView[] =>
    app.worksWith
      .filter((p) => p.key !== app.id)
      .map((p) => ({
        key: p.key,
        name: p.name,
        mark: p.mark ? (
          <ProviderTile entry={{ name: p.name, mark: PROVIDER_MARKS[p.key] }} size="xs" />
        ) : null,
        status: appStatus(p.key) === "coming" ? statusOf("coming") : undefined,
      }));

  const factText = (fact: StoreFact): string => {
    if (fact.kind === "price")
      return priceLineText(section.priceLines[fact.parts.line], fact.parts, ctx);
    if (fact.kind === "free") return cardWords.free;
    if (fact.kind === "included") return cardWords.included;
    if (fact.kind === "includedOn")
      return fill(cardWords.includedOn, { plan: planName(fact.plan) });
    return fill(cardWords.needs, { plan: planName(fact.plan) });
  };
  const factIcon = (fact: StoreFact) =>
    FACT_ICON[fact.kind === "includedOn" ? "included" : fact.kind];

  /** The card's fact chip for every plan (one chip when every plan says the same). */
  const factsOf = (app: StoreAppEntry): ReactNode => {
    const variants = ACADEMY_PLAN_IDS.map((plan): PlanVariant => {
      const fact = storeFact(factSource(app), plan);
      if (!fact) return { plan, text: "", node: null };
      const text = factText(fact);
      return {
        plan,
        text,
        node: <FactChip icon={factIcon(fact)} roll={fact.kind === "price"} text={text} />,
      };
    });
    return variants.some((v) => v.node) ? <PlanVariants variants={variants} /> : null;
  };

  const card = (app: StoreAppEntry, status: StoreStatus, foot?: ReactNode) => (
    <StoreCard
      by={app.icon.kind === "app" ? cardWords.by : undefined}
      facts={factsOf(app)}
      foot={foot}
      name={appName(app)}
      status={status === "live" ? undefined : statusOf(status)}
      tagline={app.tagline[lang]}
      tile={tileOf(app, 56)}
      worksWith={<WorksWith label={cardWords.worksWith} partners={partnersOf(app)} />}
    />
  );

  const grid = (items: readonly { key: string; node: ReactNode }[]) => (
    <Stagger as="ul" className="as-grid3">
      {items.map((i) => (
        <li key={i.key}>{i.node}</li>
      ))}
    </Stagger>
  );

  /* -------------------------------------------------------------------------- the shelves */

  const freeCards = shelves.free.flatMap((conn) => {
    const app = appById.get(conn.id);
    return app ? [{ key: app.id, node: card(app, conn.status) }] : [];
  });

  const addOnCards = pricedOnSomePlan(shelves.addOns).flatMap((addOn) => {
    const app = appById.get(addOnKey(addOn.id));
    if (!app) return [];
    const name = appName(app);
    // The Install hands off to the console's drawer with the app's id only (ACA-2606), per plan.
    const handOff = ACADEMY_PLAN_IDS.map((plan): PlanVariant => {
      const install = storeShowsInstall(addOn.status, installOffer(addOn.id, plan))
        ? storeInstallHref(addOnKey(addOn.id))
        : null;
      return {
        plan,
        text: install ?? "",
        node: install ? (
          // states: a HeroUI Link, which carries its own hover, press and focus ring
          <Link
            aria-label={fill(s.addOns.installNamed, { name })}
            className="font-semibold"
            href={install}
          >
            {s.addOns.install}
          </Link>
        ) : null,
      };
    });
    return [{ key: app.id, node: card(app, addOn.status, <PlanVariants variants={handOff} />) }];
  });

  const idOf = (entry: StoreEntry): string =>
    entry.kind === "connection" ? entry.id : addOnKey(entry.id);
  const comingCards = shelves.coming.flatMap((entry) => {
    const app = appById.get(idOf(entry));
    return app ? [{ key: app.id, node: card(app, entry.status) }] : [];
  });

  /* ------------------------------------------------------------------------ the categories */

  const counts = storeCategoryCounts(apps);
  const tilesIn = (list: readonly StoreAppEntry[]): ReactNode => {
    const names: AppIconName[] = [];
    for (const app of list)
      if (app.icon.kind === "app" && !names.includes(app.icon.name) && names.length < 4)
        names.push(app.icon.name);
    return names.length > 0 ? names.map((n) => <AppTile key={n} name={n} size={28} />) : null;
  };
  const categoryCards = section.categories.items.map((c) => ({
    key: c.category,
    node: (
      <CategoryCard
        art={<CategoryArt name={CATEGORY_ILLUSTRATION[c.category]} />}
        count={fill(section.categories.count, { count: counts[c.category] })}
        name={c.name}
        tiles={tilesIn(apps.filter((a) => a.category === c.category))}
      />
    ),
  }));
  const allApps = {
    key: "all",
    node: (
      <CategoryCard
        art={
          <>
            <Image
              aria-hidden="true"
              alt=""
              className="as-cat-3d as-cat-3d-light"
              height={900}
              sizes="(max-width: 599px) 46vw, 300px"
              src="/brand/apps-store/apps-3d-a-light.png"
              width={1600}
            />
            <Image
              aria-hidden="true"
              alt=""
              className="as-cat-3d as-cat-3d-dark"
              height={900}
              sizes="(max-width: 599px) 46vw, 300px"
              src="/brand/apps-store/apps-3d-a-dark.png"
              width={1600}
            />
          </>
        }
        count={fill(section.categories.count, { count: apps.length })}
        name={section.categories.all}
        tiles={tilesIn(apps)}
      />
    ),
  };

  /* ------------------------------------------------------------------------- the spotlights */

  const spotlights = storeSpotlights(section.spotlight.items, appStatus, adultPhoto).flatMap(
    (spot) => {
      const app = appById.get(spot.app);
      if (!app) return [];
      const facts = ACADEMY_PLAN_IDS.map((plan): PlanVariant => {
        const fact = storeFact(factSource(app), plan);
        const text = fact ? factText(fact) : "";
        return { plan, text, node: text || null };
      });
      return [
        {
          key: spot._key ?? spot.app,
          node: (
            <Spotlight
              app={{
                tile: tileOf(app, 40),
                name: appName(app),
                fact: facts.some((f) => f.node) ? <PlanVariants variants={facts} /> : null,
              }}
              body={spot.body}
              eyebrow={section.spotlight.eyebrow}
              fragment={
                <StoreFragment
                  badge={(word) => <Status kind="ok">{word}</Status>}
                  fragment={spot.fragment}
                />
              }
              photo={
                <Photo
                  className="as-spot-photo"
                  id={spot.photo}
                  locale={locale}
                  ratio="16 / 10"
                  sizes="(max-width: 899px) 92vw, 600px"
                />
              }
              title={spot.title}
              worksWith={<WorksWith label={cardWords.worksWith} partners={partnersOf(app)} />}
            />
          ),
        },
      ];
    },
  );

  /* ----------------------------------------------------------------------- the hero picture */

  const panel = section.hero.panel;
  const sample = storeSampleRows(panel.rows, appStatus).flatMap((row): SampleRowView[] => {
    const app = appById.get(row.app);
    if (!app) return [];
    const fact = storeFact(factSource(app), FIRST_PLAN);
    const amount =
      fact?.kind === "price" && fact.parts.price
        ? resolveText(price(fact.parts.price), ctx)
        : fact?.kind === "free" || fact?.kind === "included" || fact?.kind === "includedOn"
          ? panel.free
          : "";
    return [
      {
        key: row._key ?? row.app,
        tile: tileOf(app, 32),
        name: appName(app),
        detail: row.detail,
        price: amount,
        state: panel.states[row.state],
        added: row.state === "added",
      },
    ];
  });
  const addedRow = [...storeSampleRows(panel.rows, appStatus)]
    .reverse()
    .find((r) => r.state === "added");
  const addedApp = addedRow ? appById.get(addedRow.app) : undefined;
  const addedFact = addedApp ? storeFact(factSource(addedApp), FIRST_PLAN) : null;
  const toast =
    addedApp && addedFact?.kind === "price" ? (
      <SampleToast
        line={fill(section.hero.toast.line, {
          name: appName(addedApp),
          price: factText(addedFact),
          plan: planName(FIRST_PLAN),
        })}
        title={section.hero.toast.title}
      />
    ) : null;

  /* -------------------------------------------------------------------------- the partners */

  const partnerChips = apps
    .filter((a) => a.ref.kind === "connection" && a.icon.kind !== "app")
    .map((a) => (
      <li className="as-chip-partner" key={a.id}>
        {tileOf(a, 28)}
        <span>{a.name.en}</span>
        {appStatus(a.id) === "coming" ? statusOf("coming") : null}
      </li>
    ));

  /* ---------------------------------------------------------------------------- the search */

  /**
   * Every app of the shelves, in their order, as the search finds it: its catalogue id, the name
   * the page shows, its line in the page's language and the shelves' status (a Coming app shows as
   * Coming; a result never carries a sum of money).
   */
  const searchable = [...shelves.free, ...shelves.addOns, ...shelves.coming].map(
    (entry): StoreSearchCard => {
      const id = idOf(entry);
      const app = appById.get(id);
      return {
        id,
        name: app ? appName(app) : entry.kind === "connection" ? entry.name : id,
        tagline: storeAppLine(id, locale),
        status: statusOf(entry.status),
      };
    },
  );
  const shown = searchable.map(({ id, name }) => ({ id, name }));

  /** The partners to try under the field, each with its own mark (none drawn where none exists). */
  const examples = storeSearchExamples(shown).map(({ key, name }): StoreSearchExample => ({
    key,
    name,
    mark: <ProviderTile entry={{ name, mark: PROVIDER_MARKS[key] ?? null }} size="xs" />,
  }));

  const cats = section.categories.items;
  const footerCats = (list: typeof cats) =>
    list.map((c) => (
      <li className="as-foot-text" key={c.category}>
        {c.name}
      </li>
    ));

  return (
    <StorePlan initial={FIRST_PLAN}>
      <PlainShell bare />
      <div className="as-head">
        <nav aria-label={section.bar.label} className="ld-wrap as-bar">
          {/* states: a HeroUI Link, which carries its own hover, press and focus ring */}
          <Link className="as-brand" href={home}>
            <Wordmark className="h-6 w-auto" locale={locale} />
            <span className="as-brand-apps">{section.bar.home}</span>
          </Link>
          {/* states: a HeroUI Link, which carries its own hover, press and focus ring */}
          <Link className="as-bar-link max-md:hidden" href={requestHref}>
            {section.bar.request}
          </Link>
          {/* phone: the actions wrap to their own row (.as-bar-actions); Sign in never hides */}
          <span className="as-bar-actions ms-auto flex items-center gap-2">
            <StorePlanPicker className="max-lg:hidden" label={section.bar.plan} plans={plans} />
            <LanguageSwitch variant="header" />
            <Cta
              href={onLanding(section.bar.signIn.href)}
              size="sm"
              track="cta.store.signIn"
              variant="ghost"
              volt={false}
            >
              {section.bar.signIn.label}
            </Cta>
            <Cta
              href={onLanding(section.bar.bookDemo.href)}
              size="sm"
              track="cta.store.bookDemo"
              variant="primary"
              volt={false}
            >
              {section.bar.bookDemo.label}
            </Cta>
          </span>
        </nav>
      </div>

      <Section ownHead head={false} id={anchor} section={section} tone="night">
        <div className="as-hero">
          <div className="as-hero-words">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <Title as="h1" id={`${anchor}-heading`} mark={section.titleMark} size="hero">
              {section.title}
            </Title>
            <p className="ld-lead text-muted">{section.lede}</p>
            <StoreSearch
              cards={searchable}
              examples={examples}
              index={storeSearchIndex(shown)}
              requestHref={section.request.action.href}
              words={section.search}
            />
          </div>
          {hasPhoto(section.hero.photo) ? (
            <figure className="as-hero-pic">
              <div className="as-hero-photo">
                <Photo
                  priority
                  id={section.hero.photo}
                  locale={locale}
                  ratio="5 / 4"
                  sizes="(max-width: 899px) 92vw, 560px"
                />
                {toast}
              </div>
              {sample.length > 0 ? (
                <SamplePanel
                  billed={panel.billed}
                  crumb={panel.crumb}
                  rows={sample}
                  title={panel.title}
                />
              ) : null}
              <figcaption className="as-hero-cap">{section.hero.caption}</figcaption>
            </figure>
          ) : null}
        </div>
      </Section>

      <Section
        tight
        section={{
          _key: "categories",
          title: section.categories.title,
          lede: section.categories.note,
        }}
      >
        <Stagger as="ul" className="as-grid4">
          {[...categoryCards, allApps].map((i) => (
            <li key={i.key}>{i.node}</li>
          ))}
        </Stagger>
      </Section>

      {freeCards.length > 0 ? (
        <Section tight section={{ _key: "free", title: s.free.title, lede: s.free.note }}>
          {grid(freeCards)}
        </Section>
      ) : null}

      {spotlights.length > 0 ? (
        <Section
          tight
          section={{
            _key: "spotlight",
            title: section.spotlight.title,
            lede: section.spotlight.note,
          }}
        >
          <Stagger as="ul" className="as-grid2">
            {spotlights.map((i) => (
              <li key={i.key}>{i.node}</li>
            ))}
          </Stagger>
        </Section>
      ) : null}

      {addOnCards.length > 0 ? (
        <Section
          tight
          headAside={
            <StorePlanPicker className="lg:hidden" label={section.bar.plan} plans={plans} />
          }
          section={{ _key: "add-ons", title: s.addOns.title }}
        >
          <p className="as-note">
            <PlanVariants
              variants={plans.map((p) => {
                const text = fill(s.addOns.note, { plan: p.name });
                return { plan: p.key, text, node: text };
              })}
            />
          </p>
          {grid(addOnCards)}
        </Section>
      ) : null}

      {comingCards.length > 0 ? (
        <Section tight section={{ _key: "coming", title: s.coming.title, lede: s.coming.note }}>
          {grid(comingCards)}
        </Section>
      ) : null}

      {partnerChips.length > 0 ? (
        <Section
          tight
          headAside={
            <More href={onLanding(section.partners.all.href)} track="cta.store.connections">
              {fill(section.partners.all.label, { count: INTEGRATION_DIRECTORY.length })}
            </More>
          }
          section={{
            _key: "partners",
            title: section.partners.title,
            lede: section.partners.note,
          }}
        >
          <ul className="as-chips">{partnerChips}</ul>
        </Section>
      ) : null}

      <Section
        head={false}
        kind="lk-cta"
        label={section.request.title}
        section={{ _key: "request" }}
      >
        <div className="as-request">
          <div className="flex flex-col gap-4">
            <Eyebrow>{section.request.eyebrow}</Eyebrow>
            <Title as="h2" size="display">
              {section.request.title}
            </Title>
            <p className="ld-lead">{section.request.body}</p>
          </div>
          <div className="as-request-act">
            <Cta block href={requestHref} size="lg" track="cta.store.request" variant="primary">
              {section.request.action.label}
            </Cta>
            <p className="as-request-fine">{section.request.fine}</p>
          </div>
        </div>
      </Section>

      {/* Not a <footer>: the bare plain shell hides every footer of the page (styles/land/flows.css). */}
      <div className="ld-wrap as-foot">
        <div className="as-foot-top">
          <div className="as-foot-brand">
            <span className="as-brand">
              <Wordmark className="h-6 w-auto" locale={locale} />
              <span className="as-brand-apps">{section.bar.home}</span>
            </span>
            <p className="as-foot-blurb">{section.footer.blurb}</p>
          </div>
          <nav aria-label={section.bar.label} className="as-foot-cols">
            <div>
              <p className="as-foot-h">{section.footer.apps}</p>
              <ul>{footerCats(cats.slice(0, 4))}</ul>
            </div>
            <div>
              <p className="as-foot-h">{section.footer.moreApps}</p>
              <ul>
                {footerCats(cats.slice(4))}
                <li>
                  {/* states: a HeroUI Link, which carries its own hover, press and focus ring */}
                  <Link className="as-foot-link" href={requestHref}>
                    {section.bar.request}
                  </Link>
                </li>
              </ul>
            </div>
            {section.footer.columns.map((col) => (
              <div key={col._key ?? col.title}>
                <p className="as-foot-h">{col.title}</p>
                <ul>
                  {col.links.map((l) => (
                    <li key={l.href}>
                      <SiteLink className="as-foot-link" href={onLanding(l.href)}>
                        {l.label}
                      </SiteLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className="as-foot-fine">
          <p>{section.footer.worksWith}</p>
          <p>{section.footer.prices}</p>
          <p className="ms-auto">{fill(section.footer.copyright, { year: YEAR })}</p>
        </div>
      </div>
    </StorePlan>
  );
}
