"use client";

/**
 * THE link of the marketing site (PAGE-TYPES section 22). One component decides, with the pure
 * `isExternal` (./link-url):
 *
 * - a link on the site is `next/link`; the site's own absolute URL becomes its path;
 * - a link that leaves the site (a map, a provider, a store, the status page, the developer docs
 *   host, the sign-in app) is an `<a>` that opens in a new tab with `rel="noopener noreferrer"`,
 *   carries the external mark (an arrow leaving a box, 14 px, mirrored in right-to-left) after its
 *   words and tells a screen reader " (opens in a new tab)" in the page's language;
 * - `mailto:`, `tel:` and `sms:` are plain anchors, with no mark and no new tab.
 *
 * `More`, `MoreLabel`, `Cta` and the footer, product-bar and provider links all draw through
 * `SiteLink`; never write `<a href="https://…">` in a component. `SmartLink` is the old name, kept
 * so the callers that already use it get the same behaviour (`icon` is ignored: an external link
 * always carries its mark).
 */
import { ArrowUpRightFromSquare } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "@/src/components/land/kit/page-link";
import type { ComponentProps, ReactNode } from "react";

import { useSiteCopyOptional } from "../util/site-copy";
// `isExternal` lives in ./link-host (a server module): a server component cannot call a function
// exported from this client file.
import { OWN, isExternal } from "./link-host";
import { internalHref, isAppScheme } from "./link-url";

/** The words a screen reader adds to a link that opens a new tab, in the page's language. */
export function useNewTabLabel(override?: string): string {
  // `labels.library.opensInNewTab` is the chrome copy's string, translated in every language.
  const fromSite = useSiteCopyOptional()?.settings.labels.library.opensInNewTab;
  return override ?? fromSite ?? "(opens in a new tab)";
}

/** The external mark: an arrow leaving a box, 14 px, mirrored in right-to-left. Decorative. */
export function ExternalMark({ className }: { className?: string }) {
  return (
    <ArrowUpRightFromSquare
      aria-hidden="true"
      // rtl-physical: mirrored with rtl:-scale-x-100 (`.lk-ext` in src/styles/land/kit-rules.css)
      className={cn("lk-ext rtl:-scale-x-100", className)}
    />
  );
}

/**
 * The title line of a row link (a menu row, a footer link, a menu's foot link): the title's words,
 * then its status chip, then the external mark, kept together at the END of the title. The title's
 * last word, the chip and the mark are one unbreakable run (`.lk-tl-end`), so when a long title
 * wraps the mark wraps with its last word and is never left alone on a line of its own, and when the
 * link is a grid or flex item (a tile and a title) the whole title is ONE child, so the mark can
 * never fall into the next row under the tile. With neither a chip nor a mark the words are drawn
 * plainly. Pair it with `<SiteLink mark={false}>`: the link is told to leave its own mark out.
 */
export function TitleLine({
  children,
  chip,
  external = false,
}: {
  /** The title's words. */
  children: string;
  /** A status chip (Coming, Beta), drawn after the words. */
  chip?: ReactNode;
  /** True when the link leaves the site: the external mark closes the line. */
  external?: boolean;
}) {
  if (!chip && !external) return <span className="lk-tl">{children}</span>;
  const words = children.trimEnd();
  const cut = words.lastIndexOf(" ");
  const head = cut < 0 ? "" : words.slice(0, cut + 1);
  const last = cut < 0 ? words : words.slice(cut + 1);
  return (
    <span className="lk-tl">
      {head}
      <span className="lk-tl-end">
        {last}
        {chip}
        {external ? <ExternalMark /> : null}
      </span>
    </span>
  );
}

/** The `next/link` props that mean nothing on a plain `<a>`. */
const LINK_ONLY = [
  "prefetch",
  "replace",
  "scroll",
  "shallow",
  "passHref",
  "legacyBehavior",
  "locale",
  "as",
  "onNavigate",
  "transitionTypes",
] as const;

export type SiteLinkProps = Omit<ComponentProps<typeof Link>, "href" | "children"> & {
  href: string;
  children?: ReactNode;
  /** The screen-reader suffix; defaults to the chrome copy's "(opens in a new tab)". */
  newTabLabel?: string;
  /**
   * Draw the external mark after the words (the default for a link that leaves the site). Pass
   * `false` only where the caller draws its own mark in the same place (`More` swaps its arrow).
   */
  mark?: boolean;
  /** Kept for the old `SmartLink` callers: ignored. */
  icon?: boolean;
};

export function SiteLink({
  href,
  children,
  className,
  newTabLabel,
  mark = true,
  icon: _icon,
  ...rest
}: SiteLinkProps) {
  const label = useNewTabLabel(newTabLabel);
  if (isAppScheme(href)) {
    return (
      <a className={className} href={href} {...anchorProps(rest)}>
        {children}
      </a>
    );
  }
  if (!isExternal(href)) {
    return (
      <Link className={className} href={internalHref(href, OWN)} {...rest}>
        {children}
      </Link>
    );
  }
  return (
    <a
      className={className}
      href={href}
      rel="noopener noreferrer"
      target="_blank"
      {...anchorProps(rest)}
    >
      {children}
      {mark ? <ExternalMark /> : null}
      <span className="sr-only"> {label}</span>
    </a>
  );
}

function anchorProps(rest: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rest)) {
    if ((LINK_ONLY as readonly string[]).includes(k)) continue;
    out[k] = v;
  }
  return out;
}

/**
 * A link inside a sentence: always underlined, never an arrow (PAGE-TYPES section 22). A link that
 * leaves the site still carries the external mark. Hover and focus thicken the line and darken it.
 */
export function InlineLink({ className, ...props }: SiteLinkProps) {
  return <SiteLink className={cn("lk-inline", className)} {...props} />;
}

/** The old name of `SiteLink`. */
export const SmartLink = SiteLink;
