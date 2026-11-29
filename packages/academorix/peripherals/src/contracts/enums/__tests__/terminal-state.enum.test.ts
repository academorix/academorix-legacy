import { describe, expect, it } from "vitest";

import { TerminalState } from "../terminal-state.enum";

describe("TerminalState", () => {
  it("has the three states, frozen", () => {
    expect(Object.values(TerminalState)).toEqual(["ready", "busy", "offline"]);
    expect(Object.isFrozen(TerminalState)).toBe(true);
  });
});
