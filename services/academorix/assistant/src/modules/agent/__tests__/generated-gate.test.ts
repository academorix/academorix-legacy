import type { AiConnectorAreaScope } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, settings } from "~encore/clients";

import { careWorld, type CareWorld } from "../../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../../../platform/service-kit/testing";
import { GENERATED_TOOLS } from "../../assistant/generated/tool-table";
import { GENERATED_TOOLS_ON_KEY } from "../../sidekick/functions/settings.function";
import {
  GENERATED_TOOLS_FLAG,
  runGeneratedRead,
  type GeneratedInvoke,
} from "../functions/generated";
import { generatedGateFor, generatedToolsFor } from "../functions/generated-gate";

/*
 * ACA-2721 under `encore test`: the generated tools' gate as the session reads it. Threat TI
 * (tenant isolation: the academy is the session's, an academy's own switches never reach another),
 * the refusal paths (flag off, academy off, permission missing, scope missing or grant revoked) and
 * the kill switch R-6 (flag off = nothing offered, nothing else read).
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

let A: CareWorld;
let B: CareWorld;

const flag = (w: CareWorld, value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: w.tenantId,
      key: GENERATED_TOOLS_FLAG,
      value,
      reason: "test",
    },
    { authData: operator },
  );

/** The academy's own list, set by its owner through the settings service (settings.tenant.edit). */
const switchOn = (w: CareWorld, names: readonly string[], who: AuthData = w.owner) =>
  settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: GENERATED_TOOLS_ON_KEY, value: [...names] },
    { authData: who },
  );

function caller(a: AuthData): AuthData & { tenantID: string } {
  if (!a.tenantID) throw new Error("a tenant caller is needed");
  return { ...a, tenantID: a.tenantID };
}

const ALL = GENERATED_TOOLS.map((t) => t.name);
const names = async (who: AuthData, scopes: ReadonlySet<AiConnectorAreaScope> | null = null) =>
  (await generatedToolsFor(caller(who), scopes)).map((t) => t.name);

beforeAll(async () => {
  A = await careWorld("gta");
  B = await careWorld("gtb");
});

afterAll(async () => {
  for (const w of [A, B]) {
    await flag(w, null);
    await switchOn(w, []);
  }
});

describe("ai.tools.generated off (the default everywhere, the kill switch)", () => {
  it("offers nothing, even with every tool listed by the academy", async () => {
    await switchOn(A, ALL);
    expect(await names(A.owner)).toEqual([]);
    const gate = await generatedGateFor(caller(A.owner), null);
    expect(gate.flagOn).toBe(false);
    expect(gate.academyOn.size).toBe(0);
  });
});

describe("ai.tools.generated on: still off per academy until its owner lists a tool", () => {
  beforeAll(async () => {
    await flag(A, true);
    await flag(B, true);
    await switchOn(A, []);
    await switchOn(B, []);
  });

  it("an academy that listed nothing offers nothing", async () => {
    expect(await names(A.owner)).toEqual([]);
    expect(await names(B.owner)).toEqual([]);
  });

  it("only the tools the academy listed are offered, and only in that academy (tenant isolation)", async () => {
    await switchOn(A, ALL);
    const inA = await names(A.owner);
    expect(inA.length).toBeGreaterThan(0);
    for (const n of inA) expect(ALL).toContain(n);
    // B's flag is on too, but B listed nothing: A's list never reaches B.
    expect(await names(B.owner)).toEqual([]);
    const gateB = await generatedGateFor(caller(B.owner), null);
    expect(gateB.academyOn.size).toBe(0);
  });

  it("a member is offered only the tools their own permissions allow", async () => {
    const owner = new Set(await names(A.owner));
    const guardian = await names(A.guardian);
    for (const n of guardian) expect(owner.has(n), n).toBe(true);
    expect(guardian.length).toBeLessThan(owner.size);
  });

  it("through a connector: a grant with no scopes (revoked, or none given) is offered nothing", async () => {
    expect(await names(A.owner, new Set<AiConnectorAreaScope>())).toEqual([]);
  });

  it("a coach can't change the academy's list; a malformed list is refused", async () => {
    await expect(switchOn(A, ["attendance_todays_sessions"], A.coach)).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(switchOn(A, ["Not A Tool"])).rejects.toBeTruthy();
  });

  it("the academy switching a tool off stops it at the next call, not only at the next list", async () => {
    await switchOn(A, ALL);
    const read = GENERATED_TOOLS.find((t) => t.kind === "read");
    if (!read) throw new Error("the table has no read tool");
    let calls = 0;
    const invoke: GeneratedInvoke = async () => {
      calls++;
      return {};
    };
    await switchOn(A, []);
    const gate = await generatedGateFor(caller(A.owner), null);
    const r = await runGeneratedRead(GENERATED_TOOLS, read.name, {}, gate, invoke);
    expect(r).toMatchObject({ refused: "academy_off" });
    expect(calls).toBe(0);
  });
});
