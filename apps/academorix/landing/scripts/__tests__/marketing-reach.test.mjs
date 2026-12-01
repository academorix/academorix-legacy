/**
 * The Marketing hero's reach stage (ACA-2940, hero A "One yes, every channel"; boards
 * LandHeroMktADark / Light / Phone). Held here:
 *
 *   1. the stage sends only on the channels a campaign really uses today (`MARKETING_CHANNELS`):
 *      every send line ends on one of them or on an outcome (the academy website, the results),
 *      each channel has exactly one line, and every line ends on its tile's box;
 *   2. the consent record names exactly those four channels, once each;
 *   3. no word of the stage names a Coming channel (WhatsApp, Meta, Facebook, Instagram, TikTok,
 *      social posting), in English, Arabic and Russian, and every one of its words is translated
 *      in Arabic and Russian;
 *   4. the hero's Coming row keeps `coming: true` on every tile, and the hero hands the tile over
 *      whole, so its Coming chip and the dimmed look are drawn (a Coming channel is never shown
 *      sending);
 *   5. motion: the pulses run once, only under `prefers-reduced-motion: no-preference`, and their
 *      rest (the reduced-motion and settled state) is where the animation ends;
 *   6. `lineOf` gives a line's length and angle from the composer.
 *
 * Run: `pnpm --filter @academorix/web test` (or `node scripts/run-node-tests.mjs scripts/marketing-reach.test.mjs`).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const C = "../../src/constants/marketing/content";
const { DOCS } = await import(`${C}/docs/land/tours-grow.constant.ts`);
const { translate } = await import(`${C}/translate.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { MARKETING_CHANNELS } =
  await import("../../../../../packages/academorix/domain/src/core/comms/marketing.ts");
const G = await import("../../src/components/land/sections/tours-grow/reach-geometry.ts");

const HERO = DOCS.find((d) => d.path === "/product/marketing").sections.find(
  (s) => s._key === "hero",
);
const REACH = HERO.reach;
/** The stage's channel kinds, as the domain spells them. */
const DOMAIN = { email: "email", push: "push", inApp: "in_app", sms: "sms" };
const COMING_WORDS =
  /whats\s?app|واتس\s?اب|\b(?:meta|facebook|instagram|tiktok|social|post(?:s|ed|ing)?)\b|اجتماعي|منشور|النشر|соцсет|публикац/i;

const strings = (v, out = []) => {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) if (k !== "kind") strings(x, out);
  return out;
};

test("the hero carries a reach stage", () => {
  assert.ok(REACH, "the Marketing hero has no `reach`");
});

test("send lines end only on today's channels or an outcome, one line per channel", () => {
  const channels = G.REACH_LINES.filter((l) => l.to in DOMAIN).map((l) => DOMAIN[l.to]);
  const others = G.REACH_LINES.filter((l) => !(l.to in DOMAIN)).map((l) => l.to);
  assert.deepEqual([...channels].sort(), [...MARKETING_CHANNELS].sort());
  assert.deepEqual(others.sort(), ["results", "site"]);
  assert.equal(new Set(G.REACH_LINES.map((l) => l.to)).size, G.REACH_LINES.length);
});

test("every line ends on its tile's box", () => {
  for (const l of G.REACH_LINES) {
    const b = G.REACH_BOXES[l.to];
    assert.ok(l.x >= b.x && l.x <= b.x + b.w, `${l.to}: x ${l.x} is off its tile`);
    assert.ok(l.y >= b.y, `${l.to}: y ${l.y} is above its tile`);
    assert.ok(
      l.x <= G.REACH_STAGE.width && l.y <= G.REACH_STAGE.height,
      `${l.to} is off the stage`,
    );
  }
  for (const o of G.REACH_OFF_LINES)
    assert.ok(!(o.to in DOMAIN), `${o.to}: a "no" line on a channel`);
});

test("the consent record names the four channels, once each", () => {
  const kinds = REACH.record.rows.map((r) => DOMAIN[r.kind]);
  assert.deepEqual([...kinds].sort(), [...MARKETING_CHANNELS].sort());
});

test("no word of the stage names a Coming channel, in English, Arabic or Russian", () => {
  const en = strings(REACH).filter((t) => COMING_WORDS.test(t));
  assert.deepEqual(en, []);
  for (const [lang, dict] of [
    ["ar", AR],
    ["ru", RU],
  ]) {
    const { value, missing } = translate({ _type: "growHero", reach: REACH }, dict);
    assert.deepEqual(
      missing.map((m) => m.text),
      [],
      `${lang}: untranslated words on the stage`,
    );
    assert.deepEqual(
      strings(value.reach).filter((t) => COMING_WORDS.test(t)),
      [],
      lang,
    );
  }
});

test("the Coming row keeps its flag and the hero draws it (chip and dimmed)", () => {
  const coming = HERO.works.find((w) => w.label === "Coming");
  assert.ok(coming, "the hero has no Coming row");
  for (const t of coming.tiles) assert.equal(t.coming, true, `${t.name} is not marked Coming`);
  const hero = readFileSync(
    resolve(WEB, "src/components/land/sections/tours-grow/hero.tsx"),
    "utf8",
  );
  assert.match(hero, /<Tile settings=\{settings\} tile=\{t\} \/>/);
  assert.doesNotMatch(hero, /tile=\{\{ name: t\.name \}\}/);
  const css = readFileSync(resolve(WEB, "src/styles/land/tours-grow.css"), "utf8");
  assert.match(css, /\.tg-tile\.is-coming \{/);
});

test("motion: one pulse per line, once, only without reduced motion; it rests where it ends", () => {
  const css = readFileSync(resolve(WEB, "src/styles/land/tours-grow.css"), "utf8");
  const start = css.indexOf("@media (prefers-reduced-motion: no-preference) {\n    .tg-rc-pulse");
  assert.ok(start > 0, "no reduced-motion guard around the pulses");
  const block = css.slice(start, css.indexOf("\n  }\n", start));
  for (const cls of ["tg-rc-pulse", "tg-rcp-pulse"]) {
    const decl = block.match(new RegExp(`\\.${cls} \\{\\s*animation:([^;]+);`));
    assert.ok(decl, `${cls}: no animation in the guarded block`);
    assert.match(decl[1], /\b1 both\b/, `${cls}: not once`);
    assert.doesNotMatch(decl[1], /infinite/, `${cls}: loops`);
  }
  // no animation of a pulse outside that block
  const outside = css.slice(0, start) + css.slice(start + block.length);
  assert.doesNotMatch(outside, /\.tg-rcp?-pulse \{[^}]*animation/);
  // the rest state is the keyframes' end
  const rest = (cls) => css.match(new RegExp(`\\.${cls} \\{[^}]*?translate: ([^;]+);`))[1];
  const end = (name) =>
    css.match(new RegExp(`@keyframes ${name} \\{[\\s\\S]*?to \\{\\s*translate: ([^;]+);`))[1];
  assert.equal(rest("tg-rc-pulse"), end("tg-rc-pulse"));
  assert.equal(rest("tg-rcp-pulse"), end("tg-rcp-pulse"));
});

test("lineOf: length and angle from the composer", () => {
  assert.deepEqual(G.lineOf({ x: G.REACH_ORIGIN.x + 30, y: G.REACH_ORIGIN.y + 40 }), {
    len: 50,
    angle: 53.13,
  });
  assert.deepEqual(G.lineOf({ x: G.REACH_ORIGIN.x, y: G.REACH_ORIGIN.y - 10 }), {
    len: 10,
    angle: -90,
  });
});
