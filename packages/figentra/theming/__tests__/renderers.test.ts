import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";

import {
  computeTheme,
  EMPTY_TENANT_THEME,
  TEXT_SCALE,
  toOklch,
  contrastRatio,
  RuntimeApplyError,
} from "../src";
import { fontsCss } from "../src/core/build/fonts-css.plugin";
import { toEmailPalette } from "../src/core/email";
import { applyNativeTheme, NATIVE_TEXT_SIZES, toNativeVariables } from "../src/core/native";
import {
  applyTheme,
  createThemeStorage,
  cssVariables,
  FONT_ATTRIBUTE,
  MANAGED_VARS,
  PREPAINT_VERSION,
  prePaintRecord,
  prePaintScript,
  themeColor,
  type RootLike,
} from "../src/core/web";
import { defs, PRESET_IDS, randomInput, rng } from "../src/testing/fixtures";

/** A fake documentElement that records what was applied. */
function fakeRoot() {
  const props = new Map<string, string>();
  const classes = new Set<string>(["dark"]);
  const attrs = new Map<string, string>();
  const root: RootLike & {
    props: Map<string, string>;
    classes: Set<string>;
    attrs: Map<string, string>;
  } = {
    props,
    classes,
    attrs,
    style: {
      setProperty: (n, v) => void props.set(n, v),
      removeProperty: (n) => props.delete(n),
      fontSize: "",
      colorScheme: "",
    },
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
    },
    setAttribute: (n, v) => void attrs.set(n, v),
    removeAttribute: (n) => void attrs.delete(n),
  };
  return root;
}

function memoryKv() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

/** Run the inline pre-paint script against a fake document / storage / matchMedia. */
function runPrePaint(
  src: string,
  kv: ReturnType<typeof memoryKv>,
  prefersDark: boolean,
  cookie = "",
) {
  const root = fakeRoot();
  // Two theme-color metas, like the HTML shell's light / dark pair.
  const metas = [new Map<string, string>(), new Map<string, string>()];
  const fn = new Function("document", "window", src);
  fn(
    {
      documentElement: root,
      cookie,
      querySelectorAll: () =>
        metas.map((m) => ({ setAttribute: (k: string, v: string) => void m.set(k, v) })),
    },
    { localStorage: kv, matchMedia: () => ({ matches: prefersDark }) },
  );
  return Object.assign(root, { metas });
}

