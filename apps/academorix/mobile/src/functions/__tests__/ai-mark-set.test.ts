/**
 * The Academorix AI files in `@academorix/brand` (`ai.css`, `assets/ai/*.svg`) are drawn here from
 * `ai-mark.ts`, the AI look's only source, so they can never drift from what the apps draw. To
 * redraw after a change:
 *
 *   UPDATE_AI_MARK=1 pnpm --filter @academorix/mobile exec vitest run lib/ai-mark-set
 *
 * It lives in this package for the same reason as `illustration-set.test.ts`: the brand package
 * has no test runner of its own and this one already depends on it. The contrast pairs are gated
 * in `packages/figentra/theming/__tests__/status-contrast.test.ts`.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AI_MARK_BALL,
  AI_MARK_BARS,
  AI_MARK_LEAN,
  AI_MARK_SIZE,
  AI_MOTION,
  AI_TOKENS,
  AI_TOKEN_ORDER,
  aiColours,
  aiMarkSvg,
  type AiTheme,
} from "@academorix/brand/ai-mark";
import { describe, expect, it } from "vitest";

const BRAND = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "packages",
  "academorix",
  "brand",
);
const ASSET_DIR = join(BRAND, "assets/ai");
const AI_CSS = join(BRAND, "assets/css/ai.css");
const UPDATE = process.env.UPDATE_AI_MARK === "1";

const THEMES = ["light", "dark"] as const;
const LEAN_DEG = -12;

function aiCss(): string {
  const block = (theme: AiTheme) =>
    AI_TOKEN_ORDER.map((t) => `  --ai-${t}: ${AI_TOKENS[theme][t].css};`).join("\n");
  const { streak, sweep, edgeWidth } = AI_MOTION;
  const low = `transform: scaleX(${streak.fromScaleX});\n    opacity: ${streak.fromOpacity};`;
  return `/*
 * The Academorix AI look (apps/academorix/docs/src/internal/standards/ui.md, "Academorix AI"). Generated from ai-mark.ts by
 * apps/academorix/mobile/src/functions/__tests__/ai-mark-set.test.ts; do not edit by hand. Import after tokens.css. These are
 * brand colours: an academy's accent never replaces them, like the logo.
 */
:root,
.light,
[data-theme="light"] {
${block("light")}
}

.dark,
[data-theme="dark"] {
${block("dark")}
}

:root {
  --ai-edge-width: ${edgeWidth}px;
  --ai-sweep-angle: ${sweep.angleDeg}deg;
  --ai-sweep-duration: ${sweep.durationMs}ms;
  --ai-sweep-ease: var(--ease-burst);
  --ai-streak-duration: ${streak.durationMs}ms;
  --ai-streak-stagger: ${streak.staggerMs}ms;
  --ai-streak-ease: var(--ease-burst);
}

/* Thinking: the bars streak towards the ball, one after another; the ball stays. */
@keyframes ai-streak {
  0%,
  100% {
    ${low}
  }
  ${streak.peakAt * 100}% {
    transform: scaleX(1);
    opacity: 1;
  }
}

/* rtl-physical: the bars grow from their end nearest the ball, in the mark's own coordinates (a mirrored mark flips them with it) */
.ai-mark-bars > rect {
  transform-box: fill-box;
  transform-origin: right center;
}

.ai-thinking .ai-mark-bars > rect {
  animation: ai-streak var(--ai-streak-duration) var(--ai-streak-ease) infinite;
}

.ai-thinking .ai-mark-bars > rect:nth-child(2) {
  animation-delay: var(--ai-streak-stagger);
}

.ai-thinking .ai-mark-bars > rect:nth-child(3) {
  animation-delay: calc(var(--ai-streak-stagger) * 2);
}

/*
 * The AiAction edge: a thin edge around a surface-coloured control, never a fill. The wrapper sets
 * data-sweep on first appearance and on hover or focus, and removes it on animationend; after the
 * person has used the action it stops setting it. Otherwise the edge is still.
 */
@keyframes ai-sweep {
  from {
    background-position: 100% 0;
  }
  to {
    background-position: 0 0;
  }
}

.ai-edge {
  --ai-sweep-slant: var(--ai-sweep-angle);
  padding: var(--ai-edge-width);
  border-radius: calc(var(--radius) + var(--ai-edge-width));
  background-color: var(--ai-edge);
  background-image: linear-gradient(
    var(--ai-sweep-slant),
    var(--ai-edge) 0% 36%,
    var(--ai-ink) 46%,
    var(--ai-glint) 50%,
    var(--ai-ink) 54%,
    var(--ai-edge) 64% 100%
  );
  background-size: 320% 100%;
  background-position: 0 0;
}

.ai-edge[data-sweep] {
  animation: ai-sweep var(--ai-sweep-duration) var(--ai-sweep-ease) 1 both;
}

/* Right-to-left: the highlight leans the other way and travels with the reading direction. */
.ai-edge:dir(rtl) {
  --ai-sweep-slant: calc(180deg - var(--ai-sweep-angle));
}

.ai-edge[data-sweep]:dir(rtl) {
  animation-direction: reverse;
}

