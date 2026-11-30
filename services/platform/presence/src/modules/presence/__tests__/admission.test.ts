import { describe, expect, it } from "vitest";

import { admitter } from "../functions/admission.function";

describe("presence admission map (row 2.65)", () => {
  const admit = admitter({
    athlete: async (id) => ({ readable: id === "ath_01JREADABLE0" }),
  });

  it("asks the type's owner and follows its answer", async () => {
    expect(await admit("athlete", "ath_01JREADABLE0")).toBe(true);
    expect(await admit("athlete", "ath_01JNOTYOURS0")).toBe(false);
  });

  it("refuses a type with no owner check", async () => {
    expect(await admit("household", "hh_01JANYTHING0")).toBe(false);
    expect(await admit("invoice", "inv_01JANYTHING0")).toBe(false);
  });
});
