import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { randomUUID } from "node:crypto";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import {
  AiCreditAlertRow,
  AiMemberCapRow,
  AiSettingsRow,
  AiUsageRow,
} from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { athleteDataGateForFile } from "./test-fixtures";

// ACA-2554 (CTO 2 Dec 2026, g2): the athlete-data gate set explicitly, never the environment's
// default: on, so the academy's own Claude API choice carries athlete data as these cases expect.
athleteDataGateForFile(true);

/*
 * Tenant isolation for ai's tenant-owned tables (ai_settings, ai_usage, ai_usage_monthly and the
 * credits ledger's ai_member_caps, ai_credit_alerts, ai_credit_holds — ADR 0038): academy B reads
 * none of A's settings, metering, member caps or alerts, B's writes never touch A's rows, and
 * every table is RLS fail-closed. The member-cap route takes a user id: B setting a cap for A's
 * member writes B's own row and never A's.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const tokenPriced = (tenantId: string, value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: "ai.credits.tokenPriced",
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
  return { ...t, owner: as("owner"), coach: as("coach") };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

const set = (who: AuthData, enabled: boolean, monthlyCap: number | null) =>
  ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled,
      provider: "anthropic",
      monthlyCap,
    },
    { authData: who },
  );

/**
 * A former `ai_settings` row (read only since the switch moved to the Settings Service, which
 * PUT /ai/settings now writes): seeded directly, as rows written before the move.
 */
const legacyRow = async (tenantID: string) =>
  withTenant(await getOrm(), { tenantID }, (em) =>
    em.execute(
      `INSERT INTO ai_settings (id, tenant_id, enabled, provider, updated_by, updated_at)
       VALUES (gen_random_uuid(), NULLIF(current_setting('app.tenant_id', true), '')::uuid,
               false, 'anthropic', gen_random_uuid(), now())`,
    ),
  );

beforeAll(async () => {
  A = await academy("aiisoa");
  B = await academy("aiisob");
  await legacyRow(A.tenantId);
  await legacyRow(B.tenantId);
  await set(A.owner, true, null);
  await ai.generate(
    { capability: "coach.brief", system: "Be brief.", prompt: "Summarise the week" },
    { authData: A.coach },
  );
  // A's credits ledger: a member cap and a sent alert.
  await tokenPriced(A.tenantId, true);
  await tokenPriced(B.tenantId, true);
  await ai.setMemberAiCap(
    { idempotencyKey: idem(), userId: A.coach.userID, cap: 40 },
    { authData: A.owner },
  );
  await withTenant(await getOrm(), A.owner, (em) =>
    em.execute(
      `INSERT INTO ai_credit_alerts (id, tenant_id, month, threshold, sent_at)
       VALUES (?, ?, to_char(now(), 'YYYY-MM'), 80, now())`,
      [randomUUID(), fromPublicId("tenant", A.tenantId)],
    ),
  );
});

