import { describe, expect, it } from "vitest";

import {
  ATTESTATION_KEYS,
  ATTESTATIONS,
  attestationCatalogueProblems,
  attestationChange,
  attestationHolds,
  attestationOf,
  attestationStatus,
  attestationWriteProblem,
  attestedOverrides,
  isAttestationKey,
  needsAttestationRecords,
  type AttestationDefinition,
} from "../platform/attestations";
import { FLAG_CATALOGUE, layerFlags } from "../flags";

/*
 * ACA-2587: attestations record who, when and which version. These are the pure rules: which
 * flags are attestations, when one holds, when it is asked again, and what a write must carry.
 */

const def = (version: string, legacyCovers = version): AttestationDefinition => ({
  document: "apps/academorix/docs/src/internal/policies/x.md",
  version,
  legacyCovers,
  statement: "I confirm x.",
});

describe("the attestation flags", () => {
  it("are exactly the two named by the requirements scan, both in the flag catalogue", () => {
    expect([...ATTESTATION_KEYS].sort()).toEqual([
      "ai.anthropic.globalAssessed",
      "video.privacy.assessmentSigned",
    ]);
    expect(Object.keys(ATTESTATIONS).sort()).toEqual([...ATTESTATION_KEYS].sort());
    for (const k of ATTESTATION_KEYS) expect(Object.hasOwn(FLAG_CATALOGUE, k)).toBe(true);
  });

  it("are global-only booleans, off by default everywhere, with a usable version", () => {
    expect(attestationCatalogueProblems()).toEqual([]);
  });

  it("each names a document under apps/academorix/docs/src/internal/policies and a statement that names it too", () => {
    for (const k of ATTESTATION_KEYS) {
      const a = ATTESTATIONS[k];
      expect(a.document.startsWith("apps/academorix/docs/src/internal/policies/")).toBe(true);
      expect(a.statement).toContain(a.document);
    }
  });

  it("isAttestationKey / attestationOf know only those keys", () => {
    expect(isAttestationKey("video.privacy.assessmentSigned")).toBe(true);
    expect(isAttestationKey("ai.engine")).toBe(false);
    expect(attestationOf("ai.anthropic.globalAssessed")).toBe(
      ATTESTATIONS["ai.anthropic.globalAssessed"],
    );
    expect(attestationOf("nope")).toBeNull();
  });
});

describe("attestationStatus", () => {
  it("is off whenever the switch is not on, whatever the record says", () => {
    for (const override of [undefined, null, false, "true", 1])
      expect(attestationStatus(def("v2"), override, { state: "attested", version: "v2" })).toBe(
        "off",
      );
  });

  it("is current when attested at the version in force", () => {
    expect(attestationStatus(def("v2"), true, { state: "attested", version: "v2" })).toBe(
      "current",
    );
  });

  it("is stale (asked again) once the version changes", () => {
    expect(attestationStatus(def("v3"), true, { state: "attested", version: "v2" })).toBe("stale");
  });

  it("is stale when the newest record is a withdrawal", () => {
    expect(attestationStatus(def("v2"), true, { state: "withdrawn", version: "v2" })).toBe("stale");
  });

  it("an override from before versioning (no record) is legacy while the version is the one it covers", () => {
    expect(attestationStatus(def("v1", "v1"), true, null)).toBe("legacy");
  });

  it("a legacy override is asked again as soon as the version moves on", () => {
    expect(attestationStatus(def("v2", "v1"), true, null)).toBe("stale");
  });

  it("only current and legacy hold", () => {
    expect(attestationHolds("current")).toBe(true);
    expect(attestationHolds("legacy")).toBe(true);
    expect(attestationHolds("stale")).toBe(false);
    expect(attestationHolds("off")).toBe(false);
  });
});

