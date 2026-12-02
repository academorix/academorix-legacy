/**
 * What every store page draws an app with (ACA-2603, ACA-2604; apps/academorix/docs/src/internal/standards/ui.md "Store app
 * card and spotlight"): its name, tile or partner mark, status chip, works-with line, the fact chip
 * for each plan, the whole card, and the store's search over the shelves' apps. One kit per page
 * render, made from the page's words, the catalogue's apps, the environment the page is served in
 * and the price table, so the home and the category pages say the same thing about the same app.
 *
 * Every fact is the catalogue's for that environment (`storeEnv`; an app its pilot switch holds
 * back there is Coming): the status (`storeAvailabilityIn`, the one source the landing's Coming
 * badges use), the partners and their marks (`provider-marks.ts` only), and the price line from the
 * price book (integer minor units through the landing's one money function). A Coming app shows no
 * price. Nothing ranks, rates or counts installs.
 */
import type { ReactNode } from "react";

import {
  ACADEMY_PLAN_IDS,
  type AcademyPlanId,
} from "@/src/functions/marketing/plan-facts.function";
import type { AppsStoreHomeSection } from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";
import type { PriceContext } from "@/src/constants/marketing/prices/resolve.constant";
import {
  addOnKey,
  priceLineText,
  storeFact,
  type StoreAt,
  type StoreEntry,
  type StoreFact,
  type StoreFactSource,
  type StoreShelves,
  type StoreStatus,
} from "@/src/constants/marketing/content/apps-store.constant";
import { storeAvailabilityIn } from "@/src/functions/apps-store/catalogue.function";
import {
  storeTagline,
  type StoreAppEntry,
} from "@/src/functions/apps-store/catalogue-model.function";
import type { StoreSearchIndex } from "@/src/functions/apps-store/search.function";
import {
  storeAppLine,
  storeSearchExamples,
  storeSearchIndex,
} from "@/src/functions/apps-store/search-data.function";

import { AppTile } from "../../kit/app-tile";
import { Status, type StatusKind } from "../../kit/base";
import { PROVIDER_MARKS, ProviderTile, type TileSize } from "../../kit/provider";
import {
  FACT_ICON,
  FactChip,
  PlanVariants,
  StoreCard,
  WorksWith,
  type PlanVariant,
  type StorePartnerView,
} from "./parts";
import type { StoreSearchCard, StoreSearchExample } from "./store-search";

const STATUS_KIND: Record<StoreStatus, StatusKind> = {
  live: "ok",
  beta: "beta",
  coming: "coming",
};

/** The plan the prices open on (the boards price on Pro), on every store page. */
export const FIRST_PLAN: AcademyPlanId = "pro";

/** The provider tile's size class for a tile of `px`. */
const markSize = (px: number): TileSize => (px >= 52 ? "lg" : px >= 36 ? "sm" : "xs");

/** The store's search over the shelves' apps, built once per page render. */
export interface StoreSearchData {
  /** Every app of the shelves as a result shows it, in the shelves' order. */
  cards: StoreSearchCard[];
  /** The catalogue's index of those apps (each also under the name the page shows). */
  index: StoreSearchIndex;
  /** The partners to try under the home's field, each with its own mark. */
  examples: StoreSearchExample[];
}

export interface StoreKit {
  /** The status chip: the icon and the word, never colour alone. */
  statusOf: (status: StoreStatus) => ReactNode;
  planName: (plan: AcademyPlanId) => string;
  /** The plans, in the price book's order, with their names (the plan picker's options). */
  plans: { key: AcademyPlanId; name: string }[];
  /** What the store can say about an app where the page is served: one answer, status and offers. */
  factSource: (app: StoreAppEntry) => StoreFactSource;
  /** An app's status where the page is served; null for an id the catalogue does not hold. */
  appStatus: (id: string) => StoreStatus | null;
  /** An app's name as the store says it: the section's name of an add-on, a provider's own name. */
  appName: (app: StoreAppEntry) => string;
  /** The app's tile (ours), its partner's mark, or nothing (the name stands alone). */
  tileOf: (app: StoreAppEntry, px: number) => ReactNode;
  /** "Works with" a card shows: every partner but the provider the app itself is. */
  partnersOf: (app: StoreAppEntry) => StorePartnerView[];
  factText: (fact: StoreFact) => string;
  /** The card's fact chip for every plan (one chip when every plan says the same). */
  factsOf: (app: StoreAppEntry) => ReactNode;
  /**
   * The store app card; `foot` is the Install hand-off of a priced add-on. A card of an app with a
   * page links to it (the whole card, or its name when the card carries an Install).
   */
  card: (app: StoreAppEntry, status: StoreStatus, foot?: ReactNode) => ReactNode;
  /** The address of an app's page (ACA-2605), or null: the app has no page yet. */
  appHref: (id: string) => string | null;
  /** The catalogue id of a shelf entry. */
  idOf: (entry: StoreEntry) => string;
  /**
   * The store's search (the home's band, the other pages' header): the shelves' apps in their
   * order, then any app the store lists that no shelf holds (`listed`, from `storeListedApps`), so
   * an app a category page shows can always be found.
   */
  search: (shelves: StoreShelves, listed?: readonly StoreAppEntry[]) => StoreSearchData;
}

