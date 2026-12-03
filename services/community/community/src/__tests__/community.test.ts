import { COMMUNITY_RATE_LIMITS } from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { community, people, safety, tenancy } from "~encore/clients";

import { code } from "../../../../care/safety/src/__tests__/test-world";
import { authAs, grant, idem } from "#lib/testing";
import { PostRow } from "../database/entities/entities";
import { GuardianLinkRow } from "../../../../academorix/people/src/database/entities/entities";
import { getOrm as peopleOrm } from "../../../../academorix/people/src/database/orm";
import {
  onEnrollmentChanged,
  purgeTenant,
} from "../modules/data_lifecycle/actions/lifecycle.action";
import { getOrm } from "../database/orm";
import {
  communityPhoto,
  communityWorld,
  feedIds,
  post,
  setFacts,
  setSetting,
  type CommunityWorld,
} from "./test-world";
import { countWrite, enforceRateLimitsInTests } from "../modules/feed/services/rate.service";
import { fakeVideo } from "../modules/live/services/registry.service";

/*
 * The community rules end to end on Postgres: audiences, who may post, the under-18 hold, the
 * photo-consent gate, comments and one level of replies, reactions, blocks, reports, moderation,
 * oversight and story expiry. The rules themselves are unit-tested in @academorix/domain.
 */

let W: CommunityWorld;
const as = (authData: CommunityWorld["owner"]) => ({ authData });

beforeAll(async () => {
  W = await communityWorld("cmrules");
});

describe("audiences", () => {
  it("a team post reaches that team's staff and families, not another team's family", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "U10 only" });
    expect(p.state).toBe("published");
    expect(p.audience.kind).toBe("team");
    for (const who of [W.owner, W.coach, W.guardian, W.otherGuardian, W.teen])
      expect(await feedIds(who)).toContain(p.id);
    const academy = await post(W.owner, W.rootPath, { body: "Everyone" });
    expect(await feedIds(W.guardian)).toContain(academy.id);
  });

  it("a guardian's root-level role grant does not open other teams' posts", async () => {
    const p = await post(W.owner, W.u12.path, { body: "U12 only" });
    // Sara's child is in U10; her guardian grant sits on the academy root.
    expect(await feedIds(W.guardian)).not.toContain(p.id);
    expect(await code(community.communityPost({ postId: p.id }, as(W.guardian)))).toBe("not_found");
    expect(await feedIds(W.owner)).toContain(p.id);
  });

  it("the stored guardian role (parent_guardian, on the academy root) opens no other team", async () => {
    const p = await post(W.owner, W.u12.path, { body: "U12 only, again" });
    const stored = {
      ...W.guardian,
      grants: [grant("parent_guardian", W.rootPath)],
      grantedPaths: [W.rootPath],
    };
    expect(await feedIds(stored)).not.toContain(p.id);
    const home = await community.communityHome(as(stored));
    expect(home.actorKind).toBe("guardian");
  });

  it("a guardian link people holds as suspended is no access, whatever safety's copy says", async () => {
    // PR 874 review, finding 11: safety still lists Khalid as Kid1's guardian; people suspends it.
    const p = await post(W.headCoach, W.u10.path, {
      body: "Team only",
      taggedAthleteIds: [W.kid1],
    });
    const khalid = { ...W.otherGuardian, grants: [], grantedPaths: [] };
    expect(await feedIds(khalid)).toContain(p.id);
    const orm = await peopleOrm();
    const link = (status: string) =>
      withTenant(orm, { tenantID: W.tenantId }, async (em) => {
        await em.nativeDelete(GuardianLinkRow, {
          athleteId: W.kid1 as never,
          userId: W.otherGuardian.userID as never,
        });
        if (status !== "none")
          em.create(GuardianLinkRow, {
            tenantId: W.tenantId as never,
            athleteId: W.kid1 as never,
            userId: W.otherGuardian.userID as never,
            relationship: "father",
            isPrimary: true,
            order: 0,
            consents: {} as never,
            consentLog: [] as never,
            custodyNote: null,
            canPickUp: true,
            communication: {} as never,
            status,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        await em.flush();
      });
    await link("suspended");
    expect(await code(community.communityHome(as(khalid)))).toBe("permission_denied");
    await link("none");
    expect(await feedIds(khalid)).toContain(p.id);
  });

  it("an athlete with no role grant at all is still a member of their own team", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "For the squad" });
    const bare = { ...W.teen, grants: [], grantedPaths: [] };
    expect(await feedIds(bare)).toContain(p.id);
    const home = await community.communityHome(as(bare));
    expect(home).toMatchObject({ actorKind: "athlete", minor: true, canComment: false });
    const r = await community.setReaction(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, emoji: "👏" },
      as(bare),
    );
    expect(r.reactions[0]).toMatchObject({ emoji: "👏", mine: true });
    // Someone with no grant and no athlete or child in the academy is not a member.
    const stranger = authAs({ tenantID: W.tenantId, grants: [] });
    expect(await code(community.communityHome(as(stranger)))).toBe("permission_denied");
  });

  it("a coach can't post wider than their own teams", async () => {
    expect(await code(post(W.headCoach, W.rootPath))).toBe("permission_denied");
    expect(await code(post(W.coach, W.u12.path))).toBe("permission_denied");
    expect((await post(W.coach, W.u10.path)).state).toBe("published");
  });
});

