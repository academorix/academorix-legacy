import { cn } from "@heroui/styles";
import Image from "next/image";
import type { CSSProperties } from "react";

import { copyLocale, type Locale } from "@/src/functions/i18n/locale.function";
import type { PhotoRef } from "@/src/constants/marketing/content";
import { isChildPhoto } from "@/src/functions/marketing/photo-children.function";
import { PHOTOS, type PhotoId } from "@/src/functions/marketing/photos.function";
import { sanityLoader, urlFor } from "@/src/functions/sanity/image.function";

import { Cap } from "./base";

/**
 * True when `id` is a photo in the library (`src/functions/marketing/photos.function.ts`) that a page
 * may draw. A photo of a child never is (ACA-3126), even when the id comes from the CMS: the slot
 * shows its fallback instead.
 */
export function hasPhoto(id: string | undefined): id is PhotoId {
  return Boolean(id && id in PHOTOS && !isChildPhoto(id));
}

/**
 * A photograph from the site's library, cropped to `ratio` around the photo's own focal point.
 * Every person in the library is fictional. A photo whose id is not in the library (not generated
 * yet) renders `fallback` (the slot's illustration) or nothing, never a broken image.
 */
export function Photo({
  id,
  photo,
  locale,
  ratio,
  sizes = "(max-width: 899px) 92vw, 560px",
  priority,
  className,
  caption,
  alt,
  fallback = null,
  fill,
}: {
  /** Library id (`img-037`), or pass a content `photo` reference. */
  id?: string;
  photo?: PhotoRef;
  locale: Locale;
  /** CSS aspect ratio of the frame, e.g. "4 / 5", "16 / 9". Defaults to the photo's own. */
  ratio?: string;
  sizes?: string;
  priority?: boolean;
  className?: string;
  caption?: string;
  /** Overrides the library's alt text ("" for a purely decorative use). */
  alt?: string;
  fallback?: React.ReactNode;
  /** Fill the parent (which must be positioned and sized) instead of taking a ratio box. */
  fill?: boolean;
}) {
  const key = id ?? photo?.photo;
  const sanity = photo?.image?.asset ? urlFor(photo.image).url() : null;
  if (!sanity && !hasPhoto(key)) return fallback;
  const meta = hasPhoto(key) ? PHOTOS[key] : null;
  const text = alt ?? photo?.image?.alt ?? meta?.alt[copyLocale(locale)] ?? "";
  const style: CSSProperties = fill
    ? {}
    : { aspectRatio: ratio ?? (meta ? `${meta.width} / ${meta.height}` : "4 / 3") };
  const cap = caption ?? photo?.caption;
  const frame = (
    <div className={cn("ld-photo", fill && "absolute inset-0", !cap && className)} style={style}>
      <Image
        fill
        alt={text}
        loader={sanity ? sanityLoader : undefined}
        priority={priority}
        sizes={sizes}
        src={sanity ?? meta!.src}
        style={{ objectPosition: meta?.focus ?? "50% 35%" }}
      />
    </div>
  );
  if (!cap) return frame;
  return (
    <figure className={cn("ld-shot", className)}>
      {frame}
      <Cap>{cap}</Cap>
    </figure>
  );
}
