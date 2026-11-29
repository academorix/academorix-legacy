import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, settings } from "~encore/clients";

import { authAs, idem } from "../../../../../../lib/testing";
import { asOperator, provisionAcademy } from "../../../__tests__/test-fixtures";
import { EXTERNAL_PUBLISHING_OFF, MODULE_OFF_SETTING, settingModule } from "../services/write";

/*
 * Review 2026-11-12, F2 (server side): a `community.*` setting is not written while the
 * community module is off for the caller's academy, whatever a client offers. The moderation
 * contact is the exception: an owner names it before a Platform Operator switches the community
 * on (the console keeps it reachable next to the readiness card).
 */

const operator = asOperator(authAs({ tenantID: null }));

type Academy = Awaited<ReturnType<typeof provisionAcademy>>;
let A: Academy;

async function setCommunity(value: false | null) {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: A.tenantId,
      key: "community",
      value,
      reason: "settings module gate test",
    },
    { authData: operator },
  );
}

const put = (key: string, value: unknown) =>
  settings.putValue({ idempotencyKey: idem(), scope: "tenant", key, value }, { authData: A.owner });

const reset = (key: string) =>
  settings.resetValue({ idempotencyKey: idem(), scope: "tenant", key }, { authData: A.owner });

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return { code: (e as { code?: string }).code, message: (e as Error).message };
  }
};

const stored = async (key: string) =>
  (await settings.effective({ scope: "tenant" }, { authData: A.owner })).entries.find(
    (e) => e.key === key,
  )!;

beforeAll(async () => {
  A = await provisionAcademy("smg");
});

afterAll(async () => {
  await setCommunity(null);
});

describe("settingModule", () => {
  it("names the community for its keys, except the prepare-first moderation contact", () => {
    expect(settingModule("community.posting.guardians")).toBe("community");
    expect(settingModule("community.externalPublishing.buffer.token")).toBe("community");
    expect(settingModule("community.moderationContact")).toBeNull();
    expect(settingModule("security.password.minLength")).toBeNull();
    expect(settingModule("communityish.key")).toBeNull();
  });
});

describe("community settings while the community is off", () => {
  beforeAll(async () => {
    await setCommunity(false);
  });

  it("refuses a write with failed_precondition and a plain reason; nothing is stored", async () => {
    const before = await stored("community.posting.guardians");
    const f = await failure(put("community.posting.guardians", !before.value));
    expect(f?.code).toBe("failed_precondition");
    expect(f?.message).toContain(MODULE_OFF_SETTING("community"));
    expect((await stored("community.posting.guardians")).value).toBe(before.value);
  });

  it("refuses a secret (the Buffer token) and a reset the same way", async () => {
    expect(
      (await failure(put("community.externalPublishing.buffer.token", "tok_test_value")))?.code,
    ).toBe("failed_precondition");
    expect((await failure(reset("community.reportThreshold")))?.code).toBe("failed_precondition");
  });

  it("keeps the moderation contact writable: the owner prepares it before switch-on", async () => {
    const saved = await put("community.moderationContact", "safeguarding@academy.example");
    expect(saved.value).toBe("safeguarding@academy.example");
  });

  it("leaves every other module's settings alone", async () => {
    expect(await failure(put("security.password.minLength", 12))).toBeNull();
  });
});

describe("community settings while the community is on", () => {
  beforeAll(async () => {
    // No override: the environment's default (on outside staging / production).
    await setCommunity(null);
  });

  it("writes and resets them as before", async () => {
    const saved = await put("community.posting.guardians", true);
    expect(saved.value).toBe(true);
    expect(await failure(reset("community.posting.guardians"))).toBeNull();
    expect(await failure(put("community.moderationContact", "dsl@academy.example"))).toBeNull();
  });
});

/*
 * Decision CD-22 (owner review 2026-11-15): the academy's Buffer token is stored only while the
 * platform flag `community.externalPublishing.available` is on (off everywhere by default), even
 * for an academy whose community is on.
 */
describe("the Buffer token and the platform switch", () => {
  const TOKEN_KEY = "community.externalPublishing.buffer.token";
  const platform = (value: boolean | null) =>
    config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "global",
        key: "community.externalPublishing.available",
        value,
        reason: "settings external publishing test",
      },
      { authData: operator },
    );
  afterAll(async () => {
    await platform(null);
  });

  it("is refused while the platform switch is off, and saved once it is on", async () => {
    await platform(null);
    const refused = await failure(put(TOKEN_KEY, "sentinel-buffer-0a1b2c-never-printed"));
    expect(refused?.code).toBe("failed_precondition");
    expect(refused?.message).toContain(EXTERNAL_PUBLISHING_OFF);
    await platform(true);
    expect(await failure(put(TOKEN_KEY, "sentinel-buffer-0a1b2c-never-printed"))).toBeNull();
  });
});
