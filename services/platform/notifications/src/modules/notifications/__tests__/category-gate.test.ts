import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { config, notifications } from "~encore/clients";

import {
  buildTestWorld,
  type TestWorld,
} from "../../../../../../academorix/people/src/__tests__/testing";
import type { AuthData } from "../../../../../service-kit/auth-data";
import {
  gateTestOperator,
  globalModuleOverride,
  moduleOverride,
} from "../../../../../service-kit/testing";
import { flagStoreUnreachableForTest } from "../../../../../config/src/modules/flags/services/store.service";
import { gate } from "../actions/gate";

/*
 * The notification categories' module gate goes through the shared path (ACA-2890): api.ts
 * `categoryModulesOn` asks the shared gate (./gate.ts, makeModuleGate), which decides through
 * moduleVerdict (../../lib/flag-answer.ts). A category whose module is off is left out of the
 * preferences and the academy's defaults (module-categories.test.ts holds the plain OFF / ON
 * listing). Here: the global kill switch over an academy's ON hides the community category, so
 * does a stored global OFF and a stored tenant OFF, an instance that never read the kill switch
 * hides it while config is down, and a warm instance follows the academy's last-known ON while
 * config is down (never a private "a failed read is off").
 *
 * The community can't be switched ON for an academy without its readiness (config's community
 * gate), so the "kill switch over an academy's ON" case is config's own answer for it, given by a
 * spy: `on: true` (the academy's layer) with `killSwitch: "engaged"` (a stored global OFF). The
 * stored global OFF case is the real store.
 */

let W: TestWorld;
let globalBefore: boolean | null = null;

const reset = () => gate.reset();

/** The global `community` override as stored now, or null. */
async function globalCommunity(): Promise<boolean | null> {
  const { overrides } = await config.listFlagOverrides(
    { layer: "global" },
    { authData: gateTestOperator },
  );
  const v = overrides.find((o) => o.key === "community")?.value;
  return typeof v === "boolean" ? v : null;
}

async function setTenant(value: false | null) {
  await config.setFlagOverride(moduleOverride(W.tenantId, "community", value), {
    authData: gateTestOperator,
  });
  reset();
}

async function setGlobal(value: boolean | null) {
  await config.setFlagOverride(globalModuleOverride("community", value), {
    authData: gateTestOperator,
  });
  reset();
}

/** Is the community category listed in the member's own preferences? */
async function listed(who: AuthData): Promise<boolean> {
  const prefs = await notifications.notificationPreferences({ authData: who });
  return prefs.categories.some((c) => c.category === "community");
}

beforeAll(async () => {
  W = await buildTestWorld("ncgate");
  globalBefore = await globalCommunity();
});

afterAll(async () => {
  vi.restoreAllMocks();
  flagStoreUnreachableForTest(false);
  await setGlobal(globalBefore);
  await setTenant(null);
});

describe("notification categories: the shared module gate (ACA-2890)", () => {
  it("lists the community category while the module is on for the academy", async () => {
    await setTenant(null);
    expect(await listed(W.owner)).toBe(true);
  });

  it("hides it while the global kill switch is engaged over the academy's ON", async () => {
    reset();
    const spy = vi
      .spyOn(config, "moduleFlag")
      .mockResolvedValue({ on: true, source: "store", killSwitch: "engaged", academyOff: false });
    try {
      expect(await listed(W.owner)).toBe(false);
    } finally {
      spy.mockRestore();
      reset();
    }
    expect(await listed(W.owner)).toBe(true);
  });

  it("hides it while a stored global OFF engages the kill switch", async () => {
    await setGlobal(false);
    try {
      expect(await listed(W.owner)).toBe(false);
    } finally {
      await setGlobal(globalBefore);
    }
    expect(await listed(W.owner)).toBe(true);
  });

  it("hides it while the academy has a stored OFF", async () => {
    await setTenant(false);
    try {
      expect(await listed(W.owner)).toBe(false);
    } finally {
      await setTenant(null);
    }
    expect(await listed(W.owner)).toBe(true);
  });

  it("hides it while config is down on an instance that never read the kill switch", async () => {
    reset();
    flagStoreUnreachableForTest(true);
    try {
      expect(await listed(W.owner)).toBe(false);
    } finally {
      flagStoreUnreachableForTest(false);
      reset();
    }
  });

  it("follows the academy's last-known ON while config is down (no private fail-closed)", async () => {
    reset();
    // The owner's read is a store answer: the kill switch (clear) and the academy's ON are kept.
    expect(await listed(W.owner)).toBe(true);
    flagStoreUnreachableForTest(true);
    try {
      // Another member has no cached answer: the gate falls back to the academy's last-known ON.
      expect(await listed(W.admin)).toBe(true);
    } finally {
      flagStoreUnreachableForTest(false);
      reset();
    }
  });
});