describe("who may post", () => {
  it("guardians and athletes can't post by default", async () => {
    expect(await code(post(W.guardian, W.u10.path))).toBe("permission_denied");
    expect(await code(post(W.teen, W.u10.path))).toBe("permission_denied");
    const home = await community.communityHome(as(W.guardian));
    expect(home).toMatchObject({ actorKind: "guardian", postPaths: [], rulesAccepted: true });
  });

  it("with the academy's switch on, an under-18's post is held until a moderator approves", async () => {
    await setSetting(W, "community.posting.athletes", true);
    const held = await post(W.teen, W.u10.path, { body: "My goal today" });
    expect(held).toMatchObject({ state: "held", holdReason: "minor_author" });
    // Shown by first name and last initial; hidden from everyone but the author.
    expect(held.author.name).toBe("Kid5 F.");
    expect(await feedIds(W.guardian)).not.toContain(held.id);
    expect(await feedIds(W.teen)).toContain(held.id);
    const queue = await community.moderationQueue(as(W.owner));
    expect(queue.items.find((i) => i.targetId === held.id)).toMatchObject({
      state: "held",
      holdReason: "minor_author",
    });
    await community.decideModeration(
      { idempotencyKey: idem(), targetType: "post", targetId: held.id, action: "approve" },
      as(W.owner),
    );
    expect(await feedIds(W.guardian)).toContain(held.id);
    // A guardian still can't post: the two switches are separate. Athletes post to their team only.
    expect(await code(post(W.guardian, W.u10.path))).toBe("permission_denied");
    expect(await code(post(W.teen, W.rootPath))).toBe("permission_denied");
    await setSetting(W, "community.posting.athletes", false);
  });

  it("a guardian whose child is on no team posts nowhere, not to the whole branch (S7)", async () => {
    await setSetting(W, "community.posting.guardians", true);
    const realCare = safety.careContext;
    const care = vi.spyOn(safety, "careContext").mockImplementation((async (
      req: Parameters<typeof realCare>[0],
      opts?: Parameters<typeof realCare>[1],
    ) => {
      const r = await realCare(req, opts);
      return { ...r, athletes: r.athletes.map((x) => ({ ...x, teams: [] })) };
    }) as never);
    const teams = vi.spyOn(people, "familyTeamPaths").mockResolvedValue({ paths: [] });
    try {
      const home = await community.communityHome(as(W.guardian));
      expect(home.postPaths).toEqual([]);
      expect(await code(post(W.guardian, W.branch.path))).toBe("permission_denied");
    } finally {
      care.mockRestore();
      teams.mockRestore();
      await setSetting(W, "community.posting.guardians", false);
    }
    // On their child's team, with the switch on, the same guardian may post there.
    await setSetting(W, "community.posting.guardians", true);
    try {
      const paths = (await community.communityHome(as(W.guardian))).postPaths;
      expect(paths).toContain(W.u10.path);
      expect(paths).not.toContain(W.branch.path);
    } finally {
      await setSetting(W, "community.posting.guardians", false);
    }
  });

  it("nobody posts before accepting the rules", async () => {
    const fresh = authAs({ tenantID: W.tenantId, grants: [grant("admin", W.rootPath)] });
    await expect(post(fresh, W.rootPath)).rejects.toThrow(/Accept the community rules first/);
  });
});

