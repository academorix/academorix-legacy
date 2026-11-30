import * as React from "react";

import type { EmailPalette } from "@academorix/theming/email";

import { color, dark } from "../tokens";
import {
  BLACK,
  contrast,
  contrastOnAll,
  forcedDark,
  HEX,
  mix,
  shade,
  textOn,
  WHITE,
} from "./contrast";

/*
 * The colours the frame and the body parts take from the sender, in both schemes. An academy's
 * come from its email palette (@academorix/theming/email); without one they are the Academorix
 * night band, volt button and volt-700 links.
 *
 * The palette says which colours the academy uses. It does not get the last word on what is
 * written on them: every text colour here is picked from the ground it sits on, so no palette,
 * however it was made, can put dark text on a dark band.
 */
export interface BrandColors {
  /** Header band ground and the academy name on it. */
  band: string;
  bandForeground: string;
  /** Button fill and its label. */
  accent: string;
  accentForeground: string;
  /** The button's keyline: the fill, or a visible outline where the fill is too close to the sheet. */
  accentBorder: string;
  /** Link colour: 4.5:1 on the sheet, the card, the note box and the page ground of this scheme. */
  link: string;
  /** A soft tint of the sender's colour and the text on it: kicker pill, step numbers, initials. */
  soft: string;
  softForeground: string;
}

/** The light scheme (inline styles), with the dark scheme alongside (`dark-mode.ts`). */
export interface EmailBrand extends BrandColors {
  dark: BrandColors;
}

/** Text must reach this on its ground (WCAG AA, normal text). */
export const TEXT_CONTRAST = 4.5;
/** What a text pair must keep after a client's forced dark mode (`forcedDark`, a model). */
export const FORCED_DARK_CONTRAST = 3;
/** Below this a fill does not stand out from the sheet, so the button gets an outline. */
const FILL_CONTRAST = 3;

/** Where a link can sit: the sheet, the page ground (footer) and the note box. */
const LIGHT_GROUNDS = [color.surface, color.paper, color.surfaceSecondary] as const;
const DARK_GROUNDS = [
  dark.surface,
  color.night,
  dark.surfaceSecondary,
  dark.surfaceTertiary,
] as const;

const afterForcedDark = (fg: string, ground: string) =>
  contrast(forcedDark(fg), forcedDark(ground));

/**
 * A link colour for each scheme: the nearest darker shade that reaches 4.5:1 on every light
 * ground (and keeps 3:1 after a forced dark mode), the nearest lighter one for the dark grounds.
 */
export function linkColors(hex: string): { light: string; dark: string } {
  return {
    light: shade(
      hex,
      BLACK,
      (c) =>
        contrastOnAll(c, LIGHT_GROUNDS) >= TEXT_CONTRAST &&
        afterForcedDark(c, color.surface) >= FORCED_DARK_CONTRAST,
    ),
    dark: shade(hex, WHITE, (c) => contrastOnAll(c, DARK_GROUNDS) >= TEXT_CONTRAST),
  };
}

/*
 * The Academorix button (ACA-2432, CTO 26 Nov): the brand's dark ink with the brand kit's white
 * label and a thin lime keyline. A lime fill with a dark label was washed out by clients that
 * recolour mail themselves (light text on a darker lime, about 2.5:1 under the forced-dark model);
 * ink and chalk are near-black and near-white, so a lightness flip keeps them apart (about 18:1),
 * and the lime keyline carries the brand and outlines the button on a dark card.
 */
export const ACADEMORIX_BRAND: EmailBrand = {
  band: color.night,
  bandForeground: color.chalk,
  accent: color.ink,
  accentForeground: color.chalk,
  accentBorder: color.volt,
  // Volt-700 is a shade short of 4.5:1 inside the note box, so the link is that shade deeper.
  link: linkColors(color.volt700).light,
  soft: color.volt100,
  softForeground: color.volt900,
  dark: {
    band: color.night,
    bandForeground: color.chalk,
    accent: color.ink,
    accentForeground: color.chalk,
    accentBorder: color.volt,
    link: linkColors(color.volt).dark,
    soft: dark.accentSoft,
    softForeground: color.chalk,
  },
};

/**
 * A brand ground and the text on it: black or white, whichever reads better. The ground is the
 * academy's colour as given when that pair reaches 4.5:1 and keeps 3:1 after a forced dark mode;
 * otherwise the nearest darker or lighter shade of it that does (a mid-tone purple button turns
 * a little deeper, a mid-tone gold a little paler).
 */
export function brandSurface(hex: string): { ground: string; text: string } {
  const ok = (g: string) =>
    contrast(textOn(g), g) >= TEXT_CONTRAST &&
    afterForcedDark(textOn(g), g) >= FORCED_DARK_CONTRAST;
  for (let i = 0; i <= 20; i++) {
    for (const to of [BLACK, WHITE]) {
      const ground = mix(hex, to, i / 20);
      if (ok(ground)) return { ground, text: textOn(ground) };
    }
  }
  return { ground: BLACK, text: WHITE };
}