describe("Property 7: pre-paint equals computed (5.1–5.3, 5.7)", () => {
  const script = prePaintScript({
    prefix: "test",
    defaultMode: "dark",
    legacyModeKey: "test.legacy",
  });

  it("the stored record paints exactly the variables the runtime applies", () => {
    const r = rng(7);
    for (let i = 0; i < 40; i++) {
      const out = computeTheme(
        randomInput(r),
        { mode: i % 2 ? "system" : "light", preset: PRESET_IDS[i % 11]!, textSize: "lg" },
        defs,
      );
      const kv = memoryKv();
      const store = createThemeStorage("test", kv);
      store.write("ten_a", prePaintRecord(out));
      store.setActive("ten_a");
      for (const dark of [true, false]) {
        const painted = runPrePaint(script, kv, dark);
        const mode = out.mode === "system" ? (dark ? "dark" : "light") : out.mode;
        const applied = fakeRoot();
        applyTheme(applied, out, { mode, animate: false, reducedMotion: false });
        expect(Object.fromEntries(painted.props)).toEqual(Object.fromEntries(applied.props));
        expect(painted.classes.has(mode)).toBe(true);
        expect(painted.style.fontSize).toBe(applied.style.fontSize);
        expect(painted.attrs.get("data-theme-hash")).toBe(out.hash);
        // The browser bar gets the academy's colour before the app mounts (theme-color metas).
        for (const m of painted.metas) expect(m.get("content")).toBe(themeColor(out, mode));
      }
    }
  });

  it("no record: the baseline (no variables) and the default or legacy mode", () => {
    const kv = memoryKv();
    expect(runPrePaint(script, kv, false).props.size).toBe(0);
    expect(runPrePaint(script, kv, false).classes.has("dark")).toBe(true);
    kv.setItem("test.legacy", "light");
    expect(runPrePaint(script, kv, false).classes.has("light")).toBe(true);
  });

  it("with a hint cookie configured, a stored academy paints only while the hint is present", () => {
    const gated = prePaintScript({
      prefix: "test",
      defaultMode: "dark",
      signedInCookie: "amx_signed_in",
    });
    const out = computeTheme(
      randomInput(rng(5)),
      { mode: "light", preset: PRESET_IDS[0]!, textSize: "md" },
      defs,
    );
    const kv = memoryKv();
    const store = createThemeStorage("test", kv);
    store.write("ten_a", prePaintRecord(out));
    store.setActive("ten_a");
    expect(runPrePaint(gated, kv, false, "").props.size).toBe(0);
    expect(runPrePaint(gated, kv, false, "other=1; amx_signed_in=").props.size).toBe(0);
    expect(runPrePaint(gated, kv, false, "a=b; amx_signed_in=1").props.size).toBeGreaterThan(0);
    // Without the option the stored theme always paints (as before).
    expect(runPrePaint(script, kv, false, "").props.size).toBeGreaterThan(0);
  });

  it("clearAll forgets every academy and the pointer, so the pre-paint paints the baseline", () => {
    const out = computeTheme(
      randomInput(rng(3)),
      { mode: "light", preset: PRESET_IDS[0]!, textSize: "md" },
      defs,
    );
    const base = memoryKv();
    const keys = new Set<string>();
    // An enumerable store (localStorage): every academy's record goes.
    const kv = {
      ...base,
      setItem: (k: string, v: string) => (keys.add(k), base.setItem(k, v)),
      removeItem: (k: string) => (keys.delete(k), base.removeItem(k)),
      key: (i: number) => [...keys][i] ?? null,
      get length() {
        return keys.size;
      },
    };
    const store = createThemeStorage("test", kv);
    for (const id of ["ten_a", "ten_b"]) store.write(id, prePaintRecord(out));
    store.setActive("ten_a");
    kv.setItem("test.legacy", "light");
    store.clearAll();
    expect(store.active()).toBeNull();
    expect(store.read("ten_a")).toBeNull();
    expect(store.read("ten_b")).toBeNull();
    expect(kv.getItem("test.legacy")).toBe("light");
    expect(runPrePaint(script, kv, false).props.size).toBe(0);
  });

  it("clearAll on a store that cannot enumerate still drops the active academy", () => {
    const out = computeTheme(
      randomInput(rng(4)),
      { mode: "light", preset: PRESET_IDS[0]!, textSize: "md" },
      defs,
    );
    const kv = memoryKv();
    const store = createThemeStorage("test", kv);
    store.write("ten_a", prePaintRecord(out));
    store.setActive("ten_a");
    store.clearAll();
    expect(store.active()).toBeNull();
    expect(store.read("ten_a")).toBeNull();
  });

  it.each(["console", "venue"])("the %s index.html inlines exactly this script", (app) => {
    const html = readFileSync(
      fileURLToPath(new URL(`../../../../apps/academorix/${app}/index.html`, import.meta.url)),
      "utf8",
    );
    const expected = prePaintScript({
      prefix: "academorix",
      defaultMode: "dark",
      legacyModeKey: "academorix.console.theme",
      signedInCookie: "amx_signed_in",
    });
    expect(html).toContain(expected);
  });

  it("switching back to the baseline removes every inline variable", () => {
    const root = fakeRoot();
    const branded = computeTheme({ ...EMPTY_TENANT_THEME, primary: "#1d4ed8" }, null, defs);
    applyTheme(root, branded, { mode: "dark", animate: false, reducedMotion: false });
    expect(root.props.size).toBeGreaterThan(10);
    applyTheme(root, computeTheme(null, null, defs), {
      mode: "dark",
      animate: false,
      reducedMotion: false,
    });
    expect(root.props.size).toBe(0);
  });
});

