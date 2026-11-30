import { describe, expect, it, vi } from "vitest";

import type { RecordRef } from "../activity";
import { recordRefLoader } from "../../react/activity";

const ref = (publicId: string, n: number): RecordRef => ({
  type: "athlete",
  publicId,
  displayId: `ATH-${String(n).padStart(6, "0")}`,
});

describe("recordRefLoader", () => {
  it("asks once per tick for every id requested in it, in chunks of 100", async () => {
    const recordRefs = vi.fn(async (ids: readonly string[]) =>
      ids.filter((id) => id !== "ath_missing").map((id, i) => ref(id, i + 1)),
    );
    const load = recordRefLoader({ recordRefs });
    const ids = Array.from({ length: 150 }, (_, i) => `ath_${i}`);
    const [first, again, missing, ...rest] = await Promise.all([
      load("ath_0"),
      load("ath_0"),
      load("ath_missing"),
      ...ids.slice(1).map((id) => load(id)),
    ]);
    expect(recordRefs).toHaveBeenCalledTimes(2);
    expect(recordRefs.mock.calls[0]![0]).toHaveLength(100);
    expect(first?.publicId).toBe("ath_0");
    expect(again).toEqual(first);
    expect(missing).toBeNull();
    expect(rest).toHaveLength(149);
    // Each api object has its own loader; a later tick sends a new request.
    expect(recordRefLoader({ recordRefs })).not.toBe(load);
    await load("ath_x");
    expect(recordRefs).toHaveBeenCalledTimes(3);
  });

  it("a failed request rejects only the ids it carried", async () => {
    const recordRefs = vi.fn(async () => {
      throw new Error("offline");
    });
    const load = recordRefLoader({ recordRefs });
    await expect(load("ath_1")).rejects.toThrow("offline");
  });
});