describe("ai isolation", () => {
  it("B's settings view holds none of A's switch or usage", async () => {
    const b = await ai.aiSettings({ authData: B.owner });
    expect(b.enabled).toBe(false);
    expect(b.usage?.calls).toBe(0);
    expect(b.usage?.byCapability).toEqual([]);
    await expect(
      ai.generate({ capability: "coach.brief", system: "", prompt: "x" }, { authData: B.coach }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("B's settings write creates B's row and leaves A's untouched", async () => {
    await set(B.owner, true, 5);
    const a = await ai.aiSettings({ authData: A.owner });
    expect(a).toMatchObject({ enabled: true, monthlyCap: null });
    expect(a.usage?.calls).toBe(1);
    const b = await ai.aiSettings({ authData: B.owner });
    expect(b).toMatchObject({ enabled: true, monthlyCap: 5 });
    expect(b.usage?.calls).toBe(0);
  });

  it("direct query: withTenant(A) sees A's rows, withTenant(B) none of them", async () => {
    const orm = await getOrm();
    // ai_settings is legacy since row 2.8 (the settings now live in the Settings Service and are
    // only read from here), so nothing writes it any more: write one legacy row per academy to
    // keep proving its row-level security.
    for (const w of [A, B])
      await withTenant(orm, w.owner, async (em) => {
        if (await em.count(AiSettingsRow, {})) return;
        em.create(AiSettingsRow, {
          id: crypto.randomUUID(),
          tenantId: w.tenantId as never,
          enabled: true,
          provider: "bedrock",
          monthlyCap: null,
          updatedBy: w.owner.userID as never,
          updatedAt: new Date(),
        });
        await em.flush();
      });
    const settingsA = await withTenant(orm, A.owner, (em) => em.find(AiSettingsRow, {}));
    expect(settingsA.map((r) => r.tenantId)).toEqual([A.tenantId]);
    const settingsB = await withTenant(orm, B.owner, (em) => em.find(AiSettingsRow, {}));
    expect(settingsB.map((r) => r.tenantId)).toEqual([B.tenantId]);
    expect(await withTenant(orm, A.owner, (em) => em.count(AiUsageRow, {}))).toBeGreaterThan(0);
    expect(await withTenant(orm, B.owner, (em) => em.count(AiUsageRow, {}))).toBe(0);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    for (const table of [
      "ai_settings",
      "ai_usage",
      "ai_usage_monthly",
      "ai_member_caps",
      "ai_credit_alerts",
      "ai_credit_holds",
      "ai_external_usage",
      "ai_video_usage",
    ]) {
      const n = await withGlobal(orm, (em) =>
        em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM ${table}`),
      );
      expect(Number(n[0]!.n)).toBe(0);
    }
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(AiUsageRow, {})).rejects.toThrow(/tenant/);
  });

  it("tenant B cannot write a row for tenant A (RLS WITH CHECK)", async () => {
    const orm = await getOrm();
    const aTenant = fromPublicId("tenant", A.tenantId);
    const user = fromPublicId("user", B.owner.userID);
    await expect(
      withTenant(orm, B.owner, (em) =>
        em.execute(
          `INSERT INTO ai_usage (id, tenant_id, user_id, capability, provider, model, input_tokens,
             output_tokens, redactions, context_records, outcome, created_at)
           VALUES (gen_random_uuid(), ?, ?, 'coach.brief', 'bedrock', 'm', 0, 0, 0, 0, 'ok', now())`,
          [aTenant, user],
        ),
      ),
    ).rejects.toThrow();
    // A's settings row is invisible to B, so B's UPDATE matches nothing.
    const updated = await withTenant(orm, B.owner, (em) =>
      em.execute(`UPDATE ai_settings SET enabled = false WHERE tenant_id = ?`, [aTenant], "run"),
    );
    expect((updated as { affectedRows?: number }).affectedRows ?? 0).toBe(0);
    expect((await ai.aiSettings({ authData: A.owner })).enabled).toBe(true);
  });
});

describe("ai credits isolation (ADR 0038)", () => {
  it("B's academy view lists none of A's members, caps or usage", async () => {
    const b = await ai.academyAiCredits({ authData: B.owner });
    expect(b.byMember.map((m) => m.userId)).not.toContain(A.coach.userID);
    expect(b.used).toBe(0);
    const a = await ai.academyAiCredits({ authData: A.owner });
    expect(a.byMember).toContainEqual(
      expect.objectContaining({ userId: A.coach.userID, cap: 40, override: true }),
    );
  });

  it("B setting a cap for A's member writes B's row only; A's stays 40", async () => {
    await ai.setMemberAiCap(
      { idempotencyKey: idem(), userId: A.coach.userID, cap: 1 },
      { authData: B.owner },
    );
    const orm = await getOrm();
    const capsA = await withTenant(orm, A.owner, (em) => em.find(AiMemberCapRow, {}));
    expect(capsA.map((c) => [c.tenantId, c.cap])).toEqual([[A.tenantId, 40]]);
    const capsB = await withTenant(orm, B.owner, (em) => em.find(AiMemberCapRow, {}));
    expect(capsB.map((c) => c.tenantId)).toEqual([B.tenantId]);
  });

  it("direct query: B sees none of A's alerts", async () => {
    const orm = await getOrm();
    expect(await withTenant(orm, A.owner, (em) => em.count(AiCreditAlertRow, {}))).toBe(1);
    expect(await withTenant(orm, B.owner, (em) => em.count(AiCreditAlertRow, {}))).toBe(0);
  });

  it("tenant B cannot write a cap or an alert for tenant A (RLS WITH CHECK)", async () => {
    const orm = await getOrm();
    const aTenant = fromPublicId("tenant", A.tenantId);
    const user = fromPublicId("user", B.owner.userID);
    await expect(
      withTenant(orm, B.owner, (em) =>
        em.execute(
          `INSERT INTO ai_member_caps (id, tenant_id, user_id, cap, updated_by, updated_at)
           VALUES (gen_random_uuid(), ?, ?, 1, ?, now())`,
          [aTenant, user, user],
        ),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(orm, B.owner, (em) =>
        em.execute(
          `INSERT INTO ai_credit_alerts (id, tenant_id, month, threshold, sent_at)
           VALUES (gen_random_uuid(), ?, '2026-01', 100, now())`,
          [aTenant],
        ),
      ),
    ).rejects.toThrow();
  });
});
