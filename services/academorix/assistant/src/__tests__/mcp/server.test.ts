import {
  AI_CONNECTOR_AREA_SCOPES,
  AI_CONNECTOR_SCOPES,
  AI_CONNECTOR_TOOL_SCOPE,
  AI_NOTICE_VERSION,
  cardDataWithin,
  isMcpCard,
  MCP_APP_MIME_TYPE,
  MCP_CARD_KINDS,
  MCP_CARD_RESULT_META,
  MCP_CARD_URI,
  recordIdsIn,
} from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { withTenant } from "@academorix/db";
import { ai, config, safety, scheduling } from "~encore/clients";

import type { AuditInput } from "../../../../../platform/service-kit/audit";
import type { AuthData } from "../../../../../platform/service-kit/auth-data";
import { envConfig } from "../../../../../platform/service-kit/env-config";
import { authAs, idem } from "../../../../../platform/service-kit/testing";
import { oneOff, type OpsWorld } from "../../../../scheduling/src/__tests__/test-world";
import { careWorld, giveFamilyConsent } from "../../../../../care/safety/src/__tests__/test-world";
import { AthleteRow } from "../../../../people/src/database/entities/entities";
import { getOrm as peopleOrm } from "../../../../people/src/database/orm";
import {
  oauthIssuer,
  oauthResources,
} from "../../../../../id/identity/src/modules/identity/actions/oauth/config";
import type { OAuthIntrospection } from "../../../../../id/identity/src/modules/identity/actions/oauth/grants";
import { UNKNOWN_HANDLE } from "../../modules/chat/functions/turn.function";
import { tokenHash } from "../../modules/ai_consent/functions/approvals/outside-rule";
import { pressConfirmation } from "../../modules/chat/services/confirmations.service";
import { AssistantOutsideApprovalRow } from "../../database/entities/entities";
import { limitsDeps } from "../../modules/ai_consent/functions/limits";
import { getOrm } from "../../database/orm";
import { AI_KILL_MESSAGE } from "../../modules/ai_consent/functions/policy/limits-rule";
import {
  ARGUMENT_REFUSED,
  noTokenPassthrough,
} from "../../modules/ai_consent/functions/security/deputy-rules";
import { RESOURCE_NOT_FOUND } from "../../modules/ai_consent/functions/mcp/apps/resources";
import {
  BILLING_TOOL_SCOPE,
  MCP_TOOLS,
} from "../../modules/ai_consent/functions/mcp/billing-tools";
import {
  MCP_AGENT_TOOL_SCOPE,
  MCP_NEVER_TOOLS,
} from "../../modules/ai_consent/functions/mcp/catalogue";
import {
  mcpEndpointDeps,
  serveMcp,
  serveMetadata,
  type McpHttpResponse,
} from "../../modules/ai_consent/functions/mcp/endpoint";
import {
  MCP_AI_OFF,
  MCP_CLIENT_BLOCKED,
  MCP_RATE_LIMITED,
  MCP_SERVER_OFF,
} from "../../modules/ai_consent/functions/mcp/protocol";
import { mcpServerDeps } from "../../modules/ai_consent/functions/mcp/server";

/*
 * ACA-2725: the MCP server for outside assistants, over OAuth. The HTTP side is driven through
 * `serveMcp` exactly as the raw endpoint drives it. Identity's introspection is stood in for
 * (`mcpEndpointDeps.introspect`) so a test chooses the grant behind a token; one test goes through
 * the real introspection to prove the wiring refuses a token identity never issued.
 *
 * Two academies: A (the care world "mcp-a", its guardian's child has an AI yes) and B ("mcp-b").
 * The HIGH set: tenant isolation (a token for A calling for B), refusal paths (switch off, grant
 * revoked, scope missing, region unknown, consent missing), replay and self-approval, and the
 * safety-line denylist. Plus the done-when list: streamable HTTP, protocol versions, RFC 9728
 * metadata and the challenge, audience-bound tokens only and no passthrough, tools/list per
 * caller, prompts and instructions.
 */

type Caller = AuthData & { tenantID: string; userID: string };

let A: OpsWorld;
let B: OpsWorld;
let sessionA = "";
let sessionB = "";
let n = 0;
const RESOURCE = () => oauthResources(envConfig())[0] ?? "";
const HOST = () => new URL(RESOURCE()).host;
const TOKEN = "fake-access-token.test-token.sig";

const realIntrospect = mcpEndpointDeps.introspect;
const realFlag = mcpEndpointDeps.flagOn;
const realAudit = mcpServerDeps.audit;
const realAiOff = mcpServerDeps.aiOff;
const realResidency = mcpServerDeps.residency;
const realClientBlock = mcpServerDeps.clientBlock;
const realTakeLimit = mcpServerDeps.takeLimit;
const audits: AuditInput[] = [];
const introspectCalls: { token: string; resource: string }[] = [];

const caller = (a: AuthData): Caller => {
  if (!a.tenantID || !a.userID) throw new Error("not signed in to an academy");
  return { ...a, tenantID: a.tenantID, userID: a.userID };
};

/** Identity's answer for a live grant of `who` in their own academy. */
function live(
  who: AuthData,
  scopes: readonly string[],
  grantId = "oag_test_a",
): OAuthIntrospection {
  const c = caller(who);
  return {
    active: true,
    refusal: null,
    userId: c.userID,
    tenantId: c.tenantID,
    grantId,
    clientId: "https://claude.ai/oauth/client.json",
    clientOrigins: ["https://claude.ai"],
    scopes: [...scopes],
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    authData: c,
    writeStepUp: { required: false, minutes: 15, strong: false },
  };
}

const inactive = (refusal: OAuthIntrospection["refusal"]): OAuthIntrospection => ({
  active: false,
  refusal,
  userId: null,
  tenantId: null,
  grantId: null,
  clientId: null,
  clientOrigins: [],
  scopes: [],
  expiresAt: null,
  authData: null,
  writeStepUp: null,
});

/** The grant behind TOKEN for the next requests. */
let grant: OAuthIntrospection;

