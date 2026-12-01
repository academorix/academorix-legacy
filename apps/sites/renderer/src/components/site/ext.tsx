import type { AnchorHTMLAttributes, ReactNode } from "react";

import { OUTBOUND_REL } from "@/src/functions/v2-view.function";

import type { SiteCtx } from "./ctx";
import { Ic } from "./icons";

/*
 * The one place a link that leaves the site is written (owner rule 1, 15 Nov 2026): the external
 * mark (an arrow leaving a box, 14 px, mirrored right to left) comes AFTER the link's words, the
 * link opens in a new tab with `rel` noopener, and a screen reader hears "opens in a new tab". A
 * link that stays on the site never goes through here. `scripts/check-external-links.mjs` fails the
 * lint when `target="_blank"` or the mark is written anywhere else. It is one of the sites' three
 * primitives in `packages/academorix/cli/src/core/scripts/check/check-pressables.script.mjs` (with `nav-link.tsx` and `site-button.tsx`): a
 * native link (Enter follows it), the brand's focus ring (`.ax :focus-visible`), and a required name
 * (`children`, or `label` for a picture or a card).
 */

/** The mark alone, for a line that says where a card's link goes ("Opens on Instagram"). */
export function ExtMark() {
  return <Ic className="st-xm" name="ext" size={14} />;
}

type Words = Pick<SiteCtx["v2"], "newTab">;

export function ExtLink({
  v2,
  href,
  className,
  label,
  rel = OUTBOUND_REL,
  mark = true,
  children,
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "target" | "rel" | "children"> & {
  /** The words of the page (`ctx.v2`): only `newTab` is read. */
  v2: Words;
  href: string;
  /** An accessible name that replaces the visible words (a picture or a card); "opens in a new tab" is added. */
  label?: string;
  /** `rel`: the academy's typed links carry ugc and nofollow; a store or a provider needs only noopener. */
  rel?: string;
  /** False for a link whose own picture or line already shows the mark (a card with an "Opens on" line). */
  mark?: boolean;
  children: ReactNode;
}) {
  return (
    <a
      {...rest}
      aria-label={label ? `${label} ${v2.newTab}` : undefined}
      className={className}
      href={href}
      rel={rel}
      target="_blank"
    >
      {children}
      {mark ? <ExtMark /> : null}
      {label ? null : <span className="sr"> {v2.newTab}</span>}
    </a>
  );
}
