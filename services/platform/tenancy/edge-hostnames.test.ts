import { describe, expect, it } from "vitest";

import { cloudflareHostnames, EdgeError, edgeStatusOf } from "./edge-hostnames";

/* Cloudflare for SaaS custom hostnames (row 15.23): status mapping and the API calls, no network. */

type Call = { url: string; method: string; body: unknown; auth: string | null };

function fakeFetch(answers: { status: number; body: unknown }[]) {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit = {}) => {
    calls.push({
      url,
      method: init.method ?? "GET",
      body: init.body ? JSON.parse(String(init.body)) : null,
      auth: new Headers(init.headers).get("authorization"),
    });
    const a = answers.shift()!;
    return new Response(JSON.stringify(a.body), { status: a.status });
  }) as unknown as typeof fetch;
  return { fn, calls };
}

const cfg = { token: "test-token", zoneId: "zone1" };
const ok = (result: unknown) => ({ success: true, result, errors: [] });

describe("edgeStatusOf", () => {
  it("is active only when hostname and certificate are both active", () => {
    expect(edgeStatusOf({ id: "h", status: "active", ssl: { status: "active" } })).toBe("active");
    expect(
      edgeStatusOf({ id: "h", status: "pending", ssl: { status: "pending_validation" } }),
    ).toBe("pending");
    expect(edgeStatusOf({ id: "h", status: "active", ssl: { status: "pending_issuance" } })).toBe(
      "pending",
    );
    expect(
      edgeStatusOf({ id: "h", status: "active", ssl: { status: "validation_timed_out" } }),
    ).toBe("failed");
    expect(edgeStatusOf({ id: "h", status: "blocked", ssl: null })).toBe("failed");
  });
});

describe("cloudflareHostnames", () => {
  it("creates a custom hostname with HTTP DCV on the configured zone", async () => {
    const { fn, calls } = fakeFetch([
      {
        status: 200,
        body: ok({ id: "cf1", status: "pending", ssl: { status: "pending_validation" } }),
      },
    ]);
    const h = await cloudflareHostnames(cfg, fn).create("portal.elitefc.ae");
    expect(h).toEqual({ id: "cf1", status: "pending" });
    expect(calls[0]).toMatchObject({
      url: "https://api.cloudflare.com/client/v4/zones/zone1/custom_hostnames",
      method: "POST",
      body: { hostname: "portal.elitefc.ae", ssl: { method: "http", type: "dv" } },
      auth: "Bearer test-token",
    });
  });

  it("get answers null for an unknown id; remove treats 404 as gone", async () => {
    const { fn, calls } = fakeFetch([
      {
        status: 404,
        body: { success: false, result: null, errors: [{ code: 1436, message: "x" }] },
      },
      { status: 404, body: { success: false, result: null, errors: [] } },
    ]);
    const edge = cloudflareHostnames(cfg, fn);
    expect(await edge.get("gone")).toBeNull();
    await expect(edge.remove("gone")).resolves.toBeUndefined();
    expect(calls[1]!.method).toBe("DELETE");
  });

  it("throws an EdgeError with Cloudflare's codes on failure", async () => {
    const { fn } = fakeFetch([
      {
        status: 409,
        body: { success: false, result: null, errors: [{ code: 1406, message: "dup" }] },
      },
    ]);
    const err = await cloudflareHostnames(cfg, fn)
      .create("portal.elitefc.ae")
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EdgeError);
    expect((err as EdgeError).codes).toEqual([1406]);
    expect(String((err as EdgeError).message)).not.toContain("test-token");
  });
});
