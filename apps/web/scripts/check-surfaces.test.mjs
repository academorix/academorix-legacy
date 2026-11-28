/*
 * The surface ladder guard (scripts/check-surfaces.mjs; docs/standards/ui.md "Surfaces", "On the
 * landing"; owner, 19 and 28 Nov 2026). Must-fail cases for every rule, the passing shapes beside them,
 * the whole of apps/web clean, and the ladder's tokens read from the stylesheets: the light surface is
 * one edge with no shadow, the tint is the accent's soft tone in the surface (never grey), and in dark
 * the ground and the surface stay a visible step apart.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  checkCss,
  checkTsx,
  classesOf,
  classesTogether,
  isGenerated,
  multiColumn,
  scan,
  surfaceFills,
} from "./check-surfaces.mjs";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(web, p), "utf8");
const rules = (list) => list.map((p) => p.rule);

describe("check-surfaces: must-fail cases", () => {
  it("fails a grey cell, band or picture ground in a stylesheet", () => {
    assert.deepEqual(rules(checkCss(".x-cell { background: var(--surface-secondary); }")), [
      "grey-token",
    ]);
    assert.deepEqual(rules(checkCss(".x-band { background: var(--surface-tertiary); }")), [
      "grey-token",
    ]);
    assert.deepEqual(rules(checkCss(".x-pad { background: var(--default); }")), ["grey-token"]);
    assert.deepEqual(
      rules(
        checkCss(
          ".x { background: color-mix(in oklch, var(--mark) 12%, var(--surface-secondary)); }",
        ),
      ),
      ["grey-token"],
    );
    assert.deepEqual(
      rules(
        checkCss(
          "@media (min-width: 1px) { .x { --fade: var(--surface-secondary, transparent); } }",
        ),
      ),
      ["grey-token"],
    );
  });

  it("fails a grey hover or pressed fill", () => {
    assert.deepEqual(
      rules(
        checkCss(
          ".x:hover { background: color-mix(in oklab, var(--foreground) 6%, transparent); }",
        ),
      ),
      ["grey-hover"],
    );
    assert.deepEqual(
      rules(
        checkCss(
          ".x[data-pressed] { background-color: color-mix(in oklch, var(--ink) 9%, transparent); }",
        ),
      ),
      ["grey-hover"],
    );
  });

  it("fails the grey hover and soft steps of the grey tokens", () => {
    assert.deepEqual(rules(checkCss(".b { --button-bg-hover: var(--default-hover); }")), [
      "grey-token",
    ]);
    assert.deepEqual(rules(checkCss(".b:hover { background: var(--surface-secondary-hover); }")), [
      "grey-token",
    ]);
    assert.deepEqual(rules(checkTsx('<a className="hover:bg-default-hover" />', "x.tsx")), [
      "grey-token",
    ]);
  });

  it("fails a grey selected, current or open fill", () => {
    const grey = "background: color-mix(in oklch, var(--foreground) 6%, transparent);";
    for (const sel of [
      ".t[data-selected]",
      ".t[aria-selected='true']",
      ".t[aria-current='page']",
      ".t[aria-expanded='true']",
      ".t.on",
      ".t.is-on",
    ]) {
      assert.deepEqual(rules(checkCss(`${sel} { ${grey} }`)), ["grey-hover"], sel);
    }
  });

  it("fails a grey wash laid over a part as an inset shadow", () => {
    assert.deepEqual(
      rules(
        checkCss(
          ".r[data-hovered] { box-shadow: inset 0 0 0 999px color-mix(in oklab, currentColor 8%, transparent); }",
        ),
      ),
      ["grey-overlay"],
    );
    assert.deepEqual(
      rules(
        checkCss(
          ".r:active { box-shadow: 0 0 0 1px var(--border), inset 0 0 0 400px color-mix(in oklch, var(--foreground) 10%, transparent); }",
        ),
      ),
      ["grey-overlay"],
    );
  });

  it("fails a surface whose edge is the hairline", () => {
    assert.deepEqual(
      rules(checkCss(".c { background: var(--surface); box-shadow: 0 0 0 1px var(--separator); }")),
      ["separator-edge"],
    );
    assert.deepEqual(
      rules(
        checkCss(
          ".c { background: var(--surface); box-shadow: inset 0 0 0 1px var(--separator), 0 8px 20px -10px black; }",
        ),
      ),
      ["separator-edge"],
    );
    assert.deepEqual(
      rules(checkCss(".c { border: 1px solid var(--separator); background: var(--surface); }")),
      ["separator-edge"],
    );
  });

  it("fails a hairline edge whose surface fill comes from another rule (the cascade)", () => {
    const ring = "box-shadow: 0 0 0 1px var(--separator);";
    assert.deepEqual(
      rules(checkCss(`.c{background:var(--surface)} .c{${ring}}`)),
      ["separator-edge"],
      "the same selector, filled by an earlier rule",
    );
    assert.deepEqual(
      rules(checkCss(`.cap { background: var(--surface); } .hero .cap { ${ring} }`)),
      ["separator-edge"],
      "the element's own class filled on its own",
    );
    assert.deepEqual(
      rules(
        checkCss(
          `.co { background: var(--surface); } [dir="rtl"] .co { box-shadow: inset 0 0 0 1px var(--separator), inset -6px 0 0 var(--accent); }`,
        ),
      ),
      ["separator-edge"],
      "a right-to-left twin of a filled surface",
    );
    assert.deepEqual(
      rules(
        checkCss(`.c { ${ring} }`, { fills: surfaceFills([".c { background: var(--surface); }"]) }),
      ),
      ["separator-edge"],
      "a fill set in another stylesheet",
    );
    const together = classesTogether([
      'export const T = ({ size }) => <span className={cn("logo", `logo-${size}`, "has-mark")} />;',
    ]);
    assert.deepEqual(
      rules(checkCss(`.logo { background: var(--surface); } .logo-xl { ${ring} }`, { together })),
      ["separator-edge"],
      "a class the components write beside the filled one, on the same element",
    );
  });

  it("fails a surface edged by border-color: var(--separator)", () => {
    assert.deepEqual(
      rules(
        checkCss(
          ".c { border: 1px solid; border-color: var(--separator); background: var(--surface); }",
        ),
      ),
      ["separator-edge"],
    );
    assert.deepEqual(
      rules(checkCss(".c { background: var(--surface); } .c { border-color: var(--separator); }")),
      ["separator-edge"],
      "the fill in another rule",
    );
  });

  it("fails ruled statement columns in any multi-column layout, descendant items and @media columns", () => {
    const hair = "border-top: 1px solid var(--separator);";
    for (const [cols, why] of [
      ["1fr 1fr", "two tracks written out"],
      ["repeat(auto-fill, minmax(150px, 1fr))", "auto-fill"],
      ["minmax(0, 7fr) minmax(0, 5fr)", "two minmax tracks"],
    ]) {
      assert.deepEqual(
        rules(
          checkCss(`.l { display: grid; grid-template-columns: ${cols}; } .l > li { ${hair} }`),
        ),
        ["ruled-list"],
        why,
      );
    }
    assert.deepEqual(
      rules(
        checkCss(`.l { display: grid; grid-template-columns: repeat(3, 1fr); } .l li { ${hair} }`),
      ),
      ["ruled-list"],
      "a descendant item rule (`.l li`)",
    );
    assert.deepEqual(
      rules(
        checkCss(
          `.l { display: grid; } @media (min-width: 900px) { .l { grid-template-columns: repeat(2, minmax(0, 1fr)); } } .l > li { border-bottom: 1px solid var(--separator); }`,
        ),
      ),
      ["ruled-list"],
      "columns set only inside @media",
    );
    assert.deepEqual(
      rules(checkCss(`.l { columns: 2; } .l li { ${hair} }`)),
      ["ruled-list"],
      "CSS columns",
    );
  });

  it("fails statement columns ruled on the ground", () => {
    const list = ".says { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }";
    assert.deepEqual(
      rules(
        checkCss(
          `${list} .says > li { padding-top: 24px; border-top: 1px solid var(--separator); }`,
        ),
      ),
      ["ruled-list"],
    );
    assert.deepEqual(
      rules(
        checkCss(
          `${list} @media (max-width: 767px) { .says { grid-template-columns: minmax(0, 1fr); } } .says > li { border-block-end: 1px solid var(--border); }`,
        ),
      ),
      ["ruled-list"],
      "a phone layout of one column does not excuse the wide one",
    );
  });

  it("fails a bare list of points on the ground in a component", () => {
    const f = "components/land/sections/x.tsx";
    const bare = `<ul className="flex w-full flex-col gap-5">
            {points.map((p) => (
              <li key={p.title} className="flex flex-col gap-1.5">
                <h3 className="ld-h4">{p.title}</h3>
                <p className="ld-small text-muted">{p.body}</p>
              </li>
            ))}
          </ul>`;
    assert.deepEqual(rules(checkTsx(bare, f)), ["bare-points"]);
    assert.deepEqual(
      rules(
        checkTsx(
          bare.replace(
            'className="flex flex-col gap-1.5"',
            'className={cn("pt-4", "border-t border-separator")}',
          ),
          f,
        ),
      ),
      ["bare-points"],
      "a ruled one too",
    );
  });

  it("fails a frame tray that draws a bezel", () => {
    assert.deepEqual(
      rules(checkCss(".ld-browser.fr-tray { box-shadow: 0 0 0 10px var(--ld-frame-ground); }")),
      ["tray-bezel"],
    );
    assert.deepEqual(rules(checkCss(".ld-shot:has(.fr-tray) { padding: 11px; }")), ["tray-bezel"]);
  });

  it("fails a group ruled on the ground", () => {
    assert.deepEqual(rules(checkCss(".x-stats { border-block: 1px solid var(--separator); }")), [
      "ground-rule",
    ]);
    assert.deepEqual(rules(checkCss(".x-faq { border-block: 1px solid var(--border); }")), [
      "ground-rule",
    ]);
  });

  it("fails grey classes, grey hovers and a lime band outside BrandBand in a component", () => {
    const f = "components/land/sections/x.tsx";
    assert.deepEqual(rules(checkTsx('<div className="bg-surface-secondary p-3" />', f)), [
      "grey-token",
    ]);
    assert.deepEqual(rules(checkTsx('<a className="hover:bg-default" />', f)), ["grey-token"]);
    assert.deepEqual(rules(checkTsx('<i className="active:bg-surface-tertiary" />', f)), [
      "grey-token",
    ]);
    assert.deepEqual(rules(checkTsx('style={{ bg: "var(--surface-secondary)" }}', f)), [
      "grey-token",
    ]);
    assert.deepEqual(rules(checkTsx('<a className="hover:bg-foreground/5" />', f)), ["grey-hover"]);
    assert.deepEqual(rules(checkTsx('<section data-ld-lime-slab="" id="x">', f)), ["brand-band"]);
  });
});

describe("check-surfaces: the passing shapes", () => {
  it("passes the tint, the surface, theme declarations and a surface band with hairlines", () => {
    assert.deepEqual(checkCss(".x { background: var(--ld-tint); }"), []);
    assert.deepEqual(checkCss(".x:hover { background: var(--ld-hover); }"), []);
    assert.deepEqual(checkCss(".dark { --surface-secondary: oklch(0.255 0.008 125); }"), []);
    assert.deepEqual(
      checkCss(".x-bar { border-block: 1px solid var(--separator); background: var(--surface); }"),
      [],
    );
    assert.deepEqual(checkCss(".ld-browser.fr-tray { box-shadow: 0 0 0 1px var(--border); }"), []);
    assert.deepEqual(checkCss(".x { color: var(--default-foreground); }"), []);
  });

  it("passes the tint hover, the selected look, a bordered surface and statements on a surface", () => {
    assert.deepEqual(
      checkCss(".r[data-hovered] { box-shadow: inset 0 0 0 999px var(--ld-hover); }"),
      [],
    );
    assert.deepEqual(
      checkCss(".t[data-selected] { background: var(--ld-tint); border-color: var(--lit-edge); }"),
      [],
    );
    assert.deepEqual(
      checkCss(".c { background: var(--surface); box-shadow: 0 0 0 1px var(--border); }"),
      [],
    );
    assert.deepEqual(
      checkCss(".c { background: var(--surface); border-bottom: 1px solid var(--separator); }"),
      [],
      "a hairline under a surface's head",
    );
    assert.deepEqual(
      checkCss(
        ".says { display: grid; grid-template-columns: repeat(3, 1fr); } .says > li { border: 1px solid var(--border); background: var(--surface); }",
      ),
      [],
    );
    assert.deepEqual(
      checkCss(
        ".rows { display: flex; } .rows > li { border-bottom: 1px solid var(--separator); }",
      ),
      [],
      "rows stacked in one column (inside the surface their parent draws)",
    );
    assert.deepEqual(
      checkCss(
        ".says { display: grid; grid-template-columns: repeat(2, 1fr); } .says > li { border-top: 1px solid var(--separator); } .says > li { border-top: 0; }",
      ),
      [],
      "a later rule that drops the hairline wins",
    );
    assert.deepEqual(
      checkCss(
        ".c { background: var(--surface); } .c.tray { background: var(--ld-tint); box-shadow: inset 0 0 0 1px var(--separator); }",
      ),
      [],
      "a rule's own tint fill wins over the surface of another rule",
    );
    assert.deepEqual(
      checkCss(
        ".c { background: var(--surface); } .c { border-bottom: 1px solid; border-color: var(--separator); }",
      ),
      [],
      "one side's hairline coloured by border-color is a row rule",
    );
    assert.deepEqual(
      checkCss(
        ".l { display: grid; grid-template-columns: minmax(0, 1fr); } .l li { border-top: 1px solid var(--separator); }",
      ),
      [],
      "one column of rows",
    );
    assert.equal(multiColumn({ "grid-template-columns": "[a] 1fr [b] 2fr" }), true);
    assert.equal(multiColumn({ "grid-template-columns": "repeat(1, 1fr)" }), false);
    assert.equal(multiColumn({ "grid-template-columns": "repeat(2, 1fr 2fr)" }), true);
    assert.equal(multiColumn({ "grid-template-columns": "none" }), false);
    assert.deepEqual(checkCss(".dark { --default-hover: oklch(0.3 0 0); }"), [], "a theme token");
  });

  it("passes points on a ListGroup and a list its own stylesheet styles", () => {
    const f = "components/land/sections/x.tsx";
    const on = `<ListGroup className="ld-points">
            {points.map((p) => (
              <li key={p.title}>
                <h3 className="ld-h4">{p.title}</h3>
              </li>
            ))}
          </ListGroup>`;
    assert.deepEqual(checkTsx(on, f), []);
    const styled = `<ul className="mod-says">
            <li><h3>One</h3></li>
          </ul>`;
    assert.deepEqual(checkTsx(styled, f, classesOf([".mod-says > li { padding: 24px; }"])), []);
    const links = `<ul className="flex gap-2">
            <li><a href="/a">A</a></li>
          </ul>`;
    assert.deepEqual(checkTsx(links, f), [], "a list of links holds no heading");
  });

  it("passes the BrandBand itself and leaves generated captures alone", () => {
    assert.deepEqual(
      checkTsx('<section data-ld-lime-slab="" id={id}>', "components/land/kit/brand-band.tsx"),
      [],
    );
    const generated =
      "/* GENERATED by apps/web/scripts/land-live.mjs */\n.axl .c { background: var(--surface-secondary); }";
    assert.equal(isGenerated(generated), true);
    assert.deepEqual(checkCss(generated), []);
  });
});

