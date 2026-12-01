import type { SiteCtx } from "../ctx";
import { ExtLink } from "../ext";
import { Ic } from "../icons";
import { hrefIn, SiteNavLink } from "../kit";
import { directionsUrl } from "@/src/functions/v2-view.function";
import { fill } from "@/src/functions/words.function";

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
    <SiteNavLink ctx={ctx} className="st-link" href={hrefIn(ctx, path)}>
      {children ?? ctx.words.sections.contactUs}
      <Ic name="arrow" size={16} />
    </SiteNavLink>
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
    <ExtLink
      className={className}
      href={href}
      label={fill(ctx.words.sections.directionsTo, { place: place || address }, ctx.locale)}
      v2={ctx.v2}
    >
      {ctx.v2.directions}
    </ExtLink>
  );
}
