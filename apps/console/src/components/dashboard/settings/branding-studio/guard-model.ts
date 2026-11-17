import {
  SEMANTIC_TOKENS_BY_MODE,
  autoAdjust,
  contrastRatio,
  parseColor,
  toHex,
  toOklch,
  type Oklch,
} from "@academorix/theming";

import type { CustomDomainView } from "@academorix/api";

/*
 * The brand guard rails (R1-28), pure. A colour the academy picks is checked against the console's
 * own grounds in light and dark: as a mark (a field edge, an icon, a keyline) it needs 3:1, as text
 * (a link) 4.5:1. A colour that fails is reported with the pair and the ratio, and the nearest
 * passing shade (same hue and chroma, only lightness moves) is offered. Nothing is changed here:
 * the editor applies a suggestion only when the person presses it.
 */

export type GuardMode = "light" | "dark";
export type GuardUse = "mark" | "text";

export interface GuardCheck {
  use: GuardUse;
  mode: GuardMode;
  /** The measured ratio, two decimals. */
  ratio: number;
  /** 3 for a mark, 4.5 for text. */
  min: 3 | 4.5;
  ok: boolean;
  /** The nearest passing shade as hex, or null when passing or when no shade within reach passes. */
  suggestion: string | null;
}

const MIN: Record<GuardUse, 3 | 4.5> = { mark: 3, text: 4.5 };
/** Mark sits on the page ground, text on the card (the two grounds the console draws on). */
const GROUND_TOKEN: Record<GuardUse, "background" | "surface"> = {
  mark: "background",
  text: "surface",
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The ground colour of a mode, from the theme's own semantic tokens (never a literal). */
export function groundOf(mode: GuardMode, use: GuardUse): Oklch {
  const value = SEMANTIC_TOKENS_BY_MODE[mode][GROUND_TOKEN[use]];
  return toOklch(value ?? "oklch(1 0 0)");
}

/** Four checks (mark and text, light and dark) for one colour; an unreadable colour has none. */
export function guardColour(value: string | null | undefined): GuardCheck[] {
  const c = value ? parseColor(value) : null;
  if (!c) return [];
  const fg: Oklch = { ...c, alpha: 1 };
  const out: GuardCheck[] = [];
  for (const use of ["mark", "text"] as const) {
    for (const mode of ["light", "dark"] as const) {
      const bg = groundOf(mode, use);
      const min = MIN[use];
      const ratio = contrastRatio(fg, bg, bg);
      const ok = ratio >= min;
      let suggestion: string | null = null;
      if (!ok) {
        const r = autoAdjust(fg, bg, min, bg);
        suggestion = r.ok ? toHex({ ...r.color, alpha: 1 }) : null;
      }
      out.push({ use, mode, ratio: round2(ratio), min, ok, suggestion });
    }
  }
  return out;
}

/** The failing checks only. */
export const failing = (checks: readonly GuardCheck[]) => checks.filter((c) => !c.ok);

/**
 * One shade to offer for a colour: the suggestion that moves the colour least, so the person
 * repairs every failing check with one press where one shade can do it (a darker shade for light
 * grounds and a lighter one for dark grounds cannot both hold, so then the first failing check
 * wins and the others stay listed).
 */
export function nearestPassing(value: string | null | undefined): string | null {
  const c = value ? parseColor(value) : null;
  if (!c) return null;
  const fails = failing(guardColour(value)).filter((f) => f.suggestion);
  let best: { hex: string; moved: number } | null = null;
  for (const f of fails) {
    const s = parseColor(f.suggestion as string);
    if (!s) continue;
    const moved = Math.abs(s.l - c.l);
    if (!best || moved < best.moved) best = { hex: f.suggestion as string, moved };
  }
  return best?.hex ?? null;
}

// ---------------------------------------------------------------------------------------------
// The academy's own address.

export type AddressState = "none" | "pending" | "verified" | "live";

export interface AddressView {
  state: AddressState;
  /** The domain the state describes (the console one first), or null when none is set up. */
  domain: CustomDomainView | null;
}

const RANK: Record<AddressState, number> = { none: 0, pending: 1, verified: 2, live: 3 };

/** Not set up / waiting for DNS / DNS verified (certificate on its way) / live. */
export function addressOf(domains: readonly CustomDomainView[]): AddressView {
  if (!domains.length) return { state: "none", domain: null };
  const stateOf = (d: CustomDomainView): AddressState =>
    d.stage === "live" ? "live" : d.stage === "added" ? "pending" : "verified";
  // The console address answers "where do we sign in", so it leads; then the furthest along.
  const sorted = [...domains].sort(
    (a, b) =>
      Number(b.purpose === "console") - Number(a.purpose === "console") ||
      RANK[stateOf(b)] - RANK[stateOf(a)],
  );
  const domain = sorted[0] as CustomDomainView;
  return { state: stateOf(domain), domain };
}

/** The records still to be added at the DNS provider. */
export const recordsToAdd = (d: CustomDomainView) =>
  d.records.filter((r) => r.status !== "verified");
