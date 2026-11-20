import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  loopPeriod,
  pickScene,
  placeCard,
  ringRect,
  scenePlaying,
  StoryScene,
  trapTarget,
  type SceneProps,
} from "./index";

const css = readFileSync(new URL("../../css/parts.css", import.meta.url), "utf8");
const rule = (selector: string): string => {
  const at = css.indexOf(`${selector} {`);
  expect(at, `a rule for ${selector}`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("}", at));
};

const viewport = { w: 1280, h: 800 };
const card = { w: 352, h: 160 };

describe("Spotlight geometry", () => {
  it("the ring is the target grown by the padding, kept inside the viewport", () => {
    expect(ringRect({ x: 100, y: 100, w: 50, h: 20 }, 6, viewport)).toEqual({
      x: 94,
      y: 94,
      w: 62,
      h: 32,
    });
    expect(ringRect({ x: 2, y: 2, w: 50, h: 20 }, 6, viewport)).toEqual({
      x: 0,
      y: 0,
      w: 58,
      h: 28,
    });
    expect(ringRect({ x: 1270, y: 790, w: 40, h: 40 }, 6, viewport)).toEqual({
      x: 1264,
      y: 784,
      w: 16,
      h: 16,
    });
  });

  it("the card goes below when there is room, above when not, then to the side", () => {
    const top = placeCard({ x: 600, y: 40, w: 100, h: 30 }, card, viewport);
    expect(top.placement).toBe("below");
    const bottom = placeCard({ x: 600, y: 740, w: 100, h: 30 }, card, viewport);
    expect(bottom.placement).toBe("above");
    expect(bottom.y + card.h).toBeLessThanOrEqual(740 - 12 + 1);
    const tall = placeCard({ x: 40, y: 20, w: 100, h: 760 }, card, viewport);
    expect(tall.placement).toBe("end");
    expect(tall.x).toBeGreaterThanOrEqual(140);
  });

  it("the end side is the left in a right-to-left page", () => {
    const ring = { x: 600, y: 20, w: 100, h: 760 };
    const ltr = placeCard(ring, card, viewport, { prefer: "end" });
    const rtl = placeCard(ring, card, viewport, { prefer: "end", rtl: true });
    expect(ltr.x).toBeGreaterThanOrEqual(ring.x + ring.w);
    expect(rtl.x + card.w).toBeLessThanOrEqual(ring.x);
  });

  it("the card is never cut off, whatever the target", () => {
    for (const ring of [
      { x: 0, y: 0, w: 20, h: 20 },
      { x: 1260, y: 0, w: 20, h: 20 },
      { x: 0, y: 780, w: 20, h: 20 },
      { x: 1260, y: 780, w: 20, h: 20 },
      { x: 0, y: 0, w: 1280, h: 800 },
    ]) {
      const p = placeCard(ring, card, viewport);
      expect(p.x).toBeGreaterThanOrEqual(12);
      expect(p.y).toBeGreaterThanOrEqual(12);
      expect(p.x + card.w).toBeLessThanOrEqual(viewport.w - 12);
      expect(p.y + card.h).toBeLessThanOrEqual(viewport.h - 12);
    }
  });

  it("the focus trap wraps at both ends and starts at the right end", () => {
    expect(trapTarget(3, 2, false)).toBe(0);
    expect(trapTarget(3, 0, true)).toBe(2);
    expect(trapTarget(3, 1, false)).toBe(2);
    expect(trapTarget(3, -1, false)).toBe(0);
    expect(trapTarget(3, -1, true)).toBe(2);
    expect(trapTarget(0, 0, false)).toBe(-1);
  });
});

describe("StoryScene", () => {
  const Demo = ({ playing, cycle }: SceneProps) => (
    <div data-demo={`${playing}-${cycle}`}>scene</div>
  );

  it("a known key renders its scene; an unknown or empty key renders the picture only, never an error", () => {
    const registry = { register: Demo };
    expect(pickScene(registry, "register")).toBe(Demo);
    expect(pickScene(registry, "nope")).toBeNull();
    expect(pickScene(registry, null)).toBeNull();
    expect(pickScene(registry, "toString")).toBeNull();
    const known = renderToStaticMarkup(<StoryScene registry={registry} scene="register" />);
    expect(known).toContain('data-scene="register"');
    expect(known).toContain("scene");
    const unknown = renderToStaticMarkup(
      <StoryScene picture={<i>picture</i>} registry={registry} scene="nope" />,
    );
    expect(unknown).toContain("<i>picture</i>");
    expect(unknown).not.toContain("data-scene");
  });

  it("the frame is decoration: hidden from assistive tech and inert", () => {
    const html = renderToStaticMarkup(<StoryScene registry={{}} scene={null} />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("inert");
    expect(html).toContain('class="story-scene"');
  });

  it("plays only on screen, with the page visible and motion allowed; the loop is at least 3 s and never under reduced motion", () => {
    expect(scenePlaying({ inView: true, pageVisible: true, reducedMotion: false })).toBe(true);
    expect(scenePlaying({ inView: false, pageVisible: true, reducedMotion: false })).toBe(false);
    expect(scenePlaying({ inView: true, pageVisible: false, reducedMotion: false })).toBe(false);
    expect(scenePlaying({ inView: true, pageVisible: true, reducedMotion: true })).toBe(false);
    expect(loopPeriod(9000, false)).toBe(9000);
    expect(loopPeriod(1000, false)).toBe(3000);
    expect(loopPeriod(9000, true)).toBeNull();
    expect(loopPeriod(0, false)).toBeNull();
    expect(loopPeriod(null, false)).toBeNull();
  });
});

describe("css (T)", () => {
  it("the scene frame: one edge on the surface, nothing clickable inside", () => {
    const frame = rule(".story-scene");
    expect(frame).toContain("border: 1px solid var(--border)");
    expect(frame).toContain("background-color: var(--surface)");
    expect(frame).toContain("pointer-events: none");
  });

  it("the ring's shadow is the dim and the card is a surface with one edge and the one soft shadow", () => {
    expect(rule(".spotlight__ring")).toContain("0 0 0 9999px");
    expect(rule(".spotlight__ring")).toContain("0 0 0 2px var(--accent)");
    const c = rule(".spotlight__card");
    expect(c).toContain("border: 1px solid var(--border)");
    expect(c).toContain("box-shadow: var(--overlay-shadow)");
    expect(c).toContain("min(22rem, calc(100vw - 1.5rem))");
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\) \{\s*\.spotlight__ring \{\s*transition: none/,
    );
  });
});
