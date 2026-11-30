import { describe, expect, it, vi } from "vitest";

import { FootbarOAuthError, FootbarReconnectRequired } from "../../client/errors";
import {
  REFRESHED_TOKEN_RESPONSE,
  TOKEN_RESPONSE,
  INVALID_GRANT,
} from "../../__recorded__/recorded";
import { fakeFetch, json } from "../../../testing/fake-fetch";
import { exchangeCode, refreshTokens } from "../oauth";
import { tokenResponseSchema } from "../../epts/schemas";
import {
  createTokenManager,
  toStoredTokens,
  type StoredTokens,
  type TokenStore,
} from "../token-manager";

function memoryStore(initial: StoredTokens | null) {
  const data = new Map<string, StoredTokens>();
  if (initial) data.set("xcn_1", initial);
  const flagged: string[] = [];
  const store: TokenStore = {
    get: async (id) => data.get(id) ?? null,
    save: async (id, t) => void data.set(id, t),
    markNeedsReconnect: async (id) => {
      data.delete(id);
      flagged.push(id);
    },
  };
  return { store, data, flagged };
}

const NOW = Date.parse("2026-09-28T10:00:00Z");
const expired = toStoredTokens(tokenResponseSchema.parse(TOKEN_RESPONSE), NOW - 9 * 3600_000);

describe("oauth", () => {
  it("exchanges a code with the caller's secret and verifier (form-encoded)", async () => {
    const { fetch, calls } = fakeFetch(() => json(TOKEN_RESPONSE));
    const t = await exchangeCode({
      fetch,
      clientId: "client-fixture",
      clientSecret: "secret-from-caller",
      code: "c0de",
      codeVerifier: "v".repeat(64),
      redirectUri: "https://x.test/cb/",
    });
    expect(t.user.id).toBe(4812);
    const body = new URLSearchParams(String(calls[0]!.init!.body));
    expect(calls[0]!.url.pathname).toBe("/oauth/token/");
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("client_secret")).toBe("secret-from-caller");
    expect(body.get("code_verifier")).toBe("v".repeat(64));
  });

  it("maps an OAuth error body to FootbarOAuthError", async () => {
    const { fetch } = fakeFetch(() => json(INVALID_GRANT, 400));
    await expect(refreshTokens({ fetch, clientId: "c", refreshToken: "r" })).rejects.toMatchObject({
      error: "invalid_grant",
    });
  });
});

describe("token manager", () => {
  it("returns a fresh token without refreshing", async () => {
    const { store } = memoryStore({ ...expired, expiresAt: NOW + 3600_000 });
    const refresh = vi.fn();
    const tm = createTokenManager({ store, refresh, now: () => NOW });
    expect(await tm.getAccessToken("xcn_1")).toBe("fixture-access-1");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("single-flights concurrent refreshes and persists the rotated refresh token", async () => {
    const { store, data } = memoryStore(expired);
    let resolve!: () => void;
    const gate = new Promise<void>((r) => (resolve = r));
    const refresh = vi.fn(async (rt: string) => {
      expect(rt).toBe("fixture-refresh-1");
      await gate;
      return tokenResponseSchema.parse(REFRESHED_TOKEN_RESPONSE);
    });
    const tm = createTokenManager({ store, refresh, now: () => NOW });
    const all = Promise.all([1, 2, 3, 4, 5].map(() => tm.getAccessToken("xcn_1")));
    resolve();
    expect(await all).toEqual(Array(5).fill("fixture-access-2"));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(data.get("xcn_1")?.refreshToken).toBe("fixture-refresh-2");
  });

  it("re-reads inside the lock: a second manager (another instance) doesn't burn the token", async () => {
    const { store } = memoryStore(expired);
    const refresh = vi.fn(async () => tokenResponseSchema.parse(REFRESHED_TOKEN_RESPONSE));
    const { createInMemoryLock } = await import("../token-manager");
    const lock = createInMemoryLock();
    const a = createTokenManager({ store, refresh, lock, now: () => NOW });
    const b = createTokenManager({ store, refresh, lock, now: () => NOW });
    const [x, y] = await Promise.all([a.getAccessToken("xcn_1"), b.getAccessToken("xcn_1")]);
    expect([x, y]).toEqual(["fixture-access-2", "fixture-access-2"]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("invalid_grant → needs_reconnect, tokens discarded", async () => {
    const { store, flagged, data } = memoryStore(expired);
    const tm = createTokenManager({
      store,
      now: () => NOW,
      refresh: async () => {
        throw new FootbarOAuthError("invalid_grant", "Invalid refresh token");
      },
    });
    await expect(tm.getAccessToken("xcn_1")).rejects.toBeInstanceOf(FootbarReconnectRequired);
    expect(flagged).toEqual(["xcn_1"]);
    expect(data.has("xcn_1")).toBe(false);
  });

  it("invalidate() after a 401 refreshes unless another caller already rotated", async () => {
    const { store } = memoryStore({ ...expired, expiresAt: NOW + 3600_000 });
    const refresh = vi.fn(async () => tokenResponseSchema.parse(REFRESHED_TOKEN_RESPONSE));
    const tm = createTokenManager({ store, refresh, now: () => NOW });
    expect(await tm.invalidate("xcn_1", "fixture-access-1")).toBe("fixture-access-2");
    expect(await tm.invalidate("xcn_1", "fixture-access-1")).toBe("fixture-access-2");
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
