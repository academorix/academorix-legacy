import { withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, assistant, config, safety } from "~encore/clients";

import { auditRecorded } from "../../../../../platform/audit/src/infra/topics";
import { oauthResources } from "../../../../../id/identity/src/modules/identity/actions/oauth/config";
import { careWorld, giveFamilyConsent } from "../../../../../care/safety/src/__tests__/test-world";
import type { OpsWorld } from "../../../../scheduling/src/__tests__/test-world";
import type { AuthData } from "../../../../../platform/service-kit/auth-data";
import { envConfig } from "../../../../../platform/service-kit/env-config";
import { authAs, idem, outcomeOf } from "../../../../../platform/service-kit/testing";
import { AssistantConnectorGrantRow } from "../../database/entities/entities";
import { serveMcp } from "../../modules/ai_consent/functions/mcp/endpoint";
import {
  CONNECT_WITH_OAUTH,
  CONSENT_REQUIRED,
  handleMcp,
  MCP_CONSENT_REQUIRED,
} from "../../modules/ai_consent/functions/mcp/legacy";
import { getOrm } from "../../database/orm";
import { PASTED_TOKEN_RETIRED } from "../../modules/ai_consent/functions/connectors/retirement";

/*
 * ACA-2726, risk HIGH: the pasted connector token retired where OAuth is on (threat CD, F-AI-06).
 * Encore test, written to run with the assistant suite (not run on the build box).
 *
 * Two academies: A (care world "retire-a", its guardian connected three assistants with pasted
 * tokens before OAuth was switched on) and B ("retire-b"). The HIGH set:
 *
 *   - no new token is minted once `ai.oauth` is on (the app's sheet is the OAuth consent screen);
 *   - a token minted before keeps working through its live grant, and only through it;
 *   - revoke: the token stops at once; expiry: the token stops at its `expires_at`, then is purged;
 *   - the session alone never reaches the tools again there, even with the consent switched off;
 *   - with the consent off, Connected apps still lists and revokes a kept token (verify D1);
 *   - cross-tenant: A's token never works for B's guardian, nor for A's person presented in B;
 *   - the OAuth endpoint never takes a pasted token (no header path there at all);
 *   - where OAuth is off, nothing changes (the existing suite, connectors.test.ts and mcp.test.ts).
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

let A: OpsWorld;
let B: OpsWorld;
let n = 0;

const override = (w: OpsWorld, key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );

const rpc = (who: AuthData, method: string, token?: string, params?: Record<string, unknown>) =>
  handleMcp(
    who,
    { jsonrpc: "2.0", id: ++n, method, ...(params ? { params } : {}) },
    token ? { connectorToken: token } : {},
  );

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The tool names in a tools/list result, or null when the result has no tool list. */
const namesOf = (result: unknown): string[] | null => {
  if (!isRecord(result) || !Array.isArray(result.tools)) return null;
  const tools: unknown[] = result.tools;
  return tools.flatMap((t) => (isRecord(t) && typeof t.name === "string" ? [t.name] : []));
};

/** Whether a tools/call result is a tool error (`isError: true`). */
const isToolError = (result: unknown): boolean => isRecord(result) && result.isError === true;

const toolNames = async (who: AuthData, token?: string) => {
  const r = await rpc(who, "tools/list", token);
  if (!r || !("result" in r)) return r;
  return namesOf(r.result);
};

const refusedWith = (message: string) => ({ error: { code: MCP_CONSENT_REQUIRED, message } });

const mint = (w: OpsWorld, clientId: string, scopes: string[] = ["billing.read"]) =>
  assistant.createConnectorGrant(
    { idempotencyKey: idem(), clientId, clientName: clientId, scopes },
    { authData: w.guardian },
  );

async function aiReady(w: OpsWorld) {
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
  await safety.setConsent(
    { idempotencyKey: idem(), athleteId: w.u10.athletes[0] ?? "", kind: "ai", granted: true },
    { authData: w.guardian },
  );
}

/** Tokens minted in A before OAuth was switched on there. */
let kept = "";
let toRevoke = { id: "", token: "" };
let toExpire = { id: "", token: "" };
let consentOffRevoke = { id: "", token: "" };

beforeAll(async () => {
  A = await careWorld("retire-a");
  B = await careWorld("retire-b");
  await aiReady(A);
  await aiReady(B);
  await override(A, "ai.connectors.consent", true);
  await override(B, "ai.connectors.consent", true);
  kept = (await mint(A, "claude")).token;
  const r = await mint(A, "chatgpt");
  toRevoke = { id: r.grant.id, token: r.token };
  const e = await mint(A, "gemini");
  toExpire = { id: e.grant.id, token: e.token };
  const o = await mint(A, "perplexity");
  consentOffRevoke = { id: o.grant.id, token: o.token };
  // OAuth is switched on in both academies: the pasted token is retired there.
  await override(A, "ai.oauth", true);
  await override(B, "ai.oauth", true);
});

afterEach(() => vi.restoreAllMocks());

