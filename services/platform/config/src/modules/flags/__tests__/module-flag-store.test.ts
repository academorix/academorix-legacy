/**
 * config's moduleFlag against Postgres (Encore suite): the module answer through a store outage,
 * the kill switch it carries, and `academyOff`, the academy's own stored OFF that alone sends
 * messaging's automatic reply (ACA-2889 follow-up).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import {
  configAcademy,
  idem,
  operatorAuth,
  type ConfigAcademy,
} from "../../../__tests__/test-world";
import { flagStoreUnreachableForTest } from "../services/store.service";

/*
 * Module switches survive a config-store outage (owner review 2026-11-15, S1). With the store
 * unreadable only the catalogue default is known, and defaults are mostly "on": the module answer
 * must then be "off", or an academy an operator switched the community off for would get it back.
 *
 * The modules with a server gate that reads this answer, and so fail closed here:
 *   - `community`: every exposed endpoint (`services/community/community/src/modules/access/services/gate.service.ts`), and the settings
 *     write for `community.*` keys (`services/platform/settings/src/modules/settings/services/write.service.ts`, MODULE_SETTING_PREFIXES);
 *   - the notification categories a module owns (`NOTIFICATION_CATEGORY_MODULES`: community only).
 * Every other module is a client-side switch (nav, mobile entries); the server's own protection
 * for those is permissions and each owner's checks, not this flag.
 */

describe("moduleFlag with the flag store unreadable", () => {
  let A: ConfigAcademy;
  const op = operatorAuth();

  beforeAll(async () => {
    A = await configAcademy("modstore");
  });
  afterEach(() => flagStoreUnreachableForTest(false));

  it("store readable: the answer follows the catalogue default and the academy's override", async () => {
    const before = await config.moduleFlag({ key: "messages" }, { authData: A.owner });
    expect(before).toEqual({ on: true, source: "store", killSwitch: "clear", academyOff: false });
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        key: "messages",
        value: false,
        tenantId: A.tenantId,
        reason: "module store test",
      },
      { authData: op },
    );
    expect(await config.moduleFlag({ key: "messages" }, { authData: A.owner })).toEqual({
      on: false,
      source: "store",
      killSwitch: "clear",
      academyOff: true,
    });
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        key: "messages",
        value: null,
        tenantId: A.tenantId,
        reason: "module store test",
      },
      { authData: op },
    );
  });

  it("store unreadable: a default of on is not trusted, so a module an override turned off stays off", async () => {
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        key: "messages",
        value: false,
        tenantId: A.tenantId,
        reason: "module store test",
      },
      { authData: op },
    );
    flagStoreUnreachableForTest(true);
    try {
      // The override is unreadable, and the catalogue default for messages is on: still off.
      expect(await config.moduleFlag({ key: "messages" }, { authData: A.owner })).toEqual({
        on: false,
        source: "defaults",
        killSwitch: "unknown",
        academyOff: false,
      });
      expect(await config.moduleFlag({ key: "community" }, { authData: A.owner })).toEqual({
        on: false,
        source: "defaults",
        killSwitch: "unknown",
        academyOff: false,
      });
    } finally {
      flagStoreUnreachableForTest(false);
      await config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "tenant",
          key: "messages",
          value: null,
          tenantId: A.tenantId,
          reason: "module store test",
        },
        { authData: op },
      );
    }
  });
});

/*
 * The kill switch (CTO ruling 30 Nov, 22d round 4 fix): moduleFlag answers the module's global
 * layer as stored with the flag, so the shared server gate can refuse every academy while a
 * global OFF is stored, and fail closed while it can't be read (services/platform/service-kit/flag-answer.ts).
 * Config's own layering of `on` is unchanged: an academy's ON still reads on over a global OFF.
 */
