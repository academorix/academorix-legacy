import { describe, expect, it } from "vitest";

import {
  adjustStatusColours,
  collidingStatuses,
  colourFamily,
  computeTheme,
  EMPTY_TENANT_THEME,
  hueDistance,
  normaliseColor,
  parseColor,
  statusPairRatios,
  STATUS_HUE_DISTANCE,
  toOklch,
  validateTenantTheme,
  type Oklch,
  type TokenName,
} from "../src";
import { defs } from "../src/testing/fixtures";

const MODES = ["light", "dark"] as const;
const STATUSES = ["warning", "danger", "success"] as const;
const brand = (hex: string): Oklch => parseColor(hex)!;
const theme = (primary: string) => computeTheme({ ...EMPTY_TENANT_THEME, primary }, null, defs);

describe("status colours move, the brand never does", () => {
  it("accepts #E1AF34 end to end: no error, only an information finding", () => {
    const findings = validateTenantTheme({ ...EMPTY_TENANT_THEME, primary: "#E1AF34" }, defs);
    expect(findings.filter((f) => f.severity === "error")).toEqual([]);
    const o = theme("#E1AF34");
    expect(o.findings.some((f) => f.code === "BRAND_TENANT_STATUS_SHIFTED")).toBe(true);
    // The brand is still the brand.
    expect(o.light.accent).toBe(normaliseColor("#E1AF34"));
  });

  it("is a pure, deterministic function", () => {
    const a = adjustStatusColours([brand("#E1AF34")]);
    expect(adjustStatusColours([brand("#E1AF34")])).toEqual(a);
  });

  it("leaves every status alone when the brand collides with none", () => {
    expect(
      adjustStatusColours([brand("#1D4ED8")]).shifts.filter((s) => s.status !== "info"),
    ).toEqual([]);
    expect(adjustStatusColours([brand("#808080")]).shifts).toEqual([]);
  });

  it("across the hue wheel: a shifted status clears the brand in both modes, contrast holds", () => {
    for (let h = 0; h < 360; h += 5) {
      for (const l of [0.55, 0.65, 0.8]) {
        const b: Oklch = { l, c: 0.15, h, alpha: 1 };
        const adj = adjustStatusColours([b]);
        for (const shift of adj.shifts) {
          expect(hueDistance(shift.hue, h), `${shift.status} @${h}`).toBeGreaterThanOrEqual(
            STATUS_HUE_DISTANCE,
          );
        }
        for (const mode of MODES)
          for (const s of STATUSES) {
            const moved = adj.shifts.some((x) => x.status === s);
            if (!moved) continue;
            const fill = toOklch(adj.tokens[mode][s as TokenName]!);
            expect(hueDistance(fill.h, h), `${mode} ${s} @${h}`).toBeGreaterThanOrEqual(
              STATUS_HUE_DISTANCE,
            );
          }
        // Re-gate through the whole theme: the shifted pairs are readable in light and dark.
        const o = computeTheme(
          { ...EMPTY_TENANT_THEME, primary: `oklch(${l} 0.15 ${h})` },
          null,
          defs,
        );
        for (const mode of MODES)
          for (const s of STATUSES) {
            const r = statusPairRatios(o[mode], s);
            expect(r.fill, `${mode} ${s} fill @${h}/${l}`).toBeGreaterThanOrEqual(4.5);
            expect(r.soft, `${mode} ${s} soft @${h}/${l}`).toBeGreaterThanOrEqual(4.5);
          }
      }
    }
  });

  it("stays in the status family where it can: gold → orange, red → crimson, blue → indigo", () => {
    const gold = adjustStatusColours([brand("#E1AF34")]).shifts.find(
      (s) => s.status === "warning",
    )!;
    expect(gold.hue).toBeGreaterThanOrEqual(40);
    expect(gold.hue).toBeLessThan(62);
    const red = adjustStatusColours([brand("#DC2626")]).shifts.find((s) => s.status === "danger")!;
    expect(red.hue < 25 || red.hue > 330).toBe(true);
    const blue = adjustStatusColours([{ l: 0.55, c: 0.15, h: 255, alpha: 1 }]).shifts.find(
      (s) => s.status === "info",
    )!;
    expect(blue.hue).toBeGreaterThan(255);
  });

  it("every brand colour that collides is named", () => {
    expect(collidingStatuses(brand("#E1AF34"))).toEqual(["warning"]);
    expect(collidingStatuses(brand("#808080"))).toEqual([]);
  });

  it("names the brand and the moved status colour in plain words", () => {
    expect(colourFamily(brand("#E1AF34").h)).toBe("gold");
    const warning = adjustStatusColours([brand("#E1AF34")]).shifts[0]!;
    expect(colourFamily(warning.hue)).toBe("orange");
    expect(colourFamily(0)).toBe("crimson");
    expect(colourFamily(359)).toBe("crimson");
    expect(colourFamily(255)).toBe("blue");
  });

  it("the server path (validate, then store the normalised brand colour) accepts #E1AF34", () => {
    const input = { ...EMPTY_TENANT_THEME, primary: "#E1AF34" };
    expect(validateTenantTheme(input, defs).filter((f) => f.severity === "error")).toEqual([]);
    expect(normaliseColor(input.primary)).toMatch(/^oklch\(/);
  });

  it("snapshot: derived status colours for gold, red, green and blue brands", () => {
    const out = Object.fromEntries(
      (["#E1AF34", "#DC2626", "#16A34A", "#1D4ED8"] as const).map((hex) => {
        const o = theme(hex);
        return [
          hex,
          Object.fromEntries(
            MODES.map((m) => [m, Object.fromEntries(STATUSES.map((s) => [s, o[m][s]]))]),
          ),
        ];
      }),
    );
    expect(out).toMatchSnapshot();
  });
});
