/**
 * An app page of the Apps store at apps.academorix.com/app/<id> (ACA-2605; boards AppsStoreApp, Dark,
 * Ar and Phone P1-P3, example Own domain; apps/academorix/docs/src/internal/standards/ui.md "App page parts"). The parts, in order:
 *
 *   the store's header   the category menu and the store's search, the plan, the language, Sign in and
 *                        Book a demo (./chrome.tsx), as on the category page;
 *   the breadcrumb       Apps › the category › the app;
 *   the head             tile 104, the name (the page's h1), the maker and works-with, the lede and
 *                        three fact chips; beside it the price card;
 *   the gallery          the poster, the app's fragments and the catalogue's captured screenshots;
 *   the main column      what it does, what it reads and changes, if you remove it, questions and the
 *                        reviews row (no score, star or count before real reviews exist);
 *   the side column      price by plan, works with, who processes its data, before you add it;
 *   related apps         up to three cards of the same category, then the slab and the footer.
 *
 * Every fact comes from the catalogue when the page renders (`storeAppPage` in
 * `src/functions/apps-store/app-page.function.ts` with the Ops status record, for the environment the page is served in:
 * an app its pilot switch holds back there is Coming): the status (the one source of the landing's
 * Coming badges), the prices for each plan from the price book in integer minor units
 * through the landing's one money function, the partners, what it reads and changes (`DATA_KINDS`,
 * the words the install drawer shows) and who processes its data. The price card only displays the
 * price book's amount and hands off to the console's install drawer with the app's id; the store
 * never computes a first partial month. A Coming app has no price card and no price anywhere.
 * Every plan of the card has exactly one primary action (CTO ruling, 30 Nov; r5): while paid apps
 * can't be charged (`ADD_ON_BILLING_READY` off: the drawer refuses them as `billing_pending`) a priced
 * plan keeps the amount but offers no Add and no invoice line: it says plainly that paid apps are
 * coming and offers Ask for it, the page's request dialog with the app's name. Every other plan,
 * free connections and plans that include the app among them, offers Add to your academy, the
 * hand-off to the console (`line.install`), where the console says what the plan gives.
 *
 * Public and read only: no session, no tenant, nothing written.
 */
import {
  Ban,
  Bell,
  Brush,
  Calendar,
  CircleInfo,
  Code,
  Comment,
  CreditCard,
  Envelope,
  Eye,
  Globe,
  House,
  Key,
  LayoutCellsLarge,
  Lock,
  Pencil,
  Persons,
  Play,
  Receipt,
  ShieldCheck,
} from "@gravity-ui/icons";
import { Link } from "@heroui/react";
import Image from "next/image";
import { notFound } from "next/navigation";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { DEFAULT_LOCALE, type Locale } from "@/src/functions/i18n/locale.function";
import type {
  AppsStoreAppIcon,
  AppsStoreAppWords,
  AppsStoreHomeSection,
} from "@/src/constants/marketing/content";
import {
  priceLineText,
  storeEnv,
  storeShelves,
} from "@/src/constants/marketing/content/apps-store.constant";
import { HELP_CENTRE_URL } from "@/src/constants/marketing/content/collections.constant";
import { fill } from "@/src/constants/marketing/copy.constant";
import { PHOTOS, type PhotoMeta } from "@/src/functions/marketing/photos.function";
import { priceTable } from "@/src/constants/marketing/prices/book.constant";
import { defaultCurrencyFor } from "@/src/constants/marketing/prices/currency.constant";
import { resolveText, type PriceContext } from "@/src/constants/marketing/prices/resolve.constant";
import { price } from "@/src/constants/marketing/prices/tokens.constant";
import {
  appPageHref,
  appShots,
  generatedShots,
  permissionWord,
  storeAppPage,
  type PlanRow,
} from "@/src/functions/apps-store/app-page.function";
import { storePageApps } from "@/src/functions/apps-store/catalogue.function";
import catalogueFile from "@/src/functions/apps-store/catalogue.generated.json";
import { DATA_KINDS, type DataKind } from "@/src/functions/apps-store/catalogue-model.function";
import { storeListedApps } from "@/src/functions/apps-store/category.function";
import { storeOrigin, storeUrl } from "@/src/functions/apps-store/hosts.function.mjs";
import { getCatalogue } from "@/src/constants/website/catalogue.constant";
import { getStatusMap } from "@/src/functions/website/status.function";