describe("attestedOverrides (what the flags are layered from)", () => {
  const key = "video.privacy.assessmentSigned";
  const now = ATTESTATIONS[key].version;

  it("keeps a switch that is attested at the version in force", () => {
    const g = attestedOverrides({ [key]: true }, { [key]: { state: "attested", version: now } });
    expect(layerFlags(FLAG_CATALOGUE, "production", { global: g })[key]).toBe(true);
  });

  it("drops a switch attested at another version, so the flag reads off", () => {
    const g = attestedOverrides(
      { [key]: true, "ai.engine": false },
      { [key]: { state: "attested", version: "1999-01-01" } },
    );
    expect(g).toEqual({ "ai.engine": false });
    expect(layerFlags(FLAG_CATALOGUE, "production", { global: g })[key]).toBe(false);
  });

  it("keeps a legacy switch (no record): versioning shipped at the versions in force today", () => {
    // Shipping versioning switches nothing off. When a version later moves on, legacyCovers keeps
    // the old one and a legacy switch reads off until it is attested again.
    for (const k of ATTESTATION_KEYS) {
      expect(ATTESTATIONS[k].legacyCovers).toBe(ATTESTATIONS[k].version);
      expect(attestedOverrides({ [k]: true }, {})).toEqual({ [k]: true });
    }
  });

  it("leaves an off switch and every other flag untouched", () => {
    const input = { [key]: false, "ai.engine": true, "ai.capabilities.off": "x" };
    expect(attestedOverrides(input, {})).toEqual(input);
  });

  it("never changes its input", () => {
    const input = { [key]: true };
    attestedOverrides(input, { [key]: { state: "withdrawn", version: now } });
    expect(input).toEqual({ [key]: true });
  });

  it("records are read only when an attestation flag is switched on", () => {
    expect(needsAttestationRecords({ "ai.engine": true })).toBe(false);
    expect(needsAttestationRecords({ [key]: false })).toBe(false);
    expect(needsAttestationRecords({ "ai.anthropic.globalAssessed": true })).toBe(true);
  });
});

describe("attestationWriteProblem", () => {
  const key = "ai.anthropic.globalAssessed";
  const now = ATTESTATIONS[key].version;

  it("switching an attestation on needs the version the operator was shown", () => {
    expect(attestationWriteProblem(key, true, undefined)).toBe("version_required");
    expect(attestationWriteProblem(key, true, "  ")).toBe("version_required");
  });

  it("refuses a version that is not the one in force", () => {
    expect(attestationWriteProblem(key, true, "2020-01-01")).toBe("version_stale");
  });

  it("accepts the version in force", () => {
    expect(attestationWriteProblem(key, true, now)).toBeNull();
    expect(attestationWriteProblem(key, true, ` ${now} `)).toBeNull();
  });

  it("switching off or back to the default needs nothing", () => {
    expect(attestationWriteProblem(key, false, undefined)).toBeNull();
    expect(attestationWriteProblem(key, null, undefined)).toBeNull();
  });

  it("any other flag needs nothing", () => {
    expect(attestationWriteProblem("ai.engine", true, undefined)).toBeNull();
  });
});

describe("attestationChange (the row a write appends)", () => {
  const key = "video.privacy.assessmentSigned";
  const now = ATTESTATIONS[key].version;

  it("switching on attests at the version in force, also when it was already on", () => {
    expect(attestationChange(key, null, true)).toEqual({ state: "attested", version: now });
    expect(attestationChange(key, true, true)).toEqual({ state: "attested", version: now });
  });

  it("an on switch going off or back to the default is a withdrawal", () => {
    expect(attestationChange(key, true, false)).toEqual({ state: "withdrawn", version: now });
    expect(attestationChange(key, true, null)).toEqual({ state: "withdrawn", version: now });
  });

  it("nothing is recorded when an off switch stays off", () => {
    expect(attestationChange(key, null, false)).toBeNull();
    expect(attestationChange(key, false, null)).toBeNull();
  });

  it("nothing is recorded for any other flag", () => {
    expect(attestationChange("ai.engine", true, false)).toBeNull();
    expect(attestationChange("ai.engine", null, true)).toBeNull();
  });
});
