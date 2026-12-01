import { describe, expect, it } from "vitest";

import {
  createInMemoryLock,
  createTokenManager,
  refreshTokens,
  type StoredTokens,
} from "@academorix/footbar";

import {
  INVALID_GRANT,
  REFRESHED_TOKEN_RESPONSE,
  SESSION_LIST,
} from "../../../../../packages/academorix/footbar/src/core/__recorded__/recorded";
import {
  classifyProbeError,
  probeStoredToken,
  ProbeRefreshUnanswered,
  refusedRevokeClaim,
  retryRevokeClaim,
  revokeStepMode,
  runRevokeClaim,
  REVOKE_CHECK_MAX_ATTEMPTS,
  REVOKE_CHECK_STALE_MS,
  REVOKE_CLAIM_COOLDOWN_MS,
  type ProbeWiring,
  type RevokeCheckMark,
  type RevokeClaimEffects,
  type RevokeClaimOutcome,
  type RevokeProbeAnswer,
} from "../modules/wearables/functions/revoke-check.function";

/*
 * A forged Footbar revoke (ACA-2981, HIGH; flag `wearables.webhookAuthV2`). A webhook saying
 * "authorized: false" purges a connection only once the Footbar API refuses the stored token
 * (401 or invalid_grant); unreachable is "check pending" and a bounded retry; a valid token
 * refuses the claim. Fakes only: no Encore, no database, never a call to Footbar. The tokens are
 * the recorded fixtures' obvious placeholders.
 */

const NOW = Date.parse("2026-12-01T10:00:00Z");

/** A connection in memory: the mark (compare-and-set), the tokens, and what happened to them. */
function world(answers: RevokeProbeAnswer[], opts: { reconnected?: boolean } = {}) {
  const w = {
    now: NOW,
    mark: null as RevokeCheckMark | null,
    tokens: "sealed-token-blob" as string | null,
    status: "connected",
    probes: 0,
    purges: 0,
    refusals: [] as string[],
  };
  const fx: RevokeClaimEffects = {
    now: () => w.now,
    readMark: async () => w.mark,
    swapMark: async (expected, next) => {
      if (JSON.stringify(w.mark) !== JSON.stringify(expected)) return false;
      w.mark = next;
      return true;
    },
    probe: async () => {
      w.probes++;
      return answers.shift() ?? "unreachable";
    },
    purge: async () => {
      if (opts.reconnected) return false;
      w.purges++;
      w.tokens = null;
      w.status = "revoked";
      w.mark = null;
      return true;
    },
    refused: async (reason) => {
      w.refusals.push(reason);
    },
  };
  return { w, fx };
}