describe("the photo-consent gate", () => {
  it("refuses a tagged athlete without consent and says how many, never who", async () => {
    await setFacts(W, W.kid1, { photoConsent: false, firstName: "Kid1" });
    const p = community.createPost(
      {
        idempotencyKey: idem(),
        scopePath: W.u10.path,
        body: "Match day",
        taggedAthleteIds: [W.adam, W.kid1],
      },
      as(W.headCoach),
    );
    await expect(p).rejects.toThrow(/1 tagged athlete has no photo consent/);
    await setFacts(W, W.kid1, { photoConsent: true, firstName: "Kid1" });
  });

  it("the composer is told each athlete's consent state by the server", async () => {
    const t = await community.communityTaggable({ scopePath: W.u10.path }, as(W.headCoach));
    expect(t.athletes.find((x) => x.athleteId === W.adam)?.photoConsent).toBe(true);
    // The U12 athlete isn't offered for a U10 audience.
    expect(t.athletes.map((x) => x.athleteId)).not.toContain(W.girl);
  });

  it("a team audience offers its enrolled athletes only; the branch offers everyone under it", async () => {
    // Every athlete sits on the branch in people; the team is an enrolment (PR 874 finding 6).
    const branch = await community.communityTaggable({ scopePath: W.branch.path }, as(W.owner));
    const ids = branch.athletes.map((x) => x.athleteId);
    expect(ids).toEqual(expect.arrayContaining([W.adam, W.girl]));
    // A U12 athlete can't be tagged in a U10 post, even by the head coach.
    expect(await code(post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.girl] }))).toBe(
      "not_found",
    );
    // Leaving the team takes the athlete off its list.
    const left = W.u10.athletes[4]!;
    await setFacts(W, left, { firstName: "Leaver" });
    const before = await community.communityTaggable({ scopePath: W.u10.path }, as(W.headCoach));
    expect(before.athletes.map((x) => x.athleteId)).toContain(left);
    await onEnrollmentChanged({
      version: 1,
      dedupeKey: `enrollment.ended:${left}`,
      tenantId: W.tenantId,
      scopePath: W.u10.path,
      kind: "ended",
      enrollmentId: "enr_test",
      athleteId: left,
      teamId: "tem_test",
      seasonId: "sea_test",
      sportKey: "football",
      on: "2026-11-11",
      endReason: null,
      transferId: null,
      occurredAt: new Date().toISOString(),
    });
    const after = await community.communityTaggable({ scopePath: W.u10.path }, as(W.headCoach));
    expect(after.athletes.map((x) => x.athleteId)).not.toContain(left);
  });

  it("enrolment messages out of order or repeated can't drift a team (finding F)", async () => {
    const kid = newPublicId("athlete");
    await setFacts(W, kid, { firstName: "Drift", scopePath: W.u12.path });
    const msg = (kind: "started" | "ended", enrollmentId: string) => ({
      version: 1 as const,
      dedupeKey: `enrollment.${kind}:${enrollmentId}:${Math.random()}`,
      tenantId: W.tenantId,
      scopePath: W.u10.path,
      kind,
      enrollmentId,
      athleteId: kid,
      teamId: "tem_test",
      seasonId: "sea_test",
      sportKey: "football",
      on: "2026-11-11",
      endReason: null,
      transferId: null,
      occurredAt: new Date().toISOString(),
    });
    const on = async () =>
      (await community.communityTaggable({ scopePath: W.u10.path }, as(W.headCoach))).athletes
        .map((x) => x.athleteId)
        .includes(kid);
    // "ended" arrives before its "started": the enrolment stays ended.
    await onEnrollmentChanged(msg("ended", "enr_one"));
    await onEnrollmentChanged(msg("started", "enr_one"));
    expect(await on()).toBe(false);
    // Two enrolments on the same team: one ending keeps the athlete on it.
    await onEnrollmentChanged(msg("started", "enr_two"));
    await onEnrollmentChanged(msg("started", "enr_three"));
    await onEnrollmentChanged(msg("ended", "enr_two"));
    expect(await on()).toBe(true);
    // A redelivered "started" for an ended enrolment changes nothing.
    await onEnrollmentChanged(msg("ended", "enr_three"));
    await onEnrollmentChanged(msg("started", "enr_three"));
    expect(await on()).toBe(false);
  });

  it("tagged names are shown to staff and to that child's guardian only", async () => {
    const p = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.adam, W.kid1] });
    expect(p.taggedAthletes).toHaveLength(2);
    const sara = await community.communityPost({ postId: p.id }, as(W.guardian));
    expect(sara.taggedAthletes.map((x) => x.id)).toEqual([W.adam]);
    const teen = await community.communityPost({ postId: p.id }, as(W.teen));
    expect(teen.taggedAthletes).toEqual([]);
  });

  it("withdrawing consent takes the post down and puts it back only after the author edits it", async () => {
    const p = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.adam] });
    const r = await setFacts(W, W.adam, { photoConsent: false });
    expect(r.held).toBeGreaterThanOrEqual(1);
    expect(await feedIds(W.guardian)).not.toContain(p.id);
    expect(await code(community.communityPost({ postId: p.id }, as(W.owner)))).toBe("not_found");
    const mine = await community.communityPost({ postId: p.id }, as(W.headCoach));
    expect(mine).toMatchObject({ state: "held", holdReason: "consent_withdrawn" });
    // A moderator can't approve it over the missing consent.
    expect(
      await code(
        community.decideModeration(
          { idempotencyKey: idem(), targetType: "post", targetId: p.id, action: "approve" },
          as(W.owner),
        ),
      ),
    ).toBe("failed_precondition");
    const edited = await community.updatePost(
      { idempotencyKey: idem(), postId: p.id, taggedAthleteIds: [] },
      as(W.headCoach),
    );
    expect(edited.state).toBe("published");
    await setFacts(W, W.adam, { photoConsent: true });
  });
});

