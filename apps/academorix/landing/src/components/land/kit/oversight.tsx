/**
 * Academorix Oversight's identity (boards LandOversightIdentityP1..P2, 15 Nov late; the product
 * family's rules in the canvas's brand-family/README.md): Oversight is "signed by Academorix". It
 * carries its glyph (a sight held over the three speed bars: reading the numbers, not the people),
 * the word OVERSIGHT and the signature "by Academorix". The nine-tile square and the
 * "Academorix | Oversight" lockup are retired. Never an authority's emblem, flag, crest or seal;
 * the Beta chip sits outside the lockup's clear space.
 *
 * - `OversightPictogram`  the glyph alone (a menu row, a card, the product bar); one ink, no tile
 * - `OversightLockup`     glyph · OVERSIGHT · by Academorix (one line, or stacked on its sign-in)
 * - `OversightCard`       the banner card in each placement: `band` (the Product menu's
 *                         second-product band), `row` (the phone menu), `tile` (the home product
 *                         band), `card` (the solutions index), `link` (the footer: words only)
 *
 * Words come from the caller (site copy or the section): this file holds none. The artwork is the
 * brand family's own files (./family), drawn on paper or night by the theme.
 */
import { cn } from "@heroui/styles";
import Link from "@/src/components/land/kit/page-link";
import type { ReactNode } from "react";

import { MoreLabel, Status } from "./base";
import { FamilyGlyph, FamilyLockup } from "./family";

/** The glyph alone, one ink (graphite on paper, chalk on night). Decorative: words carry the name. */
export function OversightPictogram({
  size = 24,
  className,
}: {
  /** Side in px (16 to 72 on the board; exactly 16 and 32 use the 16-grid drawing). */
  size?: number;
  className?: string;
}) {
  return <FamilyGlyph className={cn("lk-ovs-pic", className)} product="oversight" size={size} />;
}

export type OversightLockupSize = "sm" | "md" | "lg";

/** The product word's cap height in px for each lockup size (one line smallest 16, stacked 20). */
const CAP: Record<OversightLockupSize, number> = { sm: 16, md: 20, lg: 28 };

/**
 * The lockup: glyph, OVERSIGHT, then the signature "by Academorix" (the brand family's artwork,
 * Latin in every language). `label` is its accessible name ("Academorix Oversight").
 */
export function OversightLockup({
  label,
  size = "md",
  stacked,
  className,
}: {
  /** Kept for callers of the retired lockup: the word is part of the artwork now. */
  word?: string;
  /** Accessible name of the whole lockup (site copy `land.oversight.label`). */
  label: string;
  size?: OversightLockupSize;
  /** The stacked form (its sign-in): the signature under the word. */
  stacked?: boolean;
  /** Kept for callers of the retired lockup: the glyph is always part of the lockup. */
  pictogram?: boolean;
  className?: string;
}) {
  return (
    <FamilyLockup
      className={cn("lk-ovs-lockup", className)}
      form={stacked ? "stacked" : "horizontal"}
      label={label}
      product="oversight"
      size={stacked ? Math.max(CAP[size], 20) : CAP[size]}
    />
  );
}

export type OversightPlacement = "band" | "row" | "tile" | "card" | "link";

/**
 * The banner card, one design in five places. Always the lockup or the pictogram with the name in
 * words, the status chip and one action ("Request a briefing"); never a trial, a price or a figure.
 * The whole card is one link (`href`), so the action is drawn as words inside it.
 */
export function OversightCard({
  placement,
  href,
  word,
  label,
  title,
  body,
  badge,
  action,
  note,
  aside,
  headingLevel = "p",
  className,
}: {
  placement: OversightPlacement;
  href: string;
  /** Lockup words (site copy `land.oversight`). */
  word: string;
  label: string;
  /** A promise line in the display face (`tile`), or the name in words (`row`, `card`). */
  title?: string;
  /** One line: who it is for and what it holds. */
  body?: string;
  /** Status chip words: "Beta · by invitation". */
  badge?: string;
  /** The action's words: "Request a briefing". */
  action?: string;
  /** A short line beside the action (`band`). */
  note?: string;
  /**
   * The picture on the far side: the anonymous region grid of a `tile`, or the command centre's
   * small sample wall in the `band` (LandNavMega B), from the caller.
   */
  aside?: ReactNode;
  /** The element of `title` (an `h3` inside a section). */
  headingLevel?: "p" | "h2" | "h3";
  className?: string;
}) {
  const chip = badge ? (
    <Status className="lk-ovs-chip" kind="invitation">
      {badge}
    </Status>
  ) : null;
  const Heading = headingLevel;

  if (placement === "link") {
    return (
      // states: styled by `.ld-fcol a` / `.lk-foot a` in land.css
      <Link className={cn("lk-ovs-link", className)} href={href}>
        {word}
        {chip}
      </Link>
    );
  }

  if (placement === "row") {
    return (
      <Link className={cn("lk-ovs-card row", className)} href={href}>
        <OversightPictogram size={24} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Heading className="lk-ovs-t">{title ?? label}</Heading>
          {body ? <span className="lk-ovs-b">{body}</span> : null}
        </span>
        {chip}
      </Link>
    );
  }

  if (placement === "card") {
    return (
      <Link className={cn("lk-ovs-card card dark", className)} href={href}>
        <OversightPictogram size={32} />
        <span className="flex flex-wrap items-center gap-2">
          <Heading className="lk-ovs-t">{title ?? label}</Heading>
          {chip}
        </span>
        {body ? <span className="lk-ovs-b">{body}</span> : null}
        {action ? <MoreLabel className="mt-auto">{action}</MoreLabel> : null}
      </Link>
    );
  }

  if (placement === "tile") {
    return (
      <Link className={cn("lk-ovs-card tile dark", className)} href={href}>
        <span className="flex min-w-0 flex-col items-start gap-4">
          <span className="flex flex-wrap items-center gap-3">
            <OversightLockup label={label} size="md" word={word} />
            {chip}
          </span>
          {title ? <Heading className="lk-ovs-promise">{title}</Heading> : null}
          {body ? <span className="lk-ovs-b">{body}</span> : null}
          {action ? <span className="lk-ovs-act">{action}</span> : null}
        </span>
        {aside ? (
          <span aria-hidden="true" className="lk-ovs-aside">
            {aside}
          </span>
        ) : null}
      </Link>
    );
  }

  // band: the Product menu's second-product band, full width under the columns (LandNavMega B):
  // speed bars in the corner; the lockup, one line and the chip; the sample wall; the action as a
  // flat secondary button's words with a note under it. On the panel's lifted surface with a
  // hairline, in the panel's own theme: never Night on the panel (ui.md "Mega-menu tiles", ACA-2939).
  return (
    <Link className={cn("lk-ovs-card band", className)} href={href}>
      <span aria-hidden="true" className="ld-bars ld-bars-sm lk-ovs-bars">
        <i />
        <i />
        <i />
      </span>
      <span className="lk-ovs-main">
        <OversightLockup label={label} size="sm" word={word} />
        {body ? <span className="lk-ovs-b">{body}</span> : null}
        {chip}
      </span>
      {aside ? (
        <span aria-hidden="true" className="lk-ovs-wall">
          {aside}
        </span>
      ) : null}
      <span className="lk-ovs-end">
        {action ? <MoreLabel className="lk-ovs-btn">{action}</MoreLabel> : null}
        {note ? <span className="lk-ovs-note">{note}</span> : null}
      </span>
    </Link>
  );
}
