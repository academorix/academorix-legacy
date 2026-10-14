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
