import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { ai, assistant, people } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { buildTestWorld, draft, type TestWorld } from "../../../people/src/__tests__/testing";
import { MINOR_AI_OFF } from "../modules/ai_consent/functions/minors.function";
import { handleMcp, MCP_AI_OFF } from "../modules/ai_consent/functions/mcp/legacy";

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

/*
 * ACA-4051 (CTO ruling 3 Dec): the minors rule fails closed. A login holding an athlete grant with
 * no linked athlete record has an unknown age and gets the minor rules; the adult rules apply only
 * to a known age of 18 or over. Grants come from AuthData (the server), never the client.
 */
describe("the minors rule fails closed on an unknown age (ACA-4051)", () => {
  const athleteGrant = (tenantID: string, rootPath: string, userID: string): AuthData =>
    authAs({ tenantID, userID, grants: [grant("athlete", rootPath)] });

  it("an athlete grant with no linked record gets the minor rules", async () => {
    const noRecord = athleteGrant(W.tenantId, W.rootPath, newPublicId("user"));
    expect((await people.selfAthleteAge({ authData: noRecord })).age).toBeNull();
    expect(await assistant.assistantAvailability({ authData: noRecord })).toEqual({
      available: false,
      reason: "minor_athlete",
    });
    await expect(
      assistant.assistantRun(
        { idempotencyKey: idem(), capability: "athlete.progress", locale: "en" },
        { authData: noRecord },
      ),
    ).rejects.toMatchObject({ code: "permission_denied", message: MINOR_AI_OFF });
    const r = await handleMcp(noRecord, { jsonrpc: "2.0", id: 4, method: "tools/list" });
    expect(r).toMatchObject({ error: { code: MCP_AI_OFF, message: MINOR_AI_OFF } });
  });

  it("a known adult with an athlete grant gets the adult rules", async () => {
    const adultAthlete = athleteGrant(W.tenantId, W.rootPath, adult.userID);
    expect((await people.selfAthleteAge({ authData: adultAthlete })).age).toBe(30);
    expect(await assistant.assistantAvailability({ authData: adultAthlete })).toMatchObject({
      available: true,
      reason: null,
    });
  });

  it("a known minor with an athlete grant gets the minor rules", async () => {
    const teenAthlete = athleteGrant(W.tenantId, W.rootPath, teen.userID);
    expect(await assistant.assistantAvailability({ authData: teenAthlete })).toEqual({
      available: false,
      reason: "minor_athlete",
    });
  });

  it("staff and guardians (no athlete grant, no record) keep the adult rules", async () => {
    expect((await people.selfAthleteAge({ authData: W.owner })).age).toBeNull();
    expect(await assistant.assistantAvailability({ authData: W.owner })).toMatchObject({
      available: true,
      reason: null,
    });
  });

  it("isolation: an adult's record in one academy never vouches for their age in another", async () => {
    const other = await buildTestWorld("aimin2");
    const elsewhere = athleteGrant(other.tenantId, other.rootPath, adult.userID);
    // RLS hides the record held by the first academy, so the age here is unknown: minor rules.
    expect((await people.selfAthleteAge({ authData: elsewhere })).age).toBeNull();
    expect(await assistant.assistantAvailability({ authData: elsewhere })).toEqual({
      available: false,
      reason: "minor_athlete",
    });
    // The first academy still answers the known adult age for the same login.
    const home = athleteGrant(W.tenantId, W.rootPath, adult.userID);
    expect((await people.selfAthleteAge({ authData: home })).age).toBe(30);
  });
});
