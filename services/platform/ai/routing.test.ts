import { describe, expect, it } from "vitest";

import {
  TIER_MAP,
  anthropicTierFor,
  bedrockTierFor,
  mappedTier,
  pickAnthropicModel,
  tierOf,
} from "./routing";

/*
 * Model routing (item 8; tiers since ACA-2616): the engine, not the product, picks the model. On
 * Bedrock the capability map picks the tier; on the Claude API the product's own tier stays as it
 * was. Deep and fast exist only while the operator's flag is on (api.ts routedModel).
 */

const main = "claude-sonnet-5-5";
const small = "claude-haiku-5-5";

describe("the capability → tier map (owner's final call, 28 Nov 2026)", () => {
  it("assistant chat and help run on main", () => {
    for (const c of [
      "assistant.chat",
      "assistant.web",
      "assistant.ask",
      "public.help",
      "onboarding.guide",
    ])
      expect(mappedTier(c), c).toBe("main");
  });

  it("summaries, labels, classification and short translations run on fast", () => {
    for (const c of [
      "assistant.title",
      "assistant.classify",
      "family.translate",
      "family.thread-summary",
      "family.week",
      "workflow.family-weekly",
      "coach.player-summary",
      "video.match-summary",
      "match.halftime-points",
      "stories.caption",
      "operator.ticket-triage",
    ])
      expect(mappedTier(c), c).toBe("fast");
  });

  it("multi-step planning (coach briefs, session and board plans, structure, seasons) runs on deep", () => {
    for (const c of [
      "coach.brief",
      "workflow.coach-brief",
      "studio.propose",
      "studio.session-draft",
      "onboarding.structure",
      "season.plan",
    ])
      expect(mappedTier(c), c).toBe("deep");
  });

  it("matches a parent and the longest entry; an unlisted capability has no tier", () => {
    expect(mappedTier("season.plan.week")).toBe("deep");
    expect(mappedTier("coach.brief")).toBe("deep");
    expect(mappedTier("coach.player-summary")).toBe("fast");
    for (const c of ["coach.session-notes", "match.report.coach", "video.highlights", "", null])
      expect(mappedTier(c), String(c)).toBeNull();
  });

  it("every entry is a capability key and a tier", () => {
    for (const [k, t] of Object.entries(TIER_MAP)) {
      expect(k).toMatch(/^[a-z][a-z0-9.-]{0,59}$/);
      expect(["deep", "main", "fast"]).toContain(t);
    }
  });
});

describe("the tier a call runs on", () => {
  it("Bedrock: the map wins over the product's hint; unlisted follows the hint, else main", () => {
    expect(bedrockTierFor("assistant.title", "main")).toBe("fast");
    expect(bedrockTierFor("assistant.chat", "small")).toBe("main");
    expect(bedrockTierFor("coach.brief", undefined)).toBe("deep");
    expect(bedrockTierFor("coach.session-notes", "small")).toBe("fast");
    expect(bedrockTierFor("coach.session-notes", "deep")).toBe("deep");
    expect(bedrockTierFor("coach.session-notes", undefined)).toBe("main");
  });

  it("the Claude API keeps today's rule: only the product's small / fast hint, never deep", () => {
    expect(anthropicTierFor("small")).toBe("fast");
    expect(anthropicTierFor("fast")).toBe("fast");
    expect(anthropicTierFor("deep")).toBe("main");
    expect(anthropicTierFor(undefined)).toBe("main");
  });

  it("reads a product's tier strictly ('small' is the older name of fast)", () => {
    expect(tierOf("small")).toBe("fast");
    expect(tierOf("fast")).toBe("fast");
    expect(tierOf("deep")).toBe("deep");
    for (const v of ["SMALL", "main", "", undefined, null, 1]) expect(tierOf(v)).toBe("main");
  });
});

describe("pickAnthropicModel", () => {
  it("routing off: a fast-tier request runs on the main model, as before", () => {
    expect(
      pickAnthropicModel({ tier: "fast", routingOn: false, mainId: main, smallId: small }),
    ).toEqual({
      modelId: main,
      tier: "main",
    });
  });

  it("routing on: the fast tier runs on the small model; main stays main", () => {
    expect(
      pickAnthropicModel({ tier: "fast", routingOn: true, mainId: main, smallId: small }),
    ).toEqual({
      modelId: small,
      tier: "fast",
    });
    expect(
      pickAnthropicModel({ tier: "main", routingOn: true, mainId: main, smallId: small }),
    ).toEqual({
      modelId: main,
      tier: "main",
    });
  });

  it("an empty or malformed small model id falls back to the main model", () => {
    for (const smallId of ["", "  ", "Claude Haiku", "x"])
      expect(
        pickAnthropicModel({ tier: "fast", routingOn: true, mainId: main, smallId }).modelId,
      ).toBe(main);
  });
});
