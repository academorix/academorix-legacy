import { randomUUID } from "node:crypto";

import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import { auditRecorded } from "../../../../../audit/src/infra/topics";
import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
import { AiUsageRow } from "../../../database/entities/entities";
import { fakeAi } from "../../../__tests__/fake-ai";
import { getOrm } from "../../../database/orm";
import {
  QUALITY_MODES_OFF,
  QUALITY_MODE_LOCKED,
  QUALITY_MODE_UNKNOWN,
  modeOrRefuse,
  qualityModeChanges,
  qualityModesChange,
  qualityModesView,
} from "../functions/quality-modes";
import { athleteDataGateForFile } from "../../../__tests__/test-fixtures";

// ACA-2554 (CTO 2 Dec 2026, g2): the athlete-data gate set explicitly, never the environment's
// default: off (production's state); these academies chose Bedrock, so it changes no route here.
athleteDataGateForFile(false);

/*
 * Assistant quality as named modes (AI-L7, ACA-1515) through the real endpoints and the Mantle
 * fake: off by default (the endpoints refuse, a mode sent is ignored), each mode runs its tier's
 * model (Fast → fast, Balanced → main, Smart → deep), the academy's lock is enforced by the engine
 * (a locked-out mode is refused before anything is spent), and the meter and the audit carry the
 * mode word, never a model. The tier map itself is in routing.test.ts; the decision rule in
 * @academorix/domain assistant-quality-modes.test.ts.
 */

// Bedrock is used only under a notice that names it (as in model-tiers.test.ts).
vi.mock("@academorix/domain", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  AI_NOTICE_VERSION: "2026-11-13.1",
}));

const llm = fakeAi();
const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const globalFlag = (key: string, value: boolean | string | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: operator },
  );

let orm: Awaited<ReturnType<typeof getOrm>>;
let owner: AuthData;
let coach: AuthData;
let tenantId = "";

const tenantFlag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );

beforeAll(async () => {
  orm = await getOrm();
  await globalFlag("ai.provider.bedrock", true);
  await globalFlag("ai.provider.default", "bedrock"); // ACA-4070: the platform picks the provider, never an academy
  await globalFlag("ai.routing.smallModel", true);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "modes group",
    slug: testSlug("aimode"),
    name: "modes academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  tenantId = t.tenantId;
  owner = authAs({
    tenantID: t.tenantId,
    userID: newPublicId("user"),
    grants: [grant("owner", t.rootPath)],
  });
  coach = authAs({
    tenantID: t.tenantId,
    userID: newPublicId("user"),
    grants: [grant("coach", t.rootPath)],
  });
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "default",
      monthlyCap: null,
    },
    { authData: owner },
  );
});

afterEach(() => llm.restore());
afterAll(async () => {
  await tenantFlag("ai.assistant.qualityModes", null);
  for (const k of ["ai.provider.bedrock", "ai.provider.default", "ai.routing.smallModel"])
    await globalFlag(k, null);
});

/** One ai.step frame for a fresh Assistant question (the buffered twin of the stream). */
const step = (qualityMode?: string, who: AuthData = coach) =>
  ai.stepOnce(
    {
      t: "step",
      capability: "assistant.chat",
      turnId: randomUUID(),
      step: 1,
      call: JSON.stringify({
        prompt: [
          { role: "system", content: "Answer briefly." },
          { role: "user", content: [{ type: "text", text: "Who missed training this week?" }] },
        ],
      }),
      ...(qualityMode !== undefined ? { qualityMode } : {}),
    },
    { authData: who },
  );

const rowsSince = async (n: number) =>
  (
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.find(AiUsageRow, {}, { orderBy: { createdAt: "asc" } }),
    )
  ).slice(n);
const count = () => withTenant(orm, { tenantID: tenantId }, (em) => em.count(AiUsageRow, {}));

const setModes = (body: { academyDefault?: string; locked?: boolean }, who: AuthData = owner) =>
  ai.updateAiQualityModes({ idempotencyKey: idem(), ...body }, { authData: who });

