/**
 * Academorix Oversight's identity (board LandOversightIdentityP1..P2): the second product keeps the
 * Academorix wordmark and adds one fixed pictogram, nine equal lime tiles in a 3 by 3 grid leaning
 * 12° on a night square ("every academy, read the same way, as a picture of counts"). Lime and
 * night only; never an authority's emblem, flag, crest or seal; the word "Oversight" never stands
 * alone as a logo. The Beta chip sits beside the lockup, outside its clear space.
 *
 * - `OversightPictogram`  the square alone (a menu row, a card, a favicon-sized mark)
 * - `OversightLockup`     pictogram · wordmark · hairline · OVERSIGHT (inline or stacked)
 * - `OversightCard`       the banner card in each placement: `band` (the Product menu's
 *                         second-product band), `row` (the phone menu), `tile` (the home product
 *                         band), `card` (the solutions index), `link` (the footer: words only)
 *
 * Words come from the caller (site copy or the section): this file holds none. Drawn from tokens
 * with plain elements (styles/land.css, "Oversight identity"): no artwork of its own.
 */
import { cn } from "@heroui/styles";
import Link from "next/link";
import type { ReactNode } from "react";

import { Wordmark } from "../brand/wordmark";
import { MoreLabel, Status } from "./base";

/** The pictogram: nine lime tiles on the night square. Decorative (the words carry the name). */
export function OversightPictogram({
  size = 36,
  className,
}: {
  /** Side of the square in px (16 to 72 on the board). */
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("lk-ovs-pic", className)}
      style={{ ["--ovs-size" as string]: `${size}px` }}
    >
      {Array.from({ length: 9 }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}

export type OversightLockupSize = "sm" | "md" | "lg";

/**
 * The lockup: pictogram, the Academorix wordmark, a hairline, then the product word in the display
 * face at the wordmark's size. `label` is its accessible name ("Academorix Oversight").
 */
export function OversightLockup({
  word,
  label,
  size = "md",
  stacked,
  pictogram = true,
  className,
}: {
  /** The product word, "Oversight" (site copy `land.oversight.word`). */
  word: string;
  /** Accessible name of the whole lockup (site copy `land.oversight.label`). */
  label: string;
  size?: OversightLockupSize;
  /** Pictogram above, wordmark, then the word under it (square spaces). */
  stacked?: boolean;
  pictogram?: boolean;
  className?: string;
}) {
  const pic = size === "lg" ? 44 : size === "sm" ? 22 : 32;
  return (
    <span
      aria-label={label}
      className={cn("lk-ovs-lockup", size, stacked && "stacked", className)}
      role="img"
    >
      {pictogram ? <OversightPictogram size={pic} /> : null}
      <span aria-hidden="true" className="lk-ovs-name">
        {/* The lockup is Latin artwork in every language (LandOversightIdentity). */}
        <Wordmark className="lk-ovs-wm" />
        <span className="lk-ovs-rule" />
        <span className="lk-ovs-word">{word}</span>
      </span>
    </span>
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
  /** The picture on the far side of a `tile` (the anonymous region grid), from the caller. */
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
        <OversightPictogram size={36} />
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
        <OversightPictogram size={28} />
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

  // band: the Product menu's second-product band, full width under the columns.
  return (
    <Link className={cn("lk-ovs-card band dark", className)} href={href}>
      <span className="flex flex-wrap items-center gap-3">
        <OversightLockup label={label} size="sm" word={word} />
        {chip}
      </span>
      {body ? <span className="lk-ovs-b">{body}</span> : null}
      <span className="lk-ovs-end">
        {action ? <MoreLabel>{action}</MoreLabel> : null}
        {note ? <span className="lk-ovs-note">{note}</span> : null}
      </span>
    </Link>
  );
}
