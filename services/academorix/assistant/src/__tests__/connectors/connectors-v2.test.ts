import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION, connectorScopeNever } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, assistant, config } from "~encore/clients";

import { auditRecorded } from "../../../../../platform/audit/src/infra/topics";
import {
  careWorld,
  giveFamilyConsent,
  type CareWorld,
} from "../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../../platform/service-kit/testing";
import {
  hashConnectorToken,
  liveConnectorGrant,
} from "../../modules/connectors/actions/connectors.action";
import {
  AssistantConnectorGrantRow,
  AssistantConnectorSwitchRow,
} from "../../database/entities/entities";
import { handleMcp, MCP_CONSENT_REQUIRED } from "../../modules/ai_consent/functions/mcp/legacy";
import { getOrm } from "../../database/orm";
import { connectorDeps } from "../../modules/ai_consent/functions/connectors/layers";

/*
 * Connector grants v2 (ACA-2716, threat model CD and TI, kill switch R-6). Every role connects an
 * outside assistant with the area scopes; what is in force is the overlap of four layers read on
 * the server on every use (the academy's ceiling, the role and grants, the AI permissions, the
 * grant's scopes). Covered here: the staff flag and the owner-only academy switch (audited, a
 * replay changes nothing), the refusal paths (switch off, grant revoked, scope missing, region
 * unknown, consent missing), replay of a grant, the safety-line denylist, tenant isolation (RLS
 * fails closed; another academy's grant, token or switch is never seen) and the grants guardians
 * gave under v1 working unchanged.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

let A: CareWorld;
let B: CareWorld;
let n = 0;

const flag = (w: CareWorld, key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );
const familyFlag = (w: CareWorld, value: boolean | null) => flag(w, "ai.connectors.consent", value);
const staffFlag = (w: CareWorld, value: boolean | null) => flag(w, "ai.connectors.staff", value);

/** The academy owner's switch (the owner's own call). */
const setSwitch = (w: CareWorld, on: boolean, key = idem()) =>
  assistant.setConnectorStaffSwitch({ idempotencyKey: key, on }, { authData: w.owner });

/** A tenant caller for the in-service reads (`liveConnectorGrant`). */
function caller(a: AuthData): AuthData & { tenantID: string } {
  if (!a.tenantID) throw new Error("a tenant caller is needed");
  return { ...a, tenantID: a.tenantID };
}

const areaGrant = (who: AuthData, scopes: string[], clientId = "claude") =>
  assistant.createConnectorGrant(
    { idempotencyKey: idem(), clientId, clientName: "Claude", scopes, catalogue: "area" },
    { authData: who },
  );
const offered = async (who: AuthData) =>
  (await assistant.connectorConsent({ client: "claude", catalogue: "area" }, { authData: who }))
    .scopes;
const inForceNow = async (who: AuthData) =>
  (await assistant.connectorScopesNow({ authData: who })).scopes;

const toolNames = async (who: AuthData, token: string) => {
  const r = await handleMcp(
    who,
    { jsonrpc: "2.0", id: ++n, method: "tools/list" },
    { connectorToken: token },
  );
  if (!r || !("result" in r)) return r;
  const result: unknown = r.result;
  const tools =
    typeof result === "object" && result !== null && "tools" in result ? result.tools : [];
  return Array.isArray(tools)
    ? tools.map((t: unknown) =>
        typeof t === "object" && t !== null && "name" in t ? String(t.name) : "",
      )
    : [];
};

async function openAcademy(w: CareWorld) {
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
  await giveFamilyConsent(w.guardian);
  await familyFlag(w, true);
}

beforeAll(async () => {
  A = await careWorld("cv2a");
  B = await careWorld("cv2b");
  await openAcademy(A);
  await openAcademy(B);
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  for (const w of [A, B]) {
    await familyFlag(w, null);
    await staffFlag(w, null);
  }
});

