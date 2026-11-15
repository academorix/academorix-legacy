/**
 * Small parts of the "ai" area: a captured screen drawn inside a composition (the board's markup
 * live once built, else the picture), and the two-column list of ticks.
 */
import { Check } from "@gravity-ui/icons";
import Image from "next/image";

import type { ProductShot } from "@/lib/marketing/content";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

import { LiveShot, liveShotKey } from "../../kit/live-shot";

/** A screen captured from the boards, without a frame (a lifted card). */
export function ScreenPic({ shot, sizes }: { shot: ProductShot; sizes: string }) {
  const sanity = shot.image?.asset ? urlFor(shot.image).url() : null;
  const alt = shot.image?.alt || shot.alt;
  const live = sanity ? null : liveShotKey(shot.src);
  if (live) return <LiveShot alt={alt} name={live} theme={shot.theme} />;
  return (
    <Image
      alt={alt}
      height={shot.height}
      loader={sanity ? sanityLoader : undefined}
      sizes={sizes}
      src={sanity ?? shot.src}
      width={shot.width}
    />
  );
}

/** Ticks on their pale lime discs (the board's `lr-cmp-list`). */
export function TickList({ items }: { items: readonly string[] }) {
  return (
    <ul className="flex flex-col gap-3.5">
      {items.map((c) => (
        <li key={c} className="flex items-start gap-3 text-[16px] leading-[1.4] font-medium">
          <span
            aria-hidden="true"
            className="flex size-5 flex-none items-center justify-center rounded-full bg-accent-soft text-mark"
          >
            <Check className="size-3.5" />
          </span>
          {c}
        </li>
      ))}
    </ul>
  );
}