describe("a revoke claim is checked with Footbar before any purge", () => {
  it("a forged authorized:false with a valid token leaves the tokens intact", async () => {
    const { w, fx } = world(["valid"]);
    expect(await runRevokeClaim("footbar:4812:deauth:t1", fx)).toBe("refused");
    expect(w.purges).toBe(0);
    expect(w.tokens).toBe("sealed-token-blob");
    expect(w.status).toBe("connected");
    expect(w.refusals).toEqual(["token_valid"]);
    expect(w.mark).toMatchObject({ state: "refused", attempts: 1 });
  });

  it("a real revoke (Footbar answers 401 or invalid_grant) purges", async () => {
    const { w, fx } = world(["revoked"]);
    expect(await runRevokeClaim("footbar:4812:deauth:t1", fx)).toBe("purged");
    expect(w.purges).toBe(1);
    expect(w.tokens).toBeNull();
    expect(w.status).toBe("revoked");
    expect(w.refusals).toEqual([]);
  });

  it("a timeout is check pending, then a retry, then a purge only on a confirmed 401", async () => {
    const { w, fx } = world(["unreachable", "unreachable", "revoked"]);
    const key = "footbar:4812:deauth:t1";
    expect(await runRevokeClaim(key, fx)).toBe("pending");
    expect(w.tokens).toBe("sealed-token-blob");
    expect(w.mark).toMatchObject({ state: "pending", key, attempts: 1 });
    w.now += 30_000; // the subscription redelivers
    expect(await runRevokeClaim(key, fx)).toBe("pending");
    expect(w.purges).toBe(0);
    expect(w.mark).toMatchObject({ state: "pending", key, attempts: 2 });
    w.now += 60_000;
    expect(await runRevokeClaim(key, fx)).toBe("purged");
    expect(w.purges).toBe(1);
    expect(w.probes).toBe(3);
  });

  it("an unreachable Footbar never purges: the retries are bounded, then the check gives up", async () => {
    const { w, fx } = world([]);
    const key = "footbar:4812:deauth:t1";
    const outcomes: RevokeClaimOutcome[] = [];
    for (let i = 0; i < REVOKE_CHECK_MAX_ATTEMPTS + 2; i++) {
      outcomes.push(await runRevokeClaim(key, fx));
      w.now += 60_000;
    }
    expect(outcomes.slice(0, REVOKE_CHECK_MAX_ATTEMPTS - 1)).toEqual(
      Array(REVOKE_CHECK_MAX_ATTEMPTS - 1).fill("pending"),
    );
    expect(outcomes[REVOKE_CHECK_MAX_ATTEMPTS - 1]).toBe("gave_up");
    expect(outcomes.slice(REVOKE_CHECK_MAX_ATTEMPTS)).toEqual(["gave_up", "gave_up"]);
    expect(w.probes).toBe(REVOKE_CHECK_MAX_ATTEMPTS);
    expect(w.purges).toBe(0);
    expect(w.tokens).toBe("sealed-token-blob");
    // Only "pending" makes the worker throw (redeliver); gave_up ends the retries.
    expect(outcomes.filter(retryRevokeClaim)).toHaveLength(REVOKE_CHECK_MAX_ATTEMPTS - 1);
    expect(retryRevokeClaim("gave_up")).toBe(false);
  });

  it("stays below the subscription's own limit of 6 deliveries (never dead-lettered)", () => {
    expect(REVOKE_CHECK_MAX_ATTEMPTS).toBeLessThanOrEqual(5);
  });

  it("a reconnect after the check began is kept (superseded), the mark cleared", async () => {
    const { w, fx } = world(["revoked"], { reconnected: true });
    expect(await runRevokeClaim("footbar:4812:deauth:t1", fx)).toBe("superseded");
    expect(w.tokens).toBe("sealed-token-blob");
    expect(w.mark).toBeNull();
  });

  it("no stored token: nothing to check, nothing purged", async () => {
    const { w, fx } = world(["no_token"]);
    expect(await runRevokeClaim("footbar:4812:deauth:t1", fx)).toBe("no_token");
    expect(w.purges).toBe(0);
    expect(w.mark).toBeNull();
  });
});

describe("a flood of claims costs one probe at a time", () => {
  it("within the cooldown of a 'valid' answer, a new claim is refused without a probe", async () => {
    const { w, fx } = world(["valid", "revoked"]);
    await runRevokeClaim("footbar:4812:deauth:t1", fx);
    w.now += 60_000;
    expect(await runRevokeClaim("footbar:4812:deauth:t2", fx)).toBe("refused_cooldown");
    expect(w.probes).toBe(1);
    expect(w.refusals).toEqual(["token_valid", "cooldown"]);
    // The same delivery redelivered (another academy pending) is not counted twice.
    expect(await runRevokeClaim("footbar:4812:deauth:t1", fx)).toBe("refused");
    expect(w.refusals).toHaveLength(2);
    // After the cooldown a claim is probed again (and a real revoke then purges).
    w.now += REVOKE_CLAIM_COOLDOWN_MS;
    expect(await runRevokeClaim("footbar:4812:deauth:t3", fx)).toBe("purged");
    expect(w.probes).toBe(2);
    expect(refusedRevokeClaim("refused_cooldown")).toBe(true);
  });

  it("another delivery's pending check is left alone until it goes stale", async () => {
    const { w, fx } = world(["unreachable", "revoked"]);
    expect(await runRevokeClaim("footbar:4812:deauth:t1", fx)).toBe("pending");
    w.now += 60_000;
    expect(await runRevokeClaim("footbar:4812:deauth:t2", fx)).toBe("in_progress");
    expect(w.probes).toBe(1);
    w.now += REVOKE_CHECK_STALE_MS;
    expect(await runRevokeClaim("footbar:4812:deauth:t2", fx)).toBe("purged");
    expect(w.probes).toBe(2);
  });

  it("two deliveries racing for the mark: the loser does not probe", async () => {
    const { w, fx } = world(["valid"]);
    const lost: RevokeClaimEffects = { ...fx, swapMark: async () => false };
    expect(await runRevokeClaim("footbar:4812:deauth:t2", lost)).toBe("in_progress");
    expect(w.probes).toBe(0);
    expect(w.purges).toBe(0);
  });
});

describe("the flag", () => {
  it("off keeps the old behaviour: the claim purges; on, Footbar is asked first", () => {
    expect(revokeStepMode(false)).toBe("purge_on_claim");
    expect(revokeStepMode(true)).toBe("check_with_footbar");
  });
});

