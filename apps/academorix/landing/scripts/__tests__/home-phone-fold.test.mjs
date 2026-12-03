/**
 * Guardrail for the home page on a phone (ACA-2364, CTO 26 Nov: picture first, one short line and a
 * More tap, and no section blank on scroll). The fold is a phone-only, script-only view filter over
 * an open band, so nothing a reader needs can be lost:
 *
 * - styles/land/phone/home-fold.css hides words only inside
 *   `@media screen and (max-width: 767px) and (scripting: enabled)` (no script, print and desktop
 *   show every word); outside it, the only rule that hides anything is the More button itself;
 * - `PhoneFold` always renders its lead and its folded words into the HTML (never behind `open &&`,
 *   a `hidden` attribute or a conditional return), names its band and states `aria-expanded`;
 * - every home band that folds its words also puts its picture first on a phone (`home-pfirst`),
 *   except the named sections whose picture is an interactive stage right under a short head
 *   (TITLE_FIRST: the title, two lines and More, then the stage);
 * - the lists that swipe on a phone (the languages proofs) swipe on a screen only, so paper keeps
 *   every card whole, and the row takes keyboard focus at that width;
 * - the fold's words exist in English and have Arabic and Russian translations;
 * - the print stylesheet still settles the entrances' start states, so no section prints blank.
 *
 * Reads files only: no browser, no network. Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => readFileSync(resolve(WEB, p), "utf8");
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");

/** Top-level blocks of a stylesheet: { prelude, body } with comments removed. */
function topBlocks(css) {
  const src = stripComments(css);
  const out = [];
  let depth = 0;
  let start = 0;
  let prelude = "";
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "{") {
      if (depth === 0) {
        prelude = src.slice(start, i).trim();
        start = i + 1;
      }
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        out.push({ prelude, body: src.slice(start, i) });
        start = i + 1;
      }
    }
  }
  assert.equal(depth, 0, "unbalanced braces in the stylesheet");
  return out;
}

/**
 * Home sections that fold their head's words but keep the title above the picture, and why. Their
 * picture is an interactive stage directly under the head, so the folded head already puts it in
 * the first screen; a stage above an unnamed band would say nothing.
 */
const TITLE_FIRST = {
  "sport-cards.tsx": "the ten-card shelf and the large card sit right under the head",
};

const HIDES = /display\s*:\s*none|line-clamp|visibility\s*:\s*hidden|opacity\s*:\s*0(?![.\d])/;
const PHONE_SCRIPT =
  /^@media\s+screen\s+and\s+\(max-width:\s*767px\)\s+and\s+\(scripting:\s*enabled\)/;

