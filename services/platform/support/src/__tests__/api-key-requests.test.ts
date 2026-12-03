import { fromPublicId, newPublicId, uuidv7, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { cleanRecord } from "../modules/support/actions/api-key-requests.action";
import { getOrm } from "../database/orm";
import { supportWorld, type SupportWorld } from "../contracts/testing/test-world";

/*
 * ACA-949: the developer API's request log per key. Only an API key's own requests are recorded,
 * into the key's academy (from AuthData, never the request); owners / admins read one key's log
 * and meter; another academy never sees them (RLS); rows past 90 days are dropped.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

describe("cleanRecord", () => {
  it("keeps method, template, status and time; never a query", () => {
    expect(
      cleanRecord({
        method: "get",
        route: "/people/athletes/:id?q=Hana",
        status: 200,
        latencyMs: 12.7,
      }),
    ).toEqual({ method: "GET", route: "/people/athletes/:id", status: 200, latencyMs: 12 });
    expect(cleanRecord({ method: "BREW", route: "/x", status: 200, latencyMs: 1 })).toBeNull();
    expect(cleanRecord({ method: "GET", route: "/x", status: 42, latencyMs: 1 })).toBeNull();
    expect(cleanRecord({ method: "GET", route: "/x", status: 200, latencyMs: -5 })?.latencyMs).toBe(
      0,
    );
  });
});

describe("API key request log", () => {
  let A: SupportWorld;
  let B: SupportWorld;
  let keyA: string;
  let keyB: string;
  const asKey = (w: SupportWorld, keyId: string): AuthData => ({
    ...w.admin,
    apiKeyId: keyId,
    apiKeyAccess: "write",
  });

  beforeAll(async () => {
    // A tenant slug is lower case (tenancy provisionTenant: /^[a-z0-9][a-z0-9-]{1,40}$/), so the prefixes are too.
    A = await supportWorld("akla");
    B = await supportWorld("aklb");
    keyA = newPublicId("apiKey");
    keyB = newPublicId("apiKey");
    const record = (w: SupportWorld, key: string, route: string, status: number) =>
      support.recordApiKeyRequest(
        { method: "GET", route, status, latencyMs: 30 },
        { authData: asKey(w, key) },
      );
    const recorded: boolean[] = [];
    for (const [route, status] of [
      ["/people/athletes", 200],
      ["/people/athletes/:id", 404],
      ["/scheduling/events?from=2026-11-01", 200],
    ] as const)
      recorded.push((await record(A, keyA, route, status)).recorded);
    recorded.push((await record(B, keyB, "/people/guardians", 500)).recorded);
    // The seed is the precondition of every test below: a key's own request is always recorded.
    if (recorded.some((r) => !r)) throw new Error("an API key's own request was not recorded");
  });

  it("records only an API key's own requests", async () => {
    const r = await support.recordApiKeyRequest(
      { method: "GET", route: "/people/athletes", status: 200, latencyMs: 5 },
      { authData: A.admin },
    );
    expect(r.recorded).toBe(false);
  });

  it("owners and admins read the key's log newest first, with its meter; no query string", async () => {
    const r = await support.apiKeyRequests({ keyId: keyA }, { authData: A.owner });
    expect(r.entries.map((e) => [e.route, e.status])).toEqual([
      ["/scheduling/events", 200],
      ["/people/athletes/:id", 404],
      ["/people/athletes", 200],
    ]);
    expect(r.entries[0]).toMatchObject({ method: "GET", latencyMs: 30 });
    expect(r.entries[0]!.id).toMatch(/^evt_/);
    expect(r.meter).toEqual({ last24h: 3, last30d: 3, failed30d: 1 });
    expect(JSON.stringify(r)).not.toContain("from=");
  });

  it("pages with the cursor", async () => {
    const first = await support.apiKeyRequests({ keyId: keyA, limit: 2 }, { authData: A.admin });
    expect(first.entries).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await support.apiKeyRequests(
      { keyId: keyA, limit: 2, cursor: first.nextCursor! },
      { authData: A.admin },
    );
    expect(second.entries.map((e) => e.route)).toEqual(["/people/athletes"]);
    expect(second.nextCursor).toBeNull();
  });

  it("is for owners and admins only", async () => {
    expect(await code(support.apiKeyRequests({ keyId: keyA }, { authData: A.coach }))).toBe(
      "permission_denied",
    );
  });

  it("another academy never sees a key's requests, even with its id (isolation)", async () => {
    const r = await support.apiKeyRequests({ keyId: keyA }, { authData: B.owner });
    expect(r.entries).toEqual([]);
    expect(r.meter).toEqual({ last24h: 0, last30d: 0, failed30d: 0 });
    const own = await support.apiKeyRequests({ keyId: keyB }, { authData: B.owner });
    expect(own.entries.map((e) => e.route)).toEqual(["/people/guardians"]);
    // The academy a row lands in is always the caller's own: one written in A never shows in B.
    const crossed = await support.recordApiKeyRequest(
      { method: "GET", route: "/people/athletes", status: 200, latencyMs: 1 },
      { authData: asKey(A, keyB) },
    );
    expect(crossed.recorded).toBe(true);
    expect(
      (await support.apiKeyRequests({ keyId: keyB }, { authData: B.owner })).entries,
    ).toHaveLength(1);
  });

  it("a malformed key id is not found", async () => {
    expect(await code(support.apiKeyRequests({ keyId: "nope" }, { authData: A.owner }))).toBe(
      "not_found",
    );
  });

  it("rows older than 90 days are dropped by the retention sweep", async () => {
    const old = uuidv7();
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO api_key_requests (id, tenant_id, key_id, method, route, status, latency_ms, at)
         VALUES (?::uuid, ?::uuid, ?::uuid, 'GET', '/old', 200, 1, now() - interval '91 days')`,
        [old, fromPublicId("tenant", A.tenantId), fromPublicId("apiKey", keyA)],
      ),
    );
    expect((await support.apiKeyRequestRetention()).deleted).toBeGreaterThanOrEqual(1);
    const r = await support.apiKeyRequests({ keyId: keyA }, { authData: A.owner });
    expect(r.entries.map((e) => e.route)).not.toContain("/old");
    expect(r.entries).toHaveLength(3);
  });
});
