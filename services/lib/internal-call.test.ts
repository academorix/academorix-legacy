import { APIError } from "encore.dev/api";
import { describe, expect, it } from "vitest";

import { readWithRetry } from "./internal-call";

describe("readWithRetry (CON-034)", () => {
  it("retries an internal failure once", async () => {
    let n = 0;
    const r = await readWithRetry(async () => {
      if (n++ === 0) throw APIError.internal("an internal error occurred");
      return "ok";
    }, 0);
    expect(r).toBe("ok");
    expect(n).toBe(2);
  });

  it("does not retry a refusal, and gives up after one retry", async () => {
    let n = 0;
    await expect(
      readWithRetry(async () => {
        n++;
        throw APIError.notFound("nope");
      }, 0),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(n).toBe(1);
    n = 0;
    await expect(
      readWithRetry(async () => {
        n++;
        throw APIError.internal("down");
      }, 0),
    ).rejects.toMatchObject({ code: "internal" });
    expect(n).toBe(2);
  });
});
