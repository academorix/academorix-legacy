/**
 * `appsStoreHome` — the Apps store home at apps.academorix.com (ACA-2603; boards AppsStoreHome
 * P1-P2, Dark, Ar and Phone P1-P4, the app icon family of AppsStoreIcons; apps/academorix/docs/src/internal/standards/ui.md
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
 *   the request slab     the lime closing band, whose action opens the request dialog (ACA-2607),
 *                        and the footer.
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
 * drawer (`/apps/<appId>`, the id only: `src/functions/apps-store/install.function.ts`), per plan.
 *
 * Motion (checklist C1): the cards rise into place on entry (`Stagger`) and the prices roll
 * (`Roll`), once per page view; reduced motion shows everything settled.
 *
 * The header, the request slab and the footer are the store's frame (./chrome.tsx: the store is its
 * own site, so links back to the landing are absolute and the landing's header and footer step
 * aside); an app's card, facts, status and search result are drawn by the store's kit (./kit.tsx),
 * the same as on the category pages (ACA-2604). Each category card links to its page and counts the
 * apps that page lists (`storeListedApps`), and the footer's categories are links too.
 */
import { Link } from "@heroui/react";
import { installOffer, storeShowsInstall } from "@academorix/domain";
import type { AppIconName } from "@academorix/brand/app-icons";
import Image from "next/image";
import type { ReactNode } from "react";

import { ACADEMY_PLAN_IDS } from "@/src/functions/marketing/plan-facts.function";
import { DEFAULT_LOCALE, type Locale } from "@/src/functions/i18n/locale.function";
import type { AppsStoreHomeSection } from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";
import { PHOTOS, type PhotoMeta } from "@/src/functions/marketing/photos.function";
import { priceTable } from "@/src/constants/marketing/prices/book.constant";
import { defaultCurrencyFor } from "@/src/constants/marketing/prices/currency.constant";
import { resolveText, type PriceContext } from "@/src/constants/marketing/prices/resolve.constant";
import { price } from "@/src/constants/marketing/prices/tokens.constant";
import {
  addOnKey,
  pricedOnSomePlan,
  storeCategoryCounts,
  storeEnv,
  storeFact,
  storeSampleRows,
  storeShelves,
  storeSpotlights,
} from "@/src/constants/marketing/content/apps-store.constant";
import { appPageHref } from "@/src/functions/apps-store/app-page.function";
import { storePageApps } from "@/src/functions/apps-store/catalogue.function";
import type { StoreAppEntry } from "@/src/functions/apps-store/catalogue-model.function";
import { storeListedApps } from "@/src/functions/apps-store/category.function";
import { storeOrigin, storeUrl } from "@/src/functions/apps-store/hosts.function.mjs";
import { storeInstallHref } from "@/src/functions/apps-store/install.function";
import { STORE_REQUEST_HREF } from "@/src/functions/apps-store/request.function";
import { INTEGRATION_DIRECTORY } from "@/src/components/land/sections/integrations/catalogue";
import { getCatalogue } from "@/src/constants/website/catalogue.constant";
import { getStatusMap } from "@/src/functions/website/status.function";

import { AppTile } from "../../kit/app-tile";
import { Eyebrow, More, Section, Status, Title } from "../../kit/base";
import { Stagger } from "../../kit/motion";
import { hasPhoto, Photo } from "../../kit/photo";
import { StoreFooter, StoreHeader, StoreRequestSlab, onLanding, storeCategoryHref } from "./chrome";
import { FIRST_PLAN, makeStoreKit } from "./kit";
import {
  CATEGORY_ILLUSTRATION,
  CategoryArt,
  CategoryCard,
  PlanVariants,
  SamplePanel,
  SampleToast,
  Spotlight,
  StoreFragment,
  WorksWith,
  type PlanVariant,
  type SampleRowView,
} from "./parts";
import { StorePlan, StorePlanPicker } from "./plan";
import { StoreSearch } from "./store-search";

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
  const origin = storeOrigin(process.env.NEXT_PUBLIC_APPS_STORE_URL);
  const home = storeUrl("/", prefix, origin);
  const categoryHref = storeCategoryHref(prefix, origin);
  const anchor = section.anchor ?? section._key;
  const s = section.shelves;
  const cardWords = section.cards;
  // The header's "Request an app" opens the request dialog (ACA-2607).
  const requestHref = STORE_REQUEST_HREF;

  // A card links to its app's page where one exists (ACA-2605).
  const appHref = appPageHref(section.appPage.items, prefix, origin);
  const kit = makeStoreKit({ section, apps, env, ctx, locale, appHref });
  const { statusOf, planName, plans, factSource, appStatus, appName, tileOf, partnersOf } = kit;
  const { factText, card, idOf } = kit;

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
    // The Install hands off to the console's drawer with the app's id only (ACA-2606), per plan, and
    // only while paid apps can be charged (`storeShowsInstall` reads ADD_ON_BILLING_READY): the store
    // never offers what the console refuses. With no Install on any plan the card has no foot, so the
    // whole card links to its page where one exists.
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
    const foot = handOff.some((v) => v.node) ? <PlanVariants variants={handOff} /> : undefined;
    return [{ key: app.id, node: card(app, addOn.status, foot) }];
  });

  const comingCards = shelves.coming.flatMap((entry) => {
    const app = appById.get(idOf(entry));
    return app ? [{ key: app.id, node: card(app, entry.status) }] : [];
  });

  /* ------------------------------------------------------------------------ the categories */

  // What each category's page lists (a Coming app with its status; an add-on no plan prices is off).
  const listedApps = storeListedApps(apps, env).map((a) => a.entry);
  const counts = storeCategoryCounts(listedApps);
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
        href={categoryHref(c.category)}
        name={c.name}
        tiles={tilesIn(listedApps.filter((a) => a.category === c.category))}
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
        count={fill(section.categories.count, { count: listedApps.length })}
        name={section.categories.all}
        tiles={tilesIn(listedApps)}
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

  // The store's search over the shelves' apps and every other listed app, built by the kit (the
  // same on every store page).
  const search = kit.search(shelves, listedApps);

  return (
    <StorePlan initial={FIRST_PLAN}>
      <StoreHeader
        home={home}
        lead={
          // states: a HeroUI Link, which carries its own hover, press and focus ring
          <Link className="as-bar-link max-md:hidden" href={requestHref}>
            {section.bar.request}
          </Link>
        }
        locale={locale}
        plans={plans}
        section={section}
      />

      <Section ownHead head={false} id={anchor} section={section} tone="night">
        <div className="as-hero">
          <div className="as-hero-words">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <Title as="h1" id={`${anchor}-heading`} mark={section.titleMark} size="hero">
              {section.title}
            </Title>
            <p className="ld-lead text-muted">{section.lede}</p>
            <StoreSearch
              cards={search.cards}
              examples={search.examples}
              index={search.index}
              categories={section.categories.items.map((c) => ({
                key: c.category,
                name: c.name,
                href: categoryHref(c.category),
              }))}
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

      <StoreRequestSlab section={section} />
      <StoreFooter categoryHref={categoryHref} locale={locale} section={section} />
    </StorePlan>
  );
}
