import { describe, expect, it } from "vitest";

import { setCloudflareFetchForTests } from "./cloudflare-hostnames";

/*
 * Cloudflare hostname API (spec 049): tests for the API client and status mapping.
 */

describe("Cloudflare API: unset token returns null", () => {
  it("returns null when both token and zone are empty (the envConfig default)", async () => {
    // The default envConfig has cloudflareZoneId: "", and the secret is not set in tests,
    // so cloudflareApi() naturally returns null.
    const { cloudflareApi } = await import("./cloudflare-hostnames");
    expect(cloudflareApi()).toBeNull();
  });
});

describe("Cloudflare API: integration", () => {
  it("can set and clear test fetch override", () => {
    // In the test environment, this should work without throwing
    const mock = async () => new Response("{}", { status: 200 });
    expect(() => {
      setCloudflareFetchForTests(mock);
      setCloudflareFetchForTests(null);
    }).not.toThrow();
  });
});

describe("Cloudflare API: requests and status mapping", () => {
  const ok = (result: unknown) =>
    new Response(JSON.stringify({ result }), { status: 200, headers: { "content-type": "application/json" } });

  it("creates a hostname with HTTP DCV against the zone and maps the SSL status", async () => {
    const calls: { url: string; method: string | undefined; body: unknown; auth: string | null }[] = [];
    setCloudflareFetchForTests(async (url, init) => {
      calls.push({
        url,
        method: init?.method,
        body: init?.body ? JSON.parse(String(init.body)) : null,
        auth: new Headers(init?.headers).get("authorization"),
      });
      return ok({ id: "cf_1", ssl: { status: "pending_validation" } });
    });
    try {
      const { makeCloudflareApi } = await import("./cloudflare-hostnames");
      const api = makeCloudflareApi("test-token", "zone1");
      expect(await api.create("portal.example.test")).toEqual({
        id: "cf_1",
        status: "pending_tls",
        error: null,
      });
      expect(calls[0]).toMatchObject({
        url: "https://api.cloudflare.com/client/v4/zones/zone1/custom_hostnames",
        method: "POST",
        body: { hostname: "portal.example.test", ssl: { method: "http", type: "dv" } },
        auth: "Bearer test-token",
      });
    } finally {
      setCloudflareFetchForTests(null);
    }
  });

  it("maps active, failed and validation errors; remove tolerates 404 but not other failures", async () => {
    const { makeCloudflareApi } = await import("./cloudflare-hostnames");
    const api = makeCloudflareApi("test-token", "zone1");
    try {
      setCloudflareFetchForTests(async () => ok({ ssl: { status: "active" } }));
      expect(await api.status("cf_1")).toEqual({ status: "active", error: null });
      setCloudflareFetchForTests(async () =>
        ok({ ssl: { status: "validation_timed_out", validation_errors: [{ message: "timed out" }] } }),
      );
      expect(await api.status("cf_1")).toEqual({ status: "failed", error: "timed out" });
      setCloudflareFetchForTests(async () => new Response("", { status: 404 }));
      await expect(api.remove("cf_1")).resolves.toBeUndefined();
      setCloudflareFetchForTests(async () => new Response("", { status: 500 }));
      await expect(api.remove("cf_1")).rejects.toThrow();
    } finally {
      setCloudflareFetchForTests(null);
    }
  });
});
