import { describe, expect, it } from "vitest";

import {
  businessTypeModules,
  defaultFlags,
  FLAG_CATALOGUE,
  isStrictEnv,
  MODULE_FLAGS,
  MODULE_KEYS,
  moduleEnabled,
  moduleFlags,
  overrideRefusal,
  PILOT_OFF_MODULES,
  resolveAppEnv,
} from "./flags";

describe("module flags", () => {
  it("resolves the environment; anything unknown is development", () => {
    expect(resolveAppEnv("production")).toBe("production");
    expect(resolveAppEnv(" Prod ")).toBe("production");
    expect(resolveAppEnv("staging")).toBe("staging");
    expect(resolveAppEnv(undefined)).toBe("development");
    expect(resolveAppEnv("prodution")).toBe("development");
    expect(isStrictEnv("development")).toBe(false);
    expect(isStrictEnv("staging")).toBe(true);
    expect(isStrictEnv("production")).toBe(true);
  });

  it("shows everything in development, all but the staging-held in staging, the pilot set in production", () => {
    for (const k of MODULE_KEYS) {
      const m = MODULE_FLAGS[k] as { staging?: boolean };
      expect(moduleEnabled(k, "development")).toBe(true);
      expect(moduleEnabled(k, "staging")).toBe(m.staging ?? true);
      expect(moduleEnabled(k, "production")).toBe(MODULE_FLAGS[k].pilot);
    }
  });

  it("holds back only the modules waiting on an owner decision and those P-2 keeps off", () => {
    // globalIds: data-residency decision; marketing: consent-text legal review + SMS sender;
    // community: spec 055 release gate (store answers, moderation process, DPIA, video provider);
    // the rest: owner decision P-2 (2026-11-10), modules for pilot academies.
    const held = MODULE_KEYS.filter((k) => !MODULE_FLAGS[k].pilot);
    expect([...held].sort()).toEqual(
      ["community", "globalIds", "marketing", ...PILOT_OFF_MODULES].sort(),
    );
    expect(defaultFlags("production").community).toBe(false);
    // community is held in staging too until findings 1-8 of the PR 874 review are fixed.
    expect(defaultFlags("staging").community).toBe(false);
    expect(moduleEnabled("community", "staging")).toBe(false);
    expect(
      MODULE_KEYS.filter((k) => (MODULE_FLAGS[k] as { staging?: boolean }).staging === false),
    ).toEqual(["community"]);
    // safeguarding and raiseConcern switch together (a concern needs a queue to land in).
    expect(MODULE_FLAGS.raiseConcern.pilot).toBe(MODULE_FLAGS.safeguarding.pilot);
  });

  it("a new pilot academy starts with exactly the P-2 set (owner decision 2026-11-10)", () => {
    const prod = defaultFlags("production");
    // Off: medical records, safeguarding cases, identity documents, wearables.
    for (const k of PILOT_OFF_MODULES) expect(prod[k]).toBe(false);
    // On: roster, schedule, attendance, fees at the desk, documents, messaging, pickup.
    for (const k of [
      "athletes",
      "rosters",
      "schedule",
      "attendance",
      "invoices",
      "frontDesk",
      "documents",
      "messages",
      "pickup",
    ] as const)
      expect(prod[k]).toBe(true);
    // Off is a default, not a removal: an operator may turn each on for one academy.
    for (const k of PILOT_OFF_MODULES) {
      expect(overrideRefusal(FLAG_CATALOGUE, k, "tenant", true)).toBeNull();
      expect(defaultFlags("staging")[k]).toBe(true);
    }
  });

  it("lets ops flip one module by env; off wins; unknown names are ignored", () => {
    expect(moduleEnabled("studio", "production", { on: "studio" })).toBe(true);
    expect(moduleEnabled("athletes", "production", { off: "athletes" })).toBe(false);
    expect(moduleEnabled("studio", "production", { on: "studio", off: "studio" })).toBe(false);
    expect(moduleEnabled("studio", "production", { on: "nope, studio " })).toBe(true);
    const flag = moduleFlags("production", { on: "marketing", off: "payroll" });
    expect(flag("marketing")).toBe(true);
    expect(flag("payroll")).toBe(false);
    expect(flag("globalIds")).toBe(false);
  });
});

describe("AI platform kill switch", () => {
  it("is off by default in staging and production, on only in development; an operator flips it globally", () => {
    expect(defaultFlags("development")["ai.engine"]).toBe(true);
    expect(defaultFlags("staging")["ai.engine"]).toBe(false);
    expect(defaultFlags("production")["ai.engine"]).toBe(false);
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.engine", "global", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.engine", "global", false)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.engine", "tenant", true)).toBe("not_overridable");
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.engine", "tenant", false)).toBe("not_overridable");
  });
});

