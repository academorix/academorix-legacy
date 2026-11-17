/*
 * Upload hooks (services/platform/files) and signed download URLs.
 *
 * Not generated (F15): `useFileUpload` and `useLogoUrl` are compositions (the signed-URL upload
 * flow with progress; a logo reference turned into an image URL), and the two URL reads take
 * positional arguments (`fileId, variant` and `entityId, fileId`) that a generated hook, which
 * takes one params object, cannot keep. They moved unchanged to `custom/files.tsx`; this file
 * keeps the names screens import (`filesKeys` included).
 */

export * from "./custom/files";
