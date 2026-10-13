import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { assistant, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { AssistantRequestRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Interest capture (api.ts): the denial rule, the caller's own requests only, the launch list,
 * and tenant isolation — another academy sees nothing; RLS fails closed without the tenant.
 */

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
  return { ...t, owner: as("owner"), coach: as("coach") };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;
const ask = (who: AuthData, over: Record<string, unknown> = {}) =>
  assistant.assistantInterest(
    {
      idempotencyKey: idem(),
      context: { route: "/people/athletes/ath_x", kind: "athlete", recordId: "ath_x" },
      prompt: "Summarise this athlete's attendance",
      assistant: "coach",
      notify: false,
      ...over,
    },
    { authData: who },
  );

beforeAll(async () => {
  A = await academy("asst");
  B = await academy("asstb");
});

describe("assistant interest", () => {
  it("saves an ask; the caller reads back only their own prompts, newest first", async () => {
    const r = await ask(A.owner);
    expect(r.notifying).toBe(false);
    await ask(A.owner, { prompt: "Second", notify: true });
    await ask(A.coach, { prompt: "Someone else's" });
    await ask(A.owner, { prompt: "", notify: true }); // a plain "notify me" isn't listed
    const mine = await assistant.assistantRequests({}, { authData: A.owner });
    expect(mine.requests.map((x) => x.prompt)).toEqual([
      "Second",
      "Summarise this athlete's attendance",
    ]);
    expect(mine.requests[0]).toMatchObject({ route: "/people/athletes/ath_x", kind: "athlete" });
    expect((await assistant.assistantWaitlist({ authData: A.owner })).notifying).toBe(true);
    expect((await assistant.assistantWaitlist({ authData: A.coach })).notifying).toBe(false);
  });

  it("refuses safeguarding / medical kinds, a missing route and an over-long prompt", async () => {
    for (const kind of ["safeguarding-case", "medical", "medical-profile", "injury"])
      await expect(
        ask(A.owner, { context: { route: "/health", kind, recordId: "x" } }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(ask(A.owner, { context: { route: "athletes" } })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(ask(A.owner, { prompt: "x".repeat(2001) })).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  // Ported from the retired fixture adapter's assistant tests.
  it("replays the same request for the same Idempotency-Key; limit caps the list; incident is refused too", async () => {
    const who = authAs({
      tenantID: A.tenantId,
      userID: newPublicId("user"),
      grants: [grant("owner", A.rootPath)],
    });
    const key = idem();
    const first = await ask(who, { idempotencyKey: key, prompt: "Summarise Adam" });
    const again = await ask(who, { idempotencyKey: key, prompt: "Summarise Adam" });
    expect(again.id).toBe(first.id);
    await ask(who, { prompt: "Who's missing this week?" });
    expect((await assistant.assistantRequests({}, { authData: who })).requests).toHaveLength(2);
    expect(
      (await assistant.assistantRequests({ limit: 1 }, { authData: who })).requests,
    ).toHaveLength(1);
    for (const kind of ["safeguarding", "incident"])
      await expect(
        ask(who, { context: { route: "/health/x", kind, recordId: "x" } }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("isolation", () => {
  it("another academy sees none of these requests or the launch list", async () => {
    const other = authAs({
      tenantID: B.tenantId,
      userID: A.owner.userID,
      grants: [grant("owner", B.rootPath)],
    });
    expect((await assistant.assistantRequests({}, { authData: other })).requests).toEqual([]);
    expect((await assistant.assistantWaitlist({ authData: other })).notifying).toBe(false);
  });

  it("RLS fails closed: without the tenant set, no rows", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>("SELECT count(*)::text AS n FROM assistant_requests");
    expect(rows[0]!.n).toBe("0");
    const mine = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.count(AssistantRequestRow, {}),
    );
    expect(mine).toBeGreaterThan(0);
  });
});