describe("no new pasted token where OAuth is on", () => {
  it("the consent answer says so, and still offers the scopes the OAuth screen offers", async () => {
    const c = await assistant.connectorConsent(
      { client: "claude", name: "Claude" },
      { authData: A.guardian },
    );
    expect(c).toMatchObject({
      pastedTokenRetired: true,
      scopes: ["billing.read", "bookings.with_confirmation"],
      expiresInDays: 90,
    });
  });

  it("Allow on the old sheet is refused with the stable code, and nothing is stored or audited", async () => {
    const spy = vi.spyOn(auditRecorded, "publish");
    const before = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.count(AssistantConnectorGrantRow, {}),
    );
    expect(await outcomeOf(mint(A, "copilot"))).toBe(PASTED_TOKEN_RETIRED);
    const after = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.count(AssistantConnectorGrantRow, {}),
    );
    expect(after).toBe(before);
    expect(spy.mock.calls.map((c) => c[0].action)).not.toContain("assistant.connector_granted");
  });

  it("OAuth switched off again: minting comes back exactly as before (no production change)", async () => {
    await override(B, "ai.oauth", false);
    try {
      const r = await mint(B, "copilot");
      expect(r.token).toMatch(/^acn_/);
      expect(
        (await assistant.connectorConsent({ client: "copilot" }, { authData: B.guardian }))
          .pastedTokenRetired,
      ).toBe(false);
      await assistant.revokeConnectorGrant({ id: r.grant.id }, { authData: B.guardian });
    } finally {
      await override(B, "ai.oauth", true);
    }
  });
});

describe("a token minted before keeps working until it ends", () => {
  it("the kept token still lists its scope's tools and runs a covered one (audited as a use)", async () => {
    expect(await toolNames(A.guardian, kept)).toEqual([
      "child_balances",
      "explain_charges",
      "booking_quote",
    ]);
    const spy = vi.spyOn(auditRecorded, "publish");
    const bal = await rpc(A.guardian, "tools/call", kept, {
      name: "child_balances",
      arguments: {},
    });
    expect(bal && "result" in bal).toBeTruthy();
    expect(bal && "result" in bal && isToolError(bal.result)).toBeFalsy();
    expect(spy.mock.calls.map((c) => c[0].action)).toContain("assistant.connector_used");
    expect(JSON.stringify(spy.mock.calls)).not.toContain(kept);
  });

  it("Connected apps still lists it, with its own expiry, until it ends", async () => {
    const listed = await assistant.connectorGrants({ authData: A.guardian });
    expect(listed.grants.map((g) => g.clientId)).toEqual(
      expect.arrayContaining(["claude", "chatgpt", "gemini"]),
    );
  });

  it("revoke: the token stops at once and the caller is told to connect with OAuth", async () => {
    expect(await toolNames(A.guardian, toRevoke.token)).toHaveLength(3);
    await assistant.revokeConnectorGrant({ id: toRevoke.id }, { authData: A.guardian });
    expect(await toolNames(A.guardian, toRevoke.token)).toMatchObject(
      refusedWith(CONNECT_WITH_OAUTH),
    );
    expect(
      (await assistant.connectorGrants({ authData: A.guardian })).grants.map((g) => g.id),
    ).not.toContain(toRevoke.id);
  });

  it("expiry: past its expires_at the token stops, and the header path is gone for it", async () => {
    expect(await toolNames(A.guardian, toExpire.token)).toHaveLength(3);
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.nativeUpdate(
        AssistantConnectorGrantRow,
        { id: toExpire.id },
        {
          expiresAt: new Date(Date.now() - 1000),
          createdAt: new Date(Date.now() - 91 * 86_400_000),
        },
      ),
    );
    expect(await toolNames(A.guardian, toExpire.token)).toMatchObject(
      refusedWith(CONNECT_WITH_OAUTH),
    );
    // A tool call through it is refused before any tool runs.
    expect(
      await rpc(A.guardian, "tools/call", toExpire.token, {
        name: "child_balances",
        arguments: {},
      }),
    ).toMatchObject(refusedWith(CONNECT_WITH_OAUTH));
  });
});

