import { createHash, webcrypto } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import { IdentityError } from "../core/errors";
import {
  authorizeUrl,
  callbackUrl,
  createDesktopHandoff,
  createPkce,
  keychainTokenStore,
  parseAuthorizeParams,
  parseCallback,
} from "./index";

const crypto = webcrypto as unknown as Crypto;

describe("createPkce", () => {
  it("makes an RFC 7636 verifier and its S256 challenge, fresh every time", async () => {
    const a = await createPkce(crypto);
    expect(a.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.challenge).toBe(createHash("sha256").update(a.verifier).digest("base64url"));
    expect(a.state).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    const b = await createPkce(crypto);
    expect(b.verifier).not.toBe(a.verifier);
    expect(b.state).not.toBe(a.state);
  });
});

describe("authorize + callback URLs", () => {
  it("round-trips the browser side's parameters and rejects malformed ones", async () => {
    const p = await createPkce(crypto);
    const url = new URL(authorizeUrl("https://console.academorix.com", p));
    expect(url.origin).toBe("https://console.academorix.com");
    expect(url.pathname).toBe("/desktop/authorize");
    expect(parseAuthorizeParams(url.search)).toEqual({ challenge: p.challenge, state: p.state });
    expect(parseAuthorizeParams("?challenge=short&state=" + p.state)).toBeNull();
    expect(parseAuthorizeParams("")).toBeNull();
  });

  it("parses the deep link into code + state only when both are well-formed", async () => {
    const p = await createPkce(crypto);
    const code = "A".repeat(43);
    expect(parseCallback(callbackUrl({ code, state: p.state }))).toEqual({ code, state: p.state });
    expect(parseCallback(`academorix://other?code=${code}&state=${p.state}`)).toBeNull();
    expect(parseCallback(`academorix://auth/callback?code=${code}`)).toBeNull();
    expect(parseCallback(`academorix://auth/callback?code=a%20b&state=${p.state}`)).toBeNull();
  });
});

describe("createDesktopHandoff", () => {
  it("issues with the cookie, exchanges without credentials, and posts only the PKCE values", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init! });
      return new Response(
        JSON.stringify(String(url).endsWith("handoff") ? { code: "c" } : { token: "t" }),
        {
          status: 200,
        },
      );
    });
    const h = createDesktopHandoff({ apiBaseURL: "https://api.test/", fetch });
    expect(await h.issue("chal")).toBe("c");
    expect(await h.exchange({ code: "c", verifier: "v" })).toBe("t");
    expect(calls[0]).toMatchObject({ url: "https://api.test/identity/desktop/handoff" });
    expect(calls[0]!.init.credentials).toBe("include");
    expect(calls[0]!.init.body).toBe(JSON.stringify({ challenge: "chal" }));
    expect(calls[1]!.init.credentials).toBe("omit");
    expect(calls[1]!.init.body).toBe(JSON.stringify({ code: "c", verifier: "v" }));
  });

  it("maps refusals and a dead network to identity error codes", async () => {
    const status = (s: number) =>
      createDesktopHandoff({
        apiBaseURL: "https://api.test",
        fetch: async () => new Response("{}", { status: s }),
      });
    await expect(status(401).exchange({ code: "c", verifier: "v" })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    await expect(status(429).exchange({ code: "c", verifier: "v" })).rejects.toMatchObject({
      code: "rate_limited",
    });
    await expect(status(412).issue("c")).rejects.toMatchObject({ code: "method_unavailable" });
    const offline = createDesktopHandoff({
      apiBaseURL: "https://api.test",
      fetch: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    await expect(offline.issue("c")).rejects.toBeInstanceOf(IdentityError);
    await expect(offline.issue("c")).rejects.toMatchObject({ code: "network" });
  });
});

describe("keychainTokenStore", () => {
  it("reads, writes and clears through the keychain commands", async () => {
    let held: string | null = null;
    const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "auth_set_token") held = args!.token as string;
      if (cmd === "auth_clear_token") held = null;
      return cmd === "auth_get_token" ? held : undefined;
    });
    const store = keychainTokenStore(invoke);
    expect(await store.get()).toBeNull();
    await store.set("tok");
    expect(await store.get()).toBe("tok");
    await store.clear();
    expect(await store.get()).toBeNull();
  });

  it("treats a locked or failing keychain as signed out, never as an error", async () => {
    const store = keychainTokenStore(async () => {
      throw new Error("keychain locked");
    });
    expect(await store.get()).toBeNull();
    await expect(store.set("tok")).resolves.toBeUndefined();
    await expect(store.clear()).resolves.toBeUndefined();
  });
});
