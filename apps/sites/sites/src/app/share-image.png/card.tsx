import { ImageResponse } from "next/og";

import { SHARE_CARD_SIZE } from "@/src/functions/seo.function";

import { hasArabic, rtlWords } from "./arabic-shape";
import { SHARE_FONT_BASE64 } from "./fonts.embedded";

/*
 * The generated share card of an academy page (SEO-T09, audit A2), 1200 x 630: the academy's
 * brand colour as the ground, its logo on a white tile, its name and the page's title, and the
 * site's address. Text and the academy's own logo only: never a photo, never a person.
 */

export interface ShareCardInput {
  /** The card's reading side follows the page language: Arabic puts everything on the right. */
  rtl: boolean;
  name: string | null;
  title: string | null;
  /** The site's primary host, shown at the foot. */
  host: string;
  /** The logo as a `data:` URI (already fetched and checked), or null. */
  logo: string | null;
  ground: string;
  ink: string;
}

interface Font {
  name: string;
  data: ArrayBuffer;
  weight: 700;
  style: "normal";
}

/** Base64 → the ArrayBuffer Satori wants (no Node `Buffer`: the Worker may lack it). */
function bytesOf(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

let fonts: Font[] | null = null;
/** Roboto for Latin and Cyrillic, Tajawal for Arabic (decoded once per process). */
function shareFonts(): Font[] {
  fonts ??= Object.entries(SHARE_FONT_BASE64).map(([name, b64]) => ({
    name,
    data: bytesOf(b64),
    weight: 700,
    style: "normal",
  }));
  return fonts;
}

/** Name size by length: a short name fills the card, a long one still fits three lines. */
function nameSize(name: string): number {
  const n = name.length;
  return n <= 18 ? 104 : n <= 30 ? 88 : n <= 45 ? 72 : 60;
}

/**
 * A line of text laid out word by word. Satori has no bidi and doesn't join Arabic letters, so
 * Arabic words are pre-shaped (`arabic-shape.ts`) and run `row-reverse`. `end` puts the line on
 * the card's reading side for an Arabic page.
 */
function Words({
  text,
  end,
  fontSize,
  color,
  opacity,
}: {
  text: string;
  end: boolean;
  fontSize: number;
  color: string;
  opacity?: number;
}) {
  const arabic = hasArabic(text);
  const words = arabic
    ? rtlWords(text)
    : text
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => [w]);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: arabic ? "row-reverse" : "row",
        flexWrap: "wrap",
        // In row-reverse the main axis starts on the reading side.
        justifyContent: end === arabic ? "flex-start" : "flex-end",
        columnGap: Math.round(fontSize * 0.28),
        width: 1040,
        fontSize,
        lineHeight: arabic ? 1.3 : 1.08,
        color,
        // Satori throws on a style key whose value is undefined.
        ...(opacity === undefined ? {} : { opacity }),
      }}
    >
      {words.map((pieces, i) => (
        <div key={i} style={{ display: "flex", whiteSpace: "nowrap" }}>
          {pieces.map((p, j) => (
            <span key={j}>{p}</span>
          ))}
        </div>
      ))}
    </div>
  );
}

export function renderShareCard(input: ShareCardInput, headers: HeadersInit): ImageResponse {
  const { rtl, name, title, host, logo, ground, ink } = input;
  const side = rtl ? "flex-end" : "flex-start";
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        alignItems: side,
        padding: "72px 80px",
        background: ground,
        color: ink,
        fontFamily: "Roboto, Tajawal",
        fontWeight: 700,
      }}
    >
      {logo ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 148,
            height: 148,
            padding: 16,
            borderRadius: 28,
            background: "#ffffff",
            border: "2px solid rgba(20, 22, 26, 0.08)",
          }}
        >
          <img alt="" height={112} src={logo} style={{ objectFit: "contain" }} width={112} />
        </div>
      ) : (
        <div style={{ display: "flex", height: 148 }} />
      )}
      <div style={{ display: "flex", flexDirection: "column", alignItems: side, gap: 20 }}>
        {name ? <Words color={ink} end={rtl} fontSize={nameSize(name)} text={name} /> : null}
        {title ? <Words color={ink} end={rtl} fontSize={44} opacity={0.82} text={title} /> : null}
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: rtl ? "row-reverse" : "row",
          alignItems: "center",
          gap: 16,
          fontSize: 28,
          opacity: 0.8,
        }}
      >
        <div style={{ display: "flex", width: 40, height: 6, borderRadius: 3, background: ink }} />
        <div style={{ display: "flex" }}>{host}</div>
      </div>
    </div>,
    { ...SHARE_CARD_SIZE, fonts: shareFonts(), headers },
  );
}
