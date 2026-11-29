import { describe, expect, it } from "vitest";

import {
  baselineTokens,
  contrastRatio,
  REALM_BAND_SHARE,
  realmBandColour,
  realmBandMix,
  toOklch,
  type ColorMode,
  type RealmBandKind,
} from "../../src";

/*
 * Sign-in by realm (ADR 0056, ui.md 5e): the organization's and the authority's band. At the
 * boards' fixed 36 / 45 percent a light realm colour left muted text at 2.46:1 to 3.89:1 on the
 * dark stage (lime, yellow, white) and 4.12:1 for teal; the share now drops to the largest that
 * keeps the foreground and muted text at 4.5:1, in both modes.
 */

const MODES: readonly ColorMode[] = ["light", "dark"];
const KINDS: readonly RealmBandKind[] = ["organization", "authority"];

/** Light realm colours (the ones that broke the fixed share) and dark ones. */
const LIGHT_ACCENTS = ["#c6f432", "#ffd400", "#ffffff", "#2ec4b6", "#14b8a6"] as const;
const DARK_ACCENTS = ["#1f6feb", "#e11d48", "#1f3a5f", "#0b3d2e", "#5b21b6", "#000000"] as const;

/** The band a page shows: the written colour, or the stage's own ground when there is none. */
function bandOf(accent: string, kind: RealmBandKind, mode: ColorMode) {
  const tokens = baselineTokens(mode);
  const colour = realmBandColour(accent, kind, tokens);
  return toOklch(colour ?? tokens.background);
}

/** The lower of the foreground's and muted text's contrast on the band. */
function weakest(accent: string, kind: RealmBandKind, mode: ColorMode): number {
  const tokens = baselineTokens(mode);
  const band = bandOf(accent, kind, mode);
  return Math.min(
    contrastRatio(toOklch(tokens.foreground), band),
    contrastRatio(toOklch(tokens.muted), band),
  );
}

/** Every colour on a coarse sRGB grid (0, 0x33 … 0xff per channel: 216 colours). */
function grid(): string[] {
  const steps = [0x00, 0x33, 0x66, 0x99, 0xcc, 0xff];
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  const out: string[] = [];
  for (const r of steps)
    for (const g of steps) for (const b of steps) out.push(`#${hex(r)}${hex(g)}${hex(b)}`);
  return out;
}

describe("sign-in by realm: the band's share of the realm's colour", () => {
  for (const mode of MODES)
    for (const kind of KINDS) {
      it(`${mode}, ${kind}: light realm colours keep foreground and muted text at 4.5:1`, () => {
        for (const accent of LIGHT_ACCENTS)
          expect(weakest(accent, kind, mode), `${accent} ${kind} ${mode}`).toBeGreaterThanOrEqual(
            4.5,
          );
      });
      it(`${mode}, ${kind}: dark realm colours keep foreground and muted text at 4.5:1`, () => {
        for (const accent of DARK_ACCENTS)
          expect(weakest(accent, kind, mode), `${accent} ${kind} ${mode}`).toBeGreaterThanOrEqual(
            4.5,
          );
      });
      it(`${mode}, ${kind}: every colour on the grid reads at 4.5:1`, () => {
        for (const accent of grid())
          expect(weakest(accent, kind, mode), `${accent} ${kind} ${mode}`).toBeGreaterThanOrEqual(
            4.5,
          );
      });
    }

  it("never gives more than the boards' share", () => {
    for (const mode of MODES)
      for (const kind of KINDS)
        for (const accent of grid())
          expect(realmBandMix(accent, kind, baselineTokens(mode))).toBeLessThanOrEqual(
            REALM_BAND_SHARE[kind],
          );
  });

  it("the dark stage: lime, yellow and white are reduced and still tint the band", () => {
    const night = toOklch(baselineTokens("dark").background);
    for (const kind of KINDS)
      for (const accent of ["#c6f432", "#ffd400", "#ffffff"]) {
        const pct = realmBandMix(accent, kind);
        expect(pct, `${accent} ${kind}`).toBeLessThan(REALM_BAND_SHARE[kind]);
        expect(pct, `${accent} ${kind}`).toBeGreaterThan(0);
        const band = bandOf(accent, kind, "dark");
        expect(Math.abs(band.l - night.l) + Math.abs(band.c - night.c), accent).toBeGreaterThan(
          0.01,
        );
      }
  });

  it("the dark stage: teal is reduced for an authority (4.12:1 at 45 percent)", () => {
    const pct = realmBandMix("oklch(0.72 0.11 195)", "authority");
    expect(pct).toBeLessThan(REALM_BAND_SHARE.authority);
    expect(pct).toBeGreaterThan(REALM_BAND_SHARE.organization);
  });

  it("the dark stage: a dark colour keeps the boards' share", () => {
    for (const kind of KINDS)
      for (const accent of ["#1f6feb", "#e11d48", "#1f3a5f"])
        expect(realmBandMix(accent, kind), `${accent} ${kind}`).toBe(REALM_BAND_SHARE[kind]);
  });

  it("defaults to the dark stage the console draws in both page themes", () => {
    expect(realmBandColour("#c6f432", "authority")).toBe(
      realmBandColour("#c6f432", "authority", baselineTokens("dark")),
    );
  });

  it("a colour that does not parse draws no band", () => {
    expect(realmBandMix("not a colour", "organization")).toBe(0);
    expect(realmBandColour("not a colour", "authority")).toBeNull();
  });
});
