import { CircleCheckFill } from "@gravity-ui/icons";
import Link from "fumadocs-core/link";

import { guideEntry, helpFolder, helpFolders, pageCount, type GuideEntry } from "@/lib/catalog";
import { COPY } from "@/lib/copy";
import { formatDay } from "@/lib/chrome-copy";
import { newGuides, POPULAR } from "@/lib/guides";
import { productBadge } from "@/lib/help-nav";
import { langPath, type Lang } from "@/lib/i18n";
import { rolePathSteps } from "@/lib/role-path-facts";
import { MAP_GROUPS, plural, SHELL, type MapGroup } from "@/lib/shell-copy";
import { SUPPORT_URL } from "@/lib/site";
import { source } from "@/lib/source";

import { AiMark } from "./ai-mark";
import { HeroSearch } from "./hero-search";
import { LineIcon } from "./line-icons";
import { Pictogram } from "./pictogram";
import { ProductMark } from "./product-mark";
import { ProductStageBadge } from "./status-badge";

/**
 * Each role page's picture (Help Centre style v2 "People"; HelpV2Home): staff roles show a
 * fictional staff member's official photo, round, with no tick on a role tile; the athlete shows
 * the 3D character's head; the parent keeps the brand guardian pictogram by ruling (CTO 29 Nov: no
 * realistic guardian photo as a profile picture). The pictures are decorative (the tile's words
 * name the role), from the design repository's cast (public/people/; sources in apps/docs/README.md).
 */
const ROLE_PHOTOS: Record<string, string> = {
  owner: "/people/staff-khalid.webp",
  admin: "/people/staff-mariam.webp",
  staff: "/people/staff-dalia.webp",
  "front-desk": "/people/staff-noor.webp",
  finance: "/people/staff-yusuf.webp",
  coach: "/people/staff-omar.webp",
  medical: "/people/staff-leila.webp",
  athlete: "/people/athlete-layla-head.webp",
};

/** The support person on "Still need help?": the official photo with the verified mark. */
const SUPPORT_PHOTO = "/people/support-qossai.webp";

/** A role tile's picture: the role's photo, or the guardian pictogram for the parent. */
function RolePicture({ slug }: { slug: string }) {
  const photo = ROLE_PHOTOS[slug];
  return (
    <span className="help-role-pic" data-photo={photo ? true : undefined}>
      {photo ? (
        <img alt="" decoding="async" height={56} loading="lazy" src={photo} width={56} />
      ) : (
        <Pictogram name="guardian" />
      )}
    </span>
  );
}

/** "7 pages · about 45 min" from the role page's own path, or nothing when it has none. */
async function roleFoot(path: string, lang: Lang): Promise<string | undefined> {
  const page = source.getPage(path.split("/").filter(Boolean), lang);
  if (!page) return undefined;
  const steps = rolePathSteps(await page.data.getText("raw")).filter((s) =>
    source.getPage(s.href.split("/").filter(Boolean), lang),
  );
  if (steps.length === 0) return undefined;
  const words = SHELL[lang].home;
  const minutes = steps.reduce((sum, s) => sum + s.minutes, 0);
  return `${plural(words.pages, steps.length, lang)} · ${plural(words.aboutMinutes, minutes, lang)}`;
}

/** A home section's head: its eyebrow and title, and its action link at the end. */
function SectionHead({
  id,
  eyebrow,
  title,
  link,
}: {
  id: string;
  eyebrow?: string;
  title: string;
  link?: { href: string; label: string };
}) {
  return (
    <div className="help-home-head">
      <div>
        {eyebrow ? (
          <p className="help-kicker">
            <span aria-hidden className="help-tick" />
            {eyebrow}
          </p>
        ) : null}
        <h2 className="help-home-h2" id={id}>
          {title}
        </h2>
      </div>
      {link ? (
        <Link className="help-home-action" href={link.href}>
          {link.label}
          <LineIcon name="chevronEnd" />
        </Link>
      ) : null}
    </div>
  );
}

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
 * in one tile treatment (staff photos, the athlete's 3D head, the parent's pictogram), each with
 * its path's page count and minutes when the role page has a path, and "Which role am I?" to the
 * Roles page; the editor's Popular tasks ("More popular tasks" to the search page's start lists)
 * beside What's new (lib/guides.ts: the Help Centre keeps no analytics); and "Still need help?"
 * with the support person's official photo and verified mark and the page's one lime key, Contact
 * support, on the Zoho Desk request page. Every word from the catalogues; every look in the help
 * stylesheet.
 */
export async function HelpHome({ lang }: { lang: Lang }) {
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
  const feet = new Map(
    await Promise.all(
      roleEntries.map(async (r) => [r.path, await roleFoot(r.path, lang)] as const),
    ),
  );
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
          <SectionHead
            eyebrow={words.rolesEyebrow}
            id="help-roles-title"
            link={{
              href: langPath("/academorix/settings-and-roles/roles", lang),
              label: words.rolesLink,
            }}
            title={words.rolesTitle}
          />
          <ul className="help-roles">
            {roleEntries.map((r) => {
              const slug = r.path.split("/").pop() ?? "";
              const foot = feet.get(r.path);
              return (
                <li key={r.path}>
                  <Link className="help-role" href={r.url}>
                    <RolePicture slug={slug} />
                    <span className="help-role-title">{r.title}</span>
                    <span className="help-role-line">{r.description}</span>
                    {foot ? <span className="help-role-foot">{foot}</span> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <div className="help-home-two">
        <section aria-labelledby="help-popular-title">
          <SectionHead
            id="help-popular-title"
            link={{ href: langPath("/search", lang), label: words.popularLink }}
            title={words.popularTitle}
          />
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
        </section>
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
      </div>

      <section aria-labelledby="help-still-title" className="help-still">
        <span className="help-still-person">
          <img
            alt={words.supportPhoto}
            decoding="async"
            height={56}
            loading="lazy"
            src={SUPPORT_PHOTO}
            width={56}
          />
          <CircleCheckFill aria-hidden className="help-verified" />
        </span>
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
