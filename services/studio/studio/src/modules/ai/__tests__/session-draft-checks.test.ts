import type { SessionDraft } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { checkedSessionDraft, draftOpsOk } from "../functions/session-draft-checks.function";

/* The session draft's output checks (LOW finding: ratings, language and op labels were unchecked). */

const block = (over: Partial<SessionDraft["blocks"][number]>): SessionDraft["blocks"][number] => ({
  phase: "drill",
  title: "Rondo 4v1",
  durationMin: 10,
  intensity: 2,
  notes: null,
  ops: [],
  skipped: 0,
  preview: null,
  ...over,
});

const sent = "Session facts (JSON): {}\n\nThe coach asks:\n\nPressing";

describe("session draft output checks", () => {
  it("drops a block that rates a child, keeps the rest", () => {
    const d: SessionDraft = {
      objectives: "Press after losing the ball",
      blocks: [
        block({ title: "Rondo 4v1" }),
        block({ title: "1v1 defending", notes: "Adam is the weakest player in the squad" }),
        block({ title: "Shooting", notes: "He is a 3/10." }),
      ],
      droppedBlocks: 0,
    };
    const out = checkedSessionDraft(d, sent, "en");
    expect(out.blocks.map((b) => b.title)).toEqual(["Rondo 4v1"]);
    expect(out.objectives).toBe("Press after losing the ball");
  });

  it("drops a block or objectives with a health word, and a draft in the wrong language", () => {
    const d: SessionDraft = {
      objectives: "Easy session after the injury",
      blocks: [
        block({ title: "Light jog", notes: "for the asthma group" }),
        block({
          title: "Подвижная игра",
          notes: "Игроки бегают по кругу и передают мяч друг другу быстро",
        }),
      ],
      droppedBlocks: 0,
    };
    const out = checkedSessionDraft(d, sent, "en");
    expect(out.objectives).toBe("");
    expect(out.blocks).toEqual([]);
  });

  it("a health word or a rating in an op label or note drops the block's proposal", () => {
    expect(draftOpsOk([{ label: "Striker" }, { note: "Step 2: press" }], sent)).toBe(true);
    expect(draftOpsOk([{ label: "Injured CB" }], sent)).toBe(false);
    expect(draftOpsOk([{ note: "worst in the team" }], sent)).toBe(false);
    const d: SessionDraft = {
      objectives: "",
      blocks: [
        block({
          title: "Pressing shape",
          ops: [{ op: "relabel", id: "t1", label: "Injured CB" }] as never,
        }),
      ],
      droppedBlocks: 0,
    };
    expect(checkedSessionDraft(d, sent, "en").blocks[0]!.opsOk).toBe(false);
  });
});
