import { describe, expect, it } from "vitest";

import {
  BrandProviderError,
  CONTEXT_DEV_BASE,
  contextDevProvider,
} from "../functions/brand-context-dev.function";

/*
 * The context.dev client with an injected fetch (plan 2026-11-11 item 12): no network, no real
 * key. Only the bare domain is sent; a failure carries the status only.
 */

type Call = { url: string; init: RequestInit };

const respond =
  (calls: Call[], answers: Record<string, () => Response | Promise<Response>>): typeof fetch =>
  async (input, init) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    const key = Object.keys(answers).find((k) => url.includes(k));
    if (!key) throw new TypeError("network");
    return answers[key]!();
  };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("contextDevProvider", () => {
  it("asks retrieve by domain and the styleguide, with bearer auth", async () => {
    const calls: Call[] = [];
    const p = contextDevProvider(
      "test-key-not-real",
      respond(calls, {
        "/brand/retrieve": () => json({ brand: { title: "Elite" } }),
        "/web/styleguide": () => json({ styleguide: { typography: {} } }),
      }),
    );
    const r = await p.lookup("elite.ae");
    expect(r).toEqual({
      retrieve: { brand: { title: "Elite" } },
      styleguide: { styleguide: { typography: {} } },
    });
    expect(calls.map((c) => c.url)).toEqual([
      `${CONTEXT_DEV_BASE}/brand/retrieve`,
      `${CONTEXT_DEV_BASE}/web/styleguide?domain=elite.ae`,
    ]);
    expect(calls[0]!.init.method).toBe("POST");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      type: "by_domain",
      domain: "elite.ae",
    });
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe(
      "Bearer test-key-not-real",
    );
  });

  it("keeps the brand when only the styleguide fails", async () => {
    const p = contextDevProvider(
      "k",
      respond([], {
        "/brand/retrieve": () => json({ brand: { title: "Elite" } }),
        "/web/styleguide": () => json({ error: "x" }, 500),
      }),
    );
    expect(await p.lookup("elite.ae")).toEqual({
      retrieve: { brand: { title: "Elite" } },
      styleguide: null,
    });
  });

  it("fails with the status only when retrieve fails, never the body or key", async () => {
    const p = contextDevProvider(
      "secret-looking-key",
      respond([], { "/brand/retrieve": () => json({ error: "bad key secret-looking-key" }, 401) }),
    );
    const e = await p.lookup("elite.ae").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(BrandProviderError);
    expect((e as BrandProviderError).status).toBe(401);
    expect(String((e as Error).message)).not.toContain("secret-looking-key");

    const offline = contextDevProvider("k", respond([], {}));
    const e2 = await offline.lookup("elite.ae").catch((x: unknown) => x);
    expect(e2).toBeInstanceOf(BrandProviderError);
    expect((e2 as BrandProviderError).status).toBeNull();

    const notJson = contextDevProvider(
      "k",
      respond([], { "/brand/retrieve": () => new Response("<html>", { status: 200 }) }),
    );
    expect(await notJson.lookup("elite.ae").catch((x: unknown) => x)).toBeInstanceOf(
      BrandProviderError,
    );
  });
});
