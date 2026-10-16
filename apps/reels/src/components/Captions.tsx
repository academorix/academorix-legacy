/**
 * Figentra file contract:
 * Purpose: word-by-word captions in the kit's subtitle style (solid Night box, Barlow 600 / Tajawal 500, max 2 lines ×
 *          42 chars; never translucent, never volt). Spoken words turn foreground; the current word carries a skewed
 *          amber signal underline. Arabic runs RTL. Timings come from <id>.words.json or are built from onScreen lines.
 * Scope: apps/reels components.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { Fragment } from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { leanSkew, SUBTITLES } from "../brand/motion";
import { C, FONT, useLang } from "../brand/theme";
import type { WordTiming } from "../content/schema";

export type Cue = { startMs: number; endMs: number; lines: WordTiming[][] };

/** Groups word timings into cues of ≤ `maxLines` lines × ≤ `maxChars` characters, breaking early on long pauses. */
export function buildCues(
  words: WordTiming[],
  maxChars: number = SUBTITLES.maxCharsPerLine,
  maxLines: number = SUBTITLES.maxLines,
): Cue[] {
  const cues: Cue[] = [];
  let lines: WordTiming[][] = [[]];
  const len = (l: WordTiming[]) => l.reduce((n, w) => n + w.text.length + 1, -1);
  const flush = () => {
    const all = lines.flat();
    if (all.length)
      cues.push({ startMs: all[0]!.startMs, endMs: all[all.length - 1]!.endMs, lines });
    lines = [[]];
  };
  let prev: WordTiming | undefined;
  for (const w of words) {
    if (prev && w.startMs - prev.endMs > 450) flush();
    const line = lines[lines.length - 1]!;
    if (line.length && len(line) + 1 + w.text.length > maxChars) {
      if (lines.length >= maxLines) flush();
      else lines.push([]);
    }
    lines[lines.length - 1]!.push(w);
    prev = w;
    if (/[.!?؟]$/.test(w.text)) flush();
  }
  flush();
  return cues;
}

/** Spreads the words of each line evenly across [startMs, endMs) — the silent-track fallback. */
export function timeLines(lines: { text: string; startMs: number; endMs: number }[]): WordTiming[] {
  return lines.flatMap(({ text, startMs, endMs }) => {
    const words = text.trim().split(/\s+/).filter(Boolean);
    const span = (endMs - startMs) * 0.85; // leave the last 15 % as a read-hold
    const weights = words.map((w) => w.length + 2);
    const total = weights.reduce((a, b) => a + b, 0);
    let t = startMs;
    return words.map((word, i) => {
      const d = (span * weights[i]!) / total;
      const w = {
        text: word,
        startMs: Math.round(t),
        endMs: Math.round(i === words.length - 1 ? endMs : t + d),
      };
      t += d;
      return w;
    });
  });
}

/** Renders the active cue; `bottom` is the px gap from the frame's bottom edge (keep it above the platform zone). */
export function Captions({
  words,
  bottom,
  scale = 1,
}: {
  words: WordTiming[];
  bottom: number;
  scale?: number;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { lang, dir } = useLang();
  const t = (frame / fps) * 1000;
  const cue = buildCues(words).find((c) => t >= c.startMs && t < c.endMs + 250);
  if (!cue) return null;
  const ar = lang === "ar";
  const size = (ar ? SUBTITLES.arabic.sizePx : SUBTITLES.latin.sizePx) * scale;
  return (
    <div
      style={{
        position: "absolute",
        insetInline: 0,
        bottom,
        display: "grid",
        justifyItems: "center",
        gap: 6 * scale,
      }}
    >
      {cue.lines.map((line, li) => (
        <span
          key={li}
          style={{
            background: C.night,
            color: C.muted,
            fontFamily: ar ? FONT.arBody : FONT.body,
            fontWeight: ar ? 500 : 600,
            fontSize: size,
            lineHeight: ar ? SUBTITLES.arabic.lineHeight : SUBTITLES.latin.lineHeight,
            padding: `${4 * scale}px ${20 * scale}px`,
            borderRadius: 4,
            maxWidth: "42ch",
          }}
        >
          {line.map((w, wi) => {
            const spoken = t >= w.startMs;
            const current = spoken && t < w.endMs;
            return (
              <Fragment key={wi}>
                <span style={{ position: "relative", color: spoken ? C.foreground : undefined }}>
                  {w.text}
                  {current ? (
                    <span
                      aria-hidden
                      style={{
                        position: "absolute",
                        insetInline: 0,
                        bottom: ar ? 2 * scale : -2 * scale,
                        height: 4 * scale,
                        background: C.amber,
                        transform: leanSkew(dir),
                      }}
                    />
                  ) : null}
                </span>
                {wi < line.length - 1 ? " " : ""}
              </Fragment>
            );
          })}
        </span>
      ))}
    </div>
  );
}
