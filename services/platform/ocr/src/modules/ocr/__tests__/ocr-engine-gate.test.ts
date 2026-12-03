import { describe, expect, it } from "vitest";

import {
  NOT_CONFIGURED,
  OCR_OFF_ON_SELFHOST,
  ocrNotConfiguredReason,
  TEXTRACT_REGION,
  TEXTRACT_SELFHOST_REGIONS,
  textractEngineAllowed,
  textractOfferedIn,
  textractRegionFor,
  type OcrSelfhostRegion,
} from "../functions/ocr-engine-gate.function";

/*
 * ACA-3137 x7: document scanning stays OFF on a self-host with a clear status, in every region,
 * unless the configured self-host region offers Textract AND the flag is on (and the engine has its
 * credentials, which the self-host boundary does not give it today).
 */

const keys = {
  accessKeyId: "sentinel-ocr-key-0a1b-never-printed",
  secretAccessKey: "sentinel-ocr-secret-0c2d-never-printed",
};
const ALL: OcrSelfhostRegion[] = ["me-central-1", "me-south-1", "eu-south-1", "eu-west-3"];
const NOT_OFFERED: OcrSelfhostRegion[] = ["me-central-1", "me-south-1", "eu-south-1"];

describe("textractEngineAllowed", () => {
  it("is false on a self-host whose region does not offer Textract, even with flag and secrets", () => {
    for (const region of [...NOT_OFFERED, null])
      expect(textractEngineAllowed({ allowed: true, selfHosted: true, region, ...keys })).toBe(
        false,
      );
  });

  it("on a self-host in a Textract region still needs the flag AND both secrets", () => {
    const region = "eu-west-3";
    expect(textractEngineAllowed({ allowed: false, selfHosted: true, region, ...keys })).toBe(
      false,
    );
    expect(
      textractEngineAllowed({
        allowed: true,
        selfHosted: true,
        region,
        accessKeyId: "",
        secretAccessKey: "",
      }),
    ).toBe(false);
    expect(textractEngineAllowed({ allowed: true, selfHosted: true, region, ...keys })).toBe(true);
  });

  it("elsewhere needs the flag AND both secrets (empty = off, not a crash)", () => {
    expect(textractEngineAllowed({ allowed: true, selfHosted: false, ...keys })).toBe(true);
    expect(textractEngineAllowed({ allowed: false, selfHosted: false, ...keys })).toBe(false);
    expect(
      textractEngineAllowed({
        allowed: true,
        selfHosted: false,
        accessKeyId: "",
        secretAccessKey: "",
      }),
    ).toBe(false);
  });
});

describe("Textract regions", () => {
  it("records which self-host regions offer Textract (eu-west-3 only, checked 3 Dec 2026)", () => {
    expect([...TEXTRACT_SELFHOST_REGIONS]).toEqual(["eu-west-3"]);
    for (const r of ALL) expect(textractOfferedIn(r)).toBe(r === "eu-west-3");
    expect(textractOfferedIn(null)).toBe(false);
  });

  it("calls the configured self-host region on a self-host, eu-west-1 elsewhere", () => {
    expect(TEXTRACT_REGION).toBe("eu-west-1");
    expect(textractRegionFor(true, "eu-west-3")).toBe("eu-west-3");
    expect(textractRegionFor(false, null)).toBe(TEXTRACT_REGION);
  });
});

describe("ocrNotConfiguredReason", () => {
  it("names the self-host reason, region by region, names only", () => {
    for (const region of NOT_OFFERED) {
      const r = ocrNotConfiguredReason(true, { region, allowed: true });
      expect(r.startsWith(OCR_OFF_ON_SELFHOST)).toBe(true);
      expect(r).toContain(`not offered in the configured self-host region (${region})`);
    }
    expect(ocrNotConfiguredReason(true, { region: null })).toMatch(
      /no active self-host region \(ACADEMORIX_SELFHOST_REGION unset, unknown or not agreeing with AWS_REGION\)/,
    );
    expect(ocrNotConfiguredReason(true, { region: "eu-west-3", allowed: false })).toMatch(
      /documents\.ocr\.textract is off/,
    );
    expect(ocrNotConfiguredReason(true, { region: "eu-west-3", allowed: true })).toMatch(
      /no IAM user key/,
    );
  });

  it("gives the secrets hint off a self-host, and never a value", () => {
    expect(ocrNotConfiguredReason(false)).toBe(NOT_CONFIGURED);
    for (const region of [...ALL, null])
      for (const selfHosted of [true, false])
        expect(ocrNotConfiguredReason(selfHosted, { region, allowed: true })).not.toContain(
          keys.accessKeyId,
        );
  });
});
