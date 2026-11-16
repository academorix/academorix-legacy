/**
 * The `site_image` purpose (sites revamp content contract §2): a picture on an academy's public
 * website. Its own module so api.ts and derive.ts can share it without importing the endpoints
 * (no cycle). Owned by marketing (the academy's site), JPEG / PNG / WebP only, at most 10 MB,
 * scan-gated; only its EXIF-free derived widths (192 / 480 / 750 / 960 / 1600) are ever signed, and only
 * through marketing (`ownedFileUrl` with a variant), never `downloadUrl` past its uploader.
 */
export const SITE_IMAGE_PURPOSE = "site_image";
