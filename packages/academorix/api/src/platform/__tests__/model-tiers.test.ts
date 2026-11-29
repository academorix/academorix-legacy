import { describe, expect, it } from "vitest";

import {
  BEDROCK_MODEL_INFO,
  BEDROCK_OFFERS,
  MODEL_TIER_ALLOW,
  MODEL_TIER_DEFAULT,
  MODEL_TIER_FALLBACK,
  MODEL_TIER_FLAG,
  MODEL_TIER_PARKED,
  MODEL_TIERS,
  TEXT_MODEL_TIERS,
  EOL_WARNING_DAYS,
  VISION_TEXT_FALLBACK,
  bedrockAdapterOf,
  bedrockModelEolWarning,
  bedrockOfferedIn,
  bedrockTakesImages,
  tierEolWarnings,
  tierModelFrom,
} from "../bedrock-offers";
import {
  FLAG_CATALOGUE,
  LEGACY_FLAG_MOVES,
  MODEL_TIER_FLAG_KEYS,
  legacyKeyOf,
  moveLegacyOverrides,
} from "../../core/flags";

/*
 * The Bedrock model tiers (ACA-2616): the owner's allow-lists and defaults, the fallback map that
 * never leaves a tier, the parked Claude slot, and the move of the old flag keys.
 */

describe("tier allow-lists (owner's final call, 28 Nov 2026)", () => {
  it("deep, main, fast and vision allow exactly the owner's models, defaults first", () => {
    expect(MODEL_TIER_ALLOW).toEqual({
      deep: ["moonshotai.kimi-k2.5", "zai.glm-5"],
      main: ["zai.glm-5", "minimax.minimax-m2.5", "moonshotai.kimi-k2.5"],
      fast: ["zai.glm-4.7-flash", "minimax.minimax-m2.5", "openai.gpt-oss-20b"],
      vision: ["moonshotai.kimi-k2.5"],
    });
    expect(MODEL_TIER_DEFAULT).toEqual({
      deep: "moonshotai.kimi-k2.5",
      main: "zai.glm-5",
      fast: "zai.glm-4.7-flash",
      vision: "moonshotai.kimi-k2.5",
    });
    expect(TEXT_MODEL_TIERS).toEqual(["deep", "main", "fast"]);
    expect(MODEL_TIERS).toEqual(["deep", "main", "fast", "vision"]);
    for (const t of MODEL_TIERS) expect(MODEL_TIER_ALLOW[t][0]).toBe(MODEL_TIER_DEFAULT[t]);
  });

  it("every allowed model is in the catalogue with its adapter and model-card source", () => {
    const known = new Set(BEDROCK_MODEL_INFO.map((m) => m.id));
    for (const t of MODEL_TIERS)
      for (const id of MODEL_TIER_ALLOW[t]) {
        expect(known.has(id), id).toBe(true);
        expect(bedrockAdapterOf(id), id).toBe("mantle");
      }
    for (const m of BEDROCK_MODEL_INFO)
      expect(m.source).toMatch(/^https:\/\/docs\.aws\.amazon\.com\/bedrock\/.+model-card-/);
  });

  it("each default is offered in eu-north-1; gpt-oss-20b has no offer until it is priced", () => {
    for (const t of MODEL_TIERS)
      expect(bedrockOfferedIn(MODEL_TIER_DEFAULT[t], "eu-north-1")).toBe(true);
    for (const id of ["minimax.minimax-m2.5", "zai.glm-5", "moonshotai.kimi-k2.5"])
      expect(bedrockOfferedIn(id, "eu-north-1"), id).toBe(true);
    expect(BEDROCK_OFFERS.some((o) => o.model === "openai.gpt-oss-20b")).toBe(false);
    // Only GLM-5 has US offers; the new models are offered in Stockholm only.
    expect(bedrockOfferedIn("moonshotai.kimi-k2.5", "us-east-1")).toBe(false);
    // Every offer is processed In-Region today (no geo or global profile).
    expect(BEDROCK_OFFERS.every((o) => (o.inference ?? "in-region") === "in-region")).toBe(true);
  });

  it("reads a tier flag strictly: empty is the default, another tier's model is refused", () => {
    expect(tierModelFrom("main", "")).toBe("zai.glm-5");
    expect(tierModelFrom("main", "  minimax.minimax-m2.5 ")).toBe("minimax.minimax-m2.5");
    expect(tierModelFrom("deep", undefined)).toBe("moonshotai.kimi-k2.5");
    expect(tierModelFrom("fast", "zai.glm-5")).toBeNull();
    expect(tierModelFrom("deep", "zai.glm-4.7-flash")).toBeNull();
    expect(tierModelFrom("main", "eu.anthropic.claude-sonnet-5-5")).toBeNull();
    expect(tierModelFrom("vision", "")).toBe("moonshotai.kimi-k2.5");
    for (const id of [
      "zai.glm-5",
      "minimax.minimax-m2.5",
      "zai.glm-4.7-flash",
      "openai.gpt-oss-20b",
    ])
      expect(tierModelFrom("vision", id), id).toBeNull();
  });
});

