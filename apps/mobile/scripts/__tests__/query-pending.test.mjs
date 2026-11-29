import { describe, expect, it } from "vitest";

import { bareSkeletonLines, findBareSkeletons } from "../query-pending.mjs";

describe("bareSkeletonLines", () => {
  it("flags a skeleton returned, ternaried or passed as a list's pending branch", () => {
    expect(bareSkeletonLines("if (!q.data) return <ListSkeleton rows={3} />;")).toEqual([1]);
    expect(bareSkeletonLines("a\n{loading ? <ListSkeleton /> : null}")).toEqual([2]);
    expect(bareSkeletonLines("{loading && <ListSkeleton />}")).toEqual([1]);
    expect(bareSkeletonLines("pending={<ListSkeleton rows={5} />}")).toEqual([1]);
  });

  it("accepts QueryPending and a skeleton handed to QueryState", () => {
    expect(bareSkeletonLines("if (!q.data) return <QueryPending query={q} />;")).toEqual([]);
    expect(
      bareSkeletonLines("<QueryState query={q} skeleton={<ListSkeleton rows={2} />}>"),
    ).toEqual([]);
  });
});

describe("findBareSkeletons", () => {
  it("reports path:line for tsx files, skipping tests and the component itself", () => {
    const bare = "return <ListSkeleton />;";
    const files = {
      "app/a.tsx": bare,
      "app/b.tsx": "return <QueryPending query={q} />;",
      "app/a.test.tsx": bare,
      "src/components/ui/screen.tsx": bare,
      "lib/c.ts": bare,
    };
    expect(findBareSkeletons(files)).toEqual(["app/a.tsx:1"]);
  });
});
