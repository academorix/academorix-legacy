/**
 * Figentra file contract:
 * Purpose: tokens, type, language direction and the Stage every composition renders inside. Colours are the vendored
 *          @academorix/brand CSS variables — never a literal colour here.
 * Scope: apps/reels brand layer.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import "@academorix/brand/tokens.css";
import { createContext, type CSSProperties, type ReactNode, useContext } from "react";
import { AbsoluteFill } from "remotion";

/** Brand colour roles, resolved by the vendored tokens.css under `data-theme`. */
export const C = {
  background: "var(--background)",
  foreground: "var(--foreground)",
  muted: "var(--muted)",
  surface: "var(--surface)",
  surface2: "var(--surface-secondary)",
  border: "var(--border)",
  volt: "var(--volt)",
  ink: "var(--ink)",
  night: "var(--night)",
  paper: "var(--paper)",
  chalk: "var(--chalk)",
  graphite: "var(--graphite)",
  amber: "var(--amber)",
} as const;

/** Font stacks (kit `--font-*`). */
export const FONT = {
  display: '"Barlow Condensed", "Barlow", sans-serif',
  body: '"Barlow", sans-serif',
  endorse: '"Geist", sans-serif',
  // Changa draws a final ي without dots (عربي reads as عربى), so Arabic headlines use Tajawal.
  arDisplay: '"Tajawal", sans-serif',
  arBody: '"Tajawal", "Barlow", sans-serif',
} as const;

export type Lang = "en" | "ar";
export const LANGS: readonly Lang[] = ["en", "ar"];

type LangCtx = { lang: Lang; dir: 1 | -1; rtl: boolean; ground: "night" | "paper" };
const Ctx = createContext<LangCtx>({ lang: "en", dir: 1, rtl: false, ground: "night" });

/** Current language, `dir` = +1 LTR / -1 RTL (multiply physical x offsets by it), and the ground (marks follow it). */
export const useLang = (): LangCtx => useContext(Ctx);

/** Display type: EN Barlow Condensed italic 900 uppercase; AR Tajawal 800 upright (kit `.display-xl` used Changa). */
export function displayType(lang: Lang, size: number): CSSProperties {
  return lang === "ar"
    ? { fontFamily: FONT.arDisplay, fontWeight: 800, fontSize: size * 0.86, lineHeight: 1.2 }
    : {
        fontFamily: FONT.display,
        fontWeight: 900,
        fontStyle: "italic",
        fontSize: size,
        lineHeight: 0.88,
        textTransform: "uppercase",
        letterSpacing: "-0.005em",
      };
}

/** Body type: EN Barlow, AR Tajawal (kit `--body` / `--body-ar`). */
export function bodyType(lang: Lang, size: number, weight = 500): CSSProperties {
  return lang === "ar"
    ? { fontFamily: FONT.arBody, fontWeight: weight, fontSize: size, lineHeight: 1.6 }
    : { fontFamily: FONT.body, fontWeight: weight, fontSize: size, lineHeight: 1.35 };
}

/**
 * The root of every composition: language + direction, the dark (Night) or light (Paper) theme, the brand ground.
 * Arabic renders RTL with Latin digits (`font-variant-numeric` stays default; we never localise digits).
 */
export function Stage({
  lang,
  theme = "dark",
  children,
  style,
}: {
  lang: Lang;
  theme?: "dark" | "light";
  children: ReactNode;
  style?: CSSProperties;
}) {
  const rtl = lang === "ar";
  return (
    <Ctx.Provider
      value={{ lang, dir: rtl ? -1 : 1, rtl, ground: theme === "light" ? "paper" : "night" }}
    >
      <AbsoluteFill
        lang={lang}
        dir={rtl ? "rtl" : "ltr"}
        data-theme={theme}
        style={{
          background: C.background,
          color: C.foreground,
          fontFamily: rtl ? FONT.arBody : FONT.body,
          ...style,
        }}
      >
        {children}
      </AbsoluteFill>
    </Ctx.Provider>
  );
}