describe("input modalities (Idris r2: from the AWS model cards)", () => {
  it("Kimi K2.5 takes text and images; GLM-5, GLM-4.7 Flash, MiniMax M2.5, gpt-oss-20b text only", () => {
    expect(Object.fromEntries(BEDROCK_MODEL_INFO.map((m) => [m.id, [...m.input]]))).toEqual({
      "moonshotai.kimi-k2.5": ["text", "image"],
      "zai.glm-5": ["text"],
      "minimax.minimax-m2.5": ["text"],
      "zai.glm-4.7-flash": ["text"],
      "openai.gpt-oss-20b": ["text"],
    });
    expect(bedrockTakesImages("moonshotai.kimi-k2.5")).toBe(true);
    for (const id of [
      "zai.glm-5",
      "minimax.minimax-m2.5",
      "zai.glm-4.7-flash",
      "openai.gpt-oss-20b",
    ])
      expect(bedrockTakesImages(id), id).toBe(false);
    // An id the catalogue doesn't know reads as text only.
    expect(bedrockTakesImages("moonshotai.kimi-k3")).toBe(false);
  });

  it("every vision model takes images; every model takes text; no audio or video exists", () => {
    for (const id of MODEL_TIER_ALLOW.vision) expect(bedrockTakesImages(id), id).toBe(true);
    for (const m of BEDROCK_MODEL_INFO) {
      expect(m.input, m.id).toContain("text");
      for (const x of m.input) expect(["text", "image"]).toContain(x);
    }
  });

  it("the vision fallback is GLM-5, a text-only main-tier model offered in eu-north-1", () => {
    expect(VISION_TEXT_FALLBACK).toBe("zai.glm-5");
    expect(bedrockTakesImages(VISION_TEXT_FALLBACK)).toBe(false);
    expect(MODEL_TIER_ALLOW.main).toContain(VISION_TEXT_FALLBACK);
    expect(bedrockOfferedIn(VISION_TEXT_FALLBACK, "eu-north-1")).toBe(true);
  });
});

describe("tier fallbacks", () => {
  it("the owner's three: Kimi → GLM-5, GLM-5 → MiniMax M2.5, GLM-4.7 Flash → MiniMax M2.5", () => {
    expect(MODEL_TIER_FALLBACK.deep["moonshotai.kimi-k2.5"]).toBe("zai.glm-5");
    expect(MODEL_TIER_FALLBACK.main["zai.glm-5"]).toBe("minimax.minimax-m2.5");
    expect(MODEL_TIER_FALLBACK.fast["zai.glm-4.7-flash"]).toBe("minimax.minimax-m2.5");
  });

  it("fast (ACA-2616 r3): MiniMax M2.5 is the fallback that runs; gpt-oss-20b stays greyed out", () => {
    // MiniMax M2.5 is offered (so priced) in eu-north-1: the fast tier's fallback really runs.
    expect(bedrockOfferedIn("minimax.minimax-m2.5", "eu-north-1")).toBe(true);
    expect(MODEL_TIER_FALLBACK.fast["minimax.minimax-m2.5"]).toBe("zai.glm-4.7-flash");
    // gpt-oss-20b stays on the fast list with no offer (Ops shows it, greyed), and nothing falls
    // back to it.
    expect(MODEL_TIER_ALLOW.fast).toContain("openai.gpt-oss-20b");
    expect(BEDROCK_OFFERS.some((o) => o.model === "openai.gpt-oss-20b")).toBe(false);
    for (const t of MODEL_TIERS)
      expect(Object.values(MODEL_TIER_FALLBACK[t]), t).not.toContain("openai.gpt-oss-20b");
  });

  it("every allowed text-tier model has one fallback, inside its own tier and never itself", () => {
    // The vision tier has none of its own: its fallback is GLM-5 without the image (above).
    expect(MODEL_TIER_FALLBACK.vision).toEqual({});
    for (const t of TEXT_MODEL_TIERS) {
      expect(Object.keys(MODEL_TIER_FALLBACK[t]).sort()).toEqual([...MODEL_TIER_ALLOW[t]].sort());
      for (const [from, to] of Object.entries(MODEL_TIER_FALLBACK[t])) {
        expect(MODEL_TIER_ALLOW[t], `${t}: ${from} → ${to}`).toContain(to);
        expect(to).not.toBe(from);
      }
    }
  });
});