describe("ai.connectors.staff off (the kill switch)", () => {
  it("the switch answers not_found and staff are offered nothing; families keep their side", async () => {
    await expect(assistant.connectorStaffSwitch({ authData: A.owner })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(setSwitch(A, true)).rejects.toMatchObject({ code: "not_found" });
    expect(await offered(A.owner)).toEqual([]);
    expect(await offered(A.coach)).toEqual([]);
    const family = await offered(A.guardian);
    expect(family).toContain("family.read");
    expect(family).toContain("family.book");
    await expect(areaGrant(A.coach, ["schedule.read"])).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });
});

describe("the academy switch: its owner's alone", () => {
  beforeAll(async () => {
    await staffFlag(A, true);
    await staffFlag(B, true);
  });

  it("owners and admins read it; only the owner changes it; one audit, a replay changes nothing", async () => {
    await expect(assistant.connectorStaffSwitch({ authData: A.coach })).rejects.toMatchObject({
      code: "permission_denied",
    });
    expect(await assistant.connectorStaffSwitch({ authData: A.admin })).toEqual({
      on: false,
      changedAt: null,
      canChange: false,
    });
    await expect(
      assistant.setConnectorStaffSwitch(
        { idempotencyKey: idem(), on: true },
        { authData: A.admin },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      assistant.setConnectorStaffSwitch(
        { idempotencyKey: idem(), on: true },
        { authData: A.headCoach },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    expect(await assistant.connectorStaffSwitch({ authData: A.owner })).toMatchObject({
      on: false,
      canChange: true,
    });

    const spy = vi.spyOn(auditRecorded, "publish");
    const key = idem();
    const first = await setSwitch(A, true, key);
    expect(first).toMatchObject({ on: true, canChange: true });
    expect(first.changedAt).not.toBeNull();
    expect(await setSwitch(A, true, key)).toEqual(first);
    const changes = spy.mock.calls.filter(
      (c) => c[0].action === "assistant.connectors_staff_changed",
    );
    expect(changes).toHaveLength(1);
    // The audit carries the switch's before and after only, never a person's data.
    expect(JSON.stringify(changes)).toContain("staffOn");
  });

  it("tenant isolation: another academy's switch stays off; RLS fails closed", async () => {
    expect(await assistant.connectorStaffSwitch({ authData: B.owner })).toMatchObject({
      on: false,
    });
    expect(await offered(B.coach)).toEqual([]);
    const orm = await getOrm();
    const raw = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>("SELECT count(*)::text AS n FROM assistant_connector_switches");
    expect(raw[0]?.n).toBe("0");
    const fromB = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.count(AssistantConnectorSwitchRow, {}),
    );
    expect(fromB).toBe(0);
  });
});

describe("staff grants: the four layers, read on every use", () => {
  let token = "";
  let grantId = "";

  beforeAll(async () => {
    await staffFlag(A, true);
    await setSwitch(A, true);
  });

  it("a coach is offered only a coach's areas and allows a staff grant", async () => {
    const scopes = await offered(A.coach);
    expect(scopes).toContain("schedule.read");
    expect(scopes).toContain("attendance.write");
    expect(scopes).not.toContain("finance.read");
    expect(scopes).not.toContain("reports.read");
    expect(scopes).not.toContain("family.read");
    // The legacy catalogue (a guardian's billing tools) offers a coach nothing.
    expect(
      (await assistant.connectorConsent({ client: "claude" }, { authData: A.coach })).scopes,
    ).toEqual([]);

    const g = await areaGrant(A.coach, ["schedule.read", "attendance.write"]);
    token = g.token;
    grantId = g.grant.id;
    expect(g.grant).toMatchObject({
      kind: "staff",
      scopes: ["schedule.read", "attendance.write"],
      scopesInEffect: ["schedule.read", "attendance.write"],
    });
    expect(await inForceNow(A.coach)).toContain("attendance.write");
    expect(await liveConnectorGrant(caller(A.coach), token)).toMatchObject({
      id: grantId,
      kind: "staff",
      scopes: ["schedule.read", "attendance.write"],
    });
  });

  it("scope missing: a scope the layers don't offer is refused and no grant is made", async () => {
    await expect(areaGrant(A.coach, ["finance.read"], "cursor")).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(areaGrant(A.coach, ["family.read"], "cursor")).rejects.toMatchObject({
      code: "permission_denied",
    });
    const listed = await assistant.connectorGrants({ authData: A.coach });
    expect(listed.grants.map((x) => x.clientId)).not.toContain("cursor");
  });

  it("switch off: every staff scope stops at once, and comes back only when the owner turns it on", async () => {
    await setSwitch(A, false);
    expect(await inForceNow(A.coach)).toEqual([]);
    expect(await liveConnectorGrant(caller(A.coach), token)).toMatchObject({
      id: grantId,
      scopes: [],
    });
    const listed = await assistant.connectorGrants({ authData: A.coach });
    expect(listed.grants.find((x) => x.id === grantId)?.scopesInEffect).toEqual([]);
    await expect(areaGrant(A.coach, ["schedule.read"], "codex")).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await setSwitch(A, true);
    expect((await liveConnectorGrant(caller(A.coach), token))?.scopes).toEqual([
      "schedule.read",
      "attendance.write",
    ]);
  });

  it("the flag off stops them as well, whatever the academy's switch says", async () => {
    await staffFlag(A, false);
    expect((await liveConnectorGrant(caller(A.coach), token))?.scopes).toEqual([]);
    await staffFlag(A, true);
    expect((await liveConnectorGrant(caller(A.coach), token))?.scopes).toHaveLength(2);
  });

  it("region unknown: nothing is in force for anyone in the academy", async () => {
    const real = connectorDeps.tenantRegion;
    connectorDeps.tenantRegion = async () => null;
    try {
      expect(await inForceNow(A.coach)).toEqual([]);
      expect(await offered(A.guardian)).toEqual([]);
      expect((await liveConnectorGrant(caller(A.coach), token))?.scopes).toEqual([]);
    } finally {
      connectorDeps.tenantRegion = real;
    }
    connectorDeps.tenantRegion = async () => {
      throw new Error("tenancy unavailable");
    };
    try {
      expect(await inForceNow(A.coach)).toEqual([]);
    } finally {
      connectorDeps.tenantRegion = real;
    }
  });

  it("grant revoked, or no grant at all (consent missing): the token finds nothing", async () => {
    await assistant.revokeConnectorGrant({ id: grantId }, { authData: A.coach });
    expect(await liveConnectorGrant(caller(A.coach), token)).toBeNull();
    expect(
      (await assistant.connectorGrants({ authData: A.coach })).grants.map((x) => x.id),
    ).not.toContain(grantId);
    expect(await liveConnectorGrant(caller(A.coach), "acn_not-a-real-token")).toBeNull();
    expect(await toolNames(A.guardian, "acn_not-a-real-token")).toMatchObject({
      error: { code: MCP_CONSENT_REQUIRED },
    });
  });
});

describe("safety lines and replay", () => {
  it("paying, refunds, permissions, exports, mass messages and deletes are never offered or granted", async () => {
    for (const who of [A.owner, A.coach, A.guardian])
      for (const s of await offered(who)) expect(connectorScopeNever(s), s).toBe(false);
    for (const s of [
      "billing.pay",
      "finance.refund",
      "people.permissions",
      "reports.export",
      "messages.mass",
      "people.delete",
      "medical.read",
      "safeguarding.read",
    ])
      await expect(areaGrant(A.owner, [s], "never-app")).rejects.toMatchObject({
        code: "invalid_argument",
      });
    // A v1 scope is not an area scope.
    await expect(areaGrant(A.guardian, ["billing.read"], "never-app")).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("replay: a grant's token is shown once; the replay makes no second grant", async () => {
    const req = {
      idempotencyKey: idem(),
      clientId: "replay-v2",
      clientName: "Replay",
      scopes: ["family.read"],
      catalogue: "area",
    };
    const first = await assistant.createConnectorGrant(req, { authData: A.guardian });
    expect(first.grant.kind).toBe("family");
    await expect(
      assistant.createConnectorGrant(req, { authData: A.guardian }),
    ).rejects.toMatchObject({ code: "already_exists" });
    const live = await assistant.connectorGrants({ authData: A.guardian });
    expect(live.grants.filter((g) => g.clientId === "replay-v2")).toHaveLength(1);
  });
});

describe("grants guardians gave under v1 work unchanged", () => {
  it("a legacy grant keeps its billing scopes, is a family grant and keeps its billing tools", async () => {
    const g = await assistant.createConnectorGrant(
      { idempotencyKey: idem(), clientId: "v1-app", clientName: "V1", scopes: ["billing.read"] },
      { authData: A.guardian },
    );
    expect(g.grant).toMatchObject({
      kind: "family",
      scopes: ["billing.read"],
      scopesInEffect: ["family.read"],
    });
    const row = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.findOneOrFail(AssistantConnectorGrantRow, { id: g.grant.id }),
    );
    expect({ kind: row.kind, scopes: row.scopes }).toEqual({
      kind: "family",
      scopes: ["billing.read"],
    });
    expect(await toolNames(A.guardian, g.token)).toEqual([
      "child_balances",
      "explain_charges",
      "booking_quote",
    ]);
    // The staff switch never touches a family grant.
    await staffFlag(A, true);
    await setSwitch(A, false);
    expect((await liveConnectorGrant(caller(A.guardian), g.token))?.scopes).toEqual([
      "family.read",
    ]);
  });

  it("a row written before the migration (no kind given) reads as a family grant with its scopes", async () => {
    const token = `acn_${newPublicId("aiConnectorGrant")}`;
    const id = newPublicId("aiConnectorGrant");
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO assistant_connector_grants
           (id, tenant_id, user_id, client_id, client_name, scopes, token_hash, created_at, expires_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, 'old-app', 'Old app', '{billing.read,bookings.with_confirmation}', ?, now(), now() + interval '90 days')`,
        [
          fromPublicId("aiConnectorGrant", id),
          fromPublicId("tenant", A.tenantId),
          fromPublicId("user", A.guardian.userID),
          hashConnectorToken(token),
        ],
      ),
    );
    expect(await liveConnectorGrant(caller(A.guardian), token)).toMatchObject({
      kind: "family",
      scopes: ["family.read", "family.book"],
    });
    expect(await toolNames(A.guardian, token)).toHaveLength(5);
  });
});

describe("tenant isolation: one academy per grant", () => {
  it("another academy's member never sees, uses or revokes a grant; RLS fails closed", async () => {
    const g = await areaGrant(A.guardian, ["family.read"], "isolated-app");
    expect((await assistant.connectorGrants({ authData: B.guardian })).grants).toEqual([]);
    await expect(
      assistant.revokeConnectorGrant({ id: g.grant.id }, { authData: B.guardian }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await liveConnectorGrant(caller(B.guardian), g.token)).toBeNull();
    // The same person moved to another academy: the grant still counts only where it was given.
    const sameInB: AuthData = { ...A.guardian, tenantID: B.tenantId };
    expect(await liveConnectorGrant(caller(sameInB), g.token)).toBeNull();
    const orm = await getOrm();
    const fromB = await withTenant(orm, { tenantID: B.tenantId }, async (em) => ({
      seen: await em.count(AssistantConnectorGrantRow, { id: g.grant.id }),
      deleted: await em.nativeDelete(AssistantConnectorGrantRow, { id: g.grant.id }),
    }));
    expect(fromB).toEqual({ seen: 0, deleted: 0 });
    const raw = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>("SELECT count(*)::text AS n FROM assistant_connector_grants");
    expect(raw[0]?.n).toBe("0");
    // The grant is untouched in its own academy.
    expect((await liveConnectorGrant(caller(A.guardian), g.token))?.id).toBe(g.grant.id);
  });
});
