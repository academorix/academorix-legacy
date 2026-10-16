/**
 * Figentra file contract:
 * Purpose: the kinetic headline — display type (Barlow Condensed 900 italic / Changa 800 in Arabic) led by the volt
 *          speed bar; each line wipes in behind a 12°-leaning edge from the reading start, then leaves with ease-drive.
 * Scope: apps/reels components.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import type { CSSProperties } from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { DUR, EASE, EXIT_RATIO, LEAN_DEG, leanSkew, msToFrames } from "../brand/motion";
import { C, displayType, type Lang, useLang } from "../brand/theme";

/** Greedy word wrap to at most `maxChars` per line (a long single word keeps its own line). */
export function wrapLines(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let line = "";
  // A figure stays with its words: the one before it ("الساعة 4،", "AED 249") and, when it ends no clause, the one after ("12 ميزة", "15 DAYS").
  const words = text
    .trim()
    .replace(/([^\s.،,:؟?!]) (?=\d)/g, "$1\u00A0")
    .replace(/(^|\s)(\d[\d/.,]*) (?=\S)/g, "$1$2\u00A0")
    .split(/[ \t\n]+/);
  for (const word of words) {
    if (line && (line + " " + word).length > maxChars) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

/** Display size that fits the longest line into `width` (condensed caps ≈ 0.47 em per char, Changa ≈ 0.56 em). */
export function fitDisplaySize(lines: string[], width: number, max: number, lang: Lang): number {
  const longest = Math.max(...lines.map((l) => l.length), 1);
  const em = lang === "ar" ? 0.56 : 0.47;
  return Math.min(max, Math.floor(width / (longest * em)));
}

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export function KineticHeadline({
  text,
  width,
  maxSize = 150,
  maxChars,
  start = 0,
  end,
  bar = true,
  stagger = 3,
  color = C.foreground,
  accentLast = false,
  maxLines = 5,
  style,
}: {
  text: string;
  /** Available width in px (the text block, bar excluded). */
  width: number;
  maxSize?: number;
  maxChars?: number;
  start?: number;
  /** Frame the headline is gone by (exit finishes here). */
  end?: number;
  bar?: boolean;
  /** Frames between lines. */
  stagger?: number;
  color?: string;
  /** Set the last line in volt (one accent per layout). */
  accentLast?: boolean;
  /** At most this many lines (the measure widens to fit). */
  maxLines?: number;
  style?: CSSProperties;
}) {
  const frame = useCurrentFrame();
  const { lang, dir, ground } = useLang();
  // Widen the measure until the text fits in `maxLines`; the size then shrinks to the width.
  let measure = maxChars ?? (lang === "ar" ? 16 : 14);
  let lines = wrapLines(text, measure);
  while (lines.length > maxLines && measure < 60) lines = wrapLines(text, ++measure);
  const size = fitDisplaySize(lines, width, maxSize, lang);
  const type = displayType(lang, size);
  const enterF = msToFrames(DUR.sweep);
  const exitF = msToFrames(DUR.sweep * EXIT_RATIO);
  const exit =
    end === undefined
      ? 0
      : interpolate(frame, [end - exitF, end], [0, 1], { ...clamp, easing: EASE.drive });
  const barIn = interpolate(frame, [start, start + msToFrames(DUR.sprint)], [0, 1], {
    ...clamp,
    easing: EASE.burst,
  });
  // How far (in % of the line width) a 12° edge leans across one line of type.
  const lineH = lang === "ar" ? size * 0.86 * 1.2 : size * 0.88;
  const slant = ((Math.tan((Math.abs(LEAN_DEG) * Math.PI) / 180) * lineH) / width) * 100;

  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: size * 0.2, ...style }}>
      {bar ? (
        <span
          aria-hidden
          style={{
            flex: "none",
            width: Math.round(size * 0.26),
            height: size * (lang === "ar" ? 0.9 : 0.8),
            marginTop: size * (lang === "ar" ? 0.18 : 0.05),
            background: C.volt,
            boxShadow: ground === "paper" ? `0 0 0 1.5px ${C.graphite}` : undefined,
            transform: `translateX(${(-1 + barIn) * 40 * dir + exit * 40 * dir}px) ${leanSkew(dir)}`,
            opacity: Math.min(barIn, 1 - exit),
          }}
        />
      ) : null}
      <div style={{ ...type, color, display: "grid" }}>
        {lines.map((line, i) => {
          const s = start + i * stagger;
          const p = interpolate(frame, [s, s + enterF], [0, 1], { ...clamp, easing: EASE.burst });
          // A clip edge that leans 12° wipes from the reading start; the exit wipes it on out ahead.
          const reveal = p * (100 + slant) - exit * (100 + slant);
          const edge = (v: number) => (dir === 1 ? `${v}%` : `${100 - v}%`);
          const clip =
            exit > 0
              ? `polygon(${edge(-reveal + 100 + slant)} 0, ${edge(200 + slant)} 0, ${edge(200)} 100%, ${edge(-reveal + 100)} 100%)`
              : `polygon(${edge(-slant)} 0, ${edge(reveal)} 0, ${edge(reveal - slant)} 100%, ${edge(-slant)} 100%)`;
          return (
            <span
              key={`${i}-${line}`}
              style={{
                display: "block",
                whiteSpace: "nowrap",
                paddingInline: size * 0.06,
                marginInline: -size * 0.06,
                clipPath: clip,
                translate: `${(1 - p) * -size * 0.25 * dir + exit * size * 0.25 * dir}px 0px`,
                color: accentLast && i === lines.length - 1 ? C.volt : undefined,
              }}
            >
              {line}
            </span>
          );
        })}
      </div>
    </div>
  );
}
