import { siteMapChoice, type SiteMapChoice, type SiteMapProvider } from "@academorix/domain";
import type { ReactNode } from "react";

import { fill } from "@/src/functions/words.function";

import type { SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { hrefIn } from "../kit";
import { MapChoiceEnhance } from "../org/map-choice";
import { SiteButton } from "../site-button";
import { SiteNavLink } from "../nav-link";

/*
 * The map with consent (canvas SiteMapConsent; open decision D). The simple map the site draws
 * itself stays the default and sends nothing anywhere. An interactive map loads only after the
 * visitor's explicit yes, and only from a provider on the sub-processor list (`provider`; none
 * today, so this returns the simple map unchanged and offers nothing).
 *
 * The choice lives in the page address (`?map=live` this time, `?map=simple` declined), so it
 * works without script, with no cookie and nothing loaded before the yes. "Show it on every visit"
 * is remembered on the visitor's device by `MapChoiceEnhance` (with script, after that click only).
 * The question opens over the scrim from "Show the interactive map" (a native popover: Escape and
 * a click outside close it, focus returns); on a phone it is a bottom sheet.
 */

const ANCHOR = "st-map-consent";

/** This page's address with `map` set (the other query parameters kept), back at the map. */
function choiceHref(ctx: SiteCtx, choice: SiteMapChoice): string {
  const q = new URLSearchParams({ ...ctx.query, map: choice });
  return `${hrefIn(ctx, ctx.page.path)}?${q.toString()}#${ANCHOR}`;
}

/** The question: three choices and where the choice is kept. */
function Question({
  ctx,
  provider,
  popover,
}: {
  ctx: SiteCtx;
  provider: SiteMapProvider;
  popover: boolean;
}) {
  const w = ctx.words.org;
  return (
    <div className="w4-mapo" id={`${ANCHOR}-ask`} popover={popover ? "auto" : undefined}>
      <div aria-labelledby={`${ANCHOR}-q`} aria-modal="true" className="w4-mapdlg" role="dialog">
        <span aria-hidden="true" className="w4-grab" />
        <b className="st-h4" id={`${ANCHOR}-q`}>
          {w.mapAskTitle}
        </b>
        <p className="st-small">{fill(w.mapAskBody, { provider: provider.name }, ctx.locale)}</p>
        <div className="col g8">
          {/* spa: a consent choice reloads the page on purpose (the live map is a third party; the choice is read before the page is drawn) */}
          <SiteNavLink
            plain
            className="st-btn st-btn-sm"
            data-st-map-choice="once"
            href={choiceHref(ctx, "live")}
          >
            {w.mapOnce}
          </SiteNavLink>
          {/* spa: a consent choice reloads the page on purpose (the live map is a third party; the choice is read before the page is drawn) */}
          <SiteNavLink
            plain
            className="st-btn st-btn-sm st-btn-ghost"
            data-st-map-choice="always"
            href={choiceHref(ctx, "live")}
          >
            {w.mapAlways}
          </SiteNavLink>
          {/* spa: a consent choice reloads the page on purpose (the live map is a third party; the choice is read before the page is drawn) */}
          <SiteNavLink
            plain
            className="st-btn st-btn-sm st-btn-quiet"
            data-st-map-choice="simple"
            href={choiceHref(ctx, "simple")}
          >
            {w.mapKeep}
          </SiteNavLink>
        </div>
        <span className="st-meta">{w.mapSaved}</span>
      </div>
    </div>
  );
}

/**
 * The simple map (`children`, the site's `StaticMap`) with the consent around it. `provider` is
 * the approved provider (`SITE_MAP_PROVIDER` in @academorix/domain), null while none is approved.
 */
export function MapConsent({
  ctx,
  provider,
  children,
}: {
  ctx: SiteCtx;
  provider: SiteMapProvider | null;
  children: ReactNode;
}) {
  if (!provider || !children) return children;
  const w = ctx.words.org;
  const choice = siteMapChoice(ctx.query?.map);
  if (choice === "simple")
    return (
      <div className="st-mapc" data-st-map-consent="simple" id={ANCHOR}>
        {children}
        <p className="st-meta row g8 st-mapc-note">
          <Ic name="info" size={16} />
          <span>{w.mapDeclined}</span>
          {/* spa: a consent choice reloads the page on purpose (the live map is a third party; the choice is read before the page is drawn) */}
          <SiteNavLink
            plain
            className="st-link"
            data-st-map-choice="change"
            href={choiceHref(ctx, "ask")}
          >
            {w.mapChange}
          </SiteNavLink>
        </p>
        <MapChoiceEnhance />
      </div>
    );
  if (choice === "live")
    return (
      <div className="st-mapc" data-st-map-consent="live" id={ANCHOR}>
        <div className="st-mapc-live" data-st-map-provider={provider.name}>
          {children}
          <span className="sr" role="status">
            {w.mapLoading}
          </span>
          <span className="st-mapcredit">{provider.credit}</span>
        </div>
        <div className="row g12 st-mapc-note">
          {/* spa: a consent choice reloads the page on purpose (the live map is a third party; the choice is read before the page is drawn) */}
          <SiteNavLink
            plain
            className="st-link"
            data-st-map-choice="simple"
            href={choiceHref(ctx, "simple")}
          >
            {w.mapBack}
          </SiteNavLink>
        </div>
        <MapChoiceEnhance />
      </div>
    );
  // Asking: the button on the map; the question opens over it (already open after "Change").
  return (
    <div className="st-mapc" data-st-map-consent="ask" id={ANCHOR}>
      <div className="st-mapc-live">
        {children}
        {choice === "ask" ? null : (
          <SiteButton
            className="st-btn st-btn-sm st-btn-ghost w4-mapbtn"
            popoverTarget={`${ANCHOR}-ask`}
            type="button"
          >
            <Ic name="pin" size={16} />
            {w.mapShow}
          </SiteButton>
        )}
        <Question ctx={ctx} popover={choice !== "ask"} provider={provider} />
      </div>
      <MapChoiceEnhance />
    </div>
  );
}
