import { describe, expect, it } from "vitest";

import {
  clearStudioHandOff,
  HANDOFF_KEEP_MS,
  handOffStudioInstruction,
  peekStudioHandOff,
  studioPrefill,
} from "../studio-handoff";

/*
 * Plan 2026-11-11 item 13, safety review 2026-11-12: only the assistant's own hand-off is labelled
 * "from the assistant"; a crafted link's `ai` param fills the Studio AI panel only while
 * ai.studio.agent is on, and never with that label.
 */

describe("studio hand-off", () => {
  it("a link's ai param fills the panel only with ai.studio.agent on, never labelled", () => {
    expect(studioPrefill({ handedOff: null, linked: " Add a rondo ", agentOn: false })).toEqual({
      instruction: "",
      fromAssistant: false,
    });
    expect(studioPrefill({ handedOff: null, linked: " Add a rondo ", agentOn: true })).toEqual({
      instruction: "Add a rondo",
      fromAssistant: false,
    });
  });

  it("the assistant's hand-off is labelled, for its own board, within a minute", () => {
    handOffStudioInstruction("brd_1", "  Add a 4v4 rondo ", 1_000);
    expect(peekStudioHandOff("brd_2", 1_000)).toBeNull();
    expect(peekStudioHandOff("brd_1", 1_000 + HANDOFF_KEEP_MS + 1)).toBeNull();
    const handedOff = peekStudioHandOff("brd_1", 2_000);
    expect(handedOff).toBe("Add a 4v4 rondo");
    expect(studioPrefill({ handedOff, linked: "Something else", agentOn: true })).toEqual({
      instruction: "Add a 4v4 rondo",
      fromAssistant: true,
    });
    clearStudioHandOff();
    expect(peekStudioHandOff("brd_1", 2_000)).toBeNull();
  });
});
