import Link from "fumadocs-core/link";
import type { Item } from "fumadocs-core/page-tree";

import { Pictogram } from "@/src/components/pictogram/pictogram";
import { COPY } from "@/src/constants/copy.constant";
import { isLang, langPath, type Lang } from "@/src/functions/i18n.function";
import { PAGE_ICONS, SECTION_ICONS } from "@/src/functions/nav-icons.function";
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
  icon: keyof typeof PAGE_ICONS | string;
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
        <Pictogram name={icon as never} size={20} />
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

function sectionOf(item: Item): string {
  // The URL carries the language (`/ar/safety/…`): the section is the segment after it.
  const [first, second] = item.url.split("/").filter(Boolean);
  return isLang(first) ? (second ?? "") : (first ?? "");
}

/** The sections of the Help Centre in nav order, with the title the nav shows in `lang`. */
function sections(lang: Lang) {
  const titles = new Map<string, string>();
  for (const node of source.getPageTree(lang).children) {
    if (node.type !== "folder") continue;
    const first = node.children.find((c): c is Item => c.type === "page");
    if (first && typeof node.name === "string") titles.set(sectionOf(first), node.name);
  }
  return Object.keys(SECTION_ICONS).map((slug) => ({
    slug,
    title: titles.get(slug) ?? slug,
    count: source.getPages(lang).filter((p) => p.slugs[0] === slug).length,
  }));
}

/** The home's grid: a card per section (icon, title, one line, "x articles"). */
export function SectionCards({ lang }: { lang: Lang }) {
  const copy = COPY[lang];
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {sections(lang).map((s) => (
        <Tile
          key={s.slug}
          href={langPath(`/${s.slug}`, lang)}
          icon={SECTION_ICONS[s.slug]}
          line={copy.sections[s.slug] ?? ""}
          meta={copy.parts.articles(s.count)}
          title={s.title}
        />
      ))}
    </div>
  );
}

/** A section's own page: its one line, then a card per article. */
export function SectionIndex({ lang, section }: { lang: Lang; section: string }) {
  const pages = source.getPages(lang).filter((p) => p.slugs[0] === section);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {pages.map((p) => (
        <Tile
          key={p.url}
          href={langPath(`/${p.slugs.join("/")}`, lang)}
          icon={PAGE_ICONS[p.slugs.join("/")] ?? SECTION_ICONS[section]}
          line={p.data.description ?? ""}
          title={p.data.title}
        />
      ))}
    </div>
  );
}

/** The title of a section in `lang`, for its page. */
export function sectionTitle(lang: Lang, section: string): string | undefined {
  return sections(lang).find((s) => s.slug === section)?.title;
}

export function isSection(slug: string | undefined): slug is string {
  return slug !== undefined && slug in SECTION_ICONS;
}
