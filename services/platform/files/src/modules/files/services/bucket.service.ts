import { appMeta } from "encore.dev";
import { ObjectNotFound } from "encore.dev/storage/objects";
// The buckets themselves (`careFiles`, `brandAssets`) are imported straight from `src/infra/buckets`,
// never re-exported here: Encore ties a bucket to a service only through a direct import of its
// declaration, so a re-export left the files service with a no-op bucket at run time (ACA-2958 C1).
// `check-encore-reexports` fails on any re-export of an Encore resource.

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
