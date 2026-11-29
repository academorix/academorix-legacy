import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { ai, assistant, people } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, idem } from "../../../../lib/testing";
import {
  buildTestWorld,
  draft,
  type TestWorld,
} from "../../../../academy/people/src/__tests__/testing";
import { MINOR_AI_OFF } from "../modules/ai_consent/functions/minors";
import { handleMcp, MCP_AI_OFF } from "../modules/connectors/actions/mcp";

/*
 * DPIA C10: an athlete under 18 gets no Academorix AI, decided from the server's own date of
 * birth. Adults and staff are unaffected. The chat socket can't be opened with auth from
 * `encore test` (see chat.test.ts); it calls the same assertNotMinorAthlete as assistantRun.
 */

let W: TestWorld;
let teen: AuthData;
let adult: AuthData;

/** An athlete with their own login. Under 18 they need a guardian (draft's), an adult none. */
const login = async (dateOfBirth: string, first: string, minor: boolean): Promise<AuthData> => {
  const r = await people.createAthlete(
    draft(null, {
      athlete: { firstName: first, lastName: "Test", dateOfBirth, gender: "male" },
      ...(minor ? {} : { guardians: [] }),
    }) as never,
    { authData: W.frontDesk },
  );
  const userId = newPublicId("user");
  await people.linkAthleteLogin({ athleteId: r.athlete.id, userId }, { authData: W.owner });
  return authAs({ tenantID: W.tenantId, userID: userId, grants: [] });
};

beforeAll(async () => {
  W = await buildTestWorld("aimin");
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: W.owner },
  );
  const year = new Date().getUTCFullYear();
  teen = await login(`${year - 15}-01-01`, "Teen", true);
  adult = await login(`${year - 30}-01-01`, "Grown", false);
});

describe("athletes under 18 get no AI (DPIA C10)", () => {
  it("the server knows the caller's own athlete age; staff have none", async () => {
    expect((await people.selfAthleteAge({ authData: teen })).age).toBe(15);
    expect((await people.selfAthleteAge({ authData: W.owner })).age).toBeNull();
  });

  it("an athlete under 18: availability says so and every capability is refused", async () => {
    expect(await assistant.assistantAvailability({ authData: teen })).toEqual({
      available: false,
      reason: "minor_athlete",
    });
    await expect(
      assistant.assistantRun(
        { idempotencyKey: idem(), capability: "athlete.progress", locale: "en" },
        { authData: teen },
      ),
    ).rejects.toMatchObject({ code: "permission_denied", message: MINOR_AI_OFF });
  });

  it("an adult athlete and staff are unaffected", async () => {
    expect(await assistant.assistantAvailability({ authData: adult })).toMatchObject({
      available: true,
      reason: null,
    });
    expect(await assistant.assistantAvailability({ authData: W.owner })).toMatchObject({
      available: true,
      reason: null,
    });
  });
});

describe("C10 on the MCP billing tools (review tests)", () => {
  it("an athlete under 18 is refused on every method but ping; an adult is answered", async () => {
    for (const method of ["initialize", "tools/list", "tools/call"]) {
      const r = await handleMcp(teen, {
        jsonrpc: "2.0",
        id: 1,
        method,
        ...(method === "tools/call" ? { params: { name: "child_balances", arguments: {} } } : {}),
      });
      expect(r).toMatchObject({ error: { code: MCP_AI_OFF, message: MINOR_AI_OFF } });
    }
    expect(await handleMcp(teen, { jsonrpc: "2.0", id: 2, method: "ping" })).toMatchObject({
      result: {},
    });
    expect(await handleMcp(adult, { jsonrpc: "2.0", id: 3, method: "tools/list" })).toHaveProperty(
      "result",
    );
  });
});