/** Pure: the brand for a palette; any value that isn't a plain hex keeps the Academorix one. */
export function brandOf(palette: EmailPalette | null | undefined): EmailBrand {
  if (!palette) return ACADEMORIX_BRAND;
  // Values reach a <style> sheet: only plain hex is accepted (they come from toHex, never input).
  const pick = (v: string | undefined, fallback: string) =>
    v && HEX.test(v) ? v.toLowerCase() : fallback;
  const band = brandSurface(pick(palette.band, ACADEMORIX_BRAND.band));
  // The colour the palette names for its button (Academorix volt when it names none usable).
  const rawAccent = pick(palette.accent, color.volt);
  // Academorix's own colour gets Academorix's button: ink, chalk label, lime keyline.
  const academorix = rawAccent === color.volt || rawAccent === ACADEMORIX_BRAND.accent;
  const button = academorix
    ? { ground: ACADEMORIX_BRAND.accent, text: ACADEMORIX_BRAND.accentForeground }
    : brandSurface(rawAccent);
  const { light: link, dark: darkLink } = linkColors(pick(palette.link, color.volt700));
  // The soft pair: the colour washed into the card, with a shade of it that reads on the wash.
  const soft = mix(rawAccent, color.surface, 0.88);
  const darkSoft = mix(rawAccent, dark.surfaceSecondary, 0.72);
  const shared = {
    band: band.ground,
    bandForeground: band.text,
    accent: button.ground,
    accentForeground: button.text,
  };
  return {
    ...shared,
    accentBorder: academorix
      ? ACADEMORIX_BRAND.accentBorder
      : contrast(button.ground, color.surface) >= FILL_CONTRAST
        ? button.ground
        : button.text,
    link,
    soft,
    softForeground: shade(
      rawAccent,
      BLACK,
      (c) => contrast(c, soft) >= TEXT_CONTRAST && afterForcedDark(c, soft) >= FORCED_DARK_CONTRAST,
    ),
    dark: {
      ...shared,
      // On the dark card a dark fill would vanish: outline it in the academy's light shade.
      accentBorder: academorix
        ? ACADEMORIX_BRAND.dark.accentBorder
        : contrast(button.ground, dark.surfaceSecondary) >= FILL_CONTRAST
          ? button.ground
          : darkLink,
      link: darkLink,
      soft: darkSoft,
      softForeground: shade(rawAccent, WHITE, (c) => contrast(c, darkSoft) >= TEXT_CONTRAST),
    },
  };
}

// React's server build (Next route handlers, e.g. apps/academorix/landing form mail) has no context API, and a
// named import of it fails that build: there the emails keep the Academorix brand.
const ctx =
  typeof React.createContext === "function"
    ? React.createContext<EmailBrand>(ACADEMORIX_BRAND)
    : null;

const rtlCtx = typeof React.createContext === "function" ? React.createContext(false) : null;
/** Whether headings are upright (a script with no italic: Arabic, Urdu, Persian, Hindi, Bengali, Malayalam, Chinese). */
const uprightCtx = typeof React.createContext === "function" ? React.createContext(false) : null;

/**
 * Provides the sender's brand and the reading direction to the parts below; renders the children
 * alone where there is no context.
 */
export function BrandProvider({
  value,
  rtl = false,
  upright = rtl,
  children,
}: {
  value: EmailBrand;
  rtl?: boolean;
  /** Headings upright (default: when the language reads right to left). */
  upright?: boolean;
  children: React.ReactNode;
}) {
  if (!ctx || !rtlCtx || !uprightCtx) return children;
  return React.createElement(
    ctx.Provider,
    { value },
    React.createElement(
      rtlCtx.Provider,
      { value: rtl },
      React.createElement(uprightCtx.Provider, { value: upright }, children),
    ),
  );
}

function useFrameRtl(): boolean {
  return React.useContext(rtlCtx as React.Context<boolean>);
}

/** Whether the email reads right to left (Arabic, Urdu, Persian). */
export const useRtl: () => boolean = rtlCtx ? useFrameRtl : () => false;

function useFrameUpright(): boolean {
  return React.useContext(uprightCtx as React.Context<boolean>);
}

/** Whether headings are upright (no italic in the script). */
export const useUpright: () => boolean = uprightCtx ? useFrameUpright : () => false;

function useAcademyBrand(): EmailBrand {
  return React.useContext(ctx as React.Context<EmailBrand>);
}

/** The brand for the parts: picked once per module, so the hook order never changes. */
export const useBrand: () => EmailBrand = ctx ? useAcademyBrand : () => ACADEMORIX_BRAND;
