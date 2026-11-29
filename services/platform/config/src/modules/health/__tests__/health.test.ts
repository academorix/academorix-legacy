import { describe, expect, it } from "vitest";
import { config } from "~encore/clients";

describe("GET /health", () => {
  it("answers ok without auth", async () => {
    const res = await config.health();
    expect(res.ok).toBe(true);
    expect(typeof res.revision).toBe("string");
  });
});