describe("pure rules", () => {
  it("a decision is the mode or a stable refusal", () => {
    expect(modeOrRefuse({ ok: true, mode: "smart" })).toBe("smart");
    expect(() => modeOrRefuse({ ok: false, reason: "locked" })).toThrow(QUALITY_MODE_LOCKED);
    expect(() => modeOrRefuse({ ok: false, reason: "unknown" })).toThrow(QUALITY_MODE_UNKNOWN);
  });

  it("the view says who may choose and who may manage", () => {
    expect(qualityModesView({ qualityMode: "fast", qualityModeLocked: true }, false)).toEqual({
      modes: ["fast", "balanced", "smart"],
      academyDefault: "fast",
      locked: true,
      canChoose: false,
      canManage: false,
    });
    expect(qualityModesView({}, true)).toMatchObject({
      academyDefault: "balanced",
      locked: false,
      canChoose: true,
      canManage: true,
    });
  });

  it("a change is a mode word and / or a boolean, never a model id", () => {
    expect(qualityModesChange({ academyDefault: "smart" })).toEqual({
      mode: "smart",
      locked: null,
    });
    expect(qualityModesChange({ locked: true })).toEqual({ mode: null, locked: true });
    expect(() => qualityModesChange({ academyDefault: "zai.glm-5" })).toThrow(QUALITY_MODE_UNKNOWN);
    expect(() => qualityModesChange({ locked: "yes" })).toThrow();
    expect(() => qualityModesChange({})).toThrow();
  });

  it("the audit rows list only what changed", () => {
    expect(
      qualityModeChanges(
        { academyDefault: "balanced", locked: false },
        { academyDefault: "fast", locked: false },
      ),
    ).toEqual([{ field: "qualityMode", before: "balanced", after: "fast", class: "public" }]);
    expect(
      qualityModeChanges(
        { academyDefault: "fast", locked: false },
        { academyDefault: "fast", locked: true },
      ),
    ).toEqual([{ field: "qualityModeLocked", before: false, after: true, class: "public" }]);
    expect(
      qualityModeChanges(
        { academyDefault: "fast", locked: true },
        { academyDefault: "fast", locked: true },
      ),
    ).toEqual([]);
  });
});

describe("off by default", () => {
  it("the endpoints refuse and a mode sent is ignored: the chat runs on main, no mode metered", async () => {
    await expect(ai.aiQualityModes({ authData: owner })).rejects.toMatchObject({
      code: "failed_precondition",
      message: QUALITY_MODES_OFF,
    });
    await expect(setModes({ academyDefault: "smart" })).rejects.toMatchObject({
      code: "failed_precondition",
      message: QUALITY_MODES_OFF,
    });
    llm.scriptBedrock([{ text: "An answer" }]);
    const before = await count();
    const s = await step("smart");
    expect(s.frames.at(-1)).toMatchObject({ t: "done", model: "zai.glm-5" });
    const rows = await rowsSince(before);
    expect(rows.map((r) => [r.tier, r.qualityMode])).toEqual([["main", null]]);
  });
});

