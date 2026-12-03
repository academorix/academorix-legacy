import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { createHash, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, assistant, config } from "~encore/clients";

import type { AuthData } from "../../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../../platform/service-kit/testing";
import { opsWorld, type OpsWorld } from "../../../../scheduling/src/__tests__/test-world";
import { fakeAi } from "../../../../../platform/ai/src/__tests__/fake-ai";
import { linkReads, linkReply } from "../../modules/ai_consent/functions/channels/link";
import {
  channelDelivery,
  consentReads,
  type ChannelDeliveryDeps,
} from "../../modules/ai_consent/functions/consent-channels";
import {
  AssistantBriefRunRow,
  AssistantBriefScheduleRow,
  AssistantChannelLinkRow,
} from "../../database/entities/entities";
import { onAccountErased } from "../../modules/data_lifecycle/listeners/member-erasure.listener";
import { getOrm } from "../../database/orm";
import type { AssistantChannel } from "../../modules/ai_consent/functions/security/channel-rules";
import {
  BRIEF_CHANNEL_UNAVAILABLE,
  BRIEF_UNAVAILABLE,
} from "../../modules/ai_consent/functions/brief/api";
import {
  BRIEF_FLAG,
  BRIEF_WORDS,
  briefStopHash,
  newBriefStopToken,
} from "../../modules/ai_consent/functions/brief/rules";
import { runBriefsAt } from "../../modules/ai_consent/functions/brief/runner";

/*
 * The morning brief (ACA-2736, HIGH), Encore test: written, run by the changed-service gate.
 *
 *   - switch off (the default): unavailable, switching on refused, a stored schedule reads nothing
 *     and calls no model;
 *   - on: the member's own schedule (time, zone, language), validated by code, and a
 *     `morning_brief` consent record (ACA-2755); a channel whose academy ceiling is off, email
 *     without the member's live email link, and WhatsApp / Telegram (no adapter yet) are refused;
 *   - the brief's consent: a no from the channel switches turns it off in the view, and the runner
 *     skips the member as `consent_missing` before identity or any model is asked;
 *   - the runner claims one row per member and local day, only once their time has come; a member
 *     identity doesn't vouch for is skipped before any read or model call and their schedule goes;
 *   - the opt-out link: the member's own brief only, in their own academy; another member's
 *     token, another academy, a malformed or replayed token answer the fixed words;
 *   - tenant isolation: another academy sees nothing, RLS fails closed without the tenant;
 *   - member erasure removes the schedule and the runs;
 *   - the split (CTO 30 Nov): email through a link made by ACA-2718's real linking flow plus the
 *     member's yes for email (and the gate passes it); WhatsApp and Telegram refused even when
 *     linked through the same flow, switched on and consented; unlinking email takes it away.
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

/**
 * A live, verified email link for `userId` (as ACA-2718's linking would leave it). Each member's
 * link carries its own sender hash: one live link per sender and channel in an academy
 * (`assistant_channel_links_sender_live_uidx`, migration 18).
 */
async function linkEmail(tenantID: string, userId: string): Promise<void> {
  await withTenant(await getOrm(), { tenantID }, async (em) => {
    em.create(AssistantChannelLinkRow, {
      id: newPublicId("aiChannelLink"),
      tenantId: tenantID,
      userId,
      channel: "email",
      senderHash: createHash("sha256").update(`brief-test-email:${userId}`).digest("hex"),
      senderHint: "•••.com",
      verifiedAt: new Date(),
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 90 * 86_400_000),
      lastUsedAt: null,
      revokedAt: null,
      revokedReason: null,
    });
    await em.flush();
  });
}

/** The member's `morning_brief` switch as the channel consents endpoint shows it. */
const briefConsent = async (who: AuthData) =>
  (await assistant.aiChannelConsents({ authData: who })).channels.find(
    (c) => c.channel === "morning_brief",
  );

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

