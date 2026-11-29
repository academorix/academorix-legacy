import { createHash } from "node:crypto";

/*
 * A camera's device key (ACA-2832): the SHA-256 of its ONVIF endpoint address (`urn:uuid:…`), lower-case hex. The
 * box sends only this to Academorix, never the camera's network address, login or stream address.
 */
export function deviceKeyOf(endpointAddress: string): string {
  return createHash("sha256").update(endpointAddress.trim().toLowerCase(), "utf8").digest("hex");
}

/** A file's SHA-256 from its bytes, lower-case hex (what the box declares before an upload). */
export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
