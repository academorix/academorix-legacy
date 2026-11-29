import { describe, expect, it } from "vitest";

import { cardTerminalConfigSchema } from "../card-terminal-config.schema";

describe("cardTerminalConfigSchema", () => {
  it("is off by default and holds no key, token or card field", () => {
    expect(cardTerminalConfigSchema.parse({})).toEqual({ enabled: false, driver: "memory" });
    for (const extra of ["secretKey", "connectionToken", "locationId", "cardNumber", "pin"])
      expect(cardTerminalConfigSchema.safeParse({ [extra]: "x" }).success).toBe(false);
  });
});
