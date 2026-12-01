import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AssistantQualityModesView } from "@academorix/domain";

import {
  changedCount,
  draftOf,
  modeDescriptionKey,
  modeLabelKey,
  modeTraitRows,
  modesOf,
  qualityModesSave,
  traitWordKey,
} from "../ai-quality-modes-model";

const view: AssistantQualityModesView = {
  modes: ["fast", "balanced", "smart"],
  academyDefault: "balanced",
  locked: false,
  canChoose: true,
  canManage: true,
};

describe("Settings → AI → Assistant modes (ACA-1515)", () => {
  it("the draft starts from the server's view", () => {
    assert.deepEqual(draftOf(view), { academyDefault: "balanced", locked: false });
  });

  it("counts the fields that differ from what is saved", () => {
    const saved = draftOf(view);
    assert.equal(changedCount(saved, saved), 0);
    assert.equal(changedCount(saved, { academyDefault: "smart", locked: false }), 1);
    assert.equal(changedCount(saved, { academyDefault: "smart", locked: true }), 2);
  });

  it("a save sends only what changed, and nothing when nothing did", () => {
    const saved = draftOf(view);
    assert.equal(qualityModesSave(saved, saved), null);
    assert.deepEqual(qualityModesSave(saved, { academyDefault: "fast", locked: false }), {
      academyDefault: "fast",
    });
    assert.deepEqual(qualityModesSave(saved, { academyDefault: "balanced", locked: true }), {
      locked: true,
    });
    assert.deepEqual(qualityModesSave(saved, { academyDefault: "smart", locked: true }), {
      academyDefault: "smart",
      locked: true,
    });
  });

  it("names modes and traits by catalogue keys, never a model", () => {
    assert.equal(modeLabelKey("fast"), "console.ai.modes.mode.fast");
    assert.equal(modeDescriptionKey("smart"), "console.ai.modes.mode.smart.description");
    assert.equal(traitWordKey("cost", 1), "console.ai.modes.trait.cost.1");
  });

  it("each card's rows follow the mode's traits", () => {
    assert.deepEqual(
      modeTraitRows("fast").map((r) => [r.trait, r.level, r.wordKey]),
      [
        ["speed", 3, "console.ai.modes.trait.speed.3"],
        ["quality", 1, "console.ai.modes.trait.quality.1"],
        ["cost", 1, "console.ai.modes.trait.cost.1"],
      ],
    );
    assert.deepEqual(
      modeTraitRows("smart").map((r) => r.level),
      [1, 3, 3],
    );
  });

  it("lists the server's modes, else every mode", () => {
    assert.deepEqual(modesOf(view), ["fast", "balanced", "smart"]);
    assert.deepEqual(modesOf(null), ["fast", "balanced", "smart"]);
    assert.deepEqual(modesOf({ modes: [] }), ["fast", "balanced", "smart"]);
  });
});
