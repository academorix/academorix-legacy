/**
 * @file care-upload-gate.test.ts
 * @description Purpose: the care-files write gate's decision (ACA-3142), pure: the flag
 * `files.careFiles.requireScanner` ON refuses everywhere; on Encore Cloud OFF and an unreadable
 * flag leave the scanner gate as it was; on a self-host (the marker `ACADEMORIX_SELFHOST=1` OR an
 * environment name that is exactly `production-selfhost` or `staging-selfhost`, ACA-3973) the guard
 * holds: production refuses with the flag OFF or
 * unreadable, staging does the same unless `ACADEMORIX_ALLOW_CARE_UPLOADS_WITHOUT_SCANNER=staging`
 * (exactly) is set, and production ignores that override. Also the boot findings: an error naming
 * the flag when the guard holds and the flag is OFF or unreadable. A lookalike environment name
 * (`selfhost-dev`, `PRODUCTION-SELFHOST` …) never takes the self-host path (ACA-3973).
 * Boundary: plain Vitest, no Encore runtime and no database.
 * Runtime: node (services).
 * Governing contract: Linear ACA-3142, ACA-3973; functions/care-upload-gate.function.ts.
 */
import { isSelfhostMarker, SELFHOST_MARKER_NAME } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  CARE_FILES_REQUIRE_SCANNER_FLAG,
  CARE_UPLOADS_WITHOUT_SCANNER_ENV,
  CARE_UPLOADS_WITHOUT_SCANNER_VALUE,
  careFilesBootFindings,
  careSelfHostGuard,
  careUploadDecision,
  isSelfHostEnv,
  isSelfHosted,
  isStagingOverride,
  type CareFlagRead,
  type CareGateEnvironment,
} from "../functions/care-upload-gate.function";

const storeOn: CareFlagRead = { ok: true, on: true, source: "store" };
const storeOff: CareFlagRead = { ok: true, on: false, source: "store" };
const failed: CareFlagRead = { ok: false };
const catalogueOnly: CareFlagRead = { ok: true, on: false, source: "defaults" };
const UNREADABLE = [failed, catalogueOnly];

/** Encore Cloud environments as Encore describes them (no self-host signal). */
const ENCORE_CLOUD: CareGateEnvironment[] = [
  { name: "staging", type: "production", cloud: "aws" },
  { name: "prod", type: "production", cloud: "aws" },
  { name: "staging-aws", type: "production", cloud: "aws" },
  { name: "production-aws", type: "production", cloud: "aws" },
  { name: "production-gcp", type: "production", cloud: "gcp" },
  { name: "pr123", type: "ephemeral", cloud: "aws" },
  { name: "dev", type: "development", cloud: "aws" },
];

/**
 * Production self-hosts: RUNBOOK-PROD §1 (`production-selfhost`, type production, by its exact
 * name), and any production-named environment carrying the marker `ACADEMORIX_SELFHOST=1` (a
 * lookalike name with the marker is self-hosted by the marker, never by its name).
 */
const PROD_SELFHOST: CareGateEnvironment[] = [
  { name: "production-selfhost", type: "production", cloud: "aws" },
  { name: "production-selfhost", type: "production", cloud: "aws", selfHostMarker: "1" },
  { name: "Production-SelfHost", type: "production", cloud: "aws", selfHostMarker: "1" },
  { name: "production-self-hosted", type: "development", cloud: "aws", selfHostMarker: "1" },
  { name: "production-aws", type: "production", cloud: "aws", selfHostMarker: "1" },
  { name: "prod", type: "development", cloud: "aws", selfHostMarker: "1" },
];

/** Staging (non-production) self-hosts: the compose profile (`staging-selfhost`, development). */
const STAGING_SELFHOST: CareGateEnvironment[] = [
  { name: "staging-selfhost", type: "development", cloud: "aws", selfHostMarker: "1" },
  { name: "staging-selfhost", type: "development", cloud: "aws" },
  { name: "staging-selfhost", type: "production", cloud: "aws" },
  { name: "selfhost-demo", type: "development", cloud: "local", selfHostMarker: "1" },
  { name: "staging-aws", type: "production", cloud: "aws", selfHostMarker: "1" },
];

