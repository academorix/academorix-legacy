import { describe, expect, it } from "vitest";

import { academyInstructionsError } from "../modules/ai_consent/functions/academy-instructions-rule";
import { specialTerms } from "../modules/capabilities/functions/checks.function";
import definitions, {
  ACADEMY_INSTRUCTIONS_KEY,
  PREFERENCE_KEYS,
} from "../modules/sidekick/functions/settings.function";
import { modelTitle } from "../modules/threads/functions/title.function";

/*
 * The privacy review of the Assistant's memory notes (ACA-2711, carried from ACA-1509), as a test.
 * The review itself is the "Memory notes: privacy review" section of AGENTS.md; this file fails
 * when the code drifts from it:
 *
 *  1. What the assistant keeps about a person between conversations is a closed list of user-scope
 *     settings (the Me tab's rows), and none of them is free text. A new user-scope key, or a key
 *     that turns into free text, fails here until the review is updated: a "memory note" can't
 *     appear by accident.
 *  2. The academy-wide free text (`ai.academy.instructions`) refuses special-category words and
 *     personal details, so it can't become a note about a child.
 *  3. A saved conversation's title never holds special-category words (the question itself is
 *     covered in thread-turns.test.ts: a special-category question is an empty placeholder).
 * Pure: the definitions file and the pure rules only.
 */

const defs = Object.values(definitions);

/** The reviewed per-person memory: key → why it can't hold a note about anyone. */
const REVIEWED_USER_KEYS: Record<string, string> = {
  [PREFERENCE_KEYS.tone]: "enum friendly | formal",
  [PREFERENCE_KEYS.length]: "enum short | detailed",
  [PREFERENCE_KEYS.language]: "enum auto | en | ar | ru",
  [PREFERENCE_KEYS.dictation]: "boolean",
  [PREFERENCE_KEYS.suggest]: "boolean",
  [PREFERENCE_KEYS.hints]: "validated JSON: coded hint kinds and counts only",
  [PREFERENCE_KEYS.permissions]: "validated JSON: a preset and area switches",
  [PREFERENCE_KEYS.consent]: "an ISO time or empty",
};

describe("memory notes privacy review (ACA-2711)", () => {
  it("the per-person memory is exactly the reviewed list of user-scope keys", () => {
    const user = defs.filter((d) => d.scopes.includes("user")).map((d) => d.key);
    expect(user.sort()).toEqual(Object.keys(REVIEWED_USER_KEYS).sort());
  });

  it("no per-person key is free text: each is an enum, a boolean or validated", () => {
    for (const d of defs.filter((x) => x.scopes.includes("user"))) {
      const closed = d.type === "enum" || d.type === "boolean";
      expect(closed || typeof d.validate === "function", d.key).toBe(true);
    }
  });

  it("a per-person key refuses a note about a child's health or safeguarding", () => {
    const note = "Remember: Omar has asthma and a safeguarding concern";
    const user = defs.filter((x) => x.scopes.includes("user"));
    // A validated key refuses the note as its value ...
    const refusedBy = user
      .filter((d) => typeof d.validate === "function")
      .filter((d) => d.validate!(note, { parent: null }) !== null)
      .map((d) => d.key);
    expect(refusedBy.sort()).toEqual(
      user
        .filter((d) => typeof d.validate === "function")
        .map((d) => d.key)
        .sort(),
    );
    // ... and every other key is a boolean or an enum, which can't hold text at all.
    expect(
      user
        .filter((d) => typeof d.validate !== "function")
        .every((d) => d.type === "boolean" || d.type === "enum"),
    ).toBe(true);
  });

  it("the only free text in the assistant's settings is the academy's instructions", () => {
    const text = defs.filter((d) => d.type === "string" || d.ui?.control === "textarea");
    expect(text.map((d) => d.key).sort()).toEqual(
      [PREFERENCE_KEYS.consent, ACADEMY_INSTRUCTIONS_KEY].sort(),
    );
    // consentAnsweredAt is a timestamp, never a sentence.
    expect(
      definitions[PREFERENCE_KEYS.consent].validate?.("Omar is shy", { parent: null }),
    ).not.toBeNull();
  });

  it("the academy's instructions refuse special-category words and personal details", () => {
    for (const t of [
      "Omar has asthma, remind his coach.",
      "Layla's medication is in the office.",
      "Report safeguarding worries to the DSL on 0501234567.",
      "Email nour.parent@example.com about her injury.",
    ])
      expect(academyInstructionsError(t), t).not.toBeNull();
  });

  it("a saved conversation's title never holds special-category words", () => {
    const special = (t: string) => specialTerms(t).length > 0;
    expect(modelTitle("Omar's asthma plan", special)).toBeNull();
    expect(modelTitle("Saturday training times", special)).toBe("Saturday training times");
  });
});
