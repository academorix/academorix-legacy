// Key-green drift test (backlog O14b, ACA-1289). Key green is the mark token, not a colour of its
// own: light `--mark` → `--grass-volt` → `--volt-700`, dark `--mark` → `--volt`. This pins the hex
// values in key-green.ts to tokens.css, and every hard-coded copy in the repo to those hex values.
// The copies are read by path only; nothing here imports from an app.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { KEY_GREEN, KEY_GREEN_COPIES } from "../src/core/key-green.ts";
import { SPLASH_CSS } from "../src/core/splash.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const repo = (p) => read(`../../../../${p}`);

/** Declarations per mode from tokens.css: light = `:root` / `.light` blocks, dark = light + `.dark`. */
function declarations() {
  const css = read("../assets/css/tokens.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const light = new Map();
  const dark = new Map();
  for (const [, head, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = head.split(",").map((s) => s.trim());
    if (selectors.some((s) => s.startsWith("@"))) continue;
    const isLight = selectors.some((s) => s === ":root" || s === ".light");
    const isDark = selectors.some((s) => s === ".dark");
    if (!isLight && !isDark) continue;
    for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      (isDark ? dark : light).set(name, value.trim());
    }
  }
  return { light, dark: new Map([...light, ...dark]) };
}

/** Follows `var(--x)` until a literal, returning the chain of names and the literal. */
function resolve(map, name) {
  const chain = [name];
  let value = map.get(name);
  for (let i = 0; value && i < 10; i++) {
    const ref = /^var\((--[\w-]+)\)$/.exec(value);
    if (!ref) break;
    chain.push(ref[1]);
    value = map.get(ref[1]);
  }
  assert.ok(value, `${name} resolves to a value`);
  return { chain, value };
}

/** oklch(L C h) → sRGB hex (gamut-clamped), the same maths as the e-mail tokens' oklchToHex. */
function oklchToHex(value) {
  const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(value);
  assert.ok(m, `${value} is a plain oklch()`);
  const [L, C, h] = m.slice(1).map(Number);
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ];
  const encode = (x) => {
    const c = Math.min(1, Math.max(0, x));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  };
  return `#${linear
    .map((x) =>
      Math.round(encode(x) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

const tokens = declarations();

test("light key green is --mark → --grass-volt → --volt-700, and its hex is that token", () => {
  const { chain, value } = resolve(tokens.light, KEY_GREEN.light.token);
  assert.deepEqual(chain, ["--mark", "--grass-volt", KEY_GREEN.light.primitive]);
  assert.equal(oklchToHex(value), KEY_GREEN.light.hex);
});

test("dark key green is --mark → --volt, and its hex is that token", () => {
  const { chain, value } = resolve(tokens.dark, KEY_GREEN.dark.token);
  assert.deepEqual(chain, ["--mark", KEY_GREEN.dark.primitive]);
  assert.equal(oklchToHex(value), KEY_GREEN.dark.hex);
});

test("the boot splash falls back to key green in both modes", () => {
  assert.ok(SPLASH_CSS.includes(`--boot-mark:var(--brand-mark,${KEY_GREEN.light.hex})}`));
  assert.ok(SPLASH_CSS.includes(`--boot-mark:var(--brand-mark,${KEY_GREEN.dark.hex})}`));
});

for (const copy of KEY_GREEN_COPIES) {
  test(`${copy.path} carries ${copy.mode} key green (${copy.why})`, () => {
    const expected = copy.pattern.replace("{hex}", KEY_GREEN[copy.mode].hex).toLowerCase();
    assert.ok(
      repo(copy.path).toLowerCase().includes(expected),
      `${copy.path} should contain ${expected}; key green is ${KEY_GREEN[copy.mode].hex} (${copy.mode} ${KEY_GREEN[copy.mode].token}). Change the token, then every copy in key-green.ts.`,
    );
  });
}
