import { FLAG_CATALOGUE } from "@academorix/api";
import { LEGAL_VERSION, LEGAL_VERSIONS } from "@academorix/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { BEDROCK_REGION, MODEL_TIER_DEFAULT } from "../functions/bedrock-policy.function";
import {
  LEGAL_AI_ROUTES,
  approvedRoutes,
  bedrockRegionInEffect,
  bedrockRouteGateApplies,
  bedrockRouteOpen,
  fullLegalVersion,
  legalVersionKnown,
  liveLegalVersion,
  routeOf,
  routeRefusal,
  routeRefusalOf,
  type ApprovedRoute,
} from "../functions/bedrock-route-gate.function";
import { environmentDefaultProvider } from "../../provider/functions/provider-policy.function";
import {
  bedrockRouteProblems,
  switchFromOverrides,
  switchOnlyWrite,
  switchRefusal,
  type OpsProviderSwitch,
} from "../../provider/functions/provider-switch.function";

/*
 * The AI route gate (ACA-2523, reshaped by ACA-2616 r3, Idris's rulings 28 Nov): where each AI
 * provider may process follows the legal version in force, as data. Legal v1.0, v1.0.1 and v1.0.2 name
 * Amazon Bedrock in eu-north-1 only and the Claude API in the United States only; nothing else
 * runs, and a version with no approved list (unknown, future, malformed) runs nothing.
 */

const OFF: OpsProviderSwitch = {
  bedrock: false,
  platformDefault: null,
  byCapability: {},
  bedrockRegion: null,
};
const TIERS = { ...MODEL_TIER_DEFAULT };
const ON_STOCKHOLM: OpsProviderSwitch = { ...OFF, bedrock: true, bedrockRegion: "eu-north-1" };

const bedrockIn = (region: string | null) => routeOf("bedrock", region, "");
const claudeOn = (geo: string) => routeOf("anthropic", null, geo);

