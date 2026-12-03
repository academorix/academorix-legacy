/**
 * The Academorix AI states (`@academorix/brand/ai-states`) and the components that draw them, on
 * both apps (apps/academorix/docs/src/internal/standards/ui.md, "Academorix AI", points 3 and 6–8). The brand package has no
 * test runner, so the shared model is tested here (like `ai-mark-set.test.ts`). React Native
 * components can't render under this node runner, so the components are held to the model by
 * reading their source: every state reads its own words, and motion comes from the model.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AI_STATE_SPEC,
  AI_STATES,
  aiEdgeMotion,
  aiStateMotion,
  aiThinkingMotion,
  aiWorkingSeconds,
} from "@academorix/brand/ai-states";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..", "..", "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const en = JSON.parse(read("packages/figentra/i18n/assets/lang/en.json")) as Record<string, string>;

const STATUS_FILES = [
  "apps/academorix/mobile/src/components/ui/ai-status.tsx",
  "apps/academorix/console/src/components/platform/ai-status.tsx",
];

describe("AiStatus", () => {
  it("each state has its own words in the catalog and a non-colour icon", () => {
    for (const state of AI_STATES) {
      const spec = AI_STATE_SPEC[state];
      expect(spec.labelKey).toBe(`ai.status.${state}`);
      expect(en[spec.labelKey], state).toBeTruthy();
      expect(["mark", "check", "approval", "pause", "lock"]).toContain(spec.icon);
    }
    // Different states never share both tone and icon (colour is never the only signal).
    const looks = AI_STATES.map((s) => `${AI_STATE_SPEC[s].tone}/${AI_STATE_SPEC[s].icon}`);
    expect(new Set(looks).size).toBe(AI_STATES.length);
  });

  it("both apps' AiStatus read the words of every state from the catalog", () => {
    for (const file of STATUS_FILES) {
      const src = read(file);
      for (const state of AI_STATES)
        expect([file, src.includes(`t("ai.status.${state}"`)]).toEqual([file, true]);
      expect(src).toContain("aiStateMotion(");
    }
  });

  it("only working moves, and nothing moves under reduced motion", () => {
    for (const state of AI_STATES) {
      expect([state, aiStateMotion(state, true)]).toEqual([state, "still"]);
      expect([state, aiStateMotion(state, false)]).toEqual([
        state,
        state === "working" ? "sprint" : "still",
      ]);
    }
    expect(aiWorkingSeconds(1_000, 7_900)).toBe(6);
    expect(aiWorkingSeconds(5_000, 1_000)).toBe(0);
  });
});

describe("AiThinking", () => {
  it("sprints, and is still under reduced motion", () => {
    expect(aiThinkingMotion(false)).toBe("sprint");
    expect(aiThinkingMotion(true)).toBe("still");
    for (const file of [
      "apps/academorix/mobile/src/components/ui/ai-thinking.tsx",
      // The console's AiThinking re-exports the shared web kit's (05fee3deef, the R1 web-ui extraction).
      "packages/platform/web-ui/src/core/ai/ai-thinking.tsx",
    ])
      expect(read(file)).toContain('t("ai.status.thinking")');
  });
});

describe("AiAction edge", () => {
  it("sweeps once when asked, then rests; rests for good after use and under reduced motion", () => {
    expect(aiEdgeMotion({ used: false, reducedMotion: false, sweepPending: true })).toBe("sweep");
    expect(aiEdgeMotion({ used: false, reducedMotion: false, sweepPending: false })).toBe("still");
    expect(aiEdgeMotion({ used: true, reducedMotion: false, sweepPending: true })).toBe("still");
    expect(aiEdgeMotion({ used: false, reducedMotion: true, sweepPending: true })).toBe("still");
  });

  it("both wrappers take their motion from the model", () => {
    for (const file of [
      "apps/academorix/mobile/src/components/ui/ai-action.tsx",
      // The console's AiAction re-exports the shared web kit's (05fee3deef, the R1 web-ui extraction).
      "packages/platform/web-ui/src/core/ai/ai-action.tsx",
    ])
      expect(read(file)).toContain("aiEdgeMotion(");
  });
});

describe("AI draft label and the role line", () => {
  it("say what they are in the catalog", () => {
    expect(en["ai.draftLabel.text"]).toBe("AI draft · check before sending");
    expect(en["ai.notForRole"]).toBe("Academorix AI is not available for this role");
  });
});
