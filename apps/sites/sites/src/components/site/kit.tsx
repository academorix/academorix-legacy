import {
  REGISTRY_SPORTS,
  shareSportName,
  type PublicSiteSection,
  type SiteAvailability,
  type SiteLink as SiteLinkValue,
  type SiteText,
  type SportKey,
} from "@academorix/domain";
import type { ReactNode } from "react";

import { isRtl, shareLocale } from "@/src/functions/locales.function";
import { localizeHref } from "@/src/functions/site-url.function";
import type { V2Labels } from "@/src/functions/words.function";
import { anchorHref, anchorId } from "@/src/functions/v2-view.function";

import { t, type SiteCtx } from "./ctx";
import { ExtLink } from "./ext";
import { Ic, type IconName } from "./icons";
import { SiteNavLink } from "./nav-link";
import { siteMoney } from "@/src/functions/intl.function";

/*
 * The section kit of the revamped academy site (canvas SiteSectionsText / SiteSectionsLive;
 * public/v3/site.css parts 2 to 4, 9, 10, 15). Server components, no client script. Every word is
 * the academy's (through `t`) or the frame's strings; content is React text, never HTML.
 */

/** The one internal link (soft navigation); written in ./nav-link so client forms can use it too. */
export { SiteNavLink };

/** A link the academy typed: `https://` leaves the site (new tab, marked); anything else stays. */
export const isOutbound = (href: string) => /^https:\/\//i.test(href);

/** An internal href in the visited language (`/programmes` → `/ar/programmes`), anchors kept. */
export const hrefIn = (ctx: SiteCtx, href: string) =>
  anchorHref(localizeHref(href, ctx.locale, ctx.fallback));

/**
 * An academy link (menu entry, button, call to action). Leaving the site opens a new tab, says so
 * to screen readers and shows the new-tab mark; `rel` keeps the academy's typed links from passing
 * our standing (ugc, nofollow) or the opener.
 */
export function SiteLink({
  link,
  ctx,
  className,
  current,
  icon,
  prefetch,
  children,
}: {
  link: SiteLinkValue | null | undefined;
  ctx: SiteCtx;
  className?: string;
  /** Where you are (ACA-998): "page" is the page shown, "true" the section it sits under. */
  current?: "page" | "true";
  /** The main menu's links ask to be prefetched (SiteNavLink). */
  prefetch?: boolean;
  /** An icon before the words. */
  icon?: IconName;
  /** Words to use instead of the link's own label. */
  children?: ReactNode;
}) {
  if (!link) return null;
  const label = children ?? t(ctx, link.label);
  if (!label) return null;
  const href = hrefIn(ctx, link.href);
  const inner = (
    <>
      {icon ? <Ic name={icon} /> : null}
      {label}
    </>
  );
  if (isOutbound(href))
    return (
      <ExtLink className={className} href={href} v2={ctx.v2}>
        {inner}
      </ExtLink>
    );
  return (
    <SiteNavLink
      aria-current={current}
      className={className}
      ctx={ctx}
      href={href}
      prefetch={prefetch}
    >
      {inner}
    </SiteNavLink>
  );
}

export type ButtonLook = "fill" | "ghost" | "ink" | "quiet";

/** The public button (48 px). One filled button per view; every other action is the flat ghost. */
export function Btn({
  link,
  ctx,
  look = "fill",
  small,
  block,
  icon,
  children,
}: {
  link: SiteLinkValue | null | undefined;
  ctx: SiteCtx;
  look?: ButtonLook;
  small?: boolean;
  block?: boolean;
  icon?: IconName;
  children?: ReactNode;
}) {
  const cls = [
    "st-btn",
    look === "fill" ? null : `st-btn-${look}`,
    small ? "st-btn-sm" : null,
    block ? "st-btn-block" : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <SiteLink className={cls} ctx={ctx} icon={icon} link={link}>
      {children}
    </SiteLink>
  );
}

/** A standalone link: words in the link colour with an arrow (navigates) or the new-tab mark. */
export function ActionLink({
  link,
  ctx,
}: {
  link: SiteLinkValue | null | undefined;
  ctx: SiteCtx;
}) {
  if (!link || !t(ctx, link.label)) return null;
  const out = isOutbound(link.href);
  return (
    <SiteLink className="st-link" ctx={ctx} link={link}>
      {t(ctx, link.label)}
      {out ? null : <Ic name="arrow" size={16} />}
    </SiteLink>
  );
}

export type SectionTone = "plain" | "alt" | "ink" | "brand" | "second" | "line";

/**
 * One section of a page: `data-section` is the editor's handle (the preview bridge finds the
 * section by comparing it), the anchor becomes `id="s-…"`, the spacing a rhythm class. Its content
 * sits in the 1200 px column; a plain section's ground comes from the page's surface plan, so
 * the page alternates base and raised bands (owner feedback, 14 Nov: never one flat colour).
 */
