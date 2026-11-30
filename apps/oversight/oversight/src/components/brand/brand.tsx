import {
  ACADEMORIX_FONT_BASELINE,
  ACADEMORIX_VETTED_FONTS,
} from "@academorix/brand/theme-definitions";
import type { AuthorityBrand } from "@academorix/oversight-api";
import {
  computeTheme,
  defineFonts,
  definePresets,
  EMPTY_TENANT_THEME,
  VENDORED_PRESETS,
  type ThemeDefinitions,
} from "@academorix/theming";
import { applyTheme, ensureTransitionStyle } from "@academorix/theming/web";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { applyThemeColour } from "../../functions/pwa.function";
import {
  currentMode,
  rememberChoice,
  resolveChoice,
  savedChoice,
  systemPrefersDark,
  type Mode,
  type ModeChoice,
} from "../../functions/theme.function";

/*
 * The authority's brand layer (design canvas, board CcBrandSystem). A brand is data: one colour
 * and a heading typeface. The same theme engine as an academy's (@academorix/theming) turns the
 * colour into tokens, with its contrast gate, for light and dark. Status colours, privacy marks,
 * the focus ring and data colours are not part of a brand and stay Academorix's: the engine never
 * moves a status colour, and what it derives from the brand beyond the brand's own tokens (the
 * tint of surfaces and lines, the focus ring) is taken off again below.
 */

const DEFS: ThemeDefinitions = {
  fonts: defineFonts({ baseline: ACADEMORIX_FONT_BASELINE, fonts: ACADEMORIX_VETTED_FONTS }),
  presets: definePresets(VENDORED_PRESETS),
};

/**
 * The allowed heading faces, Latin then Arabic (board CcBrandSystem: Academorix display, Geist
 * with Changa, Barlow with Tajawal). Body type is never part of a brand.
 */
const HEADING_STACK: Record<AuthorityBrand["headingFont"], string> = {
  "academorix-display": ACADEMORIX_FONT_BASELINE.display.replace(
    '"Barlow",',
    '"Changa", "Barlow",',
  ),
  geist: `"Geist", "Changa", ${ACADEMORIX_FONT_BASELINE.sans}`,
  barlow: `"Barlow", "Tajawal", ${ACADEMORIX_FONT_BASELINE.sans}`,
};

/** The only tokens a brand may set (board CcBrandSystem, layer 3). */
const BRAND_TOKENS = /^--(accent|academy-accent|link|mark|keyline)(-|$)/;

/**
 * A brand's draft painted on one element only (the brand editor's live preview): the same
 * engine, contrast gate and "brand tokens only" rule as the page, in the mode the preview shows.
 * Nothing outside the element changes.
 */
export function paintBrand(
  element: HTMLElement,
  brand: Pick<AuthorityBrand, "colour" | "headingFont">,
  mode: Mode,
): void {
  const output = computeTheme({ ...EMPTY_TENANT_THEME, primary: brand.colour }, null, DEFS);
  applyTheme(element, output, { mode, animate: false, reducedMotion: true });
  for (const name of Array.from(element.style)) {
    if (name.startsWith("--") && !BRAND_TOKENS.test(name)) element.style.removeProperty(name);
  }
  element.style.setProperty("--font-display", HEADING_STACK[brand.headingFont]);
}

interface BrandContextValue {
  /** The mode on screen (what a choice of "system" resolves to now). */
  mode: Mode;
  /** What the person chose on this browser, or `null` while nothing is chosen. */
  choice: ModeChoice | null;
  setMode: (mode: Mode) => void;
  /** Light, dark or the device's own setting (it moves with the device). */
  setChoice: (choice: ModeChoice) => void;
  /** Pages that open in one mode unless the person chose otherwise (public pages open light). */
  preferMode: (mode: Mode) => void;
}

const BrandContext = createContext<BrandContextValue | null>(null);

export function BrandProvider({
  brand,
  children,
}: {
  /** The host's authority brand, or `null` before it is known (the Academorix baseline shows). */
  brand: AuthorityBrand | null;
  children: ReactNode;
}) {
  const [mode, setModeState] = useState<Mode>(currentMode);
  const [choice, setChoiceState] = useState<ModeChoice | null>(savedChoice);
  const first = useRef(true);

  const output = useMemo(
    () =>
      brand ? computeTheme({ ...EMPTY_TENANT_THEME, primary: brand.colour }, null, DEFS) : null,
    [brand],
  );

  useEffect(() => {
    if (!output) return;
    ensureTransitionStyle(document);
    applyTheme(document.documentElement, output, {
      mode,
      animate: !first.current,
      reducedMotion: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
    });
    // Put back last (board CcBrandSystem). A brand reaches the accent and its on-colour, links,
    // the active page's mark and the heading face, and nothing else: surfaces, text, lines, the
    // body face and the focus ring stay Academorix's in every authority, so the engine's tint of
    // them is taken off again and the stylesheet's own values show.
    const root = document.documentElement;
    // A copy first: the declaration is live, and removing while walking it skips names.
    const set = Array.from(root.style);
    // A brand that is not published yet is a draft (board CcBrandStates): officials, academies
    // and the public see the Academorix look, so none of its tokens stays on the page.
    const published = brand!.published;
    for (const name of set) {
      if (name.startsWith("--") && !(published && BRAND_TOKENS.test(name)))
        root.style.removeProperty(name);
    }
    if (published) {
      root.style.setProperty("--font-display", HEADING_STACK[brand!.headingFont]);
      root.dataset.heading = brand!.headingFont;
    } else {
      root.style.removeProperty("--font-display");
      delete root.dataset.heading;
    }
    first.current = false;
  }, [output, mode, brand]);

  // The browser's bar (and an installed app's) takes the authority's accent once its brand is published.
  useEffect(() => {
    applyThemeColour(document, brand?.published ? brand.colour : null);
  }, [brand]);

  const setChoice = useCallback((next: ModeChoice) => {
    rememberChoice(next);
    setChoiceState(next);
    setModeState(resolveChoice(next, systemPrefersDark()));
  }, []);
  const setMode = setChoice;
  // A choice of "system" moves with the device while the page is open.
  useEffect(() => {
    if (choice !== "system") return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => setModeState(resolveChoice("system", query.matches));
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, [choice]);
  const preferMode = useCallback((next: Mode) => {
    if (savedChoice() === null) setModeState(next);
  }, []);

  const value = useMemo(
    () => ({ mode, choice, setMode, setChoice, preferMode }),
    [mode, choice, setMode, setChoice, preferMode],
  );
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

export function useMode(): BrandContextValue {
  const ctx = useContext(BrandContext);
  if (!ctx) throw new Error("useMode must be used inside <BrandProvider>");
  return ctx;
}
