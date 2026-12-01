import { describe, expect, it } from "vitest";

import {
  baselineTokens,
  collidingStatuses,
  computeTheme,
  contrastRatio,
  EMPTY_TENANT_THEME,
  hueDistance,
  inkFor,
  normaliseColor,
  PAIRS,
  pairRatio,
  previewTheme,
  RADIUS_STEPS,
  readTenantTheme,
  SEMANTIC_TOKENS,
  TEXT_SCALE,
  ThemeInputError,
  TOKEN_GROUPS,
  TOKEN_NAMES,
  toOklch,
  validateTenantTheme,
  formatOklch,
  type TokenName,
} from "../src";
import { defs, PRESET_IDS, randomColor, randomInput, rng } from "../src/testing/fixtures";

const MODES = ["light", "dark"] as const;

describe("input (requirement 1)", () => {
  it("normalise-colours: hex and oklch both normalise to oklch (1.1)", () => {
    expect(normaliseColor("#0E7C66")).toMatch(/^oklch\(/);
    expect(normaliseColor("oklch(0.5 0.1 170)")).toBe("oklch(0.5 0.1 170)");
    expect(normaliseColor("oklch(50% 0.1 170)")).toBe("oklch(0.5 0.1 170)");
    expect(normaliseColor("red")).toBeNull();
  });

  it("unknown-font-rejected (1.2)", () => {
    const f = validateTenantTheme({ ...EMPTY_TENANT_THEME, fontId: "comic" }, defs);
    expect(f.map((x) => x.code)).toContain("BRAND_TENANT_FONT_UNKNOWN");
    expect(() => computeTheme({ ...EMPTY_TENANT_THEME, fontId: "comic" }, null, defs)).toThrow(
      ThemeInputError,
    );
  });

  it("Property 4: a brand colour is never refused for sitting near a status colour (1.3)", () => {
    const r = rng(4);
    for (let i = 0; i < 400; i++) {
      const c = formatOklch({ ...randomColor(r), c: 0.05 + r() * 0.2 });
      const res = validateTenantTheme({ ...EMPTY_TENANT_THEME, accent: c }, defs);
      expect(res.filter((x) => x.severity === "error")).toEqual([]);
    }
    const note = validateTenantTheme({ ...EMPTY_TENANT_THEME, primary: "#E1AF34" }, defs);
    expect(note).toMatchObject([
      {
        code: "BRAND_TENANT_STATUS_SHIFTED",
        expected: "warning",
        severity: "info",
        resolved: true,
      },
    ]);
  });

  it("radius-steps: each step maps to one --radius and one --field-radius (1.4)", () => {
    for (const step of ["none", "sm", "md", "lg", "full"] as const) {
      const o = computeTheme(
        { ...EMPTY_TENANT_THEME, primary: "#1d4ed8", radius: step },
        null,
        defs,
      );
      expect(o.radius).toEqual(RADIUS_STEPS[step]);
    }
  });

  it("single-logo-derived: one logo serves both modes (1.5)", () => {
    const o = computeTheme(
      { ...EMPTY_TENANT_THEME, logo: { light: "fil_abcdef123", dark: null } },
      null,
      defs,
    );
    expect(o.logo).toEqual({
      light: "fil_abcdef123",
      dark: "fil_abcdef123",
      darkDerived: true,
      lightDerived: false,
    });
  });

  it("a dark-backgrounds-only logo marks light mode as derived (#16)", () => {
    const o = computeTheme(
      { ...EMPTY_TENANT_THEME, logo: { light: null, dark: "fil_white12345" } },
      null,
      defs,
    );
    expect(o.logo).toMatchObject({
      light: "fil_white12345",
      lightDerived: true,
      darkDerived: false,
    });
  });

  it("favicon: a file ref or https URL; anything else is refused; old rows read as none", () => {
    const ok = (favicon: string) =>
      validateTenantTheme({ ...EMPTY_TENANT_THEME, favicon }, defs).filter(
        (f) => f.subject === "favicon",
      );
    expect(ok("fil_abcdef123")).toEqual([]);
    expect(ok("https://cdn.example.com/icon.png")).toEqual([]);
    expect(ok("javascript:alert(1)").map((f) => f.code)).toEqual(["BRAND_TENANT_LOGO_INVALID"]);
    expect(readTenantTheme({ radius: "md" })?.favicon).toBeNull();
    expect(readTenantTheme({ favicon: "fil_abcdef123" })?.favicon).toBe("fil_abcdef123");
  });

  it("empty-input-baseline: no input = the baseline unchanged (1.6)", () => {
    const a = computeTheme(null, null, defs);
    const b = computeTheme(EMPTY_TENANT_THEME, null, defs);
    expect(a.isBaseline).toBe(true);
    expect(a.light).toEqual(baselineTokens("light"));
    expect(a.dark).toEqual(baselineTokens("dark"));
    expect(a.findings).toEqual([]);
    expect(b.hash).toBe(a.hash);
  });
});

describe("compute (requirements 2, 3, 8)", () => {
  // 150 seeded inputs x 2 computes x every token x 3 modes. It takes ~0.13 s alone but the pre-push hook
  // runs many suites in parallel on a loaded machine, where it overran vitest's default 5 s timeout
  // (the inputs are seeded, so this is a timeout, not a counterexample). The work is unchanged.
  it("Property 2: total and deterministic", { timeout: 60_000 }, () => {
    const r = rng(2);
    for (let i = 0; i < 150; i++) {
      const input = randomInput(r);
      const preset = PRESET_IDS[i % PRESET_IDS.length]!;
      const ap = { mode: "system" as const, preset, textSize: "md" as const };
      const a = computeTheme(input, ap, defs);
      const b = computeTheme(structuredClone(input), { ...ap }, defs);
      for (const m of MODES)
        for (const n of TOKEN_NAMES) expect(a[m][n], `${m} ${n}`).toMatch(/^oklch\(/);
      expect(b).toEqual(a);
    }
  });

  it("Property 1: locked semantics equal the baseline for every input × preset × mode", () => {
    const r = rng(1);
    for (let i = 0; i < 150; i++) {
      const input = randomInput(r);
      const o = computeTheme(
        input,
        { mode: "dark", preset: PRESET_IDS[i % 11]!, textSize: "lg" },
        defs,
      );
      // A status colour changes only when the academy's own colours collide with it
      // (status.ts); a preset or anything else never moves it.
      const hit = new Set(
        [input.primary, input.accent].flatMap((v) => {
          const n = normaliseColor(v);
          return n ? collidingStatuses(toOklch(n)) : [];
        }),
      );
      for (const m of MODES)
        for (const n of SEMANTIC_TOKENS) {
          const status = n.split("-")[0] as "warning" | "danger" | "success";
          if (hit.has(status) && n !== `${status}-foreground`) continue;
          expect(o[m][n]).toBe(baselineTokens(m)[n]);
        }
    }
  });

  it("Property 3: every pair passes, or is unresolvable and uses the baseline token; ΔL ≤ 0.35", () => {
    const r = rng(3);
    for (let i = 0; i < 200; i++) {
      // include extreme lightness
      const input = {
        ...randomInput(r),
        primary: i % 7 === 0 ? "oklch(0.97 0.05 90)" : randomInput(r).primary,
      };
      let o;
      try {
        o = computeTheme(
          input,
          { mode: "light", preset: PRESET_IDS[i % 11]!, textSize: "md" },
          defs,
        );
      } catch {
        continue; // an invalid input (not a status collision, which never throws)
      }
      for (const m of MODES)
        for (const pair of PAIRS) {
          const ratio = pairRatio(o[m], pair);
          if (ratio >= pair.min - 1e-9) continue;
          const f = o.findings.find(
            (x) => x.mode === m && x.subject === `token:${pair.fg}/${pair.bg}`,
          );
          expect(f?.code, `${m} ${pair.fg}/${pair.bg} ${ratio}`).toBe("CONTRAST_UNRESOLVABLE");
          expect(o[m][pair.fg]).toBe(baselineTokens(m)[pair.fg]);
        }
      for (const f of o.findings.filter((x) => x.code === "CONTRAST_ADJUSTED"))
        expect(Number(f.actual!.replace("ΔL ", ""))).toBeLessThanOrEqual(0.35);
    }
  });

  it("Property 5: a preset changes only its groups (the accent surfaces); academy is the identity", () => {
    // ACA-2372: pages, fields, defaults, the academy's second colour and the chart accent stay;
    // a field's focus edge is the focus colour (followFocusAndForeground).
    const owned = new Set<TokenName>([
      ...(["accent", "focus", "link"] as const).flatMap((g) => TOKEN_GROUPS[g]),
      "field-border-focus",
    ]);
    const r = rng(5);
    for (let i = 0; i < 60; i++) {
      const input = randomInput(r);
      const academy = computeTheme(
        input,
        { mode: "system", preset: "academy", textSize: "md" },
        defs,
      );
      expect(computeTheme(input, null, defs).light).toEqual(academy.light);
      const preset = PRESET_IDS[1 + (i % 10)]!;
      const o = computeTheme(input, { mode: "system", preset, textSize: "md" }, defs);
      const unchanged = TOKEN_NAMES.filter(
        (n) => !owned.has(n) && !o.findings.some((f) => f.subject.startsWith(`token:${n}/`)),
      );
      for (const m of MODES)
        for (const n of unchanged) expect(o[m][n], `${preset} ${m} ${n}`).toBe(academy[m][n]);
      expect(o.radius).toEqual(academy.radius);
      expect(o.fonts).toEqual(academy.fonts);
      expect(o.logo).toEqual(academy.logo);
    }
  });

  it("Property 6: the dark accent keeps the input hue (±1°)", () => {
    const r = rng(6);
    for (let i = 0; i < 200; i++) {
      const c = randomColor(r);
      if (c.c < 0.04) continue;
      let o;
      try {
        o = computeTheme({ ...EMPTY_TENANT_THEME, primary: formatOklch(c) }, null, defs);
      } catch {
        continue;
      }
      const l = toOklch(o.light.accent);
      const d = toOklch(o.dark.accent);
      expect(hueDistance(l.h, d.h)).toBeLessThanOrEqual(1);
      expect(hueDistance(l.h, c.h)).toBeLessThanOrEqual(1);
    }
  });

  it("Property 11: accents lighter than 0.80 L get the dark ink", () => {
    const r = rng(11);
    let checked = 0;
    for (let i = 0; i < 200; i++) {
      const c = randomColor(r);
      let o;
      try {
        o = computeTheme({ ...EMPTY_TENANT_THEME, primary: formatOklch(c) }, null, defs);
      } catch {
        continue;
      }
      for (const m of MODES) {
        const light = toOklch(o[m].accent).l > 0.8;
        const isInk = o[m]["accent-foreground"] === formatOklch(inkFor(m));
        expect(!light || isInk, `${m} ${o[m].accent}`).toBe(true);
        checked += light ? 1 : 0;
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  it("status-flag-set (3.5) and text scale steps (Property 9)", () => {
    for (const size of ["sm", "md", "lg", "xl"] as const) {
      const o = computeTheme(null, { mode: "light", preset: "academy", textSize: size }, defs);
      expect(o.statusRequiresIconAndLabel).toBe(true);
      expect(o.textScale).toBe(TEXT_SCALE[size]);
    }
    expect(TEXT_SCALE).toEqual({ sm: 0.9375, md: 1, lg: 1.125, xl: 1.25 });
  });

  it("powered-by-contrast: the mark's surface passes AA under any theme (4.4)", () => {
    const o = computeTheme({ ...EMPTY_TENANT_THEME, primary: "oklch(0.3 0.2 300)" }, null, defs);
    for (const m of MODES) {
      const p = o.poweredBy[m];
      expect(contrastRatio(toOklch(p.foreground), toOklch(p.background))).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrastRatio(toOklch(p.mark), toOklch(p.background))).toBeGreaterThanOrEqual(3);
    }
  });

  it("mode lock: allowUserMode false wins over the member's mode (8.8)", () => {
    const o = computeTheme(
      { ...EMPTY_TENANT_THEME, primary: "#1d4ed8", defaultMode: "light", allowUserMode: false },
      { mode: "dark", preset: "academy", textSize: "md" },
      defs,
    );
    expect(o.mode).toBe("light");
  });

  it("fonts: a face leads only the scripts it covers (10.3)", () => {
    const latin = computeTheme({ ...EMPTY_TENANT_THEME, fontId: "latin-only" }, null, defs).fonts;
    expect(latin.sans.startsWith('"Latin Face"')).toBe(true);
    expect(latin.arabic).toBe(defs.fonts.baseline.arabic);
    const both = computeTheme({ ...EMPTY_TENANT_THEME, fontId: "both" }, null, defs).fonts;
    expect(both.display.startsWith('"Both Display"')).toBe(true);
    expect(both.arabic.startsWith('"Both Face"')).toBe(true);
  });

  it("previewTheme never throws and carries the input findings", () => {
    const o = previewTheme({ ...EMPTY_TENANT_THEME, fontId: "nope" }, null, defs);
    expect(o.findings[0]?.code).toBe("BRAND_TENANT_FONT_UNKNOWN");
    expect(o.isBaseline).toBe(true);
  });

  it("compute-perf: < 20 ms per theme on this machine (11.1)", () => {
    const r = rng(9);
    const inputs = Array.from({ length: 50 }, () => randomInput(r));
    const t0 = performance.now();
    for (const i of inputs)
      previewTheme(i, { mode: "system", preset: "coral", textSize: "md" }, defs);
    expect((performance.now() - t0) / inputs.length).toBeLessThan(20);
  });
});

describe("segment thumb follows the academy accent", () => {
  it("a branded academy's segment is its accent-soft pair, in both modes", () => {
    const out = computeTheme({ ...EMPTY_TENANT_THEME, primary: "#1d4ed8" }, null, defs);
    for (const mode of ["light", "dark"] as const) {
      expect(out[mode].segment).toBe(out[mode]["accent-soft"]);
      expect(out[mode]["segment-foreground"]).toBe(out[mode]["accent-soft-foreground"]);
    }
  });
});
