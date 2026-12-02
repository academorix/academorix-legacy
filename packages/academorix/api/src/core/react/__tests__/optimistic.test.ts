import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { optimisticUpdate } from "../optimistic";

const client = () => {
  const qc = new QueryClient();
  qc.setQueryData(["items", "a"], [1, 2]);
  qc.setQueryData(["items", "b"], [3]);
  qc.setQueryData(["other"], "untouched");
  return qc;
};

describe("optimisticUpdate", () => {
  it("patches at once and restores every query under the roots on error", async () => {
    const qc = client();
    const o = optimisticUpdate(qc, [["items"]], (n: number) => {
      qc.setQueriesData<number[]>({ queryKey: ["items"] }, (d) => (d ? [...d, n] : d));
    });
    const ctx = await o.onMutate(9);
    expect(qc.getQueryData(["items", "a"])).toEqual([1, 2, 9]);
    expect(qc.getQueryData(["items", "b"])).toEqual([3, 9]);

    o.onError(new Error("x"), 9, ctx);
    expect(qc.getQueryData(["items", "a"])).toEqual([1, 2]);
    expect(qc.getQueryData(["items", "b"])).toEqual([3]);
    expect(qc.getQueryData(["other"])).toBe("untouched");
  });

  it("keeps no snapshot when apply skips, so an error restores nothing", async () => {
    const qc = client();
    const o = optimisticUpdate(qc, [["items"]], () => false);
    const ctx = await o.onMutate(1);
    expect(ctx.before).toEqual([]);
    qc.setQueryData(["items", "a"], [7]);
    o.onError(new Error("x"), 1, ctx);
    expect(qc.getQueryData(["items", "a"])).toEqual([7]);
  });
});