// --- the probe against a fake Footbar ----------------------------------------------------------------

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const stored = (over: Partial<StoredTokens> = {}): StoredTokens => ({
  accessToken: "fixture-access-1",
  refreshToken: "fixture-refresh-1",
  expiresAt: Date.now() + 60 * 60_000,
  scope: "read_from_trackers",
  externalUserId: "4812",
  ...over,
});

/** A fake Footbar: `api` answers the session list, `token` the token endpoint. Records calls. */
function fakeFootbar(
  api: (auth: string | null) => Response | Promise<Response>,
  token: (body: string) => Response = () => json(REFRESHED_TOKEN_RESPONSE),
) {
  const calls: string[] = [];
  const fetch: ProbeWiring["fetch"] = async (input, init) => {
    const url = new URL(input);
    calls.push(url.pathname);
    if (url.pathname === "/oauth/token/") return token(String(init?.body ?? ""));
    const auth = new Headers(init?.headers).get("Authorization");
    return api(auth);
  };
  return { fetch, calls };
}

function wiring(fetch: ProbeWiring["fetch"], tokens: StoredTokens | null = stored()) {
  const box = { tokens, saves: 0 };
  const w: ProbeWiring = {
    connectionId: "xcn_test",
    readTokens: async () => box.tokens,
    saveTokens: async (t) => {
      box.saves++;
      box.tokens = t;
    },
    lock: createInMemoryLock(),
    fetch,
    baseUrl: "https://footbar.invalid",
    clientId: "academorix-test",
    timeoutMs: 50,
  };
  return { w, box };
}

describe("the probe: one read-only call with the stored token", () => {
  it("a valid token answers valid, and the tokens are left as they were", async () => {
    const fb = fakeFootbar(() => json(SESSION_LIST));
    const { w, box } = wiring(fb.fetch);
    expect(await probeStoredToken(w)).toBe("valid");
    expect(fb.calls).toEqual(["/v1/session/list/"]);
    expect(box.saves).toBe(0);
    expect(box.tokens?.accessToken).toBe("fixture-access-1");
  });

  it("401, then the refresh answers invalid_grant: revoked (nothing flagged by the probe)", async () => {
    const fb = fakeFootbar(
      () => json({ detail: "no" }, 401),
      () => json(INVALID_GRANT, 400),
    );
    const { w, box } = wiring(fb.fetch);
    expect(await probeStoredToken(w)).toBe("revoked");
    expect(fb.calls).toEqual(["/v1/session/list/", "/oauth/token/"]);
    expect(box.tokens).not.toBeNull();
  });

  it("401 again with a freshly refreshed token: revoked", async () => {
    const fb = fakeFootbar(() => json({ detail: "no" }, 401));
    const { w } = wiring(fb.fetch);
    expect(await probeStoredToken(w)).toBe("revoked");
    expect(fb.calls).toEqual(["/v1/session/list/", "/oauth/token/", "/v1/session/list/"]);
  });

  it("an expired access token whose refresh answers invalid_grant: revoked", async () => {
    const fb = fakeFootbar(
      () => json(SESSION_LIST),
      () => json(INVALID_GRANT, 400),
    );
    const { w } = wiring(fb.fetch, stored({ expiresAt: Date.now() - 1000 }));
    expect(await probeStoredToken(w)).toBe("revoked");
    expect(fb.calls).toEqual(["/oauth/token/"]);
  });

  it("a timeout is unreachable, never revoked", async () => {
    const hang = (_auth: string | null) => new Promise<Response>(() => undefined);
    const fb = fakeFootbar(hang);
    // The fetch honours the probe's abort signal like the real one.
    const fetch: ProbeWiring["fetch"] = (input, init) =>
      new Promise((resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        void fb.fetch(input, init).then(resolve, reject);
      });
    expect(await probeStoredToken(wiring(fetch).w)).toBe("unreachable");
    // And one that ignores the signal is cut off by the probe's overall bound.
    const ignoring: ProbeWiring["fetch"] = (input, init) => fb.fetch(input, init);
    expect(await probeStoredToken(wiring(ignoring).w)).toBe("unreachable");
  });

  it.each([500, 502, 503, 429, 403, 404])("HTTP %i is unreachable", async (status) => {
    const fb = fakeFootbar(() => json({}, status));
    expect(await probeStoredToken(wiring(fb.fetch).w)).toBe("unreachable");
  });

  it("a network error is unreachable", async () => {
    const fb = fakeFootbar(() => {
      throw new TypeError("fetch failed");
    });
    expect(await probeStoredToken(wiring(fb.fetch).w)).toBe("unreachable");
  });

  it("a refresh that fails for any other reason (5xx, invalid_client) is unreachable", async () => {
    for (const answer of [json({}, 502), json({ error: "invalid_client" }, 401)]) {
      const fb = fakeFootbar(
        () => json({}, 401),
        () => answer,
      );
      expect(await probeStoredToken(wiring(fb.fetch).w)).toBe("unreachable");
    }
  });

  it("a 2xx with a body we can't parse still proves the token works: valid", async () => {
    const fb = fakeFootbar(() => json({ unexpected: true }));
    expect(await probeStoredToken(wiring(fb.fetch).w)).toBe("valid");
  });

  it("no stored token: no call at all", async () => {
    const fb = fakeFootbar(() => json(SESSION_LIST));
    expect(await probeStoredToken(wiring(fb.fetch, null).w)).toBe("no_token");
    expect(fb.calls).toEqual([]);
  });

  it("classifies only 401 and invalid_grant as revoked", () => {
    expect(classifyProbeError(new Error("x"), true)).toBe("revoked");
    expect(classifyProbeError(new Error("AbortError"), false)).toBe("unreachable");
    expect(classifyProbeError(new ProbeRefreshUnanswered(401), false)).toBe("unreachable");
  });
});

