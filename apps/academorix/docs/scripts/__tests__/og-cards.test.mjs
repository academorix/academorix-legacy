// The help centre's link-preview cards (public/og/help-<lang>.png, scripts/og-cards.mjs, ACA-2093).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const i18n = readFileSync(new URL("../../src/functions/i18n.function.ts", import.meta.url), "utf8");
const langs = [...(/languages:\s*\[([^\]]+)\]/.exec(i18n)?.[1] ?? "").matchAll(/"(\w+)"/g)].map(
  (m) => m[1],
);

test("every help-centre language has a card", () => {
  assert.ok(
    langs.length >= 3,
    `languages read from src/functions/i18n.function.ts: ${langs.join(",")}`,
  );
  for (const lang of langs) {
    const png = readFileSync(new URL(`../../public/og/help-${lang}.png`, import.meta.url));
    // PNG signature, then IHDR: width and height are the big-endian words at bytes 16 and 20.
    assert.equal(png.subarray(1, 4).toString("latin1"), "PNG", `help-${lang}.png is a PNG`);
    assert.equal(png.readUInt32BE(16), 1200, `help-${lang}.png width`);
    assert.equal(png.readUInt32BE(20), 630, `help-${lang}.png height`);
  }
});
