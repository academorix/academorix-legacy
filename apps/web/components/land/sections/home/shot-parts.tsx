/**
 * The screen inside a frame of the home's own compositions (the hero's stage, the platform cards,
 * the day's scene, the zoomed phones and the parts lifted out of them): the board's markup drawn
 * live when it has been built (`kit/live-shot.tsx`), else the captured picture. An image uploaded
 * in Sanity always wins. The frames themselves come from the kit (`kit/frames.tsx`).
 */
import Image from "next/image";

import type { ProductShot } from "@/lib/marketing/content";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

import { LiveShot, liveShotKey } from "../../kit/live-shot";

export function ShotScreen({
  shot,
  sizes,
  priority,
}: {
  shot: ProductShot;
  /** `next/image` sizes for the picture fallback. */
  sizes: string;
  /** Load eagerly (the hero's screen). */
  priority?: boolean;
}) {
  const sanity = shot.image?.asset ? urlFor(shot.image).url() : null;
  const alt = shot.image?.alt || shot.alt;
  const live = sanity ? null : liveShotKey(shot.src);
  if (live) return <LiveShot alt={alt} name={live} theme={shot.theme} />;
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