describe("the legal version table", () => {
  it("holds legal v1.0 to v1.0.6 only, each naming Bedrock in eu-north-1 and the Claude API in the US", () => {
    expect(Object.keys(LEGAL_AI_ROUTES).sort()).toEqual([
      "1.0.0",
      "1.0.1",
      "1.0.2",
      "1.0.3",
      "1.0.4",
      "1.0.5",
      "1.0.6",
    ]);
    for (const v of ["1.0", "1.0.0", "1.0.1", "1.0.2", "1.0.3", "1.0.4", "1.0.5"])
      expect(
        approvedRoutes(v).map((r) => [r.provider, r.location]),
        v,
      ).toEqual([
        ["anthropic", "us"],
        ["bedrock", "eu-north-1"],
      ]);
  });

  it("follows the approved v1.0 text: Bedrock processed in the EU (Sweden), the Claude API in the US", () => {
    const root = join(
      __dirname,
      "../../../../../../../apps/academorix/docs/src/internal/policies/legal/v1.0",
    );
    for (const doc of ["privacy.en.md", "dpa.en.md"]) {
      const text = readFileSync(join(root, doc), "utf8");
      expect(text, doc).toMatch(/Amazon Bedrock\)[^\n]*Processed in the EU \(Sweden\)/);
      expect(text, doc).toMatch(/Anthropic[^\n]*Processed in the United States/);
      expect(text, doc).not.toMatch(/Bedrock[^\n]*Ireland/);
    }
  });

  it("follows the approved v1.0.2 text, the v1.0.1 files byte for byte: the same two processors", () => {
    const root = join(
      __dirname,
      "../../../../../../../apps/academorix/docs/src/internal/policies/legal/v1.0.2",
    );
    for (const doc of ["privacy.en.md", "dpa.en.md"]) {
      const text = readFileSync(join(root, doc), "utf8");
      expect(text, doc).toMatch(/Amazon Bedrock\)[^\n]*Processed in the EU \(Sweden\)/);
      expect(text, doc).toMatch(/Anthropic[^\n]*Processed in the United States/);
      expect(text, doc).not.toMatch(/Bedrock[^\n]*Ireland/);
      expect(text, doc).toBe(
        readFileSync(
          join(
            __dirname,
            "../../../../../../../apps/academorix/docs/src/internal/policies/legal/v1.0.1",
            doc,
          ),
          "utf8",
        ),
      );
    }
  });

  it("follows the approved v1.0.3 text (ACA-3058): the same two processors and places, the Claude API the default", () => {
    const root = join(
      __dirname,
      "../../../../../../../apps/academorix/docs/src/internal/policies/legal/v1.0.3",
    );
    for (const doc of ["privacy.en.md", "dpa.en.md"]) {
      const text = readFileSync(join(root, doc), "utf8");
      expect(text, doc).toMatch(/Amazon Bedrock\)[^\n]*Processed in the EU \(Sweden\)/);
      expect(text, doc).toMatch(
        /Anthropic[^\n]*the default AI provider[^\n]*Processed in the United States/,
      );
      expect(text, doc).not.toMatch(/Bedrock[^\n]*Ireland/);
    }
  });

  it("compares the FULL version: 1.0 is 1.0.0, and 1.0.6 and 1.0.7 are different versions", () => {
    expect(fullLegalVersion("1.0")).toBe("1.0.0");
    expect(fullLegalVersion(" 1.0.1 ")).toBe("1.0.1");
    expect(fullLegalVersion("01.00.02")).toBe("1.0.2");
    expect(legalVersionKnown("1.0.5")).toBe(true);
    expect(legalVersionKnown("1.0.7")).toBe(false);
    expect(approvedRoutes("1.0.7")).toEqual([]);
    expect(routeRefusal(bedrockIn("eu-north-1"), "1.0.5")).toBeNull();
    expect(routeRefusal(bedrockIn("eu-north-1"), "1.0.7")).toBe("legal_version_unknown");
    expect(routeRefusal(claudeOn("us"), "1.0.5")).toBeNull();
    expect(routeRefusal(claudeOn("us"), "1.0.7")).toBe("legal_version_unknown");
  });

  it("fails closed on an unknown, future, blank or malformed version", () => {
    for (const v of [
      "1.1",
      "2.2",
      "2.2.0",
      "9.0.0",
      null,
      undefined,
      "",
      "v1.0",
      "1",
      "1.0.0.1",
      "garbled",
    ]) {
      expect(approvedRoutes(v), String(v)).toEqual([]);
      for (const route of [bedrockIn("eu-north-1"), bedrockIn(null), claudeOn("us")])
        expect(routeRefusal(route, v), `${String(v)} ${route.provider}`).toBe(
          "legal_version_unknown",
        );
    }
    expect(fullLegalVersion("v1.0")).toBeNull();
    expect(fullLegalVersion("1.0.0.1")).toBeNull();
  });

  it("reads the legal version in force from the server's source of truth: today v1.0.6", () => {
    // v1.0.1 corrects only the company's registered name (ACA-2547), v1.0.2 changes only the Terms
    // (ACA-2753), v1.0.3 the AI route, naming the same two places (ACA-3058), v1.0.4 only the
    // brand's script in the Arabic privacy notice and DPA (ACA-3058), and v1.0.5 only where academy
    // data is hosted (the interim EU hosting, ACA-3137): the same list as v1.0.
    // v1.0.6 changes only the hosting provider and place (the Hetzner pack, ACA-4070): the same list.
    expect(LEGAL_VERSION).toBe("1.0.6");
    expect(liveLegalVersion()).toBe("1.0.6");
    expect(routeRefusal(bedrockIn(null), liveLegalVersion())).toBeNull();
    expect(routeRefusal(claudeOn("us"), liveLegalVersion())).toBeNull();
  });

  it("applies a later version's own approved list when its entry exists (a fixture table)", () => {
    // A made-up version whose text would say "the EU or the US": the mechanism, not real data.
    const fixture: Record<string, readonly ApprovedRoute[]> = {
      ...LEGAL_AI_ROUTES,
      "7.1.0": [
        { provider: "anthropic", location: "us", place: "the United States" },
        { provider: "bedrock", location: "eu-north-1", place: "the EU" },
        { provider: "bedrock", location: "us-east-1", place: "the US" },
      ],
    };
    expect(routeRefusal(bedrockIn("us-east-1"), "7.1", fixture)).toBeNull();
    expect(routeRefusal(bedrockIn("us-east-1"), "7.1.0", fixture)).toBeNull();
    expect(routeRefusal(bedrockIn("us-west-2"), "7.1", fixture)).toBe("route_not_approved");
    expect(routeRefusal(claudeOn("global"), "7.1", fixture)).toBe("route_not_approved");
    // Its patch successor has no entry, so it runs nothing; v1.0 keeps its own narrower list.
    expect(routeRefusal(bedrockIn("eu-north-1"), "7.1.1", fixture)).toBe("legal_version_unknown");
    expect(routeRefusal(bedrockIn("us-east-1"), "1.0", fixture)).toBe("route_not_approved");
  });
});

