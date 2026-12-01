/**
 * The fictional academy the white-label page's colour preview shows: its website, in the standard
 * look (`own={false}`: a plain crest and Powered by Academorix) or in the academy's own brand; and
 * its crest (also lifted in front of the phone in "One app that turns into yours"). Drawn from
 * tokens with plain elements inside the kit's frames; the academy's colour is `--wl-c` (src/styles/land/white-label.css), set by a `wl-c-*` class on
 * an ancestor. Drawn, they are pictures, not interface: the caller wraps each in `role="img"` with its
 * words, and the drawing itself is `aria-hidden`. No hooks, so server and client sections both use it.
 *
 * `MiniSite live` answers a press (ui.md "Frames"; inside a `kit/example-picture` box, as the colour
 * preview has it): the site's buttons, its menu and the programme cards' links show the example note.
 */
import { cn } from "@heroui/styles";

import type { WlMockSite } from "@/src/constants/marketing/content";

import { Bars } from "#components/land/kit/base";
import { PicturePress } from "#components/land/kit/example-picture";

export type WlLook = "bold" | "clean" | "night";

/** The academy's crest: a shield with its initial. */
export function Crest({
  initial,
  size,
  inverse,
  className,
}: {
  initial: string;
  size?: "lg";
  /** The colour on the crest swapped (a crest on a band of the academy's colour). */
  inverse?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("wl-crest", size === "lg" && "lg", inverse && "inv", className)}
    >
      {initial}
    </span>
  );
}

/** The academy's public website: header, hero band in one of three looks, programme cards. */
export function MiniSite({
  site,
  look = "bold",
  own = true,
  live,
}: {
  site: WlMockSite;
  look?: WlLook;
  /** The academy's own brand; `false` draws the standard look with Powered by Academorix. */
  own?: boolean;
  /** Its controls answer a press (inside an example picture); drawn and `aria-hidden` without. */
  live?: boolean;
}) {
  /** A control of the site: a real button when `live`, the drawing's plain element otherwise. */
  const press = (className: string, text: string) =>
    live ? (
      <PicturePress key={text} className={cn("wl-x", className)}>
        {text}
      </PicturePress>
    ) : (
      <span key={text} className={className}>
        {text}
      </span>
    );
  return (
    <div
      aria-hidden={live ? undefined : true}
      className={cn("wl-site", `wl-${look}`, look === "night" && "dark", own ? "wl-own" : "wl-gen")}
    >
      <div className="wl-sh">
        <Crest initial={site.initial} />
        <b>{site.name}</b>
        <span className="wl-nav">{site.nav.map((item) => press("wl-navl", item))}</span>
        <span className="flex-1" />
        {press("wl-btn", site.action)}
      </div>
      <div className="wl-shero">
        <Bars />
        <span className="wl-ey">{site.sports}</span>
        <span className="wl-st">{site.title}</span>
        <p>{site.body}</p>
        <span className="flex flex-wrap gap-2">
          {press("wl-btn", site.action)}
          {press("wl-btn gh", site.secondary)}
        </span>
      </div>
      <div className="wl-cards">
        {site.programmes.map((p) => (
          <div key={p.title} className="wl-card">
            <span>{p.sport}</span>
            <b>{p.title}</b>
            <span>{p.meta}</span>
            <span className="pr">
              {p.price} <span className="font-normal text-muted">{p.per}</span>
            </span>
            {press("lk", p.link)}
          </div>
        ))}
      </div>
      <p className="wl-pnote">{site.priceNote}</p>
      <div className="wl-sfoot">{own ? site.footer : site.powered}</div>
    </div>
  );
}
