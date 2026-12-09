/*
 * The flag catalogue's defaults and rules per environment (flags.ts): module flags, launch scope,
 * the AI day-1 set, the provider defaults (Amazon Bedrock is the platform default since ACA-2892)
 * and who may override what.
 */
import { BUSINESS_TYPES } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  businessTypeModules,
  FEATURE_MODULES,
  NEVER_TYPE_HIDDEN,
  TYPE_GATED_MODULES,
  TYPE_MODULES,
  typeAllows,
  typeHidesNeverHidden,
  typeModulesAddable,
  defaultFlags,
  FLAG_CATALOGUE,
  type FlagDefinition,
  type FlagKey,
  type FlagLayer,
  flagValueProblem,
  isStrictEnv,
  MODULE_FLAGS,
  MODULE_KEYS,
  type AppEnv,
  type ModuleFlag,
  type ModuleKey,
  moduleEnabled,
  moduleFlags,
  overrideRefusal,
  PILOT_OFF_MODULES,
  resolveAppEnv,
  WEB_SEARCH_SEED_DOMAINS,
  layerFlags,
} from "../flags";
import { FLAG_META } from "../flags.meta";

/**
 * The AI flags on in production from day 1 (owner decision 2026-11-25, "enable all ai day 1",
 * relayed by the CTO): the AI addendum's section 3 rows. On in staging, off in development (a
 * local backend and `encore test` start from the flag off), except `ai.engine`, which development
 * keeps on. The CTO ruling of 27 Nov keeps web search staging-only, `studio.layout.v2` staging-only
 * (and with it the Live Board participant, which renders only in v2: ACA-1439). Token-priced
 * credits are on from launch (owner approval 27 Nov, FIG-88). Public help joins the day-1 set with
 * the owner's "all on now" (28 Nov 2026, FIG-88: the CTO lifts his 27 Nov hold), under its 200
 * credits a day cap.
 */
const AI_DAY1_ON = [
  "ai.engine",
  "ai.agent",
  "ai.threads",
  "ai.helpDocs",
  "ai.studio.agent",
  "ai.uiTools",
  "ai.studio.sessionDraft",
  "ai.match.halfTime",
  "ai.match.reports",
  "ai.stories.captions",
  "billing.packs.sidekick",
  "ai.credits.tokenPriced",
  "ai.publicHelp",
] as const;
/**
 * Held off in production by the CTO on 2026-11-25 pending the owner: the scheduled workflows act
 * as a member (security review C10 unsigned), the write tools send through messaging, operator
 * assist reads support tickets that can name people.
 */
const AI_DAY1_HELD = [
  "ai.workflows.coachBrief",
  "ai.workflows.familyWeekly",
  "ai.workflows.termReports",
  "ai.agent.writeTools",
  "ai.operator.assist",
] as const;
/**
 * Off in production: the held flags, the video family, the video packs, and (CTO ruling 27 Nov)
 * web search and the Studio v2 shell with its Live Board participant.
 */
const AI_DAY1_OFF = [
  ...AI_DAY1_HELD,
  "ai.webSearch",
  "studio.layout.v2",
  "ai.studio.liveParticipant",
  "video.analysis",
  "ai.video.summaries",
  "ai.video.ask",
  "video.highlights",
  "video.trialDay",
  "video.skillsChallenges",
  "video.analysis.calibration",
  "video.analysis.playerStats",
  "video.analysis.matchData",
  "video.analysis.dataPlatform",
  "video.studioMoment",
  "billing.packs.video",
] as const;

/**
 * On in staging, off in production until something outside the code exists: a real video runner
 * for the video family (the runner is the local fake), and `stories.auto`; web search stays
 * staging-only too (CTO ruling 27 Nov).
 */
const STAGING_ONLY = new Set([
  ...AI_DAY1_HELD,
  "stories.auto",
  "ai.webSearch",
  // The video family: the runner is the local fake.
  "video.analysis",
  "ai.video.summaries",
  "video.analysis.calibration",
  "video.analysis.playerStats",
  "video.analysis.matchData",
  "video.analysis.dataPlatform",
  "video.studioMoment",
  "ai.video.ask",
  "video.highlights",
  "video.trialDay",
  "video.skillsChallenges",
  // The Coach Studio redesign: production after the v1/v2 board-parity check (ACA-1439), and the
  // Live Board participant that renders only in it.
  "studio.layout.v2",
  "ai.studio.liveParticipant",
  // Unheld ideas (owner 28 Nov late): every new feature is off by default per academy in production.
  "palette.actions",
  "desktop.launcher",
]);
/**
 * The modules off by default in production. The owner's ruling of 28 Nov 2026 ("all on now",
 * FIG-88) changes this expected set: the seventeen modules D2 (ACA-2011, 21 Nov 2026) cut for the
 * Oryx pilot are on again, and only community, globalIds and wearables stay off, with mediaday (AI
 * portraits of children: waits for its privacy assessment) and showcase (new pictures of children:
 * waits for its video renderer and DPIA addendum, spec 059). The CTO's ruling of 2 Dec 2026
 * (FIG-88, all features ON for 14 Dec) took workforce out of the set.
 */
const PILOT_OFF_SET = ["community", "globalIds", "mediaday", "showcase", "wearables"];
/** The seventeen modules the owner switched on on 28 Nov 2026 ("all on now", FIG-88). */
const ALL_ON_2026_11_28: readonly ModuleKey[] = [
  "awards",
  "bookings",
  "competition",
  "enrollment",
  "expenses",
  "financeOps",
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
];
/** The pilot-off list as plain keys (read by a module key below). */
const PILOT_OFF: readonly string[] = PILOT_OFF_MODULES;
/**
 * What stays off in production after the owner's "all on now" (28 Nov 2026, FIG-88). Workforce
 * was in this list until the CTO's ruling of 2 Dec 2026 (FIG-88, all features ON for 14 Dec).
 */
