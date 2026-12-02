import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, mediaday } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import {
  gateTestOperator,
  globalModuleOverride,
  moduleOverride,
  outcomeOf,
} from "../../../../../../platform/service-kit/testing";
import { flagStoreUnreachableForTest } from "../../../../../../platform/config/src/modules/flags/services/store.service";
import {
  buildTestWorld,
  type TestWorld,
} from "../../../../../../academorix/people/src/__tests__/testing";
import { _resetModuleCache } from "../functions/authz.function";

/*
 * The media day gate goes through the shared path (ACA-2890): authz.ts asks makeModuleGate
 * (../../lib/module-gate.ts), which decides through moduleVerdict (../../lib/flag-answer.ts). So a
 * global kill switch stored OFF refuses an academy that has media day ON, a stored tenant OFF
 * refuses, an instance that never read the kill switch refuses while config is down, and a warm
 * instance follows the academy's last-known answer while config is down (never a private "a
 * failed read is off"). Real config overrides, set as a platform operator; test files run one at a
 * time, and every override is put back.
 */

const CODE = "mediaday_module_off";

let W: TestWorld;
let globalBefore: boolean | null = null;

/** The global `mediaday` override as stored now, or null. */
async function globalMediaday(): Promise<boolean | null> {
  const { overrides } = await config.listFlagOverrides(
    { layer: "global" },
    { authData: gateTestOperator },
  );
  const v = overrides.find((o) => o.key === "mediaday")?.value;
  return typeof v === "boolean" ? v : null;
}

async function setTenant(value: boolean | null) {
  await config.setFlagOverride(moduleOverride(W.tenantId, "mediaday", value), {
    authData: gateTestOperator,
  });
  _resetModuleCache();
}

async function setGlobal(value: boolean | null) {
  await config.setFlagOverride(globalModuleOverride("mediaday", value), {
    authData: gateTestOperator,
  });
  _resetModuleCache();
}

/** One gated read: the academy's portrait requests. */
const listPortraits = (who: AuthData) => outcomeOf(mediaday.listPortraits({}, { authData: who }));

beforeAll(async () => {
  W = await buildTestWorld("mdgate");
  globalBefore = await globalMediaday();
});

afterAll(async () => {
  flagStoreUnreachableForTest(false);
  await setGlobal(globalBefore);
  await setTenant(null);
});

describe("media day gate: the shared module gate (ACA-2890)", () => {
  it("lets an academy with media day on in", async () => {
    await setTenant(true);
    expect(await listPortraits(W.owner)).toBe("ok");
  });

  it("refuses an academy with media day on while the global kill switch is engaged", async () => {
    await setTenant(true);
    await setGlobal(false);
    try {
      expect(await listPortraits(W.owner)).toBe(CODE);
      expect(await listPortraits(W.admin)).toBe(CODE);
    } finally {
      await setGlobal(globalBefore);
    }
    expect(await listPortraits(W.owner)).toBe("ok");
  });

  it("refuses while the academy has a stored OFF", async () => {
    await setTenant(false);
    try {
      expect(await listPortraits(W.owner)).toBe(CODE);
    } finally {
      await setTenant(true);
    }
    expect(await listPortraits(W.owner)).toBe("ok");
  });

  it("refuses while config is down on an instance that never read the kill switch", async () => {
    await setTenant(true);
    flagStoreUnreachableForTest(true);
    try {
      expect(await listPortraits(W.owner)).toBe(CODE);
    } finally {
      flagStoreUnreachableForTest(false);
      _resetModuleCache();
    }
  });

  it("follows the academy's last-known ON while config is down (no private fail-closed)", async () => {
    await setTenant(true);
    // The owner's read is a store answer: the kill switch (clear) and the academy's ON are kept.
    expect(await listPortraits(W.owner)).toBe("ok");
    flagStoreUnreachableForTest(true);
    try {
      // Another member has no cached answer: the gate falls back to the academy's last-known ON.
      expect(await listPortraits(W.admin)).toBe("ok");
    } finally {
      flagStoreUnreachableForTest(false);
      _resetModuleCache();
    }
  });
});
