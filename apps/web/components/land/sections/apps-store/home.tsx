/**
 * `appsStoreHome` — the Apps store home at apps.academorix.com (ACA-2603, board AppsStore F1,
 * "Shelves under an ink band"): the store's bar (Apps, Sign in, Start your trial, Book a demo),
 * the ink band (the night tone) with the title and the search, the seven categories, the three
 * shelves built on facts (free to connect; add-ons on your invoice, priced for a chosen plan;
 * coming because academies asked), the request band and the store's fine print.
 *
 * STRUCTURE. The page is drawn with the landing's frame and kit (`Section`, `Title`, `Status`,
 * `Cta`), HeroUI and theme tokens; the look of the AppsStoreHome boards (the hero picture and its
 * panel, the shelf cards, the spotlights, the app icon family, the partner marks) is the store
 * home's visual wave. The search (`store-search.tsx`, wave a3) finds an app by its name, its
 * partner, another spelling of the partner or a word for what it does, in English or Arabic, over
 * the catalogue's index of the apps the shelves hold (`lib/apps-store/search-data.ts`).
 *
 * Install (ACA-2606): a priced Live or Beta add-on carries an Install link to the console's app drawer
 * (`/apps/<appId>`, the id only: `lib/apps-store/install.ts`); a Coming app never shows one.
 *
 * Facts come from the catalogue when the page renders (`lib/marketing/content/apps-store.ts`), for
 * the environment the page is served in (an app its pilot switch holds back is Coming): no shelf,
 * status or price is ever written in content, and nothing ranks, rates or counts installs. Every
 * word is the section's; provider and plan names are product names.
 *
 * The store is its own site: links back to the landing are absolute (a relative address on the
 * store host would open a store page), and the landing's header and footer step aside
 * (`PlainShell bare`) for the store's own bar and fine print.
 */
import { Link } from "@heroui/react";
import { installOffer, storeShowsInstall } from "@academorix/domain";

import { ACADEMY_PLAN_IDS, type AcademyPlanId } from "@/lib/marketing/plan-facts";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/locale";
import type { AppsStoreHomeSection } from "@/lib/marketing/content";
import { priceTable } from "@/lib/marketing/prices/book";
import { defaultCurrencyFor } from "@/lib/marketing/prices/currency";
import type { PriceContext } from "@/lib/marketing/prices/resolve";
import { SITE_URL } from "@/lib/marketing/site";
import {
  addOnKey,
  pricedOn,
  priceLineText,
  storeEnv,
  storeShelves,
  type StoreEntry,
  type StoreStatus,
} from "@/lib/marketing/content/apps-store";
import { storeOrigin, storeUrl } from "@/lib/apps-store/hosts.mjs";
import { storeInstallHref } from "@/lib/apps-store/install";
import { storeAppLine, storeSearchExamples, storeSearchIndex } from "@/lib/apps-store/search-data";
import { getCatalogue } from "@/lib/website/catalogue";
import { getStatusMap } from "@/lib/website/status";

import { Section, Status, Title, type StatusKind } from "../../kit/base";
import { Cta } from "../../kit/cta";
import { PROVIDER_MARKS, ProviderTile } from "../../kit/provider";
import { PlainShell } from "../../shell/plain-shell";
import { PlanPrices } from "./plan-prices";
import { StoreSearch, type StoreSearchCard, type StoreSearchExample } from "./store-search";

const STATUS_KIND: Record<StoreStatus, StatusKind> = {
  live: "ok",
  beta: "beta",
  coming: "coming",
};

/** A landing address as an absolute one: on the store host a relative address is a store page. */
const onLanding = (href: string): string =>
  href.startsWith("/") && !href.startsWith("//") ? `${SITE_URL}${href}` : href;

/** The plan the add-on shelf opens on (the board prices on Pro). */
const FIRST_PLAN: AcademyPlanId = "pro";