import { Chip, More, Status, Title } from "../../kit/base";
import { Faq } from "../../kit/faq";
import { ExternalMark } from "../../kit/link";
import { Roll, Stagger } from "../../kit/motion";
import { hasPhoto, Photo } from "../../kit/photo";
import { Cta } from "../../kit/cta";
import { AppGallery, type GalleryFrame } from "./app-gallery";
import { CategoriesMenu, CategoryCrumbs } from "./category-client";
import { StoreFooter, StoreHeader, StoreRequestSlab, storeCategoryHref } from "./chrome";
import { FIRST_PLAN, makeStoreKit } from "./kit";
import { PlanVariants, StoreFragment, WorksWith, type PlanVariant } from "./parts";
import { StorePlan, StorePlanPicker } from "./plan";
import { StoreAskButton } from "./request-dialog";
import {
  StoreHeaderSearch,
  StoreSearchBrowse,
  StoreSearchProvider,
  StoreSearchResults,
} from "./store-search";

/** Each icon content may name on an app page (a closed set: content never draws one). */
const APP_ICON: Record<AppsStoreAppIcon, ComponentType<SVGProps<SVGSVGElement>>> = {
  globe: Globe,
  lock: Lock,
  brush: Brush,
  people: Persons,
  home: House,
  mail: Envelope,
  key: Key,
  receipt: Receipt,
  bell: Bell,
  calendar: Calendar,
  card: CreditCard,
  code: Code,
  shield: ShieldCheck,
  chat: Comment,
};

/** A named adult of the photo library: the library names the person only on an adult's portrait. */
function adultPhoto(id: string): boolean {
  if (!hasPhoto(id)) return false;
  const meta: PhotoMeta = PHOTOS[id];
  return meta.person !== undefined;
}

/** The outside service's name without the catalogue's note in brackets. */
const serviceName = (name: string): string => name.replace(/\s*\([^)]*\)\s*$/, "");

function IconSquare({ icon }: { icon: AppsStoreAppIcon }) {
  const I = APP_ICON[icon];
  return (
    <span aria-hidden="true" className="as-rule-ico">
      <I />
    </span>
  );
}

function SideCard({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="as-ap-side-card">
      <h2 className="as-ap-side-t" id={id}>
        {title}
      </h2>
      {children}
    </section>
  );
}

