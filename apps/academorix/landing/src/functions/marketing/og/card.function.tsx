import { ImageResponse } from "next/og";

import type { Locale } from "@/src/functions/i18n/locale.function";

import { ogAssets } from "./assets.function";
import { OgFrame, type OgFrameInput } from "./frames.function";
import { markIndex, Words } from "./text.function";
import { OG_COLORS, OG_SIZE } from "./tokens.function";

export interface OgCardInput {
  locale: Locale;
  /** Small volt line above the title (a section eyebrow, a collection or sport name). */
  eyebrow: string;
  title: string;
  subtitle?: string;
  /** A pill next to the eyebrow ("New", "Live"). */
  badge?: string;
  /** The small bar before the eyebrow: volt, or a sport's programme colour. */
  tint?: string;
  /** Under the wordmark; defaults to the site's host name ("academorix.com/product/schedule"). */
  footnote?: string;
  /** The title's one word on the lime marker (the hero's `titleMark`); the last word when absent. */
  mark?: string;
  /** A product frame on the inline end: a part of the product, never a name (PAGE-TYPES 22). */
  frame?: Omit<OgFrameInput, "locale">;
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

/** Title size by length: short titles shout, long ones still fit three or four lines. */
function titleSize(title: string, rtl: boolean, framed: boolean): number {
  const n = title.length;
  const steps = framed
    ? rtl
      ? [84, 72, 62, 54]
      : [104, 90, 78, 66]
    : rtl
      ? [88, 76, 64, 54]
      : [112, 96, 80, 66];
  return n <= 20 ? steps[0]! : n <= 34 ? steps[1]! : n <= 52 ? steps[2]! : steps[3]!;
}

/**
 * The brand share card, 1200x630 (board LandOgTemplates): Night ground with the slash-field
 * pattern, a small lime bar and the eyebrow, the title in Barlow Condensed (Changa on `/ar`,
 * right-aligned) with one word on the lime marker, the wordmark with the address under it, and
 * optionally a Paper product frame on the inline end cut by the bottom edge. Text and brand
 * marks only: never a photo and never a person's name, so never a child's.
 */
export async function renderOgCard(input: OgCardInput): Promise<ImageResponse> {
  const { locale, badge, tint = OG_COLORS.volt } = input;
  const rtl = locale === "ar";
  const framed = Boolean(input.frame);
  const assets = await ogAssets(locale);
  const title = clip(input.title, 90);
  const subtitle = input.subtitle && !framed ? clip(input.subtitle, rtl ? 130 : 150) : undefined;
  const eyebrow = clip(input.eyebrow, 48);
  const row = rtl ? "row-reverse" : "row";
  const start = rtl ? "flex-end" : "flex-start";
  const body = rtl ? "Tajawal" : "Barlow, Roboto";
  const display = rtl ? "Changa" : "Barlow Condensed, Roboto Condensed";
  const wordmarkHeight = rtl ? 56 : 46;
  const shown = rtl ? title : title.toUpperCase();
  const textWidth = framed ? 600 : 1000;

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
      {/* Satori lays out physically, so every direction in this card is chosen per locale
          (`rtl`) rather than written as a logical property. */}
      {framed ? (
        <OgFrame body={body} display={display} input={{ ...input.frame!, locale }} />
      ) : (
        // Three speed bars on the lean, top inline end: the picture's only decoration.
        <div
          style={{
            position: "absolute",
            top: 56,
            [rtl ? "left" : "right"]: 64,
            display: "flex",
            flexDirection: "column",
            alignItems: rtl ? "flex-start" : "flex-end",
            gap: 10,
          }}
        >
          {[220, 160, 100].map((w) => (
            <div
              key={w}
              style={{
                width: w,
                height: 9,
                background: OG_COLORS.volt,
                transform: "skewX(-12deg)",
                display: "flex",
              }}
            />
          ))}
        </div>
      )}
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
        <div style={{ display: "flex", flexDirection: row, alignItems: "center", gap: 16 }}>
          <div
            style={{
              width: 12,
              height: 28,
              background: tint,
              transform: "skewX(-12deg)",
              display: "flex",
            }}
          />
          <Words
            text={rtl ? eyebrow : eyebrow.toUpperCase()}
            rtl={rtl}
            style={{
              fontSize: rtl ? 28 : 24,
              fontWeight: 700,
              letterSpacing: rtl ? 0 : 4,
              color: OG_COLORS.muted,
            }}
          />
          {badge && framed ? (
            <div
              style={{
                display: "flex",
                background: OG_COLORS.volt,
                color: OG_COLORS.ink,
                padding: "4px 14px",
                borderRadius: 999,
              }}
            >
              <Words
                text={rtl ? badge : badge.toUpperCase()}
                rtl={rtl}
                style={{ fontSize: 20, fontWeight: 700, letterSpacing: rtl ? 0 : 2 }}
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
            width: textWidth,
          }}
        >
          <Words
            mark={markIndex(shown, input.mark)}
            text={shown}
            rtl={rtl}
            style={{
              fontFamily: display,
              fontWeight: 800,
              fontStyle: rtl ? "normal" : "italic",
              fontSize: titleSize(title, rtl, framed),
              lineHeight: rtl ? 1.25 : 0.98,
              letterSpacing: rtl ? 0 : -1,
              width: textWidth,
              rowGap: rtl ? 0 : 6,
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
            alignItems: "flex-end",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", alignItems: start, gap: 10 }}>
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
          {badge && !framed ? (
            <div
              style={{
                display: "flex",
                border: `2px solid ${OG_COLORS.muted}`,
                color: OG_COLORS.chalk,
                padding: "6px 18px",
                borderRadius: 999,
              }}
            >
              <Words
                text={badge}
                rtl={rtl}
                style={{ fontSize: 24, fontWeight: 700, letterSpacing: rtl ? 0 : 1 }}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    { ...OG_SIZE, fonts: assets.fonts },
  );
}
