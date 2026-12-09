import { AI_IMAGE_CONSENT_MESSAGE, BEDROCK_MODEL_INFO, bedrockTakesImages } from "@academorix/api";
import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { PROVIDER_FAILED } from "../actions/api.action";
import { promptFor } from "../functions/engine.function";
import { AiUsageRow } from "../../../database/entities/entities";
import { fakeAi } from "../../../__tests__/fake-ai";
import { IMAGE_NOT_READ_SYSTEM, type AiImageInput } from "../functions/image-input.function";
import { getOrm } from "../../../database/orm";
import { athleteDataGateForFile } from "../../../__tests__/test-fixtures";

// ACA-2554 (CTO 2 Dec 2026, g2): the athlete-data gate set explicitly, never the environment's
// default: off (production's state); these academies chose Bedrock, so it changes no route here.
athleteDataGateForFile(false);

/*
 * Images through the engine (ACA-2616 r2, Idris r2 + addendum), with the REAL Mantle SDK over its
 * fake: a call with an image runs on the vision tier (Kimi K2.5) whatever its tier; when Kimi is
 * throttled or down GLM-5 answers WITHOUT the image and the answer carries `ai_image_not_read`; a
 * text-only model is never sent an image; a photo goes only with BOTH the photo consent and the AI
 * consent of everyone in it (read from safety where the image enters the engine). The pure rules
 * are in image-input.test.ts and routing.test.ts.
 */

// Bedrock is used only under a notice that names it (as in bedrock.test.ts).
vi.mock("@academorix/domain", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  AI_NOTICE_VERSION: "2026-11-13.1",
}));

// The Consent Centre's answers (safety's internal photo and AI consent reads), per athlete id.
const consent = vi.hoisted(() => {
  const asked: string[] = [];
  return { photo: new Set<string>(), ai: new Set<string>(), asked };
});
vi.mock("~encore/clients", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return {
    ...real,
    safety: {
      photoConsents: async (r: { athleteIds: string[] }) => {
        consent.asked.push(`photo:${r.athleteIds.join(",")}`);
        return { allowed: r.athleteIds.filter((id) => consent.photo.has(id)) };
      },
      aiConsents: async (r: { athleteIds: string[] }) => {
        consent.asked.push(`ai:${r.athleteIds.join(",")}`);
        return { allowed: r.athleteIds.filter((id) => consent.ai.has(id)) };
      },
    },
  };
});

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

/** A PNG-headed / JPEG-headed payload (the fake reads no pixels). */
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(40),
]).toString("base64");
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(44)]).toString(
  "base64",
);
const receipt: AiImageInput = { mediaType: "image/png", data: PNG, kind: "receipt" };
/**
 * A photo of one athlete whose photo consent and AI consent are both given (`allowPictured`): the
 * image the vision-tier tests send. No capability is a no-person source yet (image-input.ts
 * `NO_PERSON_IMAGE_CAPABILITIES`), so every image they send is a photo with its consent read.
 */
const pictured: AiImageInput = {
  mediaType: "image/png",
  data: PNG,
  kind: "photo",
  athleteIds: ["ath_pictured"],
};
const allowPictured = () => {
  consent.photo.add("ath_pictured");
  consent.ai.add("ath_pictured");
};
const photoOf = (athleteIds: string[]): AiImageInput => ({
  mediaType: "image/jpeg",
  data: JPEG,
  kind: "photo",
  athleteIds,
});

let orm: Awaited<ReturnType<typeof getOrm>>;
let coach: AuthData;
let tenantId: string;

