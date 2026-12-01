import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  ArrowLink,
  Callout,
  FeatureThumb,
  headerModeFor,
  heroStep,
  HeaderToneProvider,
  ImmersiveHero,
  LogoMarquee,
  ProofPoints,
} from "../index";

const css = readFileSync(new URL("../../../../assets/css/parts.css", import.meta.url), "utf8");
const rule = (selector: string): string => {
  const at = css.indexOf(`${selector} {`);
  expect(at, `a rule for ${selector}`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("}", at));
};

describe("ArrowLink (C3)", () => {
  it("is a link with the text and a decorative arrow, no colour class", () => {
    const html = renderToStaticMarkup(<ArrowLink href="/demo">Book a demo</ArrowLink>);
    expect(html).toContain('class="arrow-link"');
    expect(html).toContain('<span class="arrow-link__text">Book a demo</span>');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toMatch(/text-accent|text-link|hover:/);
  });

  it("opens a new tab safely when external", () => {
    const html = renderToStaticMarkup(
      <ArrowLink external href="https://status.academorix.com">
        Status
      </ArrowLink>,
    );
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("css: the arrow moves 4 px in 150 ms ease-out, mirrored in Arabic, the underline has a 4 px offset, colour unchanged", () => {
    expect(rule(".arrow-link__arrow")).toContain("transition: translate 150ms ease-out");
    expect(rule(".arrow-link__text")).toContain("text-underline-offset: 4px");
    expect(css).toMatch(
      /\.arrow-link:is\(:hover, :focus-visible\) \.arrow-link__arrow \{\s*translate: 4px 0;/,
    );
    expect(css).toMatch(
      /\[dir="rtl"\] \.arrow-link:is\(:hover, :focus-visible\) \.arrow-link__arrow,[\s\S]*?translate: -4px 0;/,
    );
    expect(css).toMatch(/\[dir="rtl"\] \.arrow-link__arrow > svg[\s\S]*?scaleX\(-1\)/);
    // The colour never changes on hover or focus (colour is never the only signal).
    const hover = css.slice(
      css.indexOf(".arrow-link:is(:hover, :focus-visible) .arrow-link__text"),
    );
    expect(hover.slice(0, hover.indexOf("}"))).not.toMatch(/(^|[\s;])color:/);
  });

  it("css: reduced motion keeps the underline only (no move)", () => {
    const reduced = css.slice(
      css.indexOf("@media (prefers-reduced-motion: reduce) {\n    .arrow-link__arrow"),
    );
    expect(reduced).toContain("transition: none");
    expect(reduced).toContain("translate: 0 0");
  });
});

describe("Callout (C4)", () => {
  it("is one family: the same markup for every tone, an icon and a role", () => {
    const marks = (["info", "warning", "danger", "success"] as const).map((tone) =>
      renderToStaticMarkup(
        <Callout title="Heads up" tone={tone}>
          Body
        </Callout>,
      ),
    );
    for (const [i, tone] of ["info", "warning", "danger", "success"].entries()) {
      expect(marks[i]).toContain(`callout callout--${tone}`);
      expect(marks[i]).toContain('role="note"');
      expect(marks[i]).toContain('class="callout__icon');
      expect(marks[i]).toContain("Heads up");
    }
  });

  it("css: one radius, padding and edge rule for all tones; the tone only changes two variables", () => {
    const base = rule(".callout");
    expect(base).toContain("border-radius: var(--radius-surface-size");
    expect(base).toContain("padding: 0.75rem 1rem");
    for (const tone of ["info", "warning", "danger", "success"])
      expect(rule(`.callout--${tone}`)).toMatch(/--callout-tone:[\s\S]*--callout-tint:/);
  });
});

describe("the header over a hero (B1)", () => {
  it("is over the hero while the hero extends below the header line, solid after", () => {
    expect(headerModeFor(600, 64)).toBe("over-hero");
    expect(headerModeFor(65, 64)).toBe("over-hero");
    expect(headerModeFor(64, 64)).toBe("solid");
    expect(headerModeFor(-200, 64)).toBe("solid");
  });

  it("css: transparent over a hero, the sub-bar follows the bar, solid in the page theme after, never grey", () => {
    expect(css).toContain('[data-header-mode="over-hero"] [data-header-subbar]');
    const over = css.slice(css.indexOf('[data-header-mode="over-hero"],'));
    expect(over.slice(0, over.indexOf("}"))).toContain("background-color: transparent");
    const solid = css.slice(css.indexOf('[data-header-mode="solid"],'));
    expect(solid.slice(0, solid.indexOf("}"))).toContain("background-color: var(--background)");
    expect(css).not.toMatch(/data-header-subbar\][^}]*surface-secondary/);
  });
});

describe("ImmersiveHero (G)", () => {
  it("renders full bleed with its tone, the final still frame by default, the copy on the grid", () => {
    const html = renderToStaticMarkup(
      <HeaderToneProvider initialTone="dark">
        <ImmersiveHero stage={<i {...heroStep(2)} />} tone="dark">
          <h1>Your data stays in the UAE</h1>
        </ImmersiveHero>
      </HeaderToneProvider>,
    );
    expect(html).toContain('class="immersive-hero"');
    expect(html).toContain('data-hero-tone="dark"');
    // No script, no state change: the final frame, so nothing is hidden.
    expect(html).toContain('data-state="final"');
    expect(html).toContain('data-hero-step="2"');
    expect(html).toContain("--hero-step:2");
    expect(html).toContain('class="immersive-hero__copy"');
  });

  it("css: starts under the header, steps hidden only while idle, reduced motion forces the final frame", () => {
    expect(rule(".immersive-hero")).toContain("margin-block-start: calc(-1 * var(--header-h))");
    expect(css).toMatch(/\[data-state="idle"\] \[data-hero-step\] \{\s*opacity: 0;/);
    const reduced = css.slice(
      css.indexOf("@media (prefers-reduced-motion: reduce) {\n    .immersive-hero"),
    );
    expect(reduced).toContain("opacity: 1 !important");
    expect(reduced).toContain("animation: none !important");
  });
});

describe("segmented groups (C1) and triggers (C2)", () => {
  it("css: the inner radius is the outer minus a 3 px inset, padding all round", () => {
    expect(css).toContain("--seg-inset: 3px");
    const group = rule("[data-segmented],\n  .segment");
    expect(group).toContain("--seg-inner: max(0px, calc(var(--seg-outer) - var(--seg-inset)))");
    expect(group).toContain("padding: var(--seg-inset)");
  });

  it("css: every select-like trigger is the white surface with one edge, a stronger edge on hover, the accent ring when open, muted when disabled", () => {
    const triggers = [
      ".select__trigger",
      ".autocomplete__trigger",
      ".combo-box__input-group",
      ".date-input-group",
      ".date-picker__trigger",
      ".date-range-picker__trigger",
    ];
    for (const t of triggers) expect(css).toContain(`${t}`);
    expect(css).toMatch(/background-color: var\(--surface\);\s*border: 1px solid var\(--border\)/);
    expect(css).toMatch(/border-color: var\(--field-border, var\(--muted\)\)/);
    expect(css).toMatch(/border-color: var\(--focus\);\s*box-shadow: 0 0 0 2px color-mix/);
    expect(css).toMatch(/color: var\(--muted\);\s*opacity: 1/);
    expect(css).toMatch(/\.autocomplete__indicator\[data-open="true"\][\s\S]*?rotate\(180deg\)/);
  });
});

describe("LogoMarquee (I1)", () => {
  const items = [
    { id: "stripe", name: "Stripe", logo: <svg viewBox="0 0 1 1" /> },
    { id: "meta", name: "Meta", logo: <img alt="" src="/m.svg" />, href: "https://x.test" },
    { id: "later", name: "Later Pay", logo: <svg viewBox="0 0 1 1" />, coming: true },
  ];
  const html = renderToStaticMarkup(
    <LogoMarquee comingLabel="Coming" items={items} label="Works with" />,
  );

  it("is one row of real logos with accessible text, a Coming chip inline, and no letter avatar", () => {
    expect(html).toContain('aria-label="Works with"');
    for (const n of ["Stripe", "Meta", "Later Pay"]) expect(html).toContain(`aria-label="${n}"`);
    expect(html).toContain('<span class="logo-marquee__coming">Coming</span>');
    expect(html).toContain("--marquee-duration:40s");
    expect(html).not.toMatch(/avatar/i);
    // One row: a single rail holding the track and its seamless copy.
    expect(html.match(/logo-marquee__rail/g)).toHaveLength(1);
  });

  it("the loop copy is hidden from assistive tech and cannot take focus", () => {
    expect(html).toMatch(/<ul[^>]*aria-hidden="true"[^>]*data-copy="duplicate"/);
    expect(html).toMatch(/data-copy="duplicate"[^>]*inert|inert[^>]*data-copy="duplicate"/);
  });

  it("css: about 40 s, paused on hover and focus, faded edges, mirrored in Arabic, monochrome, still under reduced motion", () => {
    expect(css).toContain("--marquee-duration: 40s");
    expect(css).toMatch(
      /\.logo-marquee:is\(:hover, :focus-within\) \.logo-marquee__rail \{\s*animation-play-state: paused/,
    );
    expect(css).toMatch(
      /mask-image: linear-gradient\(to right, transparent, #000 8%, #000 92%, transparent\)/,
    );
    expect(css).toMatch(/--marquee-dir: -1/);
    expect(css).toMatch(/translateX\(calc\(var\(--marquee-dir\) \* -50%\)\)/);
    expect(css).toMatch(/filter: grayscale\(1\)/);
    const reduced = css.slice(
      css.indexOf("@media (prefers-reduced-motion: reduce) {\n    .logo-marquee {"),
    );
    expect(reduced).toContain("animation: none");
    expect(reduced).toContain('data-copy="duplicate"');
    expect(reduced).toContain("display: none");
  });
});

describe("FeatureThumb (I2)", () => {
  it("is a figure on the surface with ONE focal element, chips in the padding, and at most one fading edge", () => {
    const html = renderToStaticMarkup(
      <FeatureThumb chips={<span>Coming</span>} fade="bottom" label="The register">
        <div>One card</div>
      </FeatureThumb>,
    );
    expect(html).toContain('class="feature-thumb"');
    expect(html).toContain('data-has-chips="true"');
    expect(html).toContain('class="feature-thumb__chips"');
    expect(html).toContain('data-fade="bottom"');
    expect(html.match(/data-fade=/g)).toHaveLength(1);
    expect(html).toContain('aria-label="The register"');
  });

  it("css: white surface with one edge, 13 px miniature type, chips inside the frame, text ends in an ellipsis", () => {
    const thumb = rule(".feature-thumb");
    expect(thumb).toContain("background-color: var(--surface)");
    expect(thumb).toContain("border: 1px solid var(--border)");
    expect(thumb).toContain("font-size: 0.8125rem");
    expect(thumb).toContain("overflow: clip");
    expect(rule(".feature-thumb__chips")).toContain("inset-inline: 0.75rem");
    expect(rule(".feature-thumb__text")).toContain("text-overflow: ellipsis");
    expect(css).toMatch(
      /\.feature-thumb\[data-has-chips="true"\] \{\s*padding-block-start: 2\.75rem/,
    );
    // No grey band in the miniature.
    expect(thumb).not.toMatch(/surface-secondary|surface-tertiary/);
  });
});

describe("ProofPoints (M2)", () => {
  it("is a list: a decorative icon tile and the sentence as text, a check unless the point brings an icon", () => {
    const html = renderToStaticMarkup(
      <ProofPoints
        columns={2}
        items={[
          { text: "One owner and one due date per case" },
          { text: "Every change is logged" },
        ]}
        label="What a case guarantees"
      />,
    );
    expect(html).toContain('class="proof-points"');
    expect(html).toContain('data-columns="2"');
    expect(html).toContain('aria-label="What a case guarantees"');
    expect(html.match(/<li /g)).toHaveLength(2);
    expect(html.match(/class="proof-points__tile"/g)).toHaveLength(2);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("One owner and one due date per case");
    expect(html).toContain('<span class="proof-points__text">Every change is logged</span>');
  });

  it("four columns by default", () => {
    expect(renderToStaticMarkup(<ProofPoints items={[{ text: "A" }]} />)).toContain(
      'data-columns="4"',
    );
  });

  it("css: 20 px icon in a 32 px brand-tinted tile, body-size text never under 15 px, left-aligned, 1 / 2 / 4 columns", () => {
    const tile = rule(".proof-points__tile");
    expect(tile).toContain("inline-size: 2rem");
    expect(tile).toContain("block-size: 2rem");
    expect(tile).toMatch(/background-color: color-mix\(in oklch, var\(--accent\)/);
    expect(rule(".proof-points__icon")).toContain("inline-size: 1.25rem");
    const text = rule(".proof-points__text");
    expect(text).toContain("font-size: 1rem");
    const sizes = [...css.matchAll(/\.proof-points[^{]*\{[^}]*font-size:\s*([\d.]+)(rem|px)/g)];
    for (const [, n, unit] of sizes)
      expect(unit === "rem" ? Number(n) * 16 : Number(n)).toBeGreaterThanOrEqual(15);
    expect(rule(".proof-points__item")).toContain("text-align: start");
    expect(rule(".proof-points")).toContain("grid-template-columns: 1fr");
    expect(css).toMatch(
      /@media \(min-width: 40rem\) \{\s*\.proof-points \{\s*grid-template-columns: repeat\(2/,
    );
    expect(css).toMatch(/\.proof-points\[data-columns="4"\] \{\s*grid-template-columns: repeat\(4/);
  });
});
