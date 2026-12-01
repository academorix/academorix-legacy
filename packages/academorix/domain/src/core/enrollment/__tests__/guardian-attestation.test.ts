/**
 * @file guardian-attestation.test.ts
 * @description ACA-2550: the guardian 18+ and authority attestation rule (pure): what counts as a
 * valid attestation, the evidence stored for one, and the refusal for each problem.
 */
import { describe, expect, it } from "vitest";

import { ERROR_CODES } from "../../errors/error-codes.error";
import {
  GUARDIAN_ATTESTATION_REFUSALS,
  GUARDIAN_ATTESTATION_TEXT,
  GUARDIAN_ATTESTATION_VERSION,
  guardianAttestationEvidence,
  guardianAttestationProblem,
} from "../guardian-attestation";

const ok = { adult: true, authority: true, version: GUARDIAN_ATTESTATION_VERSION };
const at = new Date("2026-11-30T20:00:00.000Z");

describe("guardianAttestationProblem", () => {
  it("accepts both statements at the current version", () => {
    expect(guardianAttestationProblem(ok)).toBeNull();
  });

  it("no attestation is missing", () => {
    expect(guardianAttestationProblem(undefined)).toBe("missing");
    expect(guardianAttestationProblem(null)).toBe("missing");
  });

  it("anything but true for 18+ is not an adult", () => {
    for (const adult of [false, undefined, "true", 1, null])
      expect(guardianAttestationProblem({ ...ok, adult })).toBe("not_adult");
  });

  it("anything but true for authority is refused", () => {
    for (const authority of [false, undefined, "true", 1, null])
      expect(guardianAttestationProblem({ ...ok, authority })).toBe("no_authority");
  });

  it("an older or unknown version is outdated", () => {
    expect(guardianAttestationProblem({ ...ok, version: "2026-01-01" })).toBe("outdated");
    expect(guardianAttestationProblem({ ...ok, version: undefined })).toBe("outdated");
    expect(guardianAttestationProblem(ok, "2027-01-01")).toBe("outdated");
  });

  it("checks age before authority before version", () => {
    expect(guardianAttestationProblem({ adult: false, authority: false, version: "x" })).toBe(
      "not_adult",
    );
    expect(guardianAttestationProblem({ adult: true, authority: false, version: "x" })).toBe(
      "no_authority",
    );
  });
});

describe("guardianAttestationEvidence", () => {
  it("stores who, when and the version agreed to", () => {
    expect(guardianAttestationEvidence(ok, at, "usr_1", "family_app")).toEqual({
      version: GUARDIAN_ATTESTATION_VERSION,
      adult: true,
      authority: true,
      attestedAt: "2026-11-30T20:00:00.000Z",
      attestedBy: "usr_1",
      via: "family_app",
    });
  });

  it("the public link stores no user (the request names the guardian)", () => {
    expect(guardianAttestationEvidence(ok, at, null, "public_link")?.attestedBy).toBeNull();
  });

  it("stores nothing for an attestation that would be refused", () => {
    expect(guardianAttestationEvidence(undefined, at, "usr_1", "family_invite")).toBeNull();
    expect(
      guardianAttestationEvidence({ ...ok, adult: false }, at, "usr_1", "family_invite"),
    ).toBeNull();
    expect(
      guardianAttestationEvidence({ ...ok, version: "old" }, at, "usr_1", "family_invite"),
    ).toBeNull();
  });
});

describe("refusals", () => {
  it("every refusal code is in the shared catalogue", () => {
    for (const r of Object.values(GUARDIAN_ATTESTATION_REFUSALS))
      expect((ERROR_CODES as readonly string[]).includes(r.code)).toBe(true);
  });

  it("the text names both statements", () => {
    expect(GUARDIAN_ATTESTATION_TEXT).toMatch(/18 or older/);
    expect(GUARDIAN_ATTESTATION_TEXT).toMatch(/parent or legal guardian/);
  });
});
