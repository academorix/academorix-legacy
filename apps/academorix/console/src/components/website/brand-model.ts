import type { TenantThemeInputWire } from "@academorix/api";

/*
 * The Website editor's staged brand, in words (plan sites-builder-2026-11-12 §7.2): which parts
 * of the brand a Publish would change, for the Publish dialog's "Applies to the app, emails and
 * invoices" block. Both sides are the server's own copies (the staged draft is stored the way
 * the published theme is), so a colour is compared as stored, never re-parsed here.
 *
 * No imports at runtime: `scripts/__tests__/website-features.test.mjs` runs this file directly.
 */

/** The parts the Brand tab edits, plus everything else the theme holds (shape, type, mode). */
export type BrandPart = "logoLight" | "logoDark" | "icon" | "primary" | "accent" | "other";

const norm = (v: unknown) => (v === undefined || v === "" ? null : v);

/**
 * What changes when `staged` replaces `published` (null published = the Academorix baseline;
 * null staged = nothing staged, so nothing changes). In the Brand tab's order.
 */
export function brandChanges(
  published: TenantThemeInputWire | null,
  staged: TenantThemeInputWire | null,
): BrandPart[] {
  if (!staged) return [];
  const p = published;
  const out: BrandPart[] = [];
  if (norm(staged.logo.light) !== norm(p?.logo.light)) out.push("logoLight");
  if (norm(staged.logo.dark) !== norm(p?.logo.dark)) out.push("logoDark");
  if (norm(staged.favicon) !== norm(p?.favicon)) out.push("icon");
  if (norm(staged.primary) !== norm(p?.primary)) out.push("primary");
  if (norm(staged.accent) !== norm(p?.accent)) out.push("accent");
  const rest = (t: TenantThemeInputWire | null) =>
    JSON.stringify([
      norm(t?.radius),
      norm(t?.fontId),
      norm(t?.defaultMode),
      t ? t.allowUserMode : null,
    ]);
  // A baseline published brand has no shape or mode of its own: only a staged value that
  // differs from another staged-or-saved one counts, so a first stage of colours alone doesn't
  // also claim "and the rest".
  if (p && rest(staged) !== rest(p)) out.push("other");
  return out;
}

/** How the staged brand's autosave stands (the Brand tab says it in words). */
export type BrandSaveState = "idle" | "pending" | "saving" | "saved" | "error" | "conflict";

/** Whether Publish would pick up the brand as shown: nothing waiting or in flight. */
export const brandSettled = (s: BrandSaveState): boolean =>
  s === "idle" || s === "saved" || s === "conflict" || s === "error";
