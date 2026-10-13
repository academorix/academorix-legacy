import { Bucket } from "encore.dev/storage/objects";

/**
 * The care files bucket: private (no public URLs, no CDN). Provisioned in the app's region by
 * Encore; objects are keyed `<tenant uuid>/<file uuid>` and reached only through signed URLs.
 */
export const careFiles = new Bucket("care-files", { public: false, versioned: false });
