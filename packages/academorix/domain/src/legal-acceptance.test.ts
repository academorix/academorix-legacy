import { describe, expect, it } from "vitest";

import {
  acceptanceSatisfies,
  LEGAL_VERSIONS,
  satisfyingAcceptance,
  satisfyingVersions,
  type LegalVersionInfo,
} from "./legal-acceptance";
import { LEGAL_DOCUMENTS, LEGAL_VERSION, legalDocument } from "./requirements";

/** A recorded acceptance as tenancy stores it (version and hash as accepted, never rewritten). */
const accepted = (kind: string, version: string, acceptedAt: string) => ({
  kind,
  version,
  acceptedAt,
  documentSha256: legalDocument("terms", version, "en")?.sha256 ?? "founding",
});

/** A later material version, as a future legal release would add it. */
const WITH_MATERIAL: readonly LegalVersionInfo[] = [
  ...LEGAL_VERSIONS,
  { version: "1.1", material: true, supersedes: "1.0.1" },
];

describe("legal versions (ACA-2547)", () => {
  it("v1.0.1 is current and a non-material correction of v1.0", () => {
    expect(LEGAL_VERSIONS.map((v) => v.version)).toEqual(["1.0", "1.0.1"]);
    expect(LEGAL_VERSIONS[LEGAL_VERSIONS.length - 1]?.version).toBe(LEGAL_VERSION);
    expect(LEGAL_VERSIONS.find((v) => v.version === "1.0.1")).toEqual({
      version: "1.0.1",
      material: false,
      supersedes: "1.0",
    });
    expect(LEGAL_VERSIONS.find((v) => v.version === "1.0")?.material).toBe(true);
  });
  it("every version an academy can accept is listed", () => {
    const listed = new Set(LEGAL_VERSIONS.map((v) => v.version));
    for (const d of LEGAL_DOCUMENTS) expect(listed.has(d.version), d.version).toBe(true);
  });
  it("satisfying versions follow non-material corrections back, and stop at a material one", () => {
    expect(satisfyingVersions("1.0.1")).toEqual(["1.0.1", "1.0"]);
    expect(satisfyingVersions("1.0")).toEqual(["1.0"]);
    expect(satisfyingVersions("1.1", WITH_MATERIAL)).toEqual(["1.1"]);
    const corrected: readonly LegalVersionInfo[] = [
      ...WITH_MATERIAL,
      { version: "1.1.1", material: false, supersedes: "1.1" },
    ];
    expect(satisfyingVersions("1.1.1", corrected)).toEqual(["1.1.1", "1.1"]);
    expect(satisfyingVersions("9.9")).toEqual(["9.9"]);
  });
});

describe("re-acceptance (ACA-2547)", () => {
  it("a v1.0 acceptance still satisfies after v1.0.1 is current: no forced re-acceptance", () => {
    expect(acceptanceSatisfies("1.0", LEGAL_VERSION, true)).toBe(true);
    expect(acceptanceSatisfies("1.0.1", LEGAL_VERSION, true)).toBe(true);
    const v10 = accepted("terms", "1.0", "2026-11-25T10:00:00Z");
    const got = satisfyingAcceptance("terms", LEGAL_VERSION, [v10], true);
    // The record is the one stored: the version and hash the person accepted (v1.0's).
    expect(got).toBe(v10);
    expect(got?.version).toBe("1.0");
    expect(got?.documentSha256).toBe(legalDocument("terms", "1.0", "en")?.sha256);
  });
  it("a future material version still requires acceptance", () => {
    expect(acceptanceSatisfies("1.0", "1.1", true, WITH_MATERIAL)).toBe(false);
    expect(acceptanceSatisfies("1.0.1", "1.1", true, WITH_MATERIAL)).toBe(false);
    expect(acceptanceSatisfies("1.1", "1.1", true, WITH_MATERIAL)).toBe(true);
    const old = [
      accepted("terms", "1.0", "2026-11-25T10:00:00Z"),
      accepted("terms", "1.0.1", "2026-12-02T10:00:00Z"),
    ];
    expect(satisfyingAcceptance("terms", "1.1", old, true, WITH_MATERIAL)).toBeNull();
  });
  it("the latest satisfying acceptance of the same kind counts", () => {
    const list = [
      accepted("terms", "1.0", "2026-11-25T10:00:00Z"),
      accepted("terms", "1.0.1", "2026-12-02T10:00:00Z"),
      accepted("dpa", "1.0.1", "2026-12-03T10:00:00Z"),
    ];
    expect(satisfyingAcceptance("terms", LEGAL_VERSION, list, true)?.version).toBe("1.0.1");
    expect(satisfyingAcceptance("privacy_notice", LEGAL_VERSION, list, true)).toBeNull();
    expect(satisfyingAcceptance("terms", null, list, true)).toBeNull();
  });
  it("the founding agreement (a platform setting) counts only at its exact version", () => {
    expect(acceptanceSatisfies("1.0", "1.0.1", false)).toBe(false);
    expect(acceptanceSatisfies("1.0.1", "1.0.1", false)).toBe(true);
    const signed = accepted("founding_agreement", "1.0", "2026-11-25T10:00:00Z");
    expect(satisfyingAcceptance("founding_agreement", "1.0.1", [signed], false)).toBeNull();
  });
});