afterEach(() => {
  llm.restore();
  vi.restoreAllMocks();
});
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
    // Switching it on is the member's own yes for the brief (a consent record, from settings).
    expect(await briefConsent(w.owner)).toMatchObject({ on: true, source: "settings" });
    expect(await briefConsent(w.headCoach)).toMatchObject({ on: false, source: null });
  });

  it("refuses a channel whose ceiling is off, email without a live link, and WhatsApp", async () => {
    await expect(set(w.owner, { channels: ["email"] })).rejects.toMatchObject({
      code: "failed_precondition",
      message: BRIEF_CHANNEL_UNAVAILABLE,
    });
    await tenantFlag(w.tenantId, "ai.channels.whatsapp", true);
    await expect(set(w.owner, { channels: ["whatsapp"] })).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await tenantFlag(w.tenantId, "ai.channels.email", true);
    // The ceiling alone is not enough: the brief never goes to an address not linked to the assistant.
    await expect(set(w.owner, { channels: ["email"] })).rejects.toMatchObject({
      code: "failed_precondition",
      message: BRIEF_CHANNEL_UNAVAILABLE,
    });
    expect((await assistant.morningBrief({ authData: w.owner })).channelOptions).toContainEqual({
      channel: "email",
      available: false,
      reason: "not_linked",
    });
    await linkEmail(w.tenantId, w.owner.userID ?? "");
    // Linked, but no yes for email yet: still not offered (5bc7384e37, the gate would drop it).
    expect((await assistant.morningBrief({ authData: w.owner })).channelOptions).toContainEqual({
      channel: "email",
      available: false,
      reason: "not_linked",
    });
    await assistant.setAiChannelConsent(
      { idempotencyKey: idem(), channel: "email", on: true },
      { authData: w.owner },
    );
    // A link of another member opens nothing for this one.
    await linkEmail(w.tenantId, w.coach.userID ?? "");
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
    // The press is a no for the brief in the consent records too.
    expect(await briefConsent(w.coach)).toMatchObject({ on: false, source: "settings" });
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

describe("morning brief: the member's consent", () => {
  it("a no from the channel switches turns it off; the runner asks nothing without a yes", async () => {
    const coach = w.coach.userID ?? "";
    await set(w.coach);
    expect((await assistant.morningBrief({ authData: w.coach })).optedIn).toBe(true);
    await assistant.setAiChannelConsent(
      { idempotencyKey: idem(), channel: "morning_brief", on: false },
      { authData: w.coach },
    );
    // The schedule stays, but without a current yes the brief is off.
    expect((await assistant.morningBrief({ authData: w.coach })).optedIn).toBe(false);
    expect((await schedules(w.tenantId)).some((r) => r.userId === coach)).toBe(true);
    const before = llm.sent().length;
    // 07:30 in Dubai on 1 December: due for the coach.
    await runBriefsAt(new Date("2026-12-01T03:30:00Z"));
    const mine = (await runs(w.tenantId)).filter(
      (r) => r.userId === coach && r.localDate === "2026-12-01",
    );
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ status: "skipped", reason: "consent_missing", stopHash: null });
    expect(llm.sent().length).toBe(before);
    // Switching it on again in the brief's own settings is a new yes.
    expect(await set(w.coach)).toMatchObject({ optedIn: true });
    expect(await briefConsent(w.coach)).toMatchObject({ on: true, source: "settings" });
  });

  it("switching it on is refused while the academy's AI switch is off", async () => {
    await ai.updateAiSettings(
      { idempotencyKey: idem(), enabled: false, provider: "anthropic", monthlyCap: null },
      { authData: w.owner },
    );
    try {
      await expect(set(w.guardian)).rejects.toMatchObject({ code: "failed_precondition" });
      expect(await briefConsent(w.guardian)).toMatchObject({ on: false });
    } finally {
      await ai.updateAiSettings(
        {
          idempotencyKey: idem(),
          acceptedNotice: AI_NOTICE_VERSION,
          enabled: true,
          provider: "anthropic",
          monthlyCap: null,
        },
        { authData: w.owner },
      );
    }
  });
});

