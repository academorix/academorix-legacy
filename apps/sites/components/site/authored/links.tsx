import type { SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { hrefIn } from "../kit";
import { directionsUrl, OUTBOUND_REL } from "@/lib/v2-view";
import { fill } from "@/lib/strings/frame";
import { SECTIONS } from "@/lib/strings/sections";

/*
 * Links the authored sections draw from the academy's own document (never a typed field of their
 * own): the page that holds its contact details, and "Get directions" for a written address.
 */

/** The path of another page with a contact section, or null (none, or it is this page). */
export function contactPath(ctx: SiteCtx): string | null {
  const page = ctx.doc.pages.find((p) => p.sections.some((s) => s.kind === "contact"));
  return page && page.path !== ctx.page.path ? page.path : null;
}

/** "Contact us" (or other words) to the page with the contact details, when there is one. */
export function ContactLink({ ctx, children }: { ctx: SiteCtx; children?: string }) {
  const path = contactPath(ctx);
  if (!path) return null;
  return (
    <a className="st-link" href={hrefIn(ctx, path)}>
      {children ?? SECTIONS[ctx.locale].contactUs}
      <Ic name="arrow" size={16} />
    </a>
  );
}

/**
 * "Get directions" for an address, as a plain link to a map search in a new tab (no map script).
 * Its accessible name says where to and that it opens a new tab.
 */
export function Directions({
  ctx,
  address,
  place,
  className = "st-link",
}: {
  ctx: SiteCtx;
  address: string;
  /** The place's name for the accessible name (the address when it has none). */
  place?: string;
  className?: string;
}) {
  const href = directionsUrl({ address });
  if (!href) return null;
  return (
    <a
      aria-label={`${fill(SECTIONS[ctx.locale].directionsTo, { place: place || address })} ${ctx.v2.newTab}`}
      className={className}
      href={href}
      rel={OUTBOUND_REL}
      target="_blank"
    >
      {ctx.v2.directions}
      <Ic name="ext" size={16} />
    </a>
  );
}
