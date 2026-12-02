/*
 * The provider policy's pure rules (provider-policy.ts, bedrock-policy.ts, provider-features.ts):
 * which provider a call runs on, the athlete-data rule (ACA-2892: athlete data never sent to the
 * Claude API because Bedrock is off unless the academy chose it; fix round: an operator's Claude
 * API route never takes athlete data either), the Claude API as the platform default with the
 * operator's athlete-data gate (ACA-2554, owner 2 Dec 2026; CTO 2 Dec: the gate is the master over
 * the academy's choice), the Bedrock allow-lists and the capability matrix. No Encore.
 *
 * ACA-2554 g2 (CTO, 2 Dec 2026): every case that routes athlete data sets the gate
 * (`anthropicAthleteData`) explicitly, and the gate-independent ones run in both states; no case
 * relies on a default. Only "gate false and gate absent decide alike" leaves it out, on purpose.
 */
import { describe, expect, it } from "vitest";

import { BEDROCK_MODEL_ID, FLAG_CATALOGUE, layerFlags } from "@academorix/api";

import {
  BEDROCK_AREAS,
  BEDROCK_MODEL,
  BEDROCK_MODELS,
  BEDROCK_OFFERS,
  BEDROCK_REGION,
  BEDROCK_REGIONS,
  bedrockAreaOf,
  bedrockModelFrom,
  bedrockOffered,
  bedrockOfferRefused,
  bedrockRegionFrom,
} from "../../ai/functions/bedrock-policy.function";
import {
  CAPABILITY_MATRIX,
  NOT_WITH_PROVIDER,
  featureNotes,
  missingFeature,
  parseNeeds,
  supports,
} from "../functions/provider-features.function";
import {
  ATHLETE_DATA_REFUSED,
  ATHLETE_DATA_REFUSED_CODE,
  BEDROCK_NOTICE_FROM,
  NO_ATHLETE_DATA_CAPABILITIES,
  PLATFORM_DEFAULT_PROVIDER,
  PROVIDER_CHOICES,
  athleteDataGateOn,
  athleteDataMayUseAnthropic,
  athleteDataRefused,
  byCapabilityFrom,
  capabilityExceptions,
  carriesAthleteData,
  choiceOf,
  dataClassOf,
  defaultProviderFrom,
  environmentDefaultProvider,
  flagOnFromStore,
  noticeNamesBedrock,
  noticeVersionAtLeast,
  providerShown,
  resolveProvider,
  selectableChoices,
  selectableProviders,
} from "../functions/provider-policy.function";

const AI_PROVIDERS = ["bedrock", "anthropic"] as const; // config.ts, without Encore
/** Bedrock off, the ACA-2554 gate set explicitly off (spread `gateOn` after it for on). */
const off = {
  bedrockAllowed: false,
  platformDefault: "bedrock" as const,
  byCapability: {},
  anthropicAthleteData: false,
};
/** Bedrock on, the ACA-2554 gate set explicitly off (spread `gateOn` after it for on). */
const on = {
  bedrockAllowed: true,
  platformDefault: "anthropic" as const,
  byCapability: {},
  anthropicAthleteData: false,
};
/** The ACA-2554 gate on (staging today): the academy's own Claude API choice carries athlete data. */
const gateOn = { anthropicAthleteData: true } as const;
/** Both gate states, for the cases the gate must not change. */
const GATE_STATES = [false, true] as const;

