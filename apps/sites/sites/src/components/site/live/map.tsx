import type { SiteLiveItem } from "@academorix/domain";

import { fill } from "@/src/functions/words.function";
import { directionsUrl, sportNames } from "@/src/functions/v2-view.function";

import { t, type SiteCtx } from "../ctx";
import { ExtLink } from "../ext";
import { Ic } from "../icons";
import { SiteNavLink, sportName } from "../kit";
import { MapGround } from "../media";
import { generatedHref, words } from "./links";
import { mapPins, type MapPin } from "./model";
import { SportTag } from "./sport";
import { siteList } from "@/src/functions/intl.function";

/*
 * Places on the public site (decision D, recommended option): a static map and a list. The map is
 * a calm schematic panel (streets, water and parks drawn by `MapGround`) with numbered pins placed
 * by each place's relative latitude and longitude inside the bounds of the places shown. No tiles,
 * no script, no request to a map provider: nothing about the visitor leaves the page. "Get
 * directions" opens the visitor's own maps app in a new tab, marked. A place without a location
 * keeps its number in the list, hollow, and has no pin.
 */

/** "Get directions" for a place: a plain https link, or null without an address or a pin. */
export function Directions({ ctx, item }: { ctx: SiteCtx; item: SiteLiveItem }) {
  const name = t(ctx, item.label);
  const href = directionsUrl({ address: t(ctx, item.address), location: item.location ?? null });
  if (!href) return null;
  return (
    <ExtLink
      className="st-link"
      href={href}
      label={fill(words(ctx).directionsTo, { name }, ctx.locale)}
      v2={ctx.v2}
    >
      {ctx.v2.directions}
    </ExtLink>
  );
}

export function StaticMap({
  ctx,
  items,
  pins = mapPins(items),
  current,
  className,
}: {
  ctx: SiteCtx;
  items: readonly SiteLiveItem[];
  pins?: MapPin[];
  /** The place this page is about: its pin is marked. */
  current?: string;
  className?: string;
}) {
  const placed = pins.filter((p) => p.x !== null && p.y !== null);
  if (!placed.length) return null;
  const names = items
    .filter((i) => placed.some((p) => p.key === i.key))
    .map((i) => t(ctx, i.label))
    .filter(Boolean);

  return (
    <div
      aria-label={fill(
        words(ctx).mapOf,
        { names: siteList(ctx.locale, names, { style: "long", type: "conjunction" }) },
        ctx.locale,
      )}
      className={["st-map st-lmap", className].filter(Boolean).join(" ")}
      role="img"
    >
      <MapGround />
      {placed.map((p) => (
        <span
          aria-hidden="true"
          className={p.key === current ? "st-pin on" : "st-pin"}
          key={p.key}
          // rtl-physical: a map never mirrors; east stays on the right in Arabic
          style={{ left: `${p.x}%`, top: `${p.y}%` }}
        >
          {p.n}
        </span>
      ))}
    </div>
  );
}

/** The list beside the map: number, public name, address, sports, its page and directions. */
export function PlaceRows({
  ctx,
  items,
  pins,
  heading = "h3",
  details = true,
}: {
  ctx: SiteCtx;
  items: readonly SiteLiveItem[];
  pins: MapPin[];
  heading?: "h2" | "h3";
  /** Link to each place's generated page. */
  details?: boolean;
}) {
  const w = words(ctx);
  const H = heading;
  return (
    <ul className="st-maplist">
      {items.map((it) => {
        const pin = pins.find((p) => p.key === it.key);
        const placed = pin?.x !== null && pin?.x !== undefined;
        const label = t(ctx, it.label);
        const address = t(ctx, it.address);
        const sports = sportNames(it.sports, (k) => sportName(ctx, k));
        return (
          <li key={it.key}>
            <span className={placed ? "st-pinnum" : "st-pinnum st-none"}>
              {pin?.n}
              {placed ? null : <span className="sr"> ({w.notOnMap})</span>}
            </span>
            <div className="st-lplace">
              <H className="st-h3">{label}</H>
              {address ? <p className="st-small st-muted">{address}</p> : null}
              {sports.length ? (
                <ul aria-label={ctx.v2.sports} className="st-ltags">
                  {[...new Set(it.sports ?? [])].map((k) =>
                    sportName(ctx, k) ? (
                      <li key={k}>
                        <SportTag ctx={ctx} sportKey={k} />
                      </li>
                    ) : null,
                  )}
                </ul>
              ) : null}
              <p className="st-lacts">
                {details ? (
                  <SiteNavLink
                    ctx={ctx}
                    aria-label={fill(w.detailsOf, { name: label }, ctx.locale)}
                    className="st-link"
                    href={generatedHref(ctx, "branch", it.key)}
                  >
                    {w.details}
                    <Ic name="arrow" size={16} />
                  </SiteNavLink>
                ) : null}
                <Directions ctx={ctx} item={it} />
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
