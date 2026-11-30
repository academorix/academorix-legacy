// Object-storage buckets of this service, declared in one place. The names are the resource names.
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
