import type { SiteLiveItem } from "@academorix/domain";

import { fill } from "@/lib/strings/frame";
import { directionsUrl, OUTBOUND_REL, sportNames } from "@/lib/v2-view";

import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { sportName } from "../kit";
import { MapGround } from "../media";
import { filterClasses } from "./filters";
import { generatedHref, words } from "./links";
import { mapPins, type MapPin } from "./model";
import { SportTag } from "./sport";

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
    <a
      aria-label={`${fill(words(ctx).directionsTo, { name })} ${ctx.v2.newTab}`}
      className="st-link"
      href={href}
      rel={OUTBOUND_REL}
      target="_blank"
    >
      {ctx.v2.directions}
      <Ic name="ext" size={16} />
    </a>
  );
}

export function StaticMap({
  ctx,
  items,
  pins = mapPins(items),
  current,
  marks,
  className,
}: {
  ctx: SiteCtx;
  items: readonly SiteLiveItem[];
  pins?: MapPin[];
  /** The place this page is about: its pin is marked. */
  current?: string;
  /** Filter choices each place matches, by key (a filtered-out place loses its pin too). */
  marks?: Map<string, number[]>;
  className?: string;
}) {
  const placed = pins.filter((p) => p.x !== null && p.y !== null);
  if (!placed.length) return null;
  const names = items
    .filter((i) => placed.some((p) => p.key === i.key))
    .map((i) => t(ctx, i.label))
    .filter(Boolean);
  const list = new Intl.ListFormat(ctx.locale, { style: "long", type: "conjunction" });
  return (
    <div
      aria-label={fill(words(ctx).mapOf, { names: list.format(names) })}
      className={["st-map st-lmap", className].filter(Boolean).join(" ")}
      role="img"
    >
      <MapGround />
      {placed.map((p) => (
        <span
          aria-hidden="true"
          className={[
            p.key === current ? "st-pin on" : "st-pin",
            marks ? filterClasses(marks.get(p.key) ?? []) : null,
          ]
            .filter(Boolean)
            .join(" ")}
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
  marks,
  heading = "h3",
  details = true,
}: {
  ctx: SiteCtx;
  items: readonly SiteLiveItem[];
  pins: MapPin[];
  /** Filter choices each place matches, by key. */
  marks?: Map<string, number[]>;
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
          <li className={marks ? filterClasses(marks.get(it.key) ?? []) : undefined} key={it.key}>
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
                  <a
                    aria-label={fill(w.detailsOf, { name: label })}
                    className="st-link"
                    href={generatedHref(ctx, "branch", it.key)}
                  >
                    {w.details}
                    <Ic name="arrow" size={16} />
                  </a>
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
