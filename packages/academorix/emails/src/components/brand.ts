import * as React from "react";

import type { EmailPalette } from "@academorix/theming/email";

import { color } from "../tokens";

/*
 * #65: the colours the body parts take from the academy (button, links). Layout provides them
 * from the academy's email palette (contrast-checked by @academorix/theming/email); without one
 * they are the Academorix volt button and volt-700 links.
 */
export interface EmailBrand {
  band: string;
  bandForeground: string;
  keyline: string;
  accent: string;
  accentForeground: string;
  /** The button's keyline: graphite on volt, the fill itself on an academy colour. */
  accentBorder: string;
  link: string;
}

export const ACADEMORIX_BRAND: EmailBrand = {
  band: color.night,
  bandForeground: color.chalk,
  keyline: color.volt,
  accent: color.volt,
  accentForeground: color.graphite,
  accentBorder: color.graphite,
  link: color.volt700,
};

const HEX = /^#[0-9a-f]{6}$/i;

/** Pure: the brand for a palette; any value that isn't a plain hex keeps the Academorix one. */
export function brandOf(palette: EmailPalette | null | undefined): EmailBrand {
  if (!palette) return ACADEMORIX_BRAND;
  // Values reach a <style> sheet: only plain hex is accepted (they come from toHex, never input).
  const pick = (v: string | undefined, fallback: string) => (v && HEX.test(v) ? v : fallback);
  const accent = pick(palette.accent, ACADEMORIX_BRAND.accent);
  return {
    band: pick(palette.band, ACADEMORIX_BRAND.band),
    bandForeground: pick(palette.bandForeground, ACADEMORIX_BRAND.bandForeground),
    keyline: pick(palette.keyline, ACADEMORIX_BRAND.keyline),
    accent,
    accentForeground: pick(palette.accentForeground, ACADEMORIX_BRAND.accentForeground),
    accentBorder: accent === ACADEMORIX_BRAND.accent ? ACADEMORIX_BRAND.accentBorder : accent,
    link: pick(palette.link, ACADEMORIX_BRAND.link),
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
