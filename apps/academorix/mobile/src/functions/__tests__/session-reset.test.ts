import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import { resetPerUserState } from "../session-reset.function";

describe("resetPerUserState (sign-out / account switch)", () => {
  it("leaves no query data, mutation or API state from the previous person", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["me"], { user: { id: "usr_a" } });
    qc.setQueryData(["family", "home"], { children: ["Ali"] });
    const forgetApiState = vi.fn();
    const clearImageCache = vi.fn();
    const forgetMemberConfig = vi.fn();

    await resetPerUserState({
      forgetApiState,
      queryClient: qc,
      clearImageCache,
      forgetMemberConfig,
    });

    expect(qc.getQueryCache().getAll()).toHaveLength(0);
    expect(qc.getMutationCache().getAll()).toHaveLength(0);
    expect(forgetApiState).toHaveBeenCalledTimes(1);
    expect(clearImageCache).toHaveBeenCalledTimes(1);
    expect(forgetMemberConfig).toHaveBeenCalledTimes(1);
  });

  it("cancels an in-flight query so its late answer never reaches the next person", async () => {
    const qc = new QueryClient();
    let resolve!: (v: string) => void;
    const pending = qc
      .fetchQuery({
        queryKey: ["family", "home"],
        queryFn: () => new Promise<string>((r) => (resolve = r)),
      })
      .catch(() => "cancelled");

    await resetPerUserState({ forgetApiState: () => undefined, queryClient: qc });
    resolve("previous person's data");

    expect(await pending).toBe("cancelled");
    expect(qc.getQueryData(["family", "home"])).toBeUndefined();
  });

  it("wipes the offline queue only when asked (sign-out), and survives its failure", async () => {
    const wipeOfflineQueue = vi.fn(() => Promise.reject(new Error("no sqlite")));
    await resetPerUserState({
      forgetApiState: () => undefined,
      queryClient: new QueryClient(),
      wipeOfflineQueue,
    });
    expect(wipeOfflineQueue).toHaveBeenCalledTimes(1);
  });

  it("wipes Match Day's queues when asked (sign-out), even after the offline queue fails", async () => {
    const wipeMatchQueues = vi.fn(async () => 2);
    await resetPerUserState({
      forgetApiState: () => undefined,
      queryClient: new QueryClient(),
      wipeOfflineQueue: () => Promise.reject(new Error("no sqlite")),
      wipeMatchQueues,
    });
    expect(wipeMatchQueues).toHaveBeenCalledTimes(1);
  });

  it("still clears the cache when a cleanup step fails", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["me"], { user: { id: "usr_a" } });
    await resetPerUserState({
      forgetApiState: () => Promise.reject(new Error("offline")),
      queryClient: qc,
      clearImageCache: () => {
        throw new Error("no native module");
      },
    });
    expect(qc.getQueryData(["me"])).toBeUndefined();
  });

  it("forgets the idempotency keys held between screens, and survives a store that throws", async () => {
    const qc = new QueryClient();
    const forgetRequestKeys = vi.fn(() => {
      throw new Error("boom");
    });
    const forgetApiState = vi.fn();

    await expect(
      resetPerUserState({ forgetApiState, queryClient: qc, forgetRequestKeys }),
    ).resolves.toBeUndefined();

    expect(forgetRequestKeys).toHaveBeenCalledTimes(1);
  });

  it("drops a waiting app-icon choice, and a store that throws does not block the rest", async () => {
    const qc = new QueryClient();
    const dropPendingAppIcon = vi.fn(() => {
      throw new Error("store failed");
    });
    const forgetRequestKeys = vi.fn();
    await resetPerUserState({
      forgetApiState: vi.fn(),
      queryClient: qc,
      dropPendingAppIcon,
      forgetRequestKeys,
    });
    expect(dropPendingAppIcon).toHaveBeenCalledTimes(1);
    expect(forgetRequestKeys).toHaveBeenCalledTimes(1);
  });
  it("forgets a phone camera's credential on every reset (ACA-2830)", async () => {
    const qc = new QueryClient();
    const forgetCameraCredential = vi.fn();
    await resetPerUserState({
      forgetApiState: () => undefined,
      queryClient: qc,
      forgetCameraCredential,
    });
    expect(forgetCameraCredential).toHaveBeenCalledTimes(1);
  });

  it("a camera credential store that fails never blocks the reset", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["me"], { user: { id: "usr_a" } });
    await resetPerUserState({
      forgetApiState: () => undefined,
      queryClient: qc,
      forgetCameraCredential: () => Promise.reject(new Error("secure store locked")),
    });
    expect(qc.getQueryCache().getAll()).toHaveLength(0);
  });
});
