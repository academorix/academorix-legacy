import { AI_NOTICE_VERSION } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ai,
  assistant,
  competition,
  config,
  files,
  notifications,
  safety,
  settings,
} from "~encore/clients";

import {
  draftFor,
  world,
  type World,
} from "../../../../../../competitions/competition/src/__tests__/test-world";
import { giveFamilyConsent } from "../../../../../../care/safety/src/__tests__/test-world";
import type { MatchEventsV1 } from "../../../../../../competitions/competition/src/infra/topics";
import type { AuthData } from "#lib/auth-data";
import { communityFake } from "#lib/contracts/community-fake";
import { createStoryDraftProblem } from "#lib/contracts/community";
import { authAs, grant, idem } from "#lib/testing";
import {
  fakeEngine,
  overrideEngine,
} from "../../../../../../platform/ai/src/modules/ai/functions/engine.function";
import { careFiles } from "../../../../../../platform/files/src/modules/files/services/bucket.service";
import { AiDraftRow, StoryDraftRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  residencyReads,
  resetResidencyCache,
} from "../../ai_consent/functions/policy/residency-api";
import { wireCommunityStories } from "../functions/community.function";
import { onStoryAward, onStoryMatchEvent } from "../listeners/subscribers.listener";

/*
 * Auto stories (plan ai-full-scope §17): drafts from the match log and milestones, the photo consent
 * check, naming only with consent, opponents never named, auto-publish only for a child-free score
 * card when the academy allows it, the approval queue (team coach or media admin), the typed
 * community contract (the local fake), notices, isolation, and every flag-off path.
 */

let w: World;
let fixtureId = "";
let opponent = "";
let n = 0;
const fake = communityFake();
const prompts: string[] = [];
let reply: (prompt: string) => string = () => "What a day for the team!";

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );
const tap = (over: Record<string, unknown>) => ({
  clientEventId: `st-${++n}`,
  kind: "note",
  minute: 0,
  period: 1,
  ...over,
});
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};
const msg = (
  kind: MatchEventsV1["kind"],
  eventId: string | null,
  side: "ours" | "theirs" | null = null,
): MatchEventsV1 => ({
  version: 1,
  dedupeKey: `${kind}:${eventId ?? fixtureId}`,
  tenantId: w.tenantId,
  fixtureId,
  teamId: w.u10.id,
  scopePath: w.owner.grants[0]!.scopePath,
  eventId,
  kind,
  side,
  athleteId: null,
  occurredAt: new Date().toISOString(),
});
const rows = async () =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(StoryDraftRow, {}, { orderBy: { createdAt: "asc" } }),
  );
const row = async (id: string | null) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.findOneOrFail(StoryDraftRow, { id: id as never }),
  );
const list = (who: AuthData) => assistant.storyDrafts({}, { authData: who });
const approve = (who: AuthData, id: string) =>
  assistant.approveStoryDraft({ idempotencyKey: idem(), id }, { authData: who });
const autoPublish = (value: boolean) =>
  settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "stories.autoPublishScoreCards", value },
    { authData: w.owner },
  );
