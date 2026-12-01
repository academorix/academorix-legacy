import { createImageUrlBuilder, type SanityImageSource } from "@sanity/image-url";

import { dataset, projectId } from "./env.function";

const builder = createImageUrlBuilder({ projectId, dataset });

/** Image URL honouring the editor's hotspot and crop: `urlFor(img).width(1200).height(630).url()`. */
export function urlFor(source: SanityImageSource) {
  return builder.image(source).auto("format").fit("crop");
}

/**
 * `next/image` loader for Sanity CDN urls: one `srcset` entry per breakpoint, AVIF/WebP chosen by
 * `auto=format`. Pass `src={urlFor(img).url()}` (hotspot/crop kept, no width) with this loader.
 */
export function sanityLoader({
  src,
  width,
  quality,
}: {
  src: string;
  width: number;
  quality?: number;
}) {
  const url = new URL(src);
  url.searchParams.set("w", String(width));
  url.searchParams.set("auto", "format");
  url.searchParams.set("q", String(quality ?? 75));
  return url.toString();
}
