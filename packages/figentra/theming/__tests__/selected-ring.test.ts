import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  computeTheme,
  contrastRatio,
  EMPTY_TENANT_THEME,
  mixOklab,
  toOklch,
  type ColorMode,
  type Oklch,
  type TenantThemeInput,
  type TokenMap,
} from "../src";
import { defs } from "../src/testing/fixtures";

/*
 * The selected / current ring (ui.md 5e "Selected / current", C2; owner test round 27 Nov 2026, CTO
 * ruling): the 1 px inset ring on a chosen segment, tab, toggle, radio card, tag or the rail's current
 * item is an accent TINT: the accent at low strength mixed into the fill it rings, the same family as
 * that fill and a little stronger, in light and dark; never dark, never a grey or neutral line.
 *
 * And a person's colour preset keeps the selected segment pair (C2/C3, compute.ts NOT_NEUTRAL): the
 * thumb, its text, its ring and the focus edge are never swapped for the preset's neutral.
 *
 * The ring values are read from assets/css/controls.css itself, so a changed mix fails here.
 *
 * And the chosen state is never a soft tint alone (WCAG 1.4.11; CTO ruling 28 Nov 2026): per control
 * kind, either its fill or its ring reaches 3:1 against its neighbours (the resting fill and the
 * surface it sits on) in light and dark under every preset, or it carries a second, non-colour signal
 * (a heavier weight than the resting item, or a mark only the chosen item shows: a filled dot, a tick).
 * Each look is read from the shared CSS or the component's own source, so a control that loses its
 * weight or its mark fails here.
 */

const css = readFileSync(new URL("../assets/css/controls.css", import.meta.url), "utf8");

/** The `--name: value;` lines of the first block whose selector list starts with `head`. */
function block(head: string): Record<string, string> {
  const at = css.indexOf(head);
  expect(at, head).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  return Object.fromEntries(
    [...body.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/--([a-z-]+):\s*([^;]+);/g)].map((m) => [
      m[1] ?? "",
      (m[2] ?? "").trim(),
    ]),
  );
}

const BLOCKS: Record<ColorMode, Record<string, string>> = {
  light: block(":root,\n.light"),
  dark: block(".dark,\n[data-theme"),
};
const MODES = ["light", "dark"] as const;
const RINGS = ["lit-edge", "segment-lit-edge"] as const;
/** The fill each ring sits on. */
const FILL = { "lit-edge": "accent-soft", "segment-lit-edge": "segment" } as const;

interface Mix {
  strong: string;
  share: number;
  fill: string;
}

/** `color-mix(in oklab, var(--strong) N%, var(--fill))`: the only shape a ring may take. */
function readMix(value: string | undefined): Mix {
  const m = /^color-mix\(in oklab, var\(--([a-z-]+)\) (\d+)%, var\(--([a-z-]+)\)\)$/.exec(
    value ?? "",
  );
  expect(m, `a ring this test can read: ${value}`).not.toBeNull();
  return { strong: m?.[1] ?? "", share: Number(m?.[2] ?? 0), fill: m?.[3] ?? "" };
}

function token(t: TokenMap, name: string): Oklch {
  const v = (t as Record<string, string | undefined>)[name];
  expect(v, name).toBeDefined();
  return toOklch(v ?? "");
}

function ring(t: TokenMap, mode: ColorMode, name: (typeof RINGS)[number]): Oklch {
  const mix = readMix(BLOCKS[mode][name]);
  return mixOklab(token(t, mix.strong), mix.share, token(t, mix.fill), 100 - mix.share);
}

/** Hue distance in degrees, round the wheel. */
const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

const CRIMSON: TenantThemeInput = { ...EMPTY_TENANT_THEME, primary: "#B3123A" };
const COBALT_ACADEMY: TenantThemeInput = { ...EMPTY_TENANT_THEME, primary: "#1F4FD1" };
const INPUTS: readonly [string, TenantThemeInput | null][] = [
  ["the Academorix baseline", null],
  ["a crimson academy", CRIMSON],
  ["a blue academy", COBALT_ACADEMY],
];
const appearance = (preset: string) => ({
  mode: "system" as const,
  preset,
  textSize: "md" as const,
});

