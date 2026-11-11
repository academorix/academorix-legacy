import { Bucket } from "encore.dev/storage/objects";

/**
 * The care files bucket: private (no public URLs, no CDN). Provisioned in the app's region by
 * Encore; objects are keyed `<tenant uuid>/<file uuid>` and reached only through signed URLs.
 */
export const careFiles = new Bucket("care-files", { public: false, versioned: false });

/**
 * Brand assets (owner decision 2026-10-11 #2): a **public** bucket holding academy logos only, so
 * the logo shows before sign-in and in emails, where a 5-minute signed URL can't. A logo is copied
 * here only once it is a `clean` `brand_logo` attached to its academy (`brand-assets.ts`).
 */
export const brandAssets = new Bucket("brand-assets", { public: true, versioned: false });

/** Where a derived image variant of an object lives (`derive.ts`), in the same bucket as it. */
export const variantKey = (objectKey: string, size: string) => `${objectKey}/v/${size}`;

/** A numbered variant ("256") is WebP; a named one ("favicon-32", "email": SVG logos) is PNG. */
export const variantMime = (variant: string) =>
  /^\d+$/.test(variant) ? "image/webp" : "image/png";
