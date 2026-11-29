import { FLAG_CATALOGUE } from "@academorix/api";
import { LEGAL_VERSION } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { BEDROCK_REGION } from "./bedrock-policy";
import {
  BEDROCK_LEGAL_FROM,
  BEDROCK_ROUTE_REGION,
  bedrockRegionInEffect,
  bedrockRouteGateApplies,
  bedrockRouteOpen,
  bedrockRouteRefusal,
  legalVersionAtLeast,
  liveLegalVersion,
} from "./bedrock-route-gate";
import { environmentDefaultProvider } from "./provider-policy";
import {
  bedrockRouteProblems,
  switchFromOverrides,
  switchOnlyWrite,
  switchRefusal,
  type OpsProviderSwitch,
} from "./provider-switch";

/*
 * ACA-2523 (CTO ruling 28 Nov): legal v1.0 stays until v2.2 takes effect, and live routing must
 * never disagree with the live legal text. Amazon Bedrock may be switched on only in eu-west-1
 * (Ireland) under legal v2.2 or later; production keeps Bedrock off by default.
 */

const OFF: OpsProviderSwitch = {
  bedrock: false,
  platformDefault: null,
  byCapability: {},
  bedrockModel: null,
  bedrockRegion: null,
};
const ON_IRELAND: OpsProviderSwitch = { ...OFF, bedrock: true, bedrockRegion: "eu-west-1" };

describe("the gate", () => {
  it("is refused with Region us-east-1, whatever the legal version", () => {
    for (const legalVersion of ["1.0", "2.2", "3.0"])
      expect(bedrockRouteRefusal({ region: "us-east-1", legalVersion })).toBe(
        "bedrock_region_not_ireland",
      );
  });

  it("is refused with legal 1.0, even in Ireland", () => {
    expect(bedrockRouteRefusal({ region: "eu-west-1", legalVersion: "1.0" })).toBe(
      "bedrock_legal_first",
    );
    expect(bedrockRouteRefusal({ region: "eu-west-1", legalVersion: "2.1" })).toBe(
      "bedrock_legal_first",
    );
    // v1.0.1 (the company's name corrected, ACA-2547) names the same processors as v1.0.
    for (const legalVersion of ["1.0.1", "2.1.9"])
      expect(bedrockRouteRefusal({ region: "eu-west-1", legalVersion })).toBe(
        "bedrock_legal_first",
      );
  });

  it("is allowed with eu-west-1 and legal 2.2 or later", () => {
    expect(BEDROCK_ROUTE_REGION).toBe("eu-west-1");
    expect(BEDROCK_LEGAL_FROM).toBe("2.2");
    for (const legalVersion of ["2.2", "2.10", "3.0", "2.2.1"])
      expect(bedrockRouteRefusal({ region: " eu-west-1 ", legalVersion })).toBeNull();
  });

  it("reads an empty Region as the default Region (eu-north-1), which is refused", () => {
    expect(bedrockRegionInEffect("")).toBe(BEDROCK_REGION);
    expect(bedrockRegionInEffect(null)).toBe(BEDROCK_REGION);
    expect(bedrockRouteRefusal({ region: "", legalVersion: "2.2" })).toBe(
      "bedrock_region_not_ireland",
    );
  });

  it("fails closed on a malformed legal version", () => {
    // "major.minor.patch" is a version (a correction, ACA-2547); a fourth part or a trailing dot is not.
    for (const v of [null, undefined, "", "v2.2", "2", "2.2.1.1", "2.2.", "garbled"]) {
      expect(liveLegalVersion(v)).toBe("1.0");
      expect(bedrockRouteRefusal({ region: "eu-west-1", legalVersion: v })).toBe(
        "bedrock_legal_first",
      );
    }
    expect(legalVersionAtLeast("1.10", "2.2")).toBe(false);
    expect(legalVersionAtLeast("2.2", "2.2")).toBe(true);
    expect(legalVersionAtLeast("2.2.1", "2.2")).toBe(true);
    expect(legalVersionAtLeast("2.2", "2.2.1")).toBe(false);
    expect(legalVersionAtLeast("1.0.1", "2.2")).toBe(false);
    expect(legalVersionAtLeast("2.2", "garbled")).toBe(false);
  });

  it("reads the legal version in force from the server's source of truth: today v1.0.1, refused", () => {
    expect(liveLegalVersion()).toBe(LEGAL_VERSION);
    expect(LEGAL_VERSION).toBe("1.0.1");
    expect(bedrockRouteRefusal({ region: "eu-west-1", legalVersion: liveLegalVersion() })).toBe(
      "bedrock_legal_first",
    );
  });
});

