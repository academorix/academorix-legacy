import { withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ai, assistant, config } from "~encore/clients";

import type { AuthData } from "../../../lib/auth-data";
import { authAs, idem } from "../../../lib/testing";
import { opsWorld, type OpsWorld } from "../../../academy/scheduling/test-world";
import { fakeAi } from "../../../platform/ai/fake-ai";
import { AssistantBriefRunRow, AssistantBriefScheduleRow } from "../entities";
import { onAccountErased } from "../member-erasure";
import { getOrm } from "../orm";
import { BRIEF_CHANNEL_UNAVAILABLE, BRIEF_UNAVAILABLE } from "./api";
import { BRIEF_FLAG, BRIEF_WORDS, briefStopHash, newBriefStopToken } from "./rules";
import { runBriefsAt } from "./runner";

/*
 * The morning brief (ACA-2736, HIGH), Encore test: written, run by the changed-service gate.
 *
 *   - switch off (the default): unavailable, switching on refused, a stored schedule reads nothing
 *     and calls no model;
 *   - on: the member's own schedule (time, zone, language), validated by code; a channel whose
 *     academy ceiling is off, and WhatsApp / Telegram without the member's link, are refused;
 *   - the runner claims one row per member and local day, only once their time has come; a member
 *     identity doesn't vouch for is skipped before any read or model call and their schedule goes;
 *   - the opt-out link: the member's own brief only, in their own academy; another member's
 *     token, another academy, a malformed or replayed token answer the fixed words;
 *   - tenant isolation: another academy sees nothing, RLS fails closed without the tenant;
 *   - member erasure removes the schedule and the runs.
 */

let w: OpsWorld;
let other: OpsWorld;
const llm = fakeAi();
const DUBAI = "Asia/Dubai";
// 07:30 in Dubai on 30 November 2026.
const at = new Date("2026-11-30T03:30:00Z");

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const tenantFlag = (tenantId: string, key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );
const set = (who: AuthData, over: Record<string, unknown> = {}) =>
  assistant.setMorningBrief(
    {
      idempotencyKey: idem(),
      optedIn: true,
      time: "07:30",
      timeZone: DUBAI,
      channels: [],
      locale: "en",
      ...over,
    },
    { authData: who },
  );
const schedules = async (tenantID: string) =>
  withTenant(await getOrm(), { tenantID }, (em) => em.find(AssistantBriefScheduleRow, {}));
const runs = async (tenantID: string) =>
  withTenant(await getOrm(), { tenantID }, (em) => em.find(AssistantBriefRunRow, {}));

