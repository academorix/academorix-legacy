import {
  AI_NOTICE_VERSION,
  applyFormation,
  emptyBoardContent,
  type BoardContent,
} from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, config, safety, studio } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import { fakeAi } from "../../../../../../platform/ai/src/__tests__/fake-ai";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { giveFamilyConsent } from "../../../../../../care/safety/src/__tests__/test-world";
import { sessionDraftSystemPrompt } from "../actions/session-draft";
import type { BoardContentWire } from "../../studio/functions/wire";

/*
 * POST /studio/ai/session-draft (`ai.studio.sessionDraft`, off everywhere): not_found while the
 * flag is off; the coach of the team only; only athletes with AI consent count; metered once as
 * `studio.session-draft`; every drill comes back as a proposal with source `ai`; nothing saved.
 * The test engine calls the tool with the prompt's last line (the coach's focus) when it is JSON.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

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
  w = await opsWorld("sessdraft");
  // Safety holds the athletes the Consent Centre decides for (the ops world keeps them elsewhere).
  await safety.syncAthlete(
    {
      athleteId: w.u10.athletes[0]!,
      scopePath: w.owner.grants[0]!.scopePath,
      firstName: "Adam",
      lastName: "U10",
      dateOfBirth: "2015-01-01",
      guardians: [{ userId: w.guardian.userID, name: "Guardian", isPrimary: true }],
      teams: [],
    },
    { authData: w.owner },
  );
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
});

const flag = (value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: w.tenantId,
      key: "ai.studio.sessionDraft",
      value,
      reason: "test",
    },
    { authData: operator },
  );

const draft = (focus: string, who: AuthData = w.headCoach, teamId = w.u10.id, key = idem()) =>
  studio.draftStudioSession(
    { idempotencyKey: key, teamId, content: wire(field()), focus, minutes: 60, locale: "en" },
    { authData: who },
  );

describe("draftStudioSession", () => {
  it("flag off: the endpoint is not_found, for everyone", async () => {
    expect(await code(draft("Pressing"))).toBe("not_found");
    expect(await code(draft("Pressing", w.owner))).toBe("not_found");
  });

  it("drafts for the team's coach only, from consented athletes, metered once, saving nothing", async () => {
    await flag(true);
    try {
      // Coach of the team only.
      expect(await code(draft("Pressing", w.guardian))).toBe("permission_denied");
      expect(await code(draft("Pressing", w.headCoach, w.u12.id))).toBe("not_found");
      // Health words never reach the model.
      expect(await code(draft("Light session after his injury"))).toBe("invalid_argument");

      // Per-child AI consent: only Adam's guardian said yes (Adam's family uses the app).
      await giveFamilyConsent(w.guardian);
      await safety.setConsent(
        { idempotencyKey: idem(), athleteId: w.u10.athletes[0]!, kind: "ai", granted: true },
        { authData: w.guardian },
      );

      const before = {
        boards: (await studio.studioBoards({}, { authData: w.headCoach })).boards.length,
        plans: (await studio.studioPlans({ teamId: w.u10.id }, { authData: w.headCoach })).plans
          .length,
      };
      const b = field();
      const lw = b.tokens.find((t) => t.slotId === "lw")!;
      const scripted = JSON.stringify({
        objectives: "Press after losing the ball",
        blocks: [
          { phase: "warm_up", title: "Rondo 4v1", durationMin: 10, intensity: 2 },
          {
            phase: "drill",
            title: "Winger presses the full-back",
            durationMin: 20,
            intensity: 4,
            ops: [{ op: "move", id: lw.id, x: 80, y: 6 }],
          },
        ],
      });
      const key = idem();
      const d = await draft(scripted, w.headCoach, w.u10.id, key);
      expect(d.aiGenerated).toBe(true);
      expect(d.consented).toBe(1);
      expect(d.withheld).toBe(w.u10.athletes.length - 1);
      expect(d.objectives).toBe("Press after losing the ball");
      expect(d.blocks.map((x) => x.title)).toEqual(["Rondo 4v1", "Winger presses the full-back"]);
      expect(d.blocks[0]!.proposal).toBeNull();
      expect(d.blocks[1]!.proposal).toMatchObject({
        name: "ai.proposal",
        source: "ai",
        ops: [{ op: "move", id: lw.id, x: 80, y: 6 }],
      });

      // Idempotent: the replay is not metered again.
      await draft(scripted, w.headCoach, w.u10.id, key);
      const s = await ai.aiSettings({ authData: w.owner });
      expect(s.usage?.byCapability).toContainEqual({
        capability: "studio.session-draft",
        calls: 1,
      });

      // Nothing saved.
      expect((await studio.studioBoards({}, { authData: w.headCoach })).boards.length).toBe(
        before.boards,
      );
      expect(
        (await studio.studioPlans({ teamId: w.u10.id }, { authData: w.headCoach })).plans.length,
      ).toBe(before.plans);
    } finally {
      await flag(null);
    }
  });
});

describe("board consent (C9)", () => {
  it("a linked child's name reaches the model only with that child's AI yes", async () => {
    await flag(true);
    const llm = fakeAi();
    try {
      const [adam, sara] = w.u10.athletes as [string, string];
      // Adam's guardian said yes in the test above; Sara's never did.
      await giveFamilyConsent(w.guardian);
      await safety.setConsent(
        { idempotencyKey: idem(), athleteId: adam, kind: "ai", granted: true },
        { authData: w.guardian },
      );
      const b = field();
      b.tokens[0] = { ...b.tokens[0]!, athleteId: adam, label: "Adamtoken Name", number: 7 };
      b.tokens[1] = { ...b.tokens[1]!, athleteId: sara, label: "Saratoken Name", number: 11 };
      const before = llm.sent().length;
      await studio.draftStudioSession(
        {
          idempotencyKey: idem(),
          teamId: w.u10.id,
          content: wire(b),
          focus: "Pressing",
          minutes: 60,
          locale: "en",
        },
        { authData: w.headCoach },
      );
      const sent = llm.sent().slice(before);
      expect(sent).toHaveLength(1);
      expect(sent[0]!.prompt).not.toContain("Saratoken");
      expect(sent[0]!.prompt).toContain("Adamtoken Name");
    } finally {
      llm.restore();
      await flag(null);
    }
  });
});

describe("prompt", () => {
  it("is sport-aware by Studio mode and never asks about health", () => {
    expect(sessionDraftSystemPrompt("en", "field")).toContain("board ops");
    expect(sessionDraftSystemPrompt("en", "sets")).toContain("no tactics board");
    expect(sessionDraftSystemPrompt("ar", "field")).toContain("Arabic");
    expect(sessionDraftSystemPrompt("en", "field")).toContain("Never write about health");
  });
});