/**
 * Lookalike environment names (ACA-3973): the same refusals as the residency tests
 * (`isSelfhostEnvName`, data-regions-interim.test.ts). None is a self-hosted name.
 */
const LOOKALIKES: readonly string[] = [
  "selfhost-dev",
  "my-selfhost",
  "production-selfhost-x",
  "PRODUCTION-SELFHOST",
  "Production-Selfhost",
  "Production-SelfHost",
  "STAGING-SELFHOST",
  "staging-selfhost-2",
  "my-staging-selfhost",
  " production-selfhost",
  "production-selfhost ",
  "production-self-host",
  "production-self-hosted",
  "staging-self-host",
  "prod-selfhost",
  "Prod-Self-Host",
  "prodselfhost2",
  "selfhost",
  "self-host",
  "selfhost-demo",
  "",
];

/** Every lookalike as Encore could describe it, with no marker: production and development types. */
const LOOKALIKE_ENVS: CareGateEnvironment[] = LOOKALIKES.flatMap((name) => [
  { name, type: "production", cloud: "aws" },
  { name, type: "development", cloud: "local" },
]);

const withOverride = (env: CareGateEnvironment, v = "staging"): CareGateEnvironment => ({
  ...env,
  allowWithoutScanner: v,
});

const decide = (
  env: CareGateEnvironment,
  flag: CareFlagRead,
  scanner = true,
  activeRegion: string | null | undefined = "eu-south-1",
) => careUploadDecision({ scanner, flag, env, activeRegion });

