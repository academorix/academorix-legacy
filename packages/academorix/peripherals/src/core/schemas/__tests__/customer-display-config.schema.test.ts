import { describe, expect, it } from "vitest";

import { customerDisplayConfigSchema } from "../customer-display-config.schema";

describe("customerDisplayConfigSchema", () => {
  it("is off by default", () => {
    expect(customerDisplayConfigSchema.parse({})).toEqual({ enabled: false, driver: "memory" });
    expect(customerDisplayConfigSchema.safeParse({ driver: "hdmi" }).success).toBe(false);
  });
});