describe("Property 8: motion iff not reduced (5.4, 5.5, 6.3, 6.4)", () => {
  it("adds the transition class for 240 ms only without reduced motion", () => {
    const out = computeTheme({ ...EMPTY_TENANT_THEME, primary: "#1d4ed8" }, null, defs);
    const root = fakeRoot();
    const schedule = vi.fn();
    const ran = applyTheme(root, out, {
      mode: "light",
      animate: true,
      reducedMotion: false,
      schedule,
    });
    expect(ran).toBe(true);
    expect(root.classes.has("theme-transition")).toBe(true);
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule.mock.calls[0]![1]).toBeGreaterThanOrEqual(240);
    schedule.mock.calls[0]![0]();
    expect(root.classes.has("theme-transition")).toBe(false);
  });

  it("adds no transition and schedules nothing under reduced motion", () => {
    const out = computeTheme({ ...EMPTY_TENANT_THEME, primary: "#1d4ed8" }, null, defs);
    const root = fakeRoot();
    const schedule = vi.fn();
    const ran = applyTheme(root, out, {
      mode: "light",
      animate: true,
      reducedMotion: true,
      schedule,
    });
    expect(ran).toBe(false);
    expect(root.classes.has("theme-transition")).toBe(false);
    expect(schedule).toHaveBeenCalledTimes(0);
  });
});

describe("Property 9: text scale maps exactly (8.5)", () => {
  it("web root font size and native text sizes follow the step", () => {
    for (const [step, scale] of Object.entries(TEXT_SCALE)) {
      const out = computeTheme(
        null,
        { mode: "light", preset: "academy", textSize: step as "md" },
        defs,
      );
      const root = fakeRoot();
      applyTheme(root, out, { mode: "light", animate: false, reducedMotion: true });
      expect(root.style.fontSize).toBe(scale === 1 ? "" : `${scale * 100}%`);
      expect(toNativeVariables(out, "light")["--text-base"]).toBe(NATIVE_TEXT_SIZES.base * scale);
    }
  });
});