describe("care-files write gate (ACA-3142)", () => {
  it("names the flag and the two variables", () => {
    expect(CARE_FILES_REQUIRE_SCANNER_FLAG).toBe("files.careFiles.requireScanner");
    expect(SELFHOST_MARKER_NAME).toBe("ACADEMORIX_SELFHOST");
    expect(CARE_UPLOADS_WITHOUT_SCANNER_ENV).toBe("ACADEMORIX_ALLOW_CARE_UPLOADS_WITHOUT_SCANNER");
    expect(CARE_UPLOADS_WITHOUT_SCANNER_VALUE).toBe("staging");
  });

  it("tells a self-hosted environment name from an Encore Cloud one: the two exact names only", () => {
    for (const n of ["staging-selfhost", "production-selfhost"])
      expect(isSelfHostEnv(n)).toBe(true);
    for (const e of ENCORE_CLOUD) expect(isSelfHostEnv(e.name)).toBe(false);
    expect(isSelfHostEnv("")).toBe(false);
    expect(isSelfHostEnv(undefined)).toBe(false);
    expect(isSelfHostEnv(null)).toBe(false);
  });

  it("refuses every lookalike name (ACA-3973: no pattern, no case folding, no trimming)", () => {
    for (const n of LOOKALIKES) {
      expect(isSelfHostEnv(n), JSON.stringify(n)).toBe(false);
      expect(isSelfHosted({ encoreEnvName: n }), JSON.stringify(n)).toBe(false);
      expect(isSelfHosted({ encoreEnvName: n, selfHostMarker: "0" }), JSON.stringify(n)).toBe(
        false,
      );
      expect(isSelfHosted({ encoreEnvName: n, selfHostMarker: "true" }), JSON.stringify(n)).toBe(
        false,
      );
    }
  });

  it("reads the self-host marker: ACADEMORIX_SELFHOST=1 exactly (the shared helper, no trimming)", () => {
    expect(isSelfhostMarker("1")).toBe(true);
    for (const v of [undefined, "", "0", "true", "yes", "11", " 1 ", "1 ", " 1"])
      expect(isSelfhostMarker(v)).toBe(false);
    expect(isSelfHosted({ encoreEnvName: "production-aws", selfHostMarker: " 1 " })).toBe(false);
    expect(isSelfHosted({ encoreEnvName: "production-aws", selfHostMarker: "1" })).toBe(true);
    expect(isSelfHosted({ encoreEnvName: "production-selfhost" })).toBe(true);
    expect(isSelfHosted({ encoreEnvName: "staging-selfhost" })).toBe(true);
    expect(isSelfHosted({ encoreEnvName: "selfhost-dev", selfHostMarker: "1" })).toBe(true);
    expect(isSelfHosted({ encoreEnvName: "production-aws", selfHostMarker: "0" })).toBe(false);
  });

  it("reads the staging override: exactly `staging`", () => {
    expect(isStagingOverride("staging")).toBe(true);
    for (const v of [undefined, "", " staging", "staging ", "Staging", "1", "true", "production"])
      expect(isStagingOverride(v)).toBe(false);
  });

  it("decides production the way the services do (isProduction)", () => {
    for (const env of PROD_SELFHOST) expect(careSelfHostGuard(env).production).toBe(true);
    for (const env of STAGING_SELFHOST) expect(careSelfHostGuard(env).production).toBe(false);
    for (const env of ENCORE_CLOUD)
      expect(careSelfHostGuard(env)).toEqual({
        posture: "encore_cloud",
        production: false,
        overrideIgnored: false,
      });
  });

  it("flag ON refuses every write, on any environment", () => {
    for (const env of [...ENCORE_CLOUD, ...PROD_SELFHOST, ...STAGING_SELFHOST])
      for (const e of [env, withOverride(env)])
        expect(decide(e, storeOn)).toEqual({ open: false, reason: "refused_by_flag" });
  });

  it("no scanner refuses whatever the flag answers, everywhere", () => {
    for (const env of [...ENCORE_CLOUD, ...PROD_SELFHOST, ...STAGING_SELFHOST])
      for (const flag of [storeOn, storeOff, ...UNREADABLE])
        expect(decide(env, flag, false)).toEqual({ open: false, reason: "scanner_missing" });
  });

  describe("Encore Cloud: unchanged", () => {
    it("flag OFF is open with a scanner", () => {
      for (const env of ENCORE_CLOUD)
        expect(decide(env, storeOff)).toEqual({ open: true, reason: null });
    });

    it("an unreadable flag is open (catalogue default OFF; the scanner gate fails closed)", () => {
      for (const env of ENCORE_CLOUD)
        for (const flag of UNREADABLE)
          expect(decide(env, flag)).toEqual({ open: true, reason: null });
    });

    it("the staging override variable changes nothing there", () => {
      for (const env of ENCORE_CLOUD)
        expect(decide(withOverride(env), storeOff)).toEqual({ open: true, reason: null });
    });
  });

  describe("production self-host: scanner-required whatever the flag says", () => {
    it("flag OFF refuses, the reason names the guard", () => {
      for (const env of PROD_SELFHOST)
        expect(decide(env, storeOff)).toEqual({
          open: false,
          reason: "selfhost_requires_scanner",
        });
    });

    it("an unreadable flag refuses", () => {
      for (const env of PROD_SELFHOST)
        for (const flag of UNREADABLE)
          expect(decide(env, flag)).toEqual({ open: false, reason: "flag_unreadable_selfhost" });
    });

    it("ignores the staging override (any value)", () => {
      for (const env of PROD_SELFHOST)
        for (const v of ["staging", "1", "yes"]) {
          const e = withOverride(env, v);
          expect(careSelfHostGuard(e)).toEqual({
            posture: "selfhost_enforced",
            production: true,
            overrideIgnored: true,
          });
          expect(decide(e, storeOff)).toEqual({ open: false, reason: "selfhost_requires_scanner" });
          expect(decide(e, failed)).toEqual({ open: false, reason: "flag_unreadable_selfhost" });
        }
    });
  });

  describe("staging self-host", () => {
    it("without the override behaves like production: OFF and unreadable refuse", () => {
      for (const env of STAGING_SELFHOST)
        for (const e of [env, withOverride(env, ""), withOverride(env, "Staging")]) {
          expect(careSelfHostGuard(e).posture).toBe("selfhost_enforced");
          expect(decide(e, storeOff)).toEqual({ open: false, reason: "selfhost_requires_scanner" });
          for (const flag of UNREADABLE)
            expect(decide(e, flag)).toEqual({ open: false, reason: "flag_unreadable_selfhost" });
        }
    });

    it("with the exact override follows the flag: OFF open, ON refused, unreadable refused", () => {
      for (const env of STAGING_SELFHOST) {
        const e = withOverride(env);
        expect(careSelfHostGuard(e).posture).toBe("selfhost_staging_override");
        expect(decide(e, storeOff)).toEqual({ open: true, reason: null });
        expect(decide(e, storeOn)).toEqual({ open: false, reason: "refused_by_flag" });
        for (const flag of UNREADABLE)
          expect(decide(e, flag)).toEqual({ open: false, reason: "flag_unreadable_selfhost" });
      }
    });
  });

  describe("lookalike environment names never take the self-host path (ACA-3973)", () => {
    it("the guard reads them as Encore Cloud, whatever the override variable says", () => {
      for (const env of LOOKALIKE_ENVS)
        for (const e of [env, withOverride(env), withOverride(env, "1"), withOverride(env, "")])
          expect(careSelfHostGuard(e), JSON.stringify(e)).toEqual({
            posture: "encore_cloud",
            production: false,
            overrideIgnored: false,
          });
    });

    it("a special-category care file is decided by the Encore Cloud rules, never the self-host ones", () => {
      const SELFHOST_REASONS = ["flag_unreadable_selfhost", "selfhost_requires_scanner"];
      for (const env of LOOKALIKE_ENVS)
        for (const e of [env, withOverride(env)]) {
          // The scanner and the flag still refuse exactly as they do on Encore Cloud.
          for (const flag of [storeOn, storeOff, ...UNREADABLE])
            expect(decide(e, flag, false)).toEqual({ open: false, reason: "scanner_missing" });
          expect(decide(e, storeOn)).toEqual({ open: false, reason: "refused_by_flag" });
          expect(decide(e, storeOff)).toEqual({ open: true, reason: null });
          for (const flag of UNREADABLE)
            expect(decide(e, flag)).toEqual({ open: true, reason: null });
          // And no answer ever carries a self-host reason.
          for (const flag of [storeOn, storeOff, ...UNREADABLE]) {
            const d = decide(e, flag);
            expect(SELFHOST_REASONS).not.toContain(d.reason);
          }
        }
    });

    it("no self-host boot finding for a lookalike name", () => {
      for (const env of LOOKALIKE_ENVS)
        for (const flag of [storeOn, storeOff, ...UNREADABLE])
          expect(careFilesBootFindings(withOverride(env), flag)).toEqual([]);
    });

    it("the marker, not the name, makes a lookalike self-hosted", () => {
      for (const name of LOOKALIKES) {
        const e: CareGateEnvironment = {
          name,
          type: "production",
          cloud: "aws",
          selfHostMarker: "1",
        };
        expect(careSelfHostGuard(e).posture, JSON.stringify(name)).toBe("selfhost_enforced");
        expect(decide(e, storeOff)).toEqual({ open: false, reason: "selfhost_requires_scanner" });
      }
    });
  });

  describe("boot findings", () => {
    const codes = (env: CareGateEnvironment, flag: CareFlagRead) =>
      careFilesBootFindings(env, flag).map((f) => [f.level, f.code]);

    it("Encore Cloud: none, whatever the flag", () => {
      for (const env of ENCORE_CLOUD)
        for (const flag of [storeOn, storeOff, ...UNREADABLE])
          expect(careFilesBootFindings(withOverride(env), flag)).toEqual([]);
    });

    it("production self-host + flag OFF: an error that names the flag", () => {
      for (const env of PROD_SELFHOST) {
        const f = careFilesBootFindings(env, storeOff);
        expect(f.map((x) => [x.level, x.code])).toEqual([
          ["error", "files_care_selfhost_flag_off"],
        ]);
        expect(f[0]!.message).toContain("files.careFiles.requireScanner");
        expect(f[0]!.message).toContain("production self-host");
      }
    });

    it("production self-host + flag unreadable: an error that names the flag", () => {
      for (const env of PROD_SELFHOST)
        for (const flag of UNREADABLE) {
          const f = careFilesBootFindings(env, flag);
          expect(f.map((x) => [x.level, x.code])).toEqual([
            ["error", "files_care_selfhost_flag_unreadable"],
          ]);
          expect(f[0]!.message).toContain("files.careFiles.requireScanner");
        }
    });

    it("production self-host + flag ON: info only; an override set there is a warning", () => {
      expect(codes(PROD_SELFHOST[0]!, storeOn)).toEqual([["info", "files_care_selfhost_refusing"]]);
      expect(codes(withOverride(PROD_SELFHOST[0]!), storeOff)).toEqual([
        ["warn", "files_care_selfhost_override_ignored"],
        ["error", "files_care_selfhost_flag_off"],
      ]);
    });

    it("staging self-host without the override: the same error as production", () => {
      for (const env of STAGING_SELFHOST) {
        expect(codes(env, storeOff)).toEqual([["error", "files_care_selfhost_flag_off"]]);
        expect(codes(env, failed)).toEqual([["error", "files_care_selfhost_flag_unreadable"]]);
        expect(careFilesBootFindings(env, storeOff)[0]!.message).toContain("staging self-host");
      }
    });

    it("staging self-host with the override: a warning, and an error only when unreadable", () => {
      for (const env of STAGING_SELFHOST) {
        const e = withOverride(env);
        expect(codes(e, storeOff)).toEqual([["warn", "files_care_selfhost_staging_override"]]);
        expect(codes(e, storeOn)).toEqual([["warn", "files_care_selfhost_staging_override"]]);
        expect(codes(e, failed)).toEqual([
          ["warn", "files_care_selfhost_staging_override"],
          ["error", "files_care_selfhost_flag_unreadable"],
        ]);
      }
    });
  });
});

