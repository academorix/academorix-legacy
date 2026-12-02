import { MutationObserver, QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import type { AcademorixClient } from "../../client";
import { saveStudioBoardOptions, studioKeys } from "../studio";

/*
 * useSaveStudioBoard is `useMutation(saveStudioBoardOptions(api, qc))`: these drive the same
 * options through a MutationObserver on a real QueryClient, with the Studio home's queries
 * mounted (the boards list and one preview per board).
 */

const view = (id: string, version: number) => ({ id, version, title: `Board ${id}` });

function setup() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const fetches: string[] = [];
  const query = (key: readonly unknown[], data: unknown) =>
    new QueryObserver(qc, {
      queryKey: key,
      queryFn: async () => {
        fetches.push(JSON.stringify(key));
        return data;
      },
    });
  const saved = view("brd_new", 1);
  const api = {
    saveStudioBoard: vi.fn(async () => saved),
  } as unknown as AcademorixClient;
  return { qc, fetches, query, api, saved };
}

describe("saveStudioBoardOptions (useSaveStudioBoard)", () => {
  it("refetches the lists, leaves other boards' documents alone and caches the saved board", async () => {
    const { qc, fetches, query, api, saved } = setup();
    // The Studio home: the boards list and a preview for each existing board.
    const mounted = [
      query(studioKeys.boards(), [view("brd_a", 1), view("brd_b", 1)]),
      query(studioKeys.board("brd_a"), view("brd_a", 1)),
      query(studioKeys.board("brd_b"), view("brd_b", 1)),
    ];
    const offs = mounted.map((o) => o.subscribe(() => {}));
    await vi.waitFor(() => expect(fetches).toHaveLength(3));
    fetches.length = 0;

    const order: string[] = [];
    const m = new MutationObserver(qc, saveStudioBoardOptions(api, qc));
    // Mounted, as in a component: mutate's own callbacks reach subscribed observers only.
    const offMutation = m.subscribe(() => {});
    await m.mutate({ title: "New", sportKey: "football", teamId: null } as never, {
      // The caller's onSuccess (navigate to the new board) runs once the refetches are done.
      onSuccess: () => order.push(`navigate after ${fetches.length} refetch(es)`),
    });

    expect(fetches).toEqual([JSON.stringify(studioKeys.boards())]);
    expect(qc.getQueryState(studioKeys.board("brd_a"))?.isInvalidated).toBe(false);
    expect(qc.getQueryState(studioKeys.board("brd_b"))?.isInvalidated).toBe(false);
    expect(qc.getQueryData(studioKeys.board("brd_new"))).toEqual(saved);
    // (mutate's own callbacks are notified on the next tick)
    await vi.waitFor(() => expect(order).toEqual(["navigate after 1 refetch(es)"]));
    offMutation();
    offs.forEach((off) => off());
  });

  it("refetches the saved board itself when it is open", async () => {
    const { qc, fetches, query, api } = setup();
    api.saveStudioBoard = vi.fn(async () => view("brd_a", 2)) as never;
    const offs = [
      query(studioKeys.board("brd_a"), view("brd_a", 2)),
      query(studioKeys.board("brd_b"), view("brd_b", 1)),
    ].map((o) => o.subscribe(() => {}));
    await vi.waitFor(() => expect(fetches).toHaveLength(2));
    fetches.length = 0;

    await new MutationObserver(qc, saveStudioBoardOptions(api, qc)).mutate({
      id: "brd_a",
    } as never);

    expect(fetches).toEqual([JSON.stringify(studioKeys.board("brd_a"))]);
    expect(qc.getQueryData(studioKeys.board("brd_a"))).toEqual(view("brd_a", 2));
    offs.forEach((off) => off());
  });
});