describe("native renderer (6.1, 6.5)", () => {
  it("native-apply: sets hex variables for both modes, then the mode", () => {
    const out = computeTheme(
      { ...EMPTY_TENANT_THEME, primary: "#1d4ed8", defaultMode: "light" },
      null,
      defs,
    );
    const calls: [string, Record<string, string | number>][] = [];
    const theme: string[] = [];
    applyNativeTheme(
      { updateCSSVariables: (t, v) => calls.push([t, v]), setTheme: (t) => theme.push(t) },
      out,
    );
    expect(calls.map((c) => c[0])).toEqual(["light", "dark"]);
    expect(calls[0]![1]["--color-accent"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(theme).toEqual(["light"]);
  });

  it("native-apply-failure: a bad token throws with names only and sets nothing", () => {
    const out = computeTheme({ ...EMPTY_TENANT_THEME, primary: "#1d4ed8" }, null, defs);
    const broken = { ...out, dark: { ...out.dark, accent: "nonsense-secret-value" } };
    const set = vi.fn();
    let err: unknown;
    try {
      applyNativeTheme({ updateCSSVariables: set, setTheme: set }, broken);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(RuntimeApplyError);
    expect((err as RuntimeApplyError).tokens).toEqual(["accent"]);
    expect(String((err as Error).message)).not.toContain("nonsense");
    expect(set).not.toHaveBeenCalled();
  });
});

describe("email palette (4.3, 4.4)", () => {
  it("baseline → null (the frame keeps night + volt)", () => {
    expect(toEmailPalette(computeTheme(null, null, defs), "oklch(0.145 0.006 125)")).toBeNull();
  });
  it("academy band is dark enough for white text, keyline is the academy accent", () => {
    for (const primary of ["#0E7C66", "#fde047", "#1d4ed8", "#111111"]) {
      const out = computeTheme({ ...EMPTY_TENANT_THEME, primary }, null, defs);
      const p = toEmailPalette(out, "oklch(0.145 0.006 125)")!;
      expect(contrastRatio(toOklch(p.bandForeground), toOklch(p.band))).toBeGreaterThanOrEqual(4.5);
      expect(p.keyline).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe("cssVariables", () => {
  it("sets every token for a branded theme, never the radius (R1-01) or a font (R1-38c)", () => {
    const out = computeTheme(
      { ...EMPTY_TENANT_THEME, primary: "#1d4ed8", radius: "lg" },
      null,
      defs,
    );
    const v = cssVariables(out, "light");
    expect(v["--radius"]).toBeUndefined();
    expect(v["--field-radius"]).toBeUndefined();
    for (const n of ["sans", "display", "arabic", "arabic-display"])
      expect(v[`--font-${n}` as const], n).toBeUndefined();
    expect(v["--accent"]).toBe(out.light.accent);
    // The fill is the card's own colour from roles.css; an inline value would beat it.
    expect(v["--field-background"]).toBeUndefined();
    // The edge is a real colour, not a transparent one (the console draws it at 1 px).
    for (const n of ["field-border", "field-border-hover", "field-border-focus"] as const)
      expect(toOklch(v[`--${n}`]!).alpha, n).toBe(1);
  });

  it("still cleans a radius an older session left inline (both names stay managed)", () => {
    expect(MANAGED_VARS).toContain("--radius");
    expect(MANAGED_VARS).toContain("--field-radius");
    expect(MANAGED_VARS).toContain("--field-background");
  });

  it("the stored record is version 4; older records (1 to 3) are ignored (storage and pre-paint)", () => {
    const out = computeTheme({ ...EMPTY_TENANT_THEME, primary: "#1d4ed8" }, null, defs);
    expect(prePaintRecord(out).v).toBe(4);
    expect(PREPAINT_VERSION).toBe(4);
    const script = prePaintScript({ prefix: "test", defaultMode: "dark" });
    for (const old of [1, 2, 3]) {
      const kv = memoryKv();
      const store = createThemeStorage("test", kv);
      store.write("ten_a", { ...prePaintRecord(out), v: old } as never);
      store.setActive("ten_a");
      expect(store.read("ten_a")).toBeNull();
      expect(runPrePaint(script, kv, false).props.size).toBe(0);
    }
    const kv = memoryKv();
    const store = createThemeStorage("test", kv);
    store.setActive("ten_a");
    store.write("ten_a", prePaintRecord(out));
    expect(store.read("ten_a")).not.toBeNull();
    expect(runPrePaint(script, kv, false).props.size).toBeGreaterThan(0);
  });
});

describe("the academy font is an attribute, not a variable (R1-38c)", () => {
  const branded = computeTheme({ ...EMPTY_TENANT_THEME, primary: "#1d4ed8" }, null, defs);
  const withFont = { ...branded, fontId: "both" };

  it("applyTheme sets data-academy-font and no font variable; baseline removes both", () => {
    const root = fakeRoot();
    root.props.set("--font-sans", "old inline");
    applyTheme(root, withFont, { mode: "light", animate: false, reducedMotion: true });
    expect(root.attrs.get(FONT_ATTRIBUTE)).toBe("both");
    for (const n of ["--font-sans", "--font-display", "--font-arabic", "--font-arabic-display"])
      expect(root.props.has(n), n).toBe(false);
    applyTheme(root, computeTheme(null, null, defs), {
      mode: "light",
      animate: false,
      reducedMotion: true,
    });
    expect(root.attrs.has(FONT_ATTRIBUTE)).toBe(false);
  });

  it("the record carries the font and the pre-paint script sets the same attribute", () => {
    expect(prePaintRecord(branded).font).toBeNull();
    expect(prePaintRecord(withFont).font).toBe("both");
    const kv = memoryKv();
    const store = createThemeStorage("test", kv);
    store.setActive("ten_a");
    store.write("ten_a", prePaintRecord(withFont));
    const painted = runPrePaint(prePaintScript({ prefix: "test", defaultMode: "dark" }), kv, false);
    expect(painted.attrs.get(FONT_ATTRIBUTE)).toBe("both");
    expect([...painted.props.keys()].some((k) => k.startsWith("--font-"))).toBe(false);
  });

  it("the generated rules map each vetted id; Arabic rules win by the cascade", () => {
    const css = fontsCss(defs.fonts);
    for (const f of defs.fonts.list) expect(css).toContain(`[${FONT_ATTRIBUTE}="${f.id}"]`);
    expect(css).toContain(`[${FONT_ATTRIBUTE}="both"]:lang(ar)`);
    expect(css).toContain('--font-sans: "Both Face", "Base Sans"');
    // Z6: a Latin-only face never takes Arabic away. In Arabic its own :lang(ar) rule (one class
    // more specific than its id rule) puts the baseline Arabic stacks back; in Latin text the
    // baseline's Arabic face stays right after it.
    const b = defs.fonts.baseline;
    expect(css).toContain(
      `[${FONT_ATTRIBUTE}="latin-only"]:lang(ar) {\n  --font-sans: ${b.arabic};\n  --font-display: ${b.arabicDisplay};\n}`,
    );
    expect(css).toMatch(
      /\[data-academy-font="latin-only"\] \{\n {2}--font-sans: "[^"]+", "Base Arabic", "Base Sans"/,
    );
  });
});