// ACA-3982: a cell with no active region (a self-host whose ACADEMORIX_SELFHOST_REGION is unset or
// unknown) stores nothing: refused `region_unknown` before the flag is even considered, everywhere, and
// an absent region refuses too (fail closed). With no scanner the scanner refusal still comes first.
describe("care-files writes refuse an unknown region (ACA-3982)", () => {
  it.each([null, undefined, ""])(
    "activeRegion %j refuses region_unknown whatever the flag",
    (r) => {
      for (const env of [...ENCORE_CLOUD, ...PROD_SELFHOST, ...STAGING_SELFHOST])
        for (const flag of [storeOn, storeOff, failed, catalogueOnly]) {
          // careUploadDecision itself, so an absent region stays absent (no helper default)
          const input = r === undefined ? {} : { activeRegion: r };
          expect(
            careUploadDecision({ scanner: true, flag, env: withOverride(env), ...input }),
          ).toEqual({
            open: false,
            reason: "region_unknown",
          });
          expect(careUploadDecision({ scanner: false, flag, env, ...input })).toEqual({
            open: false,
            reason: "scanner_missing",
          });
        }
    },
  );

  it("a known active region leaves the gate as it was", () => {
    for (const r of ["eu-south-1", "eu-north-1", "me-central-1"]) {
      for (const env of ENCORE_CLOUD)
        expect(decide(env, storeOff, true, r)).toEqual({ open: true, reason: null });
      for (const env of PROD_SELFHOST)
        expect(decide(env, storeOff, true, r)).toEqual({
          open: false,
          reason: "selfhost_requires_scanner",
        });
    }
  });
});