export function Section({
  s,
  ctx,
  tone: own = "plain",
  label,
  className,
  wrap = true,
  children,
}: {
  s: Pick<PublicSiteSection, "id" | "anchor" | "spacing">;
  /** The page: a plain section takes its ground (base or raised) from the page's surface plan. */
  ctx?: Pick<SiteCtx, "surfaces">;
  tone?: SectionTone;
  /** The section's accessible name when it has no heading of its own. */
  label?: string;
  className?: string;
  /** Put the content in the 1200 px column (false for a full-bleed part). */
  wrap?: boolean;
  children: ReactNode;
}) {
  const planned = own === "plain" || own === "alt" ? ctx?.surfaces?.get(s.id) : undefined;
  const tone: SectionTone = planned ? (planned === "raised" ? "alt" : "plain") : own;
  const cls = [
    "st-sec",
    s.spacing === "compact" ? "st-tight" : s.spacing === "roomy" ? "st-roomy" : null,
    tone === "alt" ? "st-sec-alt" : null,
    tone === "ink" ? "st-sec-ink dark" : null,
    tone === "brand" ? "st-sec-brand" : null,
    tone === "second" ? "st-sec-second" : null,
    tone === "line" ? "st-sec-line" : null,
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <section
      aria-label={label || undefined}
      className={cls}
      data-section={s.id}
      id={anchorId(s.anchor)}
    >
      {wrap ? <div className="st-wrap">{children}</div> : children}
    </section>
  );
}

/**
 * A section head: eyebrow, title, lead; `end` puts an action at the end of the same row. The
 * page's first section names the page (`h1`), every other one is an `h2`.
 */
export function SecHead({
  ctx,
  title,
  intro,
  eyebrow,
  first,
  end,
}: {
  ctx: SiteCtx;
  title?: SiteText | string | null;
  intro?: SiteText | string | null;
  eyebrow?: string | null;
  first?: boolean;
  end?: ReactNode;
}) {
  const h = typeof title === "string" ? title : t(ctx, title);
  const p = typeof intro === "string" ? intro : t(ctx, intro);
  if (!h && !p && !eyebrow) return end ? <div className="st-sec-hr">{end}</div> : null;
  const head = (
    <div className="st-sec-h">
      {eyebrow ? <span className="st-eyebrow">{eyebrow}</span> : null}
      {h ? first ? <h1 className="st-h2">{h}</h1> : <h2 className="st-h2">{h}</h2> : null}
      {p ? <p className="st-lead st-muted">{p}</p> : null}
    </div>
  );
  return end ? (
    <div className="st-sec-hr">
      {head}
      {end}
    </div>
  ) : (
    head
  );
}

/** A live list the API could not give right now: one quiet line, never an empty box. */
export function Unavailable({ ctx }: { ctx: SiteCtx }) {
  return (
    <p className="st-unavail">
      <Ic name="info" size={18} />
      <span>{ctx.v2.unavailable}</span>
    </p>
  );
}

const AVAIL: Record<SiteAvailability, { cls: string; icon: IconName }> = {
  open: { cls: "st st-ok", icon: "check" },
  few: { cls: "st st-warn", icon: "warning" },
  full: { cls: "st", icon: "full" },
};

/** Availability as a chip with an icon and a word (colour is never the only signal). */
export function Availability({
  ctx,
  value,
}: {
  ctx: SiteCtx;
  value: SiteAvailability | null | undefined;
}) {
  if (!value) return null;
  const a = AVAIL[value];
  return (
    <span className={a.cls}>
      <Ic name={a.icon} size={14} />
      {ctx.v2.availability[value]}
    </span>
  );
}

/** "Places open" for a trial that can be booked now. */
export function PlacesOpen({ ctx }: { ctx: SiteCtx }) {
  return (
    <span className="st st-ok">
      <Ic name="check" size={14} />
      {ctx.v2.bookable}
    </span>
  );
}

/** A price from integer minor units, "AED 450.00" in every language (src/functions/intl.function.ts); the cadence in words. */
export function Price({
  ctx,
  fee,
  small,
}: {
  ctx: SiteCtx;
  fee: { amountMinor: number; currency: string; cadence?: string | null } | null | undefined;
  small?: boolean;
}) {
  if (!fee) return null;
  const cadence = fee.cadence ? ctx.v2.cadence[fee.cadence as keyof V2Labels["cadence"]] : null;
  return (
    <p className={small ? "st-price st-sm" : "st-price"}>
      <b className={isRtl(ctx.locale) ? "st-ltr" : undefined}>
        {siteMoney({ amountMinor: fee.amountMinor, currency: fee.currency })}
      </b>
      {cadence ? <span>{cadence}</span> : null}
    </p>
  );
}

/**
 * A sport's name in the visited language from the registry; null for a key it doesn't know. The registry
 * names sports in English, Arabic and Russian; in the other twelve languages a sport reads in English
 * until the registry has its name (backend gap, w8-site report).
 */
export const sportName = (ctx: SiteCtx, key: string): string | null =>
  (REGISTRY_SPORTS as readonly string[]).includes(key)
    ? shareSportName(key as SportKey, shareLocale(ctx.locale))
    : null;
