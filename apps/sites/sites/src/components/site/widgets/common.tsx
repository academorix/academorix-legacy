import type { SiteLink as SiteLinkValue } from "@academorix/domain";
import type { ReactNode } from "react";

import { embedGoHref, type EmbedWidget } from "@/src/functions/embed.function";
import { fill, type WidgetStrings } from "@/src/functions/words.function";
import { anchorId, OUTBOUND_REL } from "@/src/functions/v2-view.function";

import type { SiteCtx } from "../ctx";
import { ExtLink } from "../ext";
import { Ic, type IconName } from "../icons";
import { hrefIn, isOutbound } from "../kit";
import { SiteNavLink } from "../nav-link";

/*
 * Parts every widget body shares. A widget lives in a frame on someone else's page, so every link
 * leaves it: it opens the academy's own site (or the academy's own outside link) in a new tab, says
 * so to screen readers and shows the new-tab mark. Nothing here posts or stores anything.
 */
export interface WidgetCtx extends SiteCtx {
  w: WidgetStrings;
  /**
   * The frame this body is drawn in: its widget, the publishable key and the embedding page's
   * origin (a booking button's press is counted through `/~embed/go`), or null outside a frame.
   */
  embed?: { widget: EmbedWidget; key: string | null; parent: string | null } | null;
}

/**
 * A booking button's target in a frame: through the counted `/~embed/go` when the frame has a key
 * and a parent origin and the target is on the academy's own site; otherwise the target itself.
 */
export function bookHref(ctx: WidgetCtx, href: string): string {
  const to = hrefIn(ctx, href);
  return ctx.embed && !isOutbound(to) ? embedGoHref(to, ctx.embed) : to;
}

/** A link out of the frame: always a new tab; the academy's typed outside links keep their rel. */
export function WLink({
  ctx,
  href,
  className,
  icon,
  children,
  book,
}: {
  ctx: WidgetCtx;
  href: string;
  className?: string;
  icon?: IconName;
  children: ReactNode;
  /** A booking button: its press is counted on the way (`bookHref`). */
  book?: boolean;
}) {
  const to = book ? bookHref(ctx, href) : hrefIn(ctx, href);
  return (
    <ExtLink
      className={className}
      href={to}
      rel={isOutbound(to) ? OUTBOUND_REL : "noopener"}
      v2={ctx.v2}
    >
      {icon ? <Ic name={icon} size={16} /> : null}
      {children}
    </ExtLink>
  );
}

/** The academy's own button, or ours with the default words when it set none. */
export function linkOr(
  ctx: WidgetCtx,
  link: SiteLinkValue | null | undefined,
  href: string,
  label: string,
): { href: string; label: string } {
  const own = link?.href?.trim();
  if (!own) return { href, label };
  const words = link?.label?.[ctx.locale]?.trim() || link?.label?.[ctx.fallback]?.trim() || label;
  return { href: own, label: words };
}

/** The same list on the academy's own site: the section's page and its anchor. */
export function sectionHref(page: { path: string }, anchor: string | null | undefined): string {
  const id = anchorId(anchor);
  return id ? `${page.path}#${anchor}` : page.path;
}

/** "See it on our website" under a list. */
export function SeeAll({ ctx, href, label }: { ctx: WidgetCtx; href: string; label: string }) {
  return (
    <WLink className="st-link" ctx={ctx} href={href}>
      {label}
    </WLink>
  );
}

/** Nothing chosen for this widget yet: one quiet line and the way to the academy's site. */
export function Nothing({ ctx }: { ctx: WidgetCtx }) {
  return (
    <>
      <p className="st-unavail">
        <Ic name="info" size={18} />
        <span>{ctx.w.nothing}</span>
      </p>
      <SeeAll ctx={ctx} href="/" label={ctx.w.visitSite} />
    </>
  );
}

/** The live data could not be read right now (an outage): the site's own line and the link. */
export function Down({ ctx }: { ctx: WidgetCtx }) {
  return (
    <>
      <p className="st-unavail">
        <Ic name="info" size={18} />
        <span>{ctx.v2.unavailable}</span>
      </p>
      <SeeAll ctx={ctx} href="/" label={ctx.w.visitSite} />
    </>
  );
}

/** Rate limited (EmbedFallback): the notice with the academy's own number, and the link. */
export function Limited({ ctx, phone }: { ctx: WidgetCtx; phone: string | null }) {
  return (
    <>
      <div className="notice bad" role="alert">
        <Ic name="warning" size={18} />
        <span>
          {phone ? (
            <>
              {ctx.w.limitedCall.split("{phone}")[0]}
              <bdi className="st-tnum" dir="ltr">
                {phone}
              </bdi>
              {ctx.w.limitedCall.split("{phone}")[1] ?? ""}
            </>
          ) : (
            ctx.w.limited
          )}
        </span>
      </div>
      {phone ? (
        <SiteNavLink plain className="st-link" href={`tel:${phone.replace(/[^\d+]/g, "")}`}>
          <Ic name="phone" size={16} />
          {fill(ctx.w.call, { phone: "" }, ctx.locale).trim()}
          <bdi dir="ltr">{phone}</bdi>
        </SiteNavLink>
      ) : null}
      <SeeAll ctx={ctx} href="/" label={ctx.w.visitSite} />
    </>
  );
}