describe("check-surfaces: apps/web", () => {
  it("has no grey cell, hover or wash, tray bezel, ruled group, hairline-edged surface, bare point list or stray lime band", () => {
    const problems = scan(web);
    assert.deepEqual(
      problems.map((p) => `${p.file}:${p.line} ${p.rule} ${p.text}`),
      [],
    );
  });

  it("is wired into the web lint", () => {
    const pkg = JSON.parse(read("package.json"));
    assert.match(pkg.scripts.lint, /node scripts\/check-surfaces\.mjs/);
  });

  it("draws every lime slab through BrandBand", () => {
    const band = read("components/land/kit/brand-band.tsx");
    assert.match(band, /data-ld-lime-slab=""/);
    for (const f of [
      "components/land/sections/core.tsx",
      "components/land/sections/home/home-cta.tsx",
      "components/land/sections/modules/end.tsx",
    ]) {
      assert.match(read(f), /<BrandBand\b/, f);
    }
  });
});

describe("the ladder's tokens (no browser: read from the stylesheets)", () => {
  const land = read("styles/land.css");
  it("the light surface is one edge with no shadow", () => {
    const light = /:root,\s*\.light,\s*\[data-theme="light"\]\s*\{([^}]*)\}/.exec(land)?.[1] ?? "";
    const token = /--surface-shadow:([^;]*);/.exec(light)?.[1] ?? "";
    assert.match(token, /0 0 0 1px var\(--border\)/);
    assert.doesNotMatch(token, /0 1px 2px/);
  });

  it("the tint mixes the accent's soft tone into the surface, in both themes", () => {
    const block = /--ld-tint:([^;]*);/.exec(land)?.[1] ?? "";
    assert.match(block, /var\(--accent-soft\)/);
    assert.match(block, /var\(--surface\)/);
    assert.match(land, /\.dark,\s*\[data-theme="dark"\]\s*\{\s*--ld-tint:/);
  });

  it("dark keeps the ground and the surface a visible step apart", () => {
    const theme = read("../../packages/figentra/theming/css/theme.css");
    const ground = Number(/\.dark[^{]*\{[^}]*?--background:\s*oklch\(([\d.]+)/s.exec(theme)?.[1]);
    const surface = Number(
      /\.dark,\s*\[data-theme="dark"\]\s*\{\s*--surface:\s*oklch\(([\d.]+)/.exec(land)?.[1],
    );
    assert.ok(surface - ground >= 0.05, `dark ground ${ground} vs surface ${surface}`);
  });

  it("the frame tray draws nothing extra and the frame has one soft shadow", () => {
    assert.doesNotMatch(land, /\.fr-tray\s*\{/);
    const shadow = /--fr-shadow:([^;]*);/.exec(land)?.[1] ?? "";
    assert.equal(shadow.split("),").length, 1, "one shadow");
  });
});