describe("the selected ring is an accent tint (ui.md Selected / current)", () => {
  it("each ring mixes the accent into the fill it rings, at low strength", () => {
    for (const mode of MODES)
      for (const name of RINGS) {
        const mix = readMix(BLOCKS[mode][name]);
        expect(mix.fill, `${mode} ${name}`).toBe(FILL[name]);
        expect(["accent", "chart-accent"], `${mode} ${name}`).toContain(mix.strong);
        expect(mix.share, `${mode} ${name}: low strength`).toBeGreaterThanOrEqual(25);
        expect(mix.share, `${mode} ${name}: low strength`).toBeLessThanOrEqual(60);
      }
  });

  for (const [label, input] of INPUTS)
    it(`${label}: a little stronger than its fill, the same hue, never dark or neutral`, () => {
      const out = computeTheme(input, appearance("academy"), defs);
      for (const mode of MODES)
        for (const name of RINGS) {
          const t = out[mode];
          const fill = token(t, FILL[name]);
          const edge = ring(t, mode, name);
          const at = `${label} ${mode} ${name}`;
          // The accent's family: a real hue (not a grey line), the fill's hue.
          expect(edge.c, `${at}: not neutral`).toBeGreaterThanOrEqual(0.05);
          expect(hueGap(edge.h, fill.h), `${at}: the fill's hue`).toBeLessThanOrEqual(25);
          // Stronger than the fill: more colour.
          expect(edge.c, `${at}: stronger than the fill`).toBeGreaterThan(fill.c);
          // Never dark: on a light page a light tint, on a dark page lighter than its fill.
          expect(
            mode === "light" ? edge.l >= 0.6 : edge.l > fill.l,
            `${at}: ${mode === "light" ? "never dark" : "lighter than the fill"}`,
          ).toBe(true);
        }
    });

  it("without a colour preset the segment's ring and the other rings are one colour", () => {
    for (const [label, input] of INPUTS) {
      const out = computeTheme(input, appearance("academy"), defs);
      for (const mode of MODES) {
        const a = ring(out[mode], mode, "lit-edge");
        const b = ring(out[mode], mode, "segment-lit-edge");
        expect(Math.abs(a.l - b.l) + Math.abs(a.c - b.c), `${label} ${mode}`).toBeLessThan(1e-6);
      }
    }
  });
});

describe("a colour preset keeps the selected segment pair (C2/C3, NOT_NEUTRAL)", () => {
  const presets = defs.presets.ids.filter((id) => id !== "academy");

  it("there are presets to try", () => {
    expect(presets.length).toBeGreaterThan(0);
  });

  for (const [label, input] of INPUTS)
    it(`${label}: segment, its text, its ring and the focus edge survive every preset`, () => {
      const academy = computeTheme(input, appearance("academy"), defs);
      for (const id of presets) {
        const out = computeTheme(input, appearance(id), defs);
        const preset = defs.presets.byId.get(id);
        expect(preset, id).toBeDefined();
        for (const mode of MODES) {
          const t = out[mode];
          const at = `${label} ${id} ${mode}`;
          expect(t.segment, `${at} segment`).toBe(academy[mode].segment);
          expect(t["segment-foreground"], `${at} segment-foreground`).toBe(
            academy[mode]["segment-foreground"],
          );
          // The ring of the thumb reads the academy's accent and the kept thumb: unchanged.
          const kept = ring(academy[mode], mode, "segment-lit-edge");
          const now = ring(t, mode, "segment-lit-edge");
          expect(
            Math.abs(kept.l - now.l) + Math.abs(kept.c - now.c) + hueGap(kept.h, now.h) / 360,
            `${at} segment-lit-edge`,
          ).toBeLessThan(1e-6);
          // The focus edge is the focus colour that came out, never the preset's neutral edge.
          expect(t["field-border-focus"], `${at} field-border-focus`).toBe(t.focus);
          const presetEdge = preset?.[mode]["field-border-focus"];
          const compared = presetEdge !== undefined && presetEdge !== t.focus;
          expect(
            compared ? t["field-border-focus"] : null,
            `${at} not the preset's neutral`,
          ).not.toBe(presetEdge);
        }
      }
    });
});

