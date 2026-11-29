import { describe, expect, it } from "vitest";

import { cashDrawerConfigSchema } from "../cash-drawer-config.schema";

describe("cashDrawerConfigSchema", () => {
  it("is off by default on pin 2", () => {
    expect(cashDrawerConfigSchema.parse({})).toEqual({ enabled: false, driver: "memory", pin: 2 });
  });

  it("takes pin 2 or 5 only", () => {
    expect(cashDrawerConfigSchema.parse({ pin: 5 }).pin).toBe(5);
    expect(cashDrawerConfigSchema.safeParse({ pin: 3 }).success).toBe(false);
  });
});
