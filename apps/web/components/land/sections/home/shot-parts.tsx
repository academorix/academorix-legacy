/**
 * The screen inside a frame of the home's own compositions (the hero's stage, the platform cards,
 * the day's scene, the zoomed phones and the parts lifted out of them): the board's markup drawn
 * live when it has been built (`kit/live-shot.tsx`), else the captured picture. An image uploaded
 * in Sanity always wins. The frames themselves come from the kit (`kit/frames.tsx`).
 */
import Image from "next/image";

import type { Locale } from "@/lib/i18n/locale";
import type { ProductShot } from "@/lib/marketing/content";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

import { LiveShot, liveShotKey } from "../../kit/live-shot";

export function ShotScreen({
  shot,
  sizes,
  priority,
  preferLive,
  locale,
}: {
  shot: ProductShot;
  /** `next/image` sizes for the picture fallback. */
  sizes: string;
  /** Load eagerly (the hero's screen). */
  priority?: boolean;
  /**
   * Draw the live screen even when a picture was uploaded in Sanity. The day's scene sets it: a
   * picture of the whole board (phone bezel, time tags) inside a frame that draws them again is the
   * "second phone and second tags" bug, and a live screen can never carry that.
   */
  preferLive?: boolean;
  /** The visitor's language: a live screen reads its words from that dictionary (kit/live-shot.tsx). */
  locale?: Locale;
}) {
  const sanity =
    shot.image?.asset && !(preferLive && liveShotKey(shot.src)) ? urlFor(shot.image).url() : null;
  const alt = shot.image?.alt || shot.alt;
  const live = sanity ? null : liveShotKey(shot.src);
  if (live) return <LiveShot alt={alt} locale={locale} name={live} theme={shot.theme} />;
  return (
    <Image
      alt={alt}
      className="block h-auto w-full"
      height={shot.height}
      loader={sanity ? sanityLoader : undefined}
      priority={priority}
      sizes={sizes}
      src={sanity ?? shot.src}
      width={shot.width}
    />
  );
}