const STAY_OFF_2026_11_28: { modules: readonly ModuleKey[]; capabilities: readonly FlagKey[] } = {
  modules: ["community", "globalIds", "mediaday", "wearables"],
  capabilities: ["video.analysis", "billing.packs.video"],
};
/** Every app environment, for the public help chat's defaults. */
const APP_ENVS: readonly AppEnv[] = ["development", "staging", "production"];

/**
 * Staging and production: development keeps what it had. Nothing is kept off everywhere any more:
 * token-priced credits came on 27 Nov and public help on 28 Nov (FIG-88).
 */
const expectedAt = (key: string, env: "development" | "staging" | "production") =>
  env === "development" ? false : STAGING_ONLY.has(key) ? env === "staging" : true;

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

  it("every module is on in production but the pilot-off set (owner decision 28 Nov 2026, all on, FIG-88)", () => {
    // Switched on 2026-11-14, cut back for the Oryx pilot by D2 (ACA-2011) and switched on again by
    // the owner's "all on now": only community, globalIds and wearables stay off, with mediaday (AI
    // portraits of children) until its privacy assessment is signed and showcase until its renderer
    // and DPIA addendum exist; workforce came on with the CTO's ruling of 2 Dec 2026 (FIG-88). What
    // protects each module is code, not this default.
    expect([...PILOT_OFF_MODULES].sort()).toEqual(PILOT_OFF_SET);
    expect(MODULE_KEYS.filter((k) => !MODULE_FLAGS[k].pilot).sort()).toEqual(PILOT_OFF_SET);
    // Each carries a note saying why (the next reader of flags.ts).
    for (const k of PILOT_OFF_MODULES) expect(MODULE_FLAGS[k], k).toHaveProperty("note");
    // Staging: on, except the two that cannot work there (no person registry, no Footbar client)
    // and mediaday (built and kept switched off until its privacy assessment is signed).
    expect(
      MODULE_KEYS.filter((k) => (MODULE_FLAGS[k] as { staging?: boolean }).staging === false),
    ).toEqual(["globalIds", "wearables", "mediaday"]);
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
        k !== "globalIds" && k !== "wearables" && k !== "mediaday",
      ]);
    }
    // safeguarding and raiseConcern switch together (a concern needs a queue to land in).
    expect(MODULE_FLAGS.raiseConcern.pilot).toBe(MODULE_FLAGS.safeguarding.pilot);
  });

  it("a new academy starts with every module but the kept-off ones; those wait for an operator", () => {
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
      ...ALL_ON_2026_11_28,
    ] as const)
      expect(prod[k], k).toBe(true);
    for (const k of PILOT_OFF_SET) expect(prod[k as ModuleKey], k).toBe(false);
    // Staging stays on for the kept-off modules, so testers still see them (not globalIds, wearables,
    // and not mediaday until its privacy assessment is signed).
    const staging = defaultFlags("staging");
    for (const k of PILOT_OFF_SET)
      expect(staging[k as ModuleKey], k).toBe(
        k !== "globalIds" && k !== "wearables" && k !== "mediaday",
      );
    // Off is a default, not a removal: an operator may switch each on (or off) for one academy.
    for (const k of PILOT_OFF_MODULES)
      expect(overrideRefusal(FLAG_CATALOGUE, k, "tenant", true)).toBeNull();
    // A module the server does not gate refuses the override instead (CTO ruling D2 (b), ACA-2583):
    // switched off for one academy, its screens would hide while the server still answered.
    for (const v of [true, false])
      expect(overrideRefusal(FLAG_CATALOGUE, "safeguarding", "tenant", v)).toBe("not_overridable");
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

describe('owner decision 28 Nov 2026 ("all on now", FIG-88)', () => {
  it("switches the seventeen D2 modules on in production, and they stay tenant-overridable", () => {
    const prod = defaultFlags("production");
    expect(ALL_ON_2026_11_28).toHaveLength(17);
    for (const k of ALL_ON_2026_11_28) {
      expect([k, MODULE_FLAGS[k].pilot]).toEqual([k, true]);
      expect([k, prod[k]]).toEqual([k, true]);
      expect([k, PILOT_OFF.includes(k)]).toEqual([k, false]);
      // An operator can still switch one off for one academy.
      expect(overrideRefusal(FLAG_CATALOGUE, k, "tenant", false)).toBeNull();
    }
  });

  it("keeps community, globalIds, mediaday, wearables, the video analysis family and the video packs off", () => {
    const prod = defaultFlags("production");
    for (const k of STAY_OFF_2026_11_28.modules) {
      expect([k, prod[k]]).toEqual([k, false]);
      expect([k, PILOT_OFF.includes(k)]).toEqual([k, true]);
    }
    for (const k of STAY_OFF_2026_11_28.capabilities) expect([k, prod[k]]).toEqual([k, false]);
    // The runner stays the local fake: no real video worker runs in production.
    expect(prod["video.analysis.runner"]).toBe("fake");
  });

  it("turns the public help chat on in staging and production under the 200 credits a day cap, global only", () => {
    for (const env of APP_ENVS) {
      expect([env, defaultFlags(env)["ai.publicHelp"]]).toEqual([env, env !== "development"]);
      expect([env, defaultFlags(env)["ai.publicHelp.dailyCapCredits"]]).toEqual([env, 200]);
    }
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.publicHelp", "global", false)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.publicHelp", "tenant", true)).toBe(
      "not_overridable",
    );
  });

  it("keeps the Help Centre Assistant off in every environment, global only (ACA-2732)", () => {
    for (const env of APP_ENVS)
      expect([env, defaultFlags(env)["ai.publicHelp.docs"]]).toEqual([env, false]);
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.publicHelp.docs", "global", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.publicHelp.docs", "tenant", true)).toBe(
      "not_overridable",
    );
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.publicHelp.docs", "user", true)).toBe(
      "not_overridable",
    );
    expect(AI_DAY1_ON).not.toContain("ai.publicHelp.docs");
  });

  it("keeps the public AI's Turnstile check off (inert) in every environment, global only (ACA-2952)", () => {
    for (const env of APP_ENVS)
      expect([env, defaultFlags(env)["ai.publicHelp.turnstile"]]).toEqual([env, false]);
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.publicHelp.turnstile", "global", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.publicHelp.turnstile", "tenant", true)).toBe(
      "not_overridable",
    );
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.publicHelp.turnstile", "user", true)).toBe(
      "not_overridable",
    );
    expect(AI_DAY1_ON).not.toContain("ai.publicHelp.turnstile");
  });

  it("keeps Turnstile on the password forms off (inert) in every environment, global only (ACA-2952 wave 2)", () => {
    const key = "identity.turnstile.passwordForms";
    for (const env of APP_ENVS) expect([env, defaultFlags(env)[key]]).toEqual([env, false]);
    expect(overrideRefusal(FLAG_CATALOGUE, key, "global", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", true)).toBe("not_overridable");
    expect(overrideRefusal(FLAG_CATALOGUE, key, "user", true)).toBe("not_overridable");
  });
});

