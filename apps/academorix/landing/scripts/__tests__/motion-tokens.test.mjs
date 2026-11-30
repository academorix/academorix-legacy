/*
 * One motion token source (ACA-2385, ui.md 5g.11): the brand CSS defines the landing's motion tokens
 * once, the landing's aliases (src/styles/land/motion.css) point at them, no other stylesheet of the
 * landing defines them again, and the JS mirror (src/components/land/kit/motion-tokens.ts) carries the
 * same numbers. Files are read as text; no browser.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  ALIAS,
  COUNT_UP_MS,
  DRAWER,
  DURATION,
  DURATION_REDUCED,
  EASE,
  EXIT_RATIO,
  OVERLAY,
  PRESS_SCALE,
  cubicBezier,
  duration,
  ease,
  easeCss,
} from "../../src/components/land/kit/motion-tokens.ts";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const brand = readFileSync(
  resolve(WEB, "../../../packages/academorix/brand/assets/css/tokens.css"),
  "utf8",
);
const motionCss = readFileSync(join(WEB, "src", "styles", "land", "motion.css"), "utf8");

const TOKEN =
  /--(?:motion-(?:instant|quick|snap|sprint|sweep)|ease-(?:burst|drive|sweep|press)|press-scale|exit-ratio)\s*:/;

/** The declarations of the first block that opens with `head` (`:root {`, `@media … {`). */
function block(css, head, from = 0) {
  const at = css.indexOf(head, from);
  assert.ok(at >= 0, `no block "${head}"`);
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1);
  }
  throw new Error(`unclosed block "${head}"`);
}

/** `--name: value;` pairs of a block (the last wins, as in CSS). */
function decls(text) {
  const out = new Map();
  for (const m of text.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g)) out.set(m[1], m[2].trim());
  return out;
}

const ms = (v) => {
  const m = /^(\d+(?:\.\d+)?)(ms|s)$/.exec(v ?? "");
  assert.ok(m, `not a duration: ${v}`);
  return Number(m[1]) * (m[2] === "s" ? 1000 : 1);
};
const bezier = (v) => {
  const m = /^cubic-bezier\(([^)]+)\)$/.exec(v ?? "");
  assert.ok(m, `not a cubic-bezier: ${v}`);
  return m[1].split(",").map((n) => Number(n.trim()));
};

// The brand's :root blocks in source order (the theme block, then the kit supplement: the later
// wins, as in CSS); the reduced-motion block is its own.
const root = new Map([...decls(block(brand, ":root,")), ...decls(block(brand, "\n:root {"))]);
const reduced = decls(block(block(brand, "@media (prefers-reduced-motion: reduce)"), ":root {"));

describe("the brand CSS and the JS mirror agree", () => {
  it("durations", () => {
    for (const [name, value] of Object.entries(DURATION)) {
      assert.equal(ms(root.get(`--motion-${name}`)), value, `--motion-${name}`);
    }
  });
  it("durations under reduced motion (0, sprint and sweep at 120 ms)", () => {
    for (const [name, value] of Object.entries(DURATION_REDUCED)) {
      assert.equal(ms(reduced.get(`--motion-${name}`)), value, `reduced --motion-${name}`);
    }
    assert.equal(duration("sprint", true), 120);
    assert.equal(duration("snap", true), 0);
    assert.equal(duration("snap", false), 200);
  });
  it("easings", () => {
    for (const [name, points] of Object.entries(EASE)) {
      assert.deepEqual(bezier(root.get(`--ease-${name}`)), [...points], `--ease-${name}`);
      assert.equal(easeCss(name), `cubic-bezier(${points.join(", ")})`);
    }
  });
  it("press scale and exit ratio", () => {
    assert.equal(Number(root.get("--press-scale")), PRESS_SCALE);
    assert.equal(Number(root.get("--exit-ratio")), EXIT_RATIO);
  });
});

describe("the landing's aliases (src/styles/land/motion.css)", () => {
  const aliases = decls(block(motionCss, ":root {"));
  it("each alias points at the token the JS mirror names", () => {
    for (const [alias, token] of Object.entries(ALIAS)) {
      assert.equal(aliases.get(alias), `var(${token})`, alias);
    }
  });
  it("overlay and drawer numbers resolve through the aliases", () => {
    const resolveMs = (alias) => ms(root.get(ALIAS[alias]));
    assert.equal(OVERLAY.in, resolveMs("--duration-overlay-in"));
    assert.equal(OVERLAY.out, resolveMs("--duration-overlay-out"));
    assert.equal(OVERLAY.out, Math.round(DURATION.snap * EXIT_RATIO), "out is snap × exit-ratio");
    assert.equal(DRAWER.in, DURATION.sprint);
    assert.equal(DRAWER.out, Math.round(DURATION.sprint * EXIT_RATIO));
    assert.equal(COUNT_UP_MS, DURATION.sweep * 2);
  });
});

describe("no second definition", () => {
  it("no landing stylesheet defines a motion token again", () => {
    const files = [];
    const walk = (dir) => {
      for (const d of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, d.name);
        if (d.isDirectory()) walk(p);
        else if (d.name.endsWith(".css")) files.push(p);
      }
    };
    walk(join(WEB, "src", "styles"));
    assert.ok(files.length > 20, `only ${files.length} stylesheets found`);
    // comments blanked (newlines kept for line numbers); Tailwind's @theme hand-over of a token to
    // its own name (`--ease-burst: var(--ease-burst)`, globals.css) is a utility, not a definition
    const noComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
    const twice = files.flatMap((f) =>
      noComments(readFileSync(f, "utf8"))
        .split("\n")
        .map((line, i) => ({ line, at: `${f.slice(WEB.length + 1)}:${i + 1}` }))
        .filter(({ line }) => {
          if (!TOKEN.test(line)) return false;
          const m = /(--[\w-]+)\s*:\s*var\((--[\w-]+)\)\s*;/.exec(line);
          return !(m && m[1] === m[2]);
        })
        .map(({ at, line }) => `${at} ${line.trim()}`),
    );
    assert.deepEqual(twice, []);
  });
});

describe("easing functions", () => {
  it("start at 0, end at 1, and follow the curve", () => {
    for (const name of Object.keys(EASE)) {
      const f = ease(name);
      assert.equal(f(0), 0);
      assert.equal(f(1), 1);
    }
    // burst is fast first, drive slow first
    assert.ok(ease("burst")(0.25) > 0.6);
    assert.ok(ease("drive")(0.25) < 0.05);
    // the linear curve is the identity
    const linear = cubicBezier(0, 0, 1, 1);
    for (const x of [0.1, 0.33, 0.5, 0.9]) assert.ok(Math.abs(linear(x) - x) < 1e-3);
    // sweep is symmetric around the middle
    assert.ok(Math.abs(ease("sweep")(0.5) - 0.5) < 1e-3);
  });
});
