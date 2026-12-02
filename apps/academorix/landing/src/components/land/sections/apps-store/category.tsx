/**
 * A category page of the Apps store at apps.academorix.com/category/<slug> (ACA-2604; boards
 * AppsStoreCategory, Dark, Phone P1-P2; apps/academorix/docs/src/internal/standards/ui.md "Category page"). The parts, in order:
 *
 *   the store's header   the category menu and the store's search (results under the header, the
 *                        page's parts step aside while a search shows), the plan, the language,
 *                        Sign in and Book a demo (./chrome.tsx);
 *   the breadcrumb       Apps › the category;
 *   the banner           eyebrow, the category's name (the page's h1), its lede, three fact chips
 *                        (the apps listed, the services they work with, the price mix on the chosen
 *                        plan) and the category's brand illustration;
 *   the filter and grid  works-with chips, the price segment and the sort picker over the store app
 *                        cards, each with its stage when the content gives one (./category-client.tsx);
 *   also useful          row cards of apps filed in other categories;
 *   the rules panel      three facts the product enforces for these apps;
 *   the slab and footer  as on the home.
 *
 * Every fact comes from the catalogue when the page renders, for the environment the page is served
 * in (`storeEnv`; an app its pilot switch holds back there is Coming): the apps (`storePageApps` with
 * the Ops status record), their status (`storeAvailabilityIn`, the one source of the landing's Coming
 * badges), their partners and their prices for each plan (the price book through `storeFact`,
 * `src/functions/apps-store/category.function.ts`), in integer minor units through the landing's one money function. A Coming app shows no price; an
 * add-on no plan prices is not listed. Nothing ranks, rates or counts installs. Every word is the
 * page document's (`appsStoreHome`): the store's words and this category's (`categories.items`).
 *
 * Public and read only: no session, no tenant, nothing written.
 */
import { LayoutCellsLarge, Link as LinkIcon, Tag } from "@gravity-ui/icons";
import type { ReactNode } from "react";

import { ACADEMY_PLAN_IDS } from "@/src/functions/marketing/plan-facts.function";
import { DEFAULT_LOCALE, type Locale } from "@/src/functions/i18n/locale.function";
import type {
  AppsStoreCategoryWords,
  AppsStoreHomeSection,
} from "@/src/constants/marketing/content";
import { storeEnv, storeShelves } from "@/src/constants/marketing/content/apps-store.constant";
import { fill } from "@/src/constants/marketing/copy.constant";
import { priceTable } from "@/src/constants/marketing/prices/book.constant";
import { defaultCurrencyFor } from "@/src/constants/marketing/prices/currency.constant";
import type { PriceContext } from "@/src/constants/marketing/prices/resolve.constant";
import { appPageHref } from "@/src/functions/apps-store/app-page.function";
import { storePageApps } from "@/src/functions/apps-store/catalogue.function";
import { storeTagline } from "@/src/functions/apps-store/catalogue-model.function";
import {
  OUR_ACCOUNT,
  alsoUseful,
  categoryApps,
  categoryItem,
  categoryServices,
  priceMix,
  sortItems,
  storeListedApps,
  worksWithOptions,
} from "@/src/functions/apps-store/category.function";
import { storeOrigin, storeUrl } from "@/src/functions/apps-store/hosts.function.mjs";
import { getCatalogue } from "@/src/constants/website/catalogue.constant";
import { getStatusMap } from "@/src/functions/website/status.function";