describe("Connected apps with OAuth on and the consent off (a kept token stays revocable)", () => {
  it("the kept token is listed, revoke works, then the token is told to connect with OAuth", async () => {
    await override(A, "ai.connectors.consent", false);
    try {
      // The kept token's grant is still live (not refused), but with the family side off no scope
      // is in force for it (c31979fd67: layers 1 to 3 are read on every use), so it lists no tool.
      expect(await toolNames(A.guardian, consentOffRevoke.token)).toEqual([]);
      // Connected apps still lists it (not not_found, which the phone reads as "none").
      const listed = await assistant.connectorGrants({ authData: A.guardian });
      expect(listed.grants.map((g) => g.id)).toContain(consentOffRevoke.id);
      // Consent and minting stay closed with the consent off.
      expect(
        await outcomeOf(assistant.connectorConsent({ client: "claude" }, { authData: A.guardian })),
      ).toBe("assistant_not_found");
      expect(await outcomeOf(mint(A, "copilot"))).toBe("assistant_not_found");
      // Revoke works, is audited, and the token stops at once.
      const spy = vi.spyOn(auditRecorded, "publish");
      await assistant.revokeConnectorGrant({ id: consentOffRevoke.id }, { authData: A.guardian });
      expect(spy.mock.calls.map((c) => c[0].action)).toContain("assistant.connector_revoked");
      expect(
        (await assistant.connectorGrants({ authData: A.guardian })).grants.map((g) => g.id),
      ).not.toContain(consentOffRevoke.id);
      expect(await toolNames(A.guardian, consentOffRevoke.token)).toMatchObject(
        refusedWith(CONNECT_WITH_OAUTH),
      );
      // Another member's grant is still not_found to revoke.
      const [g] = listed.grants.filter((x) => x.clientId === "claude");
      expect(
        await outcomeOf(
          assistant.revokeConnectorGrant({ id: g?.id ?? "" }, { authData: B.guardian }),
        ),
      ).toBe("assistant_not_found");
    } finally {
      await override(A, "ai.connectors.consent", true);
    }
  });

  it("OAuth and consent both off: the list stays not_found, exactly as before", async () => {
    await override(B, "ai.oauth", false);
    await override(B, "ai.connectors.consent", false);
    try {
      expect(await outcomeOf(assistant.connectorGrants({ authData: B.guardian }))).toBe(
        "assistant_not_found",
      );
    } finally {
      await override(B, "ai.connectors.consent", true);
      await override(B, "ai.oauth", true);
    }
  });
});

describe("the session alone never reaches the tools where OAuth is on", () => {
  it("no token: refused with connect-with-OAuth (not the old consent words)", async () => {
    expect(await toolNames(A.guardian)).toMatchObject(refusedWith(CONNECT_WITH_OAUTH));
  });

  it("the consent switched off does not bring the session path back", async () => {
    await override(A, "ai.connectors.consent", false);
    try {
      expect(await toolNames(A.guardian)).toMatchObject(refusedWith(CONNECT_WITH_OAUTH));
      expect(await toolNames(A.guardian, "acn_anything")).toMatchObject(
        refusedWith(CONNECT_WITH_OAUTH),
      );
    } finally {
      await override(A, "ai.connectors.consent", true);
    }
  });

  it("ping still answers (it reaches nothing)", async () => {
    expect(await rpc(A.guardian, "ping")).toMatchObject({ result: {} });
  });

  it("OAuth off, consent on: the old consent words, exactly as before", async () => {
    await override(B, "ai.oauth", false);
    try {
      expect(await toolNames(B.guardian)).toMatchObject(refusedWith(CONSENT_REQUIRED));
    } finally {
      await override(B, "ai.oauth", true);
    }
  });
});

describe("tenant isolation", () => {
  it("A's token never works for B's guardian", async () => {
    expect(await toolNames(B.guardian, kept)).toMatchObject(refusedWith(CONNECT_WITH_OAUTH));
  });

  it("A's person presented in B's academy (a forged session tenant) finds no grant there", async () => {
    const forged: AuthData = { ...A.guardian, tenantID: B.tenantId };
    expect(await toolNames(forged, kept)).toMatchObject(refusedWith(CONNECT_WITH_OAUTH));
  });

  it("B's guardian can't revoke A's grant (not_found), and A's token keeps working", async () => {
    const [g] = (await assistant.connectorGrants({ authData: A.guardian })).grants.filter(
      (x) => x.clientId === "claude",
    );
    expect(
      await outcomeOf(
        assistant.revokeConnectorGrant({ id: g?.id ?? "" }, { authData: B.guardian }),
      ),
    ).toBe("assistant_not_found");
    expect(await toolNames(A.guardian, kept)).toHaveLength(3);
  });

  it("B's Connected apps never lists A's grants", async () => {
    const listed = await assistant.connectorGrants({ authData: B.guardian });
    expect(listed.grants.map((g) => g.clientId)).not.toContain("claude");
  });
});

describe("the OAuth endpoint has no header path", () => {
  const RESOURCE = () => oauthResources(envConfig())[0] ?? "";
  const post = (headers: Record<string, string>) =>
    serveMcp({
      method: "POST",
      url: "/mcp",
      headers: {
        host: new URL(RESOURCE()).host,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...headers,
      },
      body: async () => JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });

  it("a pasted token as the bearer is not an access token: 401 invalid_token", async () => {
    const r = await post({ authorization: `Bearer ${kept}` });
    expect(r.status).toBe(401);
    expect(r.headers["WWW-Authenticate"]).toContain('error="invalid_token"');
  });

  it("a pasted token in X-Academorix-Connector is never read there: 401 with the challenge", async () => {
    const r = await post({ "x-academorix-connector": kept });
    expect(r.status).toBe(401);
    expect(r.headers["WWW-Authenticate"]).toContain("resource_metadata=");
  });
});
