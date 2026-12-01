import { describe, expect, it, vi } from "vitest";

import { defaultBootstrap } from "../../config";
import { isMaintenance } from "../../errors";
import { createHttpClient } from "../client";

/*
 * The remote-config adapter (spec 042): ETag re-validation with a 304 answered from the payload
 * already held (5.2), the bootstrap sent without credentials (1.2), the config service always on,
 * and the maintenance gate refusing every other call without a request (1.3).
 */

const BASE = "http://api.test";

function server() {
  const calls: {
    url: string;
    headers: Record<string, string>;
    credentials?: RequestCredentials;
  }[] = [];
  let payload = defaultBootstrap("production", "web");
  let etag = '"v1"';
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = Object.fromEntries(
      Object.entries((init?.headers as Record<string, string>) ?? {}).map(([k, v]) => [
        k.toLowerCase(),
        v,
      ]),
    );
    const url = String(input);
    calls.push({ url, headers, ...(init?.credentials ? { credentials: init.credentials } : {}) });
    if (headers["if-none-match"] === etag)
      return new Response(null, { status: 304, headers: { etag } });
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "content-type": "application/json", etag },
    });
  }) as unknown as typeof globalThis.fetch;
  return {
    fetch,
    calls,
    change(next: typeof payload, tag: string) {
      payload = next;
      etag = tag;
    },
  };
}

describe("config over http", () => {
  it("re-validates with If-None-Match and resolves a 304 to the held payload", async () => {
    const s = server();
    const api = createHttpClient({
      baseURL: BASE,
      auth: { kind: "cookie" },
      fetch: s.fetch,
      services: [],
    });
    expect(api.backing["bootstrap"]).toBe("http");
    const input = { platform: "web" as const, version: "1.0.0", hint: { workspace: "elite" } };
    const first = await api.bootstrap(input);
    expect(s.calls[0]!.url).toBe(
      `${BASE}/config/bootstrap?platform=web&version=1.0.0&workspace=elite`,
    );
    expect(s.calls[0]!.headers["if-none-match"]).toBeUndefined();
    expect(s.calls[0]!.credentials).toBe("omit");
    const second = await api.bootstrap(input);
    expect(s.calls[1]!.headers["if-none-match"]).toBe('"v1"');
    expect(second).toEqual(first);

    const changed = {
      ...first,
      status: { state: "maintenance" as const, message: "x", until: null },
    };
    s.change(changed, '"v2"');
    expect((await api.bootstrap(input)).status.state).toBe("maintenance");
  });

  it("never puts an invite token in the URL (ACA-2952 gap G3); one hint at most", async () => {
    const s = server();
    const api = createHttpClient({ baseURL: BASE, auth: { kind: "cookie" }, fetch: s.fetch });
    await api.bootstrap({
      platform: "ios",
      version: "2",
      hint: { invite: "ten_x.y", workspace: "elite" },
    });
    expect(s.calls[0]!.url).not.toContain("invite=");
    expect(s.calls[0]!.url).not.toContain("ten_x.y");
    expect(s.calls[0]!.url).toContain("workspace=elite");
  });

  it("maintenance blocks every call but config's, without a request", async () => {
    const s = server();
    let blocked: string | null = "Back soon";
    const api = createHttpClient({
      baseURL: BASE,
      auth: { kind: "cookie" },
      fetch: s.fetch,
      blocked: () => blocked,
    });
    await expect(api.me()).rejects.toSatisfy(isMaintenance);
    await expect(api.tenantContext()).rejects.toMatchObject({
      code: "unavailable",
      message: "Back soon",
    });
    expect(s.calls).toHaveLength(0);
    await api.myConfig();
    expect(s.calls.map((c) => new URL(c.url).pathname)).toEqual(["/me/config"]);
    blocked = null;
    await api.me().catch(() => undefined);
    expect(s.calls.map((c) => new URL(c.url).pathname)).toContain("/identity/me");
  });
});
