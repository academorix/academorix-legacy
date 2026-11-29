import { newPublicId } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, assistant, support } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { groupFeedback, sessionFeedback } from "../actions/operator-feedback";

/*
 * Operator feedback review (`GET /assistant/operator/feedback`, plan ai-full-scope §11): members
 * and operators without a second factor are refused; an operator sees counts per capability /
 * model / price version and never a draft's text or the asker's note; inside a support session
 * for the academy the rated-down drafts come with their text and note.
 */

let W: OpsWorld;
let draftId = "";
const NOTE = "It named the wrong team for Saturday";

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

beforeAll(async () => {
  W = await opsWorld("aifbk");
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: W.owner },
  );
  const r = await assistant.assistantRun(
    { idempotencyKey: idem(), capability: "coach.brief", locale: "en" },
    { authData: W.owner },
  );
  draftId = r.draftId;
  await assistant.assistantDraftFeedback(
    { idempotencyKey: idem(), id: draftId, verdict: "wrong", note: NOTE },
    { authData: W.owner },
  );
});

describe("operator feedback review", () => {
  it("refuses members and operators without a second factor", async () => {
    await expect(support.operatorAiFeedback({}, { authData: W.owner })).rejects.toMatchObject({
      code: "not_found",
    });
    const noFactor = authAs({ tenantID: null, name: "Op", operator: true });
    await expect(support.operatorAiFeedback({}, { authData: noFactor })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(assistant.operatorFeedback({}, { authData: W.owner })).rejects.toMatchObject({
      code: "permission_denied",
    });
    // The session view is for support sessions only.
    await expect(
      assistant.assistantOperatorFeedback({}, { authData: W.owner }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("an operator sees counts per capability / model / price version, never text or notes", async () => {
    const r = await support.operatorAiFeedback({ days: 7 }, { authData: operator });
    expect(r).toMatchObject({ view: "operator", days: 7, samples: [] });
    const brief = r.groups.filter((g) => g.capability === "coach.brief");
    expect(brief.reduce((n, g) => n + g.reasons.wrong, 0)).toBeGreaterThanOrEqual(1);
    expect(brief.some((g) => g.priceVersion !== null)).toBe(true);
    const json = JSON.stringify(r);
    expect(json).not.toContain(NOTE);
    expect(json).not.toContain(W.tenantId);
    expect(json).not.toContain("usr_");
  });

  it("inside a support session: that academy's rated-down drafts with text and note", async () => {
    // The exposed route records each request with support (a real session); the view itself:
    const acting: AuthData = {
      ...W.owner,
      actingFor: {
        operatorUserID: newPublicId("user"),
        operatorName: "Support Agent",
        grantID: "sag_test",
        grantScope: "academy",
        sessionID: "ims_test",
        special: false,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    };
    const r = await sessionFeedback(acting, 30);
    expect(r.view).toBe("session");
    expect(r.samples).toContainEqual(
      expect.objectContaining({ draftId, verdict: "wrong", note: NOTE, capability: "coach.brief" }),
    );
  });
});

describe("groupFeedback (pure)", () => {
  it("counts thumbs up / down and reasons per capability, model and price version", () => {
    const drafts = [
      { id: "a", capability: "coach.brief", model: "m1", status: "generated", callId: "c1" },
      { id: "b", capability: "coach.brief", model: "m1", status: "held", callId: "c2" },
      { id: "c", capability: "coach.brief", model: "m1", status: "generated", callId: null },
    ];
    const feedback = [
      { draftId: "a", verdict: "useful" },
      { draftId: "b", verdict: "wrong" },
      { draftId: "c", verdict: "tone" },
    ];
    const g = groupFeedback(
      drafts,
      feedback,
      new Map([
        ["c1", "v1"],
        ["c2", "v1"],
      ]),
    );
    expect(g).toEqual([
      {
        capability: "coach.brief",
        model: "m1",
        priceVersion: "v1",
        drafts: 2,
        held: 1,
        up: 1,
        down: 1,
        reasons: { wrong: 1, notNeeded: 0, tone: 0 },
      },
      {
        capability: "coach.brief",
        model: "m1",
        priceVersion: null,
        drafts: 1,
        held: 0,
        up: 0,
        down: 1,
        reasons: { wrong: 0, notNeeded: 0, tone: 1 },
      },
    ]);
  });
});
