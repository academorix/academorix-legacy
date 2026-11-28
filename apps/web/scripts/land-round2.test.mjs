/*
 * The landing design round 2 of 28 Nov (owner's feedback, relayed by the CTO; ui.md 5e "Surfaces"
 * band inset rhythm and layer stacks, 5g.2 "Media row", 5g.11 "Entrances and scroll-linked moves"
 * and "Holo player cards"). No browser: components are called or rendered by the real React server
 * renderer (the .tsx compiled with TypeScript's JSX transform on load) and the stylesheets are read
 * with PostCSS.
 *
 * 1. Enrolment, "Leads and trials": the overview is one media row of three, every figure with its
 *    picture on its caption's start edge; the board is the band's own picture above the row.
 * 2. Studio hero: the Night band is an inset panel with the same gap under the product bar as below
 *    it, the standard section padding inside, and the sport tabs at the head gap from the buttons.
 * 3. Studio layers: bright layer edges and labels, a lifted surface, one lime active layer.
 * 4. Motion, all static under reduced motion: the Studio layer story closes on the scroll, the
 *    mockups' drawer slides in and their KPIs count up, hero cards enter gently.
 * 5. Holo cards: the coaching hero and the dark player-card band draw the app's holo card (HeroUI
 *    Pro HoloCard dressed by the brand's one dressing, shared with the console), static under
 *    reduced motion, with no new words. Owner round 4: the scenes the board drew stay (belt ladder,
 *    certificate, "Card approved by"; Card Studio, "Who sees what") and only their flat cards become
 *    holo cards, in place and scaled with the screen; the hero's cards follow the visitor's theme.
 * 6. Staff hero: the right column's cards and chip carry one shadow, the floating tier, and no
 *    band under them.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { parse } from "postcss";
import ts from "typescript";

import "../../../tools/scripts/ts-resolve.mjs";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(web, p), "utf8");

registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier.startsWith("@/")) {
      const base = resolve(web, specifier.slice(2));
      for (const cand of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) {
        if (existsSync(cand) && statSync(cand).isFile()) return next(pathToFileURL(cand).href, ctx);
      }
    }
    return next(specifier, ctx);
  },
  load(url, ctx, next) {
    if (!url.startsWith("file:") || !url.endsWith(".tsx")) return next(url, ctx);
    const js = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        verbatimModuleSyntax: false,
      },
      fileName: fileURLToPath(url),
    }).outputText;
    return { format: "module", source: js, shortCircuit: true };
  },
});

const mod = (p) => import(pathToFileURL(resolve(web, p)).href);

/** Every rule of a stylesheet with its selector, its declarations and the at-rules around it. */
function rulesOf(css) {
  const out = [];
  parse(css).walkRules((r) => {
    const at = [];
    for (let p = r.parent; p && p.type !== "root"; p = p.parent) {
      if (p.type === "atrule") at.push(`@${p.name} ${p.params}`);
    }
    const decls = Object.fromEntries(
      r.nodes.filter((n) => n.type === "decl").map((d) => [d.prop, d.value]),
    );
    out.push({ selector: r.selector, decls, at });
  });
  return out;
}
const rule = (rules, selector) => rules.find((r) => r.selector.trim() === selector);

const modulesCss = rulesOf(read("styles/land/modules.css"));

/** A page's section by its key, from the content documents. */
async function sectionOf(docsPath, path, key) {
  const { DOCS } = await mod(docsPath);
  const page = DOCS.find((d) => d.path === path);
  assert.ok(page, `${path} exists`);
  const section = page.sections.find((s) => s._key === key);
  assert.ok(section, `${path} has ${key}`);
  return section;
}