@media (prefers-reduced-motion: reduce) {
  .ai-edge,
  .ai-edge[data-sweep] {
    animation: none;
    background: var(--ai-edge-still);
  }

  .ai-thinking .ai-mark-bars > rect {
    animation: none;
  }
}
`;
}

/** Night: Volt on Night. Paper: the readable grass-volt. Volt: graphite on a Volt ground. */
const GROUNDS = {
  night: AI_TOKENS.dark.ink.value,
  paper: AI_TOKENS.light.ink.value,
  volt: AI_TOKENS.light["on-volt"].value,
} as const;

function files(): Map<string, string> {
  const out = new Map<string, string>();
  for (const [ground, colour] of Object.entries(GROUNDS))
    for (const mirrored of [false, true])
      out.set(
        join(ASSET_DIR, `ai-mark-${ground}${mirrored ? "-rtl" : ""}.svg`),
        `${aiMarkSvg({ colour, mirrored, label: "Academorix AI" })}\n`,
      );
  out.set(AI_CSS, aiCss());
  return out;
}

/** A point of a bar after the group transform (`skewX(-12) translate(3 0)`: translate, then skew). */
const leaned = (x: number, y: number) => x + 3 + Math.tan((LEAN_DEG * Math.PI) / 180) * y;

describe("Academorix AI mark in @academorix/brand", () => {
  it("is the agreed drawing: three speed bars trailing a ball", () => {
    expect(AI_MARK_LEAN).toBe("skewX(-12) translate(3 0)");
    expect(AI_MARK_BARS.map((b) => b.attrs)).toEqual([
      { x: 3, y: 6.4, width: 9, height: 2.4, rx: 1.2 },
      { x: 0.5, y: 10.8, width: 12, height: 2.4, rx: 1.2 },
      { x: 5, y: 15.2, width: 7, height: 2.4, rx: 1.2 },
    ]);
    expect(AI_MARK_BALL.attrs).toEqual({ cx: 18.5, cy: 12, r: 4.2 });
    // Unequal lengths, the longest on the ball's line.
    const widths = AI_MARK_BARS.map((b) => b.attrs.width!);
    expect(new Set(widths).size).toBe(3);
    expect(Math.max(...widths)).toBe(AI_MARK_BARS[1]!.attrs.width);
    expect(AI_MARK_BARS[1]!.attrs.y! + AI_MARK_BARS[1]!.attrs.height! / 2).toBe(
      AI_MARK_BALL.attrs.cy,
    );
  });

  it("stays inside its box once leaned, and the bars never touch the ball", () => {
    const ballLeft = AI_MARK_BALL.attrs.cx! - AI_MARK_BALL.attrs.r!;
    for (const { attrs: a } of AI_MARK_BARS) {
      const corners = [
        leaned(a.x!, a.y!),
        leaned(a.x!, a.y! + a.height!),
        leaned(a.x! + a.width!, a.y!),
        leaned(a.x! + a.width!, a.y! + a.height!),
      ];
      expect(Math.min(...corners)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...corners)).toBeLessThan(ballLeft);
      expect(a.y! + a.height!).toBeLessThanOrEqual(AI_MARK_SIZE);
    }
    expect(AI_MARK_BALL.attrs.cx! + AI_MARK_BALL.attrs.r!).toBeLessThanOrEqual(AI_MARK_SIZE);
  });

  it("keeps the agreed motion: a 900 ms streak with an 80 ms stagger, one 1.5 px edge", () => {
    expect(AI_MOTION.streak).toMatchObject({ durationMs: 900, staggerMs: 80, fromScaleX: 0.3 });
    expect(AI_MOTION.streak.ease).toEqual([0.16, 1, 0.3, 1]);
    expect(AI_MOTION.edgeWidth).toBe(1.5);
    expect(AI_MOTION.sweep.angleDeg).toBe(90 - LEAN_DEG);
  });

  it("uses brand primitives only, never a tenant role", () => {
    for (const theme of THEMES)
      for (const t of AI_TOKEN_ORDER) {
        const css: string = AI_TOKENS[theme][t].css;
        for (const v of css.match(/var\(--[a-z0-9-]+\)/g) ?? [])
          expect([
            "var(--grass-volt)",
            "var(--volt)",
            "var(--volt-100)",
            "var(--graphite)",
          ]).toContain(v);
      }
    // The mark is grass-volt on Paper and Volt on Night: Volt is never a line on a light ground.
    expect(AI_TOKENS.light.ink.css).toBe("var(--grass-volt)");
    expect(AI_TOKENS.dark.ink.css).toBe("var(--volt)");
  });

  it("draws the files from one colour each, mirrored for right-to-left, no gradient or text", () => {
    for (const [path, svg] of files()) {
      if (!path.endsWith(".svg")) continue;
      const colours = new Set(svg.match(/#[0-9A-Fa-f]{6}\b/g));
      expect(colours.size, path).toBe(1);
      expect(svg, path).toContain("skewX(-12)");
      expect(svg, path).toContain('aria-label="Academorix AI"');
      expect(svg, path).not.toMatch(/gradient|filter|<image|<text|href=/i);
      expect(svg.includes("scale(-1 1)"), path).toBe(path.endsWith("-rtl.svg"));
    }
    expect(aiMarkSvg()).toContain('fill="currentColor"');
    expect(aiMarkSvg()).toContain('aria-hidden="true"');
    expect(Object.values(aiColours("dark"))).toContain(GROUNDS.night);
  });

  it("matches the files in the brand package", () => {
    const want = files();
    if (UPDATE) {
      mkdirSync(ASSET_DIR, { recursive: true });
      for (const [path, body] of want) writeFileSync(path, body);
    }
    for (const [path, body] of want) {
      expect(existsSync(path), path).toBe(true);
      expect(readFileSync(path, "utf8"), path).toBe(body);
    }
    const onDisk = readdirSync(ASSET_DIR).map((f) => join(ASSET_DIR, f));
    expect(onDisk.sort()).toEqual([...want.keys()].filter((p) => p.startsWith(ASSET_DIR)).sort());
  });
});
