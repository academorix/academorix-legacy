import { Font, renderToBuffer } from "@react-pdf/renderer";
import type { ReactElement } from "react";

export {
  Document,
  G,
  Image,
  Page,
  Path,
  Polygon,
  StyleSheet,
  Svg,
  Text,
  View,
} from "@react-pdf/renderer";
export { PdfTable, type PdfColumn } from "./table";

/** One font face. `data` is the raw font file (woff / ttf / otf); `family` is the name styles refer to. */
export interface FontFace {
  family: string;
  data: Uint8Array;
  weight?: number;
  style?: "normal" | "italic";
}

/** Registered once per process: re-registering the same family/weight would just stack duplicates. */
const registered = new Set<string>();

/** Makes the faces available to `fontFamily` in styles. Fonts are always passed in, never bundled here. */
export function registerFonts(faces: readonly FontFace[]): void {
  for (const f of faces) {
    const key = `${f.family}/${f.weight ?? 400}/${f.style ?? "normal"}`;
    if (registered.has(key)) continue;
    registered.add(key);
    Font.register({
      family: f.family,
      // react-pdf takes a path or a URL; a data URL carries the bytes with no filesystem access.
      src: `data:application/octet-stream;base64,${Buffer.from(f.data).toString("base64")}`,
      fontWeight: f.weight ?? 400,
      fontStyle: f.style ?? "normal",
    });
  }
  // Never hyphenate: Arabic words must not be split, and invoice lines read better unbroken.
  Font.registerHyphenationCallback((word) => [word]);
}

/** Renders a `<Document>` element to PDF bytes. */
export async function renderPdf(document: ReactElement): Promise<Uint8Array> {
  // `renderToBuffer` is typed for a Document element; callers pass exactly that.
  return new Uint8Array(await renderToBuffer(document as never));
}

/**
 * `SAR 1,150.00` — ISO code, Latin digits in every language (brand decision), the currency's own
 * number of minor digits (BHD has three). Negative amounts keep the sign before the code.
 */
export function formatMoney(amountMinor: number, currency: string): string {
  const nf = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    currencyDisplay: "code",
  });
  const digits = nf.resolvedOptions().maximumFractionDigits ?? 2;
  const out = nf.format(Math.abs(amountMinor) / 10 ** digits).replace(/ /g, " ");
  return amountMinor < 0 ? `-${out}` : out;
}

/** `15 Oct 2026` / `15 أكتوبر 2026` / `15 окт. 2026 г.` — Latin digits in every language (brand decision). */
export function formatDate(iso: string, locale: "en" | "ar" | "ru" = "en"): string {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return new Intl.DateTimeFormat(
    locale === "ar" ? "ar-u-nu-latn" : locale === "ru" ? "ru" : "en-GB",
    {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    },
  ).format(d);
}
