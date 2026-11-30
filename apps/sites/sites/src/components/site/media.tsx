import {
  ILLUSTRATION_CANVAS,
  ILLUSTRATION_LEAN,
  illustrationShapes,
  illustrationVar,
  type BrandIllustrationName,
} from "@academorix/brand/illustrations";
import {
  AVATAR_BOX,
  AVATAR_RADIUS,
  avatarDrawing,
  type AvatarNode,
} from "@academorix/brand/avatars";
import { PICTOGRAMS } from "@academorix/brand/pictograms";
import { defaultAvatar, isSitePictogram } from "@academorix/domain";
import { initialOf } from "@academorix/ui/names";
import { createElement, type ReactNode } from "react";

import { qrPath } from "@/src/functions/qr.function";
import {
  siteAvatarSrc,
  siteAvatarSrcSet,
  siteImageSrc,
  siteImageSrcSet,
} from "@/src/functions/site-image.function";

/*
 * The site's pictures: the academy's mark (its logo, else the crest shield with its initial), the
 * brand illustration set, a photo slot, the academy's website pictures (`SiteImg`, served
 * same-origin at `/~img/<key>`), the brand pictograms of feature items and the staff default drawn
 * character of a coach without an approved photo. Logos and favicons come only from the academy's
 * own https branding (lib/site-url `httpsUrl`, checked by the caller).
 */

/**
 * The academy's crest: its logo when it has one, else the shield in its colour with its initial,
 * from the shared rule (`initialOf`, `@academorix/ui/names`: "الوصل" gives "و", never the article's
 * "ا"), the same letter the console and the phone draw for the academy.
 */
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
        {initialOf(name)}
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

/** A website picture as the public document or the live data carries it. */
export interface SitePicture {
  key: string;
  width: number;
  height: number;
  focal?: { x: number; y: number } | null;
}

/**
 * One website picture (content contract §2 and §5): `/~img/<key>?w=` on the academy's own host,
 * every page width in `srcset` up to the picture's own (480, 750, 960, 1600; an avatar asks for 192), `width` and `height` set from its size
 * so the space is kept before it loads (no layout shift; the frame around it fixes the ratio),
 * lazy unless it is the first thing on the page, `alt` from the document (it describes the scene
 * and never names a child; "" when the words beside it already say it). The crop follows the
 * picture's focus when it has one.
 */
export function SiteImg({
  img,
  alt,
  sizes,
  priority,
  avatar,
  className,
}: {
  img: SitePicture;
  alt: string;
  /** How wide it is drawn (`sizes`), e.g. "(max-width: 767px) 100vw, 50vw". */
  sizes: string;
  /** Above the fold (the hero): loaded at once, before other pictures. */
  priority?: boolean;
  /** A person's picture drawn small (a coach's card, an author, a team's coach): asks for the 192 variant. */
  avatar?: boolean;
  className?: string;
}) {
  const f = img.focal;
  return (
    <img
      alt={alt}
      className={className}
      decoding="async"
      fetchPriority={priority ? "high" : undefined}
      height={img.height}
      loading={priority ? "eager" : "lazy"}
      sizes={sizes}
      src={avatar ? siteAvatarSrc(img.key) : siteImageSrc(img.key, Math.min(img.width, 960))}
      srcSet={avatar ? siteAvatarSrcSet(img.key) : siteImageSrcSet(img.key, img.width)}
      style={
        f ? { objectPosition: `${Math.round(f.x * 100)}% ${Math.round(f.y * 100)}%` } : undefined
      }
      width={img.width}
    />
  );
}

/**
 * A brand pictogram (`@academorix/brand/pictograms`, the 24 grid, stroke in the current colour),
 * by name: a feature item's `icon`. Decorative (the title beside it says it). Nothing for a name
 * outside the set the site allows.
 */
export function Pictogram({ name }: { name: string | null | undefined }) {
  if (!isSitePictogram(name)) return null;
  const shapes = PICTOGRAMS[name] as readonly ({ tag: string } & Record<string, string>)[];
  return (
    <svg aria-hidden="true" className="ic" focusable="false" viewBox="0 0 24 24">
      {shapes.map(({ tag, ...attrs }, i) => createElement(tag, { key: i, ...attrs }))}
    </svg>
  );
}

/** SVG attribute names → React prop names (only the ones the avatar drawing uses). */
const AVATAR_PROP: Record<string, string> = {
  "stroke-width": "strokeWidth",
  "stroke-linecap": "strokeLinecap",
  "stroke-linejoin": "strokeLinejoin",
  "fill-rule": "fillRule",
  "clip-path": "clipPath",
  "stop-color": "stopColor",
  "stop-opacity": "stopOpacity",
};

