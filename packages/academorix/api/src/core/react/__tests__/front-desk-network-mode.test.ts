import { describe, expect, it, vi } from "vitest";

import type { AcademorixClient } from "#core/client";
import { deskWriteOptions } from "../front-desk";

const api = { deskCheckIn: vi.fn(async (a: unknown) => a) } as unknown as AcademorixClient;
const qc = { invalidateQueries: vi.fn(async (_f: unknown) => undefined) };

describe("desk writes and networkMode (MB-7, ACA-722)", () => {
  it("leaves networkMode out by default: the library's default behaviour is unchanged", () => {
    expect("networkMode" in deskWriteOptions(api, qc, "deskCheckIn")).toBe(false);
    expect("networkMode" in deskWriteOptions(api, qc, "deskCheckIn", ["safety"], 0)).toBe(false);
    expect("retry" in deskWriteOptions(api, qc, "deskCheckIn")).toBe(false);
  });

  it("passes networkMode 'always' to the mutation, next to gcTime, with no library retry", () => {
    const o = deskWriteOptions(api, qc, "deskCheckIn", ["safety"], 0, { networkMode: "always" });
    expect(o.networkMode).toBe("always");
    expect(o.retry).toBe(false);
    expect(o.gcTime).toBe(0);
  });

  it("still sends the call with an idempotency key and refreshes the desk and audit roots", async () => {
    const o = deskWriteOptions(api, qc, "deskCheckIn", ["safety"], undefined, {
      networkMode: "always",
    });
    const sent = (await o.mutationFn({ athleteId: "ath_1" } as never)) as unknown as {
      idempotencyKey: string;
    };
    expect(sent.idempotencyKey.length).toBeGreaterThan(0);
    await o.onSettled(undefined, null, { athleteId: "ath_1" } as never);
    const roots = qc.invalidateQueries.mock.calls.map(
      (c) => (c[0] as { queryKey: string[] }).queryKey[0],
    );
    expect(roots).toEqual(["frontDesk", "audit", "safety"]);
  });
});
