import { ImageResponse } from "next/og";
import type { CSSProperties } from "react";

import type { Locale } from "@/lib/i18n/locale";

import { rtlWords } from "./arabic-shape";
import { ogAssets } from "./assets";
import { OG_COLORS, OG_SIZE } from "./tokens";

export interface OgCardInput {
  locale: Locale;
  /** Small volt line above the title (a section eyebrow, a collection or sport name). */
  eyebrow: string;
  title: string;
  subtitle?: string;
  /** A pill next to the eyebrow ("Planned", "Coming soon"). */
  badge?: string;
  /** The inline-end edge stripe: volt, or a sport's programme colour. */
  tint?: string;
  /** Bottom inline-end line; defaults to the site's host name. */
  footnote?: string;
}

/**
 * Cuts `text` to at most `max` characters: at the last sentence end in the second half if
 * there is one (no ellipsis), else at a word boundary with an ellipsis. Never mid-word.
 */
export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  // A sentence end is `.`, `!`, `?`, `؟` or `۔` followed by a space (or the cut edge's next char).
  const sentences = [...cut.matchAll(/[.!?؟۔](?=\s|$)/gu)];
  const end = sentences.length ? sentences[sentences.length - 1]!.index + 1 : 0;
  const atEnd = t[end] === undefined || t[end] === " ";
  if (end > max * 0.5 && atEnd) return t.slice(0, end);
  const room = t.slice(0, max - 1);
  const at = room.lastIndexOf(" ");
  return `${(at > max * 0.5 ? room.slice(0, at) : room).replace(/[\s,.;:–—،؛-]+$/u, "")}…`;
}

/** Title size by length: short titles shout, long ones still fit three lines. */
function titleSize(title: string, rtl: boolean): number {
  const n = title.length;
  const steps = rtl ? [88, 76, 64, 54] : [112, 96, 80, 66];
  return n <= 20 ? steps[0]! : n <= 34 ? steps[1]! : n <= 52 ? steps[2]! : steps[3]!;
}

/**
 * A run of text. Latin renders as-is. Arabic is pre-shaped and laid out one word per flex
 * item in `row-reverse` (see `arabic-shape.ts`) — Satori has no bidi of its own.
 */
function Words({ text, rtl, style }: { text: string; rtl: boolean; style: CSSProperties }) {
  if (!rtl) return <div style={{ display: "flex", ...style }}>{text}</div>;
  const gap = Math.round(Number(style.fontSize ?? 30) * 0.28);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "row-reverse",
        flexWrap: "wrap",
        columnGap: gap,
        ...style,
      }}
    >
      {rtlWords(text).map((pieces, i) => (
        <div key={i} style={{ display: "flex", whiteSpace: "nowrap" }}>
          {pieces.map((p, j) => (
            <span key={j}>{p}</span>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * The brand share card, 1200×630: night ground with the slash-field pattern fading in toward
 * the inline end, a volt speed bar and eyebrow, the title in Barlow Condensed (Changa on
 * `/ar`, right-aligned), the description, the locale's wordmark and a tint stripe on the
 * inline-end edge. Text and brand marks only — never a photo, so never a child's image.
 */
export async function renderOgCard(input: OgCardInput): Promise<ImageResponse> {
  const { locale, badge, tint = OG_COLORS.volt } = input;
  const rtl = locale === "ar";
  const assets = await ogAssets(locale);
  const title = clip(input.title, 90);
  const subtitle = input.subtitle ? clip(input.subtitle, rtl ? 130 : 150) : undefined;
  const eyebrow = clip(input.eyebrow, 48);
  const row = rtl ? "row-reverse" : "row";
  const start = rtl ? "flex-end" : "flex-start";
  const body = rtl ? "Tajawal" : "Barlow, Roboto";
  const wordmarkHeight = rtl ? 56 : 46;

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        position: "relative",
        background: OG_COLORS.night,
        color: OG_COLORS.chalk,
        fontFamily: body,
      }}
    >
      {/* Brand pattern, faded out under the text side. */}
      <div
        style={{
          position: "absolute",
          top: 0,
          width: "100%",
          height: "100%",
          display: "flex",
          backgroundImage: `url(${assets.pattern.uri})`,
          backgroundSize: `${assets.pattern.width}px ${assets.pattern.height}px`,
          backgroundRepeat: "repeat",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 0,
          width: "100%",
          height: "100%",
          display: "flex",
          backgroundImage: `linear-gradient(${rtl ? "to left" : "to right"}, ${OG_COLORS.night} 30%, rgba(9, 11, 8, 0.72) 62%, rgba(9, 11, 8, 0.25) 100%)`,
        }}
      />
      {/* Tint stripe on the inline-end edge. Satori lays out physically, so every direction in
          this card is chosen per locale (`rtl`) rather than written as a logical property. */}
      <div
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          // rtl-physical: Satori has no logical insets; the side is picked per locale.
          [rtl ? "left" : "right"]: 0,
          width: 20,
          background: tint,
          display: "flex",
        }}
      />
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          alignItems: start,
          width: "100%",
          height: "100%",
          padding: rtl ? "64px 84px 56px 76px" : "64px 76px 56px 84px",
        }}
      >
        <div style={{ display: "flex", flexDirection: row, alignItems: "center", gap: 20 }}>
          <div
            style={{
              width: 20,
              height: 40,
              background: OG_COLORS.volt,
              transform: "skewX(-12deg)",
              display: "flex",
            }}
          />
          <Words
            text={rtl ? eyebrow : eyebrow.toUpperCase()}
            rtl={rtl}
            style={{
              fontSize: rtl ? 30 : 26,
              fontWeight: 700,
              letterSpacing: rtl ? 0 : 4,
              color: OG_COLORS.volt,
            }}
          />
          {badge ? (
            <div
              style={{
                display: "flex",
                background: OG_COLORS.volt,
                color: OG_COLORS.ink,
                padding: "6px 16px",
                borderRadius: 999,
              }}
            >
              <Words
                text={rtl ? badge : badge.toUpperCase()}
                rtl={rtl}
                style={{ fontSize: 22, fontWeight: 700, letterSpacing: rtl ? 0 : 2 }}
              />
            </div>
          ) : null}
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: start,
            gap: 22,
            width: 1000,
          }}
        >
          <Words
            text={rtl ? title : title.toUpperCase()}
            rtl={rtl}
            style={{
              fontFamily: rtl ? "Changa" : "Barlow Condensed, Roboto Condensed",
              fontWeight: 800,
              fontStyle: rtl ? "normal" : "italic",
              fontSize: titleSize(title, rtl),
              lineHeight: rtl ? 1.25 : 0.95,
              letterSpacing: rtl ? 0 : -1,
              width: 1000,
            }}
          />
          {subtitle ? (
            <Words
              text={subtitle}
              rtl={rtl}
              style={{
                fontSize: rtl ? 32 : 30,
                fontWeight: 500,
                lineHeight: 1.35,
                color: OG_COLORS.muted,
                width: 940,
              }}
            />
          ) : null}
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: row,
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <img
            alt=""
            src={assets.wordmark}
            height={wordmarkHeight}
            width={Math.round(wordmarkHeight * assets.wordmarkRatio)}
          />
          <div
            style={{
              display: "flex",
              fontFamily: "Barlow, Roboto",
              fontSize: 24,
              fontWeight: 500,
              letterSpacing: 1,
              color: OG_COLORS.muted,
            }}
          >
            {input.footnote ?? "academorix.com"}
          </div>
        </div>
      </div>
    </div>,
    { ...OG_SIZE, fonts: assets.fonts },
  );
}
