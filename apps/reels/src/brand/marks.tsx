/**
 * Figentra file contract:
 * Purpose: the outlined marks (symbol, wordmarks, lockup + endorsement), pictograms and brand patterns as components.
 *          The marks are static images: they never draw on, morph, scale-bounce or recolour here.
 * Scope: apps/reels brand layer.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import type { CSSProperties } from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import { LEAN_DEG } from "./motion";
import { C, type Lang, useLang } from "./theme";

/** The A symbol in volt (outlined file). */
export function BrandSymbol({ size, style }: { size: number; style?: CSSProperties }) {
  const { ground } = useLang();
  return (
    <Img
      src={staticFile(`brand/logos/symbol-${ground === "paper" ? "grass-volt" : "volt"}.svg`)}
      style={{ width: size, height: size, display: "block", ...style }}
    />
  );
}

// Outlined artwork proportions (viewBox) — the lockup is laid out from these, never from live text.
// `dark` artwork is for the Night ground, `light` for Paper (grass symbol, graphite name).
type G = "dark" | "light";
const EN_LOGO = { file: (g: G) => `brand/logos/logo-en-${g}.svg`, w: 420, h: 64 };
const AR_WORDMARK = { file: (g: G) => `brand/logos/wordmark-ar-${g}.svg`, w: 336.92, h: 80 };
const ENDORSE = {
  en: {
    file: (g: G) => `brand/logos/endorsement/by-figentra.horizontal.${g}.en.svg`,
    w: 583.16,
    h: 98.67,
  },
  ar: {
    file: (g: G) => `brand/logos/endorsement/by-figentra.horizontal.${g}.ar.svg`,
    w: 510.79,
    h: 123.43,
  },
};

/**
 * The endorsed lockup: symbol + slash + name, a hairline, then "by figentra_" (EN) / "من فيجنترا" (AR).
 * `height` is the symbol height. `endorsement` 0..1 is the endorsement's opacity (the only way it may animate).
 */
export function Lockup({
  height,
  endorsement = 1,
  showEndorsement = true,
  lang: langProp,
}: {
  height: number;
  endorsement?: number;
  showEndorsement?: boolean;
  lang?: Lang;
}) {
  const ctx = useLang();
  const lang = langProp ?? ctx.lang;
  const g: G = ctx.ground === "paper" ? "light" : "dark";
  const e = ENDORSE[lang];
  const eh = height * 0.4; // endorsement cap height ≈ 0.40× the name's (endorsement README)
  return (
    <div style={{ display: "flex", alignItems: "center", gap: height * 0.36 }}>
      {lang === "en" ? (
        <Img
          src={staticFile(EN_LOGO.file(g))}
          style={{ height, width: (height * EN_LOGO.w) / EN_LOGO.h }}
        />
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: height * 0.3 }}>
          <BrandSymbol size={height} />
          <Img
            src={staticFile(AR_WORDMARK.file(g))}
            style={{ height: height * 1.1, width: (height * 1.1 * AR_WORDMARK.w) / AR_WORDMARK.h }}
          />
        </div>
      )}
      {showEndorsement ? (
        <>
          <span
            style={{ width: 1.5, height: height * 0.8, background: C.border, opacity: endorsement }}
          />
          <Img
            src={staticFile(e.file(g))}
            style={{ height: eh, width: (eh * e.w) / e.h, opacity: endorsement }}
          />
        </>
      ) : null}
    </div>
  );
}

/** A pictogram (stroke-only, currentColor in the source) painted in any brand colour through a CSS mask. */
export function Pictogram({
  name,
  size,
  color = C.volt,
}: {
  name: string;
  size: number;
  color?: string;
}) {
  const url = `url(${staticFile(`brand/pictograms/${name}.svg`)})`;
  return (
    <span
      aria-hidden
      style={{
        display: "block",
        width: size,
        height: size,
        background: color,
        WebkitMaskImage: url,
        maskImage: url,
        WebkitMaskSize: "contain",
        maskSize: "contain",
        WebkitMaskRepeat: "no-repeat",
        maskRepeat: "no-repeat",
      }}
    />
  );
}

export type PatternKind = "slash-field" | "lanes" | "tick-rows" | "programme-field";
const TILE: Record<PatternKind, [number, number]> = {
  "slash-field": [84, 80],
  lanes: [120, 48],
  "tick-rows": [64, 40],
  "programme-field": [256, 128],
};

/**
 * A brand pattern as a full-bleed background (ink-only tile on the current ground). Patterns are not marks, so they
 * may drift: `drift` px per second along the 12° lean, in the reading direction. Decorative (aria-hidden).
 */
export function Pattern({
  kind = "slash-field",
  scale = 2,
  drift = 18,
  opacity = 1,
  fade,
  ground: groundProp,
}: {
  kind?: PatternKind;
  scale?: number;
  drift?: number;
  opacity?: number;
  /** Fade the texture out toward this edge so type sits on a clean ground. */
  fade?: "top" | "bottom";
  ground?: "night" | "paper";
}) {
  const frame = useCurrentFrame();
  const { dir, ground: stageGround } = useLang();
  const ground = groundProp ?? stageGround;
  const [w, h] = TILE[kind];
  const t = frame / 30;
  const x = t * drift * dir;
  const y = -t * drift * Math.tan((Math.abs(LEAN_DEG) * Math.PI) / 180) * 3;
  const mask = fade ? `linear-gradient(to ${fade}, black 25%, transparent 95%)` : undefined;
  return (
    <AbsoluteFill
      aria-hidden
      style={{
        backgroundImage: `url(${staticFile(`brand/patterns/${kind}-${ground}-ink.svg`)})`,
        backgroundSize: `${w * scale}px ${h * scale}px`,
        backgroundPosition: `${x}px ${y}px`,
        opacity,
        maskImage: mask,
        WebkitMaskImage: mask,
      }}
    />
  );
}
