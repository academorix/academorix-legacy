import { describe, expect, it } from "vitest";

import {
  businessTypeModules,
  defaultFlags,
  FLAG_CATALOGUE,
  type FlagDefinition,
  flagValueProblem,
  isStrictEnv,
  MODULE_FLAGS,
  MODULE_KEYS,
  type ModuleKey,
  moduleEnabled,
  moduleFlags,
  overrideRefusal,
  PILOT_OFF_MODULES,
  resolveAppEnv,
  WEB_SEARCH_SEED_DOMAINS,
} from "./flags";

/**
 * On in staging, off in production until something outside the code exists (owner review
 * 2026-11-15): the owner's signature on the AI agent addendum (`docs/policies/dpia-ai-agent-addendum.md`,
 * the section 3 rows) for these, and a real video runner for the video family.
 */
const STAGING_ONLY = new Set([
  // AI addendum section 3.
  "ai.agent",
  "ai.agent.writeTools",
  "ai.threads",
  "ai.helpDocs",
  "ai.workflows.coachBrief",
  "ai.workflows.familyWeekly",
  "ai.workflows.termReports",
  "ai.webSearch",
  "ai.studio.agent",
  "ai.uiTools",
  "ai.studio.liveParticipant",
  "ai.studio.sessionDraft",
  "ai.match.halfTime",
  "ai.match.reports",
  "stories.auto",
  "ai.stories.captions",
  "ai.operator.assist",
  // The video family: the runner is the local fake.
  "video.analysis",
  "ai.video.summaries",
  "video.analysis.calibration",
  "video.analysis.playerStats",
  "video.studioMoment",
  "ai.video.ask",
  "video.highlights",
  "video.trialDay",
  "video.skillsChallenges",
]);
/** What the owner kept off in every environment. */
const KEPT_OFF_EVERYWHERE = new Set([
  "ai.credits.tokenPriced",
  "ai.publicHelp",
  "studio.layout.v2",
]);
/** The modules off by default in production for the Oryx pilot (D2, ACA-2011, 21 Nov 2026). */
const PILOT_OFF_SET = [
  "awards",
  "bookings",
  "community",
  "competition",
  "enrollment",
  "expenses",
  "financeOps",
  "globalIds",
  "goals",
  "identityDocuments",
  "marketing",
  "messages",
  "pathways",
  "payments",
  "payroll",
  "performance",
  "privateSessions",
  "studio",
  "trials",
  "wearables",
  "workforce",
];

/** Staging and production: development keeps what it had. */
const expectedAt = (key: string, env: "development" | "staging" | "production") =>
  KEPT_OFF_EVERYWHERE.has(key) || env === "development"
    ? false
    : STAGING_ONLY.has(key)
      ? env === "staging"
      : true;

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

  it("every module is on in production but the pilot-off set (owner decision D2, ACA-2011, 21 Nov 2026)", () => {
    // Switched on 2026-11-14 (identityDocuments, marketing among them) and cut back for the Oryx
    // pilot by D2: an operator turns each on per academy. What protects each is code, not this default.
    expect([...PILOT_OFF_MODULES].sort()).toEqual(PILOT_OFF_SET);
    expect(MODULE_KEYS.filter((k) => !MODULE_FLAGS[k].pilot).sort()).toEqual(PILOT_OFF_SET);
    // Each carries a note saying why (the next reader of flags.ts).
    for (const k of PILOT_OFF_MODULES) expect(MODULE_FLAGS[k], k).toHaveProperty("note");
    // Staging: on, except the two that cannot work there (no person registry, no Footbar client).
    expect(
      MODULE_KEYS.filter((k) => (MODULE_FLAGS[k] as { staging?: boolean }).staging === false),
    ).toEqual(["globalIds", "wearables"]);
    for (const k of MODULE_KEYS) {
      expect([k, "development", defaultFlags("development")[k]]).toEqual([k, "development", true]);
      expect([k, "production", defaultFlags("production")[k]]).toEqual([
        k,
        "production",
        !PILOT_OFF_MODULES.includes(k as never),
      ]);
      expect([k, "staging", defaultFlags("staging")[k]]).toEqual([
        k,
        "staging",
        k !== "globalIds" && k !== "wearables",
      ]);
    }
    // safeguarding and raiseConcern switch together (a concern needs a queue to land in).
    expect(MODULE_FLAGS.raiseConcern.pilot).toBe(MODULE_FLAGS.safeguarding.pilot);
  });

  it("a new academy starts with the pilot scope; the D2 cut-back and community wait for an operator", () => {
    const prod = defaultFlags("production");
    for (const k of [
      "athletes",
      "rosters",
      "schedule",
      "attendance",
      "invoices",
      "frontDesk",
      "documents",
      "announcements",
      "pickup",
      "medicalRecords",
      "safeguarding",
      "raiseConcern",
    ] as const)
      expect(prod[k], k).toBe(true);
    for (const k of PILOT_OFF_SET) expect(prod[k as ModuleKey], k).toBe(false);
    // Staging stays on for the cut-back modules, so testers still see them (not globalIds, wearables).
    const staging = defaultFlags("staging");
    for (const k of PILOT_OFF_SET)
      expect(staging[k as ModuleKey], k).toBe(k !== "globalIds" && k !== "wearables");
    // Off is a default, not a removal: an operator may switch each on (or off) for one academy.
    for (const k of [...PILOT_OFF_MODULES, "safeguarding"] as const)
      expect(overrideRefusal(FLAG_CATALOGUE, k, "tenant", true)).toBeNull();
  });

  it("lets ops flip one module by env; off wins; unknown names are ignored", () => {
    expect(moduleEnabled("studio", "production", { on: "studio" })).toBe(true);
    expect(moduleEnabled("athletes", "production", { off: "athletes" })).toBe(false);
    expect(moduleEnabled("studio", "production", { on: "studio", off: "studio" })).toBe(false);
    expect(moduleEnabled("studio", "production", { on: "nope, studio " })).toBe(true);
    const flag = moduleFlags("production", { off: "payroll,marketing" });
    expect(flag("marketing")).toBe(false);
    expect(flag("payroll")).toBe(false);
    expect(flag("globalIds")).toBe(false);
  });
});

