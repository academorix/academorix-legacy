import type { Underlay } from "./types";

/*
 * "Draw it from the picture" (E6, ACA-1275): what the editor sends with the tracing picture. The picture is the
 * academy's own (a site plan, a drawing, a drone photo); its scale is the one the person set on the underlay (two
 * marked points and a typed length), so the marked length sent is the picture's whole width in metres.
 *
 * The picture is ALWAYS redrawn on a canvas before it is sent: that drops everything but the pixels (a photo's GPS
 * position, camera and date travel in its metadata), scales a large one down to at most SEND_MAX_SIDE pixels on its
 * longer side and keeps it under the AI service's 4 MB. It is sent for this one draft and never kept by the server.
 * Places only: nothing here holds a person.
 */

/** The longer side as sent (a vision model reads a plan well at this size; a larger one is scaled down server-side anyway). */
export const SEND_MAX_SIDE = 2048;
/** The AI service's cap per picture (decoded bytes). */
export const SEND_MAX_BYTES = 4 * 1024 * 1024;

export type PictureReadiness = "ready" | "noPicture" | "noScale";

/** Whether the underlay can be drawn from: an image with a known size and a set scale. */
export function pictureReadiness(u: Underlay | null): PictureReadiness {
  if (!u || u.kind !== "image" || !u.src || !u.pixels) return "noPicture";
  if (!u.calibrated || !(u.scale > 0)) return "noScale";
  return "ready";
}

/** The size to send: the picture's own, or scaled down so its longer side is `maxSide`. Whole pixels, at least 1. */
export function sendSize(
  pixels: readonly [number, number],
  maxSide = SEND_MAX_SIDE,
): { width: number; height: number } {
  const [w, h] = pixels;
  const k = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/**
 * The marked length for the picture as sent: its top edge, from corner to corner, and that edge's real length (the
 * underlay's metres per pixel times its own width). Scaling the picture down changes the pixels, not the metres.
 */
export function pictureMark(
  u: Pick<Underlay, "pixels" | "scale">,
  sent: { width: number; height: number },
): { a: { x: number; y: number }; b: { x: number; y: number }; metres: number } {
  const width = u.pixels ? u.pixels[0] : sent.width;
  return {
    a: { x: 0, y: 0 },
    b: { x: sent.width, y: 0 },
    metres: Math.round(width * u.scale * 100) / 100,
  };
}

/** Bytes of a base64 text, decoded. */
export function base64Bytes(data: string): number {
  const pad = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return (data.length / 4) * 3 - pad;
}

/** JPEG qualities tried in turn until the picture fits SEND_MAX_BYTES. */
const QUALITIES = [0.9, 0.75, 0.6] as const;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.addEventListener("load", () => resolve(img), { once: true });
    img.addEventListener("error", () => reject(new Error("picture")), { once: true });
    img.src = src;
  });
}

/**
 * The tracing picture as sent: redrawn on a canvas (metadata dropped), scaled down, as JPEG base64 under the cap.
 * Rejects when the browser cannot read or encode it.
 */
export async function preparePicture(u: Underlay): Promise<{
  picture: { mediaType: "image/jpeg"; data: string };
  size: { width: number; height: number };
}> {
  if (!u.src || !u.pixels) throw new Error("picture");
  const img = await loadImage(u.src);
  const size = sendSize(u.pixels);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("picture");
  // a transparent PNG would turn black as JPEG: paint white under it
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(img, 0, 0, size.width, size.height);
  for (const q of QUALITIES) {
    const url = canvas.toDataURL("image/jpeg", q);
    const data = url.slice(url.indexOf(",") + 1);
    if (data && base64Bytes(data) <= SEND_MAX_BYTES)
      return { picture: { mediaType: "image/jpeg", data }, size };
  }
  throw new Error("picture");
}