describe("1 · Leads and trials: one media row", () => {
  it("draws three figures, each with a captured picture and a caption, and the board above them", async () => {
    const section = await sectionOf(
      "lib/marketing/content/docs/land/modules.ts",
      "/product/enrolment",
      "leads",
    );
    const { overviewRow } = await mod("components/land/sections/modules/overview-row.ts");
    const row = overviewRow(section);
    assert.equal(row.layout, "three", "one row of three equal columns");
    assert.ok(row.lead, "the board is the band's own picture");
    assert.equal(row.figures.length, 3);
    for (const f of row.figures) {
      assert.equal(f.board, undefined, `${f.title}: the picture is its captured screen`);
      assert.match(f.shot.src, /^\/shots\/modules\/enrolment-leads-\d\.webp$/, f.title);
      assert.ok(f.title && f.body, `${f.title}: a caption under the picture`);
    }
    assert.deepEqual(
      row.figures.map((f) => f.title),
      [
        "A trial ends in a verdict",
        "Every enquiry has an owner",
        "A waitlist that keeps its order",
      ],
    );
  });

  it("keeps every other overview's layout", async () => {
    const section = await sectionOf(
      "lib/marketing/content/docs/land/modules.ts",
      "/product/schedule",
      "spaces",
    );
    const { overviewRow } = await mod("components/land/sections/modules/overview-row.ts");
    const row = overviewRow(section);
    assert.equal(row.layout, "wideTwo");
    assert.equal(row.lead, undefined);
  });

  it("puts each picture on its caption's start edge", () => {
    const frame = rule(modulesCss, ".mod-figs.is-row > .mod-figure [data-ld-frame]");
    assert.ok(frame, "the row's frames have a rule");
    assert.equal(frame.decls["margin-inline"], "0");
    assert.deepEqual(frame.at, [], "unlayered, so it wins over the one frame scale");
    const figure = rule(modulesCss, ".mod-figs.is-row > .mod-figure");
    assert.equal(figure.decls["align-items"], "stretch");
    const css = read("styles/land/modules.css");
    assert.doesNotMatch(css, /\.mod-figs\.is-row[^{]*\{[^}]*text-align:\s*center/);
  });
});

const landCss = rulesOf(read("styles/land.css"));
const studioCss = rulesOf(read("styles/land/coach-studio.css"));
/** Rules whose selector, with its whitespace folded, contains every given part. */
const rulesWith = (rules, ...parts) =>
  rules.filter((r) => parts.every((p) => r.selector.replace(/\s+/g, " ").includes(p)));

describe("2 · bands are inset panels with an equal gap", () => {
  it("keeps the panel gap on every side of a Night or lime band", () => {
    const [panel] = rulesWith(
      landCss,
      "#main >",
      "[data-ld-lime-slab]",
      ".ld-band.dark",
      ":first-child",
    );
    assert.ok(panel, "the panel rule");
    assert.equal(panel.decls.margin, "var(--ld-panel-gap)", "one gap token on every side");
    assert.equal(panel.decls["border-radius"], "var(--ld-panel-radius)");
  });

  it("detaches the first panel under the product bar by the same gap", () => {
    const [under] = rulesWith(
      landCss,
      "#main > .lk-pbar +",
      ".ld-band.dark",
      "[data-ld-lime-slab]",
    );
    assert.ok(under, "a rule for the panel right after the bar");
    assert.equal(
      under.decls["margin-block-start"],
      "calc(var(--lk-pbar-h) + var(--ld-panel-gap))",
      "the bar's height, then the same gap the panel keeps below",
    );
    assert.equal(
      under.decls["--lk-pbar-over"],
      "0px",
      "the panel's padding no longer clears the bar",
    );
    assert.doesNotMatch(under.selector, /:has\(/, "no :has() that would re-style the page");
    assert.deepEqual(under.at, [], "unlayered, like the panel rule it refines");
  });

  it("gives the Studio hero the standard rhythm: equal padding, tabs at the head gap", () => {
    const hero = rule(studioCss, ".csl-hero").decls;
    assert.equal(
      hero["padding-block"],
      "calc(var(--lk-pbar-over, var(--lk-pbar-h, 0px)) + var(--ld-sec)) var(--ld-sec)",
    );
    assert.equal(rule(studioCss, ".csl-hero-wrap").decls.gap, "var(--ld-head-gap)");
    const pins = rulesWith(studioCss, ".csl-scrub > .csl-scrub-pin");
    assert.ok(pins.length >= 1);
    for (const p of pins) {
      assert.equal(p.decls["min-height"], undefined, "no screen-tall pin pushing the tabs away");
      if (p.decls["justify-content"]) assert.equal(p.decls["justify-content"], "flex-start");
    }
    assert.equal(pins[0].decls.top, "calc(var(--lk-pbar-h, 0px) + var(--ld-sec-tight))");
  });
});

/** The share of a colour mixed in a `color-mix(in oklch, var(--x) N%, transparent)`. */
const mixOf = (value, token) => {
  const m = new RegExp(`var\\(--${token}\\)\\s+(\\d+)%`).exec(value ?? "");
  return m ? Number(m[1]) : null;
};

describe("3 · Studio layers read on the Night stage", () => {
  it("draws bright layer edges, leader lines and labels", () => {
    const glass = rule(studioCss, ".csl-pl.csl-gl").decls["box-shadow"];
    assert.ok(mixOf(glass, "white") >= 70, `layer edge ${glass}`);
    assert.ok(mixOf(rule(studioCss, ".csl-ll").decls.stroke, "foreground") >= 80);
    for (const sel of [".csl-lab small", ".csl-n", ".csl-num"]) {
      const color = rule(studioCss, sel).decls.color;
      assert.notEqual(color, "var(--muted)", `${sel} is never muted on the stage`);
      assert.ok(mixOf(color, "foreground") >= 70, `${sel}: ${color}`);
    }
  });

  it("lifts the court surface and makes one layer the lime active one", () => {
    const surf = rule(studioCss, ".csl-pl.csl-surf").decls["box-shadow"];
    assert.ok(mixOf(surf, "chalk") >= 60, `a chalk ring: ${surf}`);
    assert.match(surf, /56px 72px/, "a deep drop under it");
    const act = rule(studioCss, ".csl-pl.csl-act").decls;
    assert.match(act["box-shadow"], /inset 0 0 0 2px var\(--volt\)/);
    assert.match(act.background, /var\(--volt\)/);
    assert.equal(rule(studioCss, ".csl-pl.csl-act .csl-ptag").decls.background, "var(--volt)");
  });

  it("marks the active plane and its label, and the hero picks a layer every sport has", async () => {
    const { createElement: h } = await import("react");
    const { renderToString } = await import("react-dom/server");
    const { Stack } = await mod("components/land/sections/coach-studio/stack.tsx");
    const section = await sectionOf(
      "lib/marketing/content/docs/land/coach-studio.ts",
      "/product/coach-studio",
      "hero",
    );
    for (const sp of section.sports) {
      assert.ok(
        sp.layers.some((l) => l.key === "runs"),
        `${sp.key} has the runs layer the hero shows as active`,
      );
    }
    const sport = section.sports[0];
    const html = renderToString(
      h(Stack, {
        active: "runs",
        board: sport.board,
        label: sport.stackLabel,
        labels: "all",
        layers: sport.layers,
        pose: { w: 1200, h: 760, cx: 430, cy: 564, rx: 55, rz: -40, s: 1.04, gap: 72 },
        tags: true,
        uid: "t",
      }),
    );
    assert.equal(html.match(/class="csl-pl [^"]*csl-act/g)?.length, 1, "one active plane");
    assert.equal(html.match(/class="csl-lab csl-hot"/g)?.length, 1, "its label in mark");
    const heroSrc = read("components/land/sections/coach-studio/hero.tsx");
    assert.match(heroSrc, /const ACTIVE: StudioLayerKey = "runs"/);
    assert.equal(heroSrc.match(/active=\{ACTIVE\}/g)?.length, 2, "desktop and phone stacks");
  });
});

const motionCss = rulesOf(read("styles/land/motion.css"));
const frameCss = rulesOf(read("styles/land/live-frame.css"));
const NO_PREF = "@media (prefers-reduced-motion: no-preference)";

/** Every rule matching `test` that animates must sit inside the no-preference query. */
function animatesOnlyWithMotion(rules, test, what) {
  const moving = rules.filter(
    (r) => test(r.selector) && (r.decls.animation || r.decls["animation-name"]),
  );
  assert.ok(moving.length >= 1, `${what} animates`);
  for (const r of moving)
    assert.ok(r.at.includes(NO_PREF), `${r.selector}: still under reduced motion`);
  return moving;
}

describe("4 · motion, static under reduced motion", () => {
  it("closes the Together stack from apart into its pose; --p rests at the finished pose", async () => {
    const { createElement: h } = await import("react");
    const { renderToString } = await import("react-dom/server");
    const { Stack } = await mod("components/land/sections/coach-studio/stack.tsx");
    const section = await sectionOf(
      "lib/marketing/content/docs/land/coach-studio.ts",
      "/product/coach-studio",
      "states",
    );
    const hero = await sectionOf(
      "lib/marketing/content/docs/land/coach-studio.ts",
      "/product/coach-studio",
      "hero",
    );
    const sport = hero.sports.find((s) => s.key === section.sport) ?? hero.sports[0];
    const APART = { w: 384, h: 300, cx: 192, cy: 214, rx: 55, rz: -40, s: 0.431, gap: 60 };
    const TOGETHER = { w: 384, h: 300, cx: 192, cy: 167, rx: 30, rz: -16, s: 0.56, gap: 20 };
    const base = { board: sport.board, label: "x", layers: sport.layers, pose: APART, uid: "m" };
    const still = renderToString(h(Stack, base));
    const closing = renderToString(h(Stack, { ...base, to: TOGETHER, className: "csl-close" }));
    assert.doesNotMatch(still, /--dz:\s*-/, "a still stack does not move its planes");
    assert.match(closing, /--dz:\s*-\d/, "the planes close up as --p goes to 1");
    assert.match(closing, /--rx2:\s*30deg/, "and the tilt ends at Together's");
    assert.match(closing, /class="csl-stage dark csl-close"/);
    const states = read("components/land/sections/coach-studio/states.tsx");
    assert.match(states, /\{ pose: APART, to: TOGETHER \}/);
    assert.doesNotMatch(states, /\]!/, "no non-null assertion");

    const close = animatesOnlyWithMotion(
      studioCss,
      (s) => /\.csl-(close|settle)\b/.test(s),
      "the layer story",
    );
    for (const r of close) {
      assert.ok(
        r.at.some((a) => a.includes("animation-timeline: view()")),
        `${r.selector}: scroll timelines only`,
      );
      assert.equal(r.decls["animation-timeline"], "view()");
    }
    const css = read("styles/land/coach-studio.css");
    assert.match(
      css,
      /@property --p \{[^}]*initial-value: 1;/,
      "at rest the stack stands closed (finished)",
    );
    assert.match(css, /@keyframes csl-close \{\s*from \{\s*--p: 0;\s*\}\s*to \{\s*--p: 1;/);
  });

  it("slides the mockups' drawer in from the inline end, mirrored, and fades its scrim", () => {
    animatesOnlyWithMotion(
      frameCss,
      (s) => /^\.ld-ex-(drawer|scrim)$/.test(s.trim()),
      "the drawer",
    );
    assert.equal(
      rule(frameCss, ':where([dir="rtl"]) .ld-ex-drawer').decls["--ld-ex-from"],
      "-100%",
    );
    const css = read("styles/land/live-frame.css");
    assert.match(
      css,
      /@keyframes ld-ex-drawer-in \{\s*from \{\s*translate: var\(--ld-ex-from, 100%\) 0;/,
    );
  });

  it("counts the owner mockup's KPIs up through the kit, the value at once without motion", async () => {
    const src = read("components/land/sections/home/ai-sidekick/demo-owner.tsx");
    assert.equal(src.match(/<CountUp\b/g)?.length, 3, "the three KPI figures");
    assert.match(src, /import \{ CountUp \} from "@\/components\/land\/kit\/count-up"/);
    assert.doesNotMatch(src, /<b className="aiso-mono">\{money\(/, "no KPI drawn still");
    const count = read("components/land/kit/count-up.tsx");
    assert.match(count, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches\) return;/);
    const { createElement: h } = await import("react");
    const { renderToString } = await import("react-dom/server");
    const { CountUp } = await mod("components/land/kit/count-up.tsx");
    const html = renderToString(
      h(CountUp, { as: "b", format: (n) => `AED ${n / 100}`, value: 1234500 }),
    );
    assert.match(html, /AED 12345/, "the server draws the value itself");
  });

  it("brings hero cards in gently, once, only with motion allowed", () => {
    const moving = animatesOnlyWithMotion(
      motionCss,
      (s) => s.includes(".ld-hero-cards > *") || s.includes(".hx-card, .hx-chip"),
      "hero cards",
    );
    assert.match(moving[0].decls.animation, /ld-hero-card-in var\(--motion-sweep/);
    assert.doesNotMatch(moving[0].decls.animation, /infinite/, "never a loop");
    const css = read("styles/land/motion.css");
    assert.match(css, /@keyframes ld-hero-card-in \{\s*from \{\s*opacity: 0;\s*translate: 0 12px;/);
  });
});

describe("6 · Staff hero: one shadow, no band", () => {
  it("gives the cards and the chip the floating tier only", () => {
    const rules = modulesCss.filter((r) => r.selector.includes("mm-staff-hero") && !r.at.length);
    const shadowed = rules.filter((r) => r.decls["box-shadow"]);
    assert.equal(shadowed.length, 1, "one shadow rule for the column");
    assert.equal(shadowed[0].decls["box-shadow"], "var(--overlay-shadow)");
    assert.match(shadowed[0].selector, /\.axl\.axb :is\(\.hx-card, \.hx-chip\)/);
    for (const r of rules) {
      assert.equal(r.decls.background, undefined, `${r.selector}: no band`);
      assert.equal(r.decls["background-color"], undefined, `${r.selector}: no band`);
      assert.doesNotMatch(r.selector, /\[style\*=/, `${r.selector}: no stale position fix`);
    }
  });

  it("outranks the capture's four-layer drop, and that shadow fits inside the scene", async () => {
    // the generated rule is `.axl.axb:where(...) .hx-card` (three classes); ours has four
    const box = read("styles/land/live-shots-box.css");
    assert.match(box, /\.axl\.axb:where\(\.rbdf77-2\) \.hx-card \{/);
    const { default: shot } = await mod("lib/marketing/live-shots/generated/modules/staff-hero.ts");
    assert.match(shot.rootClass, /\brbdf77-2\b/, "the hero's capture uses that rule set");
    const tops = [...shot.html.matchAll(/hx-card\\?" style=\\?"[^"]*?top: (\d+)px/g)].map((m) =>
      Number(m[1]),
    );
    assert.equal(tops.length, 2, "two cards in the right column");
    // the floating tier reaches 28 px below a card (8 px down, 24 px blur, -4 px spread)
    const tokens = read("../../packages/academorix/brand/tokens.css");
    assert.match(tokens, /--overlay-shadow:\s*0px 0px 0px 1px [^,]+,\s*0px 8px 24px -4px/);
  });
});

describe("5 · holo player cards", () => {
  it("keeps the captured scenes and puts a holo card where each flat card stood", async () => {
    const hero = await sectionOf(
      "lib/marketing/content/docs/land/tours-run.ts",
      "/product/coaching",
      "hero",
    );
    const band = await sectionOf(
      "lib/marketing/content/docs/land/tours-run.ts",
      "/product/coaching",
      "card",
    );
    assert.equal(band.tone, "night", "the band's cards stand on Night");
    const { HOLO_SPOTS, holoSceneFor } = await mod("components/land/kit/holo-spots.ts");
    const scenes = [
      [hero, hero.shot, "tours-run/coach-hero", "under"],
      [hero, hero.phoneShot, "tours-run/coach-hero-phone", "under"],
      [band, band.shot, "tours-run/coach-card", "over"],
      [band, band.phoneShot, "tours-run/coach-card-phone", "over"],
    ];
    for (const [s, shot, name, layer] of scenes) {
      assert.equal(shot?.src, `/shots/${name}.webp`, `${s._key}: the captured scene stays`);
      const scene = HOLO_SPOTS[name];
      assert.ok(scene, `${name}: its flat cards have spots`);
      assert.equal(scene.layer, layer);
      assert.equal(scene.spots.length, s.holoCards.cards.length, `${name}: one card per spot`);
      const { default: live } = await mod(`lib/marketing/live-shots/generated/${name}.ts`);
      assert.equal(
        live.html.match(/\bmc-hcw\b/g)?.length,
        scene.spots.length,
        `${name}: every flat card, and only those, becomes a holo card`,
      );
      assert.equal(holoSceneFor(name, s.holoCards.cards.length), scene);
      assert.equal(
        holoSceneFor(name, s.holoCards.cards.length - 1),
        undefined,
        `${name}: too few cards keep the capture`,
      );
    }
    // what the owner did not ask to remove is still in the scenes
    const words = async (name) =>
      (await mod(`lib/marketing/live-shots/generated/${name}.ts`)).default.html;
    const heroHtml = await words("tours-run/coach-hero");
    for (const w of ["Belt ladder", "Certificate of achievement", "Card approved by Omar Haddad"])
      assert.ok(heroHtml.includes(w), `hero: ${w}`);
    for (const name of ["tours-run/coach-card", "tours-run/coach-card-phone"]) {
      const html = await words(name);
      for (const w of ["Card Studio", "Who sees what"])
        assert.ok(html.includes(w), `${name}: ${w}`);
    }
    // the band pictures its line on belt, lane and ladder cards; no Elite card is added
    // (the tier as the kit's playerCardView reads it: rated sports only, from the overall)
    const { CARD_CONFIGS, overallRating, ratingTier } = await import(
      pathToFileURL(resolve(web, "../../packages/academorix/domain/src/index.ts")).href
    );
    const tierOf = (c) => {
      if (CARD_CONFIGS[c.sport].tiers.basis !== "overall") return "none";
      const numeric = Object.fromEntries(c.values.map((v) => [v.key, v.value]));
      return ratingTier(overallRating(c.sport, numeric) ?? 0);
    };
    const sportsOf = (s) => s.holoCards.cards.map((c) => c.sport);
    assert.deepEqual(sportsOf(band), ["volleyball", "swimming", "karate"]);
    assert.deepEqual(sportsOf(hero), ["volleyball", "swimming"]);
    for (const c of [...hero.holoCards.cards, ...band.holoCards.cards])
      assert.notEqual(tierOf(c), "diamond", `${c.key}: no Elite card`);
    assert.equal(tierOf(hero.holoCards.cards[0]), "gold", "Layla's card is Gold, as captured");
    assert.equal(tierOf(band.holoCards.cards[2]), "none", "the belt card carries no metal");
    // the layers: the scene's spots, the screen marked to hide its flat cards
    const shotSrc = read("components/land/kit/holo-shot.tsx");
    assert.match(shotSrc, /const scene = holoSceneFor\(name, holo\.cards\.length\);/);
    assert.match(shotSrc, /under: scene\.layer === "under" \? cards : undefined,/);
    assert.match(shotSrc, /over: scene\.layer === "over" \? cards : undefined,/);
    assert.match(shotSrc, /hostClass: "ld-holo-host",/);
    // the hero follows the visitor's theme; the Night band is dark
    const run = read("components/land/sections/tours-run/run.tsx");
    assert.match(run, /theme: "page",/);
    assert.doesNotMatch(run, /theme="light"/, "no fixed light theme");
    const body = read("components/land/sections/modules/body.tsx");
    assert.match(body, /theme: section\.tone === "night" \? "dark" : "page",/);
  });

  it("scales the cards with the screen, not with a fixed zoom", () => {
    const live = read("components/land/kit/live-shot.tsx");
    // the layers share the screen's box and scale, and are drawn below and above it
    assert.match(
      live,
      /\{layer\(layers\?\.under\)\}\s*<div\s+aria-hidden="true"\s+className=\{cn\("axl"/,
    );
    assert.match(live, /style=\{screen\}\s*\/>\s*\{layer\(layers\?\.over\)\}/);
    assert.match(
      live,
      /className=\{cn\("ld-shot-layer", layers\?\.className\)\}\s*data-fit-in=""\s*style=\{place\}/,
    );
    assert.match(live, /transform: `scale\(var\(--shot-scale, 1\)\)\$\{shift\}`/);
    const css = read("styles/land/player-card.css");
    assert.doesNotMatch(css, /\bzoom:/, "no fixed zoom");
    const pc = rulesOf(css);
    assert.equal(rule(pc, ".axl.ld-holo-host .mc-hcw").decls.visibility, "hidden");
    const spot = rule(pc, ".ld-holo-spot");
    assert.equal(spot.decls.transform, "var(--t)");
    assert.equal(spot.decls["inset-inline-start"], "var(--x)");
    assert.equal(rule(pc, ".ld-holo-spot > .ld-holo").decls.scale, "var(--k)");
  });

  it("draws the one holo card shared in full with the console, dressed by the brand's one dressing", () => {
    const shell = read("components/land/kit/holo-card-client.tsx");
    assert.match(shell, /^"use client";/);
    // the composition and the face live once, in @academorix/web-ui (owner round 5): the website
    // never re-writes the HoloCard composition
    assert.match(
      shell,
      /import \{ HoloPlayerCard, type HoloPlayerCardProps \} from "@academorix\/web-ui";/,
    );
    const shared = read("../../packages/academorix/web-ui/src/holo-player-card.tsx");
    assert.match(shared, /import \{ HoloCard \} from "@heroui-pro\/react\/holo-card";/);
    assert.match(shared, /<HoloCard\.Rotator>/);
    const card = read("components/land/kit/holo-player-card.tsx");
    assert.match(card, /holoCardDress,[\s\S]*?from "@academorix\/brand\/card-frames";/);
    for (const src of [shell, card])
      assert.doesNotMatch(
        src,
        /@heroui-pro\/react\/holo-card|HoloCard\./,
        "no composition of its own",
      );
    assert.doesNotMatch(card, /linear-gradient/, "no flat gradient card of its own");
    const preview = read("../console/src/components/dashboard/player-card/player-card-preview.tsx");
    assert.match(preview, /import \{ holoCardDress \} from "@academorix\/brand\/card-frames";/);
    assert.match(preview, /import \{ HoloPlayerCard \} from "@academorix\/web-ui";/);
    assert.doesNotMatch(
      preview,
      /@heroui-pro\/react\/holo-card|HoloCard\./,
      "the console's twin is gone",
    );
    assert.doesNotMatch(preview, /as React\.CSSProperties/, "no cast for the card's variables");
    const surface = read("../console/src/components/dashboard/player-card/sport-surface.tsx");
    assert.doesNotMatch(surface, /sportPatternDataUri/, "no local twin of the texture");
    assert.doesNotMatch(card + shell, /\bas [A-Z][A-Za-z.]+\b(?! from)/, "no casts");
    // the texture follows the theme the card stands on: a band's, or the visitor's resolved theme
    assert.match(shell, /import \{ useTheme \} from "next-themes";/);
    assert.match(shell, /mounted && resolvedTheme === "dark" \? "dark" : "light"/);
    assert.match(shell, /patternSrc=\{patterns\[mode\]\}/);
  });

  it("dresses a card from the tier and the sport, the texture in the theme's literal colour", async () => {
    const { holoCardDress, tierFrame } = await import(
      pathToFileURL(resolve(web, "../../packages/academorix/brand/card-frames.ts")).href
    );
    const box = { width: 248, height: 362, radius: 14, bleed: 18 };
    const gold = holoCardDress("gold", "pitch", "dark", box);
    assert.equal(gold.gradient, tierFrame("gold").gradient);
    assert.equal(gold.vars["--holo-card-width"], "248px");
    assert.equal(gold.vars["--holo-card-inset-color"], "var(--amber-700)");
    assert.match(gold.patternSrc, /^data:image\/svg\+xml,/);
    assert.ok(
      decodeURIComponent(gold.patternSrc).includes(`stroke="${tierFrame("gold").dark.pattern}"`),
    );
    assert.deepEqual(gold.edge, { outline: "3px solid var(--amber-700)", outlineOffset: -3 });
    const plain = holoCardDress(null, "grid", "light", box);
    assert.equal(plain.frame, tierFrame(null), "an untiered card takes the neutral frame");
  });

  it("is static under reduced motion: flat, no scroll lean, and no sheen on any tier", () => {
    const pc = rulesOf(read("styles/land/player-card.css"));
    const flat = rule(pc, ".ld-holo .holo-card__rotator");
    assert.equal(flat.decls.transform, "none");
    assert.match(
      read("styles/land/player-card.css"),
      /\.ld-holo \.holo-card__rotator \{\s*transform: none !important;/,
    );
    assert.ok(flat.at.includes("@media (prefers-reduced-motion: reduce)"));
    // no sheen, glare or white glow on any tier, at any motion setting (owner round 5)
    assert.equal(pc.filter((r) => r.selector.includes("holo-card__shine")).length, 0);
    const shared = read("../../packages/academorix/web-ui/src/holo-player-card.tsx");
    assert.doesNotMatch(shared, /HoloCard\.Shine|tierHasSheen|shineOpacity/);
    // a card standing in a scene does not lean on the scroll on its own (round 4)
    assert.equal(pc.filter((r) => r.selector.includes("ld-holo-tilt")).length, 0, "no scroll lean");
  });

  it("says nothing new: every word on the cards is already in the dictionaries", async () => {
    const band = await sectionOf(
      "lib/marketing/content/docs/land/tours-run.ts",
      "/product/coaching",
      "card",
    );
    const hero = await sectionOf(
      "lib/marketing/content/docs/land/tours-run.ts",
      "/product/coaching",
      "hero",
    );
    const words = JSON.parse(read("public/i18n/ar.json")).strings;
    for (const c of [...hero.holoCards.cards, ...band.holoCards.cards]) {
      for (const w of [c.sub, c.group, c.back.next])
        assert.ok(words[w], `${c.key}: "${w}" is translated`);
    }
  });
});
