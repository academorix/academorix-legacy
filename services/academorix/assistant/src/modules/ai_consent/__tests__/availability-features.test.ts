import { newPublicId } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, assistant, config } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { buildTestWorld, type TestWorld } from "../../../../../people/src/__tests__/testing";
import { aiRoleExcluded, ROLE_AI_OFF } from "../functions/role-rule.function";

/*
 * `GET /assistant/availability` `features` (AI slice s1-foundations): every field is read from a
 * capability flag on the server and is false by default; an academy override turns on only its
 * own field, only for that academy. Medical and safeguarding staff (and athletes under 18,
 * minors-access.test.ts) get no AI: the answer says so and the AI entry points refuse.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

const FEATURES = [
  "agent",
  "threads",
  "webSearch",
  "studio",
  "credits",
  "settings",
  "preferences",
  "hints",
  "dictation",
  "permissions",
  "connectors",
  "uiTools",
  "guides",
  "liveBoard",
  "studioV2",
  "matchDay",
  "stories",
  "video",
  // "Ask about this match": its flag and the US-region rule (video-ask.test.ts).
  "videoAsk",
  // Images and PDFs on a question (ACA-1513): its flag and the provider's vision (attachments.test.ts).
  "attachments",
  // Assistant quality as named modes (ACA-1515): its flag and the small-model routing flag.
  "qualityModes",
] as const;

let A: TestWorld;
let B: TestWorld;

const aiOn = (w: TestWorld) =>
  ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: w.owner },
  );

const tenantFlag = (w: TestWorld, key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );

const onFields = (f: Record<string, boolean> | undefined) =>
  Object.entries(f ?? {})
    .filter(([, v]) => v)
    .map(([k]) => k);

beforeAll(async () => {
  A = await buildTestWorld("aifeat");
  B = await buildTestWorld("aifeatb");
  await aiOn(A);
  await aiOn(B);
  // chat-agent.test.ts turns `ai.agent` on globally while it runs (and leaves it on): pin it off
  // for these two academies so the defaults here do not depend on which file ran first.
  await tenantFlag(A, "ai.agent", false);
  await tenantFlag(B, "ai.agent", false);
});

describe("availability features (flag-off path)", () => {
  it("with the defaults every feature field is present and false", async () => {
    for (const who of [A.owner, A.coach]) {
      const av = await assistant.assistantAvailability({ authData: who });
      expect(av).toMatchObject({ available: true, reason: null });
      expect(Object.keys(av.features ?? {}).sort()).toEqual([...FEATURES].sort());
      expect(onFields(av.features as unknown as Record<string, boolean>)).toEqual([]);
    }
  });

  it("one flag on for one academy turns on only that field, only there", async () => {
    await tenantFlag(A, "match.eventLog", true);
    try {
      const a = await assistant.assistantAvailability({ authData: A.owner });
      expect(onFields(a.features as unknown as Record<string, boolean>)).toEqual(["matchDay"]);
      const b = await assistant.assistantAvailability({ authData: B.owner });
      expect(onFields(b.features as unknown as Record<string, boolean>)).toEqual([]);
    } finally {
      await tenantFlag(A, "match.eventLog", null);
    }
  });

  it("each simple flag maps to its own field", async () => {
    const pairs: [string, (typeof FEATURES)[number]][] = [
      ["ai.hints", "hints"],
      ["ai.sidekick.settings", "settings"],
      ["ai.preferences", "preferences"],
      ["ai.dictation", "dictation"],
      ["ai.uiTools", "uiTools"],
      ["stories.auto", "stories"],
      ["video.analysis", "video"],
    ];
    for (const [key, field] of pairs) {
      await tenantFlag(A, key, true);
      try {
        const av = await assistant.assistantAvailability({ authData: A.owner });
        expect([key, onFields(av.features as unknown as Record<string, boolean>)]).toEqual([
          key,
          [field],
        ]);
      } finally {
        await tenantFlag(A, key, null);
      }
    }
  });

  it("the Live Board and the new Studio layout are staff only", async () => {
    await tenantFlag(A, "studio.layout.v2", true);
    try {
      const coach = await assistant.assistantAvailability({ authData: A.coach });
      expect(coach.features?.studioV2).toBe(true);
      const guardian = await assistant.assistantAvailability({
        authData: A.guardianAuth(newPublicId("user")),
      });
      expect(guardian.features?.studioV2).toBe(false);
    } finally {
      await tenantFlag(A, "studio.layout.v2", null);
    }
  });
});

describe("medical and safeguarding staff get no AI (plan ai-full-scope §2)", () => {
  const only = (role: string) =>
    authAs({ tenantID: A.tenantId, grants: [grant(role, A.rootPath)], name: role });

  it("the rule is pure: only roles with no AI, at least one grant", () => {
    expect(aiRoleExcluded([{ role: "medical" }])).toBe(true);
    expect(aiRoleExcluded([{ role: "dsl" }, { role: "medical" }])).toBe(true);
    expect(aiRoleExcluded([{ role: "dsl" }, { role: "coach" }])).toBe(false);
    expect(aiRoleExcluded([])).toBe(false);
  });

  it("availability says role_excluded with no features, and a capability call is refused", async () => {
    for (const role of ["medical", "dsl"]) {
      expect(await assistant.assistantAvailability({ authData: only(role) })).toEqual({
        available: false,
        reason: "role_excluded",
      });
      await expect(
        assistant.assistantRun(
          { idempotencyKey: idem(), capability: "coach.brief", locale: "en" },
          { authData: only(role) },
        ),
      ).rejects.toMatchObject({ code: "permission_denied", message: ROLE_AI_OFF });
    }
  });

  it("a DSL who is also a coach keeps AI through the coach role", async () => {
    const both = authAs({
      tenantID: A.tenantId,
      grants: [grant("dsl", A.rootPath), grant("coach", A.rootPath)],
    });
    expect(await assistant.assistantAvailability({ authData: both })).toMatchObject({
      available: true,
    });
  });
});
