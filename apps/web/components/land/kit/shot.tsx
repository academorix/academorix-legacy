import { cn } from "@heroui/styles";
import Image from "next/image";

import type { ProductShot, ShipStatus } from "@/lib/marketing/content";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

import { SHOT_THEMES } from "@/lib/marketing/shot-themes";

import { Cap, Status } from "./base";
import { BrowserFrame, PhoneFrame, Stage, TabletFrame, WindowFrame } from "./frames";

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
}) {
  const sanity = shot.image?.asset ? urlFor(shot.image).url() : null;
  const img = (
    <Image
      alt={shot.image?.alt || shot.alt}
      height={shot.height}
      loader={sanity ? sanityLoader : undefined}
      priority={priority}
      sizes={sizes}
      src={sanity ?? shot.src}
      width={shot.width}
    />
  );
  const theme = shot.theme ?? SHOT_THEMES[shot.src];
  const corner = <StatusCorner status={shot.status} words={words} />;
  return (
    <figure className={cn("ld-shot", className)}>
      {shot.frame === "browser" ? (
        <div className="relative">
          <BrowserFrame theme={theme} url={shot.url}>
            {img}
          </BrowserFrame>
          {corner}
        </div>
      ) : shot.frame === "window" ? (
        <div className="relative">
          <WindowFrame theme={theme} title={shot.url}>
            {img}
          </WindowFrame>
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
