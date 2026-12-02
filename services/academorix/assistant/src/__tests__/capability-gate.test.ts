import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assistant, config, wearables } from "~encore/clients";

import { buildTestWorld, type TestWorld } from "../../../people/src/__tests__/testing";
import { gate as wearablesGate } from "../../../wearables/src/modules/wearables/functions/gate.function";
import type { AuthData } from "../../../../platform/service-kit/auth-data";
import {
  gateTestOperator,
  globalModuleOverride,
  idem,
  moduleOverride,
  outcomeOf,
} from "../../../../platform/service-kit/testing";
import { flagStoreUnreachableForTest } from "../../../../platform/config/src/modules/flags/services/store.service";
import { resetGateCache } from "../modules/ai_consent/functions/gate";

/*
 * The assistant's module-bound capability goes through the shared path (ACA-2890): run.ts asks the
 * assistant's shared gate (./gate.ts, makeModuleGate) whether `athlete.wearables` exists for the
 * caller, and the wearables facts source behind it (coaching/wearables/assistant-facts.ts) asks
 * wearables' shared gate; both decide through moduleVerdict (../../lib/flag-answer.ts). So a
 * global kill switch stored OFF refuses an academy that has wearables ON (the capability is
 * unknown, the facts source answers `wearables_module_off`), a stored tenant OFF refuses, an
 * instance that never read the kill switch refuses while config is down, and a warm instance
 * follows the academy's last-known ON while config is down (never a private "a failed read is
 * off"). Real config overrides, set as a platform operator; test files run one at a time, and
 * every override is put back.
 */

const UNKNOWN = "assistant_unknown_capability";
const FACTS_OFF = "wearables_module_off";

let W: TestWorld;
let globalBefore: boolean | null = null;

const reset = () => {
  resetGateCache();
  wearablesGate.reset();
};

/** The global `wearables` override as stored now, or null. */
async function globalWearables(): Promise<boolean | null> {
  const { overrides } = await config.listFlagOverrides(
    { layer: "global" },
    { authData: gateTestOperator },
  );
  const v = overrides.find((o) => o.key === "wearables")?.value;
  return typeof v === "boolean" ? v : null;
}

async function setTenant(value: boolean | null) {
  await config.setFlagOverride(moduleOverride(W.tenantId, "wearables", value), {
    authData: gateTestOperator,
  });
  reset();
}

async function setGlobal(value: boolean | null) {
  await config.setFlagOverride(globalModuleOverride("wearables", value), {
    authData: gateTestOperator,
  });
  reset();
}

/** The `athlete.wearables` card for an athlete: its refusal code, or "ok". */
const card = (who: AuthData) =>
  outcomeOf(
    assistant.assistantRun(
      {
        idempotencyKey: idem(),
        capability: "athlete.wearables",
        subjectId: newPublicId("athlete"),
        locale: "en",
      },
      { authData: who },
    ),
  );

/** The wearables facts source the card reads: its refusal code, or "ok". */
const facts = (who: AuthData) =>
  outcomeOf(
    wearables.wearableAssistantFacts({ athleteId: newPublicId("athlete") }, { authData: who }),
  );

/** Whether each gate let the module through: whatever refuses next, it is not the module. */
async function passed(who: AuthData): Promise<{ card: boolean; facts: boolean }> {
  const c = await card(who);
  const f = await facts(who);
  return { card: c !== UNKNOWN && c !== "assistant_not_permitted", facts: f !== FACTS_OFF };
}

const OPEN = { card: true, facts: true };
const CLOSED = { card: false, facts: false };

beforeAll(async () => {
  W = await buildTestWorld("asgate");
  globalBefore = await globalWearables();
});

afterAll(async () => {
  flagStoreUnreachableForTest(false);
  await setGlobal(globalBefore);
  await setTenant(null);
});

describe("assistant capability gate: the shared module gate (ACA-2890)", () => {
  it("lets the wearables card and its facts source past the gate while wearables is on", async () => {
    await setTenant(true);
    expect(await passed(W.owner)).toEqual(OPEN);
  });

  it("refuses both while the global kill switch is engaged over the academy's ON", async () => {
    await setTenant(true);
    await setGlobal(false);
    try {
      expect(await passed(W.owner)).toEqual(CLOSED);
    } finally {
      await setGlobal(globalBefore);
    }
    expect(await passed(W.owner)).toEqual(OPEN);
  });

  it("refuses both while the academy has a stored OFF", async () => {
    await setTenant(false);
    try {
      expect(await passed(W.owner)).toEqual(CLOSED);
    } finally {
      await setTenant(true);
    }
    expect(await passed(W.owner)).toEqual(OPEN);
  });

  it("refuses both while config is down on an instance that never read the kill switch", async () => {
    await setTenant(true);
    flagStoreUnreachableForTest(true);
    try {
      expect(await passed(W.owner)).toEqual(CLOSED);
    } finally {
      flagStoreUnreachableForTest(false);
      reset();
    }
  });

  it("follows the academy's last-known ON while config is down (no private fail-closed)", async () => {
    await setTenant(true);
    // The owner's reads are store answers: the kill switch (clear) and the academy's ON are kept.
    expect(await passed(W.owner)).toEqual(OPEN);
    flagStoreUnreachableForTest(true);
    try {
      // Another member has no cached answer: both gates fall back to the academy's last-known ON.
      expect(await passed(W.admin)).toEqual(OPEN);
    } finally {
      flagStoreUnreachableForTest(false);
      reset();
    }
  });
});
