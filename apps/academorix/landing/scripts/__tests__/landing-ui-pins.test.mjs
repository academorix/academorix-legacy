/**
 * Pins for the landing's control and motion fixes (the lead's follow-ups, wave 1 to 7 reviews). Every
 * pin reads source or CSS (or renders the one small component that carries behaviour) so that a later
 * edit that undoes a fix fails here, not in a person's eye:
 *   - the 44 px touch rule in src/styles/land/kit-rules.css covers every library control the owner named, by
 *     width AND by pointer: coarse (items 19, 38, 39, 42, 53, 54);
 *   - the progress line of the carousel and the day rail (items 43, 44, 47, 48): its states, that both
 *     render it, that reduced motion renders none, that the end of the fill advances, that its stylesheet is
 *     imported and its rule exists;
 *   - `--focus: var(--ink)` in the dark add-on lime scope (56, 57);
 *   - the header's lit state and focus ring (51, 52, 60, 61), the theme switch (54, 55), button corners (58);
 *   - the share buttons' 44 floor (K7) and the tray's own rounding (32, 62);
 *   - the picker sheets close on the chosen row (24, 40), the estimator applies a typed count (16);
 *   - the three guard tests are wired into `test` (19, 38) and the audit names its residual risk (20, 21);
 *   - the landing's library fields carry no overrides (WEB-B20, C-list 22): no landing rule sets a fill,
 *     edge, ring, ink or field token on a field part, a field part wears layout classes only, and the
 *     field's own tokens read in light and in both dark selectors (text and hint 4.5:1, edges 3:1).
 *   - the founding picker's icon-only search clear button is named from the dictionary, in en, ar and ru
 *     (WEB-T23, ACA-1322);
 *   - the integrations directory's category picker names its icon-only open button from the directory
 *     copy ("Show categories", en, ar and ru) with a tooltip of the same words, rendered (WEB-T23, ACA-1322).
 * No network, no browser. Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROOT = resolve(WEB, "../../..");
const read = (...p) => readFileSync(resolve(WEB, ...p), "utf8");
const css = (name) => read("src", "styles", "land", name);
const { contrast, oklchToRgb } =
  await import("../../src/functions/marketing/brand-palette.function.ts");

/** The text of the first rule (or media block) whose header contains `needle`, braces balanced. */
function block(text, needle, from = 0) {
  const at = text.indexOf(needle, from);
  assert.ok(at >= 0, `not found: ${needle}`);
  const open = text.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(at, i + 1);
  }
  throw new Error(`unbalanced block at ${needle}`);
}

/* ------------------------------------------------------------------------------ 1. the touch rule */

describe("the 44 px touch rule (kit-rules.css)", () => {
  const kit = css("kit-rules.css");
  const media = block(kit, "@media (max-width: 767px), (pointer: coarse)");

  it("applies on a narrow screen AND on a coarse pointer, whatever the width", () => {
    assert.match(media, /^@media \(max-width: 767px\), \(pointer: coarse\)/);
  });

  it("gives every library control a 44 px height: buttons, tabs, segment and navbar items, close buttons", () => {
    const heights = block(media, ".button,");
    const selectors = heights.slice(0, heights.indexOf("{"));
    for (const s of [
      ".button",
      ".tabs__tab",
      ".segment__item",
      ".navbar__item",
      ".select__trigger",
      ".lk-pbar-mi",
      ".close-button",
      ".modal__close-trigger",
      ".drawer__close-trigger",
      ".alert-dialog__close-trigger",
    ])
      assert.ok(
        selectors.split(",").some((x) => x.trim() === s),
        `${s} is in the touch rule`,
      );
    assert.match(heights, /min-block-size:\s*44px/);
  });

  it("gives the icon-only button and every close button a 44 px width too", () => {
    const second = media.slice(media.indexOf(".button.button--icon-only"));
    const selectors = second.slice(0, second.indexOf("{"));
    for (const s of [
      ".button.button--icon-only",
      ".close-button",
      ".modal__close-trigger",
      ".drawer__close-trigger",
      ".alert-dialog__close-trigger",
    ])
      assert.ok(
        selectors.split(",").some((x) => x.trim() === s),
        `${s} has a 44 px width`,
      );
    assert.match(second, /min-inline-size:\s*44px/);
  });

  it("the hand-built controls keep their own 44 px floors (menu, announcement, share, theme switch)", () => {
    const menu = read("src", "components", "land", "shell", "mobile-menu.tsx");
    assert.equal((menu.match(/size-11 min-h-11 min-w-11/g) ?? []).length, 2, "open and close");
    assert.match(
      read("src", "components", "land", "shell", "announcement-bar-client.tsx"),
      /ld-annc-x max-md:size-11 max-md:min-h-11 max-md:min-w-11/,
    );
    const share = block(css("library.css"), ".rs-sbtn {");
    assert.match(share, /min-inline-size:\s*44px/);
    assert.match(share, /min-block-size:\s*44px/);
    assert.match(
      read("src", "components", "land", "sections", "library", "article-client.tsx"),
      /"rs-sbtn"/,
    );
  });

  it("L16: the header's and the footer's pickers are 32 px on a desktop pointer, like the small controls beside them", () => {
    const rule = block(css("kit-rules.css"), "@media (min-width: 768px) and (pointer: fine)");
    assert.match(rule, /\.ld-header-in \.select__trigger,\s*footer \.select__trigger/);
    assert.match(rule, /height:\s*32px/);
  });

  it("the footer pickers' trigger is a 44 px target on phones and the sheet's rows are too", () => {
    const picker = read("src", "components", "land", "util", "preferences", "picker.tsx");
    assert.match(picker, /<Select\.Trigger className="max-md:min-h-11"/);
    assert.match(picker, /className="min-h-11"/);
    assert.match(
      read("src", "components", "land", "sections", "pricing", "currency-picker.tsx"),
      /max-md:min-h-11/,
    );
  });
});