describe("comments, replies, reactions", () => {
  it("one level of replies, visible to the audience; no reply to a reply", async () => {
    const p = await post(W.headCoach, W.u10.path);
    const c1 = await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, body: "Great game" },
      as(W.guardian),
    );
    const withReply = await community.addComment(
      {
        idempotencyKey: idem(),
        targetType: "post",
        targetId: p.id,
        body: "Thank you",
        parentCommentId: c1.id,
      },
      as(W.headCoach),
    );
    const reply = withReply.replies[0]!;
    expect(
      await code(
        community.addComment(
          {
            idempotencyKey: idem(),
            targetType: "post",
            targetId: p.id,
            body: "Again",
            parentCommentId: reply.id,
          },
          as(W.guardian),
        ),
      ),
    ).toBe("permission_denied");
    // The other guardian of the team reads the whole conversation: nothing is private.
    const seen = await community.communityComments(
      { targetType: "post", targetId: p.id },
      as(W.otherGuardian),
    );
    expect(seen.comments).toHaveLength(1);
    expect(seen.comments[0]!.replies.map((r) => r.body)).toEqual(["Thank you"]);
    expect((await community.communityPost({ postId: p.id }, as(W.owner))).commentCount).toBe(2);
  });

  it("an under-18 reacts but can't comment by default", async () => {
    const p = await post(W.headCoach, W.u10.path);
    expect(
      await code(
        community.addComment(
          { idempotencyKey: idem(), targetType: "post", targetId: p.id, body: "Yes!" },
          as(W.teen),
        ),
      ),
    ).toBe("permission_denied");
    const r = await community.setReaction(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, emoji: "🔥" },
      as(W.teen),
    );
    expect(r.reactions).toEqual([{ emoji: "🔥", count: 1, mine: true }]);
  });

  it("one reaction per member: a second replaces the first; text is refused", async () => {
    const p = await post(W.headCoach, W.u10.path);
    const react = (emoji: string | null) =>
      community.setReaction(
        { idempotencyKey: idem(), targetType: "post", targetId: p.id, emoji },
        as(W.guardian),
      );
    await react("👏");
    expect((await react("❤️")).reactions).toEqual([{ emoji: "❤️", count: 1, mine: true }]);
    expect((await react(null)).reactions).toEqual([]);
    expect(await code(react("nice"))).toBe("invalid_argument");
  });

  it("a flagged comment is held for a moderator", async () => {
    await setSetting(W, "community.blockedWords", "rubbishword");
    const p = await post(W.headCoach, W.u10.path);
    const c = await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, body: "You are rubbishword" },
      as(W.guardian),
    );
    expect(c).toMatchObject({ state: "held", holdReason: "filter" });
    const others = await community.communityComments(
      { targetType: "post", targetId: p.id },
      as(W.otherGuardian),
    );
    expect(others.comments).toEqual([]);
    await setSetting(W, "community.blockedWords", "");
  });
});