export function makeStoreKit({
  section,
  apps,
  env,
  ctx,
  locale,
  appHref = () => null,
}: {
  section: AppsStoreHomeSection;
  /** Every app as the store's pages draw it (`storePageApps`). */
  apps: readonly StoreAppEntry[];
  /** The environment the page is served in (`storeEnv`). */
  env: StoreAt["env"];
  ctx: PriceContext;
  locale: string;
  /** The address of an app's page (`appPageHref`); without it no card links anywhere. */
  appHref?: (id: string) => string | null;
}): StoreKit {
  const lang = locale === "ar" ? "ar" : "en";
  const cardWords = section.cards;
  const appById = new Map(apps.map((a) => [a.id, a]));

  const statusOf = (status: StoreStatus) => (
    <Status kind={STATUS_KIND[status]}>{section.statusWords[status]}</Status>
  );
  const planName = (plan: AcademyPlanId) =>
    section.plans.find((p) => p.plan === plan)?.name ?? plan;
  const plans = ACADEMY_PLAN_IDS.map((plan) => ({ key: plan, name: planName(plan) }));
  const factSource = (app: StoreAppEntry): StoreFactSource => ({
    availability: storeAvailabilityIn(app, env),
    requirements: app.requirements,
  });
  const appStatus = (id: string): StoreStatus | null => {
    const app = appById.get(id);
    return app ? storeAvailabilityIn(app, env).status : null;
  };

  const appName = (app: StoreAppEntry): string =>
    app.ref.kind === "addOn"
      ? (section.addOnNames.find((n) => n.addOn === app.id)?.name ?? app.name[lang])
      : app.name.en;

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
      href={appHref(app.id) ?? undefined}
      more={fill(section.appPage.see, { name: appName(app) })}
      name={appName(app)}
      status={status === "live" ? undefined : statusOf(status)}
      tagline={storeTagline(app, status)[lang]}
      tile={tileOf(app, 56)}
      worksWith={<WorksWith label={cardWords.worksWith} partners={partnersOf(app)} />}
    />
  );

  const idOf = (entry: StoreEntry): string =>
    entry.kind === "connection" ? entry.id : addOnKey(entry.id);

  const search = (
    shelves: StoreShelves,
    listed: readonly StoreAppEntry[] = [],
  ): StoreSearchData => {
    /**
     * Every app of the shelves, in their order, as the search finds it: its catalogue id, the name
     * the page shows, its line in the page's language and the shelves' status (a Coming app shows
     * as Coming; a result never carries a sum of money).
     */
    const searchable = [...shelves.free, ...shelves.addOns, ...shelves.coming].map(
      (entry): StoreSearchCard => {
        const id = idOf(entry);
        const app = appById.get(id);
        return {
          id,
          name: app ? appName(app) : entry.kind === "connection" ? entry.name : id,
          tagline: storeAppLine(id, locale, entry.status),
          status: statusOf(entry.status),
        };
      },
    );

    // A listed app no shelf holds (a provider sold as an add-on, one included on some plans only),
    // with its status from the one status source.
    const onShelf = new Set(searchable.map((c) => c.id));
    for (const app of listed) {
      const status = appStatus(app.id);
      if (onShelf.has(app.id) || status === null) continue;
      searchable.push({
        id: app.id,
        name: appName(app),
        tagline: storeAppLine(app.id, locale, status),
        status: statusOf(status),
      });
    }

    const shown = searchable.map(({ id, name }) => ({ id, name }));
    /** The partners to try under the field, each with its own mark (none drawn where none exists). */
    const examples = storeSearchExamples(shown).map(({ key, name }): StoreSearchExample => ({
      key,
      name,
      mark: <ProviderTile entry={{ name, mark: PROVIDER_MARKS[key] ?? null }} size="xs" />,
    }));
    return { cards: searchable, index: storeSearchIndex(shown), examples };
  };

  return {
    statusOf,
    planName,
    plans,
    factSource,
    appStatus,
    appName,
    tileOf,
    partnersOf,
    factText,
    factsOf,
    card,
    appHref,
    idOf,
    search,
  };
}