import { Chip, Eyebrow, Section, Title } from "../../kit/base";
import { Stagger } from "../../kit/motion";
import { PROVIDER_MARKS, ProviderTile } from "../../kit/provider";
import {
  CategoriesMenu,
  CategoryBrowse,
  CategoryCrumbs,
  type WorksWithChoice,
} from "./category-client";
import { StoreFooter, StoreHeader, StoreRequestSlab, storeCategoryHref } from "./chrome";
import { FIRST_PLAN, makeStoreKit } from "./kit";
import {
  CATEGORY_ILLUSTRATION,
  CategoryArt,
  PlanVariants,
  StageFragment,
  StoreRowCard,
  StoreRule,
  WorksWith,
  type PlanVariant,
} from "./parts";
import { StorePlan, StorePlanPicker } from "./plan";
import {
  StoreHeaderSearch,
  StoreSearchBrowse,
  StoreSearchProvider,
  StoreSearchResults,
} from "./store-search";

export async function AppsStoreCategory({
  section,
  locale,
  words,
}: {
  section: AppsStoreHomeSection;
  locale: Locale;
  /** This category's words (`categories.items`), found by the route from the address's slug. */
  words: AppsStoreCategoryWords;
}) {
  const [record, { catalogue }] = await Promise.all([getStatusMap(), getCatalogue()]);
  // The environment the page is served in, read as the home reads it: an app its pilot switch
  // holds back there is Coming (listed with its status, never priced).
  const env = storeEnv({
    ACADEMORIX_APP_ENV: process.env.ACADEMORIX_APP_ENV,
    NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
  });
  const ctx: PriceContext = { currency: defaultCurrencyFor(locale), table: priceTable(catalogue) };
  const pageApps = storePageApps(record);
  const page = section.categoryPage;
  const prefix = locale === DEFAULT_LOCALE ? "" : `/${locale}`;
  const origin = storeOrigin(process.env.NEXT_PUBLIC_APPS_STORE_URL);
  // A card links to its app's page where one exists (ACA-2605).
  const appHref = appPageHref(section.appPage.items, prefix, origin);
  const kit = makeStoreKit({ section, apps: pageApps, env, ctx, locale, appHref });
  const home = storeUrl("/", prefix, origin);
  const categoryHref = storeCategoryHref(prefix, origin);
  const category = words.category;
  const listed = storeListedApps(pageApps, env);
  // The header's search finds every app the store lists, as the home's band does.
  const search = kit.search(
    storeShelves(record, { env }),
    listed.map((a) => a.entry),
  );
  const apps = categoryApps(listed, category);
  const items = sortItems(
    apps.map((a) => categoryItem(a, kit.appName(a.entry))),
    "az",
    FIRST_PLAN,
    locale,
  );
  const options = worksWithOptions(apps);
  const services = categoryServices(options);

  /* ----------------------------------------------------------------------------- the banner */

  const servicesFact =
    services.length === 0
      ? null
      : services.length === 1
        ? fill(page.facts.service, { name: services[0] ?? "" })
        : fill(page.facts.services, { count: services.length });
  const mix = ACADEMY_PLAN_IDS.map((plan): PlanVariant => {
    const m = priceMix(items, plan);
    const text = m === null ? "" : page.facts[m];
    return { plan, text, node: text ? <Chip icon={Tag}>{text}</Chip> : null };
  });

  /* ------------------------------------------------------------------------------- the grid */

  const stageOf = (id: string): ReactNode => {
    const stage = words.stages?.find((s) => s.app === id);
    return stage ? <StageFragment fragment={stage.fragment} /> : null;
  };
  const cards = apps.map((a) => {
    const stage = stageOf(a.entry.id);
    return {
      id: a.entry.id,
      node: (
        <div className="as-ct-card">
          {stage}
          {kit.card(a.entry, a.status)}
        </div>
      ),
    };
  });

  const choices = options.map((o): WorksWithChoice => {
    if (o.key === OUR_ACCOUNT)
      return { key: o.key, label: page.filter.ours, textValue: page.filter.ours };
    const mark =
      o.mark && Object.hasOwn(PROVIDER_MARKS, o.key) ? (
        <ProviderTile entry={{ name: o.name, mark: PROVIDER_MARKS[o.key] }} size="xs" />
      ) : null;
    return {
      key: o.key,
      label: (
        <>
          {mark}
          <span>{o.name}</span>
        </>
      ),
      textValue: o.name,
    };
  });

  /* ---------------------------------------------------------------------------- also useful */

  const also = alsoUseful(words.also, listed, category).map((a) => (
    <li key={a.entry.id}>
      <StoreRowCard
        facts={kit.factsOf(a.entry)}
        href={appHref(a.entry.id) ?? undefined}
        more={fill(section.appPage.see, { name: kit.appName(a.entry) })}
        name={kit.appName(a.entry)}
        status={a.status === "live" ? undefined : kit.statusOf(a.status)}
        tagline={storeTagline(a.entry, a.status)[locale === "ar" ? "ar" : "en"]}
        tile={kit.tileOf(a.entry, 48)}
        worksWith={<WorksWith label={section.cards.worksWith} partners={kit.partnersOf(a.entry)} />}
      />
    </li>
  ));

  const menuItems = section.categories.items.map((c) => ({
    key: c.category,
    name: c.name,
    href: categoryHref(c.category),
  }));

  return (
    <StorePlan initial={FIRST_PLAN}>
      <StoreSearchProvider index={search.index}>
        <StoreHeader
          below={
            <div className="ld-wrap as-bar-below md:hidden">
              <StoreHeaderSearch words={section.search} />
            </div>
          }
          home={home}
          lead={
            <>
              <CategoriesMenu
                className="max-md:hidden"
                current={category}
                items={menuItems}
                label={page.menu}
              />
              <StoreHeaderSearch className="as-bar-search max-md:hidden" words={section.search} />
            </>
          }
          locale={locale}
          plans={kit.plans}
          section={section}
        />

        <StoreSearchResults
          cards={search.cards}
          categories={section.categories.items.map((c) => ({
            key: c.category,
            name: c.name,
            href: categoryHref(c.category),
          }))}
          words={section.search}
        />

        <StoreSearchBrowse>
          <CategoryCrumbs
            home={home}
            homeName={section.bar.home}
            label={page.crumbs}
            name={words.name}
          />

          <section aria-labelledby="category-heading" className="as-ban">
            <div className="as-ban-words">
              <Eyebrow>{page.eyebrow}</Eyebrow>
              <Title as="h1" id="category-heading" size="h1">
                {words.name}
              </Title>
              <p className="as-ban-lede">{words.lede}</p>
              <div className="as-ban-facts">
                <Chip icon={LayoutCellsLarge}>{fill(page.facts.apps, { count: apps.length })}</Chip>
                {servicesFact ? <Chip icon={LinkIcon}>{servicesFact}</Chip> : null}
                <PlanVariants variants={mix} />
              </div>
            </div>
            <div aria-hidden="true" className="as-ban-art">
              <CategoryArt name={CATEGORY_ILLUSTRATION[category]} />
            </div>
          </section>

          <CategoryBrowse
            cards={cards}
            choices={choices}
            items={items}
            locale={locale}
            planPicker={
              <StorePlanPicker className="lg:hidden" label={section.bar.plan} plans={kit.plans} />
            }
            words={page.filter}
          />

          {also.length > 0 ? (
            <Section tight section={{ _key: "also", title: words.alsoTitle, lede: page.alsoNote }}>
              <Stagger as="ul" className="as-ct-more">
                {also}
              </Stagger>
            </Section>
          ) : null}

          {words.rules.length > 0 ? (
            <Section tight section={{ _key: "rules", title: words.rulesTitle }}>
              <ul className="as-ct-rules">
                {words.rules.map((r) => (
                  <li key={r._key ?? r.title}>
                    <StoreRule body={r.body} icon={r.icon} title={r.title} />
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
        </StoreSearchBrowse>
      </StoreSearchProvider>

      <StoreRequestSlab section={section} />
      <StoreFooter categoryHref={categoryHref} locale={locale} section={section} />
    </StorePlan>
  );
}