describe("end of life (ACA-2616 r3): Ops warns 60 days before, from the catalogue", () => {
  it("GLM-4.7 Flash carries its model card's end of life, 2027-03-30, with its source note", () => {
    const flash = BEDROCK_MODEL_INFO.find((m) => m.id === "zai.glm-4.7-flash");
    expect(flash?.eol?.date).toBe("2027-03-30");
    expect(flash?.eol?.note).toMatch(/model card lifecycle: Legacy/);
    expect(EOL_WARNING_DAYS).toBe(60);
    // Only GLM-4.7 Flash has an end of life announced today.
    expect(BEDROCK_MODEL_INFO.filter((m) => m.eol).map((m) => m.id)).toEqual(["zai.glm-4.7-flash"]);
  });

  it("no warning before 2027-01-29 (a fixed clock)", () => {
    for (const at of ["2026-11-28T12:00:00Z", "2027-01-01T00:00:00Z", "2027-01-28T23:59:59Z"])
      expect(bedrockModelEolWarning("zai.glm-4.7-flash", new Date(at)), at).toBeNull();
  });

  it("warns from 2027-01-29, 60 days before, through and after the day itself", () => {
    expect(bedrockModelEolWarning("zai.glm-4.7-flash", new Date("2027-01-29T00:00:00Z"))).toEqual({
      eol: "2027-03-30",
      daysLeft: 60,
    });
    expect(bedrockModelEolWarning("zai.glm-4.7-flash", new Date("2027-03-01T09:00:00Z"))).toEqual({
      eol: "2027-03-30",
      daysLeft: 29,
    });
    for (const at of ["2027-03-30T00:00:00Z", "2027-04-15T00:00:00Z"])
      expect(bedrockModelEolWarning("zai.glm-4.7-flash", new Date(at)), at).toEqual({
        eol: "2027-03-30",
        daysLeft: 0,
      });
  });

  it("Ops warns wherever GLM-4.7 Flash runs a tier, and nowhere else", () => {
    const at = new Date("2027-02-01T00:00:00Z");
    expect(tierEolWarnings(MODEL_TIER_DEFAULT, at)).toEqual([
      { tier: "fast", model: "zai.glm-4.7-flash", eol: "2027-03-30", daysLeft: 57 },
    ]);
    // Before the window, the same tiers carry no warning.
    expect(tierEolWarnings(MODEL_TIER_DEFAULT, new Date("2027-01-28T00:00:00Z"))).toEqual([]);
    // The fast tier switched to MiniMax M2.5: nothing to warn about.
    expect(tierEolWarnings({ ...MODEL_TIER_DEFAULT, fast: "minimax.minimax-m2.5" }, at)).toEqual(
      [],
    );
  });

  it("never for a model with no end of life, or one not in the catalogue", () => {
    const late = new Date("2027-03-15T00:00:00Z");
    for (const id of ["zai.glm-5", "moonshotai.kimi-k2.5", "minimax.minimax-m2.5", "x.unknown"])
      expect(bedrockModelEolWarning(id, late), id).toBeNull();
  });
});

