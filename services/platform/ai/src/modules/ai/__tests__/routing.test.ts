import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { AI_CAPABILITY_PERMISSION, ASSISTANT_QUALITY_MODES } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  QUALITY_MODE_CAPABILITIES,
  QUALITY_MODE_TIER,
  TIER_MAP,
  anthropicCallTier,
  anthropicTierFor,
  bedrockCallTier,
  bedrockTierFor,
  capabilitiesWithoutTier,
  mappedTier,
  pickAnthropicModel,
  qualityModeTier,
  tierOf,
} from "../functions/routing.function";

/*
 * Model routing (item 8; tiers since ACA-2616): the engine, not the product, picks the model. The
 * capability map picks the tier on both providers (ACA-2554, owner 2 Dec 2026); the Claude API has
 * no deep model, so deep runs on main there. Deep and fast exist only while the operator's flag is
 * on (api.ts routedModel).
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
      "public.help.docs",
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
    // video.highlights is a GPU meter (external.ts), never a model call: it has no tier.
    for (const c of ["video.highlights", "coach", "match.report", "", null])
      expect(mappedTier(c), String(c)).toBeNull();
  });

  // Required by the spec (ACA-2616 r2, D1): every capability has an explicit tier, so the twelve
  // that used to fall through to the product's hint (coach.session-notes, match.report.coach, …)
  // are mapped now; summary and wording jobs on fast.
  it("the twelve capabilities that had no entry are mapped explicitly", () => {
    const expected: Record<string, string> = {
      "coach.session-notes": "fast",
      "coach.assessment-wording": "fast",
      "athlete.progress": "fast",
      "athlete.drill": "main",
      "athlete.wearables": "fast",
      "family.billing": "main",
      "match.report.coach": "fast",
      "match.report.guardian": "fast",
      "match.report.athlete": "fast",
      "match.report.owner": "fast",
      "operator.academy-health": "fast",
      "facilities.venue-draft": "deep",
    };
    for (const [c, t] of Object.entries(expected)) {
      expect(TIER_MAP[c], c).toBe(t);
      expect(mappedTier(c), c).toBe(t);
    }
  });

  it("every entry is a capability key and a text tier (never vision: images pick that)", () => {
    for (const [k, t] of Object.entries(TIER_MAP)) {
      expect(k).toMatch(/^[a-z][a-z0-9.-]{0,59}$/);
      expect(["deep", "main", "fast"]).toContain(t);
    }
  });
});

/*
 * Completeness (ACA-2616 r2, D1): every capability the engine is called with resolves through a
 * TIER_MAP entry. The list is read from the source, so a new capability without a tier fails here:
 * the AI permission map (@academorix/domain), the assistant's CAPABILITIES list, every
 * `capability: "…"` literal, every `…CAPABILITY = "…"` constant and every `…CAPABILITY…: Record`
 * map in services/, minus the GPU meters (external.ts EXTERNAL_CAPABILITIES / POOL_CAPABILITIES),
 * which are metered work, never a model call.
 */
const SERVICES = join(__dirname, "../../../../../..");
const DOTTED = /^[a-z][a-z0-9-]*\.[a-z0-9.-]+$/;

/** The quoted strings inside a `[ … ]` or `{ … }` body (values and keys alike). */
const quoted = (body: string): string[] =>
  [...body.matchAll(/"([^"\n]+)"/g)].map((m) => m[1] ?? "");

/** The capability names one source file names (see above). */
function capabilitiesIn(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/\bcapability:\s*"([^"]+)"/g)) out.push(m[1] ?? "");
  for (const m of source.matchAll(/\b[A-Z_]*CAPABILITY\s*=\s*"([^"]+)"/g)) out.push(m[1] ?? "");
  for (const m of source.matchAll(
    /\b[A-Z_]*CAPABILIT(?:Y|IES)[A-Z_]*\s*(?::[^=]*)?=\s*(\{[^}]*\}|\[[^\]]*\])/g,
  ))
    out.push(...quoted(m[1] ?? ""));
  return out.filter((c) => DOTTED.test(c));
}

