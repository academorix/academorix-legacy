import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../../core/errors";
import { batchedRefresh, isDataWrite, refreshOnWrites } from "../batched-refresh";

describe("batchedRefresh", () => {
  it("refreshes each key once for any number of writes in a tick", async () => {
    const invalidateQueries = vi.fn();
    const refresh = batchedRefresh({ invalidateQueries }, ["admin", "tenant", "data"]);
    for (let i = 0; i < 5; i++) refresh();
    await Promise.resolve();
    expect(invalidateQueries).toHaveBeenCalledTimes(3);
    refresh();
    await Promise.resolve();
    expect(invalidateQueries).toHaveBeenCalledTimes(6);
  });
});

describe("refreshOnWrites", () => {
  it("treats Refine's auth mutations as not-writes", () => {
    expect(isDataWrite(["auth", "onError"])).toBe(false);
    expect(isDataWrite(["auth", "logout"])).toBe(false);
    expect(isDataWrite(["data", "default", "update"])).toBe(true);
    expect(isDataWrite(undefined)).toBe(true);
  });

  /*
   * The console's /settings/languages loop for a front-desk user: a read the caller may not
   * make (403), Refine's useCustom firing `useOnError` (a mutation) on the error, the console
   * refreshing every query on any mutation success → refetch → 403 → onError → …
   */
  it("fetches a permission_denied read once, however many onError mutations follow", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const stop = refreshOnWrites(qc, ["admin", "tenant", "data"]);
    const queryFn = vi.fn(() =>
      Promise.reject(new ApiError("permission_denied", "missing permission structure.view")),
    );
    const observer = new QueryObserver(qc, { queryKey: ["data", "default", "custom"], queryFn });
    const onError = () =>
      qc
        .getMutationCache()
        .build(qc, { mutationKey: ["auth", "onError"], mutationFn: async () => ({}) })
        .execute(undefined);
    // Refine's error effect: every error result runs the onError mutation.
    const unsubscribe = observer.subscribe((r) => {
      if (r.isError && !r.isFetching) void onError();
    });

    await vi.waitFor(() => expect(observer.getCurrentResult().isError).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(queryFn).toHaveBeenCalledTimes(1);

    // A real write still refreshes it.
    await qc
      .getMutationCache()
      .build(qc, { mutationKey: ["data", "default", "update"], mutationFn: async () => ({}) })
      .execute(undefined);
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 50));
    expect(queryFn).toHaveBeenCalledTimes(2);

    unsubscribe();
    stop();
  });
});
