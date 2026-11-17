/*
 * The AI page's motion numbers: `components/land/sections/ai/motion.ts` (JavaScript) against
 * `styles/land/ai.css` (the `--aj-*` tokens) and the brand tokens. Files are read as text, no browser.
 *
 * Today no constant in motion.ts has a CSS twin (the header table says so), so MIRRORS is empty and the
 * parity test has nothing to compare; the resolver is still proved on real tokens, and a constant that is
 * listed as a mirror but missing from the file, or one that is neither mirrored nor listed as JS-only in
 * the header table, fails.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(web, p), "utf8");
const motion = read("components/land/sections/ai/motion.ts");
const css = read("styles/land/ai.css");
const brand = readFileSync(resolve(web, "../../packages/academorix/brand/tokens.css"), "utf8");

/** Constants of motion.ts that must equal an `--aj-*` token: { CONSTANT: "--aj-token" }. */
const MIRRORS = {};

/** Literals allowed outside the token block of ai.css, with the reason. */
const ALLOWED_LITERALS = [
  [
    "var(--motion-quick, 140ms)",
    "rail link colour and background: the brand quick duration with its own fallback",
  ],
  ["0.01ms", "reduced motion: every picture shown in its final state"],
  [
    "0ms",
    "a delay reset (transition-delay / animation-delay under reduced motion or a pressed state)",
  ],
];

/** `--aj-*` custom properties that are not motion tokens (a layout direction set per `[dir]`). */
const NOT_MOTION = new Set(["--aj-dir"]);

/** Text without comments. */
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");

/** Declarations of a custom property in the text outside the reduced-motion override of brand tokens. */
function declarations(text, name) {
  const re = new RegExp(`(?:^|[\\s{;])${name.replace(/[-]/g, "\\-")}\\s*:\\s*([^;]+);`, "g");
  return [...stripComments(text).matchAll(re)].map((m) => m[1].trim());
}

/** The first (base, not reduced-motion) brand declaration. */
const brandValue = (name) => declarations(brand, name)[0];

/** Resolve a value to milliseconds: `Nms`, `Ns`, `var(--x, fallback)` (follows the brand token), `calc()` of those. */
function toMs(value, depth = 0) {
  assert.ok(depth < 6, `token chain too deep: ${value}`);
  const v = value.trim();
  let m = v.match(/^(-?[\d.]+)ms$/);
  if (m) return Number(m[1]);
  m = v.match(/^(-?[\d.]+)s$/);
  if (m) return Number(m[1]) * 1000;
  m = v.match(/^var\((--[\w-]+)\s*(?:,\s*(.+))?\)$/);
  if (m) {
    const [, name, fallback] = m;
    const own = name.startsWith("--aj-") ? declarations(css, name)[0] : brandValue(name);
    const next = own ?? fallback;
    assert.ok(next, `cannot resolve ${name}`);
    return toMs(next, depth + 1);
  }
  m = v.match(/^calc\((.+)\)$/);
  if (m) {
    const parts = m[1].match(/^(\S+)\s*([*+/-])\s*(\S+)$/);
    assert.ok(parts, `calc form not supported: ${v}`);
    const a = /^[\d.]+$/.test(parts[1]) ? Number(parts[1]) : toMs(parts[1], depth + 1);
    const b = /^[\d.]+$/.test(parts[3]) ? Number(parts[3]) : toMs(parts[3], depth + 1);
    return { "*": a * b, "+": a + b, "-": a - b, "/": a / b }[parts[2]];
  }
  throw new Error(`cannot resolve to ms: ${v}`);
}

/** Exported numeric constants (and START fields) of motion.ts. */
function constants() {
  const out = {};
  for (const m of motion.matchAll(/export const ([A-Z_]+) = (\d+);/g)) out[m[1]] = Number(m[2]);
  const start = motion.match(/export const START = \{([\s\S]*?)\} as const;/);
  if (start) {
    for (const m of stripComments(start[1]).matchAll(/(\w+):\s*(\d+)/g))
      out[`START.${m[1]}`] = Number(m[2]);
  }
  return out;
}

/** The `:root { … }` block that holds the `--aj-*` tokens (the first one in the file). */
function tokenBlock() {
  const start = css.indexOf(":root {");
  assert.ok(start > 0, "token block not found in ai.css");
  const end = css.indexOf("\n  }", start);
  assert.ok(end > start, "token block not closed");
  return { start, end: end + 4 };
}

test("motion.ts constants are found (not vacuous)", () => {
  const c = constants();
  assert.equal(Object.keys(c).length, 9, `expected 9 constants, got ${Object.keys(c).join(", ")}`);
  for (const [k, v] of Object.entries(c)) assert.ok(v > 0, `${k} must be positive`);
});

