#!/usr/bin/env node
/* V7: what a saved logo / icon slot shows for an upload, an https address, a half-typed one, nothing. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  LOGO_ACCEPT,
  slotAddressText,
  slotHasImage,
  slotSource,
} from "../../src/functions/logo-slot.function.ts";

test("a saved upload is a file: previewed, and the address box stays empty", () => {
  const s = slotSource("fil_abc123");
  assert.deepEqual(s, { kind: "file", id: "fil_abc123" });
  assert.equal(slotHasImage(s), true);
  assert.equal(slotAddressText(s), "");
});

test("an https address is previewed and shown in the address box", () => {
  const s = slotSource(" https://cdn.example.com/logo.png ");
  assert.deepEqual(s, { kind: "url", url: "https://cdn.example.com/logo.png" });
  assert.equal(slotHasImage(s), true);
  assert.equal(slotAddressText(s), "https://cdn.example.com/logo.png");
});

test("nothing, or blanks, is empty", () => {
  for (const v of [null, undefined, "", "   "]) {
    const s = slotSource(v);
    assert.deepEqual(s, { kind: "none" });
    assert.equal(slotHasImage(s), false);
    assert.equal(slotAddressText(s), "");
  }
});

test("a half-typed address is kept in the box but not previewed", () => {
  const s = slotSource("htt");
  assert.equal(slotHasImage(s), false);
  assert.equal(slotAddressText(s), "htt");
  assert.equal(slotHasImage(slotSource("http://insecure.example.com")), false);
});

test("the logo accept list is PNG, JPEG and WebP", () => {
  assert.deepEqual([...LOGO_ACCEPT], ["image/png", "image/jpeg", "image/webp"]);
});