describe("report, block, moderate", () => {
  it("a report hides the item from the reporter at once; the threshold holds it for all", async () => {
    await setSetting(W, "community.reportThreshold", 2);
    const p = await post(W.coach, W.u10.path, { body: "Reported post" });
    const report = (who: CommunityWorld["owner"], reason = "inappropriate") =>
      community.reportContent(
        { idempotencyKey: idem(), targetType: "post", targetId: p.id, reason },
        as(who),
      );
    expect((await report(W.guardian)).held).toBe(false);
    expect(await feedIds(W.guardian)).not.toContain(p.id);
    expect(await feedIds(W.otherGuardian)).toContain(p.id);
    expect((await report(W.otherGuardian)).held).toBe(true);
    expect(await feedIds(W.teen)).not.toContain(p.id);
    const item = (await community.moderationQueue(as(W.owner))).items.find(
      (i) => i.targetId === p.id,
    );
    expect(item).toMatchObject({ state: "held", holdReason: "reports", reportCount: 2 });
    // The author can't report their own post, and a coach can't moderate.
    expect(await code(report(W.coach))).toBe("failed_precondition");
    expect(await code(community.moderationQueue(as(W.coach)))).toBe("permission_denied");
    await community.decideModeration(
      {
        idempotencyKey: idem(),
        targetType: "post",
        targetId: p.id,
        action: "remove",
        reason: "Against the rules",
      },
      as(W.owner),
    );
    expect(await code(community.communityPost({ postId: p.id }, as(W.coach)))).toBe("not_found");
    await setSetting(W, "community.reportThreshold", 3);
  });

  it("one child-safety report holds the item for everyone", async () => {
    const p = await post(W.coach, W.u10.path, { taggedAthleteIds: [W.adam] });
    const r = await community.reportContent(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, reason: "child_safety" },
      as(W.guardian),
    );
    expect(r.held).toBe(true);
    expect(await feedIds(W.otherGuardian)).not.toContain(p.id);
    const item = (await community.moderationQueue(as(W.owner))).items[0]!;
    expect(item).toMatchObject({ targetId: p.id, escalated: true, holdReason: "child_safety" });
  });

  it("a child-without-a-photo-yes report holds a picture at once for the moderators (ACA-3280)", async () => {
    const p = await post(W.coach, W.u10.path, {
      body: "Training photo",
      fileIds: [await communityPhoto(W.coach)],
      noAthletesConfirmed: true,
    });
    const report = (who: CommunityWorld["owner"]) =>
      community.reportContent(
        { idempotencyKey: idem(), targetType: "post", targetId: p.id, reason: "no_photo_consent" },
        as(who),
      );
    const first = await report(W.guardian);
    expect(first).toMatchObject({
      held: true,
      message: "Thank you. It has been taken down while the academy checks the photo consent.",
    });
    expect(await feedIds(W.otherGuardian)).not.toContain(p.id);
    const item = (await community.moderationQueue(as(W.owner))).items.find(
      (i) => i.targetId === p.id,
    );
    // The office's queue, not a safeguarding case.
    expect(item).toMatchObject({ state: "held", holdReason: "reports", escalated: false });
    // Already down: a second report says only what happens next, never "taken down" again.
    expect(await report(W.otherGuardian)).toMatchObject({
      held: false,
      message: "Thank you. The academy will check the photo consent.",
    });
  });

  it("a child-without-a-photo-yes report is refused where there is no picture (ACA-3280)", async () => {
    const text = await post(W.coach, W.u10.path, { body: "Words only" });
    const onText = community.reportContent(
      { idempotencyKey: idem(), targetType: "post", targetId: text.id, reason: "no_photo_consent" },
      as(W.guardian),
    );
    expect(await code(onText)).toBe("invalid_argument");
    const pic = await post(W.coach, W.u10.path, {
      body: "With a photo",
      fileIds: [await communityPhoto(W.coach)],
      noAthletesConfirmed: true,
    });
    const c = await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: pic.id, body: "Great day" },
      as(W.otherGuardian),
    );
    const onComment = community.reportContent(
      { idempotencyKey: idem(), targetType: "comment", targetId: c.id, reason: "no_photo_consent" },
      as(W.guardian),
    );
    expect(await code(onComment)).toBe("invalid_argument");
    // Nothing was hidden: both stay up for everyone else.
    expect(await feedIds(W.teen)).toContain(text.id);
    const comments = await community.communityComments(
      { targetType: "post", targetId: pic.id },
      as(W.teen),
    );
    expect(comments.comments.map((x) => x.id)).toContain(c.id);
  });

  it("a child-without-a-photo-yes report is refused on a share of a text post (ACA-3280)", async () => {
    const original = await post(W.coach, W.u10.path, { body: "Words only, no picture" });
    const share = await post(W.headCoach, W.u10.path, { sharedPostId: original.id, body: "" });
    expect(share.sharedPost).toMatchObject({ id: original.id, available: true, media: [] });
    const onShare = community.reportContent(
      {
        idempotencyKey: idem(),
        targetType: "post",
        targetId: share.id,
        reason: "no_photo_consent",
      },
      as(W.guardian),
    );
    expect(await code(onShare)).toBe("invalid_argument");
    // Nothing was hidden: the share stays up for everyone else.
    expect(await feedIds(W.otherGuardian)).toContain(share.id);
  });

  it("blocking hides a member's posts and stops their comments on yours", async () => {
    const p = await post(W.coach, W.u10.path, { body: "From the coach" });
    await community.setBlock(
      { idempotencyKey: idem(), userId: W.coach.userID, on: true },
      as(W.guardian),
    );
    expect(await feedIds(W.guardian)).not.toContain(p.id);
    expect(await feedIds(W.otherGuardian)).toContain(p.id);
    await community.setBlock(
      { idempotencyKey: idem(), userId: W.coach.userID, on: false },
      as(W.guardian),
    );
    expect(await feedIds(W.guardian)).toContain(p.id);
  });

  it("the DSL reads any post in any state; nobody else can", async () => {
    const p = await post(W.coach, W.u10.path, { body: "To be removed" });
    await community.deletePost({ idempotencyKey: idem(), postId: p.id }, as(W.coach));
    const seen = await community.communityOversightPost({ postId: p.id }, as(W.dsl));
    expect(seen.post).toMatchObject({ id: p.id, state: "removed" });
    expect(await code(community.communityOversight({}, as(W.owner)))).toBe("permission_denied");
    expect(await code(community.communityOversightPost({ postId: p.id }, as(W.admin)))).toBe(
      "permission_denied",
    );
  });

  it("nobody hard-deletes: the record stays until retention (the database guard)", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Kept as a record" });
    await community.deletePost({ idempotencyKey: idem(), postId: p.id }, as(W.coach));
    await expect(
      withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        em.nativeDelete(PostRow, { id: p.id as never }),
      ),
    ).rejects.toThrow(/kept until retain_until/);
  });
});

