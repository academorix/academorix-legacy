import { describe, expect, it } from "vitest";

import { callDeskPaceMs } from "./react/calls";

describe("the call desk's polling pace", () => {
  it("is three seconds until the desk has answered", () => {
    expect(callDeskPaceMs(undefined)).toBe(3000);
  });
  it("follows the server's hint, held between a second and half a minute", () => {
    expect(callDeskPaceMs(1)).toBe(1000);
    expect(callDeskPaceMs(0)).toBe(1000);
    expect(callDeskPaceMs(10)).toBe(10_000);
    expect(callDeskPaceMs(600)).toBe(30_000);
  });
});