describe("home phone fold (ACA-2364)", () => {
  const css = read("src/styles/land/phone/home-fold.css");
  const blocks = topBlocks(css);

  it("the fold stylesheet is loaded with the phone styles", () => {
    assert.match(read("src/styles/land/phone/index.css"), /home-fold\.css/);
    assert.ok(blocks.length >= 3, `read ${blocks.length} top-level blocks`);
  });

  it("words are hidden only on a phone screen with script running", () => {
    const folding = blocks.filter((b) => /\.home-fold\b/.test(b.body) && HIDES.test(b.body));
    assert.ok(folding.length > 0, "no folding rule found: the fold is gone or the guard is blind");
    for (const b of blocks) {
      if (!HIDES.test(b.body)) continue;
      if (b.prelude.startsWith("@media")) {
        assert.match(
          b.prelude,
          PHONE_SCRIPT,
          `"${b.prelude}" hides something outside a phone screen with script: no-JS, print or desktop would lose words`,
        );
      } else {
        // the one rule outside the phone query: the More button stays out of sight elsewhere
        assert.equal(b.prelude, ".home-fold-btn", `"${b.prelude}" hides something on every screen`);
      }
    }
  });

  it("the More button is a 44 px target and its turn honours reduced motion", () => {
    const phone = blocks.find(
      (b) => PHONE_SCRIPT.test(b.prelude) && !/reduced-motion/.test(b.prelude),
    );
    assert.ok(phone, "the phone + script block is missing");
    assert.match(phone.body, /\.home-fold-btn\s*\{[^}]*min-height:\s*44px/);
    assert.ok(
      blocks.some(
        (b) =>
          /prefers-reduced-motion:\s*reduce/.test(b.prelude) && /transition:\s*none/.test(b.body),
      ),
      "the chevron's turn has no reduced-motion rule",
    );
  });

  it("PhoneFold renders every word into the HTML and names its band", () => {
    const src = stripComments(read("src/components/land/sections/home/phone-fold.tsx"));
    assert.doesNotMatch(src, /\bopen\s*&&/, "folded words are rendered only while open");
    assert.doesNotMatch(
      src,
      /(?<![-\w])hidden[=\s{]/,
      "a hidden attribute takes the words out of the page",
    );
    assert.match(src, /aria-expanded=\{open\}/);
    assert.match(src, /aria-controls=\{id\}/);
    assert.match(src, /aria-describedby=\{describedBy\}/);
    // the open band: both the lead and the folded children sit inside the fold element
    assert.match(src, /className="home-fold-lead[^"]*">\{lead\}<\/div>\s*\{children\}/);
  });

  it("every home band that folds its words puts its picture first on a phone", () => {
    const dir = resolve(WEB, "src/components/land/sections/home");
    const files = readdirSync(dir).filter((n) => n.endsWith(".tsx") && n !== "phone-fold.tsx");
    const folding = files.filter((n) =>
      /<PhoneFold\b/.test(read(`src/components/land/sections/home/${n}`)),
    );
    assert.ok(folding.includes("bands.tsx"), "bands.tsx no longer folds: update this guard");
    assert.ok(folding.includes("websites.tsx"), "websites.tsx no longer folds: update this guard");
    for (const n of Object.keys(TITLE_FIRST)) {
      assert.ok(folding.includes(n), `${n} no longer folds: take it out of TITLE_FIRST`);
    }
    for (const n of folding) {
      const src = read(`src/components/land/sections/home/${n}`);
      const folds = [...src.matchAll(/<PhoneFold\b/g)].length;
      const first = [...src.matchAll(/home-pfirst/g)].length;
      if (!TITLE_FIRST[n]) {
        assert.ok(first >= folds, `${n}: ${folds} folds but ${first} picture-first rows`);
      }
      // the opening tag, up to its `>` on a line of its own (the props hold JSX with `>` in it)
      for (const m of src.matchAll(/<PhoneFold\b[\s\S]*?\n\s*>/g)) {
        assert.match(m[0], /describedBy=/, `${n}: a fold that does not name its band`);
        assert.match(m[0], /foldWords\(site\)/, `${n}: a fold with words not from the settings`);
      }
    }
  });

  it("the languages proofs swipe on a phone screen only, and the row takes focus there", () => {
    const lower = topBlocks(read("src/styles/land/phone/home-lower.css"));
    const swipe = lower.filter(
      (b) => /\.h3l-proofs\b/.test(b.body) && /overflow-x:\s*auto/.test(b.body),
    );
    assert.ok(swipe.length > 0, "the proofs row no longer swipes: update this guard");
    for (const b of swipe) {
      assert.match(
        b.prelude,
        /^@media\s+screen\s+and\s+\(max-width:\s*767px\)/,
        `"${b.prelude}": a sideways row on paper cuts its cards`,
      );
      assert.match(b.body, /scroll-snap-type:\s*x/);
      assert.match(b.body, /\.h3l-proofs:focus-visible\s*\{[^}]*outline:/);
    }
    const client = stripComments(read("src/components/land/sections/home/languages-client.tsx"));
    assert.match(
      client,
      /className="h3l-proofs"\s*tabIndex=\{narrow \? 0 : undefined\}/,
      "the proofs row cannot be scrolled from the keyboard on a phone",
    );
  });

  it("the fold's words are in English, Arabic and Russian", () => {
    assert.match(
      read("src/constants/marketing/content/docs/site.constant.ts"),
      /fold:\s*\{\s*more:\s*"More",\s*less:\s*"Show less"\s*\}/,
    );
    for (const loc of ["ar", "ru"]) {
      const m = read(`src/constants/marketing/content/${loc}/land/shell.constant.ts`).match(
        /"Show less":\s*"([^"]+)"/,
      );
      assert.ok(m, `${loc}: "Show less" has no translation`);
      assert.notEqual(m[1].trim(), "Show less", `${loc}: "Show less" is not translated`);
    }
  });

  it("printing the home settles every entrance, so no section prints blank", () => {
    const print = topBlocks(read("src/styles/land/phone/home-lower.css")).filter((b) =>
      /^@media\s+print\b/.test(b.prelude),
    );
    assert.ok(print.length > 0, "home-lower.css lost its print block");
    assert.match(print.map((b) => b.body).join("\n"), /opacity:\s*1/);
  });
});