function avatarNodes(nodes: readonly AvatarNode[]): ReactNode[] {
  return nodes.map((n, i) => {
    const props: Record<string, unknown> = { key: i };
    for (const [k, v] of Object.entries(n.attrs)) props[AVATAR_PROP[k] ?? k] = v;
    return createElement(n.tag, props, n.children ? avatarNodes(n.children) : undefined);
  });
}

/**
 * The staff default drawn character (ui.md "Avatars"; the console's `RoleAvatar` for a coach) for
 * a coach without an approved official photo: the coach outfit in the academy's colour, the parts
 * picked from the coach's opaque public key (never a name). Never a grey circle, never "Photo
 * needed". Named by the caller (`label`), else decorative.
 */
export function StaffCharacter({
  seed,
  kitColour,
  label,
  className,
}: {
  /** The coach's public key on this site. */
  seed: string;
  kitColour?: string | null;
  label?: string;
  className?: string;
}) {
  const id = `sc-${seed.replace(/[^A-Za-z0-9_-]/g, "")}`;
  const a = defaultAvatar({ role: "coach", seed: `coach:${seed}` });
  const d = avatarDrawing(a.character, {
    gradients: id,
    kitColour: kitColour ?? null,
    detail: "full",
    mask: "squircle",
  });
  const B = AVATAR_BOX;
  return (
    <svg
      aria-hidden={label ? undefined : "true"}
      aria-label={label}
      className={className}
      focusable="false"
      role={label ? "img" : undefined}
      viewBox={`0 0 ${B} ${B}`}
    >
      <defs>
        {avatarNodes(d.defs)}
        <clipPath id={`${id}-mask`}>
          <rect height={B} rx={AVATAR_RADIUS} width={B} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id}-mask)`}>{avatarNodes(d.body)}</g>
      {avatarNodes(d.frame)}
    </svg>
  );
}

/**
 * A QR code for a link (canvas SiteGetApp, SiteAppDone: "On a computer? Scan with your phone's
 * camera"), drawn on the server by src/functions/qr.function.ts: no script, no outside service, no picture request.
 * Dark modules in the current colour on the light tile the kit draws around it; the tile carries
 * the accessible name (the caller's `ap-qr .code` span), so the drawing itself is hidden.
 */
export function QrCode({ text }: { text: string }) {
  const qr = qrPath(text);
  if (!qr) return null;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      shapeRendering="crispEdges"
      viewBox={`0 0 ${qr.size} ${qr.size}`}
    >
      <path d={qr.d} />
    </svg>
  );
}

/**
 * A phone's status bar glyphs (signal, Wi-Fi, battery) for the app on a phone (canvas SiteGetApp
 * `fr-sbar`), copied from the board. Decorative: the phone picture carries the accessible name.
 */
export function PhoneStatus() {
  return (
    <span className="r">
      <svg aria-hidden="true" height="12" viewBox="0 0 18 12" width="18">
        <rect height="4" rx="1" width="3" x="0" y="8" />
        <rect height="6.5" rx="1" width="3" x="5" y="5.5" />
        <rect height="9" rx="1" width="3" x="10" y="3" />
        <rect height="12" rx="1" width="3" x="15" y="0" />
      </svg>
      <svg aria-hidden="true" height="12" viewBox="0 0 16 12" width="16">
        <path d="M8 2.5c2.3 0 4.4.9 6 2.4l1.2-1.3A10.4 10.4 0 0 0 8 .7 10.4 10.4 0 0 0 .8 3.6L2 4.9a8.6 8.6 0 0 1 6-2.4zm0 3.6c1.3 0 2.5.5 3.4 1.3l1.2-1.3A6.6 6.6 0 0 0 8 4.3a6.6 6.6 0 0 0-4.6 1.8l1.2 1.3c.9-.8 2.1-1.3 3.4-1.3zm0 3.5c.4 0 .8.1 1.1.4L8 11.3 6.9 10c.3-.3.7-.4 1.1-.4z" />
      </svg>
      <svg aria-hidden="true" height="13" viewBox="0 0 27 13" width="27">
        <rect
          fill="none"
          height="12"
          opacity="0.4"
          rx="3.5"
          stroke="currentColor"
          width="23"
          x="0.5"
          y="0.5"
        />
        <rect height="9" rx="2" width="20" x="2" y="2" />
        <path d="M25 4.5v4c.8-.3 1.5-1.1 1.5-2s-.7-1.7-1.5-2z" opacity="0.5" />
      </svg>
    </span>
  );
}
