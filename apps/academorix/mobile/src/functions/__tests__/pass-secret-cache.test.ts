import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { MutationCache, MutationObserver, QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import {
  dropPassMutations,
  dropSettledPassSecret,
  holdsPassSecret,
} from "../pass-secret-cache.function";

// The real answer's shape (`IssuedWalletPass`): the pass record and the secrets beside it.
const ISSUED = {
  pass: { id: "wp_1", status: "active" },
  token: "one-time-secret",
  googleSaveUrl: "https://pay.google.com/gp/v/save/secret",
  applePkpassBase64: null,
};

async function settle(client: QueryClient, answer: unknown) {
  const o = new MutationObserver(client, { mutationFn: async () => answer });
  await o.mutate();
  return o;
}

describe("pass secret cache (MV3: the pass token, link and file do not stay in the mutation cache)", () => {
  it("removes the settled issue mutation and keeps an unrelated one", async () => {
    const client = new QueryClient();
    await settle(client, ISSUED);
    await settle(client, { id: "wp_2", status: "revoked" });
    const cache = client.getMutationCache();
    expect(cache.getAll()).toHaveLength(2);
    expect(dropPassMutations(cache)).toBe(1);
    const left = cache.getAll().map((m) => (m.state.data as { id: string }).id);
    expect(left).toEqual(["wp_2"]);
  });

  it("removes an Apple answer (signed file only) and a token-only in-app answer", async () => {
    const client = new QueryClient();
    await settle(client, { token: "t", googleSaveUrl: null, applePkpassBase64: "UEsDBA==" });
    await settle(client, { token: "t2", googleSaveUrl: null, applePkpassBase64: null });
    expect(dropPassMutations(client.getMutationCache())).toBe(2);
    expect(client.getMutationCache().getAll()).toHaveLength(0);
  });

  it("recognises only an issued pass's answer", () => {
    expect(holdsPassSecret(ISSUED)).toBe(true);
    expect(holdsPassSecret({ token: "a plain token field" })).toBe(false);
    expect(holdsPassSecret({ id: "x" })).toBe(false);
    expect(holdsPassSecret(null)).toBe(false);
    expect(holdsPassSecret("text")).toBe(false);
  });

  it("the flow drops it once the pass is shown and when it leaves", () => {
    const src = readFileSync(
      resolve(__dirname, "..", "..", "components", "wallet", "wallet-pass-flow.tsx"),
      "utf8",
    );
    // Unmount (the sheet closes): the cleanup drops it, then resets.
    expect(src).toMatch(
      /useEffect\(\s*\(\) => \(\) => \{\s*dropPassMutations\(mutations\);\s*resetIssue\(\);/,
    );
    // After the pass is copied out of the answer: drop it, then reset.
    expect(src).toMatch(/dropPassMutations\(mutations\);\s*resetIssue\(\);\s*\},\s*onError/);
    // The comment no longer claims the reset alone drops the cached answer.
    expect(src).toMatch(/`reset\(\)` only detaches/);
  });
});

describe("cache time zero when the sheet closes while the request runs (MV3, second half)", () => {
  const withGuard = () => {
    const cache: MutationCache = new MutationCache({
      onSettled: (data, _e, _v, _c, mutation) => {
        dropSettledPassSecret(cache, data, mutation);
      },
    });
    return { cache, client: new QueryClient({ mutationCache: cache }) };
  };
  const tick = () => new Promise((r) => setTimeout(r, 5));

  it("an issued pass that settles after the screen left is removed on its own", async () => {
    const { cache, client } = withGuard();
    let release!: (v: unknown) => void;
    const o = new MutationObserver(client, {
      mutationFn: () => new Promise((r) => (release = r)),
    });
    const pending = o.mutate();
    await tick();
    // The sheet closes while the request is still running: nobody is left to run dropPassMutations.
    o.reset();
    release(ISSUED);
    await pending.catch(() => undefined);
    await tick();
    expect(cache.getAll().filter((m) => holdsPassSecret(m.state.data))).toEqual([]);
  });

  it("the observer that issued the pass still receives the answer before it is removed", async () => {
    const { cache, client } = withGuard();
    const o = new MutationObserver(client, { mutationFn: async () => ISSUED });
    const got = await o.mutate();
    expect(got).toEqual(ISSUED);
    await tick();
    expect(cache.getAll()).toHaveLength(0);
  });

  it("an unrelated mutation is left in the cache", async () => {
    const { cache, client } = withGuard();
    await new MutationObserver(client, { mutationFn: async () => ({ ok: true }) }).mutate();
    await tick();
    expect(cache.getAll()).toHaveLength(1);
  });

  it("the app's query client installs the guard", () => {
    const q = readFileSync(resolve(__dirname, "..", "query.function.ts"), "utf8");
    expect(q).toContain("dropSettledPassSecret(mutationCache, data, mutation)");
  });
});
