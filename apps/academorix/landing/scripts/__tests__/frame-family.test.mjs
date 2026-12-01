/**
 * The mockup system's frame family (owner, 28 Nov, all boards approved; ACA-2527; apps/academorix/help/src/internal/standards/ui.md
 * "Surfaces" item 5, "Frames", "Overlays", "Feedback"). Five members and no other path for a product
 * picture: the browser / desktop window, the phone frame, the in-frame drawer, the floating card or toast,
 * and the table panel. Each rule below fails here, not in a person's eye, when a later edit undoes it:
 *
 *   1. a product frame (browser, window, email) draws ONE ring and NO shadow; no tray band, no inner bezel,
 *      no panel around screens, no frame inside a frame (A1, A2);
 *   2. no grey slab: the bleeding band is retired, in the CSS and in the three section templates (A2);
 *   3. the phone frame keeps its two-layer hardware shadow and a whole 390 x 844 screen, sized 260 to 360
 *      px; its hardware never mirrors, its status line follows the page (A5);
 *   4. the floating tier is the only one with a shadow, and it is the one `--overlay-shadow`;
 *   5. a frame stands on its column's start edge and a tray is the figure's whole width (A3);
 *   6. the story panel is one surface: the case's surface, one hairline, nothing with an edge inside (A4);
 *   7. the drawer renders inside its picture and stays there: the box clips while it is open, the drawer
 *      is min(88 %, 340 px) at the inline end, its header, body, footer and 36 px close (46 px target),
 *      over the one scrim, which is solid under reduced transparency (B);
 *   8. the toast follows the Feedback recipe and the table panel is a real table on one surface.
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

import {
  FRAME_WORDS_EN,
  frameWords,
} from "../../src/functions/marketing/live-frame-words.function.ts";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(resolve(WEB, ...p), "utf8");
const require = createRequire(import.meta.url);

const uncomment = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
/** Every innermost rule of a stylesheet: its selector list and its declarations. */
function rules(css) {
  const out = [];
  for (const m of uncomment(css).matchAll(/([^{}]+)\{([^{}]*)\}/g))
    out.push({ selector: m[1].trim().replace(/\s+/g, " "), body: m[2] });
  return out;
}
/** The value of `prop` in a rule body, or null. */
function decl(body, prop) {
  const m = body.match(new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+)`));
  return m ? m[1].trim() : null;
}
/** The rules whose selector list holds exactly `sel` (one of its comma-separated selectors). */
const exact = (all, sel) => all.filter((r) => layers(r.selector).some((s) => s === sel));
/** Split a box-shadow on its top-level commas. */
function layers(value) {
  const out = [];
  let depth = 0;
  let cur = "";
  for (const ch of value) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
/** A shadow layer that casts (a blur above 0): the third length of the layer. */
function casts(layer) {
  if (layer.startsWith("var(") || layer === "none") return false;
  const lengths =
    layer.replace(/\b(inset)\b/, "").match(/-?\d*\.?\d+(?:px|cqw|rem)?(?=\s|$)/g) ?? [];
  return lengths.length >= 3 && Number.parseFloat(lengths[2]) > 0;
}

const LAND = read("src", "styles", "land.css");
const MODULES = read("src", "styles", "land", "modules.css");
const EDGE = read("src", "styles", "land", "frame-edge.css");
const CONTENT = read("src", "styles", "land", "frame-content.css");
const ENTER = read("src", "styles", "land", "enter.css");
const LIVE = read("src", "styles", "land", "live-frame.css");
const ALL_LAND = [
  LAND,
  ...readdirSync(resolve(WEB, "src", "styles", "land"))
    .filter((n) => n.endsWith(".css") && !n.startsWith("live-shots"))
    .map((n) => read("src", "styles", "land", n)),
].join("\n");
const ALL_RULES = rules(ALL_LAND);

/** Transpile a kit file to CommonJS and load it, with `stubs` for its relative imports. */
function load(file, stubs) {
  const out = ts.transpileModule(read(file), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  const req = (id) => (id in stubs ? stubs[id] : require(id));
  new Function("exports", "require", "module", out)(mod.exports, req, mod);
  return mod.exports;
}

/* ------------------------------------------------------------- 1. one ring, no shadow, no bezel */

describe("a product frame is one ring and no shadow (A1, A2; ui.md Surfaces item 5)", () => {
  it("the browser and window frame draw the ring only", () => {
    const [frame] = exact(rules(LAND), ".ld-browser");
    assert.ok(frame, "the .ld-browser rule");
    assert.equal(decl(frame.body, "box-shadow"), "var(--fr-ring)");
    assert.match(decl(frame.body, "--fr-ring"), /^0 0 0 1px /);
    assert.ok(!ALL_LAND.includes("--fr-shadow"), "the stacked frame shadow is gone");
  });

  it("no rule of a browser frame, an email or a card-row anchor casts a shadow", () => {
    const frameRules = ALL_RULES.filter((r) =>
      /\.ld-browser|\.ld-email(?![-\w])|\.fr-(?:tray|browser|window)(?![-\w])|\.(?:sx|dr)-win|\.lk-anchor-(?:body|end|start)/.test(
        r.selector,
      ),
    );
    assert.ok(frameRules.length >= 5, `found ${frameRules.length} frame rules`);
    for (const r of frameRules) {
      const shadow = decl(r.body, "box-shadow");
      if (!shadow) continue;
      for (const layer of layers(shadow))
        assert.ok(!casts(layer), `${r.selector} casts a shadow: ${layer}`);
      assert.ok(!/var\(--(?:overlay|surface)-shadow\)/.test(shadow), `${r.selector}: ${shadow}`);
    }
  });

  it("the tray draws no band and no second ring: no inner bezel", () => {
    assert.ok(!/\.fr-tray\s*\{/.test(uncomment(ALL_LAND)), "no rule draws the tray band");
    assert.ok(!ALL_LAND.includes(".ld-shot:has(.fr-tray)"), "no padding for a tray band");
    assert.ok(!/0 0 0 10px var\(--ld-frame-ground\)/.test(uncomment(ALL_LAND)), "no 10px band");
  });

  it("a tray never draws its hairline around a frame or a device; frame-edge.css is the one path", () => {
    const none = rules(EDGE).find(
      (r) => r.selector.endsWith("::after") && r.selector.includes(":has("),
    );
    assert.ok(none, "the tray's no-edge rule");
    assert.equal(decl(none.body, "content"), "none");
    for (const part of ["[data-ld-frame]", ".ld-browser", ".ld-phoneframe"])
      assert.ok(none.selector.includes(part), `the tray draws nothing around ${part}`);
    assert.match(none.selector, /\.mod-tray/);
    assert.match(none.selector, /\.mod-split-s\.is-tray/);
  });

  it("no panel around screens: `.mod-figs.is-panel` is gone from the styles and the template", () => {
    assert.ok(!ALL_LAND.includes("is-panel"), "no is-panel rule");
    assert.ok(
      !read("src", "components", "land", "sections", "modules", "body.tsx").includes('"is-panel"'),
    );
  });

  it("the captured root keeps no card of its own: clipped at its box, edgeless in a tray", () => {
    assert.match(
      EDGE,
      /\[data-ld-frame\]:not\(\[data-reach\]\) > \.axl > :not\(\[style\^="display:contents"\], svg\)/,
    );
    assert.match(uncomment(EDGE), /clip-path: border-box;/);
    assert.match(uncomment(EDGE), /box-shadow: none !important;/);
  });
});

/* -------------------------------------------------------------------------- 2. no grey slab */

describe("no grey slab behind a mockup (A2)", () => {
  it("the bleeding band is retired in every stylesheet", () => {
    assert.ok(!/\.mod-split-s\.is-bleed/.test(ALL_LAND), "no .mod-split-s.is-bleed rule");
  });

  it("the three templates draw a bleed scene as plain, with no bleed class on the section", () => {
    for (const f of [
      "src/components/land/sections/modules/body.tsx",
      "src/components/land/sections/tours-grow/split.tsx",
      "src/components/land/sections/tours-run/run.tsx",
    ]) {
      const src = read(f);
      assert.ok(!src.includes('"is-bleed"'), `${f} still draws is-bleed`);
      assert.ok(!src.includes('is-bleed"'), `${f} still draws is-bleed`);
      assert.match(src, /is-plain/, `${f} maps the bleed scene to plain`);
    }
  });
});

/* ------------------------------------------------------------------------ 3. the phone frame */

describe("the standard phone frame (A5; ui.md Frames polish)", () => {
  const all = rules(LAND);
  it("keeps the soft two-layer hardware shadow, stronger in dark with the lighter bezel", () => {
    const [light] = exact(all, ".ld-phonebody");
    const [dark] = exact(all, ".dark .ld-phonebody");
    assert.ok(light && dark);
    const l = layers(decl(light.body, "box-shadow"));
    const d = layers(decl(dark.body, "box-shadow"));
    assert.deepEqual(l.filter(casts), [
      "0 1px 2px oklch(0 0 0 / 0.18)",
      "0 24px 48px -16px oklch(0 0 0 / 0.38)",
    ]);
    assert.deepEqual(d.filter(casts), [
      "0 1px 2px oklch(0 0 0 / 0.3)",
      "0 24px 48px -16px oklch(0 0 0 / 0.6)",
    ]);
    assert.match(d[0], /#a9a9a4 80%/);
    assert.match(d[1], /#242425/);
  });

  it("shows a whole 390 x 844 screen (the tablet keeps its own)", () => {
    const [screen] = exact(all, ".ld-phoneframe:not(.tablet) .ld-phonescreen");
    assert.ok(screen, "the screen's aspect rule");
    assert.equal(decl(screen.body, "aspect-ratio"), "390 / 844");
  });

  const frames = load("src/components/land/kit/frames.tsx", {
    "./example-picture": {
      PictureClose: ({ className }) => h("button", { className, type: "button" }, "Esc"),
    },
  });

  it("is 260 to 360 px wide when sized, and takes its box's width when not", () => {
    const html = (width) =>
      renderToStaticMarkup(h(frames.PhoneFrame, { width }, h("p", null, "x")));
    assert.match(html(200), /inline-size:min\(100%, 260px\)/);
    assert.match(html(280), /inline-size:min\(100%, 280px\)/);
    assert.match(html(500), /inline-size:min\(100%, 360px\)/);
    assert.ok(!/inline-size/.test(html(undefined)));
    assert.deepEqual(frames.PHONE_WIDTH, { min: 260, max: 360 });
  });

  it("the hardware never mirrors; the status line is the screen's and follows the page", () => {
    const phone = renderToStaticMarkup(h(frames.PhoneFrame, null, h("p", null, "x")));
    assert.match(phone, /class="ld-status"/);
    assert.ok(
      !/class="ld-status"[^>]*dir=/.test(phone) && !/dir="ltr"[^>]*class="ld-status"/.test(phone),
    );
    const browser = renderToStaticMarkup(
      h(frames.BrowserFrame, { url: "elite.academorix.com" }, h("p", null, "x")),
    );
    assert.match(browser, /class="ld-bbar" dir="ltr"/);
    // the side buttons are physical on purpose
    assert.match(uncomment(LAND), /\.ld-phonebody::before \{[^}]*left: -0\.7cqw/);
  });
});

/* ---------------------------------------------------------------------- 4. the floating tier */

describe("the floating tier carries the one shadow", () => {
  it("a lifted card: one 1px edge and --overlay-shadow, nothing else that casts", () => {
    const lifts = exact(ALL_RULES, ".lk-lift").filter((r) => decl(r.body, "box-shadow"));
    assert.ok(lifts.length >= 2, "the lift's rules in land.css and kit-rules.css");
    for (const r of lifts) {
      const l = layers(decl(r.body, "box-shadow"));
      assert.equal(l.filter(casts).length, 0, l.join(" | "));
      assert.ok(l.includes("var(--overlay-shadow)"), l.join(" | "));
    }
  });

  it("the drawer and the toast float with --overlay-shadow", () => {
    const [drawer] = exact(rules(LIVE), ".ld-ex-drawer");
    assert.equal(decl(drawer.body, "box-shadow"), "var(--overlay-shadow)");
    const [toast] = exact(rules(LAND), ".lk-toast");
    assert.equal(decl(toast.body, "box-shadow"), "var(--overlay-shadow)");
    assert.equal(decl(toast.body, "border"), "1px solid var(--fb-edge)");
    // Logical sides, so the toast mirrors in RTL: 12 above and below, 14 at the start, 12 at the end.
    assert.equal(decl(toast.body, "padding"), null);
    assert.equal(decl(toast.body, "padding-block"), "12px");
    assert.equal(decl(toast.body, "padding-inline"), "14px 12px");
  });
});

/* -------------------------------------------------------------------- 5. on the column's edge */

describe("a frame is its column's width, on its start edge (A3)", () => {
  it("the tray is the figure's whole width", () => {
    const [tray] = exact(rules(MODULES), ".mod-tray");
    assert.equal(decl(tray.body, "inline-size"), "100%");
  });

  it("in a figure, a split's scene and a story panel the frame starts on the column's edge", () => {
    const [edge] = exact(
      rules(CONTENT),
      ":is(.mod-figure, .mod-split-s, .mod-case-s) [data-ld-frame]",
    );
    assert.ok(edge, "the start-edge rule");
    assert.equal(decl(edge.body, "margin-inline"), "0 auto");
  });
});

/* ---------------------------------------------------------------------- 6. the story panel */

describe("the story panel is one surface (A4)", () => {
  it("the case's surface with one hairline at its start, at its top when stacked", () => {
    const panel = exact(rules(MODULES), ".mod-case-s");
    const main = panel.find((r) => decl(r.body, "background"));
    assert.equal(decl(main.body, "background"), "var(--surface)");
    assert.equal(decl(main.body, "border-inline-start"), "1px solid var(--separator)");
    const stacked = panel.find((r) => decl(r.body, "border-block-start"));
    assert.equal(decl(stacked.body, "border-block-start"), "1px solid var(--separator)");
    assert.equal(decl(stacked.body, "border-inline-start"), "0");
    assert.ok(!/--mark\) 12%, var\(--surface\)/.test(MODULES), "no tinted strip");
  });

  it("no card inside a card, and a crop fades into the panel's own surface, never a grey strip", () => {
    assert.match(uncomment(EDGE), /\.mod-case-s \[data-ld-frame\] > \.axl/);
    const [fade] = exact(rules(ENTER), ".mod-case-s [data-ld-frame][data-fade] > .axl::after");
    assert.equal(decl(fade.body, "--ld-fade-to"), "var(--surface)");
    const body = read("src", "components", "land", "sections", "modules", "body.tsx");
    const caseFn = body.slice(
      body.indexOf("export function ModuleCase"),
      body.indexOf("export function ModuleFaq"),
    );
    assert.ok(!caseFn.includes("--surface-secondary"), "the case's scene stands on the surface");
    assert.ok(!caseFn.includes("PhoneCrop"), "never a cut phone in a story panel");
  });
});

/* ------------------------------------------------------------------------------ 7. the drawer */

describe("the in-frame drawer (B)", () => {
  const live = rules(LIVE);
  it("renders only inside its picture box, and the box clips while it is open", () => {
    const src = read("src", "components", "land", "kit", "example-picture.tsx");
    const box = src.slice(
      src.indexOf("export function ExamplePicture"),
      src.indexOf("export function PictureChoice"),
    );
    assert.match(box, /<PictureDrawer detail=\{open\} onClose=\{closeByHand\} \/>/);
    const kit = readdirSync(resolve(WEB, "src", "components", "land"), { recursive: true })
      .filter((n) => n.endsWith(".tsx"))
      .filter((n) => read("src", "components", "land", n).includes("<PictureDrawer"));
    assert.deepEqual(kit, ["kit/example-picture.tsx"], "the drawer is opened by the box only");
    const [clip] = exact(live, ".ld-ex-pic:has(> .ld-ex-scrim)");
    assert.equal(decl(clip.body, "overflow"), "clip");
  });

  it("is min(88%, 340px) at the inline end, with the start edge", () => {
    const [d] = exact(live, ".ld-ex-drawer");
    assert.equal(decl(d.body, "position"), "absolute");
    assert.equal(decl(d.body, "inset-inline-end"), "0");
    assert.equal(decl(d.body, "inset-block"), "0");
    assert.equal(decl(d.body, "inline-size"), "min(88%, 340px)");
    assert.equal(decl(d.body, "border-inline-start"), "1px solid var(--border)");
  });

  it("has a 16/16/12/20 header, a 14/20 body, a footer row and a 36 px close with a 46 px target", () => {
    // Logical sides, so the header mirrors in RTL: 16 above, 12 below, 20 at the start, 16 at the end.
    const head = exact(live, ".ld-ex-dhead")[0].body;
    assert.equal(decl(head, "padding"), null);
    assert.equal(decl(head, "padding-block"), "16px 12px");
    assert.equal(decl(head, "padding-inline"), "20px 16px");
    assert.equal(decl(exact(live, ".ld-ex-dbody")[0].body, "padding"), "14px 20px");
    assert.ok(exact(live, ".ld-ex-dfoot")[0], "the footer row");
    const [close] = exact(live, ".ld-ex-close");
    assert.equal(decl(close.body, "inline-size"), "36px");
    assert.equal(decl(close.body, "block-size"), "36px");
    assert.equal(decl(close.body, "border"), "1px solid var(--border)");
    assert.equal(decl(close.body, "background"), "var(--surface)");
    assert.equal(decl(exact(live, ".ld-ex-close::after")[0].body, "inset"), "-5px");
    for (const s of [
      ".ld-ex-close[data-hovered]",
      ".ld-ex-close[data-pressed]",
      ".ld-ex-close[data-focus-visible]",
    ])
      assert.ok(exact(live, s)[0], `the close's state ${s}`);
  });

  it("lies over the one scrim, which is solid under reduced transparency", () => {
    const [recipe] = exact(rules(LAND), ".ld-scrim").filter((r) => decl(r.body, "backdrop-filter"));
    assert.equal(
      decl(recipe.body, "background"),
      "color-mix(in oklch, var(--background) 55%, transparent)",
    );
    assert.equal(decl(recipe.body, "backdrop-filter"), "blur(6px)");
    const reduced = uncomment(LAND).slice(
      uncomment(LAND).indexOf("@media (prefers-reduced-transparency: reduce)"),
    );
    assert.match(
      reduced.slice(0, 400),
      /\.ld-scrim \{\s*background: var\(--background\);\s*backdrop-filter: none;/,
    );
    const [held] = exact(live, ".ld-ex-scrim.ld-scrim");
    assert.equal(decl(held.body, "position"), "absolute");
    assert.ok(!/\.ld-ex-scrim[^{]*\{[^}]*#000/.test(uncomment(LIVE)), "no black scrim of its own");
  });

  it("renders the header (stage chip, title, meta, close), the body and the footer as a named dialog", () => {
    const stubs = {
      "./example-press": {
        ExampleNote: () => null,
        ExamplePress: ({ children }) => h("button", { type: "button" }, children),
        IDLE_RESET_MS: 20000,
        useExampleNote: () => ({ text: "", show() {} }),
        useExampleWords: () => frameWords(null, "en"),
        useIdleReset() {},
      },
    };
    const { PictureDrawer } = load("src/components/land/kit/example-picture.tsx", stubs);
    const html = renderToStaticMarkup(
      h(PictureDrawer, {
        detail: {
          title: "Hamad",
          stage: h("span", null, "Trial done"),
          meta: "Age 9 · Football",
          body: h("p", null, "Fields"),
          actions: h("span", null, "Send the offer"),
        },
        onClose() {},
      }),
    );
    assert.match(html, /<span aria-hidden="true" class="ld-scrim ld-ex-scrim"/);
    const dialog = html.match(/<div aria-labelledby="([^"]+)" class="ld-ex-drawer" role="dialog"/);
    assert.ok(dialog, "a dialog named by its title");
    assert.match(
      html,
      new RegExp(`<strong id="${dialog[1]}"><span class="sr-only">Details: </span>Hamad</strong>`),
    );
    assert.match(html, /class="ld-ex-dstage"><span>Trial done<\/span>/);
    assert.match(html, /class="ld-ex-dmeta">Age 9 · Football</);
    assert.match(
      html,
      /aria-label="Close"[^>]*class="ld-ex-close"|class="ld-ex-close"[^>]*aria-label="Close"/,
    );
    assert.match(html, /class="ld-ex-dbody"><p>Fields<\/p>/);
    assert.match(html, /class="ld-ex-dfoot"><span>Send the offer<\/span>/);
  });

  it("the kanban card's drawer carries the stage, the fields, the next step, the activity and actions", () => {
    const k = read("src", "components", "land", "kit", "kanban.tsx");
    for (const w of ["owner", "when", "status", "nextStep", "activity", "openRecord"])
      assert.match(k, new RegExp(`<FrameWord name="${w}" />`), `the ${w} label`);
    assert.match(k, /stage: \(/);
    assert.match(k, /meta: card\.meta/);
    assert.match(k, /actions: \(/);
    for (const [lang, words] of [
      ["en", FRAME_WORDS_EN],
      ["ar", frameWords(null, "ar")],
      ["ru", frameWords(null, "ru")],
    ])
      for (const w of ["owner", "when", "status", "nextStep", "activity", "openRecord", "escKey"])
        assert.ok(words[w]?.trim(), `${lang}: ${w}`);
    assert.notEqual(
      frameWords(null, "ar").nextStep,
      FRAME_WORDS_EN.nextStep,
      "Arabic is translated",
    );
  });
});

/* ---------------------------------------------------------------- 8. the toast and the table */

describe("the toast and the table panel", () => {
  const frames = load("src/components/land/kit/frames.tsx", {
    "./example-picture": {
      PictureClose: ({ className }) => h("button", { className, type: "button" }, "Esc"),
    },
  });

  it("the toast is the Feedback recipe: the status on the toast, an icon, the title, the body, the close", () => {
    const html = renderToStaticMarkup(
      h(
        frames.PictureToast,
        { status: "success", title: "Omar is on the session" },
        "Checked on the server",
      ),
    );
    assert.match(html, /class="lk-toast" data-feedback="success"/);
    assert.match(
      html,
      /<svg[^>]*aria-hidden="true"[^>]*class="lk-toast-i"|<svg[^>]*class="lk-toast-i"[^>]*aria-hidden="true"/,
    );
    assert.match(html, /class="lk-toast-h">Omar is on the session</);
    assert.match(html, /class="lk-toast-b">Checked on the server</);
    assert.match(html, /class="lk-toast-x"/);
    assert.ok(!/role="status"|aria-live/.test(html), "part of the picture, not a live region");
  });

  it("the toast's tints are feedback.css's, per status, and it is never glass", () => {
    const fb = read("../../../packages/platform/ui/assets/css/feedback.css");
    const toast = rules(LAND);
    for (const status of ["success", "warning", "danger"]) {
      const ours = exact(toast, `.lk-toast[data-feedback="${status}"]`)[0];
      const theirs = rules(fb).find(
        (r) => r.selector.includes(`[data-feedback="${status}"]`) && !r.selector.includes("dark"),
      );
      for (const v of ["--fb-fill", "--fb-edge", "--fb-icon", "--fb-title"])
        assert.equal(decl(ours.body, v), decl(theirs.body, v), `${status} ${v}`);
    }
    const lk = toast.filter((r) => r.selector.includes(".lk-toast"));
    assert.ok(
      lk.every((r) => !/backdrop-filter|glass/.test(r.body)),
      "a toast is never glass",
    );
  });

  it("the table panel is a real table on one surface: one edge, muted head, hairline rows, no shadow", () => {
    const html = renderToStaticMarkup(
      h(frames.TablePanel, {
        label: "Payouts",
        head: [
          { id: "a", label: "Arrives" },
          { id: "b", label: "Amount" },
        ],
        rows: [
          { id: "r1", cells: ["16 Nov", "AED 9,420.00"] },
          { id: "r2", cells: ["6 Nov", "AED 14,860.25"] },
        ],
      }),
    );
    assert.match(html, /<caption class="sr-only">Payouts<\/caption>/);
    assert.match(html, /<th scope="col">Arrives<\/th>/);
    assert.match(html, /<th scope="row">16 Nov<\/th><td>AED 9,420.00<\/td>/);
    const all = rules(LAND);
    const [panel] = exact(all, ".lk-table");
    assert.equal(decl(panel.body, "background"), "var(--surface)");
    assert.equal(decl(panel.body, "box-shadow"), "0 0 0 1px var(--separator)");
    assert.equal(decl(panel.body, "inline-size"), "100%");
    const [head] = exact(all, ".lk-table thead th");
    assert.equal(decl(head.body, "color"), "var(--muted)");
    assert.ok(!decl(head.body, "background"), "the head is on the same surface");
    assert.equal(
      decl(exact(all, ".lk-table tbody tr + tr > *")[0].body, "border-block-start"),
      "1px solid var(--separator)",
    );
  });
});