describe("AI platform kill switch", () => {
  it("is on in development and staging, off in production until the AI addendum is signed (section 7); an operator flips it globally", () => {
    // The engine trusts it only when read from the flag store (flagOnFromStore), so the default
    // never switches AI on when the store is unreadable: the kill switch still fails closed.
    expect(defaultFlags("development")["ai.engine"]).toBe(true);
    expect(defaultFlags("staging")["ai.engine"]).toBe(true);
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

  it("routing and caching are on in staging and production; help and the workflows wait for the owner's signature in production", () => {
    for (const env of ["development", "staging", "production"] as const)
      for (const key of [
        ...OFF,
        "ai.helpDocs",
        "ai.workflows.coachBrief",
        "ai.workflows.familyWeekly",
      ] as const)
        expect(defaultFlags(env)[key], `${key} in ${env}`).toBe(expectedAt(key, env));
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
  it("web search is on in staging, seeded with the rule and federation sites (ACA-1423)", () => {
    for (const env of ["development", "staging", "production"] as const) {
      expect(defaultFlags(env)["ai.webSearch"], env).toBe(env === "staging");
      expect(defaultFlags(env)["ai.webSearch.allowedDomains"], env).toBe(WEB_SEARCH_SEED_DOMAINS);
    }
    expect(WEB_SEARCH_SEED_DOMAINS.split(", ")).toHaveLength(10);
    expect(
      flagValueProblem(FLAG_CATALOGUE["ai.webSearch.allowedDomains"], WEB_SEARCH_SEED_DOMAINS),
    ).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.webSearch", "tenant", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.webSearch.allowedDomains", "tenant", "x.com")).toBe(
      "not_overridable",
    );
  });

  it("Coach Studio proposals are on from launch; an academy can still be switched off", () => {
    for (const env of ["development", "staging", "production"] as const)
      expect(defaultFlags(env)["ai.studio.agent"], env).toBe(env === "staging");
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
  it("every AI phase 1-3 capability is on in staging; production waits for the owner's signature except routing and caching; brand import stays off", () => {
    // Owner decision 2026-11-14 ("everything in launch scope"), held in production for the AI
    // addendum's signature (2026-11-15). What still gates each one is code: the academy's own AI
    // switch, the accepted notice, the child's AI consent, the minors rule.
    const on = [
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
    ] as const;
    for (const env of ["development", "staging", "production"] as const) {
      for (const k of on)
        expect([env, k, defaultFlags(env)[k]]).toEqual([env, k, expectedAt(k, env)]);
      expect(defaultFlags(env)["branding.import.contextDev"]).toBe(false);
    }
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

  it("registers every key as a capability with its launch-scope default", () => {
    for (const [key] of Object.entries(BOOLEAN_FLAGS)) {
      const def = catalogue[key];
      expect(def, key).toBeDefined();
      expect([key, def!.kind, def!.type]).toEqual([key, "capability", "boolean"]);
      for (const env of ENVS) {
        // Development keeps what it had (off), so a local backend and `encore test` start dark.
        const want = expectedAt(key, env);
        expect([env, key, (defaultFlags(env) as Record<string, unknown>)[key]]).toEqual([
          env,
          key,
          want,
        ]);
      }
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

  it("each kind of video work has its own runner flag: fake everywhere, global only, cloudrun and cloudrun-gpu allowed (ADR 0073 and its addendum)", () => {
    const RUNNERS = [
      ["video.analysis.runner", ["fake", "rfdetr", "batch", "cloudrun", "cloudrun-gpu"]],
      ["video.highlights.runner", ["fake", "cloudrun", "cloudrun-gpu"]],
      ["video.skills.runner", ["fake", "cloudrun", "cloudrun-gpu"]],
      ["video.trialDay.runner", ["fake", "cloudrun", "cloudrun-gpu"]],
    ] as const;
    for (const [key, values] of RUNNERS) {
      const def: FlagDefinition = FLAG_CATALOGUE[key];
      for (const env of ENVS)
        expect([key, env, defaultFlags(env)[key]]).toEqual([key, env, "fake"]);
      expect([key, def.type, def.tenantOverridable, def.userOverridable]).toEqual([
        key,
        "string",
        false,
        false,
      ]);
      expect([key, def.format]).toEqual([key, { kind: "enum", values: [...values] }]);
      for (const layer of ["tenant", "user"] as const)
        expect([key, layer, overrideRefusal(FLAG_CATALOGUE, key, layer, "fake")]).toEqual([
          key,
          layer,
          "not_overridable",
        ]);
      expect([key, overrideRefusal(FLAG_CATALOGUE, key, "global", "cloudrun")]).toEqual([
        key,
        null,
      ]);
      expect([key, overrideRefusal(FLAG_CATALOGUE, key, "global", "cloudrun-gpu")]).toEqual([
        key,
        null,
      ]);
      for (const layer of ["tenant", "user"] as const)
        expect([key, layer, overrideRefusal(FLAG_CATALOGUE, key, layer, "cloudrun-gpu")]).toEqual([
          key,
          layer,
          "not_overridable",
        ]);
    }
    // The local and batch runners never get a reel, a skills clip or a trial video.
    for (const key of [
      "video.highlights.runner",
      "video.skills.runner",
      "video.trialDay.runner",
    ] as const)
      for (const bad of ["rfdetr", "batch", "gpu"])
        expect([key, bad, flagValueProblem(FLAG_CATALOGUE[key], bad)]).not.toEqual([
          key,
          bad,
          null,
        ]);
  });

  it("video storage is the local fake and the video privacy switch is off in every environment, both global only", () => {
    for (const env of ENVS) {
      expect(defaultFlags(env)["video.storage.provider"]).toBe("fake");
      expect(defaultFlags(env)["video.privacy.assessmentSigned"]).toBe(false);
    }
    expect(overrideRefusal(FLAG_CATALOGUE, "video.storage.provider", "tenant", "s3")).toBe(
      "not_overridable",
    );
    expect(overrideRefusal(FLAG_CATALOGUE, "video.storage.provider", "user", "s3")).toBe(
      "not_overridable",
    );
    expect(overrideRefusal(FLAG_CATALOGUE, "video.storage.provider", "global", "s3")).toBeNull();
    // The Doha bucket is a global choice too, never per academy or per member.
    expect(overrideRefusal(FLAG_CATALOGUE, "video.storage.provider", "global", "gcs")).toBeNull();
    for (const layer of ["tenant", "user"] as const)
      expect(overrideRefusal(FLAG_CATALOGUE, "video.storage.provider", layer, "gcs")).toBe(
        "not_overridable",
      );
    for (const layer of ["tenant", "user"] as const)
      expect(overrideRefusal(FLAG_CATALOGUE, "video.privacy.assessmentSigned", layer, true)).toBe(
        "not_overridable",
      );
    expect(
      overrideRefusal(FLAG_CATALOGUE, "video.privacy.assessmentSigned", "global", true),
    ).toBeNull();
    expect(FLAG_CATALOGUE["video.privacy.assessmentSigned"].label).toContain(
      "dpia-video-analysis.md",
    );
  });

  it("the EU / US GPU switches are off in every environment and global only (ADR 0073 addendum)", () => {
    for (const key of ["video.privacy.gpuTransferAssessed", "video.gpu.usFallback"] as const) {
      const def: FlagDefinition = FLAG_CATALOGUE[key];
      expect([key, def.kind, def.type, def.tenantOverridable, def.userOverridable]).toEqual([
        key,
        "capability",
        "boolean",
        false,
        false,
      ]);
      for (const env of ENVS) expect([key, env, defaultFlags(env)[key]]).toEqual([key, env, false]);
      for (const layer of ["tenant", "user"] as const)
        expect([key, layer, overrideRefusal(FLAG_CATALOGUE, key, layer, true)]).toEqual([
          key,
          layer,
          "not_overridable",
        ]);
      expect([key, overrideRefusal(FLAG_CATALOGUE, key, "global", true)]).toEqual([key, null]);
    }
    expect(FLAG_CATALOGUE["video.privacy.gpuTransferAssessed"].label).toContain(
      "dpia-video-analysis.md",
    );
  });
});

describe("AI allowances flags (owner decision 2026-11-12, lane allowances)", () => {
  const ENVS = ["development", "staging", "production"] as const;
  const values = (env: (typeof ENVS)[number]) => defaultFlags(env) as Record<string, unknown>;

  it("the video allowance is on from launch, the two pack switches stay off; an operator may set them per academy", () => {
    for (const key of ["ai.video.allowance", "billing.packs.sidekick", "billing.packs.video"]) {
      const want = key === "ai.video.allowance";
      const wantAt = (env: (typeof ENVS)[number]) => want && env !== "development";
      for (const env of ENVS) expect([env, key, values(env)[key]]).toEqual([env, key, wantAt(env)]);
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
  it("video.skillsChallenges is a tenant capability, on in staging only", () => {
    const def = (FLAG_CATALOGUE as Record<string, { kind: string; type: string }>)[
      "video.skillsChallenges"
    ];
    expect([def?.kind, def?.type]).toEqual(["capability", "boolean"]);
    for (const env of ["development", "staging", "production"] as const)
      expect((defaultFlags(env) as Record<string, unknown>)["video.skillsChallenges"]).toBe(
        env === "staging",
      );
    expect(overrideRefusal(FLAG_CATALOGUE, "video.skillsChallenges", "tenant", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "video.skillsChallenges", "user", true)).toBe(
      "not_overridable",
    );
  });
});

describe("launch scope defaults (owner decision 2026-11-14: everything in launch scope)", () => {
  const ENVS = ["development", "staging", "production"] as const;
  const at = (env: (typeof ENVS)[number], key: string) =>
    (defaultFlags(env) as Record<string, unknown>)[key];

  it("the other capabilities in the launch scope are on in staging and production", () => {
    // Development keeps what it had: on for the first five, off for sites.coedit.
    const devOn: Record<string, boolean> = {
      "collaboration.liveBoards": true,
      "frontDesk.mobilePayments": true,
      "facilities.hireDeposits": true,
      "sites.builder": true,
      "sites.renderer": true,
      "sites.coedit": false,
    };
    for (const [key, dev] of Object.entries(devOn))
      expect([key, ENVS.map((e) => at(e, key))]).toEqual([key, [dev, true, true]]);
  });

  it("Studio props run on the fake provider only: on in development and staging, off in production", () => {
    expect(ENVS.map((e) => at(e, "studio.props"))).toEqual([true, true, false]);
  });

  it("SVG logos stay off until the independent security review of the sanitiser is signed", () => {
    for (const env of ENVS) expect(at(env, "branding.svgLogo")).toBe(false);
  });

  it("walkthroughs and early access are not part of the launch scope change", () => {
    expect(ENVS.map((e) => at(e, "walkthroughs"))).toEqual([true, false, false]);
    for (const env of ENVS) expect(at(env, "earlyAccess")).toBe(false);
  });

  it("the platform switches that make outside processing code, not policy, are off everywhere and platform only", () => {
    for (const key of [
      // OCR sends a document to AWS Textract in eu-west-1 (outside the UAE).
      "documents.ocr.textract",
      // Outside social publishing waits for a lawyer to read the consent wording (CD-22).
      "community.externalPublishing.available",
      // Cloudflare Stream stores community video outside the UAE.
      "community.video.available",
    ]) {
      for (const env of ENVS) expect([key, env, at(env, key)]).toEqual([key, env, false]);
      expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", true)).toBe("not_overridable");
      expect(overrideRefusal(FLAG_CATALOGUE, key, "user", true)).toBe("not_overridable");
      expect(overrideRefusal(FLAG_CATALOGUE, key, "global", true)).toBeNull();
    }
  });

  it("what the owner kept off stays off, and the video runner stays the fake", () => {
    for (const key of [
      "tenancy.signup.regionPicker",
      "ai.publicHelp",
      "ai.anthropic.globalAssessed",
      "ai.provider.bedrock",
      "ai.credits.tokenPriced",
      "billing.packs.sidekick",
      "billing.packs.video",
      "branding.import.contextDev",
      "marketing.crm.twenty",
      "studio.layout.v2",
    ])
      for (const env of ENVS) expect([key, env, at(env, key)]).toEqual([key, env, false]);
    expect(ENVS.map((e) => at(e, "verification.provider.didit"))).toEqual([true, true, false]);
    expect(ENVS.map((e) => at(e, "pay.requireBusinessVerification"))).toEqual([false, true, false]);
    for (const env of ENVS) {
      expect(at(env, "video.analysis.runner")).toBe("fake");
      expect(at(env, "ai.provider.default")).toBe("anthropic");
    }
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
