#!/usr/bin/env node
/*
 * Plan 2026-11-11 item 13, safety review 2026-11-12: only the assistant's own hand-off is labelled
 * "from the assistant"; a crafted `?ai=` link fills the Studio AI box only while ai.studio.agent is
 * on, and never with that label.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  clearStudioHandOff,
  HANDOFF_KEEP_MS,
  handOffStudioInstruction,
  peekStudioHandOff,
  studioPrefill,
} from "../../src/components/studio/studio-handoff.ts";

test("a link's ?ai= fills the box only with ai.studio.agent on, and is never from the assistant", () => {
  assert.deepEqual(studioPrefill({ handedOff: null, linked: " Add a rondo ", agentOn: false }), {
    instruction: "",
    fromAssistant: false,
  });
  assert.deepEqual(studioPrefill({ handedOff: null, linked: " Add a rondo ", agentOn: true }), {
    instruction: "Add a rondo",
    fromAssistant: false,
  });
  assert.equal(
    studioPrefill({ handedOff: null, linked: "x".repeat(900), agentOn: true }).instruction.length,
    500,
  );
});

test("the assistant's hand-off is labelled, for its own board, within a minute", () => {
  handOffStudioInstruction("brd_1", "  Add a 4v4 rondo ", 1_000);
  assert.equal(peekStudioHandOff("brd_2", 1_000), null);
  assert.equal(peekStudioHandOff("brd_1", 1_000 + HANDOFF_KEEP_MS + 1), null);
  const handedOff = peekStudioHandOff("brd_1", 2_000);
  assert.equal(handedOff, "Add a 4v4 rondo");
  // The hand-off wins over a link's text.
  assert.deepEqual(studioPrefill({ handedOff, linked: "Something else", agentOn: true }), {
    instruction: "Add a 4v4 rondo",
    fromAssistant: true,
  });
  clearStudioHandOff();
  assert.equal(peekStudioHandOff("brd_1", 2_000), null);
});