export async function AppsStoreApp({
  section,
  locale,
  words,
}: {
  section: AppsStoreHomeSection;
  locale: Locale;
  /** This app's words (`appPage.items`), found by the route from the address's id. */
  words: AppsStoreAppWords;
}) {
  const [record, { catalogue }] = await Promise.all([getStatusMap(), getCatalogue()]);
  // The environment the page is served in, read as the home and the category pages read it: an app
  // its pilot switch holds back there is Coming (no price card, no price anywhere).
  const env = storeEnv({
    ACADEMORIX_APP_ENV: process.env.ACADEMORIX_APP_ENV,
    NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
  });
  const ctx: PriceContext = { currency: defaultCurrencyFor(locale), table: priceTable(catalogue) };
  const prefix = locale === DEFAULT_LOCALE ? "" : `/${locale}`;
  const origin = storeOrigin(process.env.NEXT_PUBLIC_APPS_STORE_URL);
  const home = storeUrl("/", prefix, origin);
  const categoryHref = storeCategoryHref(prefix, origin);
  const apps = storePageApps(record);
  const appHref = appPageHref(section.appPage.items, prefix, origin);
  const kit = makeStoreKit({ section, apps, env, ctx, locale, appHref });

  const model = storeAppPage({ apps, id: words.app, env });
  if (!model) notFound();
  // The header's search finds every app the store lists, as on the category page.
  const search = kit.search(
    storeShelves(record, { env }),
    storeListedApps(apps, env).map((a) => a.entry),
  );

  const page = section.appPage;
  const { entry, status } = model.app;
  const lang = locale === "ar" ? "ar" : "en";
  const name = kit.appName(entry);
  const category = section.categories.items.find((c) => c.category === entry.category);
  const categoryName = category?.name ?? "";
  const list = new Intl.ListFormat(locale, { type: "conjunction" });
  const units = new Intl.ListFormat(locale, { type: "unit" });

  /* --------------------------------------------------------------------------- price card */

  const card = model.priceCard;
  // The one hand-off: the same address on every plan (the app id only); under it, who adds a priced
  // app, or, on a plan with no price, that the console shows what the plan gives and how to set it up.
  const addButton = (install: string, priced: boolean) => (
    <>
      <Cta
        block
        aria-label={fill(page.price.addNamed, { name })}
        href={install}
        track="cta.store.app.add"
      >
        {page.price.add}
        <ExternalMark />
      </Cta>
      <p className="as-ap-who">
        <strong>{page.price.opens}</strong> {priced ? page.price.who : page.price.setUp}
      </p>
    </>
  );
  const cardVariants = card
    ? card.plans.map((line): PlanVariant => {
        const planName = kit.planName(line.plan);
        if (line.price) {
          const amount = resolveText(price(line.price.amount), ctx);
          const per = fill(
            priceLineText(page.price.per[line.price.parts.line], line.price.parts, ctx),
            {
              plan: planName,
            },
          );
          return {
            plan: line.plan,
            text: `${amount} ${per} ${line.install ?? (line.ask ? "ask" : "")}`,
            node: (
              <>
                <p className="as-ap-amount">
                  <span className="as-ap-figure">
                    <Roll value={amount} />
                  </span>
                  <span className="as-ap-per">{per}</span>
                </p>
                {line.install ? (
                  addButton(line.install, true)
                ) : line.ask ? (
                  <>
                    <p className="as-ap-soon">
                      <CircleInfo aria-hidden="true" className="as-ap-soon-ico" />
                      <span>{page.price.soon}</span>
                    </p>
                    <StoreAskButton
                      label={page.price.ask}
                      named={fill(page.price.askNamed, { name })}
                      tool={name}
                    />
                  </>
                ) : null}
              </>
            ),
          };
        }
        const text = line.fact ? kit.factText(line.fact) : page.plans.contract;
        return {
          plan: line.plan,
          text: `${text} ${line.install ?? ""}`,
          node: (
            <>
              <p className="as-ap-amount as-ap-fact">
                <span>{text}</span>
              </p>
              {line.install ? addButton(line.install, false) : null}
            </>
          ),
        };
      })
    : [];
  // The invoice line only where a priced plan can be charged (never while paid apps are coming).
  const priced = card ? card.invoice : false;
  const cardNote = card
    ? [
        card.includedOn.length > 0
          ? fill(page.price.includedOn, { plans: list.format(card.includedOn.map(kit.planName)) })
          : "",
        priced ? page.price.invoice : "",
      ]
        .filter(Boolean)
        .join(" ")
    : "";

  const priceCard = card ? (
    <aside aria-label={page.plans.title} className="as-ap-card">
      <PlanVariants variants={cardVariants} />
      {cardNote ? <p className="as-ap-note">{cardNote}</p> : null}
    </aside>
  ) : (
    <div className="as-ap-card as-ap-card-coming">{kit.statusOf(status)}</div>
  );

  /* ------------------------------------------------------------------------------ gallery */

  const frames: GalleryFrame[] = [];
  const poster = words.poster;
  if (poster && adultPhoto(poster.photo)) {
    frames.push({
      key: "poster",
      caption: poster.caption,
      node: (
        <div className="as-ap-poster">
          <Photo
            className="as-ap-poster-photo"
            id={poster.photo}
            locale={locale}
            ratio="3 / 2"
            sizes="(max-width: 899px) 86vw, 560px"
          />
          {poster.video ? (
            // states: a HeroUI Link, which carries its own hover, press and focus ring
            <Link className="as-ap-play" href={poster.video}>
              <span aria-hidden="true" className="as-ap-play-dot">
                <Play />
              </span>
              {fill(page.gallery.watch, { caption: poster.caption })}
            </Link>
          ) : null}
        </div>
      ),
    });
  }
  for (const frame of words.frames) {
    frames.push({
      key: frame._key ?? frame.caption,
      caption: frame.caption,
      node: (
        <div className="as-stage as-ap-stage">
          <div className="as-stage-frag">
            <StoreFragment
              badge={(word) => <Status kind="ok">{word}</Status>}
              fragment={frame.fragment}
            />
          </div>
        </div>
      ),
    });
  }
  for (const shot of appShots(
    generatedShots(catalogueFile.entries, entry.id),
    locale,
    HELP_CENTRE_URL,
  )) {
    frames.push({
      key: shot.id,
      caption: shot.caption,
      node: (
        <div className="as-ap-shot">
          <Image
            unoptimized
            alt={shot.alt}
            className="as-ap-shot-light"
            height={900}
            sizes="(max-width: 899px) 86vw, 560px"
            src={shot.light}
            width={1440}
          />
          <Image
            unoptimized
            alt={shot.alt}
            className="as-ap-shot-dark"
            height={900}
            sizes="(max-width: 899px) 86vw, 560px"
            src={shot.dark}
            width={1440}
          />
        </div>
      ),
    });
  }

  /* ---------------------------------------------------------------------- reads and changes */

  const kindWords = (kinds: readonly DataKind[]): string =>
    units.format(kinds.map((k) => DATA_KINDS[k][lang]));
  const accessRows: { key: string; icon: ReactNode; label: string; text: string }[] =
    entry.access === "notBuilt"
      ? []
      : [
          {
            key: "reads",
            icon: <Eye />,
            label: page.access.reads,
            text: kindWords(entry.access.reads),
          },
          {
            key: "changes",
            icon: <Pencil />,
            label: page.access.changes,
            text: kindWords(entry.access.changes),
          },
          {
            key: "never",
            icon: <Ban />,
            label: page.access.never,
            text: kindWords(entry.access.never),
          },
        ].filter((r) => r.text !== "");

  /* --------------------------------------------------------------------------- side column */

  const rowText = (row: PlanRow): string => {
    if (row.kind === "price")
      return priceLineText(section.priceLines[row.parts.line], row.parts, ctx);
    if (row.kind === "free") return section.cards.free;
    if (row.kind === "included") return page.plans.included;
    if (row.kind === "contract") return page.plans.contract;
    return page.plans.notSold;
  };
  const partners = kit.partnersOf(entry);
  const who = permissionWord(entry.requirements.permission);
  const before: { key: string; icon: AppsStoreAppIcon; text: string }[] = words.before.map((b) => ({
    key: b._key ?? b.text,
    icon: b.icon,
    text: b.text,
  }));
  if (who) before.push({ key: "who", icon: "people", text: page.before[who] });
  if (priced) before.push({ key: "invoice", icon: "receipt", text: page.price.invoice });

  /* ------------------------------------------------------------------------------- related */

  const related = model.related.map((a) => ({
    key: a.entry.id,
    node: kit.card(a.entry, a.status),
  }));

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
                current={entry.category}
                items={menuItems}
                label={section.categoryPage.menu}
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
            label={section.categoryPage.crumbs}
            name={name}
            parent={{ name: categoryName, href: categoryHref(entry.category) }}
          />

          <div className="ld-wrap as-ap-top">
            <div className="as-ap-head">
              <div className="as-ap-tile">{kit.tileOf(entry, 104)}</div>
              <div className="as-ap-words">
                <Title as="h1" id="app-heading" size="h1">
                  {name}
                </Title>
                <p className="as-ap-by">
                  {entry.icon.kind === "app" ? <span>{section.cards.by}</span> : null}
                  {partners.length > 0 ? (
                    <WorksWith label={section.cards.worksWith} partners={partners} />
                  ) : words.ownLine ? (
                    <span>{words.ownLine}</span>
                  ) : null}
                </p>
                <p className="as-ap-lede">{words.lede}</p>
                <div className="as-ap-facts">
                  {words.facts.map((f) => (
                    <Chip icon={APP_ICON[f.icon]} key={f._key ?? f.text}>
                      {f.text}
                    </Chip>
                  ))}
                  {categoryName ? <Chip icon={LayoutCellsLarge}>{categoryName}</Chip> : null}
                </div>
              </div>
            </div>
            <div className="as-ap-buy">
              {card ? (
                <StorePlanPicker className="lg:hidden" label={section.bar.plan} plans={kit.plans} />
              ) : null}
              {priceCard}
            </div>
          </div>

          {frames.length > 0 ? (
            <div className="ld-wrap as-ap-band">
              <AppGallery
                drawn={page.gallery.drawn}
                frames={frames}
                label={fill(page.gallery.label, { name })}
                next={page.gallery.next}
                position={page.gallery.position}
                previous={page.gallery.previous}
              />
            </div>
          ) : null}

          <div className="ld-wrap as-ap-body">
            <div className="as-ap-main">
              {words.does.length > 0 ? (
                <section aria-labelledby="app-does" className="as-ap-part">
                  <h2 className="as-ap-h" id="app-does">
                    {page.does}
                  </h2>
                  <Stagger as="ul" className="as-ap-does">
                    {words.does.map((d) => (
                      <li className="as-ap-do" key={d._key ?? d.title}>
                        <IconSquare icon={d.icon} />
                        <h3 className="as-rule-t">{d.title}</h3>
                        <p className="as-rule-p">{d.body}</p>
                      </li>
                    ))}
                  </Stagger>
                </section>
              ) : null}

              <section aria-labelledby="app-access" className="as-ap-part">
                <h2 className="as-ap-h" id="app-access">
                  {page.access.title}
                </h2>
                {accessRows.length === 0 ? (
                  <p className="as-ap-notice">
                    <CircleInfo aria-hidden="true" />
                    <span>{page.access.notBuilt}</span>
                  </p>
                ) : (
                  <dl className="as-ap-access">
                    {accessRows.map((r) => (
                      <div className="as-ap-access-row" data-access={r.key} key={r.key}>
                        <dt>
                          <span className="as-ap-access-chip">
                            <span aria-hidden="true">{r.icon}</span>
                            {r.label}
                          </span>
                        </dt>
                        <dd>{r.text}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </section>

              <section aria-labelledby="app-removed" className="as-ap-part">
                <h2 className="as-ap-h" id="app-removed">
                  {page.removed}
                </h2>
                <p className="as-ap-notice">
                  <CircleInfo aria-hidden="true" />
                  <span>{words.removed}</span>
                </p>
              </section>

              {words.questions.length > 0 ? (
                <section aria-labelledby="app-questions" className="as-ap-part">
                  <h2 className="as-ap-h" id="app-questions">
                    {page.questions}
                  </h2>
                  <Faq
                    openFirst
                    group={`app-${entry.id}`}
                    items={words.questions.map((q) => ({ q: q.q, a: q.a }))}
                  />
                </section>
              ) : null}

              <section aria-labelledby="app-reviews" className="as-ap-part">
                <h2 className="as-ap-h" id="app-reviews">
                  {page.reviews.title}
                </h2>
                <p className="as-ap-notice">
                  <Comment aria-hidden="true" />
                  <span>{page.reviews.empty}</span>
                </p>
              </section>
            </div>

            <div className="as-ap-side">
              {model.planRows ? (
                <SideCard id="app-plans" title={page.plans.title}>
                  {words.priceNote ? <p className="as-ap-side-note">{words.priceNote}</p> : null}
                  <dl className="as-ap-plans">
                    {model.planRows.map((row) => (
                      <div className="as-ap-plan" data-row={row.plan} key={row.plan}>
                        <dt>{kit.planName(row.plan)}</dt>
                        <dd>{rowText(row)}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="as-ap-side-note">{page.plans.source}</p>
                </SideCard>
              ) : null}

              <SideCard id="app-works" title={section.cards.worksWith}>
                {partners.length > 0 ? (
                  <ul className="as-ap-partners">
                    {partners.map((p) => (
                      <li className="as-partner" key={p.key}>
                        {p.mark}
                        <span>{p.name}</span>
                        {p.status}
                      </li>
                    ))}
                  </ul>
                ) : words.partnersNote ? (
                  <>
                    <p className="as-ap-side-p">{words.partnersNote.body}</p>
                    <p className="as-ap-side-note">{words.partnersNote.note}</p>
                  </>
                ) : null}
              </SideCard>

              {entry.processing.length > 0 || entry.untracedProvider ? (
                <SideCard id="app-processing" title={page.processing.title}>
                  <dl className="as-ap-plans">
                    {entry.processing.map((p) => (
                      <div className="as-ap-plan" key={p.key}>
                        <dt>{serviceName(p.name)}</dt>
                        <dd>{page.processing.where[p.where]}</dd>
                      </div>
                    ))}
                    {entry.untracedProvider ? (
                      <div className="as-ap-plan">
                        <dt>{page.processing.untraced}</dt>
                        <dd>{page.processing.where.unconfirmed}</dd>
                      </div>
                    ) : null}
                  </dl>
                </SideCard>
              ) : null}

              {before.length > 0 ? (
                <SideCard id="app-before" title={page.before.title}>
                  <ul className="as-ap-before">
                    {before.map((b) => {
                      const I = APP_ICON[b.icon];
                      return (
                        <li key={b.key}>
                          <I aria-hidden="true" />
                          <span>{b.text}</span>
                        </li>
                      );
                    })}
                  </ul>
                </SideCard>
              ) : null}
            </div>
          </div>

          {related.length > 0 ? (
            <section aria-labelledby="app-related" className="ld-wrap as-ap-related">
              <div className="as-ap-related-head">
                <div>
                  <h2 className="as-ap-h" id="app-related">
                    {page.related.title}
                  </h2>
                  <p className="as-ap-side-p">
                    {fill(page.related.note, { category: categoryName })}
                  </p>
                </div>
                <More href={categoryHref(entry.category)} track="cta.store.app.category">
                  {page.related.all}
                </More>
              </div>
              <Stagger as="ul" className="as-grid3">
                {related.map((r) => (
                  <li key={r.key}>{r.node}</li>
                ))}
              </Stagger>
            </section>
          ) : null}
        </StoreSearchBrowse>
      </StoreSearchProvider>

      <StoreRequestSlab section={section} />
      <StoreFooter categoryHref={categoryHref} locale={locale} section={section} />
    </StorePlan>
  );
}
