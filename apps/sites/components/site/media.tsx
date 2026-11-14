import {
  ILLUSTRATION_CANVAS,
  ILLUSTRATION_LEAN,
  illustrationShapes,
  illustrationVar,
  type BrandIllustrationName,
} from "@academorix/brand/illustrations";
import { createElement } from "react";

import { initial } from "@/lib/v2-view";

/*
 * The site's pictures: the academy's mark (its logo, else the crest shield with its initial), the
 * brand illustration set, and a photo slot. Logos and favicons come only from the academy's own
 * https branding (lib/site-url `httpsUrl`, checked by the caller).
 */

/** The academy's crest: its logo when it has one, else the shield in its colour with its initial. */
export function Crest({
  name,
  logo,
  size,
}: {
  name: string;
  logo: string | null;
  size?: "sm" | "lg";
}) {
  if (logo) return <img alt="" decoding="async" height={34} src={logo} width={34} />;
  return (
    <svg
      aria-hidden="true"
      className={size ? `st-crest st-${size}` : "st-crest"}
      viewBox="0 0 36 40"
    >
      <path className="st-crest-bg" d="M2 2h32v20c0 9-7 14-16 17C9 36 2 31 2 22z" />
      <text dominantBaseline="central" textAnchor="middle" x="18" y="19">
        {initial(name)}
      </text>
    </svg>
  );
}

/**
 * A drawing of the brand set (ui.md "Illustrations"): decorative (the heading beside it carries the
 * meaning), brand colours whatever the academy's, mirrored in right-to-left pages.
 */
export function Illustration({
  name,
  className,
}: {
  name: BrandIllustrationName;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      className={className ? `st-illo ${className}` : "st-illo"}
      focusable="false"
      height={ILLUSTRATION_CANVAS.height}
      viewBox={`0 0 ${ILLUSTRATION_CANVAS.width} ${ILLUSTRATION_CANVAS.height}`}
      width={ILLUSTRATION_CANVAS.width}
    >
      <g transform={ILLUSTRATION_LEAN}>
        {illustrationShapes(name).map((shape, i) =>
          createElement(shape.tag, {
            key: i,
            ...shape.attrs,
            style: shape.cut
              ? {
                  fill: "none",
                  stroke: illustrationVar(shape.tone),
                  strokeWidth: shape.cut,
                  strokeLinejoin: "miter",
                  strokeLinecap: "butt",
                }
              : { fill: illustrationVar(shape.tone) },
          }),
        )}
      </g>
    </svg>
  );
}

/**
 * A photo slot (canvas `st-ph`). The published site has no academy photos yet (Stage 4 photos and
 * consent are a backend gap): with no `src` the slot shows the brand illustration on its panel,
 * never an empty box and never a stock face standing in for the academy's own people. With a
 * `src` (an https image the academy owns, Stage 4) it is a lazy, sized <img>; `alt` describes the
 * scene and never names a child.
 */
export function Photo({
  src,
  alt,
  ratio = "4 / 3",
  illustration = "sports",
  dark,
  priority,
  className,
}: {
  src?: string | null;
  alt?: string;
  ratio?: string;
  illustration?: BrandIllustrationName;
  /** A picture under words (hero): the darker slot. */
  dark?: boolean;
  /** The first picture of the page: loaded eagerly. */
  priority?: boolean;
  className?: string;
}) {
  const cls = ["st-ph", dark ? "st-ph-dark" : null, className].filter(Boolean).join(" ");
  if (src)
    return (
      <div className={cls} style={{ aspectRatio: ratio }}>
        <img
          alt={alt ?? ""}
          decoding="async"
          fetchPriority={priority ? "high" : undefined}
          loading={priority ? "eager" : "lazy"}
          src={src}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      </div>
    );
  return (
    <div aria-hidden="true" className={cls} style={{ aspectRatio: ratio }}>
      <Illustration name={illustration} />
    </div>
  );
}

/**
 * The ground of the static map (canvas SiteHome "Where we train", kit `st-m-*`): water, parks,
 * blocks and soft streets in the map palette, so the panel reads as a map. It is a schematic, the
 * same for every academy: no place names, no tiles, no request anywhere. The pins on it are placed
 * by the places' relative positions (live/map.tsx). A map never mirrors in right-to-left pages.
 */
export function MapGround() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      preserveAspectRatio="xMidYMid slice"
      viewBox="0 0 600 400"
    >
      <path className="st-m-water" d="M0 0H330L290 40 240 80 190 120 130 160 70 190 0 215Z" />
      <path
        className="st-m-park"
        d="M250 150h46v34h-46zM420 90h64v44h-64zM120 250h50v40h-50zM500 280h60v40h-60z"
      />
      <path
        className="st-m-block"
        d="M200 170h36v28h-36zM310 200h48v30h-48zM360 120h40v30h-40zM230 260h50v34h-50zM380 300h44v34h-44zM150 200h30v26h-30zM440 170h40v32h-40zM60 300h44v30h-44z"
      />
      <path className="st-m-major" d="M40 260L250 170 400 220 600 330" />
      <path className="st-m-road" d="M120 400L300 70M0 300L260 190M330 400L440 0M520 400L560 0" />
      <path
        className="st-m-minor"
        d="M200 400l70-150M400 400l-40-120M480 0l-30 400M0 350l600-60M250 0l60 120M340 40l260 60"
      />
    </svg>
  );
}
