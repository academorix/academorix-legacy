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
