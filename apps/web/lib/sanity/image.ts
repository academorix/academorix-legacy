import { createImageUrlBuilder, type SanityImageSource } from "@sanity/image-url";

import { dataset, projectId } from "./env";

const builder = createImageUrlBuilder({ projectId, dataset });

/** Image URL honouring the editor's hotspot and crop: `urlFor(img).width(1200).height(630).url()`. */
export function urlFor(source: SanityImageSource) {
  return builder.image(source).auto("format").fit("crop");
}
