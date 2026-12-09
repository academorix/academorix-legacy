/**
 * Where the site's maps put the stored-data point, and the flag beside it (ACA-3137 wave e2): academy
 * data is hosted with Hetzner in Helsinki, Finland, for now (legal v1.0.5 DPA §8, the
 * owner-signed interim EU hosting of 3 Dec 2026), so every map whose words say Milan draws its home
 * point at Milan, never at Doha, where Google Cloud hosted it before:
 * - /trust/data-residency hero (sections/trust/hero-geo.ts `PIN_GEO.qa`, the home glow and arcs);
 * - /ai safety step (sections/ai/formations.ts `PLACES.home`, the arcs out and back);
 * - the home data band's live shot (kit/live-shot-hosting.ts, the board's pin, label and arcs);
 * - /ai "Where each part runs": the stored row's flag is Italy's (`it`), in the content, the schema
 *   and the CMS option list.
 *
 * Run: `pnpm --filter @academorix/landing test` (or `node scripts/run-node-tests.mjs` on this file).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
// The app's `@/` alias (tsconfig paths): to an absolute path, which ts-resolve then gives its extension.
registerHooks({
  resolve(specifier, ctx, next) {
    return next(specifier.startsWith("@/") ? join(WEB, specifier.slice(2)) : specifier, ctx);
  },
});
const read = (p) => readFileSync(join(WEB, p), "utf8");

const TRUST = "../../src/components/land/sections/trust";
const { PIN_GEO } = await import(`${TRUST}/hero-geo.ts`);
const { GEO, HOSTING_PLACES } = await import(`${TRUST}/geo.ts`);
const { ARCS, L, PLACES } = await import("../../src/components/land/sections/ai/formations.ts");
const { HOSTING_SWAPS } = await import("../../src/components/land/kit/live-shot-hosting.ts");
const { LOCAL_DOCS } = await import("../../src/constants/marketing/content/local.constant.ts");

/** Milan and Doha, degrees east and north. */
const MILAN = { lon: 9.19, lat: 45.46 };
const DOHA = { lon: 51.53, lat: 25.29 };

const near = (a, b, tol, what) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);

describe("/trust/data-residency hero: the stored point is Milan", () => {
  // the site map (1200 × 643) to the hero's dotted map (235 × 80), by the two points both maps draw
  const se = { site: GEO["se-ai"], hero: PIN_GEO["se-ai"] };
  const uae = { site: GEO.uae, hero: PIN_GEO.uae };
  const toHero = (p) => ({
    x: se.hero.x + ((p.x - se.site.x) * (uae.hero.x - se.hero.x)) / (uae.site.x - se.site.x),
    y: se.hero.y + ((p.y - se.site.y) * (uae.hero.y - se.hero.y)) / (uae.site.y - se.site.y),
  });

  it("puts the live hosting place (key qa) at the site map's Milan", () => {
    assert.equal(HOSTING_PLACES.qa, "live");
    const milan = toHero(GEO.qa);
    near(PIN_GEO.qa.x, milan.x, 1, "Milan x");
    near(PIN_GEO.qa.y, milan.y, 1, "Milan y");
    // the old Doha point (177.2, 43.4) is far away
    assert.ok(Math.hypot(PIN_GEO.qa.x - 177.2, PIN_GEO.qa.y - 43.4) > 30, "not at Doha");
  });

  it("starts at Milan when no pin is live, and its words never say Doha", () => {
    const src = read("src/components/land/sections/trust/heroes.tsx");
    assert.match(src, /\?\? PIN_GEO\.qa;/);
    assert.match(src, /import \{ PIN_GEO \} from "\.\/hero-geo";/);
    assert.doesNotMatch(src, /Doha|Qatar/);
  });

  it("bows each AI arc from Milan, its control point off the straight line", () => {
    for (const key of ["se-ai", "us-ai"]) {
      const p = PIN_GEO[key];
      assert.ok(p.c, key);
      const mid = { x: (PIN_GEO.qa.x + p.x) / 2, y: (PIN_GEO.qa.y + p.y) / 2 };
      assert.ok(Math.hypot(p.c[0] - mid.x, p.c[1] - mid.y) > 3, `${key} bows`);
      assert.ok(Math.hypot(p.c[0] - mid.x, p.c[1] - mid.y) < 40, `${key} stays near its route`);
    }
  });
});

