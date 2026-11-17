/**
 * Previous / next sibling cards (PAGE-TYPES section 3 item 3; the kit's `prevnext` snippet,
 * LandModuleTemplate). They close a page's content, directly above the closing band: the sibling
 * before and after this page in its group (wrapping round), each with its one-line brief, and the
 * group's "See all" link.
 *
 * Pages pass the words; `siblingsAround(path)` in `lib/marketing/product-bar.ts` gives the group,
 * the two siblings and the See all target from the product bar's data. Server component.
 */
import { ArrowLeft, ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";

import { More } from "./base";

export interface PrevNextLink {
  name: string;
  href: string;
  /** The one-line job (the menus' brief). */
  brief?: string;
}

export function PrevNext({
  id,
  heading,
  previousLabel,
  nextLabel,
  prev,
  next,
  all,
  className,
}: {
  /** Anchor of the section; its heading takes `<id>-heading`. */
  id?: string;
  /** "Keep exploring Money and growth" (site copy `land.next.heading`, filled). */
  heading: string;
  /** "Previous" / "Next" (site copy `land.next`). */
  previousLabel: string;
  nextLabel: string;
  prev: PrevNextLink;
  next: PrevNextLink;
  /** The group's See all link, e.g. "All sports" → /sports. */
  all?: PrevNextLink;
  className?: string;
}) {
  const anchor = id ?? "keep-exploring";
  return (
    <section aria-labelledby={`${anchor}-heading`} className={cn("lk-next", className)} id={anchor}>
      <div className="ld-wrap">
        <div className="lk-next-head">
          <h2 id={`${anchor}-heading`}>{heading}</h2>
          {all ? <More href={all.href}>{all.name}</More> : null}
        </div>
        <div className="lk-next-grid">
          {/* states: styled by `.lk-next-card` in land.css (hover, pressed, focus) */}
          <Link className="lk-next-card" href={prev.href} rel="prev">
            <span className="lk-next-dir">
              {/* rtl-physical: mirrored with rtl:-scale-x-100 */}
              <ArrowLeft aria-hidden="true" className="rtl:-scale-x-100" />
              {previousLabel}
            </span>
            <b>{prev.name}</b>
            {prev.brief ? <p>{prev.brief}</p> : null}
          </Link>
          <Link className="lk-next-card is-next" href={next.href} rel="next">
            <span className="lk-next-dir">
              {nextLabel}
              {/* rtl-physical: mirrored with rtl:-scale-x-100 */}
              <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
            </span>
            <b>{next.name}</b>
            {next.brief ? <p>{next.brief}</p> : null}
          </Link>
        </div>
      </div>
    </section>
  );
}