describe("modes on for the academy", () => {
  beforeAll(async () => {
    await tenantFlag("ai.assistant.qualityModes", true);
  });

  it("starts on Balanced, unlocked; only settings.tenant.edit may change it", async () => {
    expect(await ai.aiQualityModes({ authData: coach })).toEqual({
      modes: ["fast", "balanced", "smart"],
      academyDefault: "balanced",
      locked: false,
      canChoose: true,
      canManage: false,
    });
    await expect(setModes({ academyDefault: "smart" }, coach)).rejects.toMatchObject({
      code: "permission_denied",
    });
    expect((await ai.aiQualityModes({ authData: owner })).canManage).toBe(true);
  });

  it("each mode runs its tier's model and is metered as the mode word", async () => {
    llm.scriptBedrock([{ text: "a" }, { text: "b" }, { text: "c" }, { text: "d" }]);
    const before = await count();
    expect((await step("fast")).frames.at(-1)).toMatchObject({
      t: "done",
      model: "zai.glm-4.7-flash",
    });
    expect((await step("balanced")).frames.at(-1)).toMatchObject({
      t: "done",
      model: "zai.glm-5",
    });
    expect((await step("smart")).frames.at(-1)).toMatchObject({
      t: "done",
      model: "moonshotai.kimi-k2.5",
    });
    // Nothing asked: the academy's default (Balanced).
    expect((await step()).frames.at(-1)).toMatchObject({ t: "done", model: "zai.glm-5" });
    const rows = await rowsSince(before);
    expect(rows.map((r) => [r.tier, r.qualityMode])).toEqual([
      ["fast", "fast"],
      ["main", "balanced"],
      ["deep", "smart"],
      ["main", "balanced"],
    ]);
    // The meter's mode is a mode word, never the model the row ran on.
    for (const r of rows) {
      expect(["fast", "balanced", "smart"]).toContain(r.qualityMode);
      expect(r.qualityMode).not.toBe(r.model);
    }
  });

  it("a side task of the question keeps its own tier whatever the mode", async () => {
    llm.scriptBedrock([{ text: "A title" }]);
    const before = await count();
    const r = await ai.generate(
      {
        capability: "assistant.title",
        system: "Title this.",
        prompt: "Who missed training?",
        qualityMode: "smart",
      },
      { authData: coach },
    );
    expect(r.model).toBe("zai.glm-4.7-flash");
    expect((await rowsSince(before)).map((x) => [x.tier, x.qualityMode])).toEqual([["fast", null]]);
  });

  it("the audit records the mode word on the call and the change, never a model in its place", async () => {
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      llm.scriptBedrock([{ text: "x" }]);
      await step("fast");
      await setModes({ academyDefault: "smart" });
      const generated = spy.mock.calls.map((c) => c[0]).filter((m) => m.action === "ai.generated");
      expect(generated).toHaveLength(1);
      const fields = Object.fromEntries(
        (generated[0]?.changes ?? []).map((c) => [c.field, c.after]),
      );
      expect(fields.qualityMode).toBe("fast");
      expect(fields.tier).toBe("fast");
      const changed = spy.mock.calls
        .map((c) => c[0])
        .filter((m) => m.action === "ai_settings.changed");
      expect(changed.flatMap((m) => m.changes)).toEqual([
        { field: "qualityMode", before: "balanced", after: "smart", class: "public" },
      ]);
      expect(JSON.stringify(changed)).not.toMatch(/glm|kimi|claude|minimax/i);
    } finally {
      spy.mockRestore();
      await setModes({ academyDefault: "balanced" });
    }
  });

  it("a locked academy: the engine refuses any other mode before anything is spent", async () => {
    const locked = await setModes({ academyDefault: "fast", locked: true });
    expect(locked).toMatchObject({ academyDefault: "fast", locked: true, canChoose: false });
    expect(await ai.aiQualityModes({ authData: coach })).toMatchObject({
      academyDefault: "fast",
      locked: true,
      canChoose: false,
    });
    try {
      const before = await count();
      // A step in another mode: refused, no row, no provider call.
      const refused = await step("smart");
      expect(refused.frames.at(-1)).toMatchObject({ t: "error", message: QUALITY_MODE_LOCKED });
      await expect(
        ai.generate(
          {
            capability: "assistant.chat",
            system: "Answer briefly.",
            prompt: "Who missed training?",
            qualityMode: "balanced",
          },
          { authData: coach },
        ),
      ).rejects.toMatchObject({ code: "failed_precondition", message: QUALITY_MODE_LOCKED });
      await expect(
        ai.resolveQualityMode(
          { capability: "assistant.chat", requested: "smart" },
          { authData: coach },
        ),
      ).rejects.toMatchObject({ message: QUALITY_MODE_LOCKED });
      expect(await count()).toBe(before);
      expect(llm.bedrockCalls()).toEqual([]);
      // The academy's own mode, or nothing asked, runs (Fast).
      llm.scriptBedrock([{ text: "a" }, { text: "b" }]);
      expect((await step("fast")).frames.at(-1)).toMatchObject({ t: "done" });
      expect((await step()).frames.at(-1)).toMatchObject({ t: "done" });
      expect((await rowsSince(before)).map((r) => r.qualityMode)).toEqual(["fast", "fast"]);
      expect(
        await ai.resolveQualityMode({ capability: "assistant.chat" }, { authData: coach }),
      ).toEqual({ mode: "fast" });
    } finally {
      await setModes({ academyDefault: "balanced", locked: false });
    }
  });

  it("a value that is not a mode is refused, not guessed", async () => {
    const before = await count();
    const s = await step("zai.glm-5");
    expect(s.frames.at(-1)).toMatchObject({ t: "error", message: QUALITY_MODE_UNKNOWN });
    expect(await count()).toBe(before);
  });

  it("with the operator's routing off, modes are not in effect: refused and ignored", async () => {
    await globalFlag("ai.routing.smallModel", false);
    try {
      await expect(ai.aiQualityModes({ authData: owner })).rejects.toMatchObject({
        message: QUALITY_MODES_OFF,
      });
      llm.scriptBedrock([{ text: "x" }]);
      const before = await count();
      expect((await step("fast")).frames.at(-1)).toMatchObject({ t: "done", model: "zai.glm-5" });
      expect((await rowsSince(before)).map((r) => [r.tier, r.qualityMode])).toEqual([
        ["main", null],
      ]);
    } finally {
      await globalFlag("ai.routing.smallModel", true);
    }
  });
});
