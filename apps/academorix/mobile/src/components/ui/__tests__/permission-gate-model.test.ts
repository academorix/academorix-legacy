import { ApiError, NotAvailableError } from "@academorix/api";
import { HttpApiError } from "@academorix/api/http";
import { describe, expect, it, vi } from "vitest";

import { ERROR_COPY, errorKind } from "../error-kind";
import { gateQuery, gateWaits, permissionGateView, type GateRead } from "../permission-gate-model";
import { queryView } from "../query-view";

const loading: GateRead = { ready: false, error: undefined };
const answered: GateRead = { ready: true, error: undefined };
const failed = (error: unknown): GateRead => ({ ready: false, error });
/** What the live client throws (packages/academorix/api/src/core/http/errors.ts `toApiError`). */
const live = (encoreCode: string, status: number) =>
  new HttpApiError("unavailable", encoreCode, [], encoreCode, status);

describe("permissionGateView (ACA-2933)", () => {
  it("shows the screen when the permission read answered yes", () => {
    expect(permissionGateView(answered, true, true)).toBe("allowed");
  });

  it("keeps the role message when the permission read answered no", () => {
    expect(permissionGateView(answered, false, true)).toBe("denied");
    // An answer already in stays an answer when the phone goes offline afterwards.
    expect(permissionGateView(answered, false, false)).toBe("denied");
  });

  it("waits, never a role message, while the permission read is still running", () => {
    expect(permissionGateView(loading, false, true)).toBe("pending");
    expect(permissionGateView({ ready: false, error: null }, false, true)).toBe("pending");
  });

  it("is can't-reach, never a role message, when the phone is offline before an answer", () => {
    expect(permissionGateView(loading, false, false)).toBe("unreachable");
    expect(permissionGateView(failed(new ApiError("permission_denied", "x")), false, false)).toBe(
      "unreachable",
    );
  });

  it("is can't-reach when the read never reached the server", () => {
    expect(permissionGateView(failed(new TypeError("Network request failed")), false, true)).toBe(
      "unreachable",
    );
    expect(permissionGateView(failed(new TypeError("Failed to fetch")), false, true)).toBe(
      "unreachable",
    );
    // The live client folds a request that got no answer into `unavailable` with status 0.
    expect(permissionGateView(failed(live("network", 0)), false, true)).toBe("unreachable");
  });

  it("is can't-reach for a timeout or a 5xx", () => {
    for (const error of [
      new Error("timeout of 10000ms exceeded"),
      new ApiError("unavailable", "x"),
      live("internal", 500),
      live("unavailable", 503),
      live("deadline_exceeded", 504),
      "weird",
    ])
      expect(permissionGateView(failed(error), false, true)).toBe("unreachable");
  });

  it("keeps the role message when the read itself was refused (a real answer)", () => {
    expect(permissionGateView(failed(new ApiError("permission_denied", "x")), false, true)).toBe(
      "denied",
    );
    expect(permissionGateView(failed(new ApiError("unauthenticated", "x")), false, true)).toBe(
      "denied",
    );
    expect(permissionGateView(failed(new ApiError("not_found", "x")), false, true)).toBe("denied");
    expect(permissionGateView(failed(new NotAvailableError("x")), false, true)).toBe("denied");
  });

  it("fails closed: only an answered yes shows the screen", () => {
    const reads: GateRead[] = [
      loading,
      failed(new TypeError("Network request failed")),
      failed(new ApiError("unavailable", "x")),
      failed(new ApiError("permission_denied", "x")),
    ];
    for (const read of reads)
      for (const online of [true, false])
        // `allowed` is never trusted before the read answered.
        expect(permissionGateView(read, true, online)).not.toBe("allowed");
  });
});

describe("gateWaits", () => {
  it("is true only for the loading and can't-reach states", () => {
    expect(gateWaits("pending")).toBe(true);
    expect(gateWaits("unreachable")).toBe(true);
    expect(gateWaits("allowed")).toBe(false);
    expect(gateWaits("denied")).toBe(false);
  });
});

describe("gateQuery", () => {
  it("draws the loading skeleton while the read runs", () => {
    expect(queryView(gateQuery(loading, true), true)).toBe("loading");
  });

  it("draws the offline state when the phone is offline", () => {
    expect(queryView(gateQuery(loading, false), false)).toBe("offline");
    const q = gateQuery(failed(new TypeError("Network request failed")), false);
    expect(queryView(q, false)).toBe("offline");
  });

  it("draws the can't-reach state with Try again for a network or server failure", () => {
    for (const error of [
      new TypeError("Network request failed"),
      new ApiError("unavailable", "x"),
    ]) {
      const q = gateQuery(failed(error), true);
      expect(queryView(q, true)).toBe("error");
      const kind = errorKind(q.error, true);
      expect(kind === "network" || kind === "server").toBe(true);
      expect(ERROR_COPY[kind].action).toBe("retry");
    }
  });

  it("Try again re-reads the permissions", () => {
    const retry = vi.fn();
    gateQuery(failed(new ApiError("unavailable", "x")), true, retry).refetch();
    expect(retry).toHaveBeenCalledOnce();
  });

  it("carries no error once the read has answered", () => {
    const q = gateQuery({ ready: true, error: new Error("stale") }, true);
    expect(q.isError).toBe(false);
    expect(q.error).toBeNull();
  });
});