describe("the gate under legal v1.0, v1.0.1 and v1.0.2", () => {
  it("allows Amazon Bedrock in eu-north-1 only (an empty Region is eu-north-1)", () => {
    expect(bedrockRegionInEffect("")).toBe(BEDROCK_REGION);
    expect(bedrockRegionInEffect(null)).toBe("eu-north-1");
    for (const v of ["1.0", "1.0.1"]) {
      for (const region of ["eu-north-1", " eu-north-1 ", "", null])
        expect(routeRefusal(bedrockIn(region), v), `${v} ${String(region)}`).toBeNull();
      for (const region of [
        "eu-west-1",
        "eu-central-1",
        "us-east-1",
        "us-east-2",
        "us-west-2",
        "me-central-1",
      ])
        expect(routeRefusal(bedrockIn(region), v), `${v} ${region}`).toBe("route_not_approved");
    }
  });

  it("allows the Claude API in the United States only, never on global inference", () => {
    for (const v of ["1.0", "1.0.1"]) {
      expect(routeRefusal(claudeOn("us"), v)).toBeNull();
      expect(routeRefusal(claudeOn("global"), v)).toBe("route_not_approved");
      expect(routeRefusal(claudeOn(""), v)).toBe("route_not_approved");
    }
  });

  it("words each refusal for Ops: the version and what its text allows, never Ireland", () => {
    const bedrock = routeRefusalOf(bedrockIn("us-east-1"), "1.0");
    expect(bedrock).toEqual({
      code: "ai_bedrock_route_region_refused",
      message:
        "Amazon Bedrock can't run in us-east-1: legal v1.0.0 names Amazon Bedrock in eu-north-1, the EU (Sweden) only",
    });
    expect(routeRefusalOf(claudeOn("global"), "1.0.1")).toEqual({
      code: "ai_claude_route_refused",
      message:
        "The Claude API can't run with inference location global: legal v1.0.1 names the Claude API in the United States (inference location us) only",
    });
    expect(routeRefusalOf(claudeOn("us"), "1.0.3")).toEqual({
      code: "ai_route_legal_version_unknown",
      message:
        "Academorix AI is stopped: legal version 1.0.3 has no approved list of AI providers and Regions (bedrock-route-gate.ts LEGAL_AI_ROUTES), so nothing runs until its list is added",
    });
    expect(routeRefusalOf(bedrockIn(null), "1.0")).toBeNull();
    for (const region of ["us-east-1", "eu-west-1"])
      expect(routeRefusalOf(bedrockIn(region), "1.0")?.message).not.toMatch(/Ireland/);
  });
});

describe("the Ops provider switch", () => {
  it("refuses to turn Bedrock on in a Region legal v1.0 does not name", () => {
    for (const bedrockRegion of ["us-east-1", "eu-west-1"]) {
      const next = { ...ON_STOCKHOLM, bedrockRegion };
      expect(bedrockRouteProblems(next, "1.0"), bedrockRegion).toEqual([
        "bedrock_region_not_approved",
      ]);
      expect(switchRefusal("bedrock_region_not_approved", next, TIERS, "1.0")).toEqual({
        code: "ai_bedrock_route_region_refused",
        message: `Amazon Bedrock can't run in ${bedrockRegion}: legal v1.0.0 names Amazon Bedrock in eu-north-1, the EU (Sweden) only`,
      });
    }
  });

  it("lets Bedrock be switched on in eu-north-1 under legal v1.0 and v1.0.1 (and so today)", () => {
    for (const v of ["1.0", "1.0.1", liveLegalVersion()])
      expect(bedrockRouteProblems(ON_STOCKHOLM, v)).toEqual([]);
    expect(bedrockRouteProblems({ ...ON_STOCKHOLM, bedrockRegion: null }, "1.0")).toEqual([]);
  });

  it("refuses to turn Bedrock on at all under a legal version with no approved list", () => {
    for (const v of ["1.0.3", "2.2", "", null]) {
      expect(bedrockRouteProblems(ON_STOCKHOLM, v), String(v)).toEqual(["legal_version_unknown"]);
      expect(switchRefusal("legal_version_unknown", ON_STOCKHOLM, TIERS, v).code).toBe(
        "ai_route_legal_version_unknown",
      );
    }
  });

  it("never stops a switch that keeps Bedrock off (switching off always works)", () => {
    expect(bedrockRouteProblems(OFF, "1.0")).toEqual([]);
    expect(bedrockRouteProblems({ ...OFF, bedrockRegion: "us-east-1" }, "1.0")).toEqual([]);
    expect(bedrockRouteProblems(OFF, "1.0.3")).toEqual([]);
  });

  it("is the one door: the generic flag write may only switch Bedrock off", () => {
    expect(switchOnlyWrite("ai.provider.bedrock", true)).toBe(true);
    expect(switchOnlyWrite("ai.provider.bedrock", "true")).toBe(true);
    expect(switchOnlyWrite("ai.bedrock.region", "us-east-1")).toBe(true);
    expect(switchOnlyWrite("ai.provider.default", "bedrock")).toBe(true);
    expect(switchOnlyWrite("ai.provider.byCapability", '{"assistant.web":"bedrock"}')).toBe(true);
    // The model tiers are set on Ops → Flags (ACA-2616), not through the switch.
    expect(switchOnlyWrite("ai.model.main", "zai.glm-5")).toBe(false);
    expect(switchOnlyWrite("ai.provider.bedrock", false)).toBe(false);
    // Removing the override turns Bedrock back on in staging and production: the switch's write.
    expect(switchOnlyWrite("ai.provider.bedrock", null)).toBe(true);
    expect(switchOnlyWrite("ai.engine", false)).toBe(false);
  });
});

