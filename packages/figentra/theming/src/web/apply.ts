/*
 * Web Runtime (5.1, 5.4–5.6): set a Theme Output's variables on `:root` for the resolved mode,
 * with a 240 ms colour transition unless the OS asks for reduced motion.
 */

import { toHex, toOklch } from "../core/color";
import type { ThemeOutput } from "../core/compute";
import type { ColorMode } from "../core/tokens";
import {
  cssVariables,
  FONT_ATTRIBUTE,
  fontIdOf,
  MANAGED_VARS,
  rootFontSize,
  type ThemeOutputWithFont,
} from "./vars";

/** The parts of `document.documentElement` the runtime touches (a fake in tests). */
export interface RootLike {
  style: {
    setProperty(name: string, value: string): void;
    removeProperty(name: string): unknown;
    fontSize: string;
    colorScheme: string;
  };
  classList: { add(...c: string[]): void; remove(...c: string[]): void };
  setAttribute(name: string, value: string): void;
  /** Optional so a minimal fake root still works; the real element always has it. */
  removeAttribute?(name: string): void;
}

export const THEME_TRANSITION_MS = 240;
export const TRANSITION_CLASS = "theme-transition";

/** Injected once: while the class is on :root, colours ease for 240 ms. */
export const THEME_TRANSITION_CSS = `.${TRANSITION_CLASS},.${TRANSITION_CLASS} *,.${TRANSITION_CLASS} *::before,.${TRANSITION_CLASS} *::after{transition:background-color ${THEME_TRANSITION_MS}ms ease-out,color ${THEME_TRANSITION_MS}ms ease-out,border-color ${THEME_TRANSITION_MS}ms ease-out,fill ${THEME_TRANSITION_MS}ms ease-out,stroke ${THEME_TRANSITION_MS}ms ease-out,outline-color ${THEME_TRANSITION_MS}ms ease-out,box-shadow ${THEME_TRANSITION_MS}ms ease-out !important}`;

export function ensureTransitionStyle(doc: Document): void {
  if (doc.getElementById("theme-transition-style")) return;
  const el = doc.createElement("style");
  el.id = "theme-transition-style";
  el.textContent = THEME_TRANSITION_CSS;
  doc.head.appendChild(el);
}

export interface ApplyOptions {
  mode: ColorMode;
  /** Animate the change (a later change, not the first paint). */
  animate: boolean;
  /** The OS reduced-motion signal (5.5): when true, never animate. */
  reducedMotion: boolean;
  /** Timer (tests pass a fake). */
  schedule?: (fn: () => void, ms: number) => unknown;
}

let clearTimer: unknown = null;

/** Apply; returns whether a transition ran (Property 8). */
export function applyTheme(root: RootLike, output: ThemeOutputWithFont, o: ApplyOptions): boolean {
  const animated = o.animate && !o.reducedMotion;
  const schedule = o.schedule ?? ((fn, ms) => setTimeout(fn, ms));
  if (animated) root.classList.add(TRANSITION_CLASS);
  root.classList.remove(o.mode === "dark" ? "light" : "dark");
  root.classList.add(o.mode);
  root.style.colorScheme = o.mode;
  const vars = cssVariables(output, o.mode);
  for (const name of MANAGED_VARS) {
    const v = vars[name];
    if (v === undefined) root.style.removeProperty(name);
    else root.style.setProperty(name, v);
  }
  root.style.fontSize = rootFontSize(output.textScale);
  // The academy font is one attribute; the stylesheet maps it to the font variables (R1-38c).
  const font = fontIdOf(output);
  if (font === null) root.removeAttribute?.(FONT_ATTRIBUTE);
  else root.setAttribute(FONT_ATTRIBUTE, font);
  root.setAttribute("data-theme-hash", output.hash);
  if (animated) {
    if (clearTimer !== null && typeof clearTimeout === "function")
      clearTimeout(clearTimer as ReturnType<typeof setTimeout>);
    clearTimer = schedule(() => {
      root.classList.remove(TRANSITION_CLASS);
      clearTimer = null;
    }, THEME_TRANSITION_MS + 40);
  }
  return animated;
}

/**
 * The browser-chrome colour (`<meta name="theme-color">`, the installed PWA's title bar) for a
 * mode: the academy's `background` token as hex — browsers read hex reliably, not `oklch()`.
 */
export function themeColor(output: ThemeOutput, mode: ColorMode): string {
  return toHex(toOklch(output[mode].background));
}

/**
 * Point every `theme-color` meta at one colour. The static tags follow the OS media query; the
 * runtime follows the member's chosen mode, so both get the applied mode's colour.
 */
export function applyThemeColor(doc: Pick<Document, "querySelectorAll">, hex: string): void {
  for (const m of doc.querySelectorAll('meta[name="theme-color"]')) m.setAttribute("content", hex);
}
