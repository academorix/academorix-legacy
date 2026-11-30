import assert from "node:assert/strict";
import test from "node:test";

import { hueSafeMixes } from "../hue-safe-mix.mjs";

test("a mix becomes oklab, including nested var() calls", () => {
  assert.equal(
    hueSafeMixes("a{background:color-mix(in oklch, var(--foreground) 22%, transparent)}"),
    "a{background:color-mix(in oklab, var(--foreground) 22%, transparent)}",
  );
});

test("every mix in a value is rewritten and the text around it stays", () => {
  const css =
    "a{box-shadow:0 0 0 1px color-mix(in oklch, var(--a) 4%, var(--b)),0 1px color-mix(in oklch, var(--c) 8%, transparent) }";
  assert.equal(
    hueSafeMixes(css),
    "a{box-shadow:0 0 0 1px color-mix(in oklab, var(--a) 4%, var(--b)),0 1px color-mix(in oklab, var(--c) 8%, transparent) }",
  );
});

test("a stylesheet without a mix is returned as it is", () => {
  assert.equal(hueSafeMixes(".x{color:red}"), ".x{color:red}");
});