describe("provider resolution (one pure function)", () => {
  it("Bedrock off, no athlete data: the Claude API, whatever the academy, default or override say", () => {
    for (const stored of ["bedrock", "anthropic", "default", null, undefined, "x"])
      expect(resolveProvider({ stored, ...off, dataClass: "none" })).toEqual({
        provider: "anthropic",
        source: "bedrock_off",
      });
    expect(
      resolveProvider({
        stored: "bedrock",
        ...off,
        byCapability: { "website.section": "bedrock" },
        capability: "website.section",
        dataClass: "none",
      }),
    ).toEqual({ provider: "anthropic", source: "bedrock_off" });
  });

  it("Bedrock on: the academy's explicit choice, else the platform default", () => {
    // Athlete data with Bedrock on follows the same rules (the platform default here is Bedrock).
    expect(
      resolveProvider({
        stored: "default",
        ...on,
        platformDefault: "bedrock",
        capability: "coach.brief",
        dataClass: "athlete",
      }),
    ).toEqual({ provider: "bedrock", source: "platform" });
    expect(resolveProvider({ stored: "bedrock", ...on })).toEqual({
      provider: "bedrock",
      source: "academy",
    });
    expect(
      resolveProvider({ stored: "anthropic", ...on, platformDefault: "bedrock", ...gateOn }),
    ).toEqual({
      provider: "anthropic",
      source: "academy",
    });
    // A call without athlete data follows the academy's choice whatever the gate says.
    expect(
      resolveProvider({
        stored: "anthropic",
        ...on,
        platformDefault: "bedrock",
        dataClass: "none",
      }),
    ).toEqual({ provider: "anthropic", source: "academy" });
    expect(resolveProvider({ stored: "default", ...on, platformDefault: "bedrock" })).toEqual({
      provider: "bedrock",
      source: "platform",
    });
    expect(resolveProvider({ stored: null, ...on, dataClass: "none" }).provider).toBe("anthropic");
  });

  it("an operator's per-capability override beats the academy and the default", () => {
    const byCapability = {
      "assistant.web": "anthropic" as const,
      "coach.brief": "bedrock" as const,
    };
    // A call without athlete data (athlete data: below, the fix round's operator-route rule).
    expect(
      resolveProvider({
        stored: "bedrock",
        ...on,
        byCapability,
        capability: "assistant.web",
        dataClass: "none",
      }),
    ).toEqual({ provider: "anthropic", source: "capability" });
    // An academy on the platform default follows an override either way.
    expect(
      resolveProvider({ stored: "default", ...on, byCapability, capability: "coach.brief" }),
    ).toEqual({ provider: "bedrock", source: "capability" });
    // Another capability falls through to the academy's choice (athlete data: with the gate on).
    expect(
      resolveProvider({
        stored: "anthropic",
        ...on,
        byCapability,
        capability: "assistant.chat",
        ...gateOn,
      }),
    ).toEqual({ provider: "anthropic", source: "academy" });
  });

  it("an override to Bedrock never replaces an academy's explicit Claude API choice", () => {
    const byCapability = { "coach.brief": "bedrock" as const };
    expect(
      resolveProvider({
        stored: "anthropic",
        ...on,
        byCapability,
        capability: "coach.brief",
        ...gateOn,
      }),
    ).toEqual({ provider: "anthropic", source: "academy" });
  });

  it("lists the capabilities that run off the academy's provider (Settings → AI)", () => {
    const byCapability = {
      "assistant.web": "anthropic" as const,
      "coach.brief": "bedrock" as const,
      "video.summary": "bedrock" as const,
      "website.section": "anthropic" as const,
    };
    const bedrockDefault = { ...on, platformDefault: "bedrock" as const };
    // An override to the Claude API moves only a capability without athlete data.
    expect(capabilityExceptions({ stored: "default", ...bedrockDefault, byCapability })).toEqual([
      { capability: "website.section", provider: "anthropic" },
    ]);
    expect(capabilityExceptions({ stored: "bedrock", ...on, byCapability })).toEqual([
      { capability: "website.section", provider: "anthropic" },
    ]);
    expect(capabilityExceptions({ stored: "anthropic", ...on, byCapability, ...gateOn })).toEqual(
      [],
    );
    // Gate off: the academy's own features (athlete data) run on Bedrock, so the capabilities
    // without athlete data, which follow its Claude API choice, are listed.
    expect(capabilityExceptions({ stored: "anthropic", ...on, byCapability })).toEqual(
      [...NO_ATHLETE_DATA_CAPABILITIES]
        .sort()
        .map((capability) => ({ capability, provider: "anthropic" })),
    );
    expect(capabilityExceptions({ stored: "default", ...off, byCapability })).toEqual([]);
    // Ops' platform default on the Claude API: the academy's features run on Bedrock (athlete
    // data), and the capabilities without athlete data follow the Claude API: the screen lists them.
    expect(providerShown({ stored: "default", ...on })).toBe("bedrock");
    expect(capabilityExceptions({ stored: "default", ...on })).toEqual(
      [...NO_ATHLETE_DATA_CAPABILITIES]
        .sort()
        .map((capability) => ({ capability, provider: "anthropic" })),
    );
  });

  it('reads the platform default strictly: an exact "anthropic" or "bedrock" (ACA-2554)', () => {
    expect(defaultProviderFrom("bedrock")).toBe("bedrock");
    expect(defaultProviderFrom(" bedrock ")).toBe("bedrock");
    expect(defaultProviderFrom("anthropic")).toBe("anthropic");
    expect(defaultProviderFrom(" anthropic ")).toBe("anthropic");
    // Unset, blank or a typo follows the default, which is the Claude API (ACA-2554).
    for (const v of ["", "Anthropic", "Bedrock", "aws", "claude", null, undefined])
      expect(defaultProviderFrom(v), String(v)).toBe("anthropic");
  });

  it("the platform default is the Claude API in every environment (ACA-2554, owner 2 Dec 2026)", () => {
    expect(PLATFORM_DEFAULT_PROVIDER).toBe("anthropic");
    expect(environmentDefaultProvider()).toBe("anthropic");
    // Unset follows the environment (the Claude API); an explicit value is Ops' choice.
    expect(defaultProviderFrom("", environmentDefaultProvider())).toBe("anthropic");
    expect(defaultProviderFrom(undefined, "bedrock")).toBe("bedrock");
    expect(defaultProviderFrom("anthropic", "bedrock")).toBe("anthropic");
    expect(defaultProviderFrom("bedrock", "anthropic")).toBe("bedrock");
    expect(defaultProviderFrom("aws", "bedrock")).toBe("bedrock");
    // The flag catalogue's default says the same in every environment.
    for (const env of ["development", "staging", "production"] as const)
      expect(FLAG_CATALOGUE["ai.provider.default"].default[env], env).toBe("anthropic");
    const platformDefault = defaultProviderFrom("", environmentDefaultProvider());
    // A call without athlete data on "Platform default" runs on the Claude API.
    for (const anthropicAthleteData of GATE_STATES)
      expect(
        resolveProvider({
          stored: "default",
          bedrockAllowed: true,
          platformDefault,
          capability: "website.section",
          dataClass: "none",
          anthropicAthleteData,
        }),
      ).toEqual({ provider: "anthropic", source: "platform" });
    // Athlete data with the gate off (production today): Bedrock, the ACA-2892 rule.
    for (const dataClass of ["athlete", null, undefined] as const)
      expect(
        resolveProvider({
          stored: "default",
          bedrockAllowed: true,
          platformDefault,
          capability: "coach.brief",
          dataClass,
          anthropicAthleteData: false,
        }),
      ).toEqual({ provider: "bedrock", source: "athlete_data_bedrock" });
    // Gate on (CTO 2 Dec): the platform default still never carries athlete data; only the
    // academy's own Claude API choice does.
    for (const dataClass of ["athlete", null, undefined] as const)
      expect(
        resolveProvider({
          stored: "default",
          bedrockAllowed: true,
          platformDefault,
          capability: "coach.brief",
          dataClass,
          anthropicAthleteData: true,
        }),
      ).toEqual({ provider: "bedrock", source: "athlete_data_bedrock" });
    expect(
      resolveProvider({
        stored: "default",
        bedrockAllowed: true,
        platformDefault,
        capability: "coach.brief",
        dataClass: "none",
        anthropicAthleteData: true,
      }),
    ).toEqual({ provider: "anthropic", source: "platform" });
  });

  it("reads per-capability overrides entry by entry; anything malformed is ignored", () => {
    expect(byCapabilityFrom("")).toEqual({});
    expect(byCapabilityFrom("not json")).toEqual({});
    expect(byCapabilityFrom('["bedrock"]')).toEqual({});
    expect(
      byCapabilityFrom(
        '{"assistant.web":"anthropic","coach.brief":"bedrock","x":"bedrock","video.summary":"openai","Bad Key":"bedrock"}',
      ),
    ).toEqual({ "assistant.web": "anthropic", "coach.brief": "bedrock" });
  });

  it("an academy's stored value as a choice, and what it may save", () => {
    expect(choiceOf("bedrock")).toBe("bedrock");
    expect(choiceOf("anthropic")).toBe("anthropic");
    expect(choiceOf("default")).toBe("default");
    expect(choiceOf(null)).toBe("default");
    expect(selectableChoices(false)).toEqual(["default", "anthropic"]);
    expect(selectableChoices(true)).toEqual(["default", "anthropic", "bedrock"]);
    expect(selectableProviders(AI_PROVIDERS, false)).toEqual(["anthropic"]);
    expect(selectableProviders(AI_PROVIDERS, true)).toEqual(["bedrock", "anthropic"]);
  });
});

