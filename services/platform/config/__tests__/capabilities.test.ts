import { beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import { configAcademy, idem, operatorAuth, type ConfigAcademy } from "../test-world";

/*
 * `capabilityFlags` (the batch read the assistant's availability answer uses): the caller's own
 * academy and user layering, boolean capabilities only. The AI phase 4 / Match Day / stories /
 * video flags start off; an academy override turns on that one key for that academy only.
 */

const KEYS = [
  "ai.preferences",
  "ai.hints",
  "ai.uiTools",
  "match.eventLog",
  "stories.auto",
  "video.analysis",
];

describe("capabilityFlags", () => {
  let A: ConfigAcademy;
  let B: ConfigAcademy;
  const op = operatorAuth();

  beforeAll(async () => {
    A = await configAcademy("capa");
    B = await configAcademy("capb");
  });

  it("answers every requested key off by default (flag-off path)", async () => {
    const { on } = await config.capabilityFlags({ keys: KEYS }, { authData: A.owner });
    expect(on).toEqual(Object.fromEntries(KEYS.map((k) => [k, false])));
  });

  it("an academy override turns on only that key, only for that academy", async () => {
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        key: "match.eventLog",
        value: true,
        tenantId: A.tenantId,
        reason: "test",
      },
      { authData: op },
    );
    const a = (await config.capabilityFlags({ keys: KEYS }, { authData: A.parent })).on;
    expect(Object.entries(a).filter(([, v]) => v)).toEqual([["match.eventLog", true]]);
    const b = (await config.capabilityFlags({ keys: KEYS }, { authData: B.owner })).on;
    expect(Object.values(b).every((v) => v === false)).toBe(true);
  });

  it("refuses a key that is not a boolean capability", async () => {
    await expect(
      config.capabilityFlags({ keys: ["video.analysis.runner"] }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      config.capabilityFlags({ keys: ["schedule"] }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("platformCapabilityText (a platform-wide text switch, no caller)", () => {
  it("answers the catalogue default for a global-only string flag, with the store as its source", async () => {
    expect(await config.platformCapabilityText({ key: "video.storage.provider" })).toEqual({
      value: "fake",
      source: "store",
    });
  });

  it("refuses a boolean flag, an academy-overridable string flag and an unknown key", async () => {
    for (const key of ["video.privacy.assessmentSigned", "ai.capabilities.off", "nope", "schedule"])
      await expect(config.platformCapabilityText({ key })).rejects.toMatchObject({
        code: "invalid_argument",
      });
  });
});

describe("capabilityNumber (an academy's contracted AI allowance)", () => {
  let A: ConfigAcademy;
  let B: ConfigAcademy;
  const op = operatorAuth();

  beforeAll(async () => {
    A = await configAcademy("capna");
    B = await configAcademy("capnb");
  });

  it("answers 0 by default and the operator's figure for that academy only", async () => {
    const key = "ai.video.contractAllowance";
    expect(await config.capabilityNumber({ key }, { authData: A.owner })).toEqual({ value: 0 });
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        key,
        value: 40,
        tenantId: A.tenantId,
        reason: "test",
      },
      { authData: op },
    );
    expect(await config.capabilityNumber({ key }, { authData: A.owner })).toEqual({ value: 40 });
    expect(await config.capabilityNumber({ key }, { authData: B.owner })).toEqual({ value: 0 });
  });

  it("refuses a key that is not a number capability", async () => {
    await expect(
      config.capabilityNumber({ key: "ai.video.allowance" }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      config.capabilityNumber({ key: "schedule" }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