describe("the probe racing a real token refresh", () => {
  it("shares the lock and re-reads the store: the one-time refresh token is used once", async () => {
    let refreshes = 0;
    const used = new Set<string>();
    const fb = fakeFootbar(
      () => json(SESSION_LIST),
      (body) => {
        refreshes++;
        const rt = new URLSearchParams(body).get("refresh_token") ?? "";
        if (used.has(rt)) return json(INVALID_GRANT, 400);
        used.add(rt);
        return json(REFRESHED_TOKEN_RESPONSE);
      },
    );
    const { w, box } = wiring(fb.fetch, stored({ expiresAt: Date.now() - 1000 }));
    // The worker's own token manager, on the same store and lock.
    const real = createTokenManager({
      store: {
        get: w.readTokens,
        save: (_id, t) => w.saveTokens(t),
        markNeedsReconnect: async () => {
          throw new Error("must not be flagged");
        },
      },
      lock: w.lock,
      refresh: (refreshToken) =>
        refreshTokens({ fetch: fb.fetch, clientId: w.clientId, refreshToken, baseUrl: w.baseUrl }),
    });
    const [token, answer] = await Promise.all([
      real.getAccessToken("xcn_test"),
      probeStoredToken(w),
    ]);
    expect(token).toBe("fixture-access-2");
    expect(answer).toBe("valid");
    expect(refreshes).toBe(1);
    expect(box.tokens?.refreshToken).toBe("fixture-refresh-2");
  });
});

