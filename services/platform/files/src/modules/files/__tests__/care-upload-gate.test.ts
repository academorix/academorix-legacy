/**
 * @file care-upload-gate.test.ts
 * @description Purpose: the care-files write gate's decision (ACA-3142), pure: the flag
 * `files.careFiles.requireScanner` ON refuses, OFF leaves the scanner gate as it was, and a flag
 * read that fails refuses on a self-hosted environment (fail closed) but not on Encore Cloud.
 * Boundary: plain Vitest, no Encore runtime and no database.
 * Runtime: node (services).
 * Governing contract: Linear ACA-3142; functions/care-upload-gate.function.ts.
 */
import { describe, expect, it } from "vitest";

import {
  CARE_FILES_REQUIRE_SCANNER_FLAG,
  careUploadDecision,
  isSelfHostEnv,
  type CareFlagRead,
} from "../functions/care-upload-gate.function";

const storeOn: CareFlagRead = { ok: true, on: true, source: "store" };
const storeOff: CareFlagRead = { ok: true, on: false, source: "store" };
const failed: CareFlagRead = { ok: false };
const catalogueOnly: CareFlagRead = { ok: true, on: false, source: "defaults" };

const ENCORE_CLOUD = [
  "staging",
  "prod",
  "staging-aws",
  "production-aws",
  "production-gcp",
  "pr123",
];
const SELF_HOST = ["staging-selfhost", "production-selfhost", "selfhost", "production-self-hosted"];

describe("care-files write gate (ACA-3142)", () => {
  it("names the flag", () => {
    expect(CARE_FILES_REQUIRE_SCANNER_FLAG).toBe("files.careFiles.requireScanner");
  });

  it("tells a self-hosted environment name from an Encore Cloud one", () => {
    for (const n of SELF_HOST) expect(isSelfHostEnv(n)).toBe(true);
    for (const n of ENCORE_CLOUD) expect(isSelfHostEnv(n)).toBe(false);
    expect(isSelfHostEnv("")).toBe(false);
    expect(isSelfHostEnv("myselfhosting")).toBe(false);
  });

  it("flag ON refuses every write, on any environment", () => {
    for (const encoreEnvName of [...ENCORE_CLOUD, ...SELF_HOST])
      expect(careUploadDecision({ scanner: true, flag: storeOn, encoreEnvName })).toEqual({
        open: false,
        reason: "refused_by_flag",
      });
  });

  it("flag OFF is unchanged: open with a scanner, refused without one (ACA-2192)", () => {
    for (const encoreEnvName of [...ENCORE_CLOUD, ...SELF_HOST]) {
      expect(careUploadDecision({ scanner: true, flag: storeOff, encoreEnvName })).toEqual({
        open: true,
        reason: null,
      });
      expect(careUploadDecision({ scanner: false, flag: storeOff, encoreEnvName })).toEqual({
        open: false,
        reason: "scanner_missing",
      });
    }
  });

  it("no scanner refuses whatever the flag answers", () => {
    for (const flag of [storeOn, storeOff, failed, catalogueOnly])
      expect(careUploadDecision({ scanner: false, flag, encoreEnvName: "staging" }).reason).toBe(
        "scanner_missing",
      );
  });

  it("a flag read that fails refuses on a self-hosted environment (fail closed)", () => {
    for (const encoreEnvName of SELF_HOST)
      for (const flag of [failed, catalogueOnly])
        expect(careUploadDecision({ scanner: true, flag, encoreEnvName })).toEqual({
          open: false,
          reason: "flag_unreadable_selfhost",
        });
  });

  it("a flag read that fails leaves Encore Cloud on its catalogue default (OFF): open", () => {
    for (const encoreEnvName of ENCORE_CLOUD)
      for (const flag of [failed, catalogueOnly])
        expect(careUploadDecision({ scanner: true, flag, encoreEnvName })).toEqual({
          open: true,
          reason: null,
        });
  });
});
