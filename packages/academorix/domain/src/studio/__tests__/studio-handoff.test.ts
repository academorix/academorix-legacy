import { beforeEach, describe, expect, it } from "vitest";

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
  beforeEach(() => clearStudioHandOff());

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

  it("a link's text is cut to 500 characters, and a missing one is empty", () => {
    expect(
      studioPrefill({ handedOff: null, linked: "x".repeat(900), agentOn: true }).instruction,
    ).toHaveLength(500);
    expect(studioPrefill({ handedOff: null, linked: undefined, agentOn: true })).toEqual({
      instruction: "",
      fromAssistant: false,
    });
    expect(studioPrefill({ handedOff: null, linked: null, agentOn: true }).instruction).toBe("");
  });

  it("the assistant's hand-off is labelled, for its own board, within a minute", () => {
    handOffStudioInstruction("brd_1", "  Add a 4v4 rondo ", 1_000);
    expect(peekStudioHandOff("brd_2", 1_000)).toBeNull();
    expect(peekStudioHandOff("brd_1", 1_000 + HANDOFF_KEEP_MS + 1)).toBeNull();
    const handedOff = peekStudioHandOff("brd_1", 2_000);
    expect(handedOff).toBe("Add a 4v4 rondo");
    // The hand-off wins over a link's text.
    expect(studioPrefill({ handedOff, linked: "Something else", agentOn: true })).toEqual({
      instruction: "Add a 4v4 rondo",
      fromAssistant: true,
    });
    clearStudioHandOff();
    expect(peekStudioHandOff("brd_1", 2_000)).toBeNull();
  });

  it("the assistant's hand-off is labelled even with ai.studio.agent off (the link's gate does not apply)", () => {
    expect(studioPrefill({ handedOff: "Add a rondo", linked: "Other", agentOn: false })).toEqual({
      instruction: "Add a rondo",
      fromAssistant: true,
    });
  });

  it("a blank handed-off text is not labelled and falls back to the link", () => {
    expect(studioPrefill({ handedOff: "   ", linked: "Other", agentOn: true })).toEqual({
      instruction: "Other",
      fromAssistant: false,
    });
  });

  it("peek never consumes, and exactly a minute still counts", () => {
    handOffStudioInstruction("brd_1", "Go", 0);
    expect(peekStudioHandOff("brd_1", HANDOFF_KEEP_MS)).toBe("Go");
    expect(peekStudioHandOff("brd_1", 10)).toBe("Go");
  });

  it("a handed-off instruction is cut to 500 characters", () => {
    handOffStudioInstruction("brd_1", "y".repeat(900), 0);
    expect(peekStudioHandOff("brd_1", 0)).toHaveLength(500);
  });

  it("an empty board id or instruction clears any earlier hand-off", () => {
    handOffStudioInstruction("brd_1", "Go", 0);
    handOffStudioInstruction("brd_1", "   ", 0);
    expect(peekStudioHandOff("brd_1", 0)).toBeNull();
    handOffStudioInstruction("brd_1", "Go", 0);
    handOffStudioInstruction("", "Go", 0);
    expect(peekStudioHandOff("", 0)).toBeNull();
    expect(peekStudioHandOff("brd_1", 0)).toBeNull();
  });

  it("a newer hand-off replaces the older one (one slot)", () => {
    handOffStudioInstruction("brd_1", "First", 0);
    handOffStudioInstruction("brd_2", "Second", 0);
    expect(peekStudioHandOff("brd_1", 0)).toBeNull();
    expect(peekStudioHandOff("brd_2", 0)).toBe("Second");
  });
});