function post(
  msg: unknown,
  headers: Record<string, string> = {},
  opts: { method?: string; url?: string; raw?: string } = {},
): Promise<McpHttpResponse> {
  return serveMcp({
    method: opts.method ?? "POST",
    url: opts.url ?? "/mcp",
    headers: {
      host: HOST(),
      authorization: `Bearer ${TOKEN}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: async () => opts.raw ?? JSON.stringify(msg),
  });
}

const rpc = (method: string, params?: Record<string, unknown>, headers?: Record<string, string>) =>
  post({ jsonrpc: "2.0", id: ++n, method, ...(params ? { params } : {}) }, headers);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The JSON-RPC result of a 200 answer. */
function resultOf(r: McpHttpResponse): Record<string, unknown> {
  expect(r.status).toBe(200);
  const body: unknown = JSON.parse(r.body);
  if (!isRecord(body) || !isRecord(body.result)) throw new Error(`no result: ${r.body}`);
  return body.result;
}

function errorOf(r: McpHttpResponse): { code: number; message: string } {
  const body: unknown = JSON.parse(r.body);
  if (!isRecord(body) || !isRecord(body.error)) throw new Error(`no error: ${r.body}`);
  return { code: Number(body.error.code), message: String(body.error.message) };
}

const names = (result: Record<string, unknown>, key: "tools" | "prompts"): string[] => {
  const list = result[key];
  return Array.isArray(list) ? list.map((t: unknown) => String(isRecord(t) ? t.name : "")) : [];
};

interface CallResult {
  isError: boolean;
  text: string;
  structured: Record<string, unknown>;
}

async function call(name: string, args: Record<string, unknown>): Promise<CallResult> {
  const r = resultOf(await rpc("tools/call", { name, arguments: args }));
  const content = Array.isArray(r.content) ? r.content : [];
  const first: unknown = content[0];
  return {
    isError: r.isError === true,
    text: isRecord(first) ? String(first.text) : "",
    structured: isRecord(r.structuredContent) ? r.structuredContent : {},
  };
}

const tokenOf = (r: CallResult): string => {
  const t = r.structured.confirmationToken;
  if (typeof t !== "string" || !t) throw new Error("no confirmation token");
  return t;
};

const aiSwitch = (w: OpsWorld, enabled: boolean) =>
  ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: w.owner },
  );

const aiConsent = async (w: OpsWorld, granted: boolean) => {
  await giveFamilyConsent(w.guardian);
  const athleteId = w.u10.athletes[0];
  if (!athleteId) throw new Error("no athlete");
  return safety.setConsent(
    { idempotencyKey: idem(), athleteId, kind: "ai", granted },
    { authData: w.guardian },
  );
};

/**
 * ACA-3134: the guardian's child as people keeps it. The ops world links the guardian in people
 * (`linkFamily`) but its athletes are synthetic ids with no people row, so `people.family` (what
 * the `children` tool reads) answered no children and the sealed-handle isolation test had no
 * handle to try. One active row per world, same id, at the academy root (an unplaced athlete).
 */
const peopleChild = async (w: OpsWorld) => {
  const athleteId = w.u10.athletes[0];
  if (!athleteId) throw new Error("no athlete");
  const now = new Date();
  await withTenant(await peopleOrm(), { tenantID: w.tenantId }, async (em) => {
    if (await em.findOne(AthleteRow, { id: athleteId } as never, { filters: { scope: false } }))
      return;
    em.create(AthleteRow, {
      id: athleteId as never,
      tenantId: w.tenantId as never,
      scopeId: w.rootScopeId as never,
      scopePath: w.rootPath,
      firstName: "Adam",
      lastName: "Haddad",
      dateOfBirth: `${now.getUTCFullYear() - 9}-01-15`,
      gender: "male",
      photoUrl: null,
      status: "active",
      personId: null,
      medicalNotes: null,
      userId: null,
      payerUserId: null,
      createdBy: null,
      createdAt: now,
      updatedAt: now,
    });
    await em.flush();
  });
};

const bookable = async (w: OpsWorld, day: number) => {
  const id = await oneOff(w, day, "17:00");
  await scheduling.setSessionBooking(
    { idempotencyKey: idem(), id, bookable: true, capacity: 4 },
    { authData: w.owner },
  );
  return id;
};

beforeAll(async () => {
  A = await careWorld("mcp-a");
  B = await careWorld("mcp-b");
  for (const w of [A, B]) {
    await peopleChild(w);
    await aiConsent(w, true);
    await aiSwitch(w, true);
  }
  sessionA = await bookable(A, 3);
  sessionB = await bookable(B, 3);
  mcpEndpointDeps.introspect = async (token, resource) => {
    introspectCalls.push({ token, resource });
    return grant;
  };
  mcpEndpointDeps.flagOn = async () => true;
  mcpServerDeps.audit = async (_a, input) => {
    audits.push(input);
  };
});

afterAll(() => {
  mcpEndpointDeps.introspect = realIntrospect;
  mcpEndpointDeps.flagOn = realFlag;
  mcpServerDeps.audit = realAudit;
  mcpServerDeps.aiOff = realAiOff;
  mcpServerDeps.residency = realResidency;
  mcpServerDeps.clientBlock = realClientBlock;
  mcpServerDeps.takeLimit = realTakeLimit;
});

beforeEach(() => {
  grant = live(A.guardian, AI_CONNECTOR_SCOPES);
  audits.length = 0;
  introspectCalls.length = 0;
});

describe("streamable HTTP and the protocol versions", () => {
  it("initializes with the version asked for when it is ours, else 2025-06-18", async () => {
    const latest = resultOf(await rpc("initialize", { protocolVersion: "2025-11-25" }));
    expect(latest.protocolVersion).toBe("2025-11-25");
    expect(latest.capabilities).toEqual({
      tools: { listChanged: false },
      prompts: { listChanged: false },
    });
    expect(latest.serverInfo).toMatchObject({ name: "academorix" });
    expect(String(latest.instructions)).toMatch(/never from a tool argument/);
    const old = resultOf(await rpc("initialize", { protocolVersion: "2024-11-05" }));
    expect(old.protocolVersion).toBe("2025-06-18");
  });

  it("refuses an MCP-Protocol-Version it doesn't speak", async () => {
    const r = await rpc("ping", undefined, { "mcp-protocol-version": "2024-11-05" });
    expect(r.status).toBe(400);
    const ok = await rpc("ping", undefined, { "mcp-protocol-version": "2025-11-25" });
    expect(ok.status).toBe(200);
  });

  it("accepts notifications and client responses with 202 and no body", async () => {
    const note = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(note.status).toBe(202);
    expect(note.body).toBe("");
    const resp = await post({ jsonrpc: "2.0", id: 9, result: {} });
    expect(resp.status).toBe(202);
  });

  it("offers no stream and no sessions: GET and DELETE are 405", async () => {
    for (const method of ["GET", "DELETE", "PUT"]) {
      const r = await post({}, {}, { method });
      expect(r.status, method).toBe(405);
      expect(r.headers.Allow).toBe("POST");
    }
  });

  it("refuses batches, bad JSON, a body that isn't JSON and an oversized body", async () => {
    expect((await post([{ jsonrpc: "2.0", id: 1, method: "ping" }])).status).toBe(400);
    expect((await post(null, {}, { raw: "{nope" })).status).toBe(400);
    expect((await post({}, { "content-type": "text/plain" })).status).toBe(415);
    expect((await post(null, {}, { raw: `"${"x".repeat(70_000)}"` })).status).toBe(413);
  });

  it("an unknown method is method not found", async () => {
    // resources/list is served since 5c9e7d4da9 (MCP Apps cards; an empty list while
    // ai.mcp.apps is off): an MCP method this server does not serve stands in for it.
    expect(errorOf(await rpc("completion/complete")).code).toBe(-32601);
  });
});

describe("OAuth: RFC 9728 metadata, the challenge, audience-bound tokens only", () => {
  it("publishes protected-resource metadata naming the authorization server", () => {
    const r = serveMetadata({ host: HOST() });
    expect(r.status).toBe(200);
    const meta: unknown = JSON.parse(r.body);
    expect(meta).toMatchObject({
      resource: RESOURCE(),
      authorization_servers: [oauthIssuer(envConfig())],
      bearer_methods_supported: ["header"],
    });
    // ACA-3133: the metadata offers the v2 area scopes only (identity's oauthScopeCatalogue); the v1
    // scopes stay valid on old grants but are "never offered by v2" (domain ai-connector-scopes).
    expect(isRecord(meta) && meta.scopes_supported).toEqual([...AI_CONNECTOR_AREA_SCOPES]);
  });

  it("answers a request without a token with 401 and the challenge", async () => {
    const r = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { authorization: "" });
    expect(r.status).toBe(401);
    expect(r.headers["WWW-Authenticate"]).toMatch(
      /^Bearer resource_metadata=".*\/\.well-known\/oauth-protected-resource\/mcp", scope="/,
    );
    expect(introspectCalls).toHaveLength(0);
  });

  it("never reads a session cookie, a pasted connector token or a query-string token", async () => {
    const cookie = await post(
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      {
        authorization: "",
        cookie: "better-auth.session_token=abc",
        "x-academorix-connector": "act_x",
      },
    );
    expect(cookie.status).toBe(401);
    const query = await post(
      { jsonrpc: "2.0", id: 1, method: "ping" },
      {},
      { url: "/mcp?access_token=abc" },
    );
    expect(query.status).toBe(400);
    expect(introspectCalls).toHaveLength(0);
  });

  it("asks identity about exactly the resource the request arrived at", async () => {
    await rpc("ping");
    expect(introspectCalls).toEqual([{ token: TOKEN, resource: RESOURCE() }]);
    introspectCalls.length = 0;
    await rpc("ping", undefined, { host: "evil.example" });
    expect(introspectCalls[0]?.resource).toBe(RESOURCE());
  });

  it("refuses a token identity doesn't accept: 401 invalid_token with the challenge", async () => {
    for (const refusal of [
      "invalid_token",
      "wrong_audience",
      "token_revoked",
      "grant_revoked",
      "grant_expired",
      "not_member",
      "wrong_academy",
      "switch_off",
      "region_unknown",
      "consent_missing",
    ] as const) {
      grant = inactive(refusal);
      const r = await rpc("tools/list");
      expect(r.status, refusal).toBe(401);
      expect(r.headers["WWW-Authenticate"], refusal).toContain('error="invalid_token"');
      expect(r.body).not.toContain("tools");
    }
  });

  it("the real introspection refuses a token identity never issued", async () => {
    mcpEndpointDeps.introspect = realIntrospect;
    try {
      const r = await rpc("tools/list");
      expect(r.status).toBe(401);
      expect(r.headers["WWW-Authenticate"]).toContain('error="invalid_token"');
    } finally {
      mcpEndpointDeps.introspect = async (token, resource) => {
        introspectCalls.push({ token, resource });
        return grant;
      };
    }
  });

  it("refuses an Origin that could be DNS rebinding", async () => {
    expect((await rpc("ping", undefined, { origin: "null" })).status).toBe(403);
    expect((await rpc("ping", undefined, { origin: "http://evil.example" })).status).toBe(403);
    expect((await rpc("ping", undefined, { origin: "https://claude.ai" })).status).toBe(200);
  });

  it("never sends the client's token anywhere but the introspection (no passthrough)", async () => {
    await call("child_balances", {});
    const answer = await rpc("tools/list");
    expect(noTokenPassthrough(TOKEN, { body: answer.body, headers: answer.headers })).toBe(true);
    expect(noTokenPassthrough(TOKEN, { body: JSON.stringify(audits) })).toBe(true);
  });
});

describe("tenant isolation: a token for academy A calling for academy B", () => {
  it("reads academy A only, whatever the request says about B", async () => {
    const plain = JSON.stringify(
      resultOf(await rpc("tools/call", { name: "child_balances", arguments: {} })),
    );
    // A tenant hint, a scope header and a tenant in the params change nothing: the grant decides.
    const hinted = await post(
      {
        jsonrpc: "2.0",
        id: ++n,
        method: "tools/call",
        params: { name: "child_balances", arguments: {}, tenantId: B.tenantId },
      },
      { "x-tenant-hint": B.tenantId, "x-scope-path": B.rootPath, "x-academy": B.tenantId },
    );
    const text = JSON.stringify(resultOf(hinted));
    expect(text.replace(/"id":\d+/, "")).toBe(plain.replace(/"id":\d+/, ""));
    expect(text).not.toContain(B.tenantId);
    // The tools ran as A's member: the session the server built is the grant's.
    expect(audits.every((x) => x.target?.id === "oag_test_a")).toBe(true);
  });

  it("refuses a tool argument that names academy B", async () => {
    for (const extra of [
      { tenantId: B.tenantId },
      { academyId: B.tenantId },
      { tenant_id: B.tenantId },
      { scopePath: B.rootPath },
      { organisationId: "org_x" },
    ]) {
      const r = await call("booking_quote", {
        sessionId: sessionA,
        athleteId: A.u10.athletes[0],
        ...extra,
      });
      expect(r.isError, JSON.stringify(extra)).toBe(true);
      expect(r.text).toBe(ARGUMENT_REFUSED);
    }
    expect(audits.some((x) => x.action === "assistant.mcp_tool_refused")).toBe(true);
  });

  it("academy B's session and child are not found with A's token", async () => {
    const theirs = await call("booking_quote", {
      sessionId: sessionB,
      athleteId: B.u10.athletes[0],
    });
    expect(theirs.isError).toBe(true);
    const preview = await call("book_session", {
      sessionId: sessionB,
      athleteId: B.u10.athletes[0],
    });
    expect(preview.isError).toBe(true);
    expect(preview.structured.confirmationToken).toBeUndefined();
  });

  it("an introspection whose member isn't the grant's academy is refused", async () => {
    grant = { ...live(A.guardian, AI_CONNECTOR_SCOPES), tenantId: B.tenantId };
    const r = await rpc("tools/list");
    expect(r.status).toBe(401);
    grant = { ...live(A.guardian, AI_CONNECTOR_SCOPES), userId: caller(B.guardian).userID };
    expect((await rpc("tools/list")).status).toBe(401);
    grant = {
      ...live(A.guardian, AI_CONNECTOR_SCOPES),
      authData: { ...caller(A.guardian), operator: true },
    };
    expect((await rpc("tools/list")).status).toBe(401);
  });

  it("a record handle shown to A's grant resolves to nothing for B's (sealed handles)", async () => {
    const scopes = ["family.read", "people.read"];
    grant = live(A.guardian, scopes, "oag_test_a");
    const kids = await call("children", {});
    const shown = JSON.stringify(kids.structured);
    expect(kids.isError, shown).toBe(false);
    // Record ids never leave the server: the client sees sealed handles only.
    expect(shown).not.toContain("ath_");
    expect(shown).not.toContain(String(A.u10.athletes[0]));
    // ACA-3134: no handle means nothing below is proven, so zero handles is a failure, never a pass.
    const handles = shown.match(/h_[A-Za-z0-9_-]{16}/g) ?? [];
    expect(handles.length, `children answered no sealed handle: ${shown}`).toBeGreaterThan(0);
    const h = handles[0] ?? "";
    // The owner (the grant that was shown it) opens their own handle.
    const own = await call("athlete_summary", { athlete: h });
    expect(own.text).not.toBe(UNKNOWN_HANDLE);
    // A made-up handle and an altered copy of A's are nothing: the reference for "not found".
    const madeUp = await call("athlete_summary", { athlete: "h_AAAAAAAAAAAAAAAA" });
    expect(madeUp).toMatchObject({ isError: true, text: UNKNOWN_HANDLE });
    const altered = `${h.slice(0, -1)}${h.endsWith("A") ? "B" : "A"}`;
    expect(await call("athlete_summary", { athlete: altered })).toEqual(madeUp);
    // Every other grant gets exactly the made-up answer for A's real handle (no existence leak):
    // another member of academy A, the same guardian through another app's grant, academy B.
    for (const other of [
      live(A.otherGuardian, scopes, "oag_test_a_member_2"),
      live(A.guardian, scopes, "oag_test_a_other_app"),
      live(B.guardian, scopes, "oag_test_b"),
    ]) {
      grant = other;
      const theirs = await call("athlete_summary", { athlete: h });
      expect(theirs, `${other.grantId}`).toEqual(madeUp);
    }
    // And the handle still opens for its owner afterwards: the refusals were not a broken store.
    grant = live(A.guardian, scopes, "oag_test_a");
    expect((await call("athlete_summary", { athlete: h })).text).not.toBe(UNKNOWN_HANDLE);
  });
});

describe("tools/list per caller", () => {
  it("lists what the grant's scopes cover, for this person", async () => {
    // ACA-3133: family.read covers billing.read + athletes.read, so the family tools reading those
    // (children, billing_overview) are listed; family_week needs schedule.read and is not.
    grant = live(A.guardian, ["family.read"]);
    expect(names(resultOf(await rpc("tools/list")), "tools")).toEqual([
      "child_balances",
      "explain_charges",
      "booking_quote",
      "children",
      "billing_overview",
    ]);
    grant = live(A.guardian, AI_CONNECTOR_SCOPES);
    const all = names(resultOf(await rpc("tools/list")), "tools");
    expect(all.slice(0, MCP_TOOLS.length)).toEqual(MCP_TOOLS.map((t) => t.name));
    expect(all).toContain("family_week");
  });

  it("family_week needs schedule.read: a family.read-only grant is refused it (ACA-3133)", async () => {
    grant = live(A.guardian, ["family.read"]);
    const refused = await rpc("tools/call", { name: "family_week", arguments: {} });
    expect(refused.status).toBe(403);
    const challenge = refused.headers["WWW-Authenticate"] ?? "";
    expect(challenge).toContain('error="insufficient_scope"');
    expect(challenge).toContain("schedule.read");
    expect(refused.body).not.toContain("structuredContent");
    expect(refused.body).not.toContain(String(A.u10.athletes[0]));
    expect(audits.at(-1)).toMatchObject({ action: "assistant.mcp_tool_refused" });
    expect(names(resultOf(await rpc("prompts/list")), "prompts")).not.toContain("family_week");

    grant = live(A.guardian, ["family.read", "schedule.read"]);
    expect(names(resultOf(await rpc("tools/list")), "tools")).toContain("family_week");
    const week = await call("family_week", {});
    expect(week.isError).toBe(false);
  });

  it("a staff member is never offered a guardian's tools, whatever the grant holds", async () => {
    grant = live(A.coach, AI_CONNECTOR_SCOPES);
    const listed = names(resultOf(await rpc("tools/list")), "tools");
    for (const t of MCP_TOOLS) expect(listed).not.toContain(t.name);
  });

  it("the academy's switch takes a hand-written tool away (ai.academy.tools)", async () => {
    const real = mcpServerDeps.policy;
    mcpServerDeps.policy = async () => ({ on: [], off: ["book_session"] });
    try {
      const listed = names(resultOf(await rpc("tools/list")), "tools");
      expect(listed).not.toContain("book_session");
      const r = await call("book_session", { sessionId: sessionA, athleteId: A.u10.athletes[0] });
      expect(r.isError).toBe(true);
      expect(r.structured.confirmationToken).toBeUndefined();
    } finally {
      mcpServerDeps.policy = real;
    }
  });

  it("an academy policy the settings service can't answer lists nothing", async () => {
    const real = mcpServerDeps.policy;
    mcpServerDeps.policy = async () => null;
    try {
      expect(names(resultOf(await rpc("tools/list")), "tools")).toEqual([]);
    } finally {
      mcpServerDeps.policy = real;
    }
  });

  it("never lists a tool on the never list, whatever the grant and the person hold", async () => {
    const every = [...AI_CONNECTOR_SCOPES, ...Object.values(MCP_AGENT_TOOL_SCOPE)];
    for (const who of [A.guardian, A.coach, A.headCoach, A.owner, A.frontDesk]) {
      grant = live(who, every);
      const listed = names(resultOf(await rpc("tools/list")), "tools");
      for (const never of MCP_NEVER_TOOLS) expect(listed, never).not.toContain(never);
      for (const t of listed)
        expect(t).not.toMatch(/medical|safeguard|pickup|payroll|message|export|refund|delete/);
    }
  });

  it("my_goals is an in-app tool only: never listed, never callable, whatever the grant (ACA-3133)", async () => {
    const every = [...AI_CONNECTOR_SCOPES, ...Object.values(MCP_AGENT_TOOL_SCOPE)];
    for (const who of [A.guardian, A.coach, A.owner]) {
      grant = live(who, every);
      expect(names(resultOf(await rpc("tools/list")), "tools")).not.toContain("my_goals");
      const r = await rpc("tools/call", { name: "my_goals", arguments: {} });
      expect(r.body).not.toContain("structuredContent");
      expect(errorOf(r).code).toBe(-32602);
    }
  });

  it("each billing tool's scope is the domain's connector scope", () => {
    for (const t of MCP_TOOLS)
      expect(BILLING_TOOL_SCOPE[t.name]).toBe(AI_CONNECTOR_TOOL_SCOPE[t.name]);
  });
});

describe("refusal paths", () => {
  it("switch off: ai.mcp.server off for the academy is 403", async () => {
    mcpEndpointDeps.flagOn = async () => false;
    try {
      const r = await rpc("tools/list");
      expect(r.status).toBe(403);
      expect(errorOf(r).code).toBe(MCP_SERVER_OFF);
    } finally {
      mcpEndpointDeps.flagOn = async () => true;
    }
  });

  it("switch off: the academy's AI switch off refuses every message but ping", async () => {
    await aiSwitch(A, false);
    try {
      expect(errorOf(await rpc("tools/list")).code).toBe(-32003);
      expect(resultOf(await rpc("ping"))).toEqual({});
    } finally {
      await aiSwitch(A, true);
    }
  });

  it("scope missing: a call outside the grant's scopes is 403 insufficient_scope (step-up)", async () => {
    grant = live(A.guardian, ["family.read"]);
    const r = await rpc("tools/call", {
      name: "book_session",
      arguments: { sessionId: sessionA, athleteId: A.u10.athletes[0] },
    });
    expect(r.status).toBe(403);
    const challenge = r.headers["WWW-Authenticate"] ?? "";
    expect(challenge).toContain('error="insufficient_scope"');
    expect(challenge).toContain("family.book");
    expect(audits.at(-1)).toMatchObject({ action: "assistant.mcp_tool_refused" });
  });

  it("consent missing: a child without an AI yes is refused and never previewed", async () => {
    await aiConsent(A, false);
    try {
      const r = await call("book_session", { sessionId: sessionA, athleteId: A.u10.athletes[0] });
      expect(r.isError).toBe(true);
      expect(r.structured.confirmationToken).toBeUndefined();
    } finally {
      await aiConsent(A, true);
    }
  });

  it("region unknown and grant revoked are the introspection's refusals: 401", async () => {
    for (const refusal of ["region_unknown", "grant_revoked"] as const) {
      grant = inactive(refusal);
      expect((await callStatus()).status, refusal).toBe(401);
    }
  });
});

/** A tools/call's answer (for refusals that never reach a result). */
const callStatus = () => rpc("tools/call", { name: "child_balances", arguments: {} });

describe("replay and self-approval (threat SA / RP)", () => {
  it("books only after the person's press in Academorix, once", async () => {
    const args = { sessionId: sessionA, athleteId: A.u10.athletes[0] };
    const preview = await call("book_session", args);
    expect(preview.structured.needsConfirmation).toBe(true);
    const token = tokenOf(preview);
    // The model carrying its own token back is not the person's yes.
    const self = await call("book_session", { ...args, confirmationToken: token });
    expect(self.structured.needsConfirmation).toBe(true);
    expect(self.text).not.toMatch(/^Booked/);
    const g = caller(A.guardian);
    for (const source of ["tool_input", "chat_text", "model_text", "channel_text", "approved"])
      expect(await pressConfirmation(g, token, source), source).toBe(false);
    // Another academy's person can't press it.
    expect(await pressConfirmation(caller(B.guardian), token, "in_app_press")).toBe(false);
    expect(await pressConfirmation(g, token, "in_app_press")).toBe(true);
    const done = await call("book_session", { ...args, confirmationToken: token });
    expect(done.text).toMatch(/^Booked/);
    // Replayed: the token is spent, so the same call only previews again.
    const again = await call("book_session", { ...args, confirmationToken: token });
    expect(again.structured.needsConfirmation).toBe(true);
    expect(again.text).not.toMatch(/^Booked/);
  });

  it("another person's grant can't use someone's approved token", async () => {
    const later = await bookable(A, 6);
    const args = { sessionId: later, athleteId: A.u10.athletes[0] };
    const preview = await call("book_session", args);
    const token = tokenOf(preview);
    expect(await pressConfirmation(caller(A.guardian), token, "in_app_press")).toBe(true);
    grant = live(A.otherGuardian, AI_CONNECTOR_SCOPES, "oag_test_other");
    const stolen = await call("book_session", { ...args, confirmationToken: token });
    expect(stolen.text).not.toMatch(/^Booked/);
    expect(
      (await scheduling.sessionBookings({ id: later }, { authData: A.guardian })).bookings,
    ).toHaveLength(0);
  });

  it("audits every call with the tool and the grant only, never an argument", async () => {
    await call("booking_quote", { sessionId: sessionA, athleteId: A.u10.athletes[0] });
    const last = audits.at(-1);
    expect(last).toMatchObject({
      action: "assistant.mcp_tool_called",
      target: { type: "oauth_grant", id: "oag_test_a" },
    });
    expect(JSON.stringify(last)).not.toContain(sessionA);
    expect(JSON.stringify(last)).not.toContain(String(A.u10.athletes[0]));
  });
});

describe("prompts and instructions", () => {
  it("lists the playbooks this person can run and renders one", async () => {
    const listed = names(resultOf(await rpc("prompts/list")), "prompts");
    // The default grant holds every scope, schedule.read included, so family_week's playbook is in.
    expect(listed).toEqual(["explain_my_bill", "book_or_cancel_session", "family_week"]);
    const got = resultOf(
      await rpc("prompts/get", {
        name: "explain_my_bill",
        arguments: { invoiceNumber: "INV-0042" },
      }),
    );
    expect(JSON.stringify(got.messages)).toContain("INV-0042");
    expect(errorOf(await rpc("prompts/get", { name: "chase_overdue_invoices" })).code).toBe(-32602);
  });

  it("a staff member's grant never sees the guardian's playbooks", async () => {
    grant = live(A.coach, AI_CONNECTOR_SCOPES);
    const listed = names(resultOf(await rpc("prompts/list")), "prompts");
    expect(listed).not.toContain("explain_my_bill");
  });
});

describe("MCP Apps cards (ACA-2727)", () => {
  const realApps = mcpServerDeps.appsOn;
  afterEach(() => {
    mcpServerDeps.appsOn = realApps;
  });

  const toolsOf = (r: Record<string, unknown>): Record<string, unknown>[] =>
    Array.isArray(r.tools) ? r.tools.filter(isRecord) : [];

  const cardUri = (t: Record<string, unknown> | undefined): unknown =>
    isRecord(t?._meta) && isRecord(t._meta.ui) ? t._meta.ui.resourceUri : undefined;

  async function carded(name: string, args: Record<string, unknown>) {
    const r = resultOf(await rpc("tools/call", { name, arguments: args }));
    const content = Array.isArray(r.content)
      ? r.content.filter(isRecord).map((c) => ({ type: String(c.type), text: String(c.text) }))
      : [];
    const source = { content, structuredContent: r.structuredContent };
    const card = isRecord(r._meta) ? r._meta[MCP_CARD_RESULT_META] : undefined;
    return { r, source, card };
  }

  it("is off unless the academy switched it on: the real flag answers no for academy A", async () => {
    expect(await realApps(caller(A.guardian))).toBe(false);
  });

  it("off: no tool names a card, no resources, a read is not found, no result carries a card", async () => {
    mcpServerDeps.appsOn = async () => false;
    const init = resultOf(await rpc("initialize", { protocolVersion: "2025-11-25" }));
    expect(init.capabilities).toEqual({
      tools: { listChanged: false },
      prompts: { listChanged: false },
    });
    expect(toolsOf(resultOf(await rpc("tools/list"))).every((t) => t._meta === undefined)).toBe(
      true,
    );
    expect(resultOf(await rpc("resources/list")).resources).toEqual([]);
    expect(errorOf(await rpc("resources/read", { uri: "ui://academorix/table" })).code).toBe(
      RESOURCE_NOT_FOUND,
    );
    const { r } = await carded("child_balances", {});
    expect(r._meta).toBeUndefined();
  });

  it("on: resources are advertised, the opted-in tools and every write name their card", async () => {
    mcpServerDeps.appsOn = async () => true;
    const init = resultOf(await rpc("initialize", { protocolVersion: "2025-11-25" }));
    expect(init.capabilities).toMatchObject({ resources: { listChanged: false } });
    const tools = toolsOf(resultOf(await rpc("tools/list")));
    const byName = (name: string) => tools.find((t) => t.name === name);
    expect(cardUri(byName("child_balances"))).toBe("ui://academorix/table");
    expect(cardUri(byName("explain_charges"))).toBe("ui://academorix/table");
    expect(cardUri(byName("book_session"))).toBe("ui://academorix/approval");
    expect(cardUri(byName("cancel_booking"))).toBe("ui://academorix/approval");
    expect(cardUri(byName("booking_quote"))).toBeUndefined();
    // The card can call no tool: every card tool is visible to the model only.
    const visibility = tools.flatMap((t) =>
      isRecord(t._meta) && isRecord(t._meta.ui) ? [JSON.stringify(t._meta.ui.visibility)] : [],
    );
    expect(visibility.length).toBeGreaterThan(0);
    expect(new Set(visibility)).toEqual(new Set(['["model"]']));
  });

  it("on: the four cards are listed and read as the data-free bundles", async () => {
    mcpServerDeps.appsOn = async () => true;
    const list = resultOf(await rpc("resources/list")).resources;
    expect(
      Array.isArray(list) ? list.map((x: unknown) => (isRecord(x) ? x.uri : null)) : [],
    ).toEqual(MCP_CARD_KINDS.map((k) => MCP_CARD_URI[k]));
    const read = resultOf(await rpc("resources/read", { uri: "ui://academorix/table" }));
    const first: unknown = Array.isArray(read.contents) ? read.contents[0] : undefined;
    expect(isRecord(first) && first.mimeType).toBe(MCP_APP_MIME_TYPE);
    const html = isRecord(first) ? String(first.text) : "";
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("connect-src 'none'");
    expect(html).not.toContain(A.tenantId);
    expect(errorOf(await rpc("resources/read", { uri: "ui://academorix/../secrets" })).code).toBe(
      RESOURCE_NOT_FOUND,
    );
    expect(resultOf(await rpc("resources/templates/list")).resourceTemplates).toEqual([]);
  });

  it("on: a read's card is built from that result alone, with no record id", async () => {
    mcpServerDeps.appsOn = async () => true;
    const { source, card } = await carded("child_balances", {});
    expect(isMcpCard(card)).toBe(true);
    if (!isMcpCard(card)) return;
    expect(card.kind).toBe("table");
    expect(cardDataWithin(card, source)).toBe(true);
    expect(recordIdsIn(card)).toEqual([]);
    expect(JSON.stringify(card)).not.toContain(String(A.u10.athletes[0]));
  });

  it("on: a write's card previews only, never carries the token, and approves nothing", async () => {
    mcpServerDeps.appsOn = async () => true;
    const later = await bookable(A, 9);
    const args = { sessionId: later, athleteId: A.u10.athletes[0] };
    const first = await carded("book_session", args);
    expect(isMcpCard(first.card) && first.card.kind === "approval" && first.card.state).toBe(
      "waiting",
    );
    const token = first.r.structuredContent;
    const t = isRecord(token) ? String(token.confirmationToken) : "";
    expect(t).not.toBe("");
    expect(JSON.stringify(first.card)).not.toContain(t);
    expect(recordIdsIn(first.card)).toEqual([]);
    // Drawing the card is not the person's press: the same call is still only a preview.
    const again = await carded("book_session", { ...args, confirmationToken: t });
    expect(isMcpCard(again.card) && again.card.kind === "approval" && again.card.state).toBe(
      "waiting",
    );
    expect(
      (await scheduling.sessionBookings({ id: later }, { authData: A.guardian })).bookings,
    ).toHaveLength(0);
    // After the press in Academorix the card says done and names no booking.
    expect(await pressConfirmation(caller(A.guardian), t, "in_app_press")).toBe(true);
    const done = await carded("book_session", { ...args, confirmationToken: t });
    expect(done.card).toEqual({ kind: "approval", state: "done", title: null, lines: [] });
  });

  it("tenant isolation: B's grant gets a card of B's result only, never A's records", async () => {
    mcpServerDeps.appsOn = async () => true;
    grant = live(B.guardian, AI_CONNECTOR_SCOPES, "oag_test_b");
    const b = await carded("child_balances", {});
    expect(isMcpCard(b.card)).toBe(true);
    if (!isMcpCard(b.card)) return;
    expect(cardDataWithin(b.card, b.source)).toBe(true);
    const text = JSON.stringify(b.r);
    expect(text).not.toContain(String(A.u10.athletes[0]));
    expect(text).not.toContain(A.tenantId);
  });

  it("a refused call carries no card", async () => {
    mcpServerDeps.appsOn = async () => true;
    grant = live(A.guardian, ["schedule.read"]);
    const r = await rpc("tools/call", { name: "child_balances", arguments: {} });
    expect(r.status).toBe(403);
    expect(r.body).not.toContain(MCP_CARD_RESULT_META);
  });
});

describe("W2 controls on the OAuth server (ACA-2726 merge: ACA-2746, ACA-2747, ACA-2723)", () => {
  afterEach(() => {
    mcpServerDeps.aiOff = realAiOff;
    mcpServerDeps.residency = realResidency;
    mcpServerDeps.clientBlock = realClientBlock;
    mcpServerDeps.takeLimit = realTakeLimit;
  });

  const called = () => audits.filter((x) => x.action === "assistant.mcp_tool_called");

  it("kill switch 1: the platform's ai.engine off answers its fixed words; ping still answers", async () => {
    mcpServerDeps.aiOff = async () => "platform";
    expect(errorOf(await rpc("tools/list"))).toEqual({
      code: MCP_AI_OFF,
      message: AI_KILL_MESSAGE.platform,
    });
    expect(errorOf(await callStatus())).toEqual({
      code: MCP_AI_OFF,
      message: AI_KILL_MESSAGE.platform,
    });
    expect(resultOf(await rpc("ping"))).toEqual({});
    expect(called()).toHaveLength(0);
  });

  it("kill switch 2: the academy's own switch off answers the academy's words (real read)", async () => {
    await aiSwitch(A, false);
    try {
      expect(errorOf(await rpc("tools/list"))).toEqual({
        code: MCP_AI_OFF,
        message: AI_KILL_MESSAGE.academy,
      });
    } finally {
      await aiSwitch(A, true);
    }
  });

  it("residency: a region not served here refuses every message but ping, before any tool runs", async () => {
    const seen: string[] = [];
    mcpServerDeps.residency = async (a) => {
      seen.push(a.tenantID);
      return "This academy's data isn't served here.";
    };
    expect(errorOf(await callStatus())).toEqual({
      code: MCP_AI_OFF,
      message: "This academy's data isn't served here.",
    });
    expect(errorOf(await rpc("initialize", { protocolVersion: "2025-06-18" })).code).toBe(
      MCP_AI_OFF,
    );
    expect(resultOf(await rpc("ping"))).toEqual({});
    // The grant's academy is the one judged, never one a request names.
    expect(new Set(seen)).toEqual(new Set([caller(A.guardian).tenantID]));
    expect(called()).toHaveLength(0);
  });

  it("residency: the real check serves the grant's academy in its own region", async () => {
    expect(await realResidency(caller(A.guardian))).toBeNull();
    expect((await call("child_balances", {})).isError).toBe(false);
  });

  it("kill switch 5: an app on the operator's block list is refused, judged by the grant's client", async () => {
    const asked: unknown[] = [];
    mcpServerDeps.clientBlock = async (client) => {
      asked.push(client);
      return "client";
    };
    expect(errorOf(await callStatus())).toEqual({
      code: MCP_CLIENT_BLOCKED,
      message: AI_KILL_MESSAGE.client,
    });
    expect(asked).toEqual([
      { clientId: grant.clientId, registered: true, origins: ["https://claude.ai"] },
    ]);
    expect(called()).toHaveLength(0);
  });

  it("ACA-2895: a client id the message or a header names is ignored; the grant's registered client is judged", async () => {
    const asked: unknown[] = [];
    mcpServerDeps.clientBlock = async (client) => {
      asked.push(client);
      return null;
    };
    await rpc(
      "tools/call",
      {
        name: "child_balances",
        arguments: {},
        _meta: { clientId: "oac_someoneelse", client_id: "claude" },
      },
      { "x-client-id": "oac_someoneelse", "mcp-client-id": "claude" },
    );
    expect(asked).toEqual([
      { clientId: grant.clientId, registered: true, origins: ["https://claude.ai"] },
    ]);
  });

  it("ACA-2895: a new registration from a blocked origin is refused and the refusal is audited with ids and counts", async () => {
    // A fresh client id from the same origin as the blocked app (the real rule, stubbed rows).
    grant = {
      ...live(A.guardian, AI_CONNECTOR_SCOPES),
      clientId: "oac_freshlyregistered000000",
      clientOrigins: ["https://claude.ai"],
    };
    const realBlocksFor = limitsDeps.blocksFor;
    limitsDeps.blocksFor = async () => [
      { clientId: "https://claude.ai/oauth/client.json", origins: ["https://claude.ai"] },
    ];
    try {
      expect(errorOf(await callStatus())).toEqual({
        code: MCP_CLIENT_BLOCKED,
        message: AI_KILL_MESSAGE.client,
      });
    } finally {
      limitsDeps.blocksFor = realBlocksFor;
    }
    const refused = audits.filter((x) => x.action === "assistant.ai_client_refused");
    expect(refused).toHaveLength(1);
    expect(refused[0]?.target).toMatchObject({ type: "oauth_grant", id: "oag_test_a" });
    expect(refused[0]?.changes).toEqual([
      { field: "clientId", after: "oac_freshlyregistered000000", class: "internal" },
      { field: "match", after: "origin", class: "internal" },
      { field: "surface", after: "mcp", class: "internal" },
      { field: "origins", after: 1, class: "internal" },
    ]);
    expect(JSON.stringify(refused)).not.toContain("https://claude.ai");
    expect(called()).toHaveLength(0);
  });

  it("limits: each tools/call is counted against the OAuth grant, the academy and the app", async () => {
    const counted: { tenant: string; grantId: string; client: unknown }[] = [];
    mcpServerDeps.takeLimit = async (a, grantId, client) => {
      counted.push({ tenant: a.tenantID, grantId, client });
      return { ok: true };
    };
    await rpc("tools/list");
    expect(counted).toHaveLength(0);
    expect((await call("child_balances", {})).isError).toBe(false);
    expect(counted).toEqual([
      {
        tenant: caller(A.guardian).tenantID,
        grantId: "oag_test_a",
        client: { clientId: grant.clientId, registered: true, origins: ["https://claude.ai"] },
      },
    ]);
  });

  it("limits: over an allowance nothing runs, nothing is recorded as a use, retryAfter is sent", async () => {
    mcpServerDeps.takeLimit = async () => ({
      ok: false,
      reason: "per_minute",
      subject: "grant",
      code: "assistant_ai_limit_per_minute",
      message: "Too many requests from this assistant. Try again in a minute.",
      retryAfter: 17,
    });
    const r = await callStatus();
    expect(r.status).toBe(200);
    const body: unknown = JSON.parse(r.body);
    expect(body).toMatchObject({
      error: { code: MCP_RATE_LIMITED, data: { retryAfter: 17 } },
    });
    expect(called()).toHaveLength(0);
  });

  describe("outside approvals for an OAuth grant (ai.approvals.outside on for A)", () => {
    const operator: AuthData = {
      ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
      secondFactor: "totp",
    };
    const outside = (value: boolean | null) =>
      config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "tenant",
          tenantId: A.tenantId,
          key: "ai.approvals.outside",
          value,
          reason: "test",
        },
        { authData: operator },
      );
    const rowFor = async (token: string) =>
      withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.findOne(AssistantOutsideApprovalRow, { tokenHash: tokenHash(token) }),
      );

    beforeAll(() => outside(true));
    afterAll(() => outside(null));

    it("a write opens one approval bound to the OAuth grant, with the academy's step-up", async () => {
      grant = { ...live(A.guardian, AI_CONNECTOR_SCOPES), writeStepUp: null };
      const day = await bookable(A, 5);
      const preview = await call("book_session", {
        sessionId: day,
        athleteId: A.u10.athletes[0],
      });
      expect(preview.structured.needsConfirmation).toBe(true);
      const row = await rowFor(tokenOf(preview));
      expect(row).not.toBeNull();
      expect(row?.oauthGrantId).toBe("oag_test_a");
      // Unread step-up counts as required: the host's form never approves, Academorix does.
      expect(row?.stepUpRequired).toBe(true);
      expect(row?.askerSession).toBeNull();
      expect(row?.state).toBe("pending");
    });

    it("a grant whose academy needs no write step-up still approves only in Academorix (no stream)", async () => {
      grant = live(A.guardian, AI_CONNECTOR_SCOPES);
      // Day 6 at 17:00 on Pitch 1 is already booked by the W4 test above (474b4f1666 joined the two
      // files): scheduling refuses the clash, so this one books a free day.
      const day = await bookable(A, 7);
      const args = { sessionId: day, athleteId: A.u10.athletes[0] };
      const preview = await call("book_session", args);
      const row = await rowFor(tokenOf(preview));
      expect(row?.stepUpRequired).toBe(false);
      // The model carrying its own token back is not the person's yes.
      const again = await call("book_session", { ...args, confirmationToken: tokenOf(preview) });
      expect(again.structured.needsConfirmation).toBe(true);
      expect(
        (await scheduling.sessionBookings({ id: day }, { authData: A.guardian })).bookings,
      ).toHaveLength(0);
    });
  });
});
