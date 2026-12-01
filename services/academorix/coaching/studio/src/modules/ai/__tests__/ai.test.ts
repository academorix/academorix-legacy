import {
  AI_NOTICE_VERSION,
  applyFormation,
  emptyBoardContent,
  type BoardContent,
} from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, safety, studio } from "~encore/clients";

import { idem } from "#lib/testing";
import type { OpsWorld } from "../../../../../../operations/scheduling/src/__tests__/test-world";
import {
  careWorld,
  giveFamilyConsent,
} from "../../../../../../care/safety/src/__tests__/test-world";
import { fakeAi } from "../../../../../../../platform/ai/src/__tests__/fake-ai";
import { boardFacts, readProposal, studioSystemPrompt } from "../actions/ai.action";
import type { BoardContentWire } from "../../studio/functions/wire.function";
import { flagStoreUnreachableForTest } from "../../../../../../../platform/config/src/modules/flags/services/store.service";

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
  // The care world: the athletes and Adam's guardian are in safety (AI consent, C9).
  w = await careWorld("studioai");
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

  it("keeps each change's reason, trimmed to fit, and answers the credits line", async () => {
    const b = field();
    const lw = b.tokens.find((t) => t.slotId === "lw");
    const scripted = JSON.stringify({
      summary: "Winger wider",
      ops: [
        {
          op: "move",
          id: lw?.id ?? "",
          x: 40,
          y: 3,
          reason: `Stretch their back line ${"x".repeat(200)}`,
        },
        { op: "relabel", id: lw?.id ?? "", label: "Winger" },
      ],
    });
    const p = await propose(scripted, b);
    expect(p.ops.map((o) => o.reason?.length)).toEqual([120, undefined]);
    expect(p.ops[0]?.reason?.startsWith("Stretch their back line")).toBe(true);
    // The credits line comes from the ledger (null while token pricing is off), never the model.
    expect(p).toHaveProperty("credits");
    expect(p).toHaveProperty("remaining");
    expect(p).toHaveProperty("allowance");
    expect(typeof p.nearCap).toBe("boolean");
    expect(p.credits === null || typeof p.credits === "number").toBe(true);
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

describe("the endpoint asks safety for AI consent on every call (C9, review tests)", () => {
  it("a linked child's roster name reaches the model only while their AI consent stands", async () => {
    const adam = w.u10.athletes[0]!;
    const b = field();
    b.tokens[0] = { ...b.tokens[0]!, athleteId: adam, label: "Adam Haddad" };
    const consent = (granted: boolean) =>
      safety.setConsent(
        { idempotencyKey: idem(), athleteId: adam, kind: "ai", granted },
        { authData: w.guardian },
      );
    await giveFamilyConsent(w.guardian); // Adam's family uses the app (first-use consent)
    const llm = fakeAi();
    try {
      await propose("Move the winger wider", b); // no decision yet = no
      await consent(true);
      await propose("Move the winger wider", b);
      await consent(false); // withdrawn: the next call goes without the name again
      await propose("Move the winger wider", b);
      const prompts = llm.sent().map((r) => r.prompt);
      expect(prompts).toHaveLength(3);
      expect(prompts[0]).not.toContain("Adam");
      expect(prompts[1]).toContain("Adam Haddad");
      expect(prompts[2]).not.toContain("Adam");
      // Role and shirt number still go, so the model can still refer to the token.
      expect(prompts[0]).toContain(`"id":"${b.tokens[0]!.id}"`);
    } finally {
      llm.restore();
    }
  });
});

describe("prompt building", () => {
  it("describes the board by ids and lists only this surface's formations", () => {
    const f = boardFacts(field(), new Set());
    expect(f.surface.id).toBe("football-11");
    expect(f.formations).toContain("433");
    expect(f.tokens[0]).toHaveProperty("id");
    expect(studioSystemPrompt("ar")).toContain("Arabic");
  });

  it("reads the tool input leniently", () => {
    expect(readProposal("nope")).toEqual({ summary: "", ops: [] });
    expect(readProposal('{"summary":" Hi ","ops":"x"}')).toEqual({ summary: "Hi", ops: [] });
    expect(
      readProposal(
        JSON.stringify({
          summary: "S",
          ops: [{ op: "remove", id: "t1", reason: " Less running " }],
        }),
      ),
    ).toEqual({ summary: "S", ops: [{ op: "remove", id: "t1", reason: "Less running" }] });
  });

  it("asks the model for a short reason per change", () => {
    expect(studioSystemPrompt("en")).toMatch(/reason: why it helps/);
  });
});