/* ---------------------------------------------------------------------------- 2. the progress line */

describe("the progress line of the carousel and the day rail", () => {
  const require = createRequire(import.meta.url);
  const out = ts.transpileModule(read("src", "components", "land", "util", "tab-progress.tsx"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function("exports", "require", "module", out)(mod.exports, (id) => require(id), mod);
  const { TabProgress, tabProgressState } = mod.exports;

  it("the state of each tab: shown ones full, the active one filling, the rest empty", () => {
    assert.deepEqual(
      [0, 1, 2, 3].map((i) => tabProgressState(i, 2)),
      ["done", "done", "active", "idle"],
    );
    assert.equal(tabProgressState(0, 0), "active");
  });

  it("renders a track in every state and a fill only for the active and the shown tabs", () => {
    const html = (state, run = true) =>
      renderToStaticMarkup(h(TabProgress, { state, run, holdMs: 5000, onDone: () => {} }));
    assert.match(html("idle"), /class="ld-tabprog" data-state="idle"/);
    assert.ok(!html("idle").includes("<i"), "an idle tab has no fill");
    assert.match(html("done"), /data-state="done"><i/);
    const active = html("active");
    assert.match(active, /data-state="active"><i data-run=""/);
    assert.match(active, /animation-duration:\s*5000ms/);
    assert.ok(!html("active", false).includes("data-run"), "held (run false): the fill stops");
    assert.match(active, /aria-hidden="true"/);
  });

  it("the end of the fill advances: onAnimationEnd is the active tab's onDone, and only that", () => {
    const src = read("src", "components", "land", "util", "tab-progress.tsx");
    assert.match(src, /onAnimationEnd=\{state === "active" \? onDone : undefined\}/);
  });

  it("the hero carousel and the day rail both render it, hold it by Pause, hover, focus and screen, and render none under reduced motion", () => {
    const hero = read("src", "components", "land", "sections", "ai", "hero-carousel.tsx");
    assert.match(hero, /<TabProgress/);
    assert.match(hero, /auto\.reduced \|\| count < 2 \? null/);
    assert.match(hero, /onDone=\{\(\) => show\(index \+ 1\)\}/);
    assert.match(hero, /const running = auto\.running && count > 1/);
    const auto = read("src", "components", "land", "sections", "ai", "autoplay.ts");
    assert.match(auto, /running: playing && !reduced && !focus && !hover && onScreen && visible/);
    const day = read("src", "components", "land", "sections", "home", "day-scene.tsx");
    assert.match(day, /<TabProgress/);
    // The rail loops only while it is automatic, motion is allowed and there is a step to lift.
    assert.match(day, /const looping = auto && !reduced && steps\.length > 1 && active >= 0;/);
    assert.match(day, /onDone=\{\(\) => setActive\(\(active \+ 1\) % steps\.length\)\}/);
    // It moves only while the kit's in-view rule says so (ACA-2385: on screen, tab visible, no
    // pointer or focus on it); `useDemoInView` keeps that rule, the rail only reads `running`.
    assert.match(day, /const demo = useDemoInView\(box\);/);
    assert.match(day, /const running = looping && moving;/);
    assert.match(day, /run=\{running\}/);
    const inView = read("src", "components", "land", "kit", "in-view.ts");
    assert.match(inView, /visibilitychange/);
    assert.match(inView, /document\.hidden/);
    // The hold is the standard's 5 to 7 s (ui.md 5g.11).
    const hold = (src) => Number(/const HOLD_MS = (\d+);/.exec(src)[1]);
    for (const ms of [hold(hero), hold(day)]) assert.ok(ms >= 5000 && ms <= 7000, `hold ${ms}`);
  });

  it("the stylesheet is imported and carries the track, the fill, the pause and the reduced-motion rule", () => {
    assert.match(read("src", "styles", "globals.css"), /@import "\.\/land\/tab-progress\.css";/);
    const tab = css("tab-progress.css");
    assert.match(tab, /\.ld-tabprog \{/);
    assert.match(tab, /animation: ld-tabprog-fill 6000ms linear both paused/);
    assert.match(tab, /\.ld-tabprog > i\[data-run\] \{\s*animation-play-state: running/);
    assert.match(tab, /@keyframes ld-tabprog-fill/);
    const reduced = block(tab, "@media (prefers-reduced-motion: reduce)");
    assert.match(reduced, /\.ld-tabprog \{\s*display: none/);
    // The carousel advances only through animationend, so the line is never hidden by a breakpoint.
    assert.ok(!/@media \(max-width[^)]*\)[^{]*\{[^}]*\.ld-tabprog[^}]*display:\s*none/.test(tab));
  });

  it("the pause control is a plain button (its name flips with its icon), not a pressed toggle (25)", () => {
    const hero = read("src", "components", "land", "sections", "ai", "hero-carousel.tsx");
    assert.ok(!/ToggleButton/.test(hero));
    assert.match(hero, /aria-label=\{auto\.playing \? pauseLabel : playLabel\}/);
  });
});

/* ------------------------------------------------------------------- 3. focus, header, theme switch */

describe("focus and lit states", () => {
  it("the focus ring is ink on the dark add-on lime scope (56, 57)", () => {
    const land = read("src", "styles", "land.css");
    const at = land.indexOf(':is(.dark, [data-theme="dark"])\n  :is(\n    .ao-hero.ao-sa-hero,');
    assert.ok(at >= 0, "the dark add-on lime scope list is in land.css");
    const scope = block(land, ":is(.dark", at);
    for (const s of [
      ".ao-hero.ao-sa-hero",
      ".ao-va-volt",
      ".ao-pw-volt",
      ".ao-em-volt",
      ".ao-ad-volt",
      ".ao-od-volt",
      ".ao-sh-volt",
      ".ao-ops-volt",
    ])
      assert.ok(scope.includes(s), `${s} is in the dark scope`);
    assert.match(scope, /--focus: var\(--ink\);/);
    // The same pin on the light lime band above it.
    assert.ok((land.match(/--focus: var\(--ink\);/g) ?? []).length >= 2);
  });

  it("every .ao-*-volt hero in the add-on styles is in that scope (a new one must be added)", () => {
    const land = read("src", "styles", "land.css");
    const scope = block(
      land,
      ":is(.dark",
      land.indexOf(':is(.dark, [data-theme="dark"])\n  :is(\n    .ao-hero.ao-sa-hero,'),
    );
    const names = new Set();
    for (const f of [
      "addons.css",
      "addons-showcase-studio.css",
      "addons-brand.css",
      "addons-sms-sender.css",
      "addons-developer-tools.css",
      "addons-email-sender.css",
      "addons-own-domain.css",
      "addons-white-label.css",
      "addons-whatsapp-number.css",
    ])
      for (const m of css(f).matchAll(/\.(ao-[a-z]+-volt)\b/g)) names.add(m[1]);
    for (const n of names) assert.ok(scope.includes(`.${n}`), `.${n} is missing from the scope`);
  });

  it("the header's current page and open menu are lit, and every item shows a focus ring (51, 52, 60, 61; ACA-2286)", () => {
    // One selected and hover look for every landing menu (src/styles/land/selection.css), on ui-console's
    // row tokens with local fallbacks: no green block, no start-edge bar unless --row-mark-width says so.
    assert.match(read("src", "styles", "globals.css"), /@import "\.\/land\/selection\.css";/);
    const sel = css("selection.css");
    const lit = block(sel, '.navbar__item[aria-expanded="true"],');
    for (const s of [
      '.navbar__item[aria-expanded="true"]',
      ".navbar__item",
      '[data-current="true"]',
    ])
      assert.ok(lit.includes(s), `${s} is lit`);
    assert.match(lit, /background-color:\s*var\(--ld-row-selected\)/);
    assert.match(lit, /font-weight:\s*600/);
    assert.match(lit, /inset 0 0 0 1px var\(--ld-row-ring\)/);
    assert.match(sel, /--ld-row-hover:\s*var\(--row-hover,/);
    assert.match(sel, /--ld-row-selected:\s*var\(--row-selected,/);
    assert.match(sel, /--ld-row-mark-x:\s*var\(--row-mark-width, 0px\)/);
    assert.doesNotMatch(sel, /accent-soft/);
    const ring = block(sel, ".navbar__item:focus-visible {");
    assert.match(
      read("src", "styles", "land", "selection.css"),
      /outline:\s*2px solid var\(--focus\)/,
    );
    assert.match(ring, /outline-offset:\s*2px/);
  });

  it("the theme switch shows its chosen option, is 44 px on phones, and has no fade on hover but a pressed step (54, 55)", () => {
    assert.match(read("src", "styles", "globals.css"), /@import "\.\/land\/theme-switch\.css";/);
    const sw = css("theme-switch.css");
    assert.match(
      sw,
      /\.ld-theme-switch \.segment__indicator \{\s*background-color: var\(--accent-soft\)/,
    );
    const chosen = block(sw, '.ld-theme-switch .segment__item[data-selected="true"]');
    assert.match(chosen, /font-weight:\s*600/);
    assert.match(chosen, /color:\s*var\(--accent-soft-foreground\)/);
    const phone = block(sw, "@media (max-width: 767px)");
    assert.match(phone, /\.ld-theme-switch \.segment__item \{\s*min-block-size: 44px/);
    // L14: one edge, drawn by the group; the chosen item has no shadow of its own.
    assert.match(sw, /\.segment__indicator,\s*\.tabs__indicator \{\s*box-shadow: none/);
    // 55: hover never fades the label (the library's opacity .7), and a press has its own step.
    const hover = block(
      sw,
      '.segment__item:not([data-selected="true"]):not([data-disabled="true"]):hover',
    );
    assert.match(hover, /opacity:\s*1/);
    assert.match(hover, /color:\s*var\(--foreground\)/);
    const pressed = block(sw, '[data-pressed="true"]');
    assert.match(pressed, /background-color:/);
    // The theme switch is a library Segment, not a hand-made control.
    assert.match(read("src", "components", "land", "shell", "theme-switch.tsx"), /Segment/);
  });

  it("a hand-built button has the library Button's corner, not the 6 px card corner (58)", () => {
    const clear = block(css("states-forms.css"), ".fs-clear {");
    assert.match(clear, /border-radius:\s*var\(--radius\);/);
    assert.doesNotMatch(clear, /border-radius:\s*(var\(--radius-lg\)|6px)/);
  });
});

/* ------------------------------------------------------------ 4. trays, pickers and the estimator */

describe("trays, pickers and the estimator", () => {
  it("a tray does not clip, and what fills it rounds its own corners; the hairline is an overlay (32, 62)", () => {
    const mod = css("modules.css");
    const tray = block(mod, ".mod-tray {");
    assert.ok(!/overflow:\s*hidden/.test(tray), "the tray does not clip (a shadow may leave it)");
    assert.match(tray, /--tray-r: var\(--radius-lg\)/);
    assert.match(
      mod,
      /\.mod-tray::after,\s*\.mod-split-s\.is-tray::after \{[^}]*pointer-events: none/,
    );
    assert.match(
      mod,
      /\.mod-tray :is\(img, picture, video\),\s*\.mod-split-s\.is-tray > :is\(img, picture, video\) \{\s*border-radius: var\(--tray-r\)/,
    );
    assert.match(
      mod,
      /:where\(\.mod-tray, \.mod-split-s\.is-tray\) > :where\(\*\) \{\s*border-radius: var\(--tray-r\)/,
    );
    assert.match(mod, /\[data-ld-frame\] > \.axl \{\s*border-radius: var\(--tray-r\)/);
  });

  it("pressing the chosen row in a picker sheet closes it (24, 40)", () => {
    const picker = read("src", "components", "land", "util", "preferences", "picker.tsx");
    assert.match(picker, /onPress=\{\(\) => \{\s*if \(o\.id === current\?\.id\) setOpen\(false\);/);
    const cur = read("src", "components", "land", "sections", "pricing", "currency-picker.tsx");
    assert.match(cur, /onPress=\{\(\) => \{\s*if \(c === currency\) setOpen\(false\);/);
  });

  it("the estimator prices a typed whole number as it is typed, and waits for anything else (16)", async () => {
    const { typedCount } =
      await import("../../src/components/land/sections/pricing/typed-count.ts");
    assert.equal(typedCount("12", 1, 50, 1), 12);
    assert.equal(typedCount(" 7 ", 1, 50, 1), 7);
    for (const bad of ["", "0", "51", "1.5", "-3", "1e2", "abc", "99999999999999999999"])
      assert.equal(typedCount(bad, 1, 50, 1), null, `"${bad}" waits for the commit`);
    assert.equal(typedCount("15", 5, 50, 5), 15);
    assert.equal(typedCount("16", 5, 50, 5), null, "off the step waits");
    const controls = read("src", "components", "land", "sections", "pricing", "controls.tsx");
    assert.match(
      controls,
      /onInput=\{\(e\) => \{\s*const n = typedCount\(e\.currentTarget\.value, min, max, step\);/,
    );
  });
});

/* -------------------------------------------------------------------- 5. wiring and the audit text */

describe("wiring and the audit", () => {
  const pkg = JSON.parse(readFileSync(resolve(WEB, "package.json"), "utf8"));
  const test = String(pkg.scripts.test);
  const wired = (name) =>
    new RegExp(`(?:^|\\s)scripts/__tests__/${name.replace(".", "\\.")}(?=\\s|$)`).test(test);

  it("the guard tests and this file run in the test script, and the wiring guard is wired (19, 38)", () => {
    for (const n of [
      "analytics-rules.test.mjs",
      "consent-banner.test.mjs",
      "referrer-policy.test.mjs",
      "landing-ui-pins.test.mjs",
      "test-wiring.test.mjs",
    ])
      assert.ok(wired(n), `${n} is in the test script`);
  });

  it("the audit marks F3 mitigated, not closed, and names the residual risk (20, 21)", () => {
    const doc = readFileSync(
      resolve(
        ROOT,
        "apps/academorix/docs/src/internal/security/landing-analytics-audit-2026-11-17.md",
      ),
      "utf8",
    );
    const f3 = doc.split("\n").find((l) => l.startsWith("| F3 |"));
    assert.ok(f3, "the F3 row exists");
    assert.match(f3, /Mitigated, not closed/);
    assert.match(f3, /Residual risk, in four parts/);
    assert.match(f3, /client navigation/);
    assert.match(f3, /router push/);
    assert.match(f3, /withdrawal/);
    assert.match(f3, /PostHog/);
    assert.match(f3, /Y9/);
    assert.match(f3, /F31/);
    assert.ok(!/26 checks/.test(doc), "the old check count is gone");
    // The audit states the number of it() calls; it must be the real one.
    const its = (read("scripts", "__tests__", "analytics-rules.test.mjs").match(/^\s+it\(/gm) ?? [])
      .length;
    assert.match(doc, new RegExp(`\\(${its} \`it\\(\\)\` checks at the time of writing`));
  });
});

/* ------------------------------------------- 6. library fields, no overrides, both themes (WEB-B20) */

/**
 * Every rule of a stylesheet as { selector, parents, body }: comments blanked, nested blocks (a
 * `@layer`, an `@media`, a nested rule) read as their own rules, `body` only the rule's own
 * declarations.
 */
function cssRules(text) {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  const out = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "{") {
      stack.push({ selector: src.slice(start, i).trim(), body: "" });
      start = i + 1;
    } else if (c === "}") {
      const top = stack.pop();
      if (top) {
        top.body += src.slice(start, i);
        out.push({ ...top, parents: stack.map((s) => s.selector) });
      }
      start = i + 1;
    } else if (c === ";") {
      if (stack.length) stack[stack.length - 1].body += src.slice(start, i + 1);
      start = i + 1;
    }
  }
  return out;
}

/** The landing's own stylesheets: land.css, globals.css and every styles/land/*.css. */
const LAND_SHEETS = [
  "land.css",
  "globals.css",
  ...readdirSync(resolve(WEB, "src", "styles", "land"))
    .filter((f) => f.endsWith(".css"))
    .sort()
    .map((f) => `land/${f}`),
];

/** A part the library draws for a field: its class (any variant) or the bare input / textarea. */
const FIELD_PART =
  /(?:^|[\s>+~(,])(?:\.(?:input|textarea|text-field|input-group|search-field|select__trigger|number-field)(?:__[a-z-]+|--[a-z-]+)?(?![\w-])|(?:input|textarea)(?![\w-]))/;
/** What makes a field's look: its fill, edge, ring, ink, corner, or one of the library's field tokens. */
const LOOK =
  /^(?:background(?:-color)?|border(?:-(?!collapse|spacing)[a-z-]+)?|box-shadow|color|outline(?:-[a-z-]+)?|--(?:input|textarea|field|search-field|select-trigger|number-field)[a-z-]*)\s*:/;
/** Pictures of the product (live shots) draw their own fake fields: they are not library fields. */
const PICTURE = /\.axl\b/;

/** The landing rules that set a look on a library field part, as "file :: selector :: props". */
function fieldOverrides() {
  const found = [];
  for (const f of LAND_SHEETS) {
    for (const r of cssRules(read("src", "styles", f))) {
      if (r.selector.startsWith("@")) continue;
      const hit = r.selector
        .split(",")
        .map((s) => s.trim())
        .filter((s) => FIELD_PART.test(s) && !PICTURE.test(s));
      if (!hit.length) continue;
      const props = r.body
        .split(";")
        .map((d) => d.trim())
        .filter((d) => LOOK.test(d))
        .map((d) => d.slice(0, d.indexOf(":")).trim());
      if (props.length) found.push(`${f} :: ${hit.join(", ")} :: ${props.join(" ")}`);
    }
  }
  return found;
}

/**
 * Overrides other areas still hold, each with the fix that removes it. This list only shrinks: a
 * new override fails the test, and a fixed one must leave the list.
 *   - company.css: the contact message maps `.textarea--secondary` to the field well because the
 *     theming C4 rule (controls-rows.css) maps only `.input--secondary` and the Select trigger; once
 *     C4 maps the TextArea too, the company rule goes.
 */
const PENDING_CSS = [
  "land/company.css :: .co-form .textarea--secondary :: --textarea-bg --textarea-bg-hover --textarea-bg-focus",
];

/** Every .tsx under components/land. */
function landSources(dir = resolve(WEB, "src", "components", "land")) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = resolve(dir, e.name);
    if (e.isDirectory()) out.push(...landSources(p));
    else if (e.name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

/** The opening tags of `<Name ...>` in a source, read past a `>` inside `{...}`, a string or a template. */
function openTags(src, name) {
  const tags = [];
  const re = new RegExp(`<${name.replace(".", "\\.")}(?=[\\s/>])`, "g");
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + name.length + 1;
    let depth = 0;
    let quote = "";
    for (; i < src.length; i++) {
      const c = src[i];
      if (quote) {
        if (c === "\\") i++;
        else if (c === quote) quote = "";
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    tags.push(src.slice(m.index, i + 1));
  }
  return tags;
}

const FIELD_TAGS = [
  "TextField",
  "Input",
  "TextArea",
  "InputGroup",
  "InputGroup.Input",
  "SearchField",
  "SearchField.Group",
  "SearchField.Input",
  "Select",
  "Select.Trigger",
  "NumberField",
  "NumberField.Group",
  "NumberField.Input",
];

/**
 * The class words a field part may carry: where it sits and how big it is (layout, width, the one
 * control height, the 16 px text that stops a phone zooming), never a fill, edge, ring, corner or ink.
 */
const LAYOUT_WORD =
  /^(?:(?:sm|md|lg|max-md|max-sm):)?(?:flex|flex-col|flex-1|flex-wrap|grid|min-w-0|w-full|w-auto|w-\d+|shrink-0|grow|col-span-full|relative|gap-[\d.]+|h-\d+|min-h-\d+|text-(?:base|sm|center))$/;
/** Own classes on a field part whose rules are layout only (checked below). */
const LAYOUT_CLASS = ["rs-find", "rs-field"];
/**
 * Own classes on a field part that still restyle it, with the fix that removes each (shrinks only):
 *   - ld-cert-input (flows/certificate-form.tsx, src/styles/land/certificate-check.css): re-states the
 *     fill (--surface), the corner (--radius) and a focus outline the library field already draws;
 *     the certificate area drops the class and keeps only its 48 px height and tabular figures.
 */
const PENDING_CLASS = ["ld-cert-input"];

/** The class words a tag's className gives, with a same-file `const fieldCls = "..."` resolved. */
function classWords(tag, src) {
  const attr = /className=(\{(?:[^{}]|\{[^{}]*\})*\}|"[^"]*")/.exec(tag)?.[1];
  if (!attr) return [];
  let text = attr;
  for (const [, name, value] of src.matchAll(/const (\w+Cls) = "([^"]*)";/g))
    text = text.replaceAll(name, ` "${value}" `);
  const words = [];
  for (const [, lit] of text.matchAll(/"([^"]*)"|`([^`]*)`/g)) if (lit) words.push(lit);
  for (const [, tpl] of text.matchAll(/`([^`]*)`/g))
    words.push(tpl.replace(/\$\{[^}]*\}/g, (m) => /"([^"]*)"/.exec(m)?.[1] ?? " "));
  return [...new Set(words.join(" ").split(/\s+/).filter(Boolean))];
}

/** The landing's field tokens as the cascade sets them in one theme (unlayered root rules, in order). */
const THEME_SHEETS = [
  resolve(ROOT, "packages/academorix/brand/assets/css/tokens.css"),
  resolve(ROOT, "packages/figentra/theming/assets/css/theme.css"),
  resolve(ROOT, "packages/figentra/theming/assets/css/roles.css"),
  resolve(WEB, "src", "styles", "land.css"),
];
function themeTokens(darkSelector) {
  const vars = {};
  for (const f of THEME_SHEETS) {
    for (const r of cssRules(readFileSync(f, "utf8"))) {
      if (r.parents.length || r.selector.startsWith("@")) continue;
      const sels = r.selector.split(",").map((s) => s.trim());
      const light = [":root", ".light", '[data-theme="light"]'];
      const applies = darkSelector
        ? sels.includes(":root") || sels.includes(darkSelector)
        : sels.some((s) => light.includes(s));
      if (!applies) continue;
      for (const [, k, v] of r.body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g))
        vars[k] = v.replace(/\s+/g, " ").trim();
    }
  }
  const get = (name, seen = new Set()) => {
    assert.ok(!seen.has(name), `${name} refers to itself`);
    seen.add(name);
    const v = vars[name];
    const ref = v && /^var\((--[\w-]+)(?:,\s*(.+))?\)$/.exec(v);
    return ref ? (get(ref[1], seen) ?? ref[2]) : v;
  };
  return get;
}

describe("library fields with no overrides, proven in both themes (WEB-B20, C-list 22)", () => {
  it("the rule reader sees nested rules and only a rule's own declarations", () => {
    const rules = cssRules(
      "@layer c { .a { color: red; .b { color: blue; } } } /* .c { x: y; } */",
    );
    assert.deepEqual(
      rules.map((r) => [r.selector, r.body.trim(), r.parents.length]),
      [
        [".b", "color: blue;", 2],
        [".a", "color: red;", 1],
        ["@layer c", "", 0],
      ],
    );
    assert.ok(FIELD_PART.test(".co-form .textarea--secondary"));
    assert.ok(FIELD_PART.test(".x :where(input:not([type='radio']))"));
    assert.ok(FIELD_PART.test(".search-field__group"));
    assert.ok(!FIELD_PART.test(".ld-input-ish"), "a word that starts like a part is not one");
    assert.ok(!FIELD_PART.test(".inputs"));
    assert.ok(LOOK.test("--input-bg: red") && LOOK.test("border-color: red"));
    assert.ok(!LOOK.test("min-height: 48px") && !LOOK.test("border-collapse: collapse"));
  });

  it("no landing stylesheet sets a fill, edge, ring, ink or field token on a library field part", () => {
    const found = fieldOverrides();
    const extra = found.filter((f) => !PENDING_CSS.includes(f));
    assert.deepEqual(extra, [], "a landing rule restyles a library field; use the theme's field");
    for (const p of PENDING_CSS)
      assert.ok(found.includes(p), `fixed: remove "${p}" from PENDING_CSS`);
  });

  it("a field part in a landing component carries layout classes only, never a look", () => {
    const own = new Map();
    for (const file of landSources()) {
      const src = readFileSync(file, "utf8");
      if (!/from "@heroui(?:-pro)?\/react"/.test(src)) continue;
      for (const name of FIELD_TAGS)
        for (const tag of openTags(src, name)) {
          assert.doesNotMatch(tag, /\bstyle=\{/, `${file}: an inline style on <${name}>`);
          for (const w of classWords(tag, src)) {
            if (LAYOUT_WORD.test(w)) continue;
            assert.ok(
              LAYOUT_CLASS.includes(w) || PENDING_CLASS.includes(w),
              `${file}: <${name}> wears "${w}" (layout words only: ${LAYOUT_WORD})`,
            );
            own.set(w, file);
          }
        }
    }
    for (const c of [...LAYOUT_CLASS, ...PENDING_CLASS])
      assert.ok(own.has(c), `no field wears "${c}" any more: remove it from the list`);
  });

  it("the own classes a field wears set layout only: no fill, edge, ring or ink", () => {
    const re = new RegExp(`\\.(?:${LAYOUT_CLASS.join("|")})(?![\\w-])`);
    let seen = 0;
    for (const f of LAND_SHEETS)
      for (const r of cssRules(read("src", "styles", f))) {
        if (!re.test(r.selector)) continue;
        seen++;
        const look = r.body
          .split(";")
          .map((d) => d.trim())
          .filter((d) => LOOK.test(d));
        assert.deepEqual(look, [], `${f}: ${r.selector}`);
      }
    assert.ok(seen >= LAYOUT_CLASS.length, "the layout classes have their rules");
  });

  describe("the field's tokens read in light and in dark, on the field and on the page", () => {
    const themes = {
      light: themeTokens(null),
      "dark (.dark)": themeTokens(".dark"),
      'dark ([data-theme="dark"])': themeTokens('[data-theme="dark"]'),
    };
    const rgb = (theme, name) => {
      const v = themes[theme](name);
      assert.ok(v, `${theme}: ${name} has a value`);
      return oklchToRgb(v);
    };

    it("both dark selectors give the same field, and the field flips with the theme", () => {
      for (const n of [
        "--field-background",
        "--field-foreground",
        "--field-placeholder",
        "--field-border",
      ])
        assert.deepEqual(
          rgb("dark (.dark)", n),
          rgb('dark ([data-theme="dark"])', n),
          `${n}: .dark and [data-theme="dark"] agree`,
        );
      assert.notDeepEqual(
        rgb("light", "--field-background"),
        rgb("dark (.dark)", "--field-background"),
      );
      assert.notDeepEqual(
        rgb("light", "--field-foreground"),
        rgb("dark (.dark)", "--field-foreground"),
      );
    });

    for (const theme of Object.keys(themes))
      it(`${theme}: typed text and the hint 4.5:1; the edge, the invalid edge and the focus ring 3:1`, () => {
        for (const ground of ["--field-background", "--background"]) {
          const bg = rgb(theme, ground);
          const at = (n, min) => {
            const r = contrast(rgb(theme, n), bg);
            assert.ok(r >= min, `${theme}: ${n} on ${ground} is ${r.toFixed(2)}:1, under ${min}:1`);
          };
          at("--field-foreground", 4.5);
          at("--field-placeholder", 4.5);
          at("--field-border", 3);
          at("--danger", 3);
          at("--focus", 3);
        }
      });
  });
});

describe("the founding picker's icon-only search clear button has a localised name (WEB-T23, ACA-1322)", () => {
  const src = read("src", "components", "land", "sections", "founding", "picker.tsx");

  it("every clear button carries the dictionary's name, none falls back to the library's English one", () => {
    const all = src.match(/<SearchField\.ClearButton\b[^>]*\/>/g) ?? [];
    assert.ok(all.length >= 2, "the sheet and the popover each have a clear button");
    for (const b of all) assert.match(b, /aria-label=\{clearSearchLabel\}/, b);
  });

  it("the application form passes the founding form's clearSearch word", () => {
    const form = read("src", "components", "land", "sections", "founding", "apply-form.tsx");
    assert.match(form, /clearSearchLabel=\{form\.clearSearch\}/);
  });

  it("the word is in the English content and translated in Arabic and Russian", () => {
    assert.match(
      read("src", "constants", "marketing", "content", "docs", "land", "founding.constant.ts"),
      /clearSearch: "Clear search"/,
    );
    for (const lang of ["ar", "ru"]) {
      const dir = resolve(WEB, "src", "constants", "marketing", "content", lang, "land");
      const found = readdirSync(dir).some((f) =>
        /"Clear search":\s*"[^"]+"/.test(readFileSync(resolve(dir, f), "utf8")),
      );
      assert.ok(found, `${lang}: "Clear search" has a translation`);
    }
  });
});

/** The picker's own imports, loaded up front (its source is transpiled and run below). */
const categoryPickerImports = {
  "./category-match":
    await import("../../src/components/land/sections/integrations/category-match.ts"),
  "@heroui/react": await import("@heroui/react"),
  "react-aria-components": await import("react-aria-components"),
};

describe("the integrations category picker's icon-only open button has a localised name (WEB-T23, ACA-1322)", () => {
  const require = createRequire(import.meta.url);
  const dir = ["src", "components", "land", "sections", "integrations"];
  const src = read(...dir, "category-picker.tsx");
  const out = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const local = categoryPickerImports;
  const mod = { exports: {} };
  new Function("exports", "require", "module", out)(
    mod.exports,
    (id) => local[id] ?? require(id),
    mod,
  );
  const { CategoryPicker } = mod.exports;
  const OPTIONS = [
    { id: "all", label: "All categories" },
    { id: "payments", label: "Payments" },
  ];
  const html = (triggerLabel) =>
    renderToStaticMarkup(
      h(CategoryPicker, {
        label: "Category",
        options: OPTIONS,
        value: "all",
        onChange: () => {},
        emptyLabel: "No integration matches",
        triggerLabel,
      }),
    );
  const triggerTag = (markup) => {
    const m = markup.match(/<button\b[^>]*data-slot="combo-box-trigger"[^>]*>/);
    assert.ok(m, "the picker renders its open button");
    return m[0];
  };
  const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

  it("the open button is named exactly by the copy's words, through a hidden span, in each language", () => {
    for (const word of ["Show categories", "اعرض الفئات", "Показать категории"]) {
      const markup = html(word);
      const tag = triggerTag(markup);
      assert.equal(attr(tag, "aria-label"), word);
      const by = attr(tag, "aria-labelledby");
      assert.ok(by, "the button names itself by an id");
      assert.ok(!by.includes(" "), "only the span names it: the field's label is not appended");
      const span = markup.match(new RegExp(`<span hidden="" id="${by}">([^<]*)</span>`));
      assert.ok(span, "the span the button points at is in the markup");
      assert.equal(span[1], word);
      assert.ok(!markup.includes("Show suggestions"), "never the library's English name");
    }
  });

  it("the field and the button stay one input group (the tooltip wraps the button only)", () => {
    const markup = html("Show categories");
    const group = markup.indexOf('data-slot="combo-box-input-group"');
    assert.ok(group >= 0);
    assert.ok(markup.indexOf("<input", group) > group, "the text field is inside the group");
    assert.ok(markup.indexOf('data-slot="combo-box-trigger"', group) > group, "so is the button");
  });

  it("the source pairs the name with a tooltip of the same words", () => {
    assert.match(
      src,
      /<Tooltip delay=\{400\}>\s*<ComboBox\.Trigger aria-label=\{triggerLabel\} aria-labelledby=\{triggerNameId\} \/>\s*<Tooltip\.Content>\{triggerLabel\}<\/Tooltip\.Content>\s*<\/Tooltip>/,
    );
  });

  it("copy without the word (an older dataset) keeps the library's own name and adds no tooltip or span", () => {
    const markup = html("");
    const tag = triggerTag(markup);
    assert.ok(!markup.includes("<span hidden"), "no empty naming span");
    assert.ok(attr(tag, "aria-label"), "the library still names the button");
  });

  it("the directory passes the directory copy's word", () => {
    assert.match(read(...dir, "directory-filter.tsx"), /triggerLabel=\{section\.categoryTrigger\}/);
  });

  it("the word is in the English content, the schema, the Studio and Sanity types, and translated in ar and ru", () => {
    // The English pages now show the store's apps (`integrationsApps`); the directory section is
    // still renderable, so every page that uses it must carry the word.
    const docsDir = resolve(WEB, "src", "constants", "marketing", "content", "docs");
    for (const f of readdirSync(docsDir, { recursive: true })) {
      if (!String(f).endsWith(".ts")) continue;
      const en = readFileSync(resolve(docsDir, String(f)), "utf8");
      if (!/_type: "integrationsDirectory"/.test(en)) continue;
      assert.match(en, /categoryTrigger: "Show categories"/, `${f} uses the directory`);
    }
    assert.match(
      read(
        "src",
        "constants",
        "marketing",
        "content",
        "schema",
        "land",
        "integrations.constant.ts",
      ),
      /categoryTrigger: string;/,
    );
    assert.match(
      read("src", "types", "sanity", "sanity.types.type.ts"),
      /categoryLabel: string;\n  categoryTrigger: string;/,
    );
    assert.match(
      readFileSync(
        resolve(
          ROOT,
          "apps",
          "academorix",
          "cms",
          "src",
          "constants",
          "schema-types",
          "sections",
          "land",
          "integrations.constant.ts",
        ),
        "utf8",
      ),
      /str\("categoryTrigger", \{\s*required: true/,
    );
    for (const lang of ["ar", "ru"]) {
      const text = read(
        "src",
        "constants",
        "marketing",
        "content",
        lang,
        "land",
        "integrations.constant.ts",
      );
      assert.match(
        text,
        /"Show categories":\s*"[^"]+"/,
        `${lang}: "Show categories" has a translation`,
      );
    }
  });
});
