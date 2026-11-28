import Link from "fumadocs-core/link";

import { Pictogram, type HelpPictogram } from "@/components/pictogram";
import { helpFolder } from "@/lib/catalog";
import { COPY } from "@/lib/copy";
import { PRODUCT_SLUGS } from "@/lib/guides";
import { langPath, type Lang } from "@/lib/i18n";
import { folderIcon, PAGE_ICONS } from "@/lib/nav-icons";
import { source } from "@/lib/source";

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
    <Link
      className="flex gap-4 rounded-[6px] border border-fd-border bg-(--surface) p-4 no-underline transition-colors hover:bg-[color-mix(in_oklab,var(--accent)_8%,var(--surface))] focus-visible:outline-2 focus-visible:outline-fd-ring"
      href={href}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[6px] bg-(--accent-soft) text-(--accent-soft-foreground)">
        <Pictogram name={icon} size={20} />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="font-semibold text-fd-foreground">{title}</span>
        <span className="text-sm text-fd-muted-foreground">{line}</span>
        {meta ? (
          <span className="text-xs text-fd-muted-foreground tabular-nums">{meta}</span>
        ) : null}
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
    <div className="grid gap-4 sm:grid-cols-2">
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
    <div className="grid gap-4 sm:grid-cols-2">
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