describe("production", () => {
  it("keeps Bedrock always on (owner ruling 30 Nov 2026); Bedrock is the platform default (ACA-2892)", () => {
    expect(FLAG_CATALOGUE["ai.provider.bedrock"].default.production).toBe(true);
    expect(FLAG_CATALOGUE["ai.provider.bedrock"].default.staging).toBe(true);
    // The stored switch follows the environment's default with no global override.
    expect(switchFromOverrides([], true).bedrock).toBe(true);
    expect(switchFromOverrides([]).bedrock).toBe(false);
    // The operator's global off (the incident kill switch) wins.
    expect(switchFromOverrides([{ key: "ai.provider.bedrock", value: false }], true).bedrock).toBe(
      false,
    );
    expect(environmentDefaultProvider()).toBe("bedrock");
  });

  it("decides per call: Bedrock is picked only in a Region the legal text in force names", () => {
    expect(bedrockRouteGateApplies("production")).toBe(true);
    expect(bedrockRouteGateApplies("prod-doha")).toBe(true);
    const today = { legalVersion: liveLegalVersion() };
    for (const region of ["", "eu-north-1"])
      expect(bedrockRouteOpen("production", { ...today, region }), region).toBe(true);
    for (const region of ["us-east-1", "eu-west-1"])
      expect(bedrockRouteOpen("production", { ...today, region }), region).toBe(false);
    expect(bedrockRouteOpen("production", { region: "eu-north-1", legalVersion: "1.0.3" })).toBe(
      false,
    );
  });

  it("leaves the decision to the hard gate elsewhere (which refuses the call itself)", () => {
    for (const env of ["staging", "dev", "pr12", "local", "", null])
      expect(bedrockRouteOpen(env, { region: "us-east-1", legalVersion: "1.0" })).toBe(true);
    // The hard gate (engine.ts `assertRouteApproved`, fake-ai.test.ts) refuses the call itself.
    expect(routeRefusalOf(bedrockIn("us-east-1"), "1.0")?.code).toBe(
      "ai_bedrock_route_region_refused",
    );
  });
});

describe("every domain legal version has a gate entry (ACA-2872 r8, CTO guard)", () => {
  /*
   * Moving LEGAL_VERSION (or adding a version to LEGAL_VERSIONS) without an approved-route entry
   * here would make every AI call fail closed in production with no test noticing. This guard turns
   * that into a failing test instead: each domain legal version, compared IN FULL, must be a key of
   * LEGAL_AI_ROUTES. It does not change either list (the v1.0.2 amendment is not signed).
   *
   * The website has its own list, `LEGAL_VERSIONS` in apps/academorix/landing/src/constants/marketing/content/legal-version.constant.ts
   * (["1.0", "2.2"]), which picks the site text to show; it is not the legal version academies accept
   * and 2.2 has no gate entry, so it is deliberately left out of this guard.
   */
  const gateKeys = Object.keys(LEGAL_AI_ROUTES);

  it("LEGAL_VERSION, in full, is a key of LEGAL_AI_ROUTES", () => {
    const live = fullLegalVersion(LEGAL_VERSION);
    expect(live, LEGAL_VERSION).not.toBeNull();
    expect(gateKeys).toContain(live);
    expect(legalVersionKnown(LEGAL_VERSION)).toBe(true);
    expect(approvedRoutes(LEGAL_VERSION).length).toBeGreaterThan(0);
  });

  it("every entry of the domain LEGAL_VERSIONS, in full, is a key of LEGAL_AI_ROUTES", () => {
    expect(LEGAL_VERSIONS.length).toBeGreaterThan(0);
    for (const { version } of LEGAL_VERSIONS) {
      const full = fullLegalVersion(version);
      expect(full, version).not.toBeNull();
      expect(gateKeys, version).toContain(full);
      expect(approvedRoutes(version).length, version).toBeGreaterThan(0);
    }
  });

  it("LEGAL_VERSION is the last of LEGAL_VERSIONS, so the list check covers the version in force", () => {
    expect(LEGAL_VERSIONS.at(-1)?.version).toBe(LEGAL_VERSION);
  });

  it("would fail for a version moved without an entry (1.0.7, no approved text)", () => {
    const moved = fullLegalVersion("1.0.7");
    expect(moved).toBe("1.0.7");
    expect(gateKeys).not.toContain(moved);
    expect(legalVersionKnown("1.0.7")).toBe(false);
  });
});
