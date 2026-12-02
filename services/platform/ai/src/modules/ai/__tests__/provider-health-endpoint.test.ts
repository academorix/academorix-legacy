import { newPublicId, withGlobal } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ai, support, tenancy } from "~encore/clients";

import type { ActingFor, AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { ImpersonationRequestRow } from "../../../../../support/src/database/entities/entities";
import { getOrm as supportOrm } from "../../../../../support/src/database/orm";
import {
  supportWorld,
  type SupportWorld,
} from "../../../../../support/src/contracts/testing/test-world";
import { AI_PROVIDERS } from "../services/config.service";
import { fakeAi } from "../../../__tests__/fake-ai";

/*
 * GET /ai/operator/providers (AI-D10, ACA-1389): the Ops health line per AI provider. Operator-only
 * (roster member, fresh second factor, not inside an Impersonation Session), one row per provider,
 * and it reads what is recorded only: no provider is ever called, so Ops can poll it every minute.
 */

let member: AuthData;
let owner: AuthData;

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

let llm: ReturnType<typeof fakeAi> | null = null;
afterEach(() => {
  llm?.restore();
  llm = null;
});

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "aiph group",
    slug: testSlug("aiph"),
    name: "aiph academy",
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
  member = as("coach");
  owner = as("owner");
});

describe("GET /ai/operator/providers (ACA-1389)", () => {
  it("refuses an academy member and an academy owner", async () => {
    for (const who of [member, owner])
      await expect(ai.providerHealthLines({ authData: who })).rejects.toMatchObject({
        code: "permission_denied",
      });
  });

  it("refuses a signed-in caller who is not on the operator roster, even with a second factor", async () => {
    const outsider: AuthData = {
      ...authAs({ tenantID: null, name: "Not an operator" }),
      secondFactor: "totp",
    };
    await expect(ai.providerHealthLines({ authData: outsider })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("refuses an operator without a second factor, and one acting for an academy", async () => {
    const noFactor: AuthData = { ...operator, secondFactor: null };
    await expect(ai.providerHealthLines({ authData: noFactor })).rejects.toMatchObject({
      code: "permission_denied",
    });

    // A real Impersonation Session (spec 046), opened as the platform/support tests open one: the academy's owner grants
    // support access and a roster operator enters it. The middleware records the request first (nothing is served
    // unrecorded, 4.5), then the handler itself refuses: this is the operator console's endpoint, never a support one.
    // Middleware rule: 53fe674bbf "feat(support): consented, audited support access (spec 046) — backend + contract"
    // (platform/service-kit/impersonation.ts); handler rule: 65f466bdfc "feat(ai,ops): health line per AI provider on Ops > System
    // health (ACA-1389)".
    const W: SupportWorld = await supportWorld("aiphs");
    const g = await support.createGrant(
      {
        idempotencyKey: idem(),
        scope: "academy",
        hours: 1,
        reason: "Coach assistant shows an error",
      },
      { authData: W.owner },
    );
    const entered = await support.enterGrant(
      { id: g.id, idempotencyKey: idem() },
      { authData: { ...W.operator, secondFactorAt: new Date().toISOString() } },
    );
    // The acting context exactly as the authHandler resolves it for that session.
    const ctx = await support.impersonationContext({ impersonationId: entered.sessionId });
    expect(ctx.active).toBe(true);
    const actingFor = ctx.actingFor as ActingFor;
    expect(actingFor.sessionID).toBe(entered.sessionId);

    llm = fakeAi();
    // What the authHandler hands a request in that session: the impersonated member, operator off, no second factor.
    const inSession: AuthData = { ...W.owner, operator: false, secondFactor: null, actingFor };
    // And the operator's own identity carrying the same session (the shape an operator token inside it would have).
    const operatorActing: AuthData = { ...W.operator, actingFor };
    for (const who of [inSession, operatorActing]) {
      const err = await ai.providerHealthLines({ authData: who }).then(
        () => null,
        (e: unknown) => e as { code?: string; details?: unknown },
      );
      expect(err?.code).toBe("permission_denied");
      expect(stableCodeIn(err?.details)).toBe("ai_platform_operators_only");
    }
    llm.assertNothingSent();

    // Both requests were recorded in the session, with the handler's refusal as their outcome.
    const rows = await withGlobal(await supportOrm(), (em) =>
      em.find(
        ImpersonationRequestRow,
        { sessionId: entered.sessionId as never },
        { orderBy: { startedAt: "asc" } },
      ),
    );
    expect(
      rows.map((r) => [
        r.service,
        r.endpoint,
        r.method,
        r.path,
        r.outcome,
        r.grantId,
        r.operatorUserId,
      ]),
    ).toEqual(
      [inSession, operatorActing].map(() => [
        "ai",
        "providerHealthLines",
        "GET",
        "/ai/operator/providers",
        "error:permission_denied",
        g.id,
        W.operator.userID,
      ]),
    );
    expect(rows.map((r) => r.memberUserId)).toEqual([W.owner.userID, W.operator.userID]);
    await support.exitSession({ id: entered.sessionId }, { authData: W.operator });

    // A session the Support Service cannot record is refused before the handler runs, and serves nothing: the
    // middleware answers `unavailable` when `beginImpersonatedRequest` fails (53fe674bbf, platform/service-kit/impersonation.ts begin).
    const madeUp: AuthData = {
      ...operator,
      actingFor: {
        operatorUserID: "usr_op",
        operatorName: "Op",
        grantID: "sag_1",
        grantScope: "academy",
        sessionID: "ims_1",
        special: false,
        expiresAt: "2099-01-01T00:00:00.000Z",
      },
    };
    await expect(ai.providerHealthLines({ authData: madeUp })).rejects.toMatchObject({
      code: "unavailable",
    });
    llm.assertNothingSent();
  });

  it("gives an operator one row per provider and calls no provider", async () => {
    llm = fakeAi();
    llm.scriptBedrock([{ text: "should not run" }]);
    const res = await ai.providerHealthLines({ authData: operator });
    expect(typeof res.engineOn).toBe("boolean");
    expect(res.providers.map((p) => p.provider).sort()).toEqual([...AI_PROVIDERS].sort());
    expect(new Set(res.providers.map((p) => p.provider)).size).toBe(res.providers.length);
    for (const p of res.providers) {
      expect(p.model, p.provider).toEqual(expect.any(String));
      expect(p.health, p.provider).toEqual(expect.any(String));
      // Only Bedrock has a Region; the Claude API's location is its inference geo.
      expect(p.provider === "bedrock" ? null : p.region, p.provider).toBeNull();
      // Provider, model, status and time only: never a key, a secret's value or provider text.
      expect(Object.keys(p).sort()).toEqual(
        [
          "allowed",
          "checkedAt",
          "configured",
          "health",
          "httpStatus",
          "model",
          "provider",
          "region",
          "status",
        ].sort(),
      );
    }
    // Reading it twice (Ops polls every minute) still sends nothing to any provider.
    await ai.providerHealthLines({ authData: operator });
    llm.assertNothingSent();
    expect(llm.bedrockCalls()).toHaveLength(0);
  });
});