test("the header table lists every constant, and mirrors agree with the table", () => {
  const header = motion.slice(0, motion.indexOf("*/"));
  const table = header
    .split("\n")
    .filter((l) => /^\s*\* \|/.test(l))
    .join("\n");
  assert.ok(table.length > 0, "header table not found");
  for (const name of Object.keys(constants())) {
    const short = name.replace(/^START\./, "");
    assert.ok(table.includes(short), `${name} is missing from the header table of motion.ts`);
  }
  for (const [name, token] of Object.entries(MIRRORS)) {
    assert.ok(name in constants(), `MIRRORS names ${name}, which motion.ts does not export`);
    assert.ok(declarations(css, token).length === 1, `${token} must be declared once in ai.css`);
  }
  if (Object.keys(MIRRORS).length === 0) {
    const noTwin = table.split("\n").filter((l) => /\|\s*none\s*\|/.test(l));
    assert.ok(noTwin.length >= 3, "with no mirrors every table row must say `none`");
  } else {
    assert.ok(
      !/\bnone\b/.test(
        table
          .split("\n")
          .filter((l) => Object.keys(MIRRORS).some((n) => l.includes(n)))
          .join(""),
      ),
      "a mirrored constant is marked `none` in the header table",
    );
  }
});

test("every mirrored constant equals its token (resolved through the brand tokens)", (t) => {
  const c = constants();
  const entries = Object.entries(MIRRORS);
  if (entries.length === 0) {
    t.diagnostic("no constant of motion.ts mirrors an --aj-* token: nothing to compare");
    return;
  }
  for (const [name, token] of entries) {
    const [decl] = declarations(css, token);
    assert.ok(decl, `${token} is not declared in ai.css`);
    if (/--motion-(instant|quick|snap|sprint|sweep)/.test(decl)) {
      // The brand value shrinks under reduced motion: compare the base value only.
      t.diagnostic(
        `${token} resolves through a reduced-motion override; compared on the base value`,
      );
    }
    assert.equal(c[name], toMs(decl), `${name} (${c[name]} ms) differs from ${token} (${decl})`);
  }
});

test("the resolver follows var(--motion-*) into the brand tokens", () => {
  // Proof on real tokens, so a broken parser cannot let the mirror test pass by accident.
  assert.equal(toMs(declarations(css, "--aj-dur-snap")[0]), 200);
  assert.equal(toMs(declarations(css, "--aj-dur-sweep")[0]), 420);
  assert.equal(toMs(declarations(css, "--aj-dur-slide")[0]), 6000);
  assert.equal(toMs("var(--motion-quick, 999ms)"), 140);
  assert.equal(toMs("calc(2 * 150ms)"), 300);
  assert.equal(brandValue("--ease-burst"), "cubic-bezier(0.16, 1, 0.3, 1)");
});

test("every --aj-* token used is declared exactly once", () => {
  const { start, end } = tokenBlock();
  const block = css.slice(start, end);
  const declared = [...stripComments(block).matchAll(/(--aj-[\w-]+)\s*:/g)].map((m) => m[1]);
  assert.ok(
    declared.length > 40,
    `token block should declare many tokens, found ${declared.length}`,
  );
  assert.equal(new Set(declared).size, declared.length, "a token is declared twice");
  const elsewhere = stripComments(css.slice(0, start) + css.slice(end));
  for (const m of elsewhere.matchAll(/(--aj-[\w-]+)\s*:/g)) {
    assert.ok(NOT_MOTION.has(m[1]), `${m[1]} is declared outside the token block`);
  }
  const sources = [css, read("components/land/sections/ai/scenes.tsx")];
  let used = 0;
  for (const src of sources) {
    for (const m of src.matchAll(/var\((--aj-[\w-]+)/g)) {
      used += 1;
      assert.ok(
        declared.includes(m[1]) || NOT_MOTION.has(m[1]),
        `${m[1]} is used but not declared`,
      );
    }
  }
  assert.ok(used > 50, `expected many token uses, found ${used}`);
});

test("no literal duration or cubic-bezier is left in ai.css outside the token block and the allowed list", () => {
  const { start, end } = tokenBlock();
  const body = stripComments(css.slice(0, start) + css.slice(end));
  let checked = 0;
  const bad = [];
  body.split("\n").forEach((line, i) => {
    let rest = line;
    for (const [lit] of ALLOWED_LITERALS) rest = rest.split(lit).join("");
    if (/\d(ms|s)\b|cubic-bezier/.test(line)) checked += 1;
    if (/\d\s?ms\b|cubic-bezier/.test(rest)) bad.push(`${i + 1}: ${line.trim()}`);
  });
  assert.ok(checked > 0, "no allowed literal found at all: the scan looks broken");
  assert.deepEqual(bad, [], "literal motion values outside the token block");
  for (const [lit, why] of ALLOWED_LITERALS) {
    assert.ok(
      body.includes(lit),
      `allowed literal ${lit} (${why}) no longer appears: drop it from the list`,
    );
  }
});