/** A real upload by `by` (default: a story photo) — the story accepts only its own `story_media`. */
async function uploaded(by: AuthData, purpose = "story_media"): Promise<string> {
  const up = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "moment.png", mime: "image/png", sizeBytes: 5 },
    { authData: by },
  );
  const key = `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/png" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: by });
  return up.file.id;
}
/** Log entries by kind, from competition. */
/** ACA-2747: the academy's data region reads as unknown (unreadable) for the length of `run`. */
async function withUnknownRegion<T>(run: () => Promise<T>): Promise<T> {
  resetResidencyCache();
  const spy = vi.spyOn(residencyReads, "region").mockResolvedValue("unknown");
  try {
    return await run();
  } finally {
    spy.mockRestore();
    resetResidencyCache();
  }
}
const logIds = async () => {
  const f = await competition.matchFacts({ tenantId: w.tenantId, fixtureId });
  return f.events;
};

beforeAll(async () => {
  w = await world("stories");
  const d = await competition.createCompetition(draftFor(w, { name: "Story League" }), {
    authData: w.owner,
  });
  fixtureId = d.rounds.flatMap((r) => r.fixtures).find((x) => x.team)!.id;
  await flag("match.eventLog", true);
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
  // P0's guardian says yes to photos; P1 has no photo consent.
  const [p0, p1, p2] = w.u10.athletes;
  await safety.syncAthlete(
    {
      athleteId: p0!,
      scopePath: w.owner.grants[0]!.scopePath,
      firstName: "P0",
      lastName: "U10Boys",
      dateOfBirth: "2015-01-01",
      guardians: [{ userId: w.guardian.userID, name: "Guardian", isPrimary: true }],
      teams: [],
    },
    { authData: w.owner },
  );
  await safety.setConsent(
    { idempotencyKey: idem(), athleteId: p0!, kind: "photo", granted: true },
    { authData: w.guardian },
  );
  await competition.syncMatchEvents(
    {
      idempotencyKey: idem(),
      fixtureId,
      events: [
        tap({ kind: "kickoff", onPitch: [p0, p1, p2] }),
        tap({ kind: "goal", minute: 6, side: "ours", athleteId: p1 }),
        tap({ kind: "goal", minute: 9, side: "ours", athleteId: p0 }),
        tap({ kind: "goal", minute: 12, side: "theirs" }),
        tap({ kind: "period_end", minute: 25, period: 1 }),
        tap({ kind: "goal", minute: 31, side: "ours", period: 2, athleteId: p0 }),
      ] as never,
    },
    { authData: w.coach },
  );
  opponent = (await competition.matchFacts({ tenantId: w.tenantId, fixtureId })).opponent ?? "";
  overrideEngine({
    ...fakeEngine(),
    generate: async (r) => {
      prompts.push(r.prompt);
      return {
        text: reply(r.prompt),
        toolCalls: [],
        usage: { inputTokens: 10, outputTokens: 10 },
      };
    },
  });
  wireCommunityStories(fake);
});
afterAll(async () => {
  overrideEngine(null);
  wireCommunityStories(null);
  for (const k of ["match.eventLog", "stories.auto", "ai.stories.captions"]) await flag(k, null);
});
beforeEach(() => {
  prompts.length = 0;
});

describe("flags off", () => {
  it("stories.auto off: no drafts, endpoints not_found, the contract is never called", async () => {
    const ev = await logIds();
    const goal = ev.find((e) => e.kind === "goal" && e.side === "ours")!;
    expect(await onStoryMatchEvent(msg("goal", goal.id, "ours"))).toBeNull();
    expect(await onStoryMatchEvent(msg("full_time_confirmed", null))).toBeNull();
    expect(
      await onStoryAward({
        version: 1,
        dedupeKey: "award-issued:x",
        tenantId: w.tenantId,
        kind: "issued",
        awardId: newPublicId("award"),
        athleteId: w.u10.athletes[0]!,
        templateName: "First goal",
        level: null,
        occurredAt: new Date().toISOString(),
        celebration: true,
        milestone: "first_goal",
        fixtureId,
        teamId: w.u10.id,
        scopePath: w.owner.grants[0]!.scopePath,
      }),
    ).toBeNull();
    expect(await rows()).toHaveLength(0);
    const id = newPublicId("storyDraft");
    expect(await code(list(w.coach))).toBe("not_found");
    expect(await code(approve(w.coach, id))).toBe("not_found");
    expect(
      await code(
        assistant.discardStoryDraft({ idempotencyKey: idem(), id }, { authData: w.coach }),
      ),
    ).toBe("not_found");
    expect(
      await code(
        assistant.editStoryDraft(
          { idempotencyKey: idem(), id, audience: "academy" },
          { authData: w.coach },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        assistant.createStoryDraft(
          { idempotencyKey: idem(), trigger: "tournament_win", teamId: w.u10.id },
          { authData: w.coach },
        ),
      ),
    ).toBe("not_found");
    expect(fake.calls).toHaveLength(0);
    expect(prompts).toHaveLength(0);
  });

  it("ai.stories.captions off: template captions, no model call", async () => {
    await flag("stories.auto", true);
    const ev = await logIds();
    const ht = ev.find((e) => e.kind === "period_end")!;
    const id = await onStoryMatchEvent(msg("period_end", ht.id));
    const r = await row(id);
    expect(r).toMatchObject({ triggerKind: "half_time", captionSource: "template" });
    expect(r.captions.en).toBe("Half time: U10 Boys 2–1");
    expect(r.captions.ar).toContain("U10 Boys");
    expect(r.captions.ru).toContain("U10 Boys");
    expect(prompts).toHaveLength(0);
    // A redelivered message changes nothing.
    expect(await onStoryMatchEvent(msg("period_end", ht.id))).toBe(id);
    expect((await rows()).filter((x) => x.triggerKind === "half_time")).toHaveLength(1);
  });
});

describe("drafts and the consent check", () => {
  it("a goal by a child without photo consent: left out and never named", async () => {
    const goal = (await logIds()).find((e) => e.kind === "goal" && e.minute === 6)!;
    const r = await row(await onStoryMatchEvent(msg("goal", goal.id, "ours")));
    expect(r.status).toBe("needs_approval");
    expect(r.taggedAthleteIds).toEqual([]);
    expect(r.consentCheck.leftOut).toEqual([w.u10.athletes[1]]);
    expect(Object.values(r.captions).join(" ")).not.toContain("P1");
    expect(r.card.names).toEqual([]);
  });

  it("a goal by a child with photo consent: tagged and named (template); the other team's goal makes none", async () => {
    const goal = (await logIds()).find((e) => e.kind === "goal" && e.minute === 9)!;
    const r = await row(await onStoryMatchEvent(msg("goal", goal.id, "ours")));
    expect(r.taggedAthleteIds).toEqual([w.u10.athletes[0]]);
    expect(r.captions.en).toContain("P0");
    expect(r.card.names).toEqual(["P0"]);
    expect(r.status).toBe("needs_approval");
    const theirs = (await logIds()).find((e) => e.kind === "goal" && e.side === "theirs")!;
    expect(await onStoryMatchEvent(msg("goal", theirs.id, "theirs"))).toBeNull();
  });

  it("the line-up keeps only the children with photo consent", async () => {
    const k = (await logIds()).find((e) => e.kind === "kickoff")!;
    const r = await row(await onStoryMatchEvent(msg("kickoff", k.id)));
    expect(r.triggerKind).toBe("lineup_confirmed");
    expect(r.taggedAthleteIds).toEqual([w.u10.athletes[0]]);
    expect(r.consentCheck.leftOut).toHaveLength(2);
    expect(r.captions.en).not.toMatch(/P1|P2/);
  });

  it("a photo showing a child without consent is dropped; the coach's highlight keeps the rest", async () => {
    const [p0, p1] = w.u10.athletes;
    const ok = await uploaded(w.coach);
    const d = await assistant.createStoryDraft(
      {
        idempotencyKey: idem(),
        trigger: "training_highlight",
        teamId: w.u10.id,
        media: [
          { fileId: ok, athleteIds: [p0!] },
          { fileId: await uploaded(w.coach), athleteIds: [p0!, p1!] },
        ],
      },
      { authData: w.coach },
    );
    expect(d.media.map((m) => m.fileId)).toEqual([ok]);
    expect(d.consentCheck).toMatchObject({ tagged: 1, leftOut: 1, droppedMedia: 1 });
    expect(d.status).toBe("needs_approval");
    // Only the team's own athletes; only the coach-started kinds.
    expect(
      await code(
        assistant.createStoryDraft(
          {
            idempotencyKey: idem(),
            trigger: "player_of_match",
            teamId: w.u10.id,
            athleteIds: [w.u12.athletes[0]!],
          },
          { authData: w.coach },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        assistant.createStoryDraft(
          { idempotencyKey: idem(), trigger: "full_time", teamId: w.u10.id },
          { authData: w.coach },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        assistant.createStoryDraft(
          { idempotencyKey: idem(), trigger: "tournament_win", teamId: w.u10.id },
          { authData: w.otherCoach },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("media are the coach's own story uploads: another slot's file, someone else's or none is refused", async () => {
    const [p0] = w.u10.athletes;
    const highlight = (fileId: string) =>
      assistant.createStoryDraft(
        {
          idempotencyKey: idem(),
          trigger: "training_highlight",
          teamId: w.u10.id,
          media: [{ fileId, athleteIds: [p0!] }],
        },
        { authData: w.coach },
      );
    // A file id that exists nowhere, a document upload, and the owner's own story photo.
    expect(await code(highlight(newPublicId("file")))).toBe("invalid_argument");
    expect(await code(highlight(await uploaded(w.coach, "document")))).toBe("invalid_argument");
    expect(await code(highlight(await uploaded(w.owner)))).toBe("invalid_argument");
    expect(await code(highlight(await uploaded(w.coach)))).toBe("ok");
  });

  it("a voided goal discards its open draft", async () => {
    const goal = (await logIds()).find((e) => e.kind === "goal" && e.minute === 31)!;
    const id = await onStoryMatchEvent(msg("goal", goal.id, "ours"));
    await onStoryMatchEvent(msg("voided", goal.id));
    expect((await row(id)).status).toBe("discarded");
  });
});

describe("AI captions (ai.stories.captions)", () => {
  beforeAll(() => flag("ai.stories.captions", true));

  it("a caption naming the opponent is held; the template caption stays", async () => {
    expect(opponent).not.toBe("");
    reply = () => `What a win over ${opponent}!`;
    const d = await assistant.createStoryDraft(
      {
        idempotencyKey: idem(),
        trigger: "player_of_match",
        teamId: w.u10.id,
        athleteIds: [w.u10.athletes[0]!],
        fixtureId,
      },
      { authData: w.coach },
    );
    expect(prompts.length).toBeGreaterThan(0);
    expect(prompts.join(" ")).not.toContain(opponent);
    expect(d.captionSource).toBe("template");
    expect(d.captions.en).toContain("P0");
    expect(d.captions.en).not.toContain(opponent);
    expect(d.card.score).toEqual({ ours: 3, theirs: 1 });
    const held = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(AiDraftRow, { capability: "stories.caption", status: "held" }),
    );
    expect(held.length).toBeGreaterThan(0);
  });

  it("a checked caption is used; a child is sent to the model only with an AI yes too", async () => {
    reply = () => "What a day for U10 Boys!";
    const [p0] = w.u10.athletes;
    const potm = () =>
      assistant.createStoryDraft(
        { idempotencyKey: idem(), trigger: "player_of_match", teamId: w.u10.id, athleteIds: [p0!] },
        { authData: w.coach },
      );
    const first = await potm();
    expect(first).toMatchObject({ captionSource: "ai", aiGenerated: true });
    expect(first.captions.en).toBe("What a day for U10 Boys!");
    expect(prompts.join(" ")).not.toContain("P0"); // photo yes, AI not yet
    await giveFamilyConsent(w.guardian); // P0's family uses the app (first-use consent)
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: p0!, kind: "ai", granted: true },
      { authData: w.guardian },
    );
    prompts.length = 0;
    await potm();
    expect(prompts.join(" ")).toContain("P0");
  });
});

describe("AI captions and the academy's data region (ACA-2747)", () => {
  beforeAll(() => flag("ai.stories.captions", true));

  it("a region that can't be read: the template caption, no model call", async () => {
    reply = () => "What a day for U10 Boys!";
    prompts.length = 0;
    const d = await withUnknownRegion(() =>
      assistant.createStoryDraft(
        {
          idempotencyKey: idem(),
          trigger: "player_of_match",
          teamId: w.u10.id,
          athleteIds: w.u10.athletes.slice(0, 1),
        },
        { authData: w.coach },
      ),
    );
    expect(d).toMatchObject({ captionSource: "template", aiGenerated: false });
    expect(prompts).toHaveLength(0);
  });
});

describe("auto-publish", () => {
  it("a child-free score card waits while the academy setting is off", async () => {
    fake.reset();
    const id = await onStoryMatchEvent(msg("full_time_confirmed", null));
    const r = await row(id);
    expect(r).toMatchObject({
      triggerKind: "full_time",
      status: "needs_approval",
      frame: "victory",
    });
    expect(fake.calls).toHaveLength(0);
    // The setting on does not reach back: this draft still waits for a person.
    await autoPublish(true);
  });

  it("with the setting on, a child-free score card posts itself; anything with a child waits", async () => {
    fake.reset();
    const d = await assistant.createStoryDraft(
      { idempotencyKey: idem(), trigger: "tournament_win", teamId: w.u10.id, label: "Winter Cup" },
      { authData: w.coach },
    );
    expect(d.status).toBe("auto_posted");
    expect(d.communityStoryId).toMatch(/^cst_fake_/);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]!.approvedBy).toBeNull();
    const potm = await assistant.createStoryDraft(
      {
        idempotencyKey: idem(),
        trigger: "player_of_match",
        teamId: w.u10.id,
        athleteIds: [w.u10.athletes[0]!],
      },
      { authData: w.coach },
    );
    expect(potm.status).toBe("needs_approval");
    expect(fake.calls).toHaveLength(1);
    await autoPublish(false);
  });
});

describe("approval", () => {
  it("only the team's coach or a media admin decides; families see nothing", async () => {
    const open = (await list(w.coach)).drafts;
    expect(open.length).toBeGreaterThan(0);
    expect((await list(w.otherCoach)).drafts).toEqual([]);
    expect(await list(w.guardian)).toMatchObject({ drafts: [], canApprove: false });
    const target = open.find((d) => d.trigger === "goal")!;
    expect(await code(approve(w.otherCoach, target.id))).toBe("permission_denied");
    expect(await code(approve(w.guardian, target.id))).toBe("permission_denied");
    // An owner is a media admin (announcements.send over the team).
    expect((await list(w.owner)).drafts.map((d) => d.id)).toContain(target.id);
  });

  it("captions: the other team or a child without photo consent can't be named", async () => {
    const d = (await list(w.coach)).drafts.find(
      (x) => x.trigger === "goal" && x.consentCheck.leftOut,
    )!;
    const edit = (en: string) =>
      assistant.editStoryDraft(
        { idempotencyKey: idem(), id: d.id, captions: { en } },
        { authData: w.coach },
      );
    expect(await code(edit(`Beat ${opponent}!`))).toBe("invalid_argument");
    expect(await code(edit("Great goal, P1!"))).toBe("invalid_argument");
    // Any teammate without photo consent, tagged or not; and no health or safeguarding word.
    expect(await code(edit("Nice run by P2 too!"))).toBe("invalid_argument");
    expect(await code(edit("Great goal, back after his knee injury!"))).toBe("invalid_argument");
    const ok = await edit("Great goal, team!");
    expect(ok).toMatchObject({ captionSource: "edited", captions: { en: "Great goal, team!" } });
    const moved = await assistant.editStoryDraft(
      { idempotencyKey: idem(), id: d.id, audience: "academy", saveToHighlights: true },
      { authData: w.coach },
    );
    expect(moved).toMatchObject({ audience: "academy", saveToHighlights: true });
  });

  it("the coach approves: one typed call to community, the draft keeps its story id", async () => {
    fake.reset();
    const d = (await list(w.coach)).drafts.find((x) => x.trigger === "goal")!;
    const r = await approve(w.coach, d.id);
    expect(r.status).toBe("approved");
    expect(r.communityStoryId).toMatch(/^cst_fake_/);
    expect(fake.calls).toHaveLength(1);
    expect(fake.tenants).toEqual([w.tenantId]);
    const call = fake.calls[0]!;
    expect(createStoryDraftProblem(call)).toBeNull();
    expect(call).toMatchObject({
      version: 1,
      idempotencyKey: d.id,
      source: { service: "assistant", draftId: d.id, trigger: "goal" },
      expiresInHours: 24,
      approvedBy: w.coach.userID,
    });
    expect(["team", "academy"]).toContain(call.audience.kind);
    expect(call.card.frameBrand).toBe("academorix");
    expect(await code(approve(w.coach, d.id))).toBe("failed_precondition");
  });

  it("discard closes a draft; community not wired: approve can't complete", async () => {
    const [a, b] = (await list(w.coach)).drafts;
    const gone = await assistant.discardStoryDraft(
      { idempotencyKey: idem(), id: a!.id },
      { authData: w.coach },
    );
    expect(gone.status).toBe("discarded");
    wireCommunityStories(null);
    try {
      expect(await code(approve(w.owner, b!.id))).toBe("failed_precondition");
      expect((await row(b!.id)).status).toBe("needs_approval");
    } finally {
      wireCommunityStories(fake);
    }
  });
});

describe("notices", () => {
  it("a milestone story reaches the child's own guardian, named only with consent", async () => {
    const [p0] = w.u10.athletes;
    const id = await onStoryAward({
      version: 1,
      dedupeKey: "award-issued:m1",
      tenantId: w.tenantId,
      kind: "issued",
      awardId: newPublicId("award"),
      athleteId: p0!,
      templateName: "First goal",
      level: null,
      occurredAt: new Date().toISOString(),
      celebration: true,
      milestone: "first_goal",
      fixtureId,
      teamId: w.u10.id,
      scopePath: w.owner.grants[0]!.scopePath,
    });
    const r = await row(id);
    expect(r).toMatchObject({ triggerKind: "milestone", status: "needs_approval" });
    expect(r.card).toMatchObject({ label: "First goal", names: ["P0"], frame: "milestone" });
    await approve(w.coach, id!);
    const inbox = await notifications.notifications(
      { category: "progress" },
      { authData: w.guardian },
    );
    const notice = inbox.items.find((x) => x.kind === "story_posted");
    expect(notice?.title).toBe("A story for P0");
  });
});

describe("consent at posting", () => {
  // Template captions (they name the child), so the re-check has a caption to catch.
  beforeAll(() => flag("ai.stories.captions", false));
  const award = (key: string) =>
    onStoryAward({
      version: 1,
      dedupeKey: key,
      tenantId: w.tenantId,
      kind: "issued",
      awardId: newPublicId("award"),
      athleteId: w.u10.athletes[0]!,
      templateName: "Hat-trick",
      level: null,
      occurredAt: new Date().toISOString(),
      celebration: true,
      milestone: "first_goal",
      fixtureId,
      teamId: w.u10.id,
      scopePath: w.owner.grants[0]!.scopePath,
    });
  const photoConsent = (granted: boolean) =>
    safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.u10.athletes[0]!, kind: "photo", granted },
      { authData: w.guardian },
    );

  it("a child whose photo consent was withdrawn after the draft is never posted or named", async () => {
    const id = await award("award-issued:withdrawn");
    expect((await row(id)).taggedAthleteIds).toEqual([w.u10.athletes[0]]);
    await photoConsent(false);
    try {
      fake.reset();
      expect(await code(approve(w.coach, id!))).toBe("failed_precondition");
      expect(fake.calls).toHaveLength(0);
      const r = await row(id);
      expect(r.status).toBe("needs_approval");
      expect(r.taggedAthleteIds).toEqual([]);
      expect(r.card.names).toEqual([]);
      expect(r.consentCheck.leftOut).toContain(w.u10.athletes[0]);
      // The caption that named the child can't be kept: the edit refuses the name too.
      expect(
        await code(
          assistant.editStoryDraft(
            { idempotencyKey: idem(), id: id!, captions: { en: "Well done, P0!" } },
            { authData: w.coach },
          ),
        ),
      ).toBe("invalid_argument");
      // Every language counts: the Arabic and Russian template captions still name the child.
      await assistant.editStoryDraft(
        { idempotencyKey: idem(), id: id!, captions: { en: "A hat-trick for the team!" } },
        { authData: w.coach },
      );
      expect(await code(approve(w.coach, id!))).toBe("failed_precondition");
      expect(fake.calls).toHaveLength(0);
      await assistant.editStoryDraft(
        { idempotencyKey: idem(), id: id!, captions: { ar: "", ru: "" } },
        { authData: w.coach },
      );
      const posted = await approve(w.coach, id!);
      expect(posted.status).toBe("approved");
      expect(fake.calls).toHaveLength(1);
      expect(fake.calls[0]!.taggedAthleteIds).toEqual([]);
      expect(fake.calls[0]!.card.names).toEqual([]);
      expect(JSON.stringify(fake.calls[0]!.captions)).not.toContain("P0");
    } finally {
      await photoConsent(true);
    }
  });

  it("community refuses a child its own consent re-check says no to (the fake simulates it)", async () => {
    const id = await award("award-issued:community-check");
    fake.reset();
    fake.noPhotoConsent.add(w.u10.athletes[0]!);
    try {
      expect(await code(approve(w.coach, id!))).not.toBe("ok");
      expect((await row(id)).status).toBe("needs_approval");
    } finally {
      fake.noPhotoConsent.clear();
    }
  });
});

describe("isolation", () => {
  it("another academy sees none of these drafts; RLS fails closed without a tenant", async () => {
    const mine = (await list(w.coach)).drafts;
    expect(mine.length).toBeGreaterThan(0);
    const other = await world("stories-b");
    const intruder = authAs({
      tenantID: other.tenantId,
      userID: w.owner.userID,
      grants: [grant("owner", other.owner.grants[0]!.scopePath)],
    });
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        tenantId: other.tenantId,
        key: "stories.auto",
        value: true,
        reason: "test",
      },
      { authData: operator },
    );
    expect((await list(intruder)).drafts).toEqual([]);
    expect(await code(approve(intruder, mine[0]!.id))).toBe("not_found");
    const raw = await (
      await getOrm()
    ).em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>("SELECT count(*)::text AS n FROM assistant_story_drafts");
    expect(raw[0]!.n).toBe("0");
  });

  it("the retention sweep deletes drafts after 90 days", async () => {
    const day = 86_400_000;
    await assistant.purgeOldStoryDrafts({ at: new Date(Date.now() + 89 * day).toISOString() });
    expect((await rows()).length).toBeGreaterThan(0);
    await assistant.purgeOldStoryDrafts({ at: new Date(Date.now() + 91 * day).toISOString() });
    expect(await rows()).toHaveLength(0);
  });
});
