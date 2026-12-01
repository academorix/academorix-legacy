import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { motionMs, parseMs } from "../motion.function.ts";

test("a token value is read as milliseconds, anything else gives the fallback", () => {
  assert.equal(parseMs("280ms", 1), 280);
  assert.equal(parseMs(" 0ms ", 1), 0);
  assert.equal(parseMs("0.12s", 1), 120);
  assert.equal(parseMs("", 7), 7);
  assert.equal(parseMs("var(--x)", 7), 7);
});

test("without a document the token file's values answer", () => {
  assert.equal(motionMs("sweep"), 420);
  assert.equal(motionMs("snap"), 200);
});

test("the defaults are the brand tokens", () => {
  const css = readFileSync(
    new URL("../../../../../../packages/academorix/brand/assets/css/tokens.css", import.meta.url),
    "utf8",
  );
  for (const [token, ms] of [
    ["instant", 80],
    ["quick", 140],
    ["snap", 200],
    ["sprint", 280],
    ["sweep", 420],
  ] as const) {
    assert.ok(css.includes(`--motion-${token}: ${ms}ms;`), `--motion-${token}`);
    assert.equal(motionMs(token), ms);
  }
});

test("oversight's own styles type no duration: the reduced-motion rule and the code field use tokens", () => {
  const css = readFileSync(new URL("../../styles/styles.css", import.meta.url), "utf8");
  assert.ok(!/0\.01ms/.test(css), "the blanket 0.01 ms rule is gone");
  const code = css.slice(css.indexOf("The code field"));
  assert.ok(
    !/\b\d+ms\b(?!\))/.test(code.replace(/var\([^)]*\)/g, "")),
    "code field durations are tokens",
  );
});
