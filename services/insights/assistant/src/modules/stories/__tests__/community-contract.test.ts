import { describe, expect, it } from "vitest";

import {
  createStoryDraftProblem,
  type CreateStoryDraftRequest,
} from "../../../../../../lib/contracts/community";
import { communityFake } from "../../../../../../lib/contracts/community-fake";
import { authAs } from "../../../../../../lib/testing";

/*
 * The typed community contract (services/lib/contracts/community.ts) against its local fake: the
 * shape both sides build to, idempotency on the draft id, and the requests it refuses.
 */

const auth = { authData: authAs({ tenantID: "ten_01JX0000000000000000000000" }) };
const ok = (): CreateStoryDraftRequest => ({
  version: 1,
  idempotencyKey: "sdr_1",
  source: { service: "assistant", draftId: "sdr_1", trigger: "full_time" },
  card: {
    template: "score_card",
    frame: "victory",
    frameBrand: "academorix",
    illustration: "pitch_lines",
    layout: "score",
    colors: { background: "#123456", ink: "#FFFFFF", accent: "#D4FF3A" },
    teamName: "U10 Boys",
    score: { ours: 2, theirs: 0 },
    names: [],
    result: null,
    label: null,
  },
  media: [],
  captions: { en: "Victory! U10 Boys win 2–0" },
  audience: { kind: "team", teamId: "team_1", scopePath: "root.b.t" },
  expiresInHours: 24,
  taggedAthleteIds: [],
  saveToHighlights: true,
  approvedBy: null,
  consentCheckedAt: "2026-11-12T10:00:00.000Z",
});

describe("community createStoryDraft contract", () => {
  it("accepts a well-formed request and answers once per draft id", async () => {
    const fake = communityFake(() => new Date("2026-11-12T10:00:00.000Z"));
    expect(createStoryDraftProblem(ok())).toBeNull();
    const a = await fake.createStoryDraft(ok(), auth);
    const b = await fake.createStoryDraft(ok(), auth);
    expect(a).toEqual({
      storyId: "cst_fake_1",
      status: "published",
      expiresAt: "2026-11-13T10:00:00.000Z",
    });
    expect(b).toEqual(a);
    expect(fake.calls).toHaveLength(2);
    expect(fake.tenants).toEqual([
      "ten_01JX0000000000000000000000",
      "ten_01JX0000000000000000000000",
    ]);
  });

  it("refuses what breaks the contract", async () => {
    const fake = communityFake();
    const bad: [string, Partial<CreateStoryDraftRequest>][] = [
      [
        "public audience",
        { audience: { kind: "public" as never, teamId: null, scopePath: "root" } },
      ],
      ["longer expiry", { expiresInHours: 48 }],
      ["no English caption", { captions: { ar: "فوز" } }],
      ["key not the draft id", { idempotencyKey: "other" }],
      [
        "an untagged child in the media",
        { media: [{ fileId: "fil_1", athleteIds: ["ath_1"] }], taggedAthleteIds: [] },
      ],
      ["a URL instead of a file slot", { media: [{ fileId: "https://x/y.jpg", athleteIds: [] }] }],
    ];
    for (const [why, over] of bad) {
      const req = { ...ok(), ...over };
      expect(createStoryDraftProblem(req), why).not.toBeNull();
      await expect(fake.createStoryDraft(req, auth), why).rejects.toThrow(/community contract/);
    }
  });
});