// --- the chosen state is never a soft tint alone (WCAG 1.4.11) ---------------------------------

/** The shared stylesheets in the order the console imports them, so a later rule wins. */
const SHARED_CSS = ["roles.css", "controls.css", "controls-rows.css"]
  .map((f) => readFileSync(new URL(`../assets/css/${f}`, import.meta.url), "utf8"))
  .join("\n");
const consoleSource = (path: string) =>
  readFileSync(
    new URL(`../../../../apps/academorix/console/src/components/${path}`, import.meta.url),
    "utf8",
  );

interface Rule {
  selector: string;
  body: string;
}

/** The innermost `selector { body }` rules of a stylesheet, comments dropped, selectors on one line. */
function cssRules(text: string): Rule[] {
  return [...text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: (m[1] ?? "").replace(/\s+/g, " ").trim(),
    body: m[2] ?? "",
  }));
}

/** A selector list split on its top-level commas (never inside `:is(…)` or `:not(…)`). */
function selectorList(selector: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      out.push(selector.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(selector.slice(from).trim());
  return out;
}

/** The selector without its `:not(…)` guards (focus, disabled), which never change what it paints. */
const withoutNot = (selector: string) => selector.replace(/:not\([^()]*\)/g, "");

const HEAVY = 600;
const FILL_DECL = /(?:background-color|--[a-z-]+-bg-selected):\s*var\(--([a-z-]+)\)/;
const RING_DECL =
  /(?:box-shadow|--tw-shadow):\s*inset 0 0 0 1px var\(--([a-z-]+)\)|border-color:\s*var\(--([a-z-]+)\)/;
const weightOf = (body: string): number | null => {
  const m = /font-weight:\s*(\d+)/.exec(body);
  return m ? Number(m[1]) : null;
};

/** What a chosen item looks like, read from its source. */
interface SelectedLook {
  /** The token the chosen item is filled with. */
  fill: string;
  /** The token of its 1 px ring, or null when it has none. */
  ring: string | null;
  /** Its text is heavier than the resting item's (a non-colour signal). */
  weight: boolean;
  /** A mark only the chosen item shows (a filled dot, a tick), or null (a non-colour signal). */
  marker: string | null;
}

interface CssSpec {
  /** The exact selectors (guards dropped) that paint the chosen item's fill and ring. */
  paint: readonly string[];
  /** The exact selectors (guards dropped) that set the chosen item's weight. */
  text: readonly string[];
  /** The part whose resting weight the chosen weight must beat, and the state that chooses it. */
  part: string;
  state: string;
}

/** A look painted by the shared CSS: the last fill, ring and weight its rules set (the cascade). */
function cssLook(
  rules: readonly Rule[],
  spec: CssSpec,
  marker: string | null = null,
): SelectedLook {
  const matches = (rule: Rule, list: readonly string[]) =>
    selectorList(rule.selector).some((s) => list.includes(withoutNot(s).trim()));
  let fill = "";
  let edgeToken: string | null = null;
  let chosen = 0;
  for (const rule of rules) {
    if (matches(rule, spec.paint)) {
      const f = FILL_DECL.exec(rule.body);
      if (f?.[1]) fill = f[1];
      const r = RING_DECL.exec(rule.body);
      const edge = r?.[1] ?? r?.[2];
      if (edge) edgeToken = edge;
    }
    if (matches(rule, spec.text)) chosen = weightOf(rule.body) ?? chosen;
  }
  // A weight is a signal only when it changes: no rule may give the resting part the same weight.
  const part = new RegExp(`${spec.part.replace(/[.[\]"=]/g, "\\$&")}(?![\\w-])`);
  const restHeavy = rules.some(
    (rule) =>
      selectorList(rule.selector).some((s) => {
        const bare = withoutNot(s);
        return part.test(bare) && !bare.includes(spec.state);
      }) && (weightOf(rule.body) ?? 0) >= HEAVY,
  );
  return { fill, ring: edgeToken, weight: chosen >= HEAVY && !restHeavy, marker };
}

const HEAVY_CLASS = /(?:^|\s)font-(?:semibold|bold|extrabold|black)!?(?=\s|$)/;

/** A look written as utility classes: the chosen item's classes and the resting item's. */
function classLook(chosen: string, rest: string, marker: string | null = null): SelectedLook {
  const fill = /(?:^|\s)bg-([a-z-]+)(?=\s|$)/.exec(chosen)?.[1] ?? "";
  const r = /shadow-\[inset_0_0_0_1px_var\(--([a-z-]+)\)\]|border-\(--([a-z-]+)\)/.exec(chosen);
  const edgeToken = r?.[1] ?? r?.[2] ?? null;
  return {
    fill,
    ring: edgeToken,
    weight: HEAVY_CLASS.test(chosen) && !HEAVY_CLASS.test(rest),
    marker,
  };
}

/** Split one class string into what applies when chosen (`data-[selected=true]:`) and at rest. */
function variantClasses(classes: string): { chosen: string; rest: string } {
  const all = classes.split(/\s+/).filter(Boolean);
  const prefix = "data-[selected=true]:";
  return {
    chosen: all
      .filter((c) => c.startsWith(prefix))
      .map((c) => c.slice(prefix.length))
      .join(" "),
    rest: all.filter((c) => !c.includes(":")).join(" "),
  };
}

const RULES = cssRules(SHARED_CSS);

/** The radio's dot: drawn only on the chosen radio (controls-rows.css). */
const RADIO_DOT = RULES.some(
  (r) =>
    /\.radio\[data-selected\]/.test(r.selector) &&
    /\.radio__indicator:empty::before/.test(r.selector),
)
  ? "the radio's filled dot"
  : null;

interface Control {
  kind: string;
  look: SelectedLook;
  /** What the chosen item sits beside: the resting item's fill and the surface. */
  neighbours: readonly string[];
}

/** How many pieces of each component source were found (each must be found, or the read is wrong). */
interface Parsed {
  radioLooks: number;
  multiItems: number;
  settingsTab: number;
}

function readControls(): { controls: Control[]; parsed: Parsed } {
  const choice = consoleSource("platform/choice-cards.tsx");
  const content = choice.slice(
    choice.indexOf("<Radio.Content"),
    choice.indexOf("</Radio.Content>"),
  );
  const looks = /board\s*\?\s*"([^"]*)"\s*:\s*"([^"]*)"/.exec(content);
  const board = variantClasses(looks?.[1] ?? "");
  const plain = variantClasses(looks?.[2] ?? "");
  const radioMarker = /<Radio\.Indicator\s*\/>/.test(content) ? RADIO_DOT : null;

  const multi = consoleSource("platform/multi-choice-cards.tsx");
  const items = [
    ...multi.matchAll(/<CheckboxButtonGroup\.Item(?![A-Za-z])[\s\S]*?className="([^"]*)"/g),
  ].map((m) => variantClasses(m[1] ?? ""));
  const multiPaint = cssLook(RULES, {
    paint: ['.checkbox-button-group__item[data-selected="true"]'],
    text: [],
    part: ".checkbox-button-group__item",
    state: '[data-selected="true"]',
  });
  const multiLook = (
    classes: { chosen: string; rest: string } | undefined,
    marker: RegExp,
    name: string,
  ) => ({
    ...multiPaint,
    weight: HEAVY_CLASS.test(classes?.chosen ?? "") && !HEAVY_CLASS.test(classes?.rest ?? ""),
    marker: marker.test(multi) ? name : null,
  });

  const settings = consoleSource("platform/settings-window/academy-body.tsx");
  const tab = /active\s*\?\s*"([^"]*)"\s*:\s*"([^"]*)"/.exec(settings);

  const parsed: Parsed = {
    radioLooks: looks === null ? 0 : 2,
    multiItems: items.length,
    settingsTab: tab === null ? 0 : 1,
  };
  const controls: Control[] = [
    {
      kind: "segment",
      look: cssLook(RULES, {
        paint: [".segment__indicator"],
        text: ['.segment__item[data-selected="true"]'],
        part: ".segment__item",
        state: '[data-selected="true"]',
      }),
      neighbours: ["field-background", "surface"],
    },
    {
      kind: "tabs indicator",
      look: cssLook(RULES, {
        paint: [".tabs .tabs__indicator"],
        text: ['.tabs .tabs__tab[data-selected="true"]'],
        part: ".tabs__tab",
        state: '[data-selected="true"]',
      }),
      neighbours: ["surface", "background"],
    },
    {
      kind: "toggle button",
      look: cssLook(RULES, {
        paint: [".toggle-button", '.toggle-button[data-selected="true"]'],
        text: ['.toggle-button[data-selected="true"]'],
        part: ".toggle-button",
        state: '[data-selected="true"]',
      }),
      neighbours: ["surface", "background"],
    },
    {
      kind: "radio card",
      look: classLook(plain.chosen, plain.rest, radioMarker),
      neighbours: ["surface", "background"],
    },
    {
      kind: "radio card (board)",
      look: classLook(board.chosen, board.rest, radioMarker),
      neighbours: ["field-background", "surface"],
    },
    {
      kind: "multi-choice card",
      look: multiLook(items[1], /<CheckboxButtonGroup\.Indicator\s*\/>/, "the checkbox's tick"),
      neighbours: ["surface", "background"],
    },
    {
      kind: "multi-choice chip",
      look: multiLook(items[0], /isSelected\s*\?\s*<Check\b/, "the tick shown when chosen"),
      neighbours: ["surface", "background"],
    },
    {
      kind: "sidebar current item",
      look: cssLook(RULES, {
        paint: [
          '.sidebar__menu-item[data-current="true"] .sidebar__menu-item-content',
          '.sidebar .sidebar__menu-item[data-current="true"] .sidebar__menu-item-content',
        ],
        text: [
          '.sidebar .sidebar__menu-item[data-current="true"] .sidebar__menu-label',
          '.sidebar__menu-item[data-current="true"] :is(.sidebar__menu-label, .sidebar__menu-icon, .sidebar__menu-chip)',
        ],
        part: ".sidebar__menu-label",
        state: '[data-current="true"]',
      }),
      neighbours: ["background", "surface"],
    },
    {
      kind: "settings-window tab",
      look: classLook(tab?.[1] ?? "", tab?.[2] ?? ""),
      neighbours: ["overlay", "surface"],
    },
  ];
  return { controls, parsed };
}

const isRing = (name: string): name is (typeof RINGS)[number] =>
  name === "lit-edge" || name === "segment-lit-edge";
const resolve = (t: TokenMap, mode: ColorMode, name: string): Oklch =>
  isRing(name) ? ring(t, mode, name) : token(t, name);

/** Every academy input under every preset, light and dark. */
const THEMES = INPUTS.flatMap(([label, input]) =>
  defs.presets.ids.map((id) => ({
    name: `${label} · ${id}`,
    out: computeTheme(input, appearance(id), defs),
  })),
);
const NON_TEXT_MIN = 3;

interface Verdict {
  /** The lowest best-of-fill-or-ring ratio against the neighbours, and where. */
  worst: number;
  where: string;
  contrast: boolean;
  signal: boolean;
  passes: boolean;
}

function verdict(control: Control): Verdict {
  const parts =
    control.look.ring === null ? [control.look.fill] : [control.look.fill, control.look.ring];
  let worst = Number.POSITIVE_INFINITY;
  let where = "";
  for (const theme of THEMES)
    for (const mode of MODES) {
      const t = theme.out[mode];
      const ground = token(t, "background");
      const best = Math.max(
        ...parts.map((part) =>
          Math.min(
            ...control.neighbours.map((n) =>
              contrastRatio(resolve(t, mode, part), resolve(t, mode, n), ground),
            ),
          ),
        ),
      );
      if (best < worst) {
        worst = best;
        where = `${theme.name} ${mode}`;
      }
    }
  const contrast = worst >= NON_TEXT_MIN;
  const signal = control.look.weight || control.look.marker !== null;
  return { worst, where, contrast, signal, passes: contrast || signal };
}

const describeVerdict = (c: Control, v: Verdict) =>
  `${c.kind}: best ${v.worst.toFixed(2)}:1 at ${v.where}; weight ${c.look.weight}; mark ${c.look.marker ?? "none"}`;

describe("the chosen state is never a soft tint alone (WCAG 1.4.11, CTO ruling 28 Nov 2026)", () => {
  const { controls, parsed } = readControls();

  it("reads every control kind the ruling names, from its own source", () => {
    expect(parsed).toEqual({ radioLooks: 2, multiItems: 2, settingsTab: 1 });
    expect(controls.map((c) => c.kind)).toEqual([
      "segment",
      "tabs indicator",
      "toggle button",
      "radio card",
      "radio card (board)",
      "multi-choice card",
      "multi-choice chip",
      "sidebar current item",
      "settings-window tab",
    ]);
  });

  for (const control of controls)
    it(`${control.kind}: 3:1 against its neighbours, or a weight or mark beside the tint`, () => {
      // The look was read: a tinted fill and its tint ring, never the dark mark.
      expect(["accent-soft", "segment"], `${control.kind} fill`).toContain(control.look.fill);
      expect(isRing(control.look.ring ?? ""), `${control.kind} ring: ${control.look.ring}`).toBe(
        true,
      );
      const v = verdict(control);
      expect(v.passes, describeVerdict(control, v)).toBe(true);
    });

  it("must fail: a fake control with the tint and its ring and nothing else", () => {
    const fake: Control = {
      kind: "tint only",
      look: { fill: "accent-soft", ring: "lit-edge", weight: false, marker: null },
      neighbours: ["surface", "field-background"],
    };
    const v = verdict(fake);
    expect(v.contrast, describeVerdict(fake, v)).toBe(false);
    expect(v.passes).toBe(false);
  });

  it("must fail: tint-only sources read as having no second signal", () => {
    // CSS: the fill and the ring, no weight.
    const fromCss = cssLook(
      cssRules(
        '.fake[data-selected="true"] { background-color: var(--accent-soft); box-shadow: inset 0 0 0 1px var(--lit-edge); }',
      ),
      {
        paint: ['.fake[data-selected="true"]'],
        text: ['.fake[data-selected="true"]'],
        part: ".fake",
        state: '[data-selected="true"]',
      },
    );
    expect(fromCss).toEqual({ fill: "accent-soft", ring: "lit-edge", weight: false, marker: null });
    expect(verdict({ kind: "fake css", look: fromCss, neighbours: ["surface"] }).passes).toBe(
      false,
    );
    // CSS: a weight the resting item already has is no change.
    const same = cssLook(
      cssRules(
        '.fake { font-weight: 600; } .fake[data-selected="true"] { background-color: var(--accent-soft); font-weight: 600; }',
      ),
      {
        paint: ['.fake[data-selected="true"]'],
        text: ['.fake[data-selected="true"]'],
        part: ".fake",
        state: '[data-selected="true"]',
      },
    );
    expect(same.weight).toBe(false);
    // Classes: tint and ring on the chosen item, the same weight at rest.
    const cls = classLook(
      "bg-accent-soft shadow-[inset_0_0_0_1px_var(--lit-edge)]",
      "text-muted font-semibold",
    );
    expect(cls).toEqual({ fill: "accent-soft", ring: "lit-edge", weight: false, marker: null });
    expect(verdict({ kind: "fake classes", look: cls, neighbours: ["surface"] }).passes).toBe(
      false,
    );
  });
});