/** A run row carrying the hash of a token sent to `userId` (as the runner stores it). */
async function sentBrief(tenantID: string, userId: string, localDate: string): Promise<string> {
  const token = newBriefStopToken();
  await withTenant(await getOrm(), { tenantID }, async (em) => {
    em.create(AssistantBriefRunRow, {
      id: randomUUID(),
      tenantId: tenantID,
      userId,
      localDate,
      status: "sent",
      reason: null,
      channels: ["in_app"],
      draftId: null,
      callId: null,
      stopHash: briefStopHash(token),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await em.flush();
  });
  return token;
}

const stop = (who: AuthData, t: string, locale = "en") =>
  assistant.stopMorningBrief({ t, locale }, { authData: who });

beforeAll(async () => {
  w = await opsWorld("aibrief");
  other = await opsWorld("aibrief2");
  for (const x of [w, other])
    await ai.updateAiSettings(
      {
        idempotencyKey: idem(),
        acceptedNotice: AI_NOTICE_VERSION,
        enabled: true,
        provider: "anthropic",
        monthlyCap: null,
      },
      { authData: x.owner },
    );
});

afterEach(() => llm.restore());
afterAll(async () => {
  for (const x of [w, other]) {
    await tenantFlag(x.tenantId, BRIEF_FLAG, null);
    await tenantFlag(x.tenantId, "ai.channels.email", null);
    await tenantFlag(x.tenantId, "ai.channels.whatsapp", null);
  }
});

describe("morning brief: switch off (the default)", () => {
  it("is unavailable, switching on is refused, and a stored schedule reads nothing", async () => {
    const view = await assistant.morningBrief({ authData: w.owner });
    expect(view).toMatchObject({ available: false, optedIn: false, time: null, channels: [] });
    await expect(set(w.owner)).rejects.toMatchObject({
      code: "failed_precondition",
      message: BRIEF_UNAVAILABLE,
    });
    // Switching off is always allowed (the member's own data), even with the flag off.
    expect(
      await assistant.setMorningBrief(
        { idempotencyKey: idem(), optedIn: false },
        { authData: w.owner },
      ),
    ).toMatchObject({ optedIn: false });
    // A schedule left from before the flag went off: nothing is read, no model is called.
    await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
      em.create(AssistantBriefScheduleRow, {
        id: randomUUID(),
        tenantId: w.tenantId,
        userId: w.owner.userID ?? "",
        localMinutes: 450,
        timeZone: DUBAI,
        channels: [],
        locale: "en",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await em.flush();
    });
    const before = llm.sent().length;
    const r = await runBriefsAt(at);
    expect(r.academies).toBe(0);
    expect(llm.sent().length).toBe(before);
    expect(await runs(w.tenantId)).toHaveLength(0);
    await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.nativeDelete(AssistantBriefScheduleRow, {}),
    );
  });
});

describe("morning brief: switched on", () => {
  it("is the member's own schedule, validated by code", async () => {
    await tenantFlag(w.tenantId, BRIEF_FLAG, true);
    const view = await assistant.morningBrief({ authData: w.owner });
    expect(view.available).toBe(true);
    expect(view.channelOptions).toEqual([
      { channel: "email", available: false, reason: "flag_off" },
      { channel: "whatsapp", available: false, reason: "flag_off" },
      { channel: "telegram", available: false, reason: "flag_off" },
    ]);
    await expect(set(w.owner, { time: "07:10" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(set(w.owner, { timeZone: "Nowhere/Land" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(set(w.owner, { channels: ["apple"] })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    expect(await set(w.owner, { locale: "ar" })).toMatchObject({
      available: true,
      optedIn: true,
      time: "07:30",
      timeZone: DUBAI,
      channels: [],
      locale: "ar",
    });
    // Another member doesn't see it as theirs.
    expect((await assistant.morningBrief({ authData: w.headCoach })).optedIn).toBe(false);
  });

  it("refuses a channel whose ceiling is off, and WhatsApp without the member's link", async () => {
    await expect(set(w.owner, { channels: ["email"] })).rejects.toMatchObject({
      code: "failed_precondition",
      message: BRIEF_CHANNEL_UNAVAILABLE,
    });
    await tenantFlag(w.tenantId, "ai.channels.whatsapp", true);
    await expect(set(w.owner, { channels: ["whatsapp"] })).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await tenantFlag(w.tenantId, "ai.channels.email", true);
    expect(await set(w.owner, { channels: ["email"] })).toMatchObject({ channels: ["email"] });
    const view = await assistant.morningBrief({ authData: w.owner });
    expect(view.channelOptions).toContainEqual({ channel: "email", available: true, reason: null });
    expect(view.channelOptions).toContainEqual({
      channel: "whatsapp",
      available: false,
      reason: "not_linked",
    });
  });

  it("runs once a day after the member's time; a member identity doesn't vouch for is skipped and dropped", async () => {
    const before = llm.sent().length;
    // 07:15 in Dubai: not yet due, nothing claimed.
    const early = await runBriefsAt(new Date("2026-11-30T03:15:00Z"));
    expect(early).toMatchObject({ sent: 0, skipped: 0, failed: 0 });
    expect(await runs(w.tenantId)).toHaveLength(0);
    const due = await runBriefsAt(at);
    expect(due.sent).toBe(0);
    expect(due.skipped).toBeGreaterThanOrEqual(1);
    expect(llm.sent().length).toBe(before); // no read, no model call
    const rows = await runs(w.tenantId);
    expect(rows.every((r) => r.status === "skipped" && r.reason === "not_member")).toBe(true);
    expect(rows.every((r) => r.localDate === "2026-11-30" && r.stopHash === null)).toBe(true);
    // The test world's synthetic owner has no membership: their schedule went with the skip.
    expect(await schedules(w.tenantId)).toHaveLength(0);
    const again = await runBriefsAt(new Date("2026-11-30T04:30:00Z"));
    expect(again).toMatchObject({ sent: 0, skipped: 0, failed: 0 });
  });
});

describe("morning brief: the opt-out link", () => {
  it("stops the member's own brief, once; the same words for anything else", async () => {
    await set(w.coach);
    const token = await sentBrief(w.tenantId, w.coach.userID ?? "", "2026-11-30");
    // Another member of the same academy can't stop it.
    expect(await stop(w.guardian, token)).toEqual({
      outcome: "closed",
      message: BRIEF_WORDS.en.closed,
    });
    // The same user id seen from another academy finds nothing (tenant from the session).
    const elsewhere = authAs({
      tenantID: other.tenantId,
      userID: w.coach.userID ?? "",
      grants: other.coach.grants,
    });
    expect((await stop(elsewhere, token)).outcome).toBe("closed");
    expect((await assistant.morningBrief({ authData: w.coach })).optedIn).toBe(true);
    // Malformed: the fixed words, nothing read.
    expect((await stop(w.coach, "bs.nope")).outcome).toBe("closed");
    // The member's own press: stopped, in their language; a replay finds it already off.
    expect(await stop(w.coach, token, "ru")).toEqual({
      outcome: "stopped",
      message: BRIEF_WORDS.ru.stopped,
    });
    expect((await assistant.morningBrief({ authData: w.coach })).optedIn).toBe(false);
    expect(await stop(w.coach, token)).toEqual({
      outcome: "already",
      message: BRIEF_WORDS.en.already,
    });
  });
});

describe("morning brief: tenant isolation and erasure", () => {
  it("another academy sees none of it; RLS fails closed without the tenant", async () => {
    await set(w.headCoach);
    await tenantFlag(other.tenantId, BRIEF_FLAG, true);
    expect((await assistant.morningBrief({ authData: other.headCoach })).optedIn).toBe(false);
    expect(await schedules(other.tenantId)).toHaveLength(0);
    const orm = await getOrm();
    for (const table of ["assistant_brief_schedules", "assistant_brief_runs"]) {
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM ${table}`);
      expect(rows[0]?.n).toBe("0");
    }
    expect((await schedules(w.tenantId)).length).toBeGreaterThan(0);
  });

  it("member erasure removes the member's schedule and runs", async () => {
    const user = w.headCoach.userID ?? "";
    await sentBrief(w.tenantId, user, "2026-11-29");
    await onAccountErased({ version: 1, userId: user });
    expect((await schedules(w.tenantId)).filter((s) => s.userId === user)).toHaveLength(0);
    expect((await runs(w.tenantId)).filter((r) => r.userId === user)).toHaveLength(0);
  });
});