// --- g2 adversarial verify (ACA-2981): each attempt to break the check, pinned -------------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("adversarial: a forged revoke never purges a live connection", () => {
  it("a token endpoint 401 with no OAuth error (a rotated client secret) is not a revoke", async () => {
    // Before g2 this was FootbarHttpError 401 and classified "revoked": a forged claim during a
    // client-secret slip would purge every connection it named.
    for (const answer of [
      json({ detail: "Authentication credentials were not provided." }, 401),
      new Response("<html>", { status: 401 }),
    ]) {
      const fb = fakeFootbar(
        () => json({ detail: "no" }, 401),
        () => answer,
      );
      const { w, box } = wiring(fb.fetch);
      expect(await probeStoredToken(w)).toBe("unreachable");
      expect(box.tokens?.refreshToken).toBe("fixture-refresh-1");
    }
    // An expired access token, the same answer from the token endpoint: unreachable too.
    const fb = fakeFootbar(
      () => json(SESSION_LIST),
      () => json({ detail: "no" }, 401),
    );
    expect(
      await probeStoredToken(wiring(fb.fetch, stored({ expiresAt: Date.now() - 1000 })).w),
    ).toBe("unreachable");
  });

  it("a slow refresh is never aborted: the rotation is kept, the next probe is valid, no purge", async () => {
    // Footbar rotates the one-time refresh token on receipt, then answers slowly (past the probe's
    // bound). Had the probe aborted it, the new refresh token would be lost and the retry would
    // read invalid_grant: a forged claim turned into a purge.
    const used = new Set<string>();
    const fb = fakeFootbar(
      (auth) =>
        auth === "Bearer fixture-access-2" ? json(SESSION_LIST) : json({ detail: "no" }, 401),
      () => json({}),
    );
    const fetch: ProbeWiring["fetch"] = async (input, init) => {
      if (new URL(input).pathname !== "/oauth/token/") return fb.fetch(input, init);
      const rt = new URLSearchParams(String(init?.body ?? "")).get("refresh_token") ?? "";
      const reused = used.has(rt);
      used.add(rt);
      return new Promise((resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        setTimeout(
          () => resolve(reused ? json(INVALID_GRANT, 400) : json(REFRESHED_TOKEN_RESPONSE)),
          300,
        );
      });
    };
    const { w, box } = wiring(fetch, stored({ expiresAt: Date.now() - 1000 }));
    expect(await probeStoredToken(w)).toBe("unreachable"); // the probe stopped waiting (150 ms)
    await sleep(400); // the refresh finished in the background, inside the lock
    expect(box.tokens?.refreshToken).toBe("fixture-refresh-2");
    expect(await probeStoredToken(w)).toBe("valid"); // the redelivery: the token works
    expect(used.size).toBe(1);
  });

  it("the timeout loop: the GET hanging on every redelivery never purges, then gives up", async () => {
    const hang: ProbeWiring["fetch"] = (_input, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    const { w: conn, fx } = world([]);
    const real: RevokeClaimEffects = { ...fx, probe: () => probeStoredToken(wiring(hang).w) };
    const outcomes: RevokeClaimOutcome[] = [];
    for (let i = 0; i < REVOKE_CHECK_MAX_ATTEMPTS + 1; i++) {
      outcomes.push(await runRevokeClaim("footbar:4812:deauth:t1", real));
      conn.now += 60_000;
    }
    expect(outcomes).toEqual([
      ...Array(REVOKE_CHECK_MAX_ATTEMPTS - 1).fill("pending"),
      "gave_up",
      "gave_up",
    ]);
    expect(conn.purges).toBe(0);
    expect(conn.tokens).toBe("sealed-token-blob");
  });
});

describe("adversarial: floods and replays", () => {
  it("a flood of forged claims while a check is pending: one probe, nothing purged, nothing counted", async () => {
    const { w, fx } = world(["unreachable", "valid"]);
    expect(await runRevokeClaim("footbar:4812:deauth:t0", fx)).toBe("pending");
    for (let i = 1; i <= 50; i++)
      expect(await runRevokeClaim(`footbar:4812:deauth:t${i}`, fx)).toBe("in_progress");
    expect(w.probes).toBe(1);
    // The owner's redelivery finishes the check: the token is valid, the claim refused.
    w.now += 30_000;
    expect(await runRevokeClaim("footbar:4812:deauth:t0", fx)).toBe("refused");
    expect(w.probes).toBe(2);
    expect(w.purges).toBe(0);
    expect(w.refusals).toEqual(["token_valid"]);
  });

  it("a flood after a 'valid' answer: every claim in the cooldown is refused unprobed and counted", async () => {
    const { w, fx } = world(["valid"]);
    await runRevokeClaim("footbar:4812:deauth:t0", fx);
    for (let i = 1; i <= 20; i++) {
      w.now += 1_000;
      expect(await runRevokeClaim(`footbar:4812:deauth:t${i}`, fx)).toBe("refused_cooldown");
    }
    expect(w.probes).toBe(1);
    expect(w.refusals.filter((r) => r === "cooldown")).toHaveLength(20);
    expect(w.purges).toBe(0);
  });

  it("a replayed delivery (same key) after a refusal is not counted or probed again", async () => {
    const { w, fx } = world(["valid"]);
    await runRevokeClaim("footbar:4812:deauth:t1", fx);
    for (let i = 0; i < 5; i++)
      expect(await runRevokeClaim("footbar:4812:deauth:t1", fx)).toBe("refused");
    expect(w.probes).toBe(1);
    expect(w.refusals).toEqual(["token_valid"]);
  });

  it("a replayed delivery after giving up stays given up: no new probe chain on the same key", async () => {
    const { w, fx } = world([]);
    for (let i = 0; i < REVOKE_CHECK_MAX_ATTEMPTS; i++) {
      await runRevokeClaim("footbar:4812:deauth:t1", fx);
      w.now += 60_000;
    }
    expect(w.probes).toBe(REVOKE_CHECK_MAX_ATTEMPTS);
    expect(await runRevokeClaim("footbar:4812:deauth:t1", fx)).toBe("gave_up");
    expect(w.probes).toBe(REVOKE_CHECK_MAX_ATTEMPTS);
    expect(w.purges).toBe(0);
  });
});