describe("the parked Claude slot (data only, no redesign)", () => {
  it("names one EU-profile Claude model per tier, on no allow-list and with no offer", () => {
    expect(MODEL_TIER_PARKED).toEqual({
      deep: "eu.anthropic.claude-opus-5-5",
      main: "eu.anthropic.claude-sonnet-5-5",
      fast: "eu.anthropic.claude-haiku-5-5",
      vision: "eu.anthropic.claude-sonnet-5-5",
    });
    for (const t of MODEL_TIERS) {
      const id = MODEL_TIER_PARKED[t];
      expect(id.startsWith("eu.")).toBe(true); // never a global profile
      for (const u of MODEL_TIERS) expect(MODEL_TIER_ALLOW[u]).not.toContain(id);
      expect(BEDROCK_OFFERS.some((o) => o.model === id)).toBe(false);
    }
  });
});

describe("tier flags", () => {
  it("one global text flag per tier whose enum is the tier's allow-list", () => {
    expect(MODEL_TIER_FLAG_KEYS).toEqual([
      "ai.model.deep",
      "ai.model.main",
      "ai.model.fast",
      "ai.model.vision",
    ]);
    for (const t of MODEL_TIERS) {
      const def = FLAG_CATALOGUE[MODEL_TIER_FLAG[t]];
      expect(def.type).toBe("string");
      expect(def.tenantOverridable).toBe(false);
      expect(def.userOverridable).toBe(false);
      expect(def.format).toEqual({ kind: "enum", values: MODEL_TIER_ALLOW[t], allowEmpty: true });
      for (const env of ["development", "staging", "production"] as const)
        expect(def.default[env]).toBe(MODEL_TIER_DEFAULT[t]);
    }
    expect(Object.hasOwn(FLAG_CATALOGUE, "ai.bedrock.model")).toBe(false);
    expect(Object.hasOwn(FLAG_CATALOGUE, "ai.bedrock.smallModel")).toBe(false);
  });
});

describe("moving the old Bedrock model keys (ai.bedrock.model → ai.model.main, ai.bedrock.smallModel → ai.model.fast)", () => {
  it("names the moves and the old key of each new one", () => {
    expect(LEGACY_FLAG_MOVES).toEqual([
      { from: "ai.bedrock.model", to: "ai.model.main" },
      { from: "ai.bedrock.smallModel", to: "ai.model.fast" },
    ]);
    expect(legacyKeyOf("ai.model.main")).toBe("ai.bedrock.model");
    expect(legacyKeyOf("ai.model.fast")).toBe("ai.bedrock.smallModel");
    expect(legacyKeyOf("ai.model.deep")).toBeNull();
  });

  it("keeps a stored value the new tier allows", () => {
    const r = moveLegacyOverrides({ "ai.bedrock.model": "zai.glm-5", "ai.engine": false });
    expect(r.overrides).toEqual({ "ai.model.main": "zai.glm-5", "ai.engine": false });
    expect(r.dropped).toEqual([]);
  });

  it("a stored value the new tier refuses keeps the tier default and is recorded", () => {
    // The old small model could only be GLM-5 (or empty), which the fast tier does not allow.
    const r = moveLegacyOverrides({ "ai.bedrock.smallModel": "zai.glm-5" });
    expect(r.overrides).toEqual({});
    expect(r.dropped).toEqual([
      {
        from: "ai.bedrock.smallModel",
        to: "ai.model.fast",
        value: "zai.glm-5",
        reason: "not_allowed",
      },
    ]);
    const odd = moveLegacyOverrides({ "ai.bedrock.model": 42 });
    expect(odd.overrides).toEqual({});
    expect(odd.dropped).toHaveLength(1);
  });

  it("an empty stored value is the default: dropped without a record", () => {
    expect(moveLegacyOverrides({ "ai.bedrock.smallModel": "" })).toEqual({
      overrides: {},
      dropped: [],
    });
  });

  it("the new key's own override wins; the old key never reappears", () => {
    const r = moveLegacyOverrides({
      "ai.bedrock.model": "zai.glm-5",
      "ai.model.main": "minimax.minimax-m2.5",
    });
    expect(r.overrides).toEqual({ "ai.model.main": "minimax.minimax-m2.5" });
    expect(r.dropped).toEqual([]);
  });

  it("leaves a map without old keys untouched", () => {
    const m = { "ai.model.fast": "openai.gpt-oss-20b" };
    expect(moveLegacyOverrides(m)).toEqual({ overrides: m, dropped: [] });
  });
});
