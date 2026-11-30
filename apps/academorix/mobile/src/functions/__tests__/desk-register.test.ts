import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { QUICK_ADD_WRITE } from "../desk-register";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("desk writes are tried at once on a flaky connection (ACA-722, MB-7)", () => {
  it("the quick-add's options ask for networkMode always", () => {
    expect(QUICK_ADD_WRITE).toEqual({ networkMode: "always" });
    expect(read("../../../app/staff/(desk)/register.tsx")).toContain(
      "useQuickAddAthlete(QUICK_ADD_WRITE)",
    );
  });

  it.each([
    ["../../../app/front-desk/index.tsx", ["useDeskCheckIn"]],
    ["../../../app/front-desk/gate.tsx", ["useGateCheckIn"]],
    ["../../../app/front-desk/visitors.tsx", ["useCheckOutVisitor", "useCheckInVisitor"]],
  ])("%s passes networkMode always to its desk writes", (file, hooks) => {
    const s = read(file);
    for (const hook of hooks) {
      expect(s).toContain(`${hook}({ networkMode: "always" })`);
      expect(s).not.toContain(`${hook}()`);
    }
  });
});