/** The GPU meters' closed lists in external.ts (never a model call, never a tier). */
function gpuMeters(): Set<string> {
  const src = readFileSync(
    join(SERVICES, "platform", "ai", "src/modules/ai/actions/external.action.ts"),
    "utf8",
  );
  const out = new Set<string>();
  for (const m of src.matchAll(/\b(?:EXTERNAL|POOL)_CAPABILITIES[^=]*=\s*\[([^\]]*)\]/g))
    for (const c of quoted(m[1] ?? "")) out.add(c);
  return out;
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".") || e.name === "encore.gen") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...sourceFiles(p));
    else if (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") && !e.name.endsWith(".d.ts"))
      out.push(p);
  }
  return out;
}

describe("every capability has a tier (completeness)", () => {
  const meters = gpuMeters();
  const named = [
    ...Object.keys(AI_CAPABILITY_PERMISSION),
    ...sourceFiles(SERVICES).flatMap((f) => capabilitiesIn(readFileSync(f, "utf8"))),
  ].filter((c) => !meters.has(c));

  it("reads the capabilities from the source (the scan finds the known ones)", () => {
    for (const c of [
      "assistant.chat",
      "assistant.title",
      "assistant.classify",
      "assistant.web",
      "public.help",
      "public.help.docs",
      "website.section",
      "website.translation",
      "operator.ticket-triage",
      "operator.academy-health",
      "operator.assistant",
      "studio.propose",
      "workflow.coach-brief",
      "workflow.term-report",
      "facilities.venue-draft",
      "facilities.price-suggestion",
      "athlete.wearables",
      "match.report.owner",
    ])
      expect(named, c).toContain(c);
    // The GPU meters are left out.
    expect(named).not.toContain("video.analysis");
    expect(named).not.toContain("video.skills");
  });

  it("no capability resolves through no TIER_MAP entry", () => {
    expect(capabilitiesWithoutTier(named)).toEqual([]);
  });

  it("must fail: a new capability with no entry is reported", () => {
    const fixture = `
      export const NEW_THING_CAPABILITY = "coach.new-thing";
      await ai.generate({ capability: "family.brand-new", system, prompt });
    `;
    const found = capabilitiesIn(fixture);
    expect(found).toEqual(["family.brand-new", "coach.new-thing"]);
    expect(capabilitiesWithoutTier([...named, ...found])).toEqual([
      "coach.new-thing",
      "family.brand-new",
    ]);
  });
});