describe("sharing", () => {
  it("a share stays inside the original's audience and is never wider", async () => {
    const original = await post(W.owner, W.rootPath, { body: "Academy news" });
    const share = await post(W.headCoach, W.u10.path, { sharedPostId: original.id, body: "" });
    expect(share.sharedPost).toMatchObject({ id: original.id, available: true });
    const team = await post(W.headCoach, W.u10.path, { body: "Team only" });
    expect(await code(post(W.owner, W.rootPath, { sharedPostId: team.id, body: "" }))).toBe(
      "failed_precondition",
    );
  });
});

describe("stories", () => {
  it("a story is one photo or clip, shows for 24 hours, then its media and row are purged", async () => {
    expect(await code(post(W.headCoach, W.u10.path, { kind: "story", body: "" }))).toBe(
      "invalid_argument",
    );
    const up = await community.requestClipUpload({ idempotencyKey: idem() }, as(W.headCoach));
    const story = await community.createPost(
      {
        idempotencyKey: idem(),
        kind: "story",
        scopePath: W.u10.path,
        clipAssetRef: up.assetRef,
        noAthletesConfirmed: true,
      },
      as(W.headCoach),
    );
    expect(story.expiresAt).not.toBeNull();
    const rail = await community.communityStories(as(W.guardian));
    expect(rail.groups.flatMap((g) => g.stories).map((s) => s.id)).toContain(story.id);
    // Stories never show in the feed.
    expect(await feedIds(W.guardian)).not.toContain(story.id);
    await community.viewStory({ postId: story.id }, as(W.guardian));
    const mine = await community.communityStories(as(W.headCoach));
    expect(mine.groups.flatMap((g) => g.stories).find((s) => s.id === story.id)?.viewCount).toBe(1);

    // Move the story past its 24 hours.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      const row = await em.findOneOrFail(PostRow, { id: story.id as never });
      row.expiresAt = new Date(Date.now() - 60_000);
      await em.flush();
    });
    const after = await community.communityStories(as(W.guardian));
    expect(after.groups.flatMap((g) => g.stories).map((s) => s.id)).not.toContain(story.id);
    expect(await code(community.communityPost({ postId: story.id }, as(W.guardian)))).toBe(
      "not_found",
    );
    const purged = await purgeTenant(W.tenantId);
    expect(purged.stories).toBeGreaterThanOrEqual(1);
    expect(fakeVideo.wasDeleted(up.assetRef)).toBe(true);
    const left = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOne(PostRow, { id: story.id as never }),
    );
    expect(left).toBeNull();
  });
});

