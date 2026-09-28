import { describe, expect, it, vi } from "vitest";

import { memoryTokenStore } from "../core/client";
import { jwtBearerAuth, jwtExpiry } from "./index";

const b64url = (o: unknown) =>
  Buffer.from(JSON.stringify(o))
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const jwt = (exp: number) => `${b64url({ alg: "EdDSA" })}.${b64url({ exp })}.sig`;

describe("jwtBearerAuth", () => {
  it("mints a JWT from the session token and caches it until a minute before exp", async () => {
    let now = 1_000_000;
    const session = memoryTokenStore("sess");
    const fetch = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      expect((init!.headers as Record<string, string>).authorization).toBe("Bearer sess");
      return new Response(JSON.stringify({ token: jwt(now / 1000 + 600) }), { status: 200 });
    });
    const auth = jwtBearerAuth({ authBaseURL: "http://api/auth/", session, fetch, now: () => now });
    const a = await auth.token();
    expect(fetch).toHaveBeenCalledWith("http://api/auth/token", expect.anything());
    expect(await auth.token()).toBe(a);
    expect(fetch).toHaveBeenCalledTimes(1);
    now += 541_000; // inside the last minute
    await auth.token();
    expect(fetch).toHaveBeenCalledTimes(2);
    auth.invalidate();
    await auth.token();
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("stores a rotated session token and falls back to it when the token endpoint fails", async () => {
    const session = memoryTokenStore("old");
    const fetch = vi.fn(
      async () => new Response("x", { status: 500, headers: { "set-auth-token": "new" } }),
    );
    const auth = jwtBearerAuth({ authBaseURL: "http://api/auth", session, fetch });
    expect(await auth.token()).toBe("new");
    expect(await session.get()).toBe("new");
  });

  it("signs out on 401 and returns null without a session", async () => {
    const session = memoryTokenStore("dead");
    const fetch = vi.fn(async () => new Response("", { status: 401 }));
    const auth = jwtBearerAuth({ authBaseURL: "http://api/auth", session, fetch });
    expect(await auth.refresh()).toBeNull();
    expect(await session.get()).toBeNull();
    expect(await auth.token()).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("reads exp from a JWT", () => {
    expect(jwtExpiry(jwt(42))).toBe(42_000);
    expect(jwtExpiry("nope")).toBeNull();
  });
});