export async function AppsStoreHome({
  section,
  locale,
}: {
  section: AppsStoreHomeSection;
  locale: Locale;
}) {
  const [record, { catalogue }] = await Promise.all([getStatusMap(), getCatalogue()]);
  // The environment the page is served in: an app its pilot switch holds back there is Coming
  // (never on a priced shelf), read by the same status source as the catalogue.
  const shelves = storeShelves(record, {
    env: storeEnv({
      ACADEMORIX_APP_ENV: process.env.ACADEMORIX_APP_ENV,
      NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
    }),
  });
  const ctx: PriceContext = { currency: defaultCurrencyFor(locale), table: priceTable(catalogue) };
  const prefix = locale === DEFAULT_LOCALE ? "" : `/${locale}`;
  const home = storeUrl("/", prefix, storeOrigin(process.env.NEXT_PUBLIC_APPS_STORE_URL));
  const anchor = section.anchor ?? section._key;
  const s = section.shelves;

  const nameOf = (entry: StoreEntry): string =>
    entry.kind === "connection"
      ? entry.name
      : (section.addOnNames.find((n) => n.addOn === addOnKey(entry.id))?.name ?? entry.id);
  const statusOf = (status: StoreStatus) => (
    <Status kind={STATUS_KIND[status]}>{section.statusWords[status]}</Status>
  );
  const planName = (plan: AcademyPlanId) =>
    section.plans.find((p) => p.plan === plan)?.name ?? plan;

  const panels = ACADEMY_PLAN_IDS.map((plan) => {
    const priced = pricedOn(shelves.addOns, plan);
    const name = planName(plan);
    return {
      key: plan,
      note: s.addOns.note.replace("{plan}", name),
      node:
        priced.length === 0 ? (
          <p className="text-muted">{s.addOns.empty.replace("{plan}", name)}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {priced.map(({ addOn, parts }) => {
              // The Install hands off to the console's drawer with the app's id only (ACA-2606).
              const install = storeShowsInstall(addOn.status, installOffer(addOn.id, plan))
                ? storeInstallHref(addOnKey(addOn.id))
                : null;
              return (
                <li key={addOn.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-semibold">{nameOf(addOn)}</span>
                  {statusOf(addOn.status)}
                  <span className="text-muted">
                    {priceLineText(section.priceLines[parts.line], parts, ctx)}
                  </span>
                  {install ? (
                    // states: a HeroUI Link, which carries its own hover, press and focus ring
                    <Link
                      aria-label={s.addOns.installNamed.replace("{name}", nameOf(addOn))}
                      className="font-semibold"
                      href={install}
                    >
                      {s.addOns.install}
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ),
    };
  });

  /**
   * Every app of the shelves, in their order, as the search finds it: its catalogue id, the name
   * the page shows, its line in the page's language and the shelves' status (a Coming app shows as
   * Coming; a result never carries a sum of money).
   */
  const searchable: StoreSearchCard[] = [...shelves.free, ...shelves.addOns, ...shelves.coming].map(
    (entry) => {
      const id = entry.kind === "connection" ? entry.id : addOnKey(entry.id);
      return {
        id,
        name: nameOf(entry),
        tagline: storeAppLine(id, locale),
        status: statusOf(entry.status),
      };
    },
  );
  const shown = searchable.map(({ id, name }) => ({ id, name }));
  const examples: StoreSearchExample[] = storeSearchExamples(shown).map(({ key, name }) => ({
    key,
    name,
    mark: <ProviderTile entry={{ name, mark: PROVIDER_MARKS[key] ?? null }} size="xs" />,
  }));

  const list = (entries: readonly StoreEntry[]) => (
    <ul className="flex flex-col gap-2">
      {entries.map((entry) => (
        <li
          key={`${entry.kind}:${entry.id}`}
          className="flex flex-wrap items-center gap-x-3 gap-y-1"
        >
          <span className="font-semibold">{nameOf(entry)}</span>
          {statusOf(entry.status)}
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <PlainShell bare />
      {/* Every action stays at every width; on a phone they wrap onto their own row. */}
      <nav
        aria-label={section.bar.label}
        className="ld-wrap flex flex-wrap items-center gap-3 py-3"
      >
        {/* states: a HeroUI Link, which carries its own hover, press and focus ring */}
        <Link className="font-semibold" href={home}>
          {section.bar.home}
        </Link>
        <span className="ms-auto flex flex-wrap items-center gap-2">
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
            href={onLanding(section.bar.startTrial.href)}
            size="sm"
            track="cta.store.startTrial"
            variant="secondary"
            volt={false}
          >
            {section.bar.startTrial.label}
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

      {/* The ink band: the store's title and its search on the night tone. */}
      <Section ownHead head={false} id={anchor} section={section} tone="night">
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
      </Section>

      <Section tight section={{ _key: "categories", title: section.categories.title }}>
        <ul className="flex flex-col gap-2">
          {section.categories.items.map((c) => (
            <li key={c.category} className="flex flex-col">
              <span className="font-semibold">{c.name}</span>
              <span className="text-muted">{c.lede}</span>
            </li>
          ))}
        </ul>
      </Section>

      {shelves.free.length > 0 ? (
        <Section tight section={{ _key: "free", title: s.free.title, lede: s.free.note }}>
          {list(shelves.free)}
        </Section>
      ) : null}

      {shelves.addOns.length > 0 ? (
        <Section tight section={{ _key: "add-ons", title: s.addOns.title }}>
          <PlanPrices
            initial={FIRST_PLAN}
            label={s.addOns.planLabel}
            panels={panels}
            plans={ACADEMY_PLAN_IDS.map((plan) => ({ key: plan, name: planName(plan) }))}
          />
        </Section>
      ) : null}

      {shelves.coming.length > 0 ? (
        <Section tight section={{ _key: "coming", title: s.coming.title, lede: s.coming.note }}>
          {list(shelves.coming)}
        </Section>
      ) : null}

      <Section
        tight
        section={{ _key: "request", title: section.request.title, lede: section.request.body }}
      >
        <Cta href={section.request.action.href} track="cta.store.request" variant="secondary">
          {section.request.action.label}
        </Cta>
      </Section>

      {/* Not a <footer>: the bare plain shell hides every footer of the page (styles/land/flows.css). */}
      <div className="ld-wrap flex flex-col gap-1 py-6 text-muted">
        <p>{section.footer.worksWith}</p>
        <p>{section.footer.prices}</p>
      </div>
    </>
  );
}