describe("morning brief: the split (CTO 30 Nov), in-app and email only", () => {
  let x: OpsWorld;
  const FLAGS = [BRIEF_FLAG, "ai.channels.email", "ai.channels.whatsapp", "ai.channels.telegram"];
  const NO_RESIDENCY_STOP: ChannelDeliveryDeps = { residency: async () => ({ allowed: true }) };

  beforeAll(async () => {
    x = await opsWorld("aibrief3");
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
    for (const k of FLAGS) await tenantFlag(x.tenantId, k, true);
  });
  afterAll(async () => {
    for (const k of FLAGS) await tenantFlag(x.tenantId, k, null);
  });

  /** The test world's people hold no membership row: stand in for that one read (link.test.ts). */
  const members = () => vi.spyOn(consentReads, "stillMember").mockResolvedValue(true);

  /** A link made the way a person makes one: a message, the sign-in page, the code typed back. */
  async function linkThroughFlow(channel: AssistantChannel, senderId: string, who: AuthData) {
    const first = await linkReply(channel, senderId, "Hi", "en");
    expect(first.outcome).toBe("unlinked");
    const token = /#r=([A-Za-z0-9_-]{43})/.exec(first.text)?.[1] ?? "";
    expect(token).not.toBe("");
    expect(await assistant.viewChannelLinkRequest({ token }, { authData: who })).toMatchObject({
      channel,
      academyId: x.tenantId,
      available: true,
    });
    const { code } = await assistant.confirmChannelLinkRequest({ token }, { authData: who });
    expect(await linkReply(channel, senderId, code, "en")).toMatchObject({ outcome: "linked" });
  }

  const sayYes = (who: AuthData, channel: AssistantChannel) =>
    assistant.setAiChannelConsent({ idempotencyKey: idem(), channel, on: true }, { authData: who });
  const option = async (who: AuthData, channel: string) =>
    (await assistant.morningBrief({ authData: who })).channelOptions.find(
      (o) => o.channel === channel,
    );

  it("a member with a live, verified email link from the linking flow and a yes can choose email", async () => {
    members();
    const who = x.owner;
    await expect(set(who, { channels: ["email"] })).rejects.toMatchObject({
      code: "failed_precondition",
      message: BRIEF_CHANNEL_UNAVAILABLE,
    });
    await linkThroughFlow("email", `brief-${randomUUID().slice(0, 8)}@example.com`, who);
    // Linked, but no yes for email yet: not offered (the gate would drop the email).
    expect(await option(who, "email")).toEqual({
      channel: "email",
      available: false,
      reason: "not_linked",
    });
    await sayYes(who, "email");
    expect(await option(who, "email")).toEqual({ channel: "email", available: true, reason: null });
    expect(await set(who, { channels: ["email"] })).toMatchObject({
      optedIn: true,
      channels: ["email"],
    });
    // What the runner asks before the email goes: the gate passes this member's brief by email.
    // Residency has its own tests; the test academy has no region, so it is stood in for here.
    expect(
      await channelDelivery(who, "email", { brief: true, deps: NO_RESIDENCY_STOP }),
    ).toMatchObject({ allowed: true, athletes: { kept: [], withheld: 0 } });
    // Another member's link opens nothing for them.
    expect(await option(x.headCoach, "email")).toMatchObject({ available: false });
  });

  it("WhatsApp and Telegram can't be chosen, even linked through the flow, on and consented", async () => {
    members();
    const who = x.owner;
    const wa = `9715${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    vi.spyOn(linkReads, "verifiedPhone").mockResolvedValue(`+${wa}`);
    await linkThroughFlow("whatsapp", wa, who);
    await linkThroughFlow("telegram", String(Math.floor(Math.random() * 1e10)), who);
    await sayYes(who, "whatsapp");
    await sayYes(who, "telegram");
    const links = (await assistant.channelLinks({ authData: who })).links.map((l) => l.channel);
    expect(links).toEqual(expect.arrayContaining(["email", "whatsapp", "telegram"]));
    for (const c of ["whatsapp", "telegram"]) {
      expect(await option(who, c)).toEqual({ channel: c, available: false, reason: "not_linked" });
      for (const channels of [[c], ["email", c]])
        await expect(set(who, { channels })).rejects.toMatchObject({
          code: "failed_precondition",
          message: BRIEF_CHANNEL_UNAVAILABLE,
        });
    }
    // The refused presses changed nothing: the brief still goes in the app and by email only.
    expect(await assistant.morningBrief({ authData: who })).toMatchObject({
      optedIn: true,
      channels: ["email"],
    });
  });

  it("opt-out: unlinking email takes it away; switching the brief off records the no", async () => {
    members();
    const who = x.owner;
    const email = (await assistant.channelLinks({ authData: who })).links.find(
      (l) => l.channel === "email",
    );
    expect(email).toBeDefined();
    await assistant.revokeChannelLink({ id: email?.id ?? "" }, { authData: who });
    expect(await option(who, "email")).toMatchObject({ available: false, reason: "not_linked" });
    expect(
      await channelDelivery(who, "email", { brief: true, deps: NO_RESIDENCY_STOP }),
    ).toMatchObject({ allowed: false, reason: "not_linked" });
    expect(
      await assistant.setMorningBrief(
        { idempotencyKey: idem(), optedIn: false },
        { authData: who },
      ),
    ).toMatchObject({ optedIn: false, channels: [] });
    expect(await briefConsent(who)).toMatchObject({ on: false, source: "settings" });
  });
});