describe("Claude API inference location (owner decision: US)", () => {
  it("defaults to us everywhere and only an operator can change it (globally)", () => {
    for (const env of ["development", "staging", "production"] as const)
      expect(defaultFlags(env)["ai.anthropic.inferenceGeo"]).toBe("us");
    expect(
      overrideRefusal(FLAG_CATALOGUE, "ai.anthropic.inferenceGeo", "global", "global"),
    ).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.anthropic.inferenceGeo", "tenant", "global")).toBe(
      "not_overridable",
    );
  });
});

describe("Bedrock provider flag (the Claude API at launch)", () => {
  it("is off everywhere and only an operator can turn it on (globally)", () => {
    for (const env of ["development", "staging", "production"] as const)
      expect(defaultFlags(env)["ai.provider.bedrock"]).toBe(false);
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.provider.bedrock", "global", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.provider.bedrock", "tenant", true)).toBe(
      "not_overridable",
    );
  });

  it("defaults to the Claude API, GLM-5 in eu-north-1, and no per-capability override (safe)", () => {
    for (const env of ["development", "staging", "production"] as const) {
      const f = defaultFlags(env);
      expect(f["ai.provider.default"], env).toBe("anthropic");
      expect(f["ai.provider.byCapability"], env).toBe("");
      expect(f["ai.bedrock.model"], env).toBe("zai.glm-5");
      expect(f["ai.bedrock.region"], env).toBe("eu-north-1");
    }
    for (const key of [
      "ai.provider.default",
      "ai.provider.byCapability",
      "ai.bedrock.model",
      "ai.bedrock.region",
    ])
      expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", "bedrock"), key).toBe(
        "not_overridable",
      );
  });
});

describe("assistant phase 2 flags (docs/plans/ai-assistant-phases-2026-11-11.md items 7–9)", () => {
  const OFF = ["ai.routing.smallModel", "ai.promptCaching"] as const;

  it("each new capability is off by default in every environment", () => {
    for (const env of ["development", "staging", "production"] as const)
      for (const key of [
        ...OFF,
        "ai.helpDocs",
        "ai.workflows.coachBrief",
        "ai.workflows.familyWeekly",
      ] as const)
        expect(defaultFlags(env)[key], `${key} in ${env}`).toBe(false);
  });

  it("help answers and each workflow can be piloted for one academy", () => {
    for (const key of ["ai.helpDocs", "ai.workflows.coachBrief", "ai.workflows.familyWeekly"])
      expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", true)).toBeNull();
  });

  it("routing and caching are global (an academy can't turn them on for itself)", () => {
    for (const key of OFF) {
      expect(overrideRefusal(FLAG_CATALOGUE, key, "global", true)).toBeNull();
      expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", true)).toBe("not_overridable");
    }
  });

  it("names Haiku 5.5 as the Claude API small model and none on Bedrock", () => {
    for (const env of ["development", "staging", "production"] as const) {
      expect(defaultFlags(env)["ai.anthropic.smallModel"]).toBe("claude-haiku-5-5");
      expect(defaultFlags(env)["ai.bedrock.smallModel"]).toBe("");
    }
  });
});

describe("assistant phase 3 flags (docs/plans/ai-assistant-phases-2026-11-11.md items 11–13)", () => {
  it("web search is off everywhere, with no domains, and only an academy pilot can turn it on", () => {
    for (const env of ["development", "staging", "production"] as const) {
      expect(defaultFlags(env)["ai.webSearch"], env).toBe(false);
      expect(defaultFlags(env)["ai.webSearch.allowedDomains"], env).toBe("");
    }
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.webSearch", "tenant", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.webSearch.allowedDomains", "tenant", "x.com")).toBe(
      "not_overridable",
    );
  });

  it("Coach Studio proposals are off everywhere; an academy pilot can turn them on", () => {
    for (const env of ["development", "staging", "production"] as const)
      expect(defaultFlags(env)["ai.studio.agent"], env).toBe(false);
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.studio.agent", "tenant", true)).toBeNull();
  });

  it("brand import is off everywhere and global only", () => {
    for (const env of ["development", "staging", "production"] as const)
      expect(defaultFlags(env)["branding.import.contextDev"], env).toBe(false);
    expect(overrideRefusal(FLAG_CATALOGUE, "branding.import.contextDev", "tenant", true)).toBe(
      "not_overridable",
    );
  });
});

describe("verification provider kill switch", () => {
  it("is off in production until the launch gate, on elsewhere, and global only", () => {
    expect(defaultFlags("production")["verification.provider.didit"]).toBe(false);
    expect(defaultFlags("staging")["verification.provider.didit"]).toBe(true);
    expect(defaultFlags("development")["verification.provider.didit"]).toBe(true);
    expect(
      overrideRefusal(FLAG_CATALOGUE, "verification.provider.didit", "global", false),
    ).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "verification.provider.didit", "tenant", true)).toBe(
      "not_overridable",
    );
  });
});

