/**
 * Guardrail: `public/brand/bimi.svg` is the BIMI logo (row 11.15) that `default._bimi.academorix.com`
 * points at (apps/academorix/docs/src/internal/runbooks/email-deliverability.md). Mailbox providers reject anything that is not
 * SVG Tiny Portable/Secure, so this pins the profile rules: tiny-ps root, a <title>, no x/y on the
 * root, a square viewBox, a solid background, and nothing active or external.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const svg = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "brand", "bimi.svg"),
  "utf8",
);
const root = svg.match(/<svg\b[^>]*>/)?.[0] ?? "";

test("root declares SVG Tiny PS 1.2 with a square viewBox and no x/y", () => {
  assert.match(root, /\bversion="1\.2"/);
  assert.match(root, /\bbaseProfile="tiny-ps"/);
  assert.match(root, /\bxmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  const [, , w, h] = (root.match(/viewBox="([^"]+)"/)?.[1] ?? "").split(/\s+/).map(Number);
  assert.ok(w > 0 && w === h, "viewBox must be square");
  assert.doesNotMatch(root, /\s(x|y)="/);
});

test("has a non-empty <title> straight after the root", () => {
  assert.match(svg, /^<svg\b[^>]*><title>[^<]+<\/title>/);
});

test("has a solid full-size background (BIMI logos are not transparent)", () => {
  assert.match(svg, /<title>[^<]*<\/title><rect width="64" height="64" fill="#[0-9A-Fa-f]{6}"\/>/);
});

test("contains nothing active or external", () => {
  assert.doesNotMatch(svg, /<(script|image|foreignObject|animate\w*|set|a)\b/);
  assert.doesNotMatch(svg, /\b(xlink:)?href=|\bon\w+=|javascript:|<!ENTITY|style=/i);
});

test("stays under the 32 KB limit", () => {
  assert.ok(Buffer.byteLength(svg) < 32 * 1024);
});
