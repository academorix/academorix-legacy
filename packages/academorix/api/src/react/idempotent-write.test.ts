import { describe, expect, it, vi } from "vitest";

import type { AcademorixClient } from "../client";
import { idempotentWriteOptions } from "./idempotent-write";

const client = (impl: (a: unknown) => unknown) =>
  ({ respondRsvp: vi.fn(async (a: unknown) => impl(a)) }) as unknown as AcademorixClient;
const queryClient = () => ({ invalidateQueries: vi.fn(async (_filters: unknown) => undefined) });

describe("idempotentWriteOptions", () => {
  it("adds a fresh idempotency key when the caller gave none, and calls the method once", async () => {
    const api = client((a) => a);
    const qc = queryClient();
    const o = idempotentWriteOptions(api, qc, "respondRsvp", { roots: ["events"] });
    const sent = (await o.mutationFn({ eventId: "evt_1", answer: "yes" } as never)) as unknown as {
      idempotencyKey: string;
    };
    expect(typeof sent.idempotencyKey).toBe("string");
    expect(sent.idempotencyKey.length).toBeGreaterThan(0);
    expect(api.respondRsvp).toHaveBeenCalledTimes(1);
  });

  it("keeps the key a retry passes back", async () => {
    const api = client((a) => a);
    const o = idempotentWriteOptions(api, queryClient(), "respondRsvp", { roots: [] });
    const sent = (await o.mutationFn({ idempotencyKey: "k-1" } as never)) as unknown as {
      idempotencyKey: string;
    };
    expect(sent.idempotencyKey).toBe("k-1");
  });

  it("refreshes exactly the given roots when the write settles, and no other", async () => {
    const qc = queryClient();
    const o = idempotentWriteOptions(
      client(() => null),
      qc,
      "respondRsvp",
      {
        roots: ["events", "family"],
      },
    );
    await o.onSettled(undefined, null, {} as never);
    expect(qc.invalidateQueries.mock.calls.map((c) => c[0])).toEqual([
      { queryKey: ["events"] },
      { queryKey: ["family"] },
    ]);
  });

  it("takes the roots from the input when given a function", async () => {
    const qc = queryClient();
    const o = idempotentWriteOptions(
      client(() => null),
      qc,
      "respondRsvp",
      {
        roots: (input) => ["event", String((input as { eventId?: string }).eventId)],
      },
    );
    await o.onSettled(undefined, null, { eventId: "evt_9" } as never);
    expect(qc.invalidateQueries.mock.calls.map((c) => c[0])).toEqual([
      { queryKey: ["event"] },
      { queryKey: ["evt_9"] },
    ]);
  });

  it("sets gcTime only when given, and passes optimistic options through", () => {
    const onMutate = () => undefined;
    const api = client(() => null);
    const plain = idempotentWriteOptions(api, queryClient(), "respondRsvp", { roots: [] });
    expect("gcTime" in plain).toBe(false);
    const secret = idempotentWriteOptions(api, queryClient(), "respondRsvp", {
      roots: [],
      gcTime: 0,
      options: { onMutate },
    });
    expect(secret.gcTime).toBe(0);
    expect((secret as { onMutate?: unknown }).onMutate).toBe(onMutate);
  });

  it("a caller's onSettled runs after the refresh instead of being replaced", async () => {
    const qc = queryClient();
    const order: string[] = [];
    qc.invalidateQueries.mockImplementation(async () => {
      order.push("refresh");
    });
    const onSettled = vi.fn(async () => {
      order.push("caller");
    });
    const o = idempotentWriteOptions(
      client(() => null),
      qc,
      "respondRsvp",
      {
        roots: ["events"],
        options: { onSettled },
      },
    );
    await o.onSettled("data" as never, null, { eventId: "evt_1" } as never, "ctx");
    expect(order).toEqual(["refresh", "caller"]);
    expect(onSettled).toHaveBeenCalledWith("data", null, { eventId: "evt_1" }, "ctx");
  });

  it("types the mutation context from onMutate, so onError and onSettled get it back", async () => {
    type Ctx = { before: string[] };
    const seen: Ctx[] = [];
    const o = idempotentWriteOptions<"respondRsvp", Ctx, Error>(
      client(() => null),
      queryClient(),
      "respondRsvp",
      {
        roots: [],
        options: {
          onMutate: async () => ({ before: ["snapshot"] }),
          onError: (_error, _input, ctx) => {
            if (ctx) seen.push(ctx);
          },
          onSettled: (_data, _error, _input, ctx) => {
            if (ctx) seen.push(ctx);
          },
        },
      },
    );
    const ctx = await o.onMutate?.({} as never, {} as never);
    expect(ctx).toEqual({ before: ["snapshot"] });
    o.onError?.(new Error("x"), {} as never, ctx, {} as never);
    await o.onSettled(undefined, new Error("x"), {} as never, ctx);
    expect(seen).toEqual([{ before: ["snapshot"] }, { before: ["snapshot"] }]);
  });
});
