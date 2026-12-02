/*
 * Two small pure helpers of the landing's states, pinned from their source (both live in .tsx files
 * that import React, which node cannot load, so the function text is cut out, stripped of its types
 * and run on its own):
 *   - `referenceOf` (src/components/land/states/error-screen.tsx): the short reference the 500 page
 *     shows from an error digest. It must never print more than 8 characters of the digest, only
 *     letters and digits, and nothing when there is too little to quote.
 *   - `clock` (src/components/land/kit/form-states.tsx): the `m:ss` countdown of a "too many tries"
 *     wait. Latin digits, never negative, rounded up so the wait never reads 0:00 while it runs.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { describe, it } from "node:test";

/** The top-level `export function <name>` of `file`, as a callable. */
async function load(file, name) {
  const src = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
  const start = src.indexOf(`export function ${name}(`);
  assert.ok(start >= 0, `${name} not found in ${file}`);
  const end = src.indexOf("\n}\n", start);
  assert.ok(end > start, `end of ${name} not found in ${file}`);
  const js = stripTypeScriptTypes(src.slice(start, end + 2).replace("export function", "function"));
  const mod = await import(
    `data:text/javascript,${encodeURIComponent(`${js}\nexport default ${name};`)}`
  );
  return mod.default;
}

const referenceOf = await load("src/components/land/states/error-screen.tsx", "referenceOf");
const clock = await load("src/components/land/kit/form-states.tsx", "clock");

describe("referenceOf", () => {
  it("groups the first eight letters and digits in fours", () => {
    assert.equal(referenceOf("8f3a91c2d0"), "8f3a 91c2");
    assert.equal(referenceOf("ABCD1234EFGH"), "ABCD 1234");
  });

  it("drops anything that is not a letter or digit before it counts", () => {
    assert.equal(referenceOf("8f3a-91c2-d0"), "8f3a 91c2");
    assert.equal(referenceOf("  8f 3a/91 c2  "), "8f3a 91c2");
  });

  it("keeps a short digest as one or two groups", () => {
    assert.equal(referenceOf("abcd"), "abcd");
    assert.equal(referenceOf("abcde"), "abcd e");
    assert.equal(referenceOf("abcdefg"), "abcd efg");
  });

  it("is null when there is too little to quote, so no reference is drawn", () => {
    assert.equal(referenceOf(undefined), null);
    assert.equal(referenceOf(""), null);
    assert.equal(referenceOf("abc"), null);
    assert.equal(referenceOf("--ab--"), null);
  });

  it("never carries more than eight characters of the digest", () => {
    const out = referenceOf("0123456789abcdef");
    assert.equal(out?.replace(" ", "").length, 8);
  });
});

describe("clock", () => {
  it("writes minutes and two-digit seconds", () => {
    assert.equal(clock(0), "0:00");
    assert.equal(clock(5), "0:05");
    assert.equal(clock(42), "0:42");
    assert.equal(clock(60), "1:00");
    assert.equal(clock(125), "2:05");
  });

  it("rounds a part of a second up, so a running wait never reads 0:00", () => {
    assert.equal(clock(0.2), "0:01");
    assert.equal(clock(59.01), "1:00");
  });

  it("never goes below zero", () => {
    assert.equal(clock(-3), "0:00");
  });

  it("uses Latin digits whatever the language", () => {
    assert.match(clock(754), /^[0-9]+:[0-9]{2}$/);
  });
});
