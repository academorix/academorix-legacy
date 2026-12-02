import { describe, expect, it } from "vitest";

import {
  assertConfirmed,
  CONFIRM_MS,
  type ConfirmBinding,
  type StoredConfirmation,
} from "../modules/chat/functions/confirm-rule.function";
import {
  CONFIRM_UNAVAILABLE,
  ConfirmStoreUnavailable,
  consumeIn,
  issueIn,
  tokenShapeOk,
  type ConfirmStore,
  type ConfirmStoreKey,
} from "../modules/ai_consent/functions/confirm-store";

/*
 * ACA-2893: confirmation tokens on the no-eviction cache cluster. The store round trip
 * (confirm-store.ts) is run here against an in-memory store that can be made full (a refused
 * write, as Redis answers OOM under `noeviction`) or failing (a read error). The Encore half (the
 * keyspace on `strictCluster`, the MCP and chat answers) is in mcp.test.ts.
 */

const who = { tenant: "ten_1", user: "usr_1" };
const NOW = 1_800_000_000_000;
const clock =
  (t = NOW) =>
  () =>
    t;

const binding = (over: Partial<ConfirmBinding> = {}): ConfirmBinding => ({
  channel: "mcp",
  tool: "book_session",
  args: '[["athleteId","ath_1"],["sessionId","evt_1"]]',
  subject: '[["athleteId","ath_1"],["sessionId","evt_1"]]',
  ...over,
});

/** An in-memory keyspace: `full` refuses writes; `failReads` / `failTake` throw on reads. */
function memStore(o: { full?: boolean; failReads?: boolean; failTake?: boolean } = {}) {
  const rows = new Map<string, StoredConfirmation>();
  const k = (key: ConfirmStoreKey) => `${key.tenant}/${key.user}/${key.token}`;
  const calls: string[] = [];
  const store: ConfirmStore = {
    async set(key, value) {
      calls.push("set");
      if (o.full) throw new Error("OOM command not allowed when used memory > 'maxmemory'.");
      rows.set(k(key), value);
    },
    async get(key) {
      calls.push("get");
      if (o.failReads) throw new Error("connection reset");
      return rows.get(k(key));
    },
    async getAndDelete(key) {
      calls.push("getAndDelete");
      if (o.failReads || o.failTake) throw new Error("connection reset");
      const v = rows.get(k(key));
      rows.delete(k(key));
      return v;
    },
    async delete(key) {
      rows.delete(k(key));
    },
  };
  return { store, rows, calls, opts: o };
}

/**
 * ACA-2754 (ai-day1): an MCP or channel token confirms only after the person's press in
 * Academorix. The store round trip below is about the cache, so its MCP tokens are pressed first.
 */
function press(m: ReturnType<typeof memStore>) {
  for (const [k, v] of m.rows) m.rows.set(k, { ...v, pressedBy: "in_app_press" });
}

describe("issue: a full strict cluster gives a clear, retryable error", () => {
  it("stores the confirmation for 15 minutes and hands back the token", async () => {
    const m = memStore();
    const r = await issueIn(m.store, who, "tok_a", binding(), NOW);
    expect(r).toEqual({ token: "tok_a", expiresAt: NOW + CONFIRM_MS });
    expect([...m.rows.values()][0]).toMatchObject({
      channel: "mcp",
      tool: "book_session",
      turnId: null,
      toolCallId: null,
      expiresAt: NOW + CONFIRM_MS,
    });
  });

  it("a refused write throws ConfirmStoreUnavailable with the clear message, no token", async () => {
    const m = memStore({ full: true });
    const err = await issueIn(m.store, who, "tok_a", binding(), NOW).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConfirmStoreUnavailable);
    expect((err as ConfirmStoreUnavailable).op).toBe("issue");
    expect((err as Error).message).toBe(CONFIRM_UNAVAILABLE);
    expect((err as Error).message).toMatch(/nothing has changed/i);
    expect((err as Error).message).toMatch(/try again/i);
    // The cause is kept for the log line, never shown.
    expect(((err as Error).cause as Error).message).toMatch(/OOM/);
    expect(m.rows.size).toBe(0);
  });
});

