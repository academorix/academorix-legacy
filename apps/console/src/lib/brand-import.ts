import type { BrandImportProposalWire } from "@academorix/api";

/*
 * Brand import (plan ai-full-scope §11, phases plan item 12; flag `branding.import.contextDev`,
 * off): which parts of the proposal read from the academy's public website the person keeps, and
 * the theme patch they make. Pure. Nothing is saved until the person presses Save, and a kept logo
 * is copied into the academy's own files first (the provider's URL is never stored).
 */

export type BrandImportField = "logo" | "primary" | "accent" | "font";

export interface BrandImportChoices {
  logo: string | null;
  primary: string | null;
  accent: string | null;
  /** A vetted font id whose label matches the site's heading (or body) font; null = none. */
  fontId: string | null;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** What the proposal offers, matched to what the theme accepts. */
export function brandImportChoices(
  p: BrandImportProposalWire,
  fonts: readonly { id: string; label: string }[],
): BrandImportChoices {
  const byRole = (role: string) =>
    p.colors.find((c) => c.role === role && HEX.test(c.hex))?.hex ?? null;
  const primary = byRole("primary") ?? p.colors.find((c) => HEX.test(c.hex))?.hex ?? null;
  const accent = byRole("accent") ?? byRole("secondary");
  const families = [...p.fonts]
    .sort((a, b) => (a.role === "heading" ? -1 : 1) - (b.role === "heading" ? -1 : 1))
    .map((f) => f.family.trim().toLowerCase());
  const font = families
    .map((fam) => fonts.find((f) => f.label.trim().toLowerCase() === fam))
    .find(Boolean);
  return {
    logo: p.logoUrl && p.logoUrl.startsWith("https://") ? p.logoUrl : null,
    primary: primary?.toLowerCase() ?? null,
    accent: accent && accent.toLowerCase() !== primary?.toLowerCase() ? accent.toLowerCase() : null,
    fontId: font?.id ?? null,
  };
}

/**
 * The theme patch for the kept fields. `logoFileId` is the copy in the academy's own files (the
 * logo is left out when it could not be copied).
 */
export function brandImportPatch(
  c: BrandImportChoices,
  keep: ReadonlySet<BrandImportField>,
  logoFileId: string | null,
): { logoLight?: string; primary?: string; accent?: string; fontId?: string } {
  return {
    ...(keep.has("logo") && logoFileId ? { logoLight: logoFileId } : {}),
    ...(keep.has("primary") && c.primary ? { primary: c.primary } : {}),
    ...(keep.has("accent") && c.accent ? { accent: c.accent } : {}),
    ...(keep.has("font") && c.fontId ? { fontId: c.fontId } : {}),
  };
}

/** A website the person typed, as the endpoint wants it (a bare host or an https address). */
export function cleanWebsite(v: string): string | null {
  const s = v.trim();
  if (!s || s.length > 200 || /\s/.test(s)) return null;
  return s;
}
