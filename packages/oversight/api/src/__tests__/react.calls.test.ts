import { describe, expect, it } from "vitest";

import { assistantRunPaceMs } from "../core/react/assistant";
import { callDeskPaceMs } from "../core/react/calls";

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

describe("the assistant run's polling pace", () => {
  it("is a second until the run has answered", () => {
    expect(assistantRunPaceMs(undefined)).toBe(1000);
  });
  it("follows the server's hint, held between a third of a second and five seconds", () => {
    expect(assistantRunPaceMs(0)).toBe(300);
    expect(assistantRunPaceMs(0.5)).toBe(500);
    expect(assistantRunPaceMs(2)).toBe(2000);
    expect(assistantRunPaceMs(60)).toBe(5000);
  });
});
