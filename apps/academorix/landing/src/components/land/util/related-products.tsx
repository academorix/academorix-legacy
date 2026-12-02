/**
 * The end of a product page (owner review, 16 Nov: "Previous and Next feel like e-commerce or a
 * blog"): ONE row of plain related cards, then the page's own closing call. No previous / next
 * arrows, no direction words. The related pages are the other pages of the product bar's sibling
 * group, the ones after this page in the group's order (wrapping round), from the navigation
 * document so every page of a group agrees and every language reads its own words.
 *
 * `RelatedFor` is what every page section that used to draw `PrevNextFor` now draws; it renders
 * nothing for a page without a sibling group. Server component.
 */
import { cn } from "@heroui/styles";
import Link from "@/src/components/land/kit/page-link";

import { stripLocale, type Locale } from "@/src/functions/i18n/locale.function";
import { getNavigation, getSiteSettings } from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";
import { prevNextOf, barOf } from "@/src/functions/marketing/product-bar.function";

import { More } from "../kit/base";
import { offerValuesNow } from "../sections/founding/offer";

/** How many related cards the row shows. */
const RELATED = 3;

export interface RelatedLink {
  name: string;
  href: string;
  brief?: string;
}

export function RelatedProducts({
  id,
  heading,
  items,
  all,
  className,
}: {
  /** Anchor of the section; its heading takes `<id>-heading`. */
  id?: string;
  /** "Keep exploring Run the day". */
  heading: string;
  items: readonly RelatedLink[];
  /** The group's See all link, e.g. "Platform overview". */
  all?: RelatedLink;
  className?: string;
}) {
  const anchor = id ?? "keep-exploring";
  if (!items.length) return null;
  return (
    <section aria-labelledby={`${anchor}-heading`} className={cn("lk-next", className)} id={anchor}>
      <div className="ld-wrap">
        <div className="lk-next-head">
          <h2 id={`${anchor}-heading`}>{heading}</h2>
          {all ? <More href={all.href}>{all.name}</More> : null}
        </div>
        <div className="lk-next-grid lk-related-grid">
          {/* states: styled by `.lk-next-card` in land.css (hover, pressed, focus) */}
          {items.map((card) => (
            <Link className="lk-next-card" href={card.href} key={card.href}>
              <b>{card.name}</b>
              {card.brief ? <p>{card.brief}</p> : null}
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

type RelatedForProps = { path: string; locale: Locale; id?: string };

/**
 * The related cards of the page at `path` (with or without its locale prefix), in `locale`; null when
 * the product bar does not list the page. A plain async function (not a component): a section that
 * wraps the cards, or draws its own fallback, awaits it. Everything else draws `RelatedFor`.
 */
export async function relatedFor({ path, locale, id }: RelatedForProps) {
  const [nav, settings] = await Promise.all([getNavigation(locale), getSiteSettings(locale)]);
  const bars = nav.productBar ?? [];
  const own =
    prevNextOf(bars, path) ??
    prevNextOf(bars, bars.find((b) => stripLocale(b.href) === stripLocale(path))?.href ?? path);
  const page =
    barOf(bars, path) ??
    barOf(bars, bars.find((b) => stripLocale(b.href) === stripLocale(path))?.href ?? path);
  if (!own || !page) return null;
  const list = page.siblings;
  const at = list.findIndex((s) => s.href === page.href);
  // The pages after this one in the group, wrapping round, never this page itself.
  const others = [];
  for (let n = 1; n < list.length && others.length < RELATED; n += 1) {
    const s = list[(at + n) % list.length]!;
    others.push({ name: s.name, href: s.href, brief: s.brief ?? barOf(bars, s.href)?.brief });
  }
  // The founding offer's line carries tokens (plan, months, places): filled from the offer's
  // terms, never typed.
  const values = await offerValuesNow(locale);
  const items = others.map((card) =>
    card.brief?.includes("{") ? { ...card, brief: fill(card.brief, values) } : card,
  );
  return (
    <RelatedProducts
      all={{ name: own.all.name, href: own.all.href }}
      heading={fill(settings.land.next.heading, { group: own.group })}
      id={id}
      items={items}
    />
  );
}

/** The related row as a server component: `<RelatedFor path locale />` at the end of a page. */
export async function RelatedFor(props: RelatedForProps) {
  return relatedFor(props);
}
