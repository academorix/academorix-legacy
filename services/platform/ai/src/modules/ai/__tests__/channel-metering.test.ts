import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION, aiCreditMonth } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
import { AI_MONTHLY_BUDGET_REACHED } from "../services/budget.service";
import { CHANNEL_PRICE_VERSION } from "../functions/channel-metering-rule";
import {
  AiChannelCostRow,
  AiOutsideCallRow,
  AiUsageRow,
} from "../../../database/entities/entities";
import { ERASED_USER, onAccountErased } from "../listeners/member-erasure.listener";
import { getOrm } from "../../../database/orm";
import { athleteDataGateForFile } from "../../../__tests__/test-fixtures";

// ACA-2554 (CTO 2 Dec 2026, g2): the athlete-data gate set explicitly, never the environment's
// default: on, so the academy's own Claude API choice carries athlete data as these cases expect.
athleteDataGateForFile(true);

/*
 * Metering for every channel and outside assistant (ACA-2751), through the real engine with the
 * fake provider:
 *   - a question on a chat app or in the morning brief is metered in credits exactly as in the
 *     app, on its own channel, and meets the same member cap and platform budget check;
 *   - a channel word the engine doesn't know is refused before anything is spent;
 *   - outside-assistant calls are counted per member and app, never charged (no usage row, no
 *     credit, no platform spend);
 *   - a send's cost is recorded once per provider message id, priced by the table, in micro-US$,
 *     and shown in integer US cents;
 *   - the person sees only their own figures, the academy view is owners' / admins' (the server
 *     decides), and nothing crosses academies; an erased member's counters lose their id.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

const flag = (
  layer: "global" | "tenant",
  key: string,
  value: boolean | number | null,
  tenantId?: string,
) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer,
      ...(tenantId ? { tenantId } : {}),
      key,
      value,
      reason: "test",
    },
    { authData: operator },
  );

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const as = (role: string) =>
    authAs({
      tenantID: t.tenantId,
      userID: newPublicId("user"),
      grants: [grant(role, t.rootPath)],
    });
  const owner = as("owner");
  await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, { authData: owner });
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: owner },
  );
  await flag("tenant", "ai.credits.tokenPriced", true, t.tenantId);
  return { ...t, owner, as };
}
type Academy = Awaited<ReturnType<typeof academy>>;

const ask = (who: AuthData, channel?: string) =>
  ai.generate(
    {
      capability: "assistant.chat",
      system: "Be brief.",
      prompt: "When is training?",
      ...(channel === undefined ? {} : { channel }),
    },
    { authData: who },
  );

const usageRows = async (A: Academy, userId: string) =>
  withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.find(AiUsageRow, { userId }, { orderBy: { createdAt: "asc" } }),
  );

describe("a question on any channel is metered as in the app (ACA-2751)", () => {
  let A: Academy;
  beforeAll(async () => {
    A = await academy("acm1");
  });

  it("writes the channel on the usage row and charges the same credits", async () => {
    const coach = A.as("coach");
    const inApp = await ask(coach);
    const whatsapp = await ask(coach, "whatsapp");
    const brief = await ask(coach, "brief");
    expect(inApp).toMatchObject({ aiGenerated: true, credits: 1 });
    expect(whatsapp).toMatchObject({ aiGenerated: true, credits: 1 });
    expect(brief).toMatchObject({ aiGenerated: true, credits: 1 });
    const rows = await usageRows(A, coach.userID);
    expect(rows.map((r) => [r.channel, r.credits])).toEqual([
      ["in_app", 1],
      ["whatsapp", 1],
      ["brief", 1],
    ]);
  });

  it("refuses a channel word it doesn't know before anything is spent", async () => {
    const coach = A.as("coach");
    await expect(ask(coach, "sms")).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(ask(coach, "WhatsApp")).rejects.toMatchObject({ code: "invalid_argument" });
    expect(await usageRows(A, coach.userID)).toHaveLength(0);
  });

  it("meets the member's cap like the app does", async () => {
    const coach = A.as("coach");
    await ai.setMemberAiCap(
      { idempotencyKey: idem(), userId: coach.userID, cap: 1 },
      { authData: A.owner },
    );
    await expect(ask(coach, "telegram")).resolves.toMatchObject({ credits: 1 });
    await expect(ask(coach, "telegram")).rejects.toMatchObject({ code: "resource_exhausted" });
    await expect(ask(coach)).rejects.toMatchObject({ code: "resource_exhausted" });
  });

  it("meets the platform's monthly budget check like the app does", async () => {
    const coach = A.as("coach");
    await flag("global", "ai.budget.monthlyCapMicros", 1);
    try {
      // Any metered spend this month reaches a ceiling of one micro-dollar.
      await ask(A.as("coach")).catch(() => undefined);
      const refused = { code: "resource_exhausted", message: AI_MONTHLY_BUDGET_REACHED };
      await expect(ask(coach, "email")).rejects.toMatchObject(refused);
      await expect(ask(coach, "apple")).rejects.toMatchObject(refused);
    } finally {
      await flag("global", "ai.budget.monthlyCapMicros", null);
    }
  });

  it("shows the person their channels and the academy its channels with members", async () => {
    const coach = A.as("coach");
    await ask(coach, "whatsapp");
    await ask(coach, "whatsapp");
    const mine = await ai.myAiChannelUsage({ authData: coach });
    expect(mine.month).toBe(aiCreditMonth());
    expect(mine.byChannel).toEqual([{ channel: "whatsapp", questions: 2, credits: 2, members: 0 }]);
    const academyView = await ai.academyAiChannelUsage({ authData: A.owner });
    const whatsapp = academyView.byChannel.find((l) => l.channel === "whatsapp");
    expect(whatsapp?.members).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(academyView)).not.toContain("usr_");
  });

  it("keeps the academy view for owners / admins (the server decides)", async () => {
    await expect(ai.academyAiChannelUsage({ authData: A.as("coach") })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(ai.academyAiChannelUsage({ authData: A.as("admin") })).resolves.toBeTruthy();
  });
});

describe("outside assistants are counted, never charged", () => {
  let A: Academy;
  let B: Academy;
  beforeAll(async () => {
    A = await academy("acm2");
    B = await academy("acm3");
  });

  it("counts calls and refusals per member and app; no usage row, no credit", async () => {
    const coach = A.as("coach");
    const call = (outcome: string, clientId: string | null = "cli_claude") =>
      ai.countOutsideCall({ clientId, clientName: "Claude", outcome }, { authData: coach });
    await call("ok");
    await call("ok");
    await call("refused");
    await call("ok", null);
    await Promise.all([call("ok"), call("ok"), call("ok")]); // atomic: none lost
    await expect(call("maybe")).rejects.toMatchObject({ code: "invalid_argument" });
    const mine = await ai.myAiChannelUsage({ authData: coach });
    expect(mine.outside).toEqual({
      calls: 6,
      refused: 1,
      byClient: [
        { clientId: "cli_claude", clientName: "Claude", calls: 5, refused: 1, members: 0 },
        { clientId: "personal_token", clientName: null, calls: 1, refused: 0, members: 0 },
      ],
    });
    expect(await usageRows(A, coach.userID)).toHaveLength(0);
    expect(mine.byChannel).toEqual([]);
  });

  it("never shows one academy's counters in another", async () => {
    const coach = A.as("coach");
    await ai.countOutsideCall(
      { clientId: "cli_gpt", clientName: "ChatGPT", outcome: "ok" },
      { authData: coach },
    );
    const other = await ai.academyAiChannelUsage({ authData: B.owner });
    expect(other.outside.byClient.find((c) => c.clientId === "cli_gpt")).toBeUndefined();
    const rows = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.find(AiOutsideCallRow, {}),
    );
    expect(rows).toHaveLength(0);
  });

  it("an erased member's counters lose their id and still add up", async () => {
    const coach = A.as("coach");
    const userId = coach.userID;
    await ai.countOutsideCall(
      { clientId: "cli_x", clientName: null, outcome: "ok" },
      { authData: coach },
    );
    await onAccountErased({ version: 1, userId });
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(AiOutsideCallRow, { clientId: "cli_x" }),
    );
    expect(rows.map((r) => r.userId)).toEqual([ERASED_USER]);
    const academyView = await ai.academyAiChannelUsage({ authData: A.owner });
    expect(academyView.outside.byClient.find((c) => c.clientId === "cli_x")?.calls).toBe(1);
  });
});

describe("what sending costs the platform, per academy", () => {
  let A: Academy;
  beforeAll(async () => {
    A = await academy("acm4");
  });

  it("records a send once per provider message id, priced by the table", async () => {
    const coach = A.as("coach");
    const send = (refId: string, kind = "utility_template", channel = "whatsapp", messages = 1) =>
      ai.recordChannelCost({ channel, kind, refId, messages }, { authData: coach });
    await expect(send("wamid.1")).resolves.toEqual({
      recorded: true,
      costMicros: 15_700,
      priceVersion: CHANNEL_PRICE_VERSION,
    });
    // A redelivered status for the same message adds nothing.
    await expect(send("wamid.1")).resolves.toMatchObject({ recorded: false, costMicros: 0 });
    await send("wamid.2");
    await send("wamid.3", "session", "whatsapp", 3);
    await send("brief:run-1", "message", "email");
    await expect(send("x", "utility_template", "email")).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(send("y", "message", "sms")).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(send("z", "message", "email", 0)).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(send("has space", "message", "email")).rejects.toMatchObject({
      code: "invalid_argument",
    });

    const view = await ai.academyAiChannelUsage({ authData: A.owner });
    expect(view.messageCosts.currency).toBe("USD");
    expect(view.messageCosts.priceVersion).toBe(CHANNEL_PRICE_VERSION);
    expect(view.messageCosts.lines).toEqual([
      { channel: "whatsapp", kind: "session", messages: 3, amountMinor: 0 },
      { channel: "whatsapp", kind: "utility_template", messages: 2, amountMinor: 3 },
      { channel: "email", kind: "message", messages: 1, amountMinor: 0 },
    ]);
    // 31,400 + 100 micro-US$ → 3 cents (rounded once, half up).
    expect(view.messageCosts.totalMinor).toBe(3);
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(AiChannelCostRow, {}),
    );
    expect(rows.every((r) => Number.isInteger(r.costMicros))).toBe(true);
    expect(JSON.stringify(rows)).not.toMatch(/\+\d{6,}|@/);
  });

  it("never shows the costs to a member's own view", async () => {
    const mine = await ai.myAiChannelUsage({ authData: A.as("coach") });
    expect(Object.keys(mine)).not.toContain("messageCosts");
  });
});
