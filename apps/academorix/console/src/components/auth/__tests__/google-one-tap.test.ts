import assert from "node:assert/strict";
import test from "node:test";

import { gsiSrc } from "../google-one-tap.ts";

/* ACA-2098: Google words the One Tap prompt from the client script `hl`, the page language. */
test("the One Tap script follows the page language", () => {
  assert.equal(gsiSrc("ar"), "https://accounts.google.com/gsi/client?hl=ar");
  assert.equal(gsiSrc("ru"), "https://accounts.google.com/gsi/client?hl=ru");
  assert.equal(gsiSrc("en-AE"), "https://accounts.google.com/gsi/client?hl=en-AE");
  assert.equal(gsiSrc("ar_sa"), "https://accounts.google.com/gsi/client?hl=ar-SA");
  assert.equal(gsiSrc("pt-BR"), "https://accounts.google.com/gsi/client?hl=pt-BR");
});

test("an unknown or odd locale falls back to the plain script", () => {
  assert.equal(gsiSrc(undefined), "https://accounts.google.com/gsi/client");
  assert.equal(gsiSrc(""), "https://accounts.google.com/gsi/client");
  assert.equal(gsiSrc("x&y=1"), "https://accounts.google.com/gsi/client");
});
