/**
 * @file care-upload-gate.test.ts
 * @description Purpose: the care-files write gate's decision (ACA-3142), pure: the flag
 * `files.careFiles.requireScanner` ON refuses, OFF leaves the scanner gate as it was, and a flag
 * read that fails refuses on a self-hosted environment (fail closed) but not on Encore Cloud. Self-host
 * is the marker `ACADEMORIX_SELFHOST=1` OR an environment name containing `selfhost`.
 * Boundary: plain Vitest, no Encore runtime and no database.
 * Runtime: node (services).
 * Governing contract: Linear ACA-3142; functions/care-upload-gate.function.ts.
 */
import { describe, expect, it } from "vitest";

import {
  CARE_FILES_REQUIRE_SCANNER_FLAG,
  careUploadDecision,
  isSelfHostEnv,
  isSelfHostMarker,
  isSelfHosted,
  SELFHOST_MARKER_ENV,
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
const SELF_HOST = [
  "staging-selfhost",
  "production-selfhost",
  "selfhost",
  "production-self-hosted",
  "Production-SelfHost",
  "prodselfhost2",
];

describe("care-files write gate (ACA-3142)", () => {
  it("names the flag", () => {
    expect(CARE_FILES_REQUIRE_SCANNER_FLAG).toBe("files.careFiles.requireScanner");
  });

  it("tells a self-hosted environment name from an Encore Cloud one", () => {
    for (const n of SELF_HOST) expect(isSelfHostEnv(n)).toBe(true);
    for (const n of ENCORE_CLOUD) expect(isSelfHostEnv(n)).toBe(false);
    expect(isSelfHostEnv("")).toBe(false);
  });

  it("reads the self-host marker: ACADEMORIX_SELFHOST=1 only", () => {
    expect(SELFHOST_MARKER_ENV).toBe("ACADEMORIX_SELFHOST");
    expect(isSelfHostMarker("1")).toBe(true);
    expect(isSelfHostMarker(" 1 ")).toBe(true);
    for (const v of [undefined, "", "0", "true", "yes", "11"])
      expect(isSelfHostMarker(v)).toBe(false);
  });

  it("is self-hosted on the marker OR the environment name", () => {
    expect(isSelfHosted({ encoreEnvName: "production-aws", selfHostMarker: "1" })).toBe(true);
    expect(isSelfHosted({ encoreEnvName: "production-selfhost" })).toBe(true);
    expect(isSelfHosted({ encoreEnvName: "production-selfhost", selfHostMarker: "1" })).toBe(true);
    expect(isSelfHosted({ encoreEnvName: "production-aws" })).toBe(false);
    expect(isSelfHosted({ encoreEnvName: "production-aws", selfHostMarker: "0" })).toBe(false);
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

  it("the marker ACADEMORIX_SELFHOST=1 refuses an unreadable flag on any environment name", () => {
    for (const encoreEnvName of [...ENCORE_CLOUD, ""])
      for (const flag of [failed, catalogueOnly])
        expect(
          careUploadDecision({ scanner: true, flag, encoreEnvName, selfHostMarker: "1" }),
        ).toEqual({ open: false, reason: "flag_unreadable_selfhost" });
  });

  it("the marker changes nothing while the store answers", () => {
    for (const encoreEnvName of ENCORE_CLOUD) {
      expect(
        careUploadDecision({ scanner: true, flag: storeOff, encoreEnvName, selfHostMarker: "1" }),
      ).toEqual({ open: true, reason: null });
      expect(
        careUploadDecision({ scanner: true, flag: storeOn, encoreEnvName, selfHostMarker: "1" }),
      ).toEqual({ open: false, reason: "refused_by_flag" });
    }
  });

  it("an unset or other marker value leaves Encore Cloud open on an unreadable flag", () => {
    for (const selfHostMarker of [undefined, "", "0", "true"])
      expect(
        careUploadDecision({
          scanner: true,
          flag: failed,
          encoreEnvName: "production-aws",
          selfHostMarker,
        }),
      ).toEqual({ open: true, reason: null });
  });
});
