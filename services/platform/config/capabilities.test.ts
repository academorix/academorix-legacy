import { beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import { configAcademy, idem, operatorAuth, type ConfigAcademy } from "./test-world";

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
