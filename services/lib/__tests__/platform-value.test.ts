import { describe, expect, it, vi } from "vitest";

import { createPlatformValue, type PlatformValuesReader } from "../platform-value";

/*
 * `createPlatformValue` (HARDCODED-SCAN moves 8 and 10): the platform setting a service reads, with
 * a minute's cache, the code's seed as the fallback, and a test pin. A fake reader stands in for
 * the Settings Service call; the clock is passed in, never slept on.
 */

const KEY = "markets.connect.countries";
const SEED = ["AE"] as const;

/** Stored value as a list of upper-case two-letter words; anything else yields the seed. */
const parse = (stored: unknown): readonly string[] =>
  Array.isArray(stored) && stored.every((v) => typeof v === "string" && v.length === 2)
    ? stored.map((v) => v.toUpperCase())
    : SEED;

function readerOf(values: Record<string, unknown>) {
  return vi.fn<PlatformValuesReader>(async () => ({ values }));
}

describe("createPlatformValue", () => {
  it("applies parse to the stored value and asks for its own key only", async () => {
    const read = readerOf({ [KEY]: ["ae", "sa"] });
    const v = createPlatformValue(read, KEY, parse, SEED);
    expect(await v.value(0)).toEqual(["AE", "SA"]);
    expect(read).toHaveBeenCalledWith([KEY]);
  });

  it("gives the seed for a missing or invalid stored value (parse yields the seed)", async () => {
    const missing = createPlatformValue(readerOf({}), KEY, parse, SEED);
    expect(await missing.value(0)).toBe(SEED);
    const invalid = createPlatformValue(readerOf({ [KEY]: ["UAE", 7] }), KEY, parse, SEED);
    expect(await invalid.value(0)).toBe(SEED);
  });

  it("caches for 60 s and reads again after", async () => {
    const values: Record<string, unknown> = { [KEY]: ["AE"] };
    const read = readerOf(values);
    const v = createPlatformValue(read, KEY, parse, SEED);
    expect(await v.value(1_000)).toEqual(["AE"]);
    values[KEY] = ["AE", "SA"];
    // Inside the minute: the cached value.
    expect(await v.value(1_000 + 59_999)).toEqual(["AE"]);
    expect(read).toHaveBeenCalledTimes(1);
    // At the minute: read again.
    expect(await v.value(1_000 + 60_000)).toEqual(["AE", "SA"]);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("keeps the last known value when the reader throws, and the seed when there is none", async () => {
    let fail = false;
    const read = vi.fn<PlatformValuesReader>(async () => {
      if (fail) throw new Error("settings unavailable");
      return { values: { [KEY]: ["AE", "SA"] } };
    });
    const v = createPlatformValue(read, KEY, parse, SEED);
    expect(await v.value(0)).toEqual(["AE", "SA"]);
    fail = true;
    // Past the cache, the reader fails: the last known value stays.
    expect(await v.value(120_000)).toEqual(["AE", "SA"]);

    const never = createPlatformValue(
      vi.fn<PlatformValuesReader>(async () => {
        throw new Error("settings unavailable");
      }),
      KEY,
      parse,
      SEED,
    );
    expect(await never.value(0)).toBe(SEED);
  });

  it("pin overrides the reader, and pin(undefined) reads the settings again", async () => {
    const read = readerOf({ [KEY]: ["AE", "KW"] });
    const v = createPlatformValue(read, KEY, parse, SEED);
    expect(await v.value(0)).toEqual(["AE", "KW"]);
    v.pin(["SA"]);
    expect(await v.value(1)).toEqual(["SA"]);
    expect(read).toHaveBeenCalledTimes(1);
    v.pin(undefined);
    // Unpinning drops the cache: the settings are read afresh, even inside the minute.
    expect(await v.value(2)).toEqual(["AE", "KW"]);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
