import { QueryClient } from "@tanstack/react-query";
import { describe, expect, expectTypeOf, it } from "vitest";

import type { CallOptions, OversightApi, OversightCalls, WithCallOptions } from "../index";
import { CancelledError, isApiError, isCancelled, isRetryableError } from "../index";
import { createFixtureOversightApi } from "../core/fixture/index";
import { oversightReadOptions } from "../core/react/hooks";

/*
 * Cancellation (apps/academorix/help/src/internal/specs/oversight-api.md, "Wire protocol"): every call takes
 * `options?: { signal }`. A call whose signal is aborted before it starts or while it waits
 * rejects with `CancelledError`, and a write that had not committed does not commit.
 */

describe("the call options type", () => {
  it("gives every call an optional second argument and keeps its input as it was", () => {
    type Probe = WithCallOptions<{
      none(): Promise<number>;
      optional(input?: { a: string }): Promise<number>;
      required(input: { a: string }): Promise<number>;
      plain: string;
    }>;
    expectTypeOf<Probe["none"]>().toEqualTypeOf<
      (input?: undefined, options?: CallOptions) => Promise<number>
    >();
    expectTypeOf<Probe["optional"]>().toEqualTypeOf<
      (input?: { a: string }, options?: CallOptions) => Promise<number>
    >();
    expectTypeOf<Probe["required"]>().toEqualTypeOf<
      (input: { a: string }, options?: CallOptions) => Promise<number>
    >();
    expectTypeOf<Probe["plain"]>().toEqualTypeOf<string>();
  });

  it("applies to the whole contract: a read with no input, a write with a key", () => {
    expectTypeOf<OversightCalls["getSession"]>()
      .parameter(1)
      .toEqualTypeOf<CallOptions | undefined>();
    expectTypeOf<OversightCalls["setReportStarred"]>()
      .parameter(1)
      .toEqualTypeOf<CallOptions | undefined>();
    // A call with no signal is still a call (compiled, never run).
    const _calls = (api: OversightApi) => [
      api.getSession(),
      api.listAcademies(),
      api.listAcademies({ limit: 5 }),
      api.getSession(undefined, { signal: new AbortController().signal }),
    ];
    expect(typeof _calls).toBe("function");
  });
});

async function signedIn(latencyMs: number) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId: "auth_nysa" });
  const official = (await api.demo!.listDemoOfficials()).find(
    (o) => o.role === "head_of_licensing",
  )!;
  await api.demo!.signInAs({ officialId: official.id, idempotencyKey: "cancel-test-in" });
  // The same world, slowed down for the calls under test.
  const slow = createFixtureOversightApi({ latencyMs, authorityId: "auth_nysa" });
  await slow.demo!.signInAs({ officialId: official.id, idempotencyKey: "cancel-test-in" });
  return { api, slow };
}

const reasonOf = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (e) {
    return e;
  }
  throw new Error("expected the call to fail");
};

describe("the fixture honours the signal", () => {
  it("rejects a read whose signal is already aborted, with CancelledError", async () => {
    const { slow } = await signedIn(5);
    const c = new AbortController();
    c.abort();
    const e = await reasonOf(() => slow.getSession(undefined, { signal: c.signal }));
    expect(e).toBeInstanceOf(CancelledError);
    expect(isCancelled(e)).toBe(true);
    // It is not the contract's conflict kind, and nothing retries it.
    expect(isApiError(e, "aborted")).toBe(false);
    expect(isRetryableError(e)).toBe(false);
  });

  it("rejects a read that is aborted while it waits, without waiting out the latency", async () => {
    const { slow } = await signedIn(1_000);
    const c = new AbortController();
    const started = Date.now();
    const pending = reasonOf(() => slow.listAcademies({}, { signal: c.signal }));
    setTimeout(() => c.abort(), 10);
    expect(await pending).toBeInstanceOf(CancelledError);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it("answers normally when the signal never fires", async () => {
    const { slow } = await signedIn(5);
    const c = new AbortController();
    const page = await slow.listAcademies({ limit: 3 }, { signal: c.signal });
    expect(page.items.length).toBe(3);
  });

  it("does not commit a write aborted before it starts", async () => {
    const { slow } = await signedIn(5);
    const before = await slow.listReports();
    const target = before.groups[0]!.reports[0]!;
    const c = new AbortController();
    c.abort();
    const e = await reasonOf(() =>
      slow.setReportStarred(
        { reportId: target.id, starred: !target.starred, idempotencyKey: "cancel-w1" },
        { signal: c.signal },
      ),
    );
    expect(e).toBeInstanceOf(CancelledError);
    const after = await slow.listReports();
    expect(after.groups[0]!.reports[0]!.starred).toBe(target.starred);
  });

  it("does not commit a write aborted while it waits, and the same key can still be used", async () => {
    const { slow } = await signedIn(200);
    const before = await slow.listReports();
    const target = before.groups[0]!.reports[0]!;
    const c = new AbortController();
    const pending = reasonOf(() =>
      slow.setReportStarred(
        { reportId: target.id, starred: !target.starred, idempotencyKey: "cancel-w2" },
        { signal: c.signal },
      ),
    );
    setTimeout(() => c.abort(), 20);
    expect(await pending).toBeInstanceOf(CancelledError);
    const mid = await slow.listReports();
    expect(mid.groups[0]!.reports[0]!.starred).toBe(target.starred);
    // Nothing was recorded for the key, so the intent can be sent again and commits once.
    const again = await slow.setReportStarred({
      reportId: target.id,
      starred: !target.starred,
      idempotencyKey: "cancel-w2",
    });
    expect(again.starred).toBe(!target.starred);
    const done = await slow.listReports();
    expect(done.groups[0]!.reports[0]!.starred).toBe(!target.starred);
  });

  it("a write that committed answers its first result to a replay even with a signal", async () => {
    const { slow } = await signedIn(5);
    const before = await slow.listReports();
    const target = before.groups[0]!.reports[0]!;
    const input = { reportId: target.id, starred: !target.starred, idempotencyKey: "cancel-w3" };
    const first = await slow.setReportStarred(input);
    const replay = await slow.setReportStarred(input, { signal: new AbortController().signal });
    expect(replay).toEqual(first);
  });

  it("leaves the demo extension alone", async () => {
    const { slow } = await signedIn(5);
    expect(slow.demo).not.toBeNull();
  });
});

describe("the read hook passes react-query's signal", () => {
  it("aborts the call when the query is cancelled", async () => {
    const { slow } = await signedIn(1_000);
    const seen: (AbortSignal | undefined)[] = [];
    const spy = {
      ...slow,
      listAcademies: (q: unknown, options?: CallOptions) => {
        seen.push(options?.signal);
        return slow.listAcademies(q as never, options);
      },
    } as unknown as OversightCalls;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const opts = oversightReadOptions(spy, "academies", "listAcademies", { limit: 3 });
    const pending = qc.fetchQuery(opts).catch((e: unknown) => e);
    await new Promise((r) => setTimeout(r, 20));
    expect(seen).toHaveLength(1);
    expect(seen[0]!.aborted).toBe(false);
    await qc.cancelQueries({ queryKey: opts.queryKey });
    await pending;
    expect(seen[0]!.aborted).toBe(true);
  });

  it("answers when nothing cancels", async () => {
    const { api } = await signedIn(0);
    const qc = new QueryClient();
    const page = await qc.fetchQuery(
      oversightReadOptions(api, "academies", "listAcademies", { limit: 3 }),
    );
    expect(page.items.length).toBe(3);
  });
});