describe("athlete data never goes to the Claude API because Bedrock is off (ACA-2892)", () => {
  it("Bedrock off + athlete data, gate off: refused for every academy, the Claude API choice too", () => {
    for (const stored of ["bedrock", "default", "anthropic", null, undefined, "x"])
      expect(
        resolveProvider({ stored, ...off, capability: "coach.brief", dataClass: "athlete" }),
        String(stored),
      ).toEqual({ provider: null, source: "athlete_data_refused" });
    // Gate on: still refused for every academy that did not choose the Claude API itself.
    for (const stored of ["bedrock", "default", null, undefined, "x"])
      expect(
        resolveProvider({
          stored,
          ...off,
          ...gateOn,
          capability: "coach.brief",
          dataClass: "athlete",
        }),
        String(stored),
      ).toEqual({ provider: null, source: "athlete_data_refused" });
    // An operator's override to the Claude API changes nothing while Bedrock is off, gate or not.
    for (const anthropicAthleteData of GATE_STATES)
      expect(
        resolveProvider({
          stored: "default",
          ...off,
          byCapability: { "coach.brief": "anthropic" },
          capability: "coach.brief",
          dataClass: "athlete",
          anthropicAthleteData,
        }),
      ).toEqual({ provider: null, source: "athlete_data_refused" });
  });

  it("the academy's own Claude API choice (Settings → AI) is allowed only while the gate is on", () => {
    expect(
      resolveProvider({
        stored: "anthropic",
        ...off,
        capability: "coach.brief",
        dataClass: "athlete",
        ...gateOn,
      }),
    ).toEqual({ provider: "anthropic", source: "bedrock_off" });
    expect(resolveProvider({ stored: "anthropic", ...off, ...gateOn })).toEqual({
      provider: "anthropic",
      source: "bedrock_off",
    });
    // Gate off: refused, never the Claude API.
    expect(resolveProvider({ stored: "anthropic", ...off })).toEqual({
      provider: null,
      source: "athlete_data_refused",
    });
  });

  it("an unknown data class is athlete data: refused (fails closed)", () => {
    for (const dataClass of [null, undefined])
      expect(
        resolveProvider({ stored: "default", ...off, capability: "coach.brief", dataClass }),
      ).toEqual({
        provider: null,
        source: "athlete_data_refused",
      });
    // No capability and no class (a call that says nothing about itself): refused too.
    expect(resolveProvider({ stored: "default", ...off })).toEqual({
      provider: null,
      source: "athlete_data_refused",
    });
    expect(carriesAthleteData(undefined)).toBe(true);
    expect(carriesAthleteData(null)).toBe(true);
    expect(carriesAthleteData("athlete")).toBe(true);
    expect(carriesAthleteData("none")).toBe(false);
  });

  it("calls without athlete data keep today's behaviour: the Claude API while Bedrock is off", () => {
    for (const capability of NO_ATHLETE_DATA_CAPABILITIES)
      expect(
        resolveProvider({
          stored: "default",
          ...off,
          capability,
          dataClass: dataClassOf(capability),
        }),
        capability,
      ).toEqual({ provider: "anthropic", source: "bedrock_off" });
  });

  it("knows the data class from the capability (exact name) and from media; anything else is athlete data", () => {
    expect([...NO_ATHLETE_DATA_CAPABILITIES].sort()).toEqual([
      "facilities.venue-draft",
      "onboarding.guide",
      "onboarding.structure",
      "website.section",
      "website.translation",
    ]);
    for (const c of NO_ATHLETE_DATA_CAPABILITIES) expect(dataClassOf(c), c).toBe("none");
    for (const c of NO_ATHLETE_DATA_CAPABILITIES)
      expect(dataClassOf(c, { media: true }), c).toBe("athlete");
    for (const c of [
      "coach.brief",
      "assistant.chat",
      "assistant.title",
      "family.billing",
      "athlete.wearables",
      "studio.propose",
      "onboarding", // a parent never stands for a listed child
      "website",
      "onboarding.structure.extra",
      "new.capability",
      "",
      " ",
      null,
      undefined,
    ])
      expect(dataClassOf(c), String(c)).toBe("athlete");
    expect(dataClassOf(" website.section ")).toBe("none");
  });

  it("a read that only shows a provider sends nothing and names one (Settings → AI, feature check)", () => {
    expect(providerShown({ stored: "default", ...off, capability: "coach.brief" })).toBe(
      "anthropic",
    );
    expect(providerShown({ stored: "default", ...on, platformDefault: "bedrock" })).toBe("bedrock");
    expect(
      providerShown({ stored: "anthropic", ...on, platformDefault: "bedrock", ...gateOn }),
    ).toBe("anthropic");
    // Gate off: the academy's features run on Bedrock, whatever it chose.
    expect(providerShown({ stored: "anthropic", ...on, platformDefault: "bedrock" })).toBe(
      "bedrock",
    );
  });

  it("the refusal has a stable code and a plain staff sentence that promises nothing", () => {
    expect(ATHLETE_DATA_REFUSED_CODE).toBe("ai_athlete_data_needs_bedrock");
    expect(ATHLETE_DATA_REFUSED).toMatch(/^AI isn't available right now for this request/);
    // CTO 2 Dec (ACA-2554 gate): no longer points at the academy's Claude API choice.
    expect(ATHLETE_DATA_REFUSED).not.toMatch(/Settings → AI|Claude API|unless/);
    expect(ATHLETE_DATA_REFUSED).not.toMatch(/retain|retention|keeps nothing|zero/i);
  });
});

describe("an operator's route never sends athlete data to the Claude API (ACA-2892 fix round)", () => {
  const opsClaude = {
    bedrockAllowed: true,
    platformDefault: "anthropic" as const,
    byCapability: {},
    anthropicAthleteData: false,
  };

  it("the Ops platform default on the Claude API: athlete data runs on Bedrock instead", () => {
    for (const stored of ["default", null, undefined, "x", "bedrock"])
      for (const dataClass of ["athlete", null, undefined] as const)
        for (const anthropicAthleteData of GATE_STATES)
          expect(
            resolveProvider({
              stored,
              ...opsClaude,
              capability: "coach.brief",
              dataClass,
              anthropicAthleteData,
            }).provider,
            `${String(stored)} / ${String(dataClass)} / ${String(anthropicAthleteData)}`,
          ).toBe("bedrock");
    expect(resolveProvider({ stored: "default", ...opsClaude, capability: "coach.brief" })).toEqual(
      { provider: "bedrock", source: "athlete_data_bedrock" },
    );
  });

  it("a per-capability override to the Claude API: athlete data runs on Bedrock instead", () => {
    const byCapability = {
      "coach.brief": "anthropic" as const,
      "assistant.web": "anthropic" as const,
    };
    for (const stored of ["default", "bedrock", null])
      for (const capability of ["coach.brief", "assistant.web"])
        for (const anthropicAthleteData of GATE_STATES)
          expect(
            resolveProvider({
              stored,
              ...opsClaude,
              platformDefault: "bedrock",
              byCapability,
              capability,
              dataClass: "athlete",
              anthropicAthleteData,
            }),
            `${String(stored)} / ${capability} / ${String(anthropicAthleteData)}`,
          ).toEqual({ provider: "bedrock", source: "athlete_data_bedrock" });
  });

  it("the academy's own Claude API choice keeps the Claude API while the gate is on, whatever Ops says", () => {
    expect(
      resolveProvider({ stored: "anthropic", ...opsClaude, capability: "coach.brief", ...gateOn }),
    ).toEqual({ provider: "anthropic", source: "academy" });
    expect(
      resolveProvider({
        stored: "anthropic",
        ...opsClaude,
        byCapability: { "coach.brief": "anthropic" },
        capability: "coach.brief",
        dataClass: "athlete",
        ...gateOn,
      }),
    ).toEqual({ provider: "anthropic", source: "capability" });
    // Gate off: Bedrock.
    expect(
      resolveProvider({ stored: "anthropic", ...opsClaude, capability: "coach.brief" }),
    ).toEqual({ provider: "bedrock", source: "athlete_data_bedrock" });
  });

  it("a call without athlete data still follows the operator's route", () => {
    expect(
      resolveProvider({
        stored: "default",
        ...opsClaude,
        capability: "onboarding.structure",
        dataClass: dataClassOf("onboarding.structure"),
      }),
    ).toEqual({ provider: "anthropic", source: "platform" });
    expect(
      resolveProvider({
        stored: "bedrock",
        ...opsClaude,
        byCapability: { "website.section": "anthropic" },
        capability: "website.section",
        dataClass: "none",
      }),
    ).toEqual({ provider: "anthropic", source: "capability" });
    // The same capability with a picture is athlete data: Bedrock.
    expect(
      resolveProvider({
        stored: "default",
        ...opsClaude,
        capability: "onboarding.structure",
        dataClass: dataClassOf("onboarding.structure", { media: true }),
      }).provider,
    ).toBe("bedrock");
  });

  it("no input sends athlete data to the Claude API unless the gate is on and the academy chose it (exhaustive)", () => {
    const stores = [...PROVIDER_CHOICES, null, undefined, "x"];
    const providers = ["anthropic", "bedrock"] as const;
    const capabilities = ["coach.brief", "assistant.web", "onboarding.structure", null];
    const leaks: string[] = [];
    let decisions = 0;
    for (const stored of stores)
      for (const bedrockAllowed of [true, false])
        for (const platformDefault of providers)
          for (const over of [...providers, null])
            for (const capability of capabilities)
              for (const dataClass of ["athlete", null, undefined] as const)
                for (const anthropicAthleteData of [true, false, undefined]) {
                  const d = resolveProvider({
                    stored,
                    bedrockAllowed,
                    platformDefault,
                    byCapability: over && capability ? { [capability]: over } : {},
                    capability,
                    dataClass,
                    anthropicAthleteData,
                  });
                  decisions++;
                  if (
                    d.provider === "anthropic" &&
                    !(anthropicAthleteData === true && choiceOf(stored) === "anthropic")
                  )
                    leaks.push(
                      JSON.stringify({
                        stored,
                        bedrockAllowed,
                        platformDefault,
                        over,
                        capability,
                        anthropicAthleteData,
                      }),
                    );
                }
    expect(decisions).toBe(stores.length * 2 * 2 * 3 * capabilities.length * 3 * 3);
    expect(leaks).toEqual([]);
  });

  it("refuses a moved call that Bedrock can't serve (web search), with the athlete-data code", () => {
    const moved = resolveProvider({
      stored: "default",
      ...opsClaude,
      byCapability: { "assistant.web": "anthropic" },
      capability: "assistant.web",
      dataClass: "athlete",
    });
    expect(athleteDataRefused(moved, missingFeature("bedrock", ["webSearch"]))).toBe(true);
    expect(athleteDataRefused(moved, missingFeature("bedrock", []))).toBe(false);
    // The academy's own Bedrock choice lacking web search is the capability matrix's refusal.
    const own = resolveProvider({ stored: "bedrock", ...opsClaude, capability: "assistant.web" });
    expect(athleteDataRefused(own, missingFeature("bedrock", ["webSearch"]))).toBe(false);
    expect(athleteDataRefused({ provider: null, source: "athlete_data_refused" }, null)).toBe(true);
  });

  it("Settings → AI and the feature check show where the call really runs", () => {
    const byCapability = { "assistant.web": "anthropic" as const };
    expect(providerShown({ stored: "default", ...opsClaude })).toBe("bedrock");
    expect(
      providerShown({ stored: "default", ...opsClaude, byCapability, capability: "assistant.web" }),
    ).toBe("bedrock");
    expect(
      providerShown({ stored: "default", ...opsClaude, capability: "onboarding.structure" }),
    ).toBe("anthropic");
    expect(providerShown({ stored: "anthropic", ...opsClaude, byCapability, ...gateOn })).toBe(
      "anthropic",
    );
    expect(providerShown({ stored: "anthropic", ...opsClaude, byCapability })).toBe("bedrock");
    // Bedrock off: the provider a call without athlete data runs on (athlete data is refused).
    expect(providerShown({ stored: "default", ...off, capability: "coach.brief" })).toBe(
      "anthropic",
    );
  });
});

describe("Bedrock is always on in staging and production; a global off is the kill switch (owner ruling 30 Nov 2026)", () => {
  const KEY = "ai.provider.bedrock";
  /** `ai.provider.bedrock` as the engine reads it (api.ts `bedrockFlagOn`), from given layers. */
  const bedrockOn = (
    env: "development" | "staging" | "production",
    layers: Parameters<typeof layerFlags>[2] = {},
    source: "store" | "defaults" = "store",
  ) => flagOnFromStore({ on: layerFlags(FLAG_CATALOGUE, env, layers)[KEY] === true, source });

  it("is on in staging and production with nothing stored, and a stored academy or user OFF changes nothing", () => {
    for (const env of ["staging", "production"] as const) {
      expect(bedrockOn(env), env).toBe(true);
      expect(bedrockOn(env, { tenant: { [KEY]: false }, user: { [KEY]: false } }), env).toBe(true);
    }
    expect(bedrockOn("development")).toBe(false);
  });

  it("a global OFF refuses athlete-data AI (fails closed), and so does an unreadable store", () => {
    for (const env of ["staging", "production"] as const)
      for (const allowed of [
        bedrockOn(env, { global: { [KEY]: false } }),
        bedrockOn(env, {}, "defaults"),
      ]) {
        expect(allowed, env).toBe(false);
        for (const anthropicAthleteData of GATE_STATES)
          expect(
            resolveProvider({
              stored: "default",
              bedrockAllowed: allowed,
              platformDefault: "bedrock",
              capability: "coach.brief",
              dataClass: "athlete",
              anthropicAthleteData,
            }),
          ).toEqual({ provider: null, source: "athlete_data_refused" });
      }
  });

  it("with it on, an academy on the platform default runs athlete data on Bedrock while the gate is off", () => {
    expect(
      resolveProvider({
        stored: "default",
        bedrockAllowed: bedrockOn("production"),
        platformDefault: defaultProviderFrom(null),
        capability: "coach.brief",
        anthropicAthleteData: false,
      }),
    ).toEqual({ provider: "bedrock", source: "athlete_data_bedrock" });
    // ACA-2554 gate on (CTO 2 Dec): the platform default still keeps athlete data on Bedrock;
    // an academy that chose the Claude API itself runs it there.
    expect(
      resolveProvider({
        stored: "default",
        bedrockAllowed: bedrockOn("production"),
        platformDefault: defaultProviderFrom(null),
        capability: "coach.brief",
        anthropicAthleteData: true,
      }),
    ).toEqual({ provider: "bedrock", source: "athlete_data_bedrock" });
    expect(
      resolveProvider({
        stored: "anthropic",
        bedrockAllowed: bedrockOn("production"),
        platformDefault: defaultProviderFrom(null),
        capability: "coach.brief",
        anthropicAthleteData: true,
      }),
    ).toEqual({ provider: "anthropic", source: "academy" });
  });
});

describe("Bedrock waits for a notice that names it (ai-consent-texts.md A9, addendum D3)", () => {
  it("the US-only notices never allow Bedrock; the two-provider notice and later ones do", () => {
    expect(BEDROCK_NOTICE_FROM).toBe("2026-11-13.1");
    // Every notice that said only "Anthropic, in the United States".
    for (const v of ["2026-11-11.1", "2026-11-11.3", "2026-11-12.9", "2026-11-13.0"])
      expect(noticeNamesBedrock(v), v).toBe(false);
    for (const v of [
      "2026-11-13.1",
      "2026-11-13.2",
      "2026-11-13.10",
      "2026-12-01.1",
      "2027-01-01.1",
    ])
      expect(noticeNamesBedrock(v), v).toBe(true);
  });

  it("compares the date, then the number (not as text); anything malformed fails closed", () => {
    expect(noticeVersionAtLeast("2026-11-13.10", "2026-11-13.9")).toBe(true);
    expect(noticeVersionAtLeast("2026-11-13.9", "2026-11-13.10")).toBe(false);
    expect(noticeVersionAtLeast("2026-11-14.1", "2026-11-13.9")).toBe(true);
    for (const v of ["", null, undefined, "2026-11-13", "v2026-11-13.1", "2026-11-13.1x", "latest"])
      expect(noticeNamesBedrock(v), String(v)).toBe(false);
    expect(noticeVersionAtLeast("2026-11-13.1", "not a version")).toBe(false);
  });
});

describe("Bedrock runs its allow-list only (AI-D7; today GLM-5 in eu-north-1)", () => {
  it("allows GLM-5 only; empty means GLM-5; anything else is refused (null)", () => {
    expect(BEDROCK_MODEL).toBe("zai.glm-5");
    expect(bedrockModelFrom("")).toBe("zai.glm-5");
    expect(bedrockModelFrom(" zai.glm-5 ")).toBe("zai.glm-5");
    for (const v of [
      "eu.anthropic.claude-sonnet-5-5",
      "anthropic.claude-sonnet-5-5",
      "zai.glm-5.1",
      "zai.glm-4.7",
      "ZAI.GLM-5",
    ])
      expect(bedrockModelFrom(v), v).toBeNull();
  });

  it("defaults to eu-north-1; allows the offered Regions; anything else is refused (null)", () => {
    expect(BEDROCK_REGION).toBe("eu-north-1");
    expect(bedrockRegionFrom("")).toBe("eu-north-1");
    expect(bedrockRegionFrom("eu-north-1")).toBe("eu-north-1");
    for (const v of ["us-east-1", "us-east-2", "us-west-2"])
      expect(bedrockRegionFrom(v), v).toBe(v);
    for (const v of ["eu-west-1", "eu-central-1", "me-central-1", "eu-west-2", "eu-north-2"])
      expect(bedrockRegionFrom(v), v).toBeNull();
  });
});

describe("the Bedrock allow-list (AI-D7, ACA-1383)", () => {
  it("every offer is in an EU, US or UAE Region; the default is an offer", () => {
    for (const o of BEDROCK_OFFERS) {
      const area = bedrockAreaOf(o.region);
      expect(area, o.region).not.toBeNull();
      expect(BEDROCK_AREAS).toContain(area);
    }
    expect(bedrockOffered(BEDROCK_MODEL, BEDROCK_REGION)).toBe(true);
  });

  it("the Region setting accepts exactly the Regions holding an offer", () => {
    expect([...BEDROCK_REGIONS].sort()).toEqual(
      [...new Set(BEDROCK_OFFERS.map((o) => o.region))].sort(),
    );
    // A known Region with no offer is refused, not silently replaced.
    expect(bedrockAreaOf("me-central-1")).toBe("uae");
    expect(bedrockRegionFrom("me-central-1")).toBe(
      BEDROCK_REGIONS.includes("me-central-1") ? "me-central-1" : null,
    );
    expect(bedrockAreaOf("ap-south-1")).toBeNull();
  });

  it("a model runs only in a Region that offers it", () => {
    expect(bedrockOffered("zai.glm-5", "eu-north-1")).toBe(true);
    expect(bedrockOffered("zai.glm-5", "us-west-2")).toBe(true);
    expect(bedrockOffered("zai.glm-5", "eu-west-1")).toBe(false);
    expect(bedrockOffered("zai.glm-5.1", "eu-north-1")).toBe(false);
    expect(bedrockOfferRefused("zai.glm-5", "eu-west-1")).toContain("eu-north-1");
    expect(bedrockOfferRefused("nope", "us-east-1")).toContain("no Region");
  });

  it("the flags' formats are derived from the same list (one source)", () => {
    const region = FLAG_CATALOGUE["ai.bedrock.region"].format;
    expect(region?.kind === "enum" ? [...region.values].sort() : null).toEqual(
      [...BEDROCK_REGIONS].sort(),
    );
    const pattern = new RegExp(BEDROCK_MODEL_ID);
    for (const m of BEDROCK_MODELS) expect(pattern.test(m), m).toBe(true);
    for (const v of ["zai.glm-5.1", "xx.zai.glm-5", "zaixglm-5", "ZAI.GLM-5"])
      expect(pattern.test(v), v).toBe(false);
  });
});

describe("the capability matrix", () => {
  it("web search and prompt caching are the Claude API's only; vision is on both", () => {
    for (const f of ["webSearch", "promptCaching", "inferenceGeo"] as const) {
      expect(supports("anthropic", f), f).toBe(true);
      expect(supports("bedrock", f), f).toBe(false);
    }
    // Bedrock reads images on its vision tier only (Kimi K2.5, Idris r2).
    expect(supports("anthropic", "vision")).toBe(true);
    expect(supports("bedrock", "vision")).toBe(true);
  });

  it("text, tools and streaming work on both (so video Q&A and summaries do)", () => {
    for (const f of ["text", "tools", "streaming"] as const)
      for (const p of ["anthropic", "bedrock"] as const)
        expect(supports(p, f), `${p} ${f}`).toBe(true);
  });

  it("a required feature the provider lacks is named, with a clear message", () => {
    expect(missingFeature("bedrock", ["webSearch"])).toBe("webSearch");
    expect(missingFeature("bedrock", ["vision"])).toBeNull();
    expect(missingFeature("anthropic", ["webSearch", "vision"])).toBeNull();
    expect(missingFeature("bedrock", [])).toBeNull();
    expect(NOT_WITH_PROVIDER.webSearch).toBe("Web search is not available with this AI provider");
    expect(NOT_WITH_PROVIDER.vision).toMatch(/not available with this AI provider/);
  });

  it("parses a product's needs strictly", () => {
    expect(parseNeeds(undefined)).toEqual([]);
    expect(parseNeeds(["vision", "vision"])).toEqual(["vision"]);
    expect(() => parseNeeds(["promptCaching"])).toThrow();
    expect(() => parseNeeds("vision")).toThrow();
  });

  it("settings notes come from the matrix", () => {
    expect(featureNotes("bedrock")).toEqual({
      webSearch: false,
      vision: true,
      promptCaching: false,
      inferenceGeo: false,
    });
    expect(Object.keys(CAPABILITY_MATRIX).sort()).toEqual(["anthropic", "bedrock"]);
  });
});

describe("operator flags fail closed (review F2)", () => {
  it("is on only when the flag store answered on", () => {
    expect(flagOnFromStore({ on: true, source: "store" })).toBe(true);
    expect(flagOnFromStore({ on: false, source: "store" })).toBe(false);
    // The store could not be read: a catalogue default (on for ai.engine in development) is not trusted.
    expect(flagOnFromStore({ on: true, source: "defaults" })).toBe(false);
    expect(flagOnFromStore({ on: true })).toBe(false);
  });
});

describe("the athlete-data gate is the master over the academy's choice (ACA-2554, CTO 2 Dec 2026, HIGH)", () => {
  const G = "ai.provider.anthropicAthleteData";
  const opsDefault = {
    bedrockAllowed: true,
    platformDefault: "anthropic" as const,
    byCapability: {},
    anthropicAthleteData: false,
  };

  it("the gate is off in production, on in staging and development, global only", () => {
    expect(FLAG_CATALOGUE[G].default).toEqual({
      development: true,
      staging: true,
      production: false,
    });
    expect(FLAG_CATALOGUE[G].tenantOverridable).toBe(false);
    expect(FLAG_CATALOGUE[G].userOverridable).toBe(false);
  });

  it("athleteDataMayUseAnthropic: gate on AND the academy chose the Claude API; nothing else", () => {
    for (const anthropicAthleteData of [false, true, undefined]) {
      expect(
        athleteDataMayUseAnthropic({
          stored: "anthropic",
          dataClass: "athlete",
          anthropicAthleteData,
        }),
        String(anthropicAthleteData),
      ).toBe(anthropicAthleteData === true);
      // No athlete data: always allowed, whatever the gate and the choice.
      for (const stored of ["default", "bedrock", "anthropic", null, undefined])
        expect(
          athleteDataMayUseAnthropic({ stored, dataClass: "none", anthropicAthleteData }),
        ).toBe(true);
      // The platform default, Bedrock or anything unknown: never, gate or no gate.
      for (const stored of ["default", "bedrock", null, undefined, "garbled"])
        for (const dataClass of ["athlete", null, undefined] as const)
          expect(
            athleteDataMayUseAnthropic({ stored, dataClass, anthropicAthleteData }),
            `${String(stored)} / ${String(dataClass)} / ${String(anthropicAthleteData)}`,
          ).toBe(false);
    }
  });

  it("gate off + Claude API chosen: athlete data runs on Bedrock (the model map's non-Claude models)", () => {
    for (const anthropicAthleteData of [false, undefined])
      for (const dataClass of ["athlete", null, undefined] as const)
        expect(
          resolveProvider({
            stored: "anthropic",
            ...opsDefault,
            capability: "coach.brief",
            dataClass,
            anthropicAthleteData,
          }),
        ).toEqual({ provider: "bedrock", source: "athlete_data_bedrock" });
    // Under an operator override to the Claude API too.
    expect(
      resolveProvider({
        stored: "anthropic",
        ...opsDefault,
        byCapability: { "coach.brief": "anthropic" },
        capability: "coach.brief",
        dataClass: "athlete",
        anthropicAthleteData: false,
      }),
    ).toEqual({ provider: "bedrock", source: "athlete_data_bedrock" });
    // The academy's choice still steers a call without athlete data.
    expect(
      resolveProvider({
        stored: "anthropic",
        ...opsDefault,
        platformDefault: "bedrock",
        capability: "website.section",
        dataClass: "none",
        anthropicAthleteData: false,
      }),
    ).toEqual({ provider: "anthropic", source: "academy" });
  });

  it("gate off + Bedrock failing (switched off): refused, never the Claude API", () => {
    for (const stored of ["anthropic", "default", "bedrock", null])
      expect(
        resolveProvider({
          stored,
          ...off,
          capability: "coach.brief",
          dataClass: "athlete",
          anthropicAthleteData: false,
        }),
        String(stored),
      ).toEqual({ provider: null, source: "athlete_data_refused" });
    // A Bedrock pick that can't serve the call (web search) is refused with the same code.
    const moved = resolveProvider({
      stored: "anthropic",
      ...opsDefault,
      capability: "assistant.web",
      dataClass: "athlete",
      anthropicAthleteData: false,
    });
    expect(moved).toEqual({ provider: "bedrock", source: "athlete_data_bedrock" });
    expect(athleteDataRefused(moved, missingFeature("bedrock", ["webSearch"]))).toBe(true);
  });

  it("gate on + Claude API chosen: athlete data runs on the Claude API", () => {
    expect(
      resolveProvider({
        stored: "anthropic",
        ...opsDefault,
        capability: "coach.brief",
        dataClass: "athlete",
        anthropicAthleteData: true,
      }),
    ).toEqual({ provider: "anthropic", source: "academy" });
    // Also while Bedrock is off (the kill switch).
    expect(
      resolveProvider({
        stored: "anthropic",
        ...off,
        capability: "coach.brief",
        dataClass: "athlete",
        anthropicAthleteData: true,
      }),
    ).toEqual({ provider: "anthropic", source: "bedrock_off" });
  });

  it("gate on: the platform default and an academy that chose Bedrock keep athlete data off the Claude API", () => {
    const byCapability = { "coach.brief": "anthropic" as const };
    for (const stored of ["default", "bedrock", null])
      expect(
        resolveProvider({
          stored,
          ...opsDefault,
          byCapability,
          capability: "coach.brief",
          anthropicAthleteData: true,
        }),
        String(stored),
      ).toEqual({ provider: "bedrock", source: "athlete_data_bedrock" });
    expect(
      resolveProvider({
        stored: "bedrock",
        ...opsDefault,
        capability: "coach.brief",
        anthropicAthleteData: true,
      }),
    ).toEqual({ provider: "bedrock", source: "academy" });
    // Bedrock off: refused for them.
    for (const stored of ["default", "bedrock"])
      expect(
        resolveProvider({
          stored,
          ...off,
          capability: "coach.brief",
          anthropicAthleteData: true,
        }),
      ).toEqual({ provider: null, source: "athlete_data_refused" });
  });

  it("gate false and gate absent decide alike (an unreadable store reads as off)", () => {
    for (const platformDefault of ["anthropic", "bedrock"] as const)
      for (const stored of ["default", "bedrock", "anthropic", null])
        for (const bedrockAllowed of [true, false]) {
          const base = {
            stored,
            bedrockAllowed,
            platformDefault,
            byCapability: {},
            capability: "coach.brief",
          };
          expect(resolveProvider({ ...base, anthropicAthleteData: false })).toEqual(
            resolveProvider(base),
          );
        }
  });

  it("what Settings → AI shows follows the gate", () => {
    expect(providerShown({ stored: "default", ...opsDefault })).toBe("bedrock");
    expect(providerShown({ stored: "default", ...opsDefault, anthropicAthleteData: true })).toBe(
      "bedrock",
    );
    expect(providerShown({ stored: "anthropic", ...opsDefault })).toBe("bedrock");
    expect(providerShown({ stored: "anthropic", ...opsDefault, anthropicAthleteData: true })).toBe(
      "anthropic",
    );
    expect(
      capabilityExceptions({ stored: "anthropic", ...opsDefault, anthropicAthleteData: true }),
    ).toEqual([]);
  });
});

describe("the gate's production default is off in code: an unreachable store or a missing key reads off (ACA-2554, CTO 2 Dec 2026, g2)", () => {
  const G = "ai.provider.anthropicAthleteData";
  type Env = "development" | "staging" | "production";
  /**
   * The gate as the engine reads it (api.action.ts `anthropicAthleteDataOn`) from what the config
   * service answers: the catalogue default for `env` under the stored layers, with its `source`
   * ("defaults" when the flag store can't be read: config serves the bare catalogue then).
   */
  const gateRead = (
    env: Env,
    layers: Parameters<typeof layerFlags>[2] = {},
    source: "store" | "defaults" = "store",
  ) =>
    athleteDataGateOn({
      on: layerFlags(FLAG_CATALOGUE, env, source === "store" ? layers : {})[G] === true,
      source,
    });
  /** An academy that chose the Claude API itself, asking with athlete data. */
  const chosen = (anthropicAthleteData: boolean, bedrockAllowed: boolean) =>
    resolveProvider({
      stored: "anthropic",
      bedrockAllowed,
      platformDefault: "anthropic",
      byCapability: {},
      capability: "coach.brief",
      dataClass: "athlete",
      anthropicAthleteData,
    });
  const BEDROCK = { provider: "bedrock", source: "athlete_data_bedrock" } as const;
  const REFUSED = { provider: null, source: "athlete_data_refused" } as const;

  it("the catalogue: off in production; on in development and staging (test data only)", () => {
    expect(FLAG_CATALOGUE[G].default.production).toBe(false);
    expect(FLAG_CATALOGUE[G].default.staging).toBe(true);
    expect(FLAG_CATALOGUE[G].default.development).toBe(true);
    expect(FLAG_CATALOGUE[G].type).toBe("boolean");
  });

  it("production, the key absent from the store: off, so athlete data goes to Bedrock or is refused", () => {
    for (const layers of [{}, { global: {} }, { global: { "ai.provider.default": "anthropic" } }]) {
      const gate = gateRead("production", layers);
      expect(gate).toBe(false);
      // Even the academy that chose the Claude API itself: Bedrock, or refused while it is off.
      expect(chosen(gate, true)).toEqual(BEDROCK);
      expect(chosen(gate, false)).toEqual(REFUSED);
    }
    // The store does not answer the key at all (the read fails): off.
    for (const read of [null, undefined]) {
      expect(athleteDataGateOn(read)).toBe(false);
      expect(chosen(athleteDataGateOn(read), true)).toEqual(BEDROCK);
      expect(chosen(athleteDataGateOn(read), false)).toEqual(REFUSED);
    }
  });

  it("production, the flag store unreachable: off, even with an ON stored; so are development and staging", () => {
    const stored = { global: { [G]: true } };
    expect(gateRead("production", stored)).toBe(true); // reachable: the stored ON counts
    for (const env of ["production", "staging", "development"] as const) {
      // Unreachable: config serves the catalogue default with source "defaults", never trusted,
      // also where that default is on (development, staging).
      const gate = gateRead(env, stored, "defaults");
      expect(gate, env).toBe(false);
      expect(chosen(gate, true), env).toEqual(BEDROCK);
      expect(chosen(gate, false), env).toEqual(REFUSED);
    }
    expect(athleteDataGateOn({ on: true })).toBe(false);
    expect(athleteDataGateOn({ on: true, source: "defaults" })).toBe(false);
    expect(athleteDataGateOn({ on: false, source: "store" })).toBe(false);
    expect(athleteDataGateOn({ on: true, source: "store" })).toBe(true);
  });

  it("only a stored global ON turns it on in production; no academy or user layer, no wrong type", () => {
    expect(gateRead("production", { global: { [G]: false } })).toBe(false);
    expect(gateRead("production", { tenant: { [G]: true }, user: { [G]: true } })).toBe(false);
    for (const wrong of ["true", 1, "on"])
      expect(gateRead("production", { global: { [G]: wrong } }), String(wrong)).toBe(false);
    expect(gateRead("staging")).toBe(true);
    expect(gateRead("development")).toBe(true);
    // On (a stored ON): the academy that chose the Claude API runs athlete data there.
    expect(chosen(gateRead("production", { global: { [G]: true } }), true)).toEqual({
      provider: "anthropic",
      source: "academy",
    });
  });
});

describe("an operator's per-capability override never carries athlete data to the Claude API (ACA-2554, CTO 2 Dec 2026, g2)", () => {
  /** Capabilities that carry athlete data (`dataClassOf`), the web assistant among them. */
  const ATHLETE_CAPABILITIES = [
    "coach.brief",
    "assistant.chat",
    "assistant.web",
    "athlete.wearables",
  ];

  it("an override to the Claude API on an athlete-data capability, no academy choice, gate on and off: Bedrock or refusal", () => {
    for (const capability of ATHLETE_CAPABILITIES)
      for (const anthropicAthleteData of GATE_STATES)
        for (const stored of ["default", null, undefined])
          for (const platformDefault of ["anthropic", "bedrock"] as const) {
            const i = {
              stored,
              platformDefault,
              byCapability: { [capability]: "anthropic" as const },
              capability,
              dataClass: dataClassOf(capability),
              anthropicAthleteData,
            };
            const why = `${capability} / ${String(stored)} / ${platformDefault} / gate ${String(anthropicAthleteData)}`;
            expect(dataClassOf(capability), capability).toBe("athlete");
            expect(resolveProvider({ ...i, bedrockAllowed: true }), why).toEqual({
              provider: "bedrock",
              source: "athlete_data_bedrock",
            });
            expect(resolveProvider({ ...i, bedrockAllowed: false }), why).toEqual({
              provider: null,
              source: "athlete_data_refused",
            });
            // What the screens show for it is never the Claude API either.
            expect(providerShown({ ...i, bedrockAllowed: true }), why).toBe("bedrock");
          }
    // Bedrock can't serve web search: the moved call is the typed refusal, gate on or off.
    for (const anthropicAthleteData of GATE_STATES) {
      const web = resolveProvider({
        stored: "default",
        bedrockAllowed: true,
        platformDefault: "bedrock",
        byCapability: { "assistant.web": "anthropic" },
        capability: "assistant.web",
        dataClass: "athlete",
        anthropicAthleteData,
      });
      expect(athleteDataRefused(web, missingFeature("bedrock", ["webSearch"]))).toBe(true);
      expect(ATHLETE_DATA_REFUSED_CODE).toBe("ai_athlete_data_needs_bedrock");
    }
  });

  it("an academy that chose Bedrock keeps athlete data off the Claude API under the override too", () => {
    for (const anthropicAthleteData of GATE_STATES)
      expect(
        resolveProvider({
          stored: "bedrock",
          bedrockAllowed: true,
          platformDefault: "anthropic",
          byCapability: { "coach.brief": "anthropic" },
          capability: "coach.brief",
          dataClass: "athlete",
          anthropicAthleteData,
        }),
        String(anthropicAthleteData),
      ).toEqual({ provider: "bedrock", source: "athlete_data_bedrock" });
  });

  it("only the gate plus the academy's own explicit Claude API choice carries athlete data there", () => {
    for (const anthropicAthleteData of GATE_STATES)
      expect(
        resolveProvider({
          stored: "anthropic",
          bedrockAllowed: true,
          platformDefault: "bedrock",
          byCapability: { "coach.brief": "anthropic" },
          capability: "coach.brief",
          dataClass: "athlete",
          anthropicAthleteData,
        }),
        String(anthropicAthleteData),
      ).toEqual(
        anthropicAthleteData
          ? { provider: "anthropic", source: "capability" }
          : { provider: "bedrock", source: "athlete_data_bedrock" },
      );
  });

  it("a capability without athlete data under an operator override: the Claude API, gate on or off", () => {
    for (const capability of NO_ATHLETE_DATA_CAPABILITIES)
      for (const anthropicAthleteData of GATE_STATES)
        for (const stored of ["default", "bedrock", null]) {
          const i = {
            stored,
            bedrockAllowed: true,
            platformDefault: "bedrock" as const,
            byCapability: { [capability]: "anthropic" as const },
            capability,
            anthropicAthleteData,
          };
          const why = `${capability} / ${String(stored)} / gate ${String(anthropicAthleteData)}`;
          expect(resolveProvider({ ...i, dataClass: dataClassOf(capability) }), why).toEqual({
            provider: "anthropic",
            source: "capability",
          });
          expect(providerShown(i), why).toBe("anthropic");
          // The same capability with a picture or a file is athlete data: Bedrock.
          expect(
            resolveProvider({ ...i, dataClass: dataClassOf(capability, { media: true }) }),
            why,
          ).toEqual({ provider: "bedrock", source: "athlete_data_bedrock" });
        }
  });
});