describe("rate limits", () => {
  it("an eleventh post within the hour is refused", async () => {
    enforceRateLimitsInTests(true);
    try {
      const fresh = authAs({ tenantID: W.tenantId, grants: [grant("admin", W.rootPath)] });
      await community.acceptRules({ idempotencyKey: idem(), version: 1 }, as(fresh));
      for (let i = 0; i < 10; i++) await post(fresh, W.rootPath, { body: `Post ${i}` });
      expect(await code(post(fresh, W.rootPath, { body: "One too many" }))).toBe(
        "resource_exhausted",
      );
    } finally {
      enforceRateLimitsInTests(false);
    }
  });

  it("a burst that straddles the top of the hour is still one burst (the flake that failed main and PR 986)", async () => {
    enforceRateLimitsInTests(true);
    try {
      const { max, windowMs } = COMMUNITY_RATE_LIMITS.post;
      const user = `usr_straddle_${idem()}`;
      // `max` posts just before a window boundary, the next one just after it: the test counter keeps counting.
      const edge = (Math.floor(Date.now() / windowMs) + 1) * windowMs;
      for (let i = 0; i < max; i++) await countWrite("post", W.tenantId, user, edge - 1000 + i);
      expect(await code(countWrite("post", W.tenantId, user, edge + 1000))).toBe(
        "resource_exhausted",
      );
    } finally {
      enforceRateLimitsInTests(false);
    }
  });

  it("edits are counted too: every edit keeps a version, so a burst is refused (S6)", async () => {
    const mine = await post(W.coach, W.u10.path, { body: "Edit me" });
    enforceRateLimitsInTests(true);
    try {
      const { max } = COMMUNITY_RATE_LIMITS.edit;
      for (let i = 0; i < max; i++)
        await community.updatePost(
          { idempotencyKey: idem(), postId: mine.id, body: `Edit ${i}` },
          as(W.coach),
        );
      expect(
        await code(
          community.updatePost(
            { idempotencyKey: idem(), postId: mine.id, body: "One too many" },
            as(W.coach),
          ),
        ),
      ).toBe("resource_exhausted");
    } finally {
      enforceRateLimitsInTests(false);
    }
  });
});

