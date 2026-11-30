import type { CSSProperties } from "react";

import { rtlWords } from "./arabic-shape.function";
import { OG_COLORS } from "./tokens.function";

/**
 * A run of text. Latin renders as-is. Arabic is pre-shaped and laid out one word per flex
 * item in `row-reverse` (see `arabic-shape.ts`): Satori has no bidi of its own.
 *
 * `mark` is the index of one word that sits on the lime marker (PAGE-TYPES 8: the highlighted
 * headline word): a lime slab on the brand's 12 degree lean behind the word, the word in ink.
 */
export function Words({
  text,
  rtl,
  style,
  mark,
}: {
  text: string;
  rtl: boolean;
  style: CSSProperties;
  mark?: number;
}) {
  const gap = Math.round(Number(style.fontSize ?? 30) * 0.28);
  const words = rtl ? rtlWords(text) : text.split(/\s+/).filter(Boolean);
  if (!rtl && mark === undefined) return <div style={{ display: "flex", ...style }}>{text}</div>;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: rtl ? "row-reverse" : "row",
        flexWrap: "wrap",
        columnGap: gap,
        ...style,
      }}
    >
      {words.map((w, i) => {
        const piece = Array.isArray(w) ? (
          w.map((p, j) => <span key={j}>{p}</span>)
        ) : (
          <span>{w}</span>
        );
        if (i !== mark)
          return (
            <div key={i} style={{ display: "flex", whiteSpace: "nowrap" }}>
              {piece}
            </div>
          );
        return (
          <div
            key={i}
            style={{
              display: "flex",
              position: "relative",
              whiteSpace: "nowrap",
              padding: "0 14px",
              margin: "0 -14px",
              color: OG_COLORS.ink,
            }}
          >
            <div
              style={{
                position: "absolute",
                top: 2,
                bottom: 0,
                left: 0,
                right: 0,
                background: OG_COLORS.volt,
                transform: "skewX(-12deg)",
                display: "flex",
              }}
            />
            <div style={{ display: "flex", position: "relative" }}>{piece}</div>
          </div>
        );
      })}
    </div>
  );
}

/** The index of the word to put on the marker: the last word of `mark` found in `text`, else the last word. */
export function markIndex(text: string, mark: string | undefined): number | undefined {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return undefined;
  const plain = (w: string) => w.replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
  const want = mark ? plain(mark.split(/\s+/).filter(Boolean).at(-1) ?? "") : "";
  const at = want ? words.findLastIndex((w) => plain(w) === want) : -1;
  return at >= 0 ? at : words.length - 1;
}
