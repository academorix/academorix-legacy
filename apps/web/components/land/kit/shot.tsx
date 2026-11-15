import { cn } from "@heroui/styles";
import Image from "next/image";

import type { ProductShot, ShipStatus } from "@/lib/marketing/content";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

import { SHOT_THEMES } from "@/lib/marketing/shot-themes";

import { Cap, Status } from "./base";
import { LiveShot, liveShotKey } from "./live-shot";
import {
  BrowserFrame,
  PhoneCrop,
  PhoneFrame,
  Stage,
  TabletFrame,
  WindowFrame,
  type FrameFlush,
} from "./frames";

/** The words of the status chips, from `siteSettings.land.status`. */
export interface StatusWords {
  coming: string;
  beta: string;
}

function StatusCorner({ status, words }: { status?: ShipStatus; words?: StatusWords }) {
  if (!status || status === "shipped" || !words) return null;
  return (
    <span className="ld-corner">
      <Status kind={status}>{words[status]}</Status>
    </span>
  );
}

/**
 * A product shot in its frame: a browser window, a phone or a cropped detail (`.ld-shot` in
 * land.css). The picture is `shot.src` (shipped with the site) or the image uploaded in Sanity.
 * The frame is decoration; the picture's `alt` says what the screen shows.
 */
export function Shot({
  shot,
  words,
  sizes = "(max-width: 899px) 92vw, 640px",
  priority,
  className,
  caption = true,
  tray,
  flush,
  crop,
}: {
  shot: ProductShot;
  /** Status words; without them no status chip is drawn. */
  words?: StatusWords;
  /** `next/image` sizes: how wide the shot is drawn. */
  sizes?: string;
  /** Load eagerly (a hero's shot). */
  priority?: boolean;
  className?: string;
  /** Draw `shot.caption` under the frame. */
  caption?: boolean;
  /** Browser and window frames: a screen that stands alone sits in the pale tray. */
  tray?: boolean;
  /** Browser and window frames: edges the section cuts (straight, no shadow). */
  flush?: FrameFlush;
  /**
   * Phone frames: the zoomed phone cut by its card's bottom edge (PAGE-TYPES section 7 item 6);
   * `true` shows the top 58% of the phone, a number sets that share.
   */
  crop?: boolean | number;
}) {
  const sanity = shot.image?.asset ? urlFor(shot.image).url() : null;
  const alt = shot.image?.alt || shot.alt;
  // A screen captured from the design canvas is drawn live (HTML, sharp, follows the theme); the
  // picture stays the fallback, and an image uploaded in Sanity always wins.
  const live = sanity ? null : liveShotKey(shot.src);
  const img = live ? (
    <LiveShot alt={alt} name={live} theme={shot.theme} />
  ) : (
    <Image
      alt={alt}
      height={shot.height}
      loader={sanity ? sanityLoader : undefined}
      priority={priority}
      sizes={sizes}
      src={sanity ?? shot.src}
      width={shot.width}
    />
  );
  const theme = shot.theme ?? SHOT_THEMES[shot.src];
  // The document's frame settings win over the component's (the board decides per shot).
  const inTray = shot.tray ?? tray;
  const cut: FrameFlush | undefined = shot.flush?.length ? shot.flush : flush;
  const zoom = shot.crop ?? crop;
  const bar = shot.bar;
  const corner = <StatusCorner status={shot.status} words={words} />;
  return (
    <figure className={cn("ld-shot", className)}>
      {shot.frame === "browser" ? (
        <div className="relative">
          <BrowserFrame bar={bar} flush={cut} theme={theme} tray={inTray} url={shot.url}>
            {img}
          </BrowserFrame>
          {corner}
        </div>
      ) : shot.frame === "window" ? (
        <div className="relative">
          <WindowFrame flush={cut} theme={theme} title={shot.url} tray={inTray}>
            {img}
          </WindowFrame>
          {corner}
        </div>
      ) : (shot.frame === "phone" || shot.frame === "android") && zoom ? (
        <div className="relative">
          <PhoneCrop
            platform={shot.frame === "android" ? "android" : "ios"}
            show={typeof zoom === "number" ? zoom : undefined}
            theme={theme}
          >
            {img}
          </PhoneCrop>
          {corner}
        </div>
      ) : shot.frame === "phone" || shot.frame === "android" ? (
        <div className="relative mx-auto w-full max-w-[320px]">
          <PhoneFrame platform={shot.frame === "android" ? "android" : "ios"} theme={theme}>
            {img}
          </PhoneFrame>
          {corner}
        </div>
      ) : shot.frame === "tablet" ? (
        <div className="relative">
          <TabletFrame theme={theme}>{img}</TabletFrame>
          {corner}
        </div>
      ) : (
        // No device. "detail": a fragment captured bare, set on the stage here. "stage": a
        // composition captured with its own stage panel, shown as it is.
        <div className="relative">
          {shot.frame === "stage" ? (
            <div className="overflow-hidden rounded-[16px] [&>img]:block [&>img]:h-auto [&>img]:w-full">
              {img}
            </div>
          ) : (
            <Stage>{img}</Stage>
          )}
          {corner}
        </div>
      )}
      {caption && shot.caption ? <Cap>{shot.caption}</Cap> : null}
    </figure>
  );
}
