import {
  AI_NOTICE_VERSION,
  applyFormation,
  emptyBoardContent,
  type BoardContent,
} from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, studio } from "~encore/clients";

import { idem } from "../../lib/testing";
import { opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";
import { boardFacts, readProposal, studioSystemPrompt } from "./ai";
import type { BoardContentWire } from "./wire";
import { flagStoreUnreachableForTest } from "../../platform/config/store";

/*
 * Studio AI (row 12.12, plan §77): proposal → preview → apply/reject. The test engine calls the
 * tool with the prompt's last line (the instruction) when it is JSON, so these script the
 * model's proposal and assert what the endpoint does with it. Nothing is saved.
 */

const field = (): BoardContent => applyFormation(emptyBoardContent("field", "football-11"), "433");
const wire = (c: BoardContent) => c as unknown as BoardContentWire;

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("studioai");
});

const propose = (instruction: string, content = field(), who = w.headCoach) =>
  studio.proposeStudioBoardChanges(
    { idempotencyKey: idem(), content: wire(content), instruction, locale: "en" },
    { authData: who },
  );

describe("proposeStudioBoardChanges", () => {
  it("is refused while the academy's AI is off, and for families", async () => {
    expect(await code(propose("Move the winger wider"))).toBe("failed_precondition");
    expect(await code(propose("Move the winger wider", field(), w.guardian))).toBe(
      "permission_denied",
    );
  });

  it("returns a validated proposal and a preview, without saving", async () => {
    await ai.updateAiSettings(
      {
        idempotencyKey: idem(),
        acceptedNotice: AI_NOTICE_VERSION,
        enabled: true,
        provider: "anthropic",
        monthlyCap: null,
      },
      { authData: w.owner },
    );
    const b = field();
    const lw = b.tokens.find((t) => t.slotId === "lw")!;
    const scripted = JSON.stringify({
      summary: "Winger wider",
      ops: [
        { op: "move", id: lw.id, x: lw.x, y: 2 },
        { op: "remove", id: "ghost" },
      ],
    });
    const p = await propose(scripted, b);
    expect(p.summary).toBe("Winger wider");
    expect(p.ops).toEqual([{ op: "move", id: lw.id, x: lw.x, y: 2 }]);
    expect(p.skipped).toBe(1);
    expect(p.aiGenerated).toBe(true);
    const moved = (p.preview.tokens as { id: string; y: number }[]).find((t) => t.id === lw.id)!;
    expect(moved.y).toBe(2);
  });

  it("is refused while the flag store can't be read (the kill switch fails closed, review F2)", async () => {
    flagStoreUnreachableForTest(true);
    try {
      await expect(propose("Move the winger wider")).rejects.toMatchObject({
        code: "failed_precondition",
        message: "Academorix AI is not available right now",
      });
    } finally {
      flagStoreUnreachableForTest(false);
    }
  });

  it("rejects non-field boards and empty instructions", async () => {
    expect(await code(propose("Add a cone", emptyBoardContent("sets", null)))).toBe(
      "failed_precondition",
    );
    expect(await code(propose("  "))).toBe("invalid_argument");
  });
});

describe("prompt building", () => {
  it("describes the board by ids and lists only this surface's formations", () => {
    const f = boardFacts(field());
    expect(f.surface.id).toBe("football-11");
    expect(f.formations).toContain("433");
    expect(f.tokens[0]).toHaveProperty("id");
    expect(studioSystemPrompt("ar")).toContain("Arabic");
  });

  it("reads the tool input leniently", () => {
    expect(readProposal("nope")).toEqual({ summary: "", ops: [] });
    expect(readProposal('{"summary":" Hi ","ops":"x"}')).toEqual({ summary: "Hi", ops: [] });
  });
});
