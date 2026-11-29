import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Follow-ups 6, 7, 49, 50, 51, 52 (lead's review): the Pay button stays disabled while the payment is
 * being checked (no second pay link for a payment still settling), and a failed read after the browser
 * is a toast, never an unhandled rejection.
 */
const src = readFileSync(resolve(__dirname, "..", "pay-link-button.tsx"), "utf8");

describe("the pay link button while a payment is being checked", () => {
  it("is busy (disabled) while checking", () => {
    expect(src).toContain("const busy = mint.isPending || inBrowser || checking;");
    expect(src).toContain("isDisabled={busy || !online}");
  });

  it("a failed read after the browser is a toast, not a rethrow", () => {
    expect(src).not.toMatch(/throw e;/);
    expect(src.match(/mobile\.pay\.link\.couldntCheck/g)?.length).toBe(2);
  });

  it("the delayed re-check catches its own failure", () => {
    expect(src).toContain(".catch((e) => toastFailure(");
  });
});