describe("consume: issue → consume works, once", () => {
  it("a valid token for exactly this binding confirms, then is gone", async () => {
    const m = memStore();
    const b = binding();
    await issueIn(m.store, who, "tok_a", b, NOW);
    press(m);
    const o = await consumeIn(m.store, who, "tok_a", b, clock(NOW + 60_000));
    expect(o.kind).toBe("confirmed");
    const write = o.kind === "confirmed" ? o.write : null;
    expect(assertConfirmed(write, "book_session", { athleteId: "ath_1", sessionId: "evt_1" })).toBe(
      "tok_a",
    );
    expect(m.rows.size).toBe(0);
    // Single use: the second press finds nothing.
    expect(await consumeIn(m.store, who, "tok_a", b, clock(NOW + 61_000))).toEqual({
      kind: "missing",
    });
  });

  it("the chat binding (question + tool call) must match too", async () => {
    const m = memStore();
    const b = binding({ channel: "chat", turnId: "turn_1", toolCallId: "c1_0" });
    await issueIn(m.store, who, "tok_c", b, NOW);
    expect(
      (await consumeIn(m.store, who, "tok_c", { ...b, toolCallId: "c1_1" }, clock())).kind,
    ).toBe("mismatch");
    expect((await consumeIn(m.store, who, "tok_c", b, clock())).kind).toBe("confirmed");
  });

  it("a mismatch leaves the token for the right arguments", async () => {
    const m = memStore();
    const b = binding();
    await issueIn(m.store, who, "tok_a", b, NOW);
    press(m);
    const other = binding({ args: '[["athleteId","ath_2"],["sessionId","evt_1"]]' });
    expect(await consumeIn(m.store, who, "tok_a", other, clock())).toEqual({ kind: "mismatch" });
    expect(m.rows.size).toBe(1);
    expect(m.calls).not.toContain("getAndDelete");
    expect((await consumeIn(m.store, who, "tok_a", b, clock())).kind).toBe("confirmed");
  });

  it("an MCP token nobody has pressed stays waiting, and is not taken (ACA-2754)", async () => {
    const m = memStore();
    const b = binding();
    await issueIn(m.store, who, "tok_a", b, NOW);
    expect(await consumeIn(m.store, who, "tok_a", b, clock())).toEqual({ kind: "waiting" });
    expect(m.rows.size).toBe(1);
    expect(m.calls).not.toContain("getAndDelete");
    press(m);
    expect((await consumeIn(m.store, who, "tok_a", b, clock())).kind).toBe("confirmed");
  });

  it("another person's key never finds the token", async () => {
    const m = memStore();
    await issueIn(m.store, who, "tok_a", binding(), NOW);
    expect(
      await consumeIn(m.store, { tenant: "ten_1", user: "usr_2" }, "tok_a", binding(), clock()),
    ).toEqual({ kind: "missing" });
    expect(
      await consumeIn(m.store, { tenant: "ten_2", user: "usr_1" }, "tok_a", binding(), clock()),
    ).toEqual({ kind: "missing" });
  });
});

describe("consume: a missing token and a failed read are told apart", () => {
  it("never issued, expired, or malformed: missing", async () => {
    const m = memStore();
    expect(await consumeIn(m.store, who, "tok_never", binding(), clock())).toEqual({
      kind: "missing",
    });
    await issueIn(m.store, who, "tok_old", binding(), NOW);
    expect(
      await consumeIn(m.store, who, "tok_old", binding(), clock(NOW + CONFIRM_MS + 1)),
    ).toEqual({ kind: "missing" });
    for (const t of [undefined, null, "", "x".repeat(65)])
      expect(await consumeIn(m.store, who, t, binding(), clock())).toEqual({ kind: "missing" });
  });

  it("a malformed token never reaches the store", async () => {
    const m = memStore({ failReads: true });
    expect(await consumeIn(m.store, who, "x".repeat(65), binding(), clock())).toEqual({
      kind: "missing",
    });
    expect(m.calls).toEqual([]);
    expect(tokenShapeOk("x".repeat(64))).toBe(true);
    expect(tokenShapeOk(42)).toBe(false);
  });

  it("a failed read is unavailable, never missing", async () => {
    const m = memStore();
    await issueIn(m.store, who, "tok_a", binding(), NOW);
    press(m);
    m.opts.failReads = true;
    const o = await consumeIn(m.store, who, "tok_a", binding(), clock());
    expect(o.kind).toBe("unavailable");
    expect(o).toMatchObject({ error: expect.objectContaining({ message: "connection reset" }) });
    // The person's yes is not used up: once the store answers, the same token confirms.
    m.opts.failReads = false;
    expect((await consumeIn(m.store, who, "tok_a", binding(), clock())).kind).toBe("confirmed");
  });

  it("a failed take (after a good read) is unavailable too", async () => {
    const m = memStore();
    await issueIn(m.store, who, "tok_a", binding(), NOW);
    press(m);
    m.opts.failTake = true;
    expect((await consumeIn(m.store, who, "tok_a", binding(), clock())).kind).toBe("unavailable");
    m.opts.failTake = false;
    expect((await consumeIn(m.store, who, "tok_a", binding(), clock())).kind).toBe("confirmed");
  });

  it("Encore's CacheMiss counts as missing, not as a failed read", async () => {
    const miss = Object.assign(new Error('cache key "x" not found'), { name: "CacheMiss" });
    const store: ConfirmStore = {
      set: async () => undefined,
      get: async () => Promise.reject(miss),
      getAndDelete: async () => Promise.reject(miss),
      delete: async () => undefined,
    };
    expect(await consumeIn(store, who, "tok_a", binding(), clock())).toEqual({ kind: "missing" });
  });

  it("two presses racing: only one confirms, the other finds the token gone", async () => {
    const m = memStore();
    const b = binding();
    await issueIn(m.store, who, "tok_a", b, NOW);
    press(m);
    const [x, y] = await Promise.all([
      consumeIn(m.store, who, "tok_a", b, clock()),
      consumeIn(m.store, who, "tok_a", b, clock()),
    ]);
    expect([x.kind, y.kind].sort()).toEqual(["confirmed", "missing"]);
  });
});
