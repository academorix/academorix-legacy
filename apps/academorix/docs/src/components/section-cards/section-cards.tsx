import Link from "fumadocs-core/link";

import { Pictogram, type HelpPictogram } from "@/src/components/pictogram/pictogram";
import { helpFolder } from "@/src/constants/catalog.constant";
import { COPY } from "@/src/constants/copy.constant";
import { PRODUCT_SLUGS } from "@/src/functions/guides.function";
import { langPath, type Lang } from "@/src/functions/i18n.function";
import { folderIcon, PAGE_ICONS } from "@/src/functions/nav-icons.function";
import { source } from "@/src/functions/source.function";

/** A card on the surface (surface ladder): one edge, no shadow, a tint on hover. */
function Tile({
  href,
  icon,
  title,
  line,
  meta,
}: {
  href: string;
  icon: HelpPictogram;
  title: string;
  line: string;
  meta?: string;
}) {
  return (
    <Link className="help-tile" href={href}>
      <span className="help-tile-pic">
        <Pictogram name={icon} />
      </span>
      <span className="help-tile-text">
        <span className="help-tile-title">{title}</span>
        <span className="help-tile-line">{line}</span>
        {meta ? <span className="help-tile-meta">{meta}</span> : null}
      </span>
    </Link>
  );
}

/** The pages under a folder path (`start` or `start/privacy`) in `lang`, in the menu's order. */
function pagesUnder(path: string, lang: Lang) {
  const prefix = path.split("/");
  return source
    .getPages(lang)
    .filter((p) => p.slugs.length > prefix.length && prefix.every((s, i) => p.slugs[i] === s));
}

/** The home's grid: a card per product (icon, title, one line, "x articles"). */
export function SectionCards({ lang }: { lang: Lang }) {
  const copy = COPY[lang];
  return (
    <div className="help-tile-grid">
      {PRODUCT_SLUGS.map((slug) => (
        <Tile
          href={langPath(`/${slug}`, lang)}
          icon={folderIcon(slug) ?? "ui-info"}
          key={slug}
          line={copy.products[slug] ?? ""}
          meta={copy.parts.articles(pagesUnder(slug, lang).length)}
          title={helpFolder(slug, lang)?.title ?? slug}
        />
      ))}
    </div>
  );
}

/** A product's or a section's own page: a card per article under it. */
export function SectionIndex({ lang, path }: { lang: Lang; path: string }) {
  return (
    <div className="help-tile-grid">
      {pagesUnder(path, lang).map((p) => (
        <Tile
          href={langPath(`/${p.slugs.join("/")}`, lang)}
          icon={PAGE_ICONS[p.slugs.join("/")] ?? folderIcon(path) ?? "ui-info"}
          key={p.url}
          line={p.data.description ?? ""}
          title={p.data.title}
        />
      ))}
    </div>
  );
}

/** The title of a product or section folder in `lang`, for its page. */
export function sectionTitle(lang: Lang, path: string): string | undefined {
  return helpFolder(path, lang)?.title;
}