describe("AI platform kill switch", () => {
  it("is on everywhere from day 1 (owner decision 2026-11-25); an operator can still flip it globally", () => {
    // The engine trusts it only when read from the flag store (flagOnFromStore), so the default
    // never switches AI on when the store is unreadable: the kill switch still fails closed.
    expect(defaultFlags("development")["ai.engine"]).toBe(true);
    expect(defaultFlags("staging")["ai.engine"]).toBe(true);
    expect(defaultFlags("production")["ai.engine"]).toBe(true);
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

describe("Bedrock provider flag (on in staging; off in production since 9 Dec 2026, ACA-4070)", () => {
  const KEY = "ai.provider.bedrock";

  it("is on in staging, off in production (Claude API, owner 9 Dec) and off in development (no key in CI)", () => {
    expect(defaultFlags("development")[KEY]).toBe(false);
    expect(defaultFlags("staging")[KEY]).toBe(true);
    expect(defaultFlags("production")[KEY]).toBe(false);
    expect(FLAG_META[KEY]).toMatchObject({ permanent: true });
  });

  it("no academy or user can turn it off: the write is refused at both layers", () => {
    expect(FLAG_CATALOGUE[KEY]).toMatchObject({ tenantOverridable: false, userOverridable: false });
    for (const value of [false, true, null])
      for (const layer of ["tenant", "user"] as const)
        expect(
          overrideRefusal(FLAG_CATALOGUE, KEY, layer, value),
          `${layer} ${String(value)}`,
        ).toBe("not_overridable");
  });

  it("a stored tenant or user value is ignored when read", () => {
    for (const [env, want] of [
      ["staging", true],
      ["production", false],
    ] as const) {
      const v = layerFlags(FLAG_CATALOGUE, env, {
        tenant: { [KEY]: !want },
        user: { [KEY]: !want },
      });
      expect(v[KEY], env).toBe(want);
    }
  });

  it("the only off switch is the operator's global override (the incident kill switch)", () => {
    expect(overrideRefusal(FLAG_CATALOGUE, KEY, "global", false)).toBeNull();
    for (const env of ["staging", "production"] as const)
      expect(layerFlags(FLAG_CATALOGUE, env, { global: { [KEY]: false } })[KEY], env).toBe(false);
    // An operator can switch it on in development (a global override).
    expect(overrideRefusal(FLAG_CATALOGUE, KEY, "global", true)).toBeNull();
    expect(layerFlags(FLAG_CATALOGUE, "development", { global: { [KEY]: true } })[KEY]).toBe(true);
  });

  it("defaults to the Claude API (ACA-2554, owner 2 Dec), Bedrock tier defaults in eu-north-1, and no per-capability override (safe)", () => {
    for (const env of ["development", "staging", "production"] as const) {
      const f = defaultFlags(env);
      expect(f["ai.provider.default"], env).toBe("anthropic");
      expect(f["ai.provider.byCapability"], env).toBe("");
      expect(f["ai.model.deep"], env).toBe("moonshotai.kimi-k2.5");
      expect(f["ai.model.main"], env).toBe("zai.glm-5");
      expect(f["ai.model.fast"], env).toBe("zai.glm-4.7-flash");
      expect(f["ai.model.vision"], env).toBe("moonshotai.kimi-k2.5");
      expect(f["ai.bedrock.region"], env).toBe("eu-north-1");
    }
    for (const key of [
      "ai.provider.default",
      "ai.provider.byCapability",
      "ai.model.deep",
      "ai.model.main",
      "ai.model.fast",
      "ai.model.vision",
      "ai.bedrock.region",
    ])
      expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", "bedrock"), key).toBe(
        "not_overridable",
      );
  });

  it("the athlete-data gate (the master over the academy's choice) is off in production until the CTO switches it on (ACA-2554, HIGH)", () => {
    const G = "ai.provider.anthropicAthleteData";
    expect(defaultFlags("development")[G]).toBe(true);
    expect(defaultFlags("staging")[G]).toBe(true);
    expect(defaultFlags("production")[G]).toBe(false);
    expect(overrideRefusal(FLAG_CATALOGUE, G, "tenant", true)).toBe("not_overridable");
    expect(overrideRefusal(FLAG_CATALOGUE, G, "user", true)).toBe("not_overridable");
    expect(overrideRefusal(FLAG_CATALOGUE, G, "global", true)).toBeNull();
  });
});

describe("assistant phase 2 flags (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md items 7–9)", () => {
  const OFF = ["ai.routing.smallModel", "ai.promptCaching"] as const;

  it("routing, caching and help are on in staging and production; the workflows are held off in production", () => {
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

  it("names Haiku 5.5 as the Claude API small model and GLM-4.7 Flash as Bedrock's fast tier", () => {
    for (const env of ["development", "staging", "production"] as const) {
      expect(defaultFlags(env)["ai.anthropic.smallModel"]).toBe("claude-haiku-5-5");
      expect(defaultFlags(env)["ai.model.fast"]).toBe("zai.glm-4.7-flash");
    }
  });
});

describe("assistant phase 3 flags (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md items 11–13)", () => {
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
      expect(defaultFlags(env)["ai.studio.agent"], env).toBe(env !== "development");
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
  it("every AI phase 1-3 capability is on in staging; production too except the held ones; brand import stays off", () => {
    // Owner decision 2026-11-14 ("everything in launch scope"), on in production from day 1 (owner
    // decision 2026-11-25). What still gates each one is code: the academy's own AI switch, the
    // accepted notice, the child's AI consent, the minors rule.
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

describe("generated AI tools (ACA-2721)", () => {
  const envs: readonly Parameters<typeof defaultFlags>[0][] = [
    "development",
    "staging",
    "production",
  ];
  it("are off in every environment; only an operator or one academy (the staging demo) turns them on", () => {
    for (const env of envs)
      expect([env, defaultFlags(env)["ai.tools.generated"]]).toEqual([env, false]);
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.tools.generated", "global", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.tools.generated", "tenant", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.tools.generated", "user", true)).toBe(
      "not_overridable",
    );
  });
});

describe("the hand-written role tool set (ACA-2722)", () => {
  it("is off in every environment; only an operator or one academy (the staging demo) turns it on", () => {
    const envs: readonly Parameters<typeof defaultFlags>[0][] = [
      "development",
      "staging",
      "production",
    ];
    const keys: readonly (keyof ReturnType<typeof defaultFlags>)[] = [
      "ai.tools.roleSet",
      "ai.personas.frontdesk",
    ];
    for (const key of keys) {
      for (const env of envs) expect([key, env, defaultFlags(env)[key]]).toEqual([key, env, false]);
      expect(overrideRefusal(FLAG_CATALOGUE, key, "global", true)).toBeNull();
      expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", true)).toBeNull();
      expect(overrideRefusal(FLAG_CATALOGUE, key, "user", true)).toBe("not_overridable");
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
    "video.analysis.matchData": "tenant",
    "video.analysis.dataPlatform": "tenant",
    // AI scope wave 2, video core (slice w2-studio-moment-ask).
    "video.studioMoment": "tenant",
    "ai.video.ask": "tenant",
    "video.highlights": "tenant",
    "video.trialDay": "tenant",
    // K1 (ACA-703): an operator turns it on per academy.
    "palette.actions": "tenant",
    // K2 (ACA-1201): the desktop launcher, per academy.
    "desktop.launcher": "tenant",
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

  it("the video runner is the local fake everywhere; one academy may be overridden (the pilot), never one member", () => {
    for (const env of ENVS) expect(defaultFlags(env)["video.analysis.runner"]).toBe("fake");
    expect(
      overrideRefusal(FLAG_CATALOGUE, "video.analysis.runner", "tenant", "cloudrun"),
    ).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "video.analysis.runner", "user", "cloudrun")).toBe(
      "not_overridable",
    );
    expect(overrideRefusal(FLAG_CATALOGUE, "video.analysis.runner", "global", "rfdetr")).toBeNull();
  });

  it("the pilot (ACA-2506): video.analysis and the runners per academy; the privacy and GPU switches stay global only", () => {
    // video.analysis itself: off in production, on for one academy through the tenant layer.
    expect(defaultFlags("production")["video.analysis"]).toBe(false);
    expect(overrideRefusal(FLAG_CATALOGUE, "video.analysis", "tenant", true)).toBeNull();
    // No academy can sign the assessment, assess the GPU transfer, use the US job or move storage.
    const globalOnly: FlagKey[] = [
      "video.privacy.assessmentSigned",
      "video.privacy.gpuTransferAssessed",
      "video.gpu.usFallback",
    ];
    const notGlobal: FlagLayer[] = ["tenant", "user"];
    for (const key of globalOnly) {
      for (const env of ENVS) expect([key, env, defaultFlags(env)[key]]).toEqual([key, env, false]);
      for (const layer of notGlobal)
        expect([key, layer, overrideRefusal(FLAG_CATALOGUE, key, layer, true)]).toEqual([
          key,
          layer,
          "not_overridable",
        ]);
    }
    expect(overrideRefusal(FLAG_CATALOGUE, "video.storage.provider", "tenant", "gcs")).toBe(
      "not_overridable",
    );
  });

  it("each kind of video work has its own runner flag: fake everywhere, per academy for the pilot (never per member), cloudrun and cloudrun-gpu allowed (ADR 0073 and its addendum)", () => {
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
        true,
        false,
      ]);
      expect([key, def.format]).toEqual([key, { kind: "enum", values: [...values] }]);
      const pilotLayers: FlagLayer[] = ["global", "tenant"];
      for (const layer of pilotLayers)
        for (const value of ["fake", "cloudrun", "cloudrun-gpu"])
          expect([key, layer, value, overrideRefusal(FLAG_CATALOGUE, key, layer, value)]).toEqual([
            key,
            layer,
            value,
            null,
          ]);
      // Never per member; and a "cloudrun-gpu" override still needs the global transfer
      // assessment in the video service (runner-choice.ts `gpuOverrideRefusal`).
      for (const value of ["fake", "cloudrun", "cloudrun-gpu"])
        expect([key, value, overrideRefusal(FLAG_CATALOGUE, key, "user", value)]).toEqual([
          key,
          value,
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

  it("the video allowance and the Sidekick packs are on from launch, the video packs stay off; an operator may set them per academy", () => {
    for (const key of ["ai.video.allowance", "billing.packs.sidekick", "billing.packs.video"]) {
      const want = key !== "billing.packs.video";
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
    // Development keeps what it had: on for all six (sites.coedit joined them on 15 Nov, owner:
    // "everything is enabled on day 1", so a local backend shows the co-editing editor too).
    const devOn: Record<string, boolean> = {
      "collaboration.liveBoards": true,
      "frontDesk.mobilePayments": true,
      "facilities.hireDeposits": true,
      "sites.builder": true,
      "sites.renderer": true,
      "sites.coedit": true,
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

  it("desk hardware switches stay off everywhere until an operator turns one on for one academy (ACA-2792)", () => {
    for (const key of [
      "peripherals.barcodeScanner",
      "peripherals.receiptPrinter",
      "peripherals.cashDrawer",
      "peripherals.labelPrinter",
      "peripherals.cardTerminal",
    ]) {
      for (const env of ENVS) expect([key, env, at(env, key)]).toEqual([key, env, false]);
      expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", true)).toBeNull();
      expect(overrideRefusal(FLAG_CATALOGUE, key, "user", true)).toBe("not_overridable");
    }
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
      // Venue cameras (ACA-2830): the platform kill switch; live video sits on Cloudflare Stream.
      "venue.cameras.available",
    ]) {
      for (const env of ENVS) expect([key, env, at(env, key)]).toEqual([key, env, false]);
      expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", true)).toBe("not_overridable");
      expect(overrideRefusal(FLAG_CATALOGUE, key, "user", true)).toBe("not_overridable");
      expect(overrideRefusal(FLAG_CATALOGUE, key, "global", true)).toBeNull();
    }
  });

  it("venue cameras (ACA-2830): the academy Ops switch is off everywhere and per academy only", () => {
    for (const env of ENVS) expect([env, at(env, "venue.cameras")]).toEqual([env, false]);
    expect(overrideRefusal(FLAG_CATALOGUE, "venue.cameras", "tenant", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "venue.cameras", "user", true)).toBe("not_overridable");
  });

  it("staff photo notice hide (ACA-683 #8c, #8d d4b): off everywhere, per academy, a dated rollout", () => {
    const KEY = "staffPhoto.hideUnacknowledgedPublished";
    for (const env of ENVS) expect([env, at(env, KEY)]).toEqual([env, false]);
    // A pilot academy first: the academy layer may turn it on; a member never.
    expect(overrideRefusal(FLAG_CATALOGUE, KEY, "tenant", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, KEY, "user", true)).toBe("not_overridable");
    expect(overrideRefusal(FLAG_CATALOGUE, KEY, "global", true)).toBeNull();
    expect(STAGING_ONLY.has(KEY)).toBe(false);
    expect(FLAG_META[KEY]).toMatchObject({ owner: "safety", removal: "ACA-2964" });
  });

  it("staff photo viewer by grant dates (ACA-2956): off everywhere, platform-wide, a dated rollout", () => {
    const KEY = "staffPhoto.viewerStaffByGrantDates";
    for (const env of ENVS) expect([env, at(env, KEY)]).toEqual([env, false]);
    expect(overrideRefusal(FLAG_CATALOGUE, KEY, "tenant", true)).toBe("not_overridable");
    expect(overrideRefusal(FLAG_CATALOGUE, KEY, "user", true)).toBe("not_overridable");
    expect(overrideRefusal(FLAG_CATALOGUE, KEY, "global", true)).toBeNull();
    expect(STAGING_ONLY.has(KEY)).toBe(false);
    expect(FLAG_META[KEY]).toMatchObject({ owner: "safety", removal: "ACA-2956" });
  });

  it("coach live view (ACA-2833): off everywhere, per academy only, in no all-on list", () => {
    for (const env of ENVS) expect([env, at(env, "venue.cameras.liveView")]).toEqual([env, false]);
    expect(overrideRefusal(FLAG_CATALOGUE, "venue.cameras.liveView", "tenant", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "venue.cameras.liveView", "user", true)).toBe(
      "not_overridable",
    );
    // Not on in staging either, and not part of the AI day-1 lists.
    expect(STAGING_ONLY.has("venue.cameras.liveView")).toBe(false);
    expect(AI_DAY1_OFF.map(String).includes("venue.cameras.liveView")).toBe(false);
  });

  it("what the owner kept off stays off, and the video runner stays the fake", () => {
    for (const key of [
      "tenancy.signup.regionPicker",
      "ai.anthropic.globalAssessed",
      "billing.packs.video",
      "branding.import.contextDev",
      "marketing.crm.twenty",
      // ACA-1521: off by default per academy, an Ops switch (owner decision 28 Nov late, FIG-88).
      "marketing.metaAds",
      "marketing.boost",
    ])
      for (const env of ENVS) expect([key, env, at(env, key)]).toEqual([key, env, false]);
    // ACA-1439: the Coach Studio redesign is on in staging only (the AI Live Board participant
    // renders only in v2), and the Live Board participant follows the same environments.
    expect(ENVS.map((e) => at(e, "studio.layout.v2"))).toEqual([false, true, false]);
    expect(ENVS.map((e) => at(e, "ai.studio.liveParticipant"))).toEqual([false, true, false]);
    expect(ENVS.map((e) => at(e, "verification.provider.didit"))).toEqual([true, true, false]);
    expect(ENVS.map((e) => at(e, "pay.requireBusinessVerification"))).toEqual([false, true, false]);
    for (const env of ENVS) {
      expect(at(env, "video.analysis.runner")).toBe("fake");
      // ACA-2554 (owner, 2 Dec 2026): the Claude API is the platform default everywhere;
      // Bedrock stays a mapped fallback route.
      expect(at(env, "ai.provider.default")).toBe("anthropic");
    }
  });
});

describe('AI on from day 1 in production (owner decision 2026-11-25, "enable all ai day 1")', () => {
  it("turns on every listed AI flag in production with no override", () => {
    const prod = defaultFlags("production") as Record<string, unknown>;
    for (const key of AI_DAY1_ON) expect([key, prod[key]]).toEqual([key, true]);
    for (const key of AI_DAY1_ON) expect(Object.hasOwn(FLAG_CATALOGUE, key), key).toBe(true);
  });

  it("keeps the held flags, the video AI family, web search, Studio v2 and the video packs off in production", () => {
    const prod = defaultFlags("production") as Record<string, unknown>;
    for (const key of AI_DAY1_OFF) {
      expect(Object.hasOwn(FLAG_CATALOGUE, key), key).toBe(true);
      expect([key, prod[key]]).toEqual([key, false]);
    }
    expect(prod["video.analysis.runner"]).toBe("fake");
  });

  it("keeps routing, caching, the US inference location and the Claude models in production; the Claude API is the default (ACA-2554)", () => {
    const prod = defaultFlags("production") as Record<string, unknown>;
    expect(prod["ai.routing.smallModel"]).toBe(true);
    expect(prod["ai.promptCaching"]).toBe(true);
    expect(prod["ai.anthropic.inferenceGeo"]).toBe("us");
    expect(prod["ai.provider.default"]).toBe("anthropic");
    expect(prod["ai.anthropic.model"]).toBe("claude-sonnet-5-5");
    expect(prod["ai.anthropic.smallModel"]).toBe("claude-haiku-5-5");
    // Web search domains are the seeded list (ACA-1423); web search itself is off in production.
    expect(prod["ai.webSearch.allowedDomains"]).toBe(WEB_SEARCH_SEED_DOMAINS);
  });

  it("the platform spend ceiling is US$200 a month in production and the public help cap 200 credits a day, both global only", () => {
    expect(defaultFlags("production")["ai.budget.monthlyCapMicros"]).toBe(200_000_000);
    expect(defaultFlags("staging")["ai.budget.monthlyCapMicros"]).toBe(0);
    expect(defaultFlags("development")["ai.budget.monthlyCapMicros"]).toBe(0);
    for (const env of ["development", "staging", "production"] as const)
      expect(defaultFlags(env)["ai.publicHelp.dailyCapCredits"], env).toBe(200);
    for (const key of ["ai.budget.monthlyCapMicros", "ai.publicHelp.dailyCapCredits"]) {
      expect(overrideRefusal(FLAG_CATALOGUE, key, "global", 1)).toBeNull();
      expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", 1)).toBe("not_overridable");
    }
  });

  it("staging matches production for every day-1 AI flag; the held ones stay on in staging", () => {
    for (const key of AI_DAY1_HELD)
      expect([key, defaultFlags("staging")[key]]).toEqual([key, true]);
    const staging = defaultFlags("staging") as Record<string, unknown>;
    const prod = defaultFlags("production") as Record<string, unknown>;
    for (const key of AI_DAY1_ON) expect([key, staging[key]]).toEqual([key, prod[key]]);
  });
});

describe("business-type modules (decision D-1, row 2.49)", () => {
  it("a gym loses competition, progress and medical; keeps core, safeguarding and front desk", () => {
    const m = businessTypeModules("gym", MODULE_KEYS);
    for (const k of ["competition", "goals", "medical", "medicalRecords"])
      expect(m).not.toContain(k);
    for (const k of [
      "schedule",
      "athletes",
      "frontDesk",
      "facilities",
      "safeguarding",
      "raiseConcern",
    ])
      expect(m).toContain(k);
  });

  it("an academy keeps competition but not front desk; a multi-sport academy keeps all", () => {
    expect(businessTypeModules("academy", MODULE_KEYS)).toContain("competition");
    expect(businessTypeModules("academy", MODULE_KEYS)).not.toContain("frontDesk");
    expect(businessTypeModules("multi_sport", MODULE_KEYS)).toEqual([...MODULE_KEYS]);
  });

  it("a module an operator added to the type wins over it; an unknown type reads as an academy", () => {
    expect(businessTypeModules("gym", MODULE_KEYS, ["competition"])).toContain("competition");
    expect(businessTypeModules("academy", MODULE_KEYS, ["frontDesk"])).toContain("frontDesk");
    expect(businessTypeModules("nope", MODULE_KEYS)).toEqual(
      businessTypeModules("academy", MODULE_KEYS),
    );
  });
});

describe("business type as a server rule (CTO ruling 2, ACA-2583)", () => {
  const types = Object.values(BUSINESS_TYPES);

  it("no business type hides safeguarding or raising a concern", () => {
    expect(typeHidesNeverHidden(FEATURE_MODULES, types)).toEqual([]);
    for (const t of types) {
      const m = businessTypeModules(t.key, MODULE_KEYS);
      for (const k of NEVER_TYPE_HIDDEN) expect([t.key, m.includes(k)]).toEqual([t.key, true]);
      for (const k of NEVER_TYPE_HIDDEN) expect(typeModulesAddable(t.key)).not.toContain(k);
    }
    for (const k of NEVER_TYPE_HIDDEN) expect(TYPE_MODULES).not.toContain(k);
  });

  it("must fail: a feature map under which a type hides safeguarding is caught", () => {
    const listsSafeguarding = {
      ...FEATURE_MODULES,
      safeguarding: ["safeguarding", "raiseConcern"],
    };
    expect(typeHidesNeverHidden(listsSafeguarding, types)).toEqual(
      expect.arrayContaining([
        { type: "sports_center", module: "safeguarding" },
        { type: "sports_center", module: "raiseConcern" },
        { type: "gym", module: "safeguarding" },
        { type: "gym", module: "raiseConcern" },
      ]),
    );
    // a type that lists the feature keeps them
    expect(
      typeHidesNeverHidden(listsSafeguarding, [{ key: "x", features: ["safeguarding"] }]),
    ).toEqual([]);
  });

  it("per business type, the three type-gated modules: the server's rule and the client's list agree", () => {
    for (const t of types)
      for (const k of TYPE_GATED_MODULES) {
        const client = businessTypeModules(t.key, MODULE_KEYS).includes(k);
        expect([t.key, k, typeAllows(t.key, k, [])]).toEqual([t.key, k, client]);
        // the type's features decide: medical for the medical modules, reception for the desk
        const feature = k === "frontDesk" ? "reception" : "medical";
        expect([t.key, k, client]).toEqual([t.key, k, t.features.includes(feature)]);
      }
  });

  it("an operator's addition turns one module on, and only a module the type leaves out", () => {
    expect(typeAllows("gym", "medical", [])).toBe(false);
    expect(typeAllows("gym", "medical", ["medical"])).toBe(true);
    expect(typeAllows("gym", "medicalRecords", ["medical"])).toBe(false);
    expect(typeAllows("academy", "frontDesk", ["frontDesk"])).toBe(true);
    expect(typeModulesAddable("academy")).toEqual(["frontDesk"]);
    expect(typeModulesAddable("multi_sport")).toEqual([]);
    expect(typeModulesAddable("gym")).toEqual(
      expect.arrayContaining(["competition", "goals", "medical", "medicalRecords"]),
    );
    // a module no feature governs is never narrowed
    expect(typeAllows("gym", "athletes", [])).toBe(true);
  });

  it("the type-gated modules take no tenant override: the business type is their only per-academy switch", () => {
    for (const k of TYPE_GATED_MODULES) {
      expect(FLAG_CATALOGUE[k].tenantOverridable).toBe(false);
      expect(TYPE_MODULES).toContain(k);
    }
  });
});

/**
 * 3.18 / 3.18c (ACA-799): staff and coaches are on for the pilot (owner decision), and the wiring
 * audit's stale `staff` note ("no backend endpoint yet") is gone: `/staff` reads `GET
 * /tenancy/staff` and invites through `POST /iam/invites`. No module note may claim a backend that
 * is missing; a module that truly lacks one is off with the reason in its note.
 */
describe("staff and coaches flags (3.18c)", () => {
  it("are on for the pilot; coaches shares the staff source", () => {
    expect(MODULE_FLAGS.staff.pilot).toBe(true);
    expect(MODULE_FLAGS.coaches.pilot).toBe(true);
    expect(MODULE_FLAGS.coaches.note).toBe("same source as staff.");
  });

  it("no module note says the backend endpoint is missing", () => {
    const flags: Record<string, ModuleFlag> = MODULE_FLAGS;
    for (const [key, flag] of Object.entries(flags)) {
      expect(flag.note ?? "", key).not.toMatch(/no backend endpoint/i);
    }
  });
});

describe("wearables.webhookAuthV2 (ACA-2952, HIGH)", () => {
  it("is on in development and staging, off in production, global only", () => {
    for (const env of APP_ENVS)
      expect([env, defaultFlags(env)["wearables.webhookAuthV2"]]).toEqual([
        env,
        env !== "production",
      ]);
    expect(overrideRefusal(FLAG_CATALOGUE, "wearables.webhookAuthV2", "global", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "wearables.webhookAuthV2", "tenant", true)).toBe(
      "not_overridable",
    );
    expect(overrideRefusal(FLAG_CATALOGUE, "wearables.webhookAuthV2", "user", true)).toBe(
      "not_overridable",
    );
    expect(FLAG_META["wearables.webhookAuthV2"]?.owner).toBe("coaching");
  });
});

describe("care.consentDataMinimum (ACA-3017, HIGH)", () => {
  it("is on in development and staging, off in production, global only", () => {
    for (const env of APP_ENVS)
      expect([env, defaultFlags(env)["care.consentDataMinimum"]]).toEqual([
        env,
        env !== "production",
      ]);
    expect(overrideRefusal(FLAG_CATALOGUE, "care.consentDataMinimum", "global", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "care.consentDataMinimum", "tenant", true)).toBe(
      "not_overridable",
    );
    expect(overrideRefusal(FLAG_CATALOGUE, "care.consentDataMinimum", "user", true)).toBe(
      "not_overridable",
    );
    expect(FLAG_META["care.consentDataMinimum"]?.owner).toBe("safety");
  });
});

describe("care.medicalReadReason (ACA-3500, HIGH)", () => {
  // ACA-4005 (CTO 3 Dec): an access gate is guarded by default in every environment, production
  // included; a stored global OFF is the only kill switch.
  it("is guarded by default in every environment; a stored global OFF is the only kill switch", () => {
    for (const env of APP_ENVS)
      expect([env, defaultFlags(env)["care.medicalReadReason"]]).toEqual([env, true]);
    expect(overrideRefusal(FLAG_CATALOGUE, "care.medicalReadReason", "global", false)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "care.medicalReadReason", "global", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, "care.medicalReadReason", "tenant", true)).toBe(
      "not_overridable",
    );
    expect(overrideRefusal(FLAG_CATALOGUE, "care.medicalReadReason", "user", true)).toBe(
      "not_overridable",
    );
    expect(FLAG_META["care.medicalReadReason"]?.owner).toBe("safety");
  });

  it("per environment: no stored row is guarded, a stored OFF row turns it off, no academy can", () => {
    const KEY = "care.medicalReadReason";
    for (const env of APP_ENVS) {
      expect([env, layerFlags(FLAG_CATALOGUE, env)[KEY]]).toEqual([env, true]);
      expect([env, layerFlags(FLAG_CATALOGUE, env, { global: { [KEY]: false } })[KEY]]).toEqual([
        env,
        false,
      ]);
      expect([env, layerFlags(FLAG_CATALOGUE, env, { tenant: { [KEY]: false } })[KEY]]).toEqual([
        env,
        true,
      ]);
    }
  });
});

describe("support.ai.redaction (ACA-2896, HIGH)", () => {
  const KEY = "support.ai.redaction";

  it("is on in development and staging and off in production until the test track verifies it", () => {
    expect(defaultFlags("development")[KEY]).toBe(true);
    expect(defaultFlags("staging")[KEY]).toBe(true);
    expect(defaultFlags("production")[KEY]).toBe(false);
    expect(FLAG_META[KEY]).toMatchObject({ owner: "ai", removal: "ACA-2896" });
  });

  it("is global only: no academy or user decides how support text reaches a model", () => {
    expect(FLAG_CATALOGUE[KEY]).toMatchObject({
      kind: "capability",
      type: "boolean",
      tenantOverridable: false,
      userOverridable: false,
    });
  });
});

describe("pass map and spoken note flags (ACA-1430)", () => {
  const KEYS = ["video.passMap", "video.matchNote"] as const;
  const valueAt = (env: AppEnv, key: string) =>
    Object.fromEntries(Object.entries(defaultFlags(env)))[key];

  it("are off in every environment, in no all-on list, set per academy by an operator only", () => {
    for (const key of KEYS) {
      for (const env of APP_ENVS) expect([key, env, valueAt(env, key)]).toEqual([key, env, false]);
      expect(STAGING_ONLY.has(key)).toBe(false);
      expect(new Set<string>(AI_DAY1_ON).has(key)).toBe(false);
      expect(overrideRefusal(FLAG_CATALOGUE, key, "tenant", true)).toBeNull();
      expect(overrideRefusal(FLAG_CATALOGUE, key, "user", true)).toBe("not_overridable");
    }
  });
});

describe('CTO ruling 2 Dec 2026 (FIG-88, "all features ON" for 14 Dec): workforce, shift handover, Payroll and WPS', () => {
  const valueAt = (env: AppEnv, key: string) =>
    Object.fromEntries(Object.entries(defaultFlags(env)))[key];

  it("switches the workforce module on in every environment, and its gate opens in production", () => {
    expect(MODULE_FLAGS.workforce.pilot).toBe(true);
    expect(PILOT_OFF.includes("workforce")).toBe(false);
    for (const env of APP_ENVS) {
      expect([env, valueAt(env, "workforce")]).toEqual([env, true]);
      expect([env, moduleEnabled("workforce", env)]).toEqual([env, true]);
      expect([env, moduleFlags(env)("workforce")]).toEqual([env, true]);
    }
    // The server reads the same layered answer: on with no override at all.
    expect(layerFlags(FLAG_CATALOGUE, "production").workforce).toBe(true);
    // An operator can still pull it for one academy, and the build's kill switch still wins.
    expect(overrideRefusal(FLAG_CATALOGUE, "workforce", "tenant", false)).toBeNull();
    expect(
      layerFlags(FLAG_CATALOGUE, "production", { tenant: { workforce: false } }).workforce,
    ).toBe(false);
    expect(moduleEnabled("workforce", "production", { off: "workforce" })).toBe(false);
    expect(FLAG_META.workforce).toMatchObject({ owner: "platform", permanent: true });
    expect(FLAG_META.workforce?.reason).toMatch(/FIG-88/);
  });

  it("turns the shift handover on in every environment, per academy still", () => {
    for (const env of APP_ENVS)
      expect([env, valueAt(env, "workforce.handover")]).toEqual([env, true]);
    expect(layerFlags(FLAG_CATALOGUE, "production")["workforce.handover"]).toBe(true);
    expect(FLAG_CATALOGUE["workforce.handover"]).toMatchObject({
      kind: "capability",
      type: "boolean",
      tenantOverridable: true,
      userOverridable: false,
    });
    expect(overrideRefusal(FLAG_CATALOGUE, "workforce.handover", "tenant", false)).toBeNull();
    expect(
      layerFlags(FLAG_CATALOGUE, "production", { tenant: { "workforce.handover": false } })[
        "workforce.handover"
      ],
    ).toBe(false);
    expect(FLAG_META["workforce.handover"]?.reason).toMatch(/FIG-88/);
  });

  it("puts Payroll and WPS live in the Apps store in production, global only", () => {
    for (const env of APP_ENVS)
      expect([env, valueAt(env, "apps.payrollWps.live")]).toEqual([env, true]);
    expect(layerFlags(FLAG_CATALOGUE, "production")["apps.payrollWps.live"]).toBe(true);
    expect(overrideRefusal(FLAG_CATALOGUE, "apps.payrollWps.live", "tenant", false)).toBe(
      "not_overridable",
    );
    expect(FLAG_META["apps.payrollWps.live"]?.reason).toMatch(/FIG-88/);
    // The other store switches are not part of this ruling: still off in production.
    for (const key of [
      "apps.payments.live",
      "apps.adsConnector.live",
      "apps.liveStreaming.live",
      "apps.brandedStoreApp.live",
    ])
      expect([key, valueAt("production", key)]).toEqual([key, false]);
  });

  it("leaves the staff status word, showcase and mediaday as they were", () => {
    for (const env of APP_ENVS)
      expect([env, valueAt(env, "workforce.staffStatus")]).toEqual([env, false]);
    expect(valueAt("production", "showcase")).toBe(false);
    expect(valueAt("production", "mediaday")).toBe(false);
  });
});

/*
 * ACA-3565 + ACA-4005 (CTO 3 Dec, access-gate defaults): "Confirm it's you" before a sensitive act
 * guards access, so it is guarded by default in every environment, production included. A missing
 * stored row reads the default here, and the services read a default or an unreadable store as
 * guarded (`stepUpPolicyEnforced`, @academorix/domain); a stored off row is the only kill switch.
 */
describe("security.stepUpPolicy is guarded by default (ACA-4005)", () => {
  for (const env of APP_ENVS)
    it(`is on by default in ${env}`, () => {
      expect(defaultFlags(env)["security.stepUpPolicy"]).toBe(true);
      expect(layerFlags(FLAG_CATALOGUE, env)["security.stepUpPolicy"]).toBe(true);
    });

  it("is switched off only by the platform's own stored row, never per academy or member", () => {
    expect(FLAG_CATALOGUE["security.stepUpPolicy"].tenantOverridable).toBe(false);
    expect(FLAG_CATALOGUE["security.stepUpPolicy"].userOverridable).toBe(false);
    expect(overrideRefusal(FLAG_CATALOGUE, "security.stepUpPolicy", "tenant", false)).toBe(
      "not_overridable",
    );
    expect(overrideRefusal(FLAG_CATALOGUE, "security.stepUpPolicy", "global", false)).toBeNull();
    for (const env of APP_ENVS)
      expect(
        layerFlags(FLAG_CATALOGUE, env, { global: { "security.stepUpPolicy": false } })[
          "security.stepUpPolicy"
        ],
      ).toBe(false);
    expect(FLAG_META["security.stepUpPolicy"]?.reason).toMatch(/guarded by default/);
  });
});
