import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { gateTestOperator, moduleOverride } from "../../../../../../lib/testing";
import { gate } from "../functions/gate";

/*
 * Live Boards' module gate (ACA-2583): the `/studio/sync/:boardId` handshake asks this gate for
 * `studio` before it opens the board (stream.ts; studio's gate test checks the call is first). The
 * answer is the academy's own: off while an operator has the module off for it, on while on.
 */

/** Switches `studio` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "studio", value), {
    authData: gateTestOperator,
  });
  gate.reset();
}

describe("studio-sync gate", () => {
  let w: OpsWorld;

  beforeAll(async () => {
    w = await opsWorld("syncgate");
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("is off while the academy has studio off", async () => {
    await setModule(w.tenantId, false);
    expect(await gate.moduleOnForAcademy("studio", w.tenantId)).toBe(false);
  });

  it("is on while the academy has studio on", async () => {
    await setModule(w.tenantId, true);
    expect(await gate.moduleOnForAcademy("studio", w.tenantId)).toBe(true);
  });
});
