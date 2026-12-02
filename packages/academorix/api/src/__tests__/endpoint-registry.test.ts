import { describe, expect, it } from "vitest";

import {
  cacheOptions,
  endpointKey,
  invalidationKeys,
  isSessionParam,
  isWrite,
  validateRegistry,
  withIdempotencyKey,
  type EndpointRegistry,
} from "../core/endpoint-registry";

const ok: EndpointRegistry = {
  "athletes.list": {
    resource: "athletes",
    op: "list",
    params: ["cursor", "limit"],
    paginated: "cursor",
  },
  "athletes.archive": {
    resource: "athletes",
    op: "action",
    method: "PUT",
    invalidates: ["athletes", "rosters"],
  },
  "rosters.list": { resource: "rosters", op: "list" },
  "identity.switchTenant": {
    resource: "session",
    op: "action",
    method: "POST",
    params: ["tenantId"],
    invalidates: ["session"],
    tenantHint: true,
  },
  "live.changes": { resource: "live", op: "stream" },
};

describe("validateRegistry", () => {
  it("accepts a registry that follows every rule", () => {
    expect(validateRegistry(ok)).toEqual([]);
  });

  it("rejects a write without invalidations or with idempotency switched off", () => {
    const rules = validateRegistry({
      "a.create": { resource: "a", op: "create", idempotent: false },
      "a.patch": { resource: "a", op: "get", method: "PATCH" },
    }).map((v) => `${v.endpoint}:${v.rule}`);
    expect(rules).toEqual([
      "a.create:write-invalidates",
      "a.create:write-idempotent",
      "a.patch:write-invalidates",
    ]);
  });

  it("rejects an invalidation of a resource nobody owns", () => {
    const [v] = validateRegistry({
      "a.create": { resource: "a", op: "create", invalidates: ["atheltes"] },
    });
    expect(v?.rule).toBe("unknown-invalidation");
  });

  it("rejects tenant and scope parameters; a tenant hint allows only the tenant id", () => {
    const rules = validateRegistry({
      "a.list": { resource: "a", op: "list", params: ["tenant_id", "scopePath", "q"] },
      "s.switch": {
        resource: "s",
        op: "action",
        params: ["tenantId", "scopeId"],
        invalidates: ["s"],
        tenantHint: true,
      },
    }).map((v) => `${v.endpoint}:${v.message}`);
    expect(rules).toEqual([
      'a.list:"tenant_id" comes from the session, never from a parameter',
      'a.list:"scopePath" comes from the session, never from a parameter',
      's.switch:"scopeId" comes from the session, never from a parameter',
    ]);
  });

  it("rejects a streaming endpoint declared as a write", () => {
    const [v] = validateRegistry({ "x.feed": { resource: "x", op: "stream", method: "POST" } });
    expect(v?.rule).toBe("stream-write");
  });
});

describe("rule helpers", () => {
  it("classifies writes by op or non-GET method, never a stream", () => {
    expect(isWrite({ resource: "a", op: "list" })).toBe(false);
    expect(isWrite({ resource: "a", op: "delete" })).toBe(true);
    expect(isWrite({ resource: "a", op: "get", method: "POST" })).toBe(true);
    expect(isWrite({ resource: "a", op: "stream" })).toBe(false);
  });

  it("matches session params regardless of case and separators", () => {
    for (const p of ["tenantId", "TENANT_ID", "active-scope-path", "scope"])
      expect(isSessionParam(p)).toBe(true);
    for (const p of ["athleteId", "scopeLabel", "tenantName"])
      expect(isSessionParam(p)).toBe(false);
  });

  it("keys reads as [resource, op, params] and refreshes declared roots", () => {
    expect(endpointKey(ok["athletes.list"]!, { limit: 20 })).toEqual([
      "athletes",
      "list",
      { limit: 20 },
    ]);
    expect(endpointKey(ok["rosters.list"]!)).toEqual(["rosters", "list", {}]);
    expect(invalidationKeys(ok["athletes.archive"]!)).toEqual([["athletes"], ["rosters"]]);
  });

  it("never caches special-category reads", () => {
    expect(cacheOptions({ resource: "medical", op: "get", specialCategory: true })).toEqual({
      gcTime: 0,
      meta: { persist: false },
    });
    expect(cacheOptions({ resource: "athletes", op: "get" })).toEqual({});
  });

  it("adds an idempotency key, keeping one a retry passes", () => {
    const fresh = withIdempotencyKey({ id: "ath_1" });
    expect(fresh.idempotencyKey).toMatch(/.{8,}/);
    expect(withIdempotencyKey({ id: "ath_1" }).idempotencyKey).not.toBe(fresh.idempotencyKey);
    expect(withIdempotencyKey({ id: "ath_1", idempotencyKey: "k1" }).idempotencyKey).toBe("k1");
  });
});
