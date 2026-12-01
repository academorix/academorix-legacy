import { beforeAll, describe, expect, it } from "vitest";
import { settings } from "~encore/clients";

import { idem } from "#lib/testing";
import { provisionAcademy } from "../../../../../../../platform/settings/src/__tests__/test-fixtures";
import { DEFAULT_DIGEST_SCHEDULE, scheduleFor } from "../actions/weekly-digest.action";
import {
  DIGEST_SETTING_KEYS,
  DIGEST_SETTINGS_PREFIX,
} from "../functions/weekly-digest-settings.function";

/*
 * The weekly digest's schedule comes from the academy's REAL settings: saved through the Settings
 * Service, read back through `scheduleFor` (the module prefix `notifications.`, keys picked out).
 * With the former two-segment prefix every read failed and the default came back, so the saved
 * Monday 07:30 below proves the read succeeds. Needs the Encore runtime (`encore test`).
 */

let saved: Awaited<ReturnType<typeof provisionAcademy>>;
let untouched: Awaited<ReturnType<typeof provisionAcademy>>;

beforeAll(async () => {
  saved = await provisionAcademy("wds");
  untouched = await provisionAcademy("wdu");
  for (const [key, value] of [
    [DIGEST_SETTING_KEYS.day, "mon"],
    [DIGEST_SETTING_KEYS.at, "07:30"],
    [DIGEST_SETTING_KEYS.assessEveryDays, 14],
  ] as const)
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key, value },
      { authData: saved.owner },
    );
});

describe("the weekly digest's schedule", () => {
  it("is the academy's saved day, hour and assessment interval", async () => {
    expect(await scheduleFor(saved.tenantId)).toEqual({
      day: "mon",
      at: "07:30",
      assessEveryDays: 14,
    });
  });

  it("is the declared default for an academy that saved none", async () => {
    expect(await scheduleFor(untouched.tenantId)).toEqual(DEFAULT_DIGEST_SCHEDULE);
  });

  it("reads with a prefix the settings service accepts, and the former one is refused", async () => {
    const { entries } = await settings.tenantValuesInternal({
      tenantId: saved.tenantId,
      prefix: DIGEST_SETTINGS_PREFIX,
    });
    expect(entries.find((e) => e.key === DIGEST_SETTING_KEYS.day)?.value).toBe("mon");
    await expect(
      settings.tenantValuesInternal({
        tenantId: saved.tenantId,
        prefix: "notifications.weeklyDigest.",
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