describe("/ai safety step: the stored point is Milan", () => {
  // the formation's own projection (GEO in formations.ts: lon0 -130, lat0 62, 2 degrees a cell)
  const project = ({ lon, lat }) => {
    const M = L.safety.map;
    const cell = M.w / 140;
    return { x: M.x0 + ((lon + 130) / 2) * cell, y: M.y0 + ((62 - lat) / 2) * cell };
  };

  it("lights Milan, 9.19 E 45.46 N, never Doha", () => {
    const milan = project(MILAN);
    near(PLACES.home.x, milan.x, 1e-9, "home x");
    near(PLACES.home.y, milan.y, 1e-9, "home y");
    const doha = project(DOHA);
    assert.ok(Math.hypot(PLACES.home.x - doha.x, PLACES.home.y - doha.y) > 0.1, "not at Doha");
  });

  it("runs the arcs from Milan to the EU and the US, and its words never say Doha", () => {
    assert.ok(ARCS.eu.out > 0 && ARCS.us.out > ARCS.eu.out);
    assert.ok(PLACES.us.x < PLACES.home.x, "the US is west of Milan");
    const src = read("src/components/land/sections/ai/formations.ts");
    assert.doesNotMatch(src, /Doha|Qatar/);
    assert.match(src, /home: geo\(9\.19, 45\.46\)/);
  });
});

describe("home data band live shot: the board's pin moves to Milan", () => {
  const swaps = HOSTING_SWAPS["home/data-map"];
  const to = swaps.map(([, t]) => t).join("\n");

  it("starts both AI arcs at Milan (648 × 213 of the view box, trust geo.ts GEO.qa)", () => {
    near(GEO.qa.x, 648, 0.5, "site map Milan x");
    near(GEO.qa.y, 213, 0.5, "site map Milan y");
    assert.match(to, /d="M648 213Q\d+ \d+ 691 122"/);
    assert.match(to, /d="M648 213Q\d+ -?\d+ 142 262"/);
    assert.doesNotMatch(to, /M8[5-7]\d 345/);
  });

  it("puts the pin and its label where the board's scale puts Milan", () => {
    // the board: 18.5 units in 11 px; the UAE (874, 345) at 469 × 168 px
    const s = 11 / 18.5;
    const px = (x, y) => ({ left: 469 + (x - 874) * s, top: 168 + (y - 345) * s });
    const pin = px(648, 213);
    const m = to.match(/style="left: (\d+)px; top: (\d+)px"/);
    assert.ok(m, "the moved pin");
    near(Number(m[1]), pin.left, 1, "pin left");
    near(Number(m[2]), pin.top, 1, "pin top");
    const lab = to.match(/db-lab uae w" style="left: (\d+)px; top: (\d+)px">Helsinki · hosted</);
    assert.ok(lab, "the moved label");
    assert.equal(Number(lab[1]) - Number(m[1]), 16);
    assert.equal(Number(lab[2]) - Number(m[2]), 18);
    assert.doesNotMatch(to, /Doha|Qatar/);
  });
});

describe('/ai "Where each part runs": Milan carries the Italian flag', () => {
  const consent = Object.values(LOCAL_DOCS)
    .flat()
    .flatMap((d) => d.sections ?? [])
    .find((s) => s._type === "aiConsent");

  it("draws the stored row with flag it, and no row with Qatar's", () => {
    assert.ok(consent, "the aiConsent section");
    const stored = consent.regions.filter((r) => r.kind === "stored");
    assert.equal(stored.length, 1);
    assert.equal(stored[0].flag, "it");
    assert.match(stored[0].name, /Helsinki, Finland/);
    assert.ok(!consent.regions.some((r) => r.flag === "qa"), "no Qatar flag");
  });

  it("offers it in the schema and the CMS option list", () => {
    assert.match(
      read("src/constants/marketing/content/schema/land/ai.constant.ts"),
      /flag: "it" \| "qa" \| "ae" \| "us" \| "eu";/,
    );
    assert.match(
      readFileSync(
        resolve(WEB, "../cms/src/constants/schema-types/sections/land/ai.constant.ts"),
        "utf8",
      ),
      /list: \["it", "qa", "ae", "us", "eu"\]/,
    );
  });
});