describe("the tier a call runs on", () => {
  it("Bedrock: the map wins over the product's hint; unlisted follows the hint, else main", () => {
    expect(bedrockTierFor("assistant.title", "main")).toBe("fast");
    expect(bedrockTierFor("assistant.chat", "small")).toBe("main");
    expect(bedrockTierFor("coach.brief", undefined)).toBe("deep");
    // coach.session-notes is mapped (fast) now, so the hint no longer moves it.
    expect(bedrockTierFor("coach.session-notes", "deep")).toBe("fast");
    expect(bedrockTierFor("brand.unlisted", "small")).toBe("fast");
    expect(bedrockTierFor("brand.unlisted", "deep")).toBe("deep");
    expect(bedrockTierFor("brand.unlisted", undefined)).toBe("main");
  });

  it("Bedrock: a call that carries an image runs on the vision tier, whatever its tier", () => {
    for (const [c, asked] of [
      ["coach.brief", "deep"],
      ["assistant.chat", "main"],
      ["assistant.title", "small"],
      ["brand.unlisted", undefined],
    ] as const) {
      expect(bedrockCallTier(c, asked, true), c).toBe("vision");
      expect(bedrockCallTier(c, asked, false), c).toBe(bedrockTierFor(c, asked));
    }
  });

  it("a tier name on the Claude API: small / fast stay fast, never deep", () => {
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

describe("assistant quality modes → engine tiers (ACA-1515)", () => {
  it("Fast runs on the fast tier, Balanced on main, Smart on deep", () => {
    expect(QUALITY_MODE_TIER).toEqual({ fast: "fast", balanced: "main", smart: "deep" });
    expect(Object.keys(QUALITY_MODE_TIER).sort()).toEqual([...ASSISTANT_QUALITY_MODES].sort());
  });

  it("a mode maps to a tier word, never a model id", () => {
    for (const m of ASSISTANT_QUALITY_MODES) {
      const tier = QUALITY_MODE_TIER[m];
      expect(["fast", "main", "deep"]).toContain(tier);
      expect(tier).not.toMatch(/claude|haiku|sonnet|opus|kimi|llama|nova|:/i);
    }
  });

  it("only the Assistant's own answers follow the mode", () => {
    expect(QUALITY_MODE_CAPABILITIES).toEqual(["assistant.chat"]);
    expect(qualityModeTier("assistant.chat", "smart")).toBe("deep");
    expect(qualityModeTier(" assistant.chat ", "fast")).toBe("fast");
    // The question's side tasks and the web mode keep their own tier.
    for (const c of ["assistant.title", "assistant.classify", "assistant.web", "coach.brief", null])
      expect(qualityModeTier(c, "smart"), String(c)).toBeNull();
    expect(qualityModeTier("assistant.chat", null)).toBeNull();
  });

  it("Bedrock: the mode wins over the tier map on the chat; an image still runs on vision", () => {
    expect(bedrockCallTier("assistant.chat", undefined, false)).toBe("main");
    expect(bedrockCallTier("assistant.chat", undefined, false, "fast")).toBe("fast");
    expect(bedrockCallTier("assistant.chat", undefined, false, "balanced")).toBe("main");
    expect(bedrockCallTier("assistant.chat", undefined, false, "smart")).toBe("deep");
    expect(bedrockCallTier("assistant.chat", undefined, true, "fast")).toBe("vision");
    // A side task keeps its map entry whatever mode the question runs in.
    expect(bedrockCallTier("assistant.title", "small", false, "smart")).toBe("fast");
  });

  it("Claude API: Fast is the small model's tier, Balanced and Smart run on main", () => {
    expect(anthropicCallTier("assistant.chat", undefined, "fast")).toBe("fast");
    expect(anthropicCallTier("assistant.chat", undefined, "balanced")).toBe("main");
    expect(anthropicCallTier("assistant.chat", "small", "smart")).toBe("main");
    // No mode: the capability's mapped tier (ACA-2554), which beats the product's hint.
    expect(anthropicCallTier("assistant.chat", "small", null)).toBe("main");
    expect(anthropicCallTier("assistant.title", "small", "smart")).toBe("fast");
  });
});

describe("the tier map applies to both providers (ACA-2554, owner 2 Dec 2026)", () => {
  it("every mapped capability runs on the Claude API's tier for its map entry (deep is main there)", () => {
    for (const [capability, tier] of Object.entries(TIER_MAP)) {
      const want = tier === "fast" ? "fast" : "main";
      // The product's hint never overrides the map, whichever hint it sends.
      for (const asked of [undefined, "small", "fast", "deep", "main"])
        expect(anthropicCallTier(capability, asked), `${capability} ${String(asked)}`).toBe(want);
    }
  });

  it("the same capability lands on the same text tier on both providers, except deep (main on the Claude API)", () => {
    for (const capability of Object.keys(TIER_MAP)) {
      const bedrock = bedrockTierFor(capability, undefined);
      const claude = anthropicCallTier(capability, undefined);
      expect(claude, capability).toBe(bedrock === "deep" ? "main" : bedrock);
    }
  });

  it("a child capability follows its listed parent on the Claude API too", () => {
    expect(anthropicCallTier("season.plan", "small")).toBe("main");
    expect(anthropicCallTier("match.report.coach.extra", undefined)).toBe("fast");
  });

  it("an unmapped capability (or none) keeps the product's own hint", () => {
    expect(anthropicCallTier("not.a.capability", "small")).toBe("fast");
    expect(anthropicCallTier("not.a.capability", "deep")).toBe("main");
    expect(anthropicCallTier(null, "fast")).toBe("fast");
    expect(anthropicCallTier(null, undefined)).toBe("main");
  });

  it("the Assistant's quality mode still wins on its capability", () => {
    expect(anthropicCallTier("assistant.chat", undefined, "fast")).toBe("fast");
    expect(anthropicCallTier("coach.brief", "small", "fast")).toBe("main");
  });
});
