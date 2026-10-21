import { describe, expect, it } from "vitest";
import { config } from "~encore/clients";

describe("GET /health", () => {
  it("answers ok without auth", async () => {
    expect(await config.health()).toEqual({ ok: true });
  });
});
