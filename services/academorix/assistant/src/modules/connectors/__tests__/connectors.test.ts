import { withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, assistant, config, safety } from "~encore/clients";

import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import {
  careWorld,
  giveFamilyConsent,
} from "../../../../../../care/safety/src/__tests__/test-world";
import type { OpsWorld } from "../../../../../scheduling/src/__tests__/test-world";
import type { AuthData } from "#lib/auth-data";
import { authAs, idem } from "#lib/testing";
import { hashConnectorToken, purgeConnectorGrants } from "../actions/connectors.action";
import { AssistantConnectorGrantRow } from "../../../database/entities/entities";
import {
  handleMcp,
  MCP_CONSENT_REQUIRED,
  SCOPE_MISSING,
} from "../../ai_consent/functions/mcp/legacy";
import { onAccountErased } from "../../data_lifecycle/listeners/member-erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * Outside assistant consent (plan ai-full-scope §14, `ai.connectors.consent`): flag off = the grant
 * endpoints answer not_found and the billing MCP server behaves exactly as before; on = a guardian
 * gives an app a scoped grant for 90 days (paying is never a scope), the token is stored hashed,
 * and MCP needs a live, unexpired, unrevoked grant whose scopes cover each tool. Every grant, use
 * and revoke is audited; a member's erasure deletes their grants.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

let w: OpsWorld;
let n = 0;

const flag = (value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: w.tenantId,
      key: "ai.connectors.consent",
      value,
      reason: "test",
    },
    { authData: operator },
  );

const rpc = (method: string, params?: Record<string, unknown>, token?: string) =>
  handleMcp(
    w.guardian,
    { jsonrpc: "2.0", id: ++n, method, ...(params ? { params } : {}) },
    token ? { connectorToken: token } : {},
  );
const toolNames = async (token?: string) => {
  const r = await rpc("tools/list", undefined, token);
  if (!r || !("result" in r)) return r;
  return (r.result as { tools: { name: string }[] }).tools.map((t) => t.name);
};
const grant = (scopes: string[], who: AuthData = w.guardian, clientId = "claude") =>
  assistant.createConnectorGrant(
    { idempotencyKey: idem(), clientId, clientName: "Claude", scopes },
    { authData: who },
  );

beforeAll(async () => {
  w = await careWorld("connect");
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
  await giveFamilyConsent(w.guardian); // Adam's family uses the app (first-use consent)
  await safety.setConsent(
    { idempotencyKey: idem(), athleteId: w.u10.athletes[0]!, kind: "ai", granted: true },
    { authData: w.guardian },
  );
});

afterEach(() => vi.restoreAllMocks());

