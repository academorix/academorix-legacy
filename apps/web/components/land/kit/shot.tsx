import { Lock } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";

import type { ProductShot, ShipStatus } from "@/lib/marketing/content";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

import { Cap, Status } from "./base";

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
  return (
    <figure className={cn("ld-shot", className)}>
      {shot.frame === "browser" ? (
        <div className="ld-browser">
          <div aria-hidden="true" className="ld-bbar">
            <span className="ld-windots">
              <i />
              <i />
              <i />
            </span>
            {shot.url ? (
              <span className="ld-url" dir="ltr">
                <Lock />
                {shot.url}
              </span>
            ) : null}
          </div>
          <div className="ld-screen">{img}</div>
          <StatusCorner status={shot.status} words={words} />
        </div>
      ) : shot.frame === "phone" ? (
        <div className="relative mx-auto w-full max-w-[300px]">
          <div className="ld-device">{img}</div>
          <StatusCorner status={shot.status} words={words} />
        </div>
      ) : (
        <div className="ld-detail">
          {img}
          <StatusCorner status={shot.status} words={words} />
        </div>
      )}
      {caption && shot.caption ? <Cap>{shot.caption}</Cap> : null}
    </figure>
  );
}
