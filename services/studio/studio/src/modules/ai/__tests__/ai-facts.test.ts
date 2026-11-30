import { applyFormation, emptyBoardContent, type BoardContent } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { boardFacts, freeTextLabel, linkedAthleteIds } from "../functions/ai-facts.function";

/*
 * Per-child AI consent on the Studio board (C9): a linked athlete's roster name reaches the model
 * only with a current AI "yes"; free-text labels with health or safeguarding terms never do.
 * Pure — runs without Encore.
 */

const OMAR = "ath_01JBOARDOMAR0000000000000";
const LINA = "ath_01JBOARDLINA0000000000000";

function board(): BoardContent {
  const b = applyFormation(emptyBoardContent("field", "football-11"), "433");
  const [t0, t1, t2] = b.tokens;
  return {
    ...b,
    tokens: b.tokens.map((t) =>
      t.id === t0!.id
        ? { ...t, athleteId: OMAR, label: "Omar Saleh", number: 9 }
        : t.id === t1!.id
          ? { ...t, athleteId: LINA, label: "Lina Haddad", number: 7 }
          : t.id === t2!.id
            ? { ...t, athleteId: null, label: "Back from injury" }
            : t,
    ),
  };
}

const prompt = (b: BoardContent, consented: string[]) =>
  JSON.stringify(boardFacts(b, new Set(consented)));

describe("Studio AI board facts and per-child AI consent", () => {
  it("never sends a linked athlete's name or shirt number without consent: the slot role only (review R4)", () => {
    const b = board();
    const p = prompt(b, []);
    expect(p).not.toContain("Omar");
    expect(p).not.toContain("Lina");
    const t = boardFacts(b, new Set()).tokens.find((x) => x.id === b.tokens[0]!.id)!;
    expect(t.label).toBeNull();
    expect(t.number).toBeNull();
    // The formation slot's role belongs to the board, not the child.
    expect(t.role).toBe(b.tokens[0]!.role);
    expect(t.role).toBeTruthy();
  });

  it("sends the name and shirt number only for the child with a current AI yes", () => {
    const b = board();
    const p = prompt(b, [OMAR]);
    expect(p).toContain("Omar Saleh");
    expect(p).not.toContain("Lina");
    const [omar, lina] = boardFacts(b, new Set([OMAR])).tokens;
    expect(omar!.number).toBe(9);
    expect(lina!.number).toBeNull();
  });

  it("keeps an unlinked token's shirt number, and drops a role holding a health term", () => {
    const b = board();
    const t3 = { ...b.tokens[3]!, athleteId: null, number: 4, role: "Injured CB" };
    const facts = boardFacts({ ...b, tokens: [t3] }, new Set());
    expect(facts.tokens[0]!.number).toBe(4);
    expect(facts.tokens[0]!.role).toBeNull();
  });

  it("drops the name on the next call after consent is withdrawn", () => {
    const b = board();
    expect(prompt(b, [OMAR])).toContain("Omar Saleh");
    expect(prompt(b, [])).not.toContain("Omar");
  });

  it("drops a free-text label holding a health or safeguarding term", () => {
    expect(prompt(board(), [OMAR, LINA])).not.toContain("injury");
    expect(freeTextLabel("Back from injury")).toBeNull();
    expect(freeTextLabel("مصاب")).toBeNull();
    expect(freeTextLabel("  Target man ")).toBe("Target man");
    expect(freeTextLabel("")).toBeNull();
  });

  it("keeps every token id, so proposed operations map back by id, not name", () => {
    const b = board();
    const ids = boardFacts(b, new Set()).tokens.map((t) => t.id);
    expect(ids).toEqual(b.tokens.map((t) => t.id));
  });

  it("asks about each linked athlete once", () => {
    const b = board();
    const twice = { ...b, tokens: [...b.tokens, { ...b.tokens[0]!, id: "tok_dup" }] };
    expect(linkedAthleteIds(twice).sort()).toEqual([LINA, OMAR].sort());
  });
});
