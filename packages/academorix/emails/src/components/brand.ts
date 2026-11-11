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
  keyline: string;
  /** Button fill and its label. */
  accent: string;
  accentForeground: string;
  /** The button's keyline: the fill, or a visible outline where the fill is too close to the sheet. */
  accentBorder: string;
  /** Link colour: 4.5:1 on the sheet and on the page ground of this scheme. */
  link: string;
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
const DARK_GROUNDS = [dark.surface, color.night, dark.surfaceSecondary] as const;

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

export const ACADEMORIX_BRAND: EmailBrand = {
  band: color.night,
  bandForeground: color.chalk,
  keyline: color.volt,
  accent: color.volt,
  accentForeground: color.graphite,
  accentBorder: color.graphite,
  // Volt-700 is a shade short of 4.5:1 inside the note box, so the link is that shade deeper.
  link: linkColors(color.volt700).light,
  dark: {
    band: color.night,
    bandForeground: color.chalk,
    keyline: color.volt,
    accent: color.volt,
    accentForeground: color.graphite,
    accentBorder: color.volt,
    link: linkColors(color.volt).dark,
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
  const rawAccent = pick(palette.accent, ACADEMORIX_BRAND.accent);
  // The Academorix volt keeps its own pair (graphite label and keyline): the brand kit's button.
  const button =
    rawAccent === ACADEMORIX_BRAND.accent
      ? { ground: rawAccent, text: ACADEMORIX_BRAND.accentForeground }
      : brandSurface(rawAccent);
  const { light: link, dark: darkLink } = linkColors(pick(palette.link, color.volt700));
  const shared = {
    band: band.ground,
    bandForeground: band.text,
    keyline: pick(palette.keyline, ACADEMORIX_BRAND.keyline),
    accent: button.ground,
    accentForeground: button.text,
  };
  return {
    ...shared,
    accentBorder:
      contrast(button.ground, color.surface) >= FILL_CONTRAST ? button.ground : button.text,
    link,
    dark: {
      ...shared,
      // On the dark sheet a dark fill would vanish: outline it in the academy's light shade.
      accentBorder:
        contrast(button.ground, dark.surface) >= FILL_CONTRAST ? button.ground : darkLink,
      link: darkLink,
    },
  };
}

// React's server build (Next route handlers, e.g. apps/web form mail) has no context API, and a
// named import of it fails that build: there the emails keep the Academorix brand.
const ctx =
  typeof React.createContext === "function"
    ? React.createContext<EmailBrand>(ACADEMORIX_BRAND)
    : null;

/** Provides the academy brand to the parts below; renders the children alone where there is no context. */
export function BrandProvider({
  value,
  children,
}: {
  value: EmailBrand;
  children: React.ReactNode;
}) {
  return ctx ? React.createElement(ctx.Provider, { value }, children) : children;
}

function useAcademyBrand(): EmailBrand {
  return React.useContext(ctx as React.Context<EmailBrand>);
}

/** The brand for the parts: picked once per module, so the hook order never changes. */
export const useBrand: () => EmailBrand = ctx ? useAcademyBrand : () => ACADEMORIX_BRAND;
