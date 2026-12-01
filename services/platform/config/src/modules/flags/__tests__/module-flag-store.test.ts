import { afterEach, beforeAll, describe, expect, it } from "vitest";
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
 *   - `community`: every exposed endpoint (`services/academorix/comms/community/src/modules/access/services/gate.service.ts`), and the settings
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
    expect(before).toEqual({ on: true, source: "store" });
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
      });
      expect(await config.moduleFlag({ key: "community" }, { authData: A.owner })).toEqual({
        on: false,
        source: "defaults",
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