describe("the Ops provider switch", () => {
  it("refuses to turn Bedrock on in us-east-1", () => {
    const next = { ...ON_IRELAND, bedrockRegion: "us-east-1" };
    expect(bedrockRouteProblems(next, "2.2")).toEqual(["bedrock_region_not_ireland"]);
    expect(switchRefusal("bedrock_region_not_ireland", next).code).toBe(
      "ai_bedrock_route_region_refused",
    );
  });

  it("refuses to turn Bedrock on under legal 1.0 (and so today)", () => {
    expect(bedrockRouteProblems(ON_IRELAND, "1.0")).toEqual(["bedrock_legal_first"]);
    expect(bedrockRouteProblems(ON_IRELAND, liveLegalVersion())).toEqual(["bedrock_legal_first"]);
    expect(switchRefusal("bedrock_legal_first", ON_IRELAND).code).toBe(
      "ai_bedrock_route_legal_first",
    );
  });

  it("lets the gate through with eu-west-1 and legal 2.2", () => {
    expect(bedrockRouteProblems(ON_IRELAND, "2.2")).toEqual([]);
  });

  it("never stops a switch that keeps Bedrock off (switching off always works)", () => {
    expect(bedrockRouteProblems(OFF, "1.0")).toEqual([]);
    expect(bedrockRouteProblems({ ...OFF, bedrockRegion: "us-east-1" }, "1.0")).toEqual([]);
  });

  it("is the one door: the generic flag write may only switch Bedrock off", () => {
    expect(switchOnlyWrite("ai.provider.bedrock", true)).toBe(true);
    expect(switchOnlyWrite("ai.provider.bedrock", "true")).toBe(true);
    expect(switchOnlyWrite("ai.bedrock.region", "us-east-1")).toBe(true);
    expect(switchOnlyWrite("ai.provider.default", "bedrock")).toBe(true);
    expect(switchOnlyWrite("ai.provider.byCapability", '{"assistant.web":"bedrock"}')).toBe(true);
    expect(switchOnlyWrite("ai.bedrock.model", "zai.glm-5")).toBe(true);
    expect(switchOnlyWrite("ai.provider.bedrock", false)).toBe(false);
    expect(switchOnlyWrite("ai.provider.bedrock", null)).toBe(false);
    expect(switchOnlyWrite("ai.engine", false)).toBe(false);
  });
});

describe("production", () => {
  it("keeps Bedrock off by default", () => {
    expect(FLAG_CATALOGUE["ai.provider.bedrock"].default.production).toBe(false);
    expect(switchFromOverrides([]).bedrock).toBe(false);
    expect(environmentDefaultProvider("production")).toBe("anthropic");
  });

  it("re-checks the gate per call: a flag set on anyway still never routes to Bedrock today", () => {
    expect(bedrockRouteGateApplies("production")).toBe(true);
    expect(bedrockRouteGateApplies("prod-doha")).toBe(true);
    const today = { legalVersion: liveLegalVersion() };
    for (const region of ["", "eu-north-1", "us-east-1", "eu-west-1"])
      expect(bedrockRouteOpen("production", { ...today, region })).toBe(false);
    expect(bedrockRouteOpen("production", { region: "eu-west-1", legalVersion: "2.2" })).toBe(true);
  });

  it("leaves the per-call re-check to production only", () => {
    for (const env of ["staging", "dev", "pr12", "local", "", null])
      expect(bedrockRouteOpen(env, { region: "us-east-1", legalVersion: "1.0" })).toBe(true);
  });
});
