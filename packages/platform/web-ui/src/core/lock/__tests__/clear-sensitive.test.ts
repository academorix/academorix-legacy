import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { clearSensitiveQueries, isSensitiveQuery } from "../clear-sensitive";
import { createSessionLock } from "../lock-store";

/*
 * While locked, nothing sensitive stays in the page: the reads the endpoint registry marks
 * sensitive (`gcTime: 0`, `meta.persist: false`) are removed from the cache the moment the page
 * locks; the rest stays so the page comes back at once after unlocking.
 */

function seeded() {
  const qc = new QueryClient();
  // An ordinary read.
  qc.setQueryData(["athletes", "list"], [{ id: "ath_1" }]);
  // A sensitive read as the endpoint registry declares it (medical card), cached by an observer.
  qc.getQueryCache().build(qc, {
    queryKey: ["medical", "card", "ath_1"],
    gcTime: 0,
    meta: { persist: false },
  });
  qc.setQueryData(["medical", "card", "ath_1"], { allergies: "fake" });
  // Another sensitive one, marked by `persist: false` alone.
  qc.getQueryCache().build(qc, { queryKey: ["safeguarding", "case"], meta: { persist: false } });
  qc.setQueryData(["safeguarding", "case"], { id: "fake" });
  return qc;
}

describe("clearing sensitive caches on lock", () => {
  it("knows a sensitive query", () => {
    expect(isSensitiveQuery({ options: { gcTime: 0 } })).toBe(true);
    expect(isSensitiveQuery({ options: {}, meta: { persist: false } })).toBe(true);
    expect(isSensitiveQuery({ options: { gcTime: 300_000 } })).toBe(false);
  });

  it("removes the sensitive reads and keeps the rest", async () => {
    const qc = seeded();
    expect(await clearSensitiveQueries(qc)).toBe(2);
    expect(qc.getQueryData(["medical", "card", "ath_1"])).toBeUndefined();
    expect(qc.getQueryData(["safeguarding", "case"])).toBeUndefined();
    expect(qc.getQueryData(["athletes", "list"])).toEqual([{ id: "ath_1" }]);
  });

  it("runs when the lock store locks (the app's subscription)", async () => {
    const qc = seeded();
    const store = createSessionLock();
    store.subscribe(() => {
      if (store.locked()) void clearSensitiveQueries(qc);
    });
    expect(qc.getQueryData(["safeguarding", "case"])).toBeDefined();
    store.lock("idle");
    await new Promise((r) => setTimeout(r, 0));
    expect(qc.getQueryData(["safeguarding", "case"])).toBeUndefined();
    expect(qc.getQueryData(["athletes", "list"])).toBeDefined();
  });
});
