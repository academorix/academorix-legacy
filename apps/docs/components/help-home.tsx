import Link from "fumadocs-core/link";

import { guideEntry, helpFolder, helpFolders, pageCount, type GuideEntry } from "@/lib/catalog";
import { COPY } from "@/lib/copy";
import { formatDay } from "@/lib/chrome-copy";
import { newGuides, POPULAR } from "@/lib/guides";
import { productBadge } from "@/lib/help-nav";
import { langPath, type Lang } from "@/lib/i18n";
import { MAP_GROUPS, plural, SHELL, type MapGroup } from "@/lib/shell-copy";
import { SUPPORT_URL } from "@/lib/site";

import { AiMark } from "./ai-mark";
import { HeroSearch } from "./hero-search";
import { LineIcon } from "./line-icons";
import { Pictogram, type HelpPictogram } from "./pictogram";
import { ProductMark } from "./product-mark";
import { ProductStageBadge } from "./status-badge";

/**
 * Each role page's picture: one treatment for the whole row (Help Centre style v2 "People"). Staff
 * photos and athletes' 3D heads are not in the help app yet, so every tile shows the role's brand
 * pictogram; the parent tile keeps the guardian pictogram by ruling (CTO 29 Nov), never a photo.
 */
const ROLE_PICTOGRAMS: Record<string, HelpPictogram> = {
  owner: "ui-home",
  admin: "ui-sliders",
  staff: "ui-me",
  "front-desk": "attendance",
  finance: "invoice",
  coach: "coach",
  medical: "ui-ok",
  parent: "guardian",
  athlete: "athlete",
};

/** A product folder of the menu with pages, for the product map. */
interface MapProduct {
  product: string;
  title: string;
  url: string;
  pages: number;
}

/** The menu's products that hold pages, by the map's groups (a group with none is left out). */
function productMap(lang: Lang): { group: MapGroup; products: MapProduct[] }[] {
  const byProduct = new Map(
    helpFolders(lang)
      .filter((f) => !f.path.includes("/"))
      .map((f) => [
        f.path,
        {
          product: f.path,
          title: f.title,
          url: langPath(`/${f.path}`, lang),
          pages: pageCount(f.folder),
        },
      ]),
  );
  return Object.entries(MAP_GROUPS).flatMap(([group, members]) => {
    const products = members.flatMap((p) => {
      const found = byProduct.get(p);
      return found ? [found] : [];
    });
    return products.length > 0 && isGroup(group) ? [{ group, products }] : [];
  });
}

function isGroup(value: string): value is MapGroup {
  return Object.hasOwn(MAP_GROUPS, value);
}

const entries = (paths: readonly string[], lang: Lang) =>
  paths.map((p) => guideEntry(p, lang)).filter((g): g is GuideEntry => g !== undefined);

/**
 * The help home (Help Centre style v2 "Home"; HelpHome and HelpHomeDark of redraw batch 1), drawn
 * inside the notebook layout with the sidebar folded away (the help stylesheet, `[data-help-home]`):
 * one hero field that searches (the same Fumadocs search dialog as the header and ⌘K) with the
 * questions to try (each opens the search page with its words); the product map as the page's one
 * Night stage, each product with its stage chip and page count, read from the menu; the role pages
 * in one tile treatment; the editor's Popular tasks beside What's new (lib/guides.ts: the Help Centre
 * keeps no analytics); and "Still need help?" with the page's one lime key, Contact support, on the
 * Zoho Desk request page. Every word from the catalogues; every look in the help stylesheet.
 */
