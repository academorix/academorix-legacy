import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import {
  ACADEMY_KEY_SOURCE,
  academyKeyShapeError,
  callKeyOf,
} from "../functions/academy-keys.function";
import { AiUsageRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { athleteDataGateForFile } from "../../../__tests__/test-fixtures";

// ACA-2554 (CTO 2 Dec 2026, g2): the athlete-data gate set explicitly, never the environment's
// default: on, so the academy's own Claude API choice carries athlete data as these cases expect.
athleteDataGateForFile(true);

/*
 * The academy's own AI key (AI-D11, ACA-1390), through the real engine with the fake provider:
 * write-only (no read returns it), "set on <date>", owners / admins only, test and remove; a call
 * on it is billed by its provider (no credit, no cap, no cost to the platform, `academy_key` on
 * the usage row) while every guard stays; removing it puts calls back on the credits. A made-up
 * key shape only: the fake engine answers, nothing reaches a provider (AGENTS.md rule 8).
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

const tenantFlag = (tenantId: string, key: string, value: boolean | string | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );

/** A made-up key in the Claude API shape (never a real one). */
const fakeKey = () => `sk-ant-test-${randomBytes(24).toString("hex")}`;

async function academy(tag: string, opts: { tokenPriced?: boolean } = {}) {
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
  // A cap of 0: every call on Academorix credits is refused, so a call that runs proves the key.
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: 0,
    },
    { authData: owner },
  );
  if (opts.tokenPriced) await tenantFlag(t.tenantId, "ai.credits.tokenPriced", true);
  return { ...t, owner, coach: as("coach") };
}

const setKey = (who: AuthData, key: string, provider = "anthropic") =>
  ai.setAcademyKey({ idempotencyKey: idem(), provider, key }, { authData: who });

const gen = (who: AuthData) =>
  ai.generate(
    { capability: "coach.brief", system: "Be brief.", prompt: "Summarise the week" },
    { authData: who },
  );

async function usageRow(tenantId: string, id: string) {
  return withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.findOneOrFail(AiUsageRow, { id }),
  );
}

describe("academy key shape (pure)", () => {
  it("asks for a Claude API key and never echoes the value", () => {
    expect(academyKeyShapeError("anthropic", "")).toBe("Paste your API key");
    expect(academyKeyShapeError("anthropic", "sk-ant- has spaces in it ok")).toMatch(
      /doesn't look/,
    );
    const wrong = `sk-proj-${"x".repeat(40)}`;
    const msg = academyKeyShapeError("anthropic", wrong);
    expect(msg).toBe("A Claude API key starts with sk-ant-");
    expect(msg).not.toContain(wrong);
    expect(academyKeyShapeError("anthropic", fakeKey())).toBeNull();
  });

  it("a call admitted on the academy's key never runs on the platform's", () => {
    const a = {};
    expect(callKeyOf({ a, provider: "anthropic", keySource: "platform" })).toBeUndefined();
    expect(() => callKeyOf({ a, provider: "anthropic", keySource: "academy" })).toThrow();
  });
});

describe("the academy's own AI key", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  let B: Awaited<ReturnType<typeof academy>>;
  const key = fakeKey();

  beforeAll(async () => {
    A = await academy("aikey-a");
    B = await academy("aikey-b");
  });

  it("only owners and admins store it, and a bad shape or provider is refused", async () => {
    await expect(setKey(A.coach, key)).rejects.toMatchObject({ code: "permission_denied" });
    await expect(setKey(A.owner, "not-a-key")).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(setKey(A.owner, key, "bedrock")).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("before a key, the academy's cap of 0 stops calls on Academorix credits", async () => {
    await expect(gen(A.owner)).rejects.toMatchObject({ code: "resource_exhausted" });
  });

  it("is write-only: set on a date, never returned", async () => {
    const before = Date.now();
    const v = await setKey(A.owner, key);
    const k = v.keys.find((x) => x.provider === "anthropic")!;
    expect(k.set).toBe(true);
    expect(Date.parse(k.setAt!)).toBeGreaterThanOrEqual(before - 60_000);
    expect(v.canEdit).toBe(true);
    const read = await ai.academyKey({ authData: A.owner });
    expect(JSON.stringify(read)).not.toContain(key);
    expect(JSON.stringify(v)).not.toContain(key);
  });

  it("is the academy's alone: another academy sees no key", async () => {
    const other = await ai.academyKey({ authData: B.owner });
    expect(other.keys.every((x) => !x.set)).toBe(true);
    await expect(gen(B.owner)).rejects.toMatchObject({ code: "resource_exhausted" });
  });

  it("a call on it is billed by its provider: no credit, no cap, no platform cost", async () => {
    const out = await gen(A.owner);
    expect(out.credits).toBe(0);
    const row = await usageRow(A.tenantId, out.id);
    expect(row.source).toBe(ACADEMY_KEY_SOURCE);
    expect(row.credits).toBe(0);
    expect(row.costMicros).toBe(0);
    expect(row.outcome).toBe("ok");
  });

  it("guards stay: the academy's switch off still stops it", async () => {
    await ai.updateAiSettings(
      { idempotencyKey: idem(), enabled: false, provider: "anthropic", monthlyCap: 0 },
      { authData: A.owner },
    );
    await expect(gen(A.owner)).rejects.toMatchObject({ code: "failed_precondition" });
    await ai.updateAiSettings(
      {
        idempotencyKey: idem(),
        acceptedNotice: AI_NOTICE_VERSION,
        enabled: true,
        provider: "anthropic",
        monthlyCap: 0,
      },
      { authData: A.owner },
    );
  });

  it("test makes one call on the key (the fake answers) and is owner / admin only", async () => {
    await expect(
      ai.testAcademyKey({ idempotencyKey: idem(), provider: "anthropic" }, { authData: A.coach }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const t = await ai.testAcademyKey(
      { idempotencyKey: idem(), provider: "anthropic" },
      { authData: A.owner },
    );
    expect(t.status).toBe("callable");
    const none = await ai.testAcademyKey(
      { idempotencyKey: idem(), provider: "anthropic" },
      { authData: B.owner },
    );
    expect(none.status).toBe("not_set");
  });

  it("remove puts calls back on Academorix credits", async () => {
    const v = await ai.removeAcademyKey(
      { idempotencyKey: idem(), provider: "anthropic" },
      { authData: A.owner },
    );
    expect(v.keys.every((x) => !x.set)).toBe(true);
    await expect(gen(A.owner)).rejects.toMatchObject({ code: "resource_exhausted" });
  });
});

describe("the academy's own AI key with token-priced credits", () => {
  it("takes no credit hold and charges nothing", async () => {
    const P = await academy("aikey-p", { tokenPriced: true });
    await expect(gen(P.owner)).rejects.toMatchObject({ code: "resource_exhausted" });
    await setKey(P.owner, fakeKey());
    const out = await gen(P.owner);
    expect(out.credits).toBe(0);
    const row = await usageRow(P.tenantId, out.id);
    expect(row.source).toBe(ACADEMY_KEY_SOURCE);
    expect(row.credits).toBe(0);
  });
});
