import { readFileSync } from "node:fs";
import { join } from "node:path";

import { sport } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { PROGRAMMES, programmeOf, type Programme } from "@/src/functions/programme.function";

import { programmeTone } from "../programme-tone";

const PROGRAMME_KEYS = Object.keys(PROGRAMMES) as Programme[];

describe("programmeTone", () => {
  it("takes the programme from the sport registry's mapping", () => {
    expect(programmeTone("football").programme).toBe(programmeOf("football"));
    expect(programmeTone("swimming").programme).toBe("aquatic");
    expect(programmeTone("karate").programme).toBe("combat");
    expect(programmeTone("tennis").programme).toBe("individual");
  });

  it("every known sport gets a tone of its own programme", () => {
    for (const key of ["football", "basketball", "swimming", "tennis", "karate", "generic"]) {
      expect(sport(key).key).toBe(key);
      const tone = programmeTone(key);
      expect(tone.programme).toBe(programmeOf(key));
      expect(tone.stripe).toBe(PROGRAMMES[tone.programme as Programme].solid);
    }
  });

  it("accepts a programme name as the key", () => {
    for (const p of PROGRAMME_KEYS) expect(programmeTone(p).programme).toBe(p);
  });

  it("academy-wide (no key) takes the accent", () => {
    for (const none of [undefined, null, "", "  "]) {
      const tone = programmeTone(none);
      expect(tone.programme).toBeNull();
      expect(tone.stripe).toBe("bg-accent");
      expect(tone.colorVar).toBe("--color-accent");
    }
  });

  it("an unknown sport sorts under Community, like the rest of the app", () => {
    expect(programmeTone("underwater-hockey").programme).toBe("community");
  });

  it("returns the four tokens, as static Uniwind class names", () => {
    for (const p of [...PROGRAMME_KEYS, undefined]) {
      const tone = programmeTone(p);
      expect(tone.stripe).toMatch(/^bg-[a-z-]+$/);
      expect(tone.poster).toMatch(/^bg-[a-z-]+\/\d+$/);
      expect(tone.ring).toMatch(/^border-[a-z-]+$/);
      expect(tone.soft).toMatch(/^bg-[a-z-]+$/);
    }
  });

  it("uses only tokens that exist in the app theme", () => {
    const css = readFileSync(join(__dirname, "..", "..", "..", "styles", "global.css"), "utf8");
    for (const p of PROGRAMME_KEYS) {
      expect(css).toContain(`--color-programme-${p}:`);
      expect(css).toContain(`--color-programme-${p}-soft:`);
    }
    for (const p of PROGRAMME_KEYS) {
      const tone = programmeTone(p);
      expect(tone.colorVar).toBe(`--color-programme-${p}`);
      expect(tone.stripe).toBe(`bg-programme-${p}`);
      expect(tone.soft).toBe(`bg-programme-${p}-soft`);
      expect(tone.onSoft).toBe(`text-programme-${p}-soft-foreground`);
      expect(css).toContain(`--color-programme-${p}-soft-foreground:`);
    }
  });

  it("gives each programme a different tone", () => {
    const stripes = new Set(PROGRAMME_KEYS.map((p) => programmeTone(p).stripe));
    expect(stripes.size).toBe(PROGRAMME_KEYS.length);
  });
});