describe("KYB before Academorix Pay (row 17.6)", () => {
  it("is on in staging only by default, and an academy can't switch it off for itself", () => {
    const key = "pay.requireBusinessVerification";
    expect(defaultFlags("staging")[key]).toBe(true);
    expect(defaultFlags("development")[key]).toBe(false);
    expect(defaultFlags("production")[key]).toBe(false);
    expect(overrideRefusal(FLAG_CATALOGUE, key, "global", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", false)).toBe("not_overridable");
  });
});

describe("AI capability flags (plan 2026-11-11)", () => {
  it("every AI phase 1-3 capability is off in every environment until an operator turns it on", () => {
    // The launch rule and the safety review: no academy gets agent tools, approved writes or
    // stored conversations (or any later capability) without an operator's override.
    const keys = [
      "ai.agent",
      "ai.agent.writeTools",
      "ai.threads",
      "ai.helpDocs",
      "ai.workflows.coachBrief",
      "ai.workflows.familyWeekly",
      "ai.routing.smallModel",
      "ai.promptCaching",
      "ai.webSearch",
      "ai.studio.agent",
      "branding.import.contextDev",
    ] as const;
    for (const env of ["development", "staging", "production"] as const)
      for (const k of keys) expect([env, k, defaultFlags(env)[k]]).toEqual([env, k, false]);
  });
});

describe("sign-up region picker (ADR 0046 Phase 0)", () => {
  it("is off everywhere and only a platform operator can turn it on", () => {
    for (const env of ["development", "staging", "production"] as const)
      expect(defaultFlags(env)["tenancy.signup.regionPicker"]).toBe(false);
    expect(
      overrideRefusal(FLAG_CATALOGUE, "tenancy.signup.regionPicker", "global", true),
    ).toBeNull();
    expect(
      overrideRefusal(FLAG_CATALOGUE, "tenancy.signup.regionPicker", "tenant", true),
    ).not.toBeNull();
  });
});

describe("AI phase 4, Match Day, stories and video flags (plan ai-full-scope §§4–18, slice s1)", () => {
  /** Every key the later slices read, with whether an academy may turn it on for itself. */
  const BOOLEAN_FLAGS: Readonly<Record<string, "global" | "tenant">> = {
    "ai.credits.tokenPriced": "tenant",
    "ai.sidekick.settings": "tenant",
    "ai.preferences": "tenant",
    "ai.hints": "tenant",
    "ai.dictation": "tenant",
    "ai.permissions": "tenant",
    "ai.connectors.consent": "tenant",
    "ai.personas.coach": "tenant",
    "ai.personas.family": "tenant",
    "ai.personas.athlete": "tenant",
    "ai.personas.owner": "tenant",
    "ai.personas.finance": "tenant",
    "ai.workflows.termReports": "tenant",
    "ai.operator.assist": "global",
    "ai.publicHelp": "global",
    "billing.catalogue.fromRecord": "global",
    "ai.uiTools": "tenant",
    "ai.guides": "tenant",
    "studio.layout.v2": "tenant",
    "ai.studio.liveParticipant": "tenant",
    "ai.studio.sessionDraft": "tenant",
    "match.eventLog": "tenant",
    "match.live": "tenant",
    "match.goalPush": "tenant",
    "match.realtimeProfiles": "tenant",
    "match.fairMinutes": "tenant",
    "ai.match.halfTime": "tenant",
    "ai.match.reports": "tenant",
    "stories.auto": "tenant",
    "ai.stories.captions": "tenant",
    "video.analysis": "tenant",
    "ai.video.summaries": "tenant",
    "video.analysis.calibration": "tenant",
    "video.analysis.playerStats": "tenant",
    // AI scope wave 2, video core (slice w2-studio-moment-ask).
    "video.studioMoment": "tenant",
    "ai.video.ask": "tenant",
    "video.highlights": "tenant",
    "video.trialDay": "tenant",
  };
  const ENVS = ["development", "staging", "production"] as const;
  const catalogue = FLAG_CATALOGUE as Record<
    string,
    (typeof FLAG_CATALOGUE)[keyof typeof FLAG_CATALOGUE]
  >;

  it("registers every key as a capability, off in development, staging and production", () => {
    for (const [key] of Object.entries(BOOLEAN_FLAGS)) {
      const def = catalogue[key];
      expect(def, key).toBeDefined();
      expect([key, def!.kind, def!.type]).toEqual([key, "capability", "boolean"]);
      for (const env of ENVS)
        expect([env, key, (defaultFlags(env) as Record<string, unknown>)[key]]).toEqual([
          env,
          key,
          false,
        ]);
    }
  });

  it("an academy may override exactly the keys marked tenant; none is user-overridable", () => {
    for (const [key, layer] of Object.entries(BOOLEAN_FLAGS)) {
      expect([key, overrideRefusal(FLAG_CATALOGUE, key, "global", true)]).toEqual([key, null]);
      expect([key, overrideRefusal(FLAG_CATALOGUE, key, "tenant", true)]).toEqual([
        key,
        layer === "tenant" ? null : "not_overridable",
      ]);
      expect([key, overrideRefusal(FLAG_CATALOGUE, key, "user", true)]).toEqual([
        key,
        "not_overridable",
      ]);
    }
  });

  it("the capability kill list is an empty string, set globally or per academy", () => {
    for (const env of ENVS) expect(defaultFlags(env)["ai.capabilities.off"]).toBe("");
    expect(catalogue["ai.capabilities.off"]!.type).toBe("string");
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.capabilities.off", "global", "studio")).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.capabilities.off", "tenant", "studio")).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.capabilities.off", "tenant", true)).toBe(
      "wrong_type",
    );
  });

  it("the video runner is the local fake everywhere and global only", () => {
    for (const env of ENVS) expect(defaultFlags(env)["video.analysis.runner"]).toBe("fake");
    expect(overrideRefusal(FLAG_CATALOGUE, "video.analysis.runner", "tenant", "batch")).toBe(
      "not_overridable",
    );
    expect(overrideRefusal(FLAG_CATALOGUE, "video.analysis.runner", "global", "rfdetr")).toBeNull();
  });
});