beforeAll(async () => {
  orm = await getOrm();
  await globalFlag("ai.provider.bedrock", true);
  await globalFlag("ai.provider.default", "bedrock"); // ACA-4070: the platform picks the provider, never an academy
  await globalFlag("ai.routing.smallModel", true);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "vision group",
    slug: testSlug("aivision"),
    name: "vision academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  tenantId = t.tenantId;
  const owner = authAs({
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

beforeEach(() => {
  consent.photo.clear();
  consent.ai.clear();
  consent.asked.length = 0;
});
afterEach(() => llm.restore());
afterAll(async () => {
  for (const k of [
    "ai.provider.bedrock",
    "ai.provider.default",
    "ai.routing.smallModel",
    "ai.model.vision",
  ])
    await globalFlag(k, null);
});

const gen = (capability: string, images: AiImageInput[], prompt = "What does this show?") =>
  ai.generate({ capability, system: "You help coaches.", prompt, images }, { authData: coach });

const rowsSince = async (n: number) =>
  (
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.find(AiUsageRow, {}, { orderBy: { createdAt: "asc" } }),
    )
  ).slice(n);
const count = () => withTenant(orm, { tenantID: tenantId }, (em) => em.count(AiUsageRow, {}));

const sentImage = (i: number) => JSON.stringify(llm.bedrockCalls()[i]?.body ?? {}).includes(PNG);

describe("a call with an image runs on the vision tier", () => {
  beforeEach(allowPictured);

  it("whatever its capability's tier: Kimi K2.5 gets the image; ai_usage says vision", async () => {
    for (const capability of ["coach.brief", "assistant.chat", "assistant.title"]) {
      llm.scriptBedrock([{ text: "A receipt for cones." }]);
      const before = await count();
      const r = await gen(capability, [pictured]);
      expect(r, capability).toMatchObject({ provider: "bedrock", model: "moonshotai.kimi-k2.5" });
      expect(r.notices, capability).toBeUndefined();
      expect(
        llm.bedrockCalls().map((c) => c.modelId),
        capability,
      ).toEqual(["moonshotai.kimi-k2.5"]);
      expect(sentImage(0), capability).toBe(true);
      const [row] = await rowsSince(before);
      expect(row, capability).toMatchObject({ model: "moonshotai.kimi-k2.5", tier: "vision" });
    }
  });

  it("with the deep / fast routing switched off too (the image never goes to a text model)", async () => {
    await globalFlag("ai.routing.smallModel", false);
    try {
      llm.scriptBedrock([{ text: "ok" }]);
      expect((await gen("assistant.title", [pictured])).model).toBe("moonshotai.kimi-k2.5");
    } finally {
      await globalFlag("ai.routing.smallModel", true);
    }
  });

  it("the vision flag only takes a model that reads images", async () => {
    await expect(globalFlag("ai.model.vision", "zai.glm-5")).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("a call without an image stays on its text tier", async () => {
    llm.scriptBedrock([{ text: "A title" }]);
    expect((await gen("assistant.title", [])).model).toBe("zai.glm-4.7-flash");
    expect(sentImage(0)).toBe(false);
  });
});

describe("Kimi K2.5 throttled or down: GLM-5 answers WITHOUT the image, with a notice", () => {
  beforeEach(allowPictured);

  it("a throttle (429) moves to GLM-5; no image reaches it; the answer says so", async () => {
    llm.scriptBedrock([{ fail: 429 }, { text: "From the text alone." }]);
    const before = await count();
    const r = await gen("assistant.chat", [pictured]);
    expect(r).toMatchObject({ model: "zai.glm-5", notices: ["ai_image_not_read"] });
    expect(llm.bedrockCalls().map((c) => c.modelId)).toEqual(["moonshotai.kimi-k2.5", "zai.glm-5"]);
    expect(sentImage(0)).toBe(true);
    // The text-only model never gets the image, and is told it was not read.
    expect(sentImage(1)).toBe(false);
    expect(JSON.stringify(llm.bedrockCalls()[1]?.body)).not.toContain("image_url");
    expect(JSON.stringify(llm.bedrockCalls()[1]?.body)).toContain(IMAGE_NOT_READ_SYSTEM);
    expect(JSON.stringify(llm.bedrockCalls()[1]?.body)).toContain("What does this show?");
    const rows = await rowsSince(before);
    expect(
      rows.map((x) => [x.outcome, x.model, x.tier, x.fallbackFrom, x.fallbackTrigger]),
    ).toEqual([
      ["error", "moonshotai.kimi-k2.5", "vision", null, null],
      ["ok", "zai.glm-5", "main", "moonshotai.kimi-k2.5", "throttle"],
    ]);
  });

  it("an outage (5xx) too; when GLM-5 fails as well the call fails, nothing else is tried", async () => {
    llm.scriptBedrock([{ fail: 503 }, { fail: 503 }, { text: "should not run" }]);
    await expect(gen("assistant.chat", [pictured])).rejects.toMatchObject({ code: "unavailable" });
    expect(llm.bedrockCalls().map((c) => c.modelId)).toEqual(["moonshotai.kimi-k2.5", "zai.glm-5"]);
    expect(sentImage(1)).toBe(false);
  });

  it("never on a request the model rejected (4xx)", async () => {
    llm.scriptBedrock([{ fail: 400 }, { text: "should not run" }]);
    await expect(gen("assistant.chat", [pictured])).rejects.toMatchObject({
      code: "unavailable",
      message: PROVIDER_FAILED,
    });
    expect(llm.bedrockCalls()).toHaveLength(1);
  });
});

describe("a text-only model is never sent an image (the engine's last check)", () => {
  it("every Bedrock model whose model card takes text only refuses an image", () => {
    const images = [{ mediaType: "image/png" as const, data: PNG }];
    const textOnly = BEDROCK_MODEL_INFO.filter((m) => !bedrockTakesImages(m.id));
    expect(textOnly.map((m) => m.id).sort()).toEqual([
      "minimax.minimax-m2.5",
      "openai.gpt-oss-20b",
      "zai.glm-4.7-flash",
      "zai.glm-5",
    ]);
    for (const m of textOnly) {
      expect(() => promptFor("bedrock", m.id, { prompt: "x", images }), m.id).toThrow(
        /reads text only/,
      );
      // The same model takes the text alone.
      expect(promptFor("bedrock", m.id, { prompt: "x", images: [] }), m.id).toBe("x");
    }
    // Kimi K2.5 gets one user message, the image first and the text after it.
    expect(promptFor("bedrock", "moonshotai.kimi-k2.5", { prompt: "x", images })).toEqual([
      {
        role: "user",
        content: [
          { type: "image", image: PNG, mediaType: "image/png" },
          { type: "text", text: "x" },
        ],
      },
    ]);
  });
});

describe("a photo goes only with BOTH the photo consent and the AI consent of everyone in it", () => {
  it("both consents for everyone: the photo is read", async () => {
    consent.photo.add("ath_a").add("ath_b");
    consent.ai.add("ath_a").add("ath_b");
    llm.scriptBedrock([{ text: "Two players warming up." }]);
    const r = await gen("coach.player-summary", [photoOf(["ath_a", "ath_b"])]);
    expect(r.model).toBe("moonshotai.kimi-k2.5");
    expect(consent.asked.sort()).toEqual(["ai:ath_a,ath_b", "photo:ath_a,ath_b"]);
  });

  it("refused before anything is spent or sent when one athlete lacks either consent", async () => {
    for (const [photo, aiOk] of [
      [["ath_a"], ["ath_a", "ath_b"]],
      [["ath_a", "ath_b"], ["ath_b"]],
      [[], []],
    ] as const) {
      consent.photo.clear();
      consent.ai.clear();
      for (const id of photo) consent.photo.add(id);
      for (const id of aiOk) consent.ai.add(id);
      llm.scriptBedrock([{ text: "should not run" }]);
      const before = await count();
      await expect(
        gen("coach.player-summary", [photoOf(["ath_a", "ath_b"])]),
      ).rejects.toMatchObject({ code: "failed_precondition", message: AI_IMAGE_CONSENT_MESSAGE });
      expect(llm.bedrockCalls()).toHaveLength(0);
      expect(await count()).toBe(before);
    }
  });

  it("a photo that names nobody is refused without asking safety", async () => {
    llm.scriptBedrock([{ text: "should not run" }]);
    await expect(gen("coach.player-summary", [photoOf([])])).rejects.toMatchObject({
      code: "failed_precondition",
      message: AI_IMAGE_CONSENT_MESSAGE,
    });
    expect(consent.asked).toEqual([]);
    expect(llm.bedrockCalls()).toHaveLength(0);
  });

  it("a document or receipt from a capability not on the no-person list is treated as a photo", async () => {
    // No capability is a no-person source yet: the caller's "receipt" / "document" label never
    // skips the rule. Naming nobody, it is refused before safety is asked or anything is spent.
    llm.scriptBedrock([{ text: "should not run" }]);
    const before = await count();
    for (const image of [receipt, { ...receipt, kind: "document" }])
      await expect(gen("assistant.chat", [image])).rejects.toMatchObject({
        code: "failed_precondition",
        message: AI_IMAGE_CONSENT_MESSAGE,
      });
    expect(consent.asked).toEqual([]);
    expect(llm.bedrockCalls()).toHaveLength(0);
    expect(await count()).toBe(before);
    // A "document" that names a child without both consents is refused like any photo of them.
    await expect(
      gen("assistant.chat", [{ ...receipt, kind: "document", athleteIds: ["ath_kid"] }]),
    ).rejects.toMatchObject({ code: "failed_precondition", message: AI_IMAGE_CONSENT_MESSAGE });
    expect(consent.asked.sort()).toEqual(["ai:ath_kid", "photo:ath_kid"]);
    expect(llm.bedrockCalls()).toHaveLength(0);
  });

  it("a malformed image is refused as invalid", async () => {
    await expect(
      gen("assistant.chat", [{ mediaType: "image/png", data: JPEG, kind: "document" }]),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      gen("assistant.chat", [{ mediaType: "video/mp4", data: PNG, kind: "document" }]),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