describe("moduleFlag answers the module's kill switch", () => {
  let A: ConfigAcademy;
  const op = operatorAuth();
  let stored: boolean | null = null;

  const setGlobal = (value: boolean | null) =>
    config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "global",
        key: "messages",
        value,
        reason: "kill switch test",
      },
      { authData: op },
    );
  const setTenant = (value: boolean | null) =>
    config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        key: "messages",
        value,
        tenantId: A.tenantId,
        reason: "kill switch test",
      },
      { authData: op },
    );

  beforeAll(async () => {
    A = await configAcademy("modkill");
    const { overrides } = await config.listFlagOverrides({ layer: "global" }, { authData: op });
    const v = overrides.find((o) => o.key === "messages")?.value;
    stored = typeof v === "boolean" ? v : null;
  });
  afterEach(() => flagStoreUnreachableForTest(false));
  afterAll(async () => {
    await setGlobal(stored);
    await setTenant(null);
  });

  it("a stored global OFF is engaged, for every academy, whatever the academy's own value", async () => {
    await setGlobal(false);
    expect(await config.moduleFlag({ key: "messages" }, { authData: A.owner })).toEqual({
      on: false,
      source: "store",
      killSwitch: "engaged",
      academyOff: false,
    });
    await setTenant(true);
    expect(await config.moduleFlag({ key: "messages" }, { authData: A.owner })).toEqual({
      on: true,
      source: "store",
      killSwitch: "engaged",
      academyOff: false,
    });
    // Another module is not touched by messages' switch.
    expect((await config.moduleFlag({ key: "community" }, { authData: A.owner })).killSwitch).toBe(
      "clear",
    );
  });

  it("a global ON, or no global row, is clear", async () => {
    await setTenant(null);
    await setGlobal(true);
    expect((await config.moduleFlag({ key: "messages" }, { authData: A.owner })).killSwitch).toBe(
      "clear",
    );
    await setGlobal(null);
    expect((await config.moduleFlag({ key: "messages" }, { authData: A.owner })).killSwitch).toBe(
      "clear",
    );
  });

  it("the store unreadable: unknown, never clear", async () => {
    await setGlobal(false);
    flagStoreUnreachableForTest(true);
    expect((await config.moduleFlag({ key: "messages" }, { authData: A.owner })).killSwitch).toBe(
      "unknown",
    );
  });
});

/*
 * `academyOff` (ACA-2889 follow-up): true only while the store was read and the academy layer
 * holds a stored OFF for the module. The shared gate's reason "academy_off" comes from it, and
 * messaging sends its automatic reply for that reason alone: never for the kill switch, an outage
 * or a module that is off only by default (a module flag takes no member's override at all).
 */
describe("moduleFlag says when the academy itself stores an OFF", () => {
  let A: ConfigAcademy;
  let B: ConfigAcademy;
  const op = operatorAuth();
  let stored: boolean | null = null;

  const set = (layer: "global" | "tenant", value: boolean | null, who?: ConfigAcademy) =>
    config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer,
        key: "messages",
        value,
        ...(layer === "tenant" && who ? { tenantId: who.tenantId } : {}),
        reason: "academy off test",
      },
      { authData: op },
    );

  beforeAll(async () => {
    A = await configAcademy("modoffa");
    B = await configAcademy("modoffb");
    const { overrides } = await config.listFlagOverrides({ layer: "global" }, { authData: op });
    const v = overrides.find((o) => o.key === "messages")?.value;
    stored = typeof v === "boolean" ? v : null;
    await set("global", null);
  });
  afterEach(() => flagStoreUnreachableForTest(false));
  afterAll(async () => {
    await set("global", stored);
    await set("tenant", null, A);
  });

  it("an academy's stored OFF: academyOff, for that academy only", async () => {
    await set("tenant", false, A);
    expect(await config.moduleFlag({ key: "messages" }, { authData: A.owner })).toMatchObject({
      on: false,
      source: "store",
      killSwitch: "clear",
      academyOff: true,
    });
    // Tenant isolation: B holds no OFF of its own.
    expect(await config.moduleFlag({ key: "messages" }, { authData: B.owner })).toMatchObject({
      on: true,
      academyOff: false,
    });
    await set("tenant", null, A);
    expect((await config.moduleFlag({ key: "messages" }, { authData: A.owner })).academyOff).toBe(
      false,
    );
  });

  it("an academy's stored ON, or no academy row: never academyOff", async () => {
    await set("tenant", true, A);
    expect((await config.moduleFlag({ key: "messages" }, { authData: A.owner })).academyOff).toBe(
      false,
    );
    await set("tenant", null, A);
  });

  it("the kill switch alone is not the academy's OFF", async () => {
    await set("global", false);
    expect(await config.moduleFlag({ key: "messages" }, { authData: A.owner })).toMatchObject({
      on: false,
      killSwitch: "engaged",
      academyOff: false,
    });
    await set("global", null);
  });

  it("the store unreadable: never academyOff, a stored OFF included", async () => {
    await set("tenant", false, A);
    flagStoreUnreachableForTest(true);
    try {
      expect(await config.moduleFlag({ key: "messages" }, { authData: A.owner })).toEqual({
        on: false,
        source: "defaults",
        killSwitch: "unknown",
        academyOff: false,
      });
    } finally {
      flagStoreUnreachableForTest(false);
      await set("tenant", null, A);
    }
  });
});
