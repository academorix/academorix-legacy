import { appMeta } from "encore.dev";
import { Bucket, ObjectNotFound } from "encore.dev/storage/objects";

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

/**
 * Where a derived image variant of an object lives (`derive.ts`), in the same bucket as it.
 *
 * `encore run`'s local object storage keeps objects as files on disk, so it can't hold
 * `<object>/v/<size>` beside the object `<object>` itself (a file can't also be a folder: the
 * upload answers 500 and no photo ever gets its variants locally). On a developer's machine the
 * variant is a sibling key instead. Deployed environments (S3) keep the nested key.
 */
export const variantKey = (objectKey: string, size: string) =>
  appMeta().environment.cloud === "local" && appMeta().environment.type !== "test"
    ? `${objectKey}.v.${size}`
    : `${objectKey}/v/${size}`;

/** A numbered variant ("256") is WebP; a named one ("favicon-32", "email": SVG logos) is PNG. */
export const variantMime = (variant: string) =>
  /^\d+$/.test(variant) ? "image/webp" : "image/png";

/** A bucket removal that found nothing: the object is already gone, which counts as removed. */
export const isObjectNotFound = (e: unknown): boolean =>
  e instanceof ObjectNotFound || (e as Error | undefined)?.name === "ObjectNotFound";

/** The error's class name, for logs and failure counts (never its message, key or file name). */
export const errorClass = (e: unknown): string =>
  e instanceof Error && e.name ? e.name : "UnknownError";