export function HelpHome({ lang }: { lang: Lang }) {
  const copy = COPY[lang];
  const words = SHELL[lang].home;
  const roles = helpFolder("start/choose-your-role", lang)?.folder.children ?? [];
  const roleEntries = entries(
    roles.flatMap((node) => (node.type === "page" ? [node.url] : [])),
    lang,
  );
  const products = new Map(
    helpFolders(lang)
      .filter((f) => !f.path.includes("/"))
      .map((f) => [f.path, f.title]),
  );
  const news = newGuides().flatMap(({ path, date }) => {
    const entry = guideEntry(path, lang);
    return entry ? [{ entry, date }] : [];
  });
  return (
    <div className="help-home not-prose">
      <section aria-labelledby="help-home-title" className="help-hero">
        <p className="help-kicker">
          <span aria-hidden className="help-tick" />
          {words.eyebrow}
        </p>
        <h1 className="help-display-title help-home-title" id="help-home-title">
          {copy.heroTitle}
        </h1>
        <p className="help-lede">{words.lede}</p>
        <HeroSearch label={words.ask} />
        <div className="help-try">
          <span>{words.try}</span>
          {words.tries.map((q) => (
            <a
              className="help-pill"
              href={`${langPath("/search", lang)}?q=${encodeURIComponent(q)}`}
              key={q}
            >
              {q}
            </a>
          ))}
        </div>
        <p className="help-note">
          <AiMark />
          {words.note}
        </p>
      </section>

      <section aria-labelledby="help-map-title" className="help-night">
        <p className="help-kicker">
          <span aria-hidden className="help-tick" />
          {words.mapEyebrow}
        </p>
        <h2 className="help-display2" id="help-map-title">
          {words.mapLead} <span className="help-display2-mark">{words.mapMark}</span>
        </h2>
        <p className="help-night-lede">{words.mapLede}</p>
        <div className="help-map">
          {productMap(lang).map(({ group, products: list }) => (
            <div className="help-map-group" key={group}>
              <h3>{words.groups[group]}</h3>
              {list.map((p) => (
                <Link className="help-map-product" href={p.url} key={p.product}>
                  <span className="help-map-glyph">
                    <ProductMark product={p.product} />
                  </span>
                  <span className="help-map-text">
                    <span className="help-map-name">{p.title}</span>
                    <span className="help-map-line">{SHELL[lang].sideLines[p.product]}</span>
                    <span className="help-map-facts">
                      <ProductStageBadge badge={productBadge(p.product)} lang={lang} />
                      <span>{plural(words.pages, p.pages, lang)}</span>
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          ))}
        </div>
      </section>

      {roleEntries.length > 0 ? (
        <section aria-labelledby="help-roles-title" className="help-home-section">
          <p className="help-kicker">
            <span aria-hidden className="help-tick" />
            {words.rolesEyebrow}
          </p>
          <h2 className="help-home-h2" id="help-roles-title">
            {words.rolesTitle}
          </h2>
          <ul className="help-roles">
            {roleEntries.map((r) => {
              const slug = r.path.split("/").pop() ?? "";
              return (
                <li key={r.path}>
                  <Link className="help-role" href={r.url}>
                    <span className="help-role-pic">
                      <Pictogram name={ROLE_PICTOGRAMS[slug] ?? "ui-me"} />
                    </span>
                    <span className="help-role-title">{r.title}</span>
                    <span className="help-role-line">{r.description}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section className="help-home-two">
        <div>
          <h2 className="help-home-h2">{words.popularTitle}</h2>
          <ul className="help-home-list">
            {entries(POPULAR, lang)
              .slice(0, 4)
              .map((g) => (
                <li key={g.path}>
                  <Link className="help-home-row" href={g.url}>
                    <span className="help-home-tile">
                      <ProductMark product={g.product} />
                    </span>
                    <span className="help-home-grow">
                      {g.title}
                      <span className="help-home-sub">{products.get(g.product)}</span>
                    </span>
                    <LineIcon className="help-home-end" name="chevronEnd" />
                  </Link>
                </li>
              ))}
          </ul>
        </div>
        {news.length > 0 ? (
          <div>
            <h2 className="help-home-h2">{words.newsTitle}</h2>
            <ul className="help-home-list">
              {news.slice(0, 4).map(({ entry, date }) => (
                <li key={entry.path}>
                  <Link className="help-home-row" href={entry.url}>
                    <time className="help-home-when" dateTime={date}>
                      {formatDay(date, lang)}
                    </time>
                    <span className="help-home-chip">{products.get(entry.product)}</span>
                    <span className="help-home-grow">{entry.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="help-still-title" className="help-still">
        <div className="help-still-text">
          <h2 className="help-home-h2" id="help-still-title">
            {words.helpTitle}
          </h2>
          <p>{words.helpBody}</p>
        </div>
        <a className="help-cta" href={SUPPORT_URL}>
          <LineIcon name="send" />
          {copy.contact}
        </a>
      </section>
    </div>
  );
}
