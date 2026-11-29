import { previewableUrl } from "@academorix/domain";

import { guardedGet, GuardedFetchTooLarge, type Hop } from "../../../../../../lib/guarded-fetch";

/*
 * Brand import's logo copy, the pure part (safety finding #26). The provider answers a logo
 * ADDRESS on a third party's host; the server, never the member's browser, downloads it (so the
 * third party sees neither the member's IP nor their browser) under `guardedGet`'s guards
 * (https only, public addresses on every hop, redirects re-validated) and keeps it only when:
 *
 * - it is at most 2 MB (`BRAND_LOGO_MAX_BYTES`);
 * - its first bytes are a PNG, JPEG or WebP (the header is not trusted, and must not claim
 *   anything other than an image). SVG is refused: the SVG sanitiser runs only on a member's own
 *   upload behind `branding.svgLogo`, never on a server-stored file.
 */

export const BRAND_LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const BRAND_LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type BrandLogoMime = (typeof BRAND_LOGO_TYPES)[number];
const EXT: Record<BrandLogoMime, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export type BrandLogoFetch =
  | { ok: true; mime: BrandLogoMime; name: string; bytes: Buffer }
  | { ok: false; reason: "bad_url" | "unreachable" | "too_large" | "wrong_type" };

/** The image type from its first bytes, or null when it is none of the allowed three. */
export function brandLogoMime(b: Buffer): BrandLogoMime | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return "image/png";
  if (
    b.length > 12 &&
    b.subarray(0, 4).toString("latin1") === "RIFF" &&
    b.subarray(8, 12).toString("latin1") === "WEBP"
  )
    return "image/webp";
  return null;
}

/** Download the provider's logo under the guards; `hop` is the network (a test passes a fake). */
export async function fetchBrandLogo(url: string, hop?: Hop): Promise<BrandLogoFetch> {
  if (!previewableUrl(url)) return { ok: false, reason: "bad_url" };
  let got: Awaited<ReturnType<typeof guardedGet>>;
  try {
    got = await guardedGet(
      url,
      {
        accept: BRAND_LOGO_TYPES.join(", "),
        maxBytes: BRAND_LOGO_MAX_BYTES,
        userAgent: "Academorix-BrandImport/1",
      },
      hop,
    );
  } catch (e) {
    return { ok: false, reason: e instanceof GuardedFetchTooLarge ? "too_large" : "unreachable" };
  }
  if (!got || got.body.length === 0) return { ok: false, reason: "unreachable" };
  const header = got.contentType.split(";")[0]?.trim() ?? "";
  if (header && (!header.startsWith("image/") || header.includes("svg")))
    return { ok: false, reason: "wrong_type" };
  const mime = brandLogoMime(got.body);
  if (!mime) return { ok: false, reason: "wrong_type" };
  return { ok: true, mime, name: `website-logo.${EXT[mime]}`, bytes: got.body };
}
