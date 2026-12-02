/**
 * The composed pictures of the role and organisation pages (boards LandSolutions, LandRole*,
 * LandOrgSchools, canvas v43; PAGE-TYPES section 7): a pale panel that crops what runs over its
 * edges, the screens placed in it in the site's own frames, and at most one small card lifted in
 * front (`lk-lift`). The composition is laid out at the board's own pixel size and scaled to its
 * column (the box reserves its aspect ratio, so nothing moves while it loads; the scale is measured
 * by `kit/fit-scale`, since Safari miscomputes the CSS form).
 *
 * Screens and lifted cards are captures from the boards: drawn live (HTML) when their markup was
 * built (`kit/live-shot.tsx`), else the captured picture. Server component.
 */
import { cn } from "@heroui/styles";
import Image from "next/image";
import type { CSSProperties } from "react";

import type { Locale } from "@/src/functions/i18n/locale.function";
import type { ProductShot, RoleArt, RoleArtLayer } from "@/src/constants/marketing/content";
import { frameTheme } from "@/src/functions/marketing/frame-theme.function";
import { SHOT_THEMES } from "@/src/functions/marketing/shot-themes.function";

import { Cap } from "../../kit/base";
import { FitBox } from "../../kit/fit-scale";
import { BrowserFrame, PhoneFrame, TabletFrame, WindowFrame } from "../../kit/frames";
import { LiveShot, liveShotKey } from "../../kit/live-shot";
import { Photo } from "../../kit/photo";

/** The screen itself: live markup when it was built, else the captured picture. */
export function Screen({
  shot,
  sizes,
  priority,
  className,
}: {
  shot: ProductShot;
  sizes: string;
  priority?: boolean;
  className?: string;
}) {
  const live = liveShotKey(shot.src);
  if (live)
    return (
      <LiveShot alt={shot.alt} className={cn("w-full", className)} name={live} theme={shot.theme} />
    );
  return (
    <Image
      alt={shot.alt}
      className={cn("block h-auto w-full", className)}
      height={shot.height}
      priority={priority}
      sizes={sizes}
      src={shot.src}
      width={shot.width}
    />
  );
}

/** A screen in the frame its shot names (a lifted card or a stage part: no frame). */
export function Framed({
  shot,
  sizes,
  priority,
}: {
  shot: ProductShot;
  sizes: string;
  priority?: boolean;
}) {
  // A live screen's frame follows the page with it; a picture's frame keeps the picture's theme.
  const theme = frameTheme(shot.theme, liveShotKey(shot.src) !== null, SHOT_THEMES[shot.src]);
  const screen = <Screen priority={priority} shot={shot} sizes={sizes} />;
  switch (shot.frame) {
    case "browser":
      return (
        <BrowserFrame
          bar={shot.bar}
          flush={shot.flush}
          theme={theme}
          tray={shot.tray}
          url={shot.url}
        >
          {screen}
        </BrowserFrame>
      );
    case "window":
      return (
        <WindowFrame flush={shot.flush} theme={theme} title={shot.url} tray={shot.tray}>
          {screen}
        </WindowFrame>
      );
    case "phone":
    case "android":
      return (
        <PhoneFrame platform={shot.frame === "android" ? "android" : "ios"} theme={theme}>
          {screen}
        </PhoneFrame>
      );
    case "tablet":
      return <TabletFrame theme={theme}>{screen}</TabletFrame>;
    default:
      return screen;
  }
}

function place(layer: RoleArtLayer): CSSProperties {
  return {
    insetBlockStart: layer.top,
    insetBlockEnd: layer.bottom,
    insetInlineStart: layer.start,
    insetInlineEnd: layer.end,
    width: layer.width,
  };
}

/**
 * A composed picture: the panel at the board's size, scaled to its column, with its caption
 * under it. `priority` loads its pictures eagerly (a hero).
 */
export function Art({
  art,
  priority,
  className,
  locale = "en",
}: {
  art: RoleArt;
  priority?: boolean;
  className?: string;
  /** The page's language (the photo's alt text). */
  locale?: Locale;
}) {
  const box: CSSProperties = {
    aspectRatio: `${art.width} / ${art.height}`,
    maxWidth: art.width,
  };
  return (
    <figure className={cn("ld-shot ro-artfig", className)}>
      <FitBox
        className={cn("ro-art", art.panel === "tertiary" ? "is-card" : "is-hero")}
        fit={{ w: art.width }}
        style={box}
      >
        {art.photo ? (
          <Photo
            fill
            id={art.photo}
            locale={locale}
            priority={priority}
            sizes={`(max-width: 899px) 92vw, ${art.width}px`}
          />
        ) : null}
        <div className="ro-art-in" data-fit-in="" style={{ width: art.width, height: art.height }}>
          {art.layers.map((layer) => {
            const sizes = `${Math.round(layer.width)}px`;
            if (layer.lift)
              return (
                <div
                  key={layer.shot.src}
                  className={cn("lk-lift", layer.bare && "ro-lift-bare")}
                  style={place(layer)}
                >
                  <Screen priority={priority} shot={layer.shot} sizes={sizes} />
                </div>
              );
            return (
              <div key={layer.shot.src} className="ro-layer" style={place(layer)}>
                <Framed priority={priority} shot={layer.shot} sizes={sizes} />
              </div>
            );
          })}
        </div>
      </FitBox>
      {art.caption ? <Cap>{art.caption}</Cap> : null}
    </figure>
  );
}