describe("sport key backfill (Z3)", () => {
  it("a team post made before the sport key existed gets its team's sport from the hourly job", async () => {
    // The post is made before the team has a sport on record.
    const p = await post(W.headCoach, W.u10.path, { body: "Old post" });
    await tenancy.saveTeam(
      {
        teamId: W.u10.id,
        name: "U10 Boys",
        sportKey: "football",
        ageGroup: "U10",
        level: "development",
        capacity: 18,
        status: "active",
        seasonId: null,
        ageRule: null,
        registrationWindow: null,
        plan: null,
        coaches: [],
      },
      { authData: W.owner },
    );
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      const row = await em.findOneOrFail(PostRow, { id: p.id as never });
      row.sportKey = null;
      await em.flush();
    });
    const r = await purgeTenant(W.tenantId);
    expect(r.sportKeys).toBeGreaterThanOrEqual(1);
    const after = await community.communityPost({ postId: p.id }, as(W.headCoach));
    expect(after.audience.sportKey).toBe("football");
  });
});

/*
 * Review 2026-11-12, S5: an idempotency key is replayed per member. A key another member used
 * (it would have to be disclosed: keys are random) neither returns their cached answer nor skips
 * this member's write; the same member's retry is still a replay.
 */
describe("idempotency keys are per member (S5)", () => {
  it("the same key from two members makes two writes; one member's retry makes none", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "One key, two members" });
    const key = idem();
    const react = (who: CommunityWorld["owner"], emoji: string) =>
      community.setReaction(
        { idempotencyKey: key, targetType: "post", targetId: p.id, emoji },
        as(who),
      );
    const first = await react(W.guardian, "👏");
    const second = await react(W.otherGuardian, "👏");
    // Not the first member's cached answer: this member's own reaction is counted and marked.
    expect(second.reactions).toEqual([{ emoji: "👏", count: 2, mine: true }]);
    expect(first.reactions).toEqual([{ emoji: "👏", count: 1, mine: true }]);
    // A retry by the first member is a replay: no second write.
    expect((await react(W.guardian, "🔥")).reactions).toEqual(first.reactions);
    const seen = await community.communityPost({ postId: p.id }, as(W.owner));
    expect(seen.reactions).toEqual([{ emoji: "👏", count: 2, mine: false }]);
  });
});