describe("AI allowances flags (owner decision 2026-11-12, lane allowances)", () => {
  const ENVS = ["development", "staging", "production"] as const;
  const values = (env: (typeof ENVS)[number]) => defaultFlags(env) as Record<string, unknown>;

  it("the video allowance and both pack switches are off everywhere; an operator may set them per academy", () => {
    for (const key of ["ai.video.allowance", "billing.packs.sidekick", "billing.packs.video"]) {
      for (const env of ENVS) expect([env, key, values(env)[key]]).toEqual([env, key, false]);
      expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", true)).toBeNull();
      expect(overrideRefusal(FLAG_CATALOGUE, key, "user", true)).toBe("not_overridable");
    }
  });

  it("the contract figures are numbers, 0 (the plan's) everywhere, set per academy only", () => {
    for (const key of ["ai.credits.contractAllowance", "ai.video.contractAllowance"]) {
      for (const env of ENVS) expect([env, key, values(env)[key]]).toEqual([env, key, 0]);
      expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", 25_000)).toBeNull();
      expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", true)).toBe("wrong_type");
      expect(overrideRefusal(FLAG_CATALOGUE, key, "user", 5)).toBe("not_overridable");
    }
  });
});

describe("skills challenges flag (AI scope wave 2, w2-skills-challenges)", () => {
  it("video.skillsChallenges is a tenant capability, off in development, staging and production", () => {
    const def = (FLAG_CATALOGUE as Record<string, { kind: string; type: string }>)[
      "video.skillsChallenges"
    ];
    expect([def?.kind, def?.type]).toEqual(["capability", "boolean"]);
    for (const env of ["development", "staging", "production"] as const)
      expect((defaultFlags(env) as Record<string, unknown>)["video.skillsChallenges"]).toBe(false);
    expect(overrideRefusal(FLAG_CATALOGUE, "video.skillsChallenges", "tenant", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "video.skillsChallenges", "user", true)).toBe(
      "not_overridable",
    );
  });
});

describe("business-type modules (decision D-1, row 2.49)", () => {
  it("a gym loses competition, progress, medical and safeguarding; keeps core and front desk", () => {
    const m = businessTypeModules("gym", MODULE_KEYS);
    for (const k of ["competition", "goals", "medical", "safeguarding", "raiseConcern"])
      expect(m).not.toContain(k);
    for (const k of ["schedule", "athletes", "frontDesk", "facilities"]) expect(m).toContain(k);
  });

  it("an academy keeps competition but not front desk; a multi-sport academy keeps all", () => {
    expect(businessTypeModules("academy", MODULE_KEYS)).toContain("competition");
    expect(businessTypeModules("academy", MODULE_KEYS)).not.toContain("frontDesk");
    expect(businessTypeModules("multi_sport", MODULE_KEYS)).toEqual([...MODULE_KEYS]);
  });

  it("an academy override of true wins over the type; an unknown type reads as an academy", () => {
    expect(businessTypeModules("gym", MODULE_KEYS, { competition: true })).toContain("competition");
    expect(businessTypeModules("nope", MODULE_KEYS)).toEqual(
      businessTypeModules("academy", MODULE_KEYS),
    );
  });
});
