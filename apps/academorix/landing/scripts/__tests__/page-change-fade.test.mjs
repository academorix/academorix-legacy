/*
 * Pins for the landing's page-change fade (ui.md 5g.3 "Landing navigation", ACA-2943). A press on
 * a footer link showed no fade: React animates a leaving `<ViewTransition>` only when part of it is
 * in the viewport, and from the footer the page's content is all above the screen. The footer now
 * leaves with the old page (shell/page-nav.tsx `PageExit`). These pins read source and CSS, so an
 * edit that undoes the fix fails here:
 *   - `PageExit` is keyed by the path, fades out with the page-change type only, never enters, and
 *     swaps at once under reduced motion;
 *   - the shell wraps the footer in it, outside `<main>` (the footer stays the page's contentinfo);
 *   - the `ld-page-out` animation it names exists in land.css;
 *   - next.config.mjs sets no `experimental.viewTransition` (removed in Next 16.3: View Transitions
 *     work in the App Router without it), and the site carries no wheel-smoothing library.
 * No network, no browser. Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (...p) => readFileSync(resolve(WEB, ...p), "utf8");

/** The body of the exported function `name` in `src`, up to the next top-level export. */
function exported(src, name) {
  const start = src.indexOf(`export function ${name}(`);
  assert.ok(start >= 0, `page-nav.tsx exports no ${name}`);
  const next = src.indexOf("\nexport ", start + 1);
  return src.slice(start, next < 0 ? undefined : next);
}

describe("the footer leaves with the old page (ACA-2943)", () => {
  const nav = read("src/components/land/shell/page-nav.tsx");

  it("PageExit is a ViewTransition keyed by the page's path", () => {
    const body = exported(nav, "PageExit");
    assert.match(body, /const path = usePagePath\(\)/);
    assert.match(body, /<ViewTransition\s[^>]*key=\{path\}/s);
  });

  it("it fades out only on a page change, never enters, and is off under reduced motion", () => {
    const body = exported(nav, "PageExit");
    assert.match(
      body,
      /exit=\{reduced \? "none" : \{ \[PAGE_NAV\]: "ld-page-out", default: "none" \}\}/,
    );
    assert.match(body, /enter="none"/);
    assert.match(body, /default="none"/);
    assert.match(body, /update="none"/);
    assert.match(body, /share="none"/);
  });

  it("the shell wraps the footer in it, after <main> and outside it", () => {
    const shell = read("src/components/land/shell/root-shell.tsx");
    assert.match(shell, /import \{[^}]*\bPageExit\b[^}]*\} from "\.\/page-nav"/);
    const mainEnd = shell.indexOf("</main>");
    const wrap = shell.search(/<PageExit>\s*(\{\/\*[\s\S]*?\*\/\}\s*)?<LandFooter\b/);
    assert.ok(
      mainEnd > 0 && wrap > mainEnd,
      "the footer is not wrapped in <PageExit> after </main>",
    );
    assert.match(shell.slice(wrap), /<LandFooter[\s\S]*?\/>\s*<\/PageExit>/);
    assert.equal(shell.match(/<LandFooter\b/g)?.length, 1, "one footer in the shell");
  });

  it("the main content keeps its own cross-fade", () => {
    const body = exported(nav, "PageTransition");
    assert.match(
      body,
      /enter=\{reduced \? "none" : \{ \[PAGE_NAV\]: "ld-page-in", default: "none" \}\}/,
    );
    assert.match(
      body,
      /exit=\{reduced \? "none" : \{ \[PAGE_NAV\]: "ld-page-out", default: "none" \}\}/,
    );
  });

  it("land.css draws ld-page-out as a 160 ms fade, and none under reduced motion", () => {
    const css = read("src", "styles", "land.css");
    assert.match(
      css,
      /::view-transition-old\(\.ld-page-out\)\s*\{\s*animation: ld-page-out calc\(var\(--motion-instant\) \* 2\)/,
    );
    assert.match(css, /@keyframes ld-page-out\s*\{\s*to\s*\{\s*opacity: 0;/);
    assert.match(
      css,
      /prefers-reduced-motion: reduce\)\s*\{\s*::view-transition-old\(\.ld-page-out\),\s*::view-transition-new\(\.ld-page-in\)\s*\{\s*animation: none;/,
    );
  });
});

describe("no config flag, no scroll-jacking", () => {
  it("next.config.mjs sets no experimental.viewTransition (removed in Next 16.3)", () => {
    assert.doesNotMatch(read("next.config.mjs"), /viewTransition/);
  });

  it("the site depends on no wheel-smoothing library and never smooths <html> scrolling", () => {
    const pkg = JSON.parse(read("package.json"));
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    for (const lib of ["lenis", "@studio-freight/lenis", "locomotive-scroll", "smooth-scrollbar"])
      assert.ok(!deps.includes(lib), `${lib} is a dependency of apps/academorix/landing`);
    assert.doesNotMatch(read("src", "styles", "land.css"), /(^|[\s{;])scroll-behavior:\s*smooth/m);
  });
});