describe("outside assistant consent (flag-off path)", () => {
  it("ai.connectors.consent off: grant endpoints answer not_found", async () => {
    await expect(
      assistant.connectorConsent({ client: "claude" }, { authData: w.guardian }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(grant(["billing.read"])).rejects.toMatchObject({ code: "not_found" });
    await expect(assistant.connectorGrants({ authData: w.guardian })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      assistant.revokeConnectorGrant({ id: "acg_x" }, { authData: w.guardian }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("ai.connectors.consent off: MCP behaves exactly as today (no token needed)", async () => {
    expect(await toolNames()).toEqual([
      "child_balances",
      "explain_charges",
      "booking_quote",
      "book_session",
      "cancel_booking",
    ]);
    expect(await toolNames("acn_anything")).toHaveLength(5);
  });
});

describe("outside assistant consent (on)", () => {
  beforeAll(() => flag(true));

  it("the consent screen previews the scopes and the 90-day expiry; paying is never a scope", async () => {
    const c = await assistant.connectorConsent(
      { client: "claude", name: "Claude" },
      { authData: w.guardian },
    );
    expect(c).toMatchObject({
      clientId: "claude",
      clientName: "Claude",
      scopes: ["billing.read", "bookings.with_confirmation"],
      expiresInDays: 90,
    });
    await expect(grant(["billing.read", "billing.pay"])).rejects.toMatchObject({
      code: "invalid_argument",
      message: "Paying is never a scope",
    });
    await expect(grant([])).rejects.toMatchObject({ code: "invalid_argument" });
    // The billing tools are a family's: staff can't connect an assistant to them.
    await expect(grant(["billing.read"], w.owner)).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("a grant's token is stored hashed; MCP needs it and shows only the tools its scopes cover", async () => {
    const spy = vi.spyOn(auditRecorded, "publish");
    expect(await rpc("tools/list")).toMatchObject({ error: { code: MCP_CONSENT_REQUIRED } });
    const g = await grant(["billing.read"]);
    expect(g.token).toMatch(/^acn_/);
    expect(new Date(g.grant.expiresAt).getTime() - new Date(g.grant.createdAt).getTime()).toBe(
      90 * 86_400_000,
    );
    const row = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOneOrFail(AssistantConnectorGrantRow, { id: g.grant.id }),
    );
    expect(row.tokenHash).toBe(hashConnectorToken(g.token));
    expect(JSON.stringify(row)).not.toContain(g.token);
    expect(await toolNames(g.token)).toEqual([
      "child_balances",
      "explain_charges",
      "booking_quote",
    ]);
    // A tool outside the scopes is refused, and nothing is booked.
    const book = await rpc(
      "tools/call",
      { name: "book_session", arguments: { sessionId: "evt_x", athleteId: w.u10.athletes[0] } },
      g.token,
    );
    expect(book).toMatchObject({ result: { isError: true } });
    expect(JSON.stringify(book)).toContain(SCOPE_MISSING);
    // A covered tool runs and is audited (the tool's name, never a token).
    const bal = await rpc("tools/call", { name: "child_balances", arguments: {} }, g.token);
    expect(bal && "result" in bal && (bal.result as { isError?: boolean }).isError).toBeFalsy();
    const actions = spy.mock.calls.map((c) => c[0].action);
    expect(actions).toContain("assistant.connector_granted");
    expect(actions.filter((a) => a === "assistant.connector_used")).toHaveLength(1);
    expect(JSON.stringify(spy.mock.calls)).not.toContain(g.token);
    // Someone else's token finds nothing.
    expect(await toolNames("acn_not-a-real-token")).toMatchObject({
      error: { code: MCP_CONSENT_REQUIRED },
    });
  });

  it("the token never goes into the idempotency store: a replayed request says it was shown once", async () => {
    const req = {
      idempotencyKey: idem(),
      clientId: "replay-app",
      clientName: "Replay app",
      scopes: ["billing.read"],
    };
    const first = await assistant.createConnectorGrant(req, { authData: w.guardian });
    expect(first.token).toMatch(/^acn_/);
    await expect(
      assistant.createConnectorGrant(req, { authData: w.guardian }),
    ).rejects.toMatchObject({ code: "already_exists" });
    // Still one live grant for the app, and the first token still works.
    const live = await assistant.connectorGrants({ authData: w.guardian });
    expect(live.grants.filter((g) => g.clientId === "replay-app")).toHaveLength(1);
    expect(await toolNames(first.token)).toContain("child_balances");
  });

  it("a revoked or expired grant is refused; Connected apps lists only live grants", async () => {
    const live = await grant(["billing.read", "bookings.with_confirmation"], w.guardian, "chatgpt");
    expect(await toolNames(live.token)).toHaveLength(5);
    const listed = await assistant.connectorGrants({ authData: w.guardian });
    expect(listed.grants.map((x) => x.id)).toContain(live.grant.id);

    const spy = vi.spyOn(auditRecorded, "publish");
    await assistant.revokeConnectorGrant({ id: live.grant.id }, { authData: w.guardian });
    expect(spy.mock.calls.map((c) => c[0].action)).toContain("assistant.connector_revoked");
    expect(await toolNames(live.token)).toMatchObject({ error: { code: MCP_CONSENT_REQUIRED } });
    expect(
      (await assistant.connectorGrants({ authData: w.guardian })).grants.map((x) => x.id),
    ).not.toContain(live.grant.id);

    const old = await grant(["billing.read"], w.guardian, "gemini");
    await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.nativeUpdate(
        AssistantConnectorGrantRow,
        { id: old.grant.id },
        {
          expiresAt: new Date(Date.now() - 1000),
          createdAt: new Date(Date.now() - 91 * 86_400_000),
        },
      ),
    );
    expect(await toolNames(old.token)).toMatchObject({ error: { code: MCP_CONSENT_REQUIRED } });
    // The daily purge deletes it 30 days after it expired.
    await purgeConnectorGrants({ at: new Date(Date.now() + 31 * 86_400_000).toISOString() });
    const left = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.count(AssistantConnectorGrantRow, { id: { $in: [old.grant.id, live.grant.id] } }),
    );
    expect(left).toBe(0);
  });

  it("a new consent for the same app replaces the old grant", async () => {
    const first = await grant(["billing.read"], w.guardian, "copilot");
    const second = await grant(["billing.read"], w.guardian, "copilot");
    expect(await toolNames(first.token)).toMatchObject({ error: { code: MCP_CONSENT_REQUIRED } });
    expect(await toolNames(second.token)).toHaveLength(3);
  });

  it("the member's account erased: their grants go", async () => {
    await grant(["billing.read"], w.guardian, "eraseme");
    const r = await onAccountErased({ version: 1, userId: w.guardian.userID! });
    expect(r.connectors).toBeGreaterThan(0);
    expect((await assistant.connectorGrants({ authData: w.guardian })).grants).toEqual([]);
  });
});
