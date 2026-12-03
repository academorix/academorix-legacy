import { fromPublicId, withTenant, newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { community, people, safety } from "~encore/clients";

import { idem } from "#lib/testing";
import { ConsentRow } from "../../../../../../care/safety/src/database/entities/entities";
import { getOrm as safetyOrm } from "../../../../../../care/safety/src/database/orm";
import { AthleteFactRow, PostRow } from "../../../database/entities/entities";
import { onAthleteUpdated, onConsentChanged, reconcileConsents } from "../actions/lifecycle.action";
import { getOrm } from "../../../database/orm";

import { code } from "../../../../../../care/safety/src/__tests__/test-world";
import {
  communityWorld,
  feedIds,
  post,
  setFacts,
  type CommunityWorld,
} from "../../../__tests__/test-world";

/*
 * Photo consent from `people.athlete-updated` (one guardian refusing wins — people publishes the
 * effective answer): an athlete this service has never heard of has no consent, an archived
 * athlete has none, an out-of-order older message changes nothing, and a share is gated like the
 * original.
 */

let W: CommunityWorld;
const as = (authData: CommunityWorld["owner"]) => ({ authData });

/** A Consent Centre photo decision written straight into safety (as if its event was lost). */
async function grantInSafety(athleteId: string, granted: boolean) {
  await withTenant(await safetyOrm(), { tenantID: W.tenantId }, async (em) => {
    em.create(ConsentRow, {
      id: newPublicId("consentEntry") as never,
      tenantId: W.tenantId as never,
      athleteId: athleteId as never,
      kind: "photo",
      granted,
      byUser: W.guardian.userID as never,
      byName: "Sara Parent",
      at: new Date(),
      note: null,
    });
    await em.flush();
  });
}

beforeAll(async () => {
  W = await communityWorld("cmconsent");
});

describe("photo consent", () => {
  it("an athlete with no facts on file can't be tagged", async () => {
    const unknown = W.u10.athletes[3]!;
    expect(await code(post(W.headCoach, W.u10.path, { taggedAthleteIds: [unknown] }))).toBe(
      "not_found",
    );
  });

  it("an archived athlete has no consent", async () => {
    const id = W.u10.athletes[2]!;
    await setFacts(W, id, { photoConsent: true, status: "archived", firstName: "Kid2" });
    await expect(post(W.headCoach, W.u10.path, { taggedAthleteIds: [id] })).rejects.toThrow(
      /no photo consent/,
    );
  });

  it("withdrawal holds every post and share tagging the athlete, and tells no one else's names", async () => {
    const original = await post(W.owner, W.rootPath, { taggedAthleteIds: [W.adam], body: "News" });
    const share = await post(W.headCoach, W.u10.path, { sharedPostId: original.id, body: "" });
    const other = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.kid1] });
    const r = await setFacts(W, W.adam, { photoConsent: false });
    expect(r.held).toBe(2);
    const seen = await feedIds(W.otherGuardian);
    expect(seen).not.toContain(original.id);
    expect(seen).not.toContain(share.id);
    expect(seen).toContain(other.id);
    // A new share of the held original is refused.
    expect(await code(post(W.headCoach, W.u10.path, { sharedPostId: original.id, body: "" }))).toBe(
      "failed_precondition",
    );
    // The poster is told through the queue-independent path: the post is theirs, held, with the reason.
    const mine = await community.communityPost({ postId: original.id }, as(W.owner));
    expect(mine.holdReason).toBe("consent_withdrawn");
  });
});

/*
 * PR 874 review, finding 1: the Consent Centre is a source of truth too. A guardian switching
 * Photo or community video (ACA-3163: `community_video`) off in the Consent Centre (`safety.setConsent`) reaches the community through
 * the real `safety.consent-changed` event; the strictest answer wins.
 */
describe("the Consent Centre (safety.setConsent → safety.consent-changed)", () => {
  const stateOf = async (id: string) =>
    (
      await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        em.findOneOrFail(PostRow, { id: id as never }),
      )
    ).state;
  const setCentre = (
    g: CommunityWorld["owner"],
    athleteId: string,
    kind: string,
    granted: boolean,
  ) => safety.setConsent({ idempotencyKey: idem(), athleteId, kind, granted }, as(g));
  const clip = async (taggedAthleteIds: string[]) => {
    const up = await community.requestClipUpload({ idempotencyKey: idem() }, as(W.headCoach));
    return community.createPost(
      {
        idempotencyKey: idem(),
        scopePath: W.u10.path,
        body: "Clip",
        clipAssetRef: up.assetRef,
        taggedAthleteIds,
      },
      as(W.headCoach),
    );
  };

  it("Photo off holds every post tagging the child, and tagging is refused until it is back on", async () => {
    await setFacts(W, W.adam, { photoConsent: true });
    const p = await post(W.headCoach, W.u10.path, {
      taggedAthleteIds: [W.adam],
      body: "Photo day",
    });
    await setCentre(W.guardian, W.adam, "photo", false);
    await vi.waitFor(async () => expect(await stateOf(p.id)).toBe("held"), { timeout: 8000 });
    await expect(post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.adam] })).rejects.toThrow(
      /no photo consent/,
    );
    await setCentre(W.guardian, W.adam, "photo", true);
    await vi.waitFor(
      async () =>
        expect((await post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.adam] })).state).toBe(
          "published",
        ),
      { timeout: 8000 },
    );
    // A held post is not republished by itself: its author edits it or a moderator decides.
    expect(await stateOf(p.id)).toBe("held");
  });

  it("community video off holds clips tagging the child but not photo posts, and blocks new clips", async () => {
    const photo = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.kid1], body: "Team" });
    const video = await clip([W.kid1]);
    expect(video.state).toBe("published");
    const before = (await community.livePreflight({ scopePath: W.u10.path }, as(W.headCoach)))
      .athletesWithoutConsent;
    // ACA-3163: the coaching video "no" does not reach community clips or live.
    await setCentre(W.otherGuardian, W.kid1, "video", false);
    expect(await stateOf(video.id)).toBe("published");
    await setCentre(W.otherGuardian, W.kid1, "video", true);
    await setCentre(W.otherGuardian, W.kid1, "community_video", false);
    await vi.waitFor(async () => expect(await stateOf(video.id)).toBe("held"), { timeout: 8000 });
    expect(await stateOf(photo.id)).toBe("published");
    await expect(clip([W.kid1])).rejects.toThrow(/no video consent/);
    // Live is video: the go-live count now includes the child.
    const after = (await community.livePreflight({ scopePath: W.u10.path }, as(W.headCoach)))
      .athletesWithoutConsent;
    expect(after).toBe(before + 1);
    await setCentre(W.otherGuardian, W.kid1, "community_video", true);
  });
});

/*
 * PR 874 re-review, finding A: a lost or late `consent-changed` can't leave a withdrawn child's
 * posts up.
 */
describe("a lost or out-of-order Consent Centre event", () => {
  const stateOf = async (id: string) =>
    (
      await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        em.findOneOrFail(PostRow, { id: id as never }),
      )
    ).state;

  it("the periodic re-read holds the posts when the event never arrived", async () => {
    const child = W.u10.athletes[3]!;
    await setFacts(W, child, { photoConsent: true, firstName: "Kid3" });
    const p = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [child], body: "Kid3" });
    // The decision is saved in safety, but its event never reaches the community.
    await grantInSafety(child, false);
    expect(await stateOf(p.id)).toBe("published");
    const r = await reconcileConsents(W.tenantId);
    expect(r.held).toBeGreaterThanOrEqual(1);
    expect(await stateOf(p.id)).toBe("held");
    // A second run finds nothing left to do.
    expect((await reconcileConsents(W.tenantId)).applied).toBe(0);
  });

  it("an older yes arriving after a newer no changes nothing", async () => {
    const child = W.u10.athletes[5]!;
    await setFacts(W, child, { photoConsent: true, firstName: "Kid5b" });
    const p = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [child], body: "Kid5b" });
    const now = Date.now();
    const msg = (granted: boolean, at: number) => ({
      version: 1 as const,
      dedupeKey: `t:${child}:${at}`,
      tenantId: W.tenantId,
      athleteId: child,
      kind: "photo",
      granted,
      occurredAt: new Date(at).toISOString(),
    });
    await onConsentChanged(msg(false, now));
    expect(await stateOf(p.id)).toBe("held");
    await onConsentChanged(msg(true, now - 60_000));
    await expect(post(W.headCoach, W.u10.path, { taggedAthleteIds: [child] })).rejects.toThrow(
      /no photo consent/,
    );
  });
});

/*
 * Gate item N8: people's photo consent reaches the community through `people.athlete-updated`;
 * a lost message must not leave a withdrawn child's posts up. The 15-minute job re-reads
 * `people.athleteFacts` and applies what differs, holding posts as the event would have.
 */
describe("a lost people.athlete-updated", () => {
  const stateOf = async (id: string) =>
    withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(PostRow, { id: id as never }),
    );
  const wire = (athleteId: string, photoConsent: boolean, status = "active") => ({
    athleteId,
    scopePath: W.branch.path,
    firstName: "Kid8",
    lastName: "Haddad",
    dateOfBirth: `${new Date().getUTCFullYear() - 9}-01-15`,
    photoConsent,
    selfUserId: null,
    status,
    updatedAt: new Date(Date.now() - 86_400_000).toISOString(),
    factsSeq: 1,
    teamPaths: [W.u10.path],
    enrolments: [{ id: "enr_test", path: W.u10.path }],
  });

  it("the periodic re-read applies a photo-consent withdrawal whose event never arrived", async () => {
    const child = newPublicId("athlete");
    await setFacts(W, child, { photoConsent: true, firstName: "Kid8" });
    const p = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [child], body: "Kid8" });
    // A guardian withdrew photo consent in people; its event never reached the community.
    const read = vi
      .spyOn(people, "athleteFacts")
      .mockResolvedValue({ athletes: [wire(child, false)] });
    try {
      expect((await stateOf(p.id)).state).toBe("published");
      const r = await reconcileConsents(W.tenantId);
      expect(read).toHaveBeenCalled();
      expect(r.held).toBeGreaterThanOrEqual(1);
      const held = await stateOf(p.id);
      expect(held.state).toBe("held");
      expect(held.holdReason).toBe("consent_withdrawn");
      await expect(post(W.headCoach, W.u10.path, { taggedAthleteIds: [child] })).rejects.toThrow(
        /no photo consent/,
      );
      // A second run finds nothing left to do.
      expect((await reconcileConsents(W.tenantId)).applied).toBe(0);
    } finally {
      read.mockRestore();
    }
  });

  it("an athlete people no longer lists, or one whose facts already match, is left alone", async () => {
    const child = newPublicId("athlete");
    await setFacts(W, child, { photoConsent: true, firstName: "Kid9" });
    const p = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [child], body: "Kid9" });
    const read = vi.spyOn(people, "athleteFacts").mockResolvedValue({ athletes: [] });
    try {
      expect((await reconcileConsents(W.tenantId)).applied).toBe(0);
      read.mockResolvedValue({ athletes: [wire(child, true)] });
      expect((await reconcileConsents(W.tenantId)).applied).toBe(0);
      expect((await stateOf(p.id)).state).toBe("published");
    } finally {
      read.mockRestore();
    }
  });
});

/*
 * PR 874 re-review, finding B (decisions.md CD-20): a clip or a live stream needs an explicit
 * Video "yes" in the Consent Centre. No decision counts as no; photos keep their rule.
 */
describe("video needs an explicit yes", () => {
  it("with no Video decision a child can be in a photo but not tagged in a clip", async () => {
    const child = newPublicId("athlete");
    await setFacts(W, child, { photoConsent: true, videoConsent: null, firstName: "Kid6" });
    const t = await community.communityTaggable({ scopePath: W.u10.path }, as(W.headCoach));
    expect(t.athletes.find((x) => x.athleteId === child)).toMatchObject({
      photoConsent: true,
      videoConsent: false,
    });
    expect(
      (await post(W.headCoach, W.u10.path, { taggedAthleteIds: [child], body: "Photo" })).state,
    ).toBe("published");
    const up = await community.requestClipUpload({ idempotencyKey: idem() }, as(W.headCoach));
    await expect(
      community.createPost(
        {
          idempotencyKey: idem(),
          scopePath: W.u10.path,
          body: "Clip",
          clipAssetRef: up.assetRef,
          taggedAthleteIds: [child],
        },
        as(W.headCoach),
      ),
    ).rejects.toThrow(/no video consent/);
  });

  it("with no Video decision the child counts for the go-live camera confirmation", async () => {
    const before = (await community.livePreflight({ scopePath: W.u10.path }, as(W.headCoach)))
      .athletesWithoutConsent;
    const child = newPublicId("athlete");
    await setFacts(W, child, { photoConsent: true, videoConsent: null, firstName: "Kid7" });
    const after = (await community.livePreflight({ scopePath: W.u10.path }, as(W.headCoach)))
      .athletesWithoutConsent;
    expect(after).toBe(before + 1);
    // An explicit yes takes them off the list.
    await setFacts(W, child, { photoConsent: true, videoConsent: true, firstName: "Kid7" });
    expect(
      (await community.livePreflight({ scopePath: W.u10.path }, as(W.headCoach)))
        .athletesWithoutConsent,
    ).toBe(before);
  });
});

/*
 * Order of `people.athlete-updated` is the event's `sourceSeq`, never the clock: a child's photo
 * consent withdrawal can't be undone by an older grant arriving late, and an older withdrawal
 * can't hold posts the newest state allows.
 */
describe("athlete snapshots are ordered by sourceSeq", () => {
  const msgFor = (
    athleteId: string,
    photoConsent: boolean,
    seq: number | undefined,
    ageMs = 0,
  ) => ({
    version: 1 as const,
    dedupeKey: `athlete.updated:${athleteId}:${seq ?? "legacy"}:${Math.random()}`,
    tenantId: W.tenantId,
    athleteId,
    scopePath: W.branch.path,
    firstName: "Kid",
    lastName: "Haddad",
    dateOfBirth: `${new Date().getUTCFullYear() - 9}-01-15`,
    gender: "male",
    photoConsent,
    selfUserId: null,
    status: "active",
    // Deliberately unrelated to the order: the clock must not decide.
    occurredAt: new Date(Date.now() - ageMs).toISOString(),
    ...(seq === undefined ? {} : { sourceSeq: seq }),
  });
  const factOf = async (id: string) =>
    withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(AthleteFactRow, { athleteId: id as never }),
    );
  const stateOf = async (id: string) =>
    (
      await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        em.findOneOrFail(PostRow, { id: id as never }),
      )
    ).state;

  it("a withdrawal, then an older or equal grant: consent stays off, a newer grant turns it on", async () => {
    const child = newPublicId("athlete");
    await setFacts(W, child, { photoConsent: true, firstName: "KidS1" });
    const p = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [child], body: "KidS1" });
    expect((await onAthleteUpdated(msgFor(child, false, 5))).held).toBe(1);
    expect(await stateOf(p.id)).toBe("held");
    expect((await factOf(child)).sourceSeq).toBe(5);
    // The older grant (seq 4) and an equal one (a redelivery, seq 5) arrive late, with a newer clock.
    await onAthleteUpdated(msgFor(child, true, 4, -60_000));
    expect((await factOf(child)).photoConsent).toBe(false);
    await onAthleteUpdated(msgFor(child, true, 5, -60_000));
    expect((await factOf(child)).photoConsent).toBe(false);
    await expect(post(W.headCoach, W.u10.path, { taggedAthleteIds: [child] })).rejects.toThrow(
      /no photo consent/,
    );
    // An unversioned (legacy) grant never overrides the versioned state either.
    await onAthleteUpdated(msgFor(child, true, undefined, -120_000));
    expect((await factOf(child)).photoConsent).toBe(false);
    // A genuinely newer grant applies (the held post stays held).
    await onAthleteUpdated(msgFor(child, true, 6));
    const f = await factOf(child);
    expect(f.photoConsent).toBe(true);
    expect(f.sourceSeq).toBe(6);
    expect(await stateOf(p.id)).toBe("held");
  });

  it("a legacy row (no seq) holding a newer withdrawal by clock: a late versioned older grant stays withdrawn", async () => {
    const child = newPublicId("athlete");
    await setFacts(W, child, { photoConsent: true, firstName: "KidS3" });
    // An older people instance's withdrawal: unversioned, stamped now.
    await onAthleteUpdated(msgFor(child, false, undefined));
    expect(await factOf(child)).toMatchObject({ photoConsent: false, sourceSeq: null });
    // A versioned grant that is older by the clock arrives late.
    await onAthleteUpdated(msgFor(child, true, 3, 60_000));
    expect(await factOf(child)).toMatchObject({ photoConsent: false, sourceSeq: null });
    // A versioned withdrawal always applies, and stores its seq.
    await onAthleteUpdated(msgFor(child, false, 4, 60_000));
    expect(await factOf(child)).toMatchObject({ photoConsent: false, sourceSeq: 4 });
  });

  it("a grant, then an older withdrawal: consent stays on and nothing is held", async () => {
    const child = newPublicId("athlete");
    await setFacts(W, child, { photoConsent: true, firstName: "KidS2" });
    const p = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [child], body: "KidS2" });
    await onAthleteUpdated(msgFor(child, true, 10));
    // The older withdrawal (seq 9) arrives late: it was undone by the newer grant.
    const r = await onAthleteUpdated(msgFor(child, false, 9, 60_000));
    expect(r.held).toBe(0);
    expect((await factOf(child)).photoConsent).toBe(true);
    expect(await stateOf(p.id)).toBe("published");
    // An equal-seq redelivery of the grant changes nothing; an equal one saying no still lands.
    await onAthleteUpdated(msgFor(child, true, 10));
    expect((await factOf(child)).photoConsent).toBe(true);
    expect((await onAthleteUpdated(msgFor(child, false, 10))).held).toBe(1);
    expect((await factOf(child)).photoConsent).toBe(false);
    expect(await stateOf(p.id)).toBe("held");
  });
});

/*
 * The copies made from people's read (first-use backfill, the 15-minute re-read) carry people's
 * `factsSeq` and are ordered like an event.
 */
describe("copies from people.athleteFacts are ordered by factsSeq", () => {
  const wireSeq = (athleteId: string, photoConsent: boolean, factsSeq: number) => ({
    athleteId,
    scopePath: W.branch.path,
    firstName: "KidR",
    lastName: "Haddad",
    dateOfBirth: `${new Date().getUTCFullYear() - 9}-01-15`,
    photoConsent,
    selfUserId: null,
    status: "active",
    updatedAt: new Date(Date.now() - 86_400_000).toISOString(),
    factsSeq,
    teamPaths: [W.u10.path],
    enrolments: [{ id: "enr_test", path: W.u10.path }],
  });
  const evt = (athleteId: string, photoConsent: boolean, sourceSeq: number) => ({
    version: 1 as const,
    dedupeKey: `athlete.updated:${athleteId}:${sourceSeq}:${Math.random()}`,
    tenantId: W.tenantId,
    athleteId,
    scopePath: W.branch.path,
    firstName: "KidR",
    lastName: "Haddad",
    dateOfBirth: `${new Date().getUTCFullYear() - 9}-01-15`,
    gender: "male",
    photoConsent,
    selfUserId: null,
    status: "active",
    occurredAt: new Date().toISOString(),
    sourceSeq,
  });
  const factOf = async (id: string) =>
    withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(AthleteFactRow, { athleteId: id as never }),
    );
  const stateOf = async (id: string) =>
    (
      await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        em.findOneOrFail(PostRow, { id: id as never }),
      )
    ).state;

  it("a withdrawal while no row is on file, then the backfill, then a late older grant: stays withdrawn", async () => {
    const child = newPublicId("athlete");
    // The first request after a switch-on copies people's athletes again.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute("UPDATE known_tenants SET facts_synced_at = NULL WHERE tenant_id = ?", [
        fromPublicId("tenant", W.tenantId),
      ]),
    );
    const read = vi
      .spyOn(people, "athleteFacts")
      .mockResolvedValue({ athletes: [wireSeq(child, false, 5)] });
    try {
      await community.communityTaggable({ scopePath: W.u10.path }, as(W.headCoach));
      expect(read).toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
    expect(await factOf(child)).toMatchObject({ photoConsent: false, sourceSeq: 5 });
    // A grant older than what the copy was read at arrives late.
    await onAthleteUpdated(evt(child, true, 4));
    expect(await factOf(child)).toMatchObject({ photoConsent: false, sourceSeq: 5 });
    await onAthleteUpdated(evt(child, true, 5));
    expect((await factOf(child)).photoConsent).toBe(false);
    // A genuinely newer grant applies.
    await onAthleteUpdated(evt(child, true, 6));
    expect(await factOf(child)).toMatchObject({ photoConsent: true, sourceSeq: 6 });
  });

  it("the re-read repairs a missed grant, and on an equal state does nothing", async () => {
    const child = newPublicId("athlete");
    await setFacts(W, child, { photoConsent: true, firstName: "KidR2" });
    await onAthleteUpdated(evt(child, false, 5));
    const read = vi.spyOn(people, "athleteFacts");
    try {
      // The grant at seq 6 never arrived as an event: the read carries it.
      read.mockResolvedValue({ athletes: [wireSeq(child, true, 6)] });
      expect((await reconcileConsents(W.tenantId)).applied).toBeGreaterThanOrEqual(1);
      expect(await factOf(child)).toMatchObject({ photoConsent: true, sourceSeq: 6 });
      // The same read again, and an older one: nothing.
      expect((await reconcileConsents(W.tenantId)).applied).toBe(0);
      read.mockResolvedValue({ athletes: [wireSeq(child, false, 5)] });
      expect((await reconcileConsents(W.tenantId)).applied).toBe(0);
      expect((await factOf(child)).photoConsent).toBe(true);
    } finally {
      read.mockRestore();
    }
  });

  it("a withdrawal's side effects run once: the equal read after it holds nothing again", async () => {
    const child = newPublicId("athlete");
    await setFacts(W, child, { photoConsent: true, firstName: "KidR3" });
    const p = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [child], body: "KidR3" });
    const read = vi
      .spyOn(people, "athleteFacts")
      .mockResolvedValue({ athletes: [wireSeq(child, false, 9)] });
    try {
      const first = await reconcileConsents(W.tenantId);
      expect(first.held).toBeGreaterThanOrEqual(1);
      expect(await stateOf(p.id)).toBe("held");
      const second = await reconcileConsents(W.tenantId);
      expect(second).toMatchObject({ applied: 0, held: 0 });
    } finally {
      read.mockRestore();
    }
  });
});

/*
 * ACA-2584 (D-A): community keeps the Consent Centre's RESOLVED answer (a guardian's own no stands
 * over a second guardian's later yes, R3), ordered by (`decisionsThrough`, `resolvedAt`) as people's
 * mirror is, never by the standing decision's own time: a yes kept from a stale read of the newest
 * raw row can't outlast the no that stands.
 */
describe("the Consent Centre's resolved answer (ACA-2584 D-A)", () => {
  it("guardian B's yes after guardian A's no keeps video and marketing off; a stale yes can't stay", async () => {
    const child = newPublicId("athlete");
    await safety.syncAthlete(
      {
        athleteId: child,
        scopePath: W.u10.path,
        firstName: "Kid10",
        lastName: "Twoguardians",
        dateOfBirth: `${new Date().getUTCFullYear() - 9}-01-15`,
        athleteUserId: null,
        guardians: [
          { userId: W.guardian.userID, name: "Sara Parent", isPrimary: true },
          { userId: W.otherGuardian.userID, name: "Khalid Parent", isPrimary: false },
        ],
        teams: [{ teamId: W.u10.id, teamName: "U10 Boys", teamPath: W.u10.path }],
      },
      as(W.owner),
    );
    await setFacts(W, child, { photoConsent: true, firstName: "Kid10" });
    const decide = (by: CommunityWorld["owner"], kind: string, granted: boolean) =>
      safety.setConsent({ idempotencyKey: idem(), athleteId: child, kind, granted }, as(by));
    const stale: { kind: string; at: string }[] = [];
    for (const kind of ["community_video", "marketing"]) {
      await decide(W.guardian, kind, false);
      const v = await decide(W.otherGuardian, kind, true);
      // ACA-3163: the second guardian's yes is read from the resolved answer, not the history. The
      // history lists only the kinds the academy shows, and community video is shown only where
      // `community.video.available` is on (off here, as everywhere until Cloudflare is confirmed);
      // the yes is still recorded and resolved the same way. `decisionsThrough` is the newest
      // decision on record (that yes, newer than the standing no), so the stale yes delivered below
      // is still the newest raw row at its own time and the rule under test is unchanged: the first
      // guardian's no stands and no stale yes can stay.
      const cur = v.current[kind as "community_video" | "marketing"];
      expect(cur.granted).toBe(false);
      if (!cur.at || !cur.decisionsThrough || !(cur.decisionsThrough > cur.at))
        throw new Error(`no ${kind} yes from the second guardian after the first one's no`);
      stale.push({ kind, at: cur.decisionsThrough });
    }
    // The old reading: the newest raw row (the second guardian's yes) at its own time.
    const deliverStale = async () => {
      for (const s of stale)
        await onConsentChanged({
          version: 1,
          dedupeKey: `stale:${child}:${s.kind}:${Math.random()}`,
          tenantId: W.tenantId,
          athleteId: child,
          kind: s.kind,
          granted: true,
          occurredAt: s.at,
        });
    };
    const facts = async () => {
      const rows = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        em.find(AthleteFactRow, {}),
      );
      const f = rows.find((r) => r.athleteId === child);
      if (!f) throw new Error("no facts for the child");
      return f;
    };
    await deliverStale();
    // safety answers the standing no; the 15-minute re-read applies it over the stale yes.
    const { decisions } = await safety.mediaConsents(as(W.owner));
    expect(
      decisions
        .filter((d) => d.athleteId === child && d.kind !== "photo")
        .map((d) => [d.kind, d.granted])
        .sort(),
    ).toEqual([
      ["community_video", false],
      ["marketing", false],
    ]);
    await reconcileConsents(W.tenantId);
    let f = await facts();
    expect([f.ccCommunityVideo, f.ccMarketing]).toEqual([false, false]);
    for (const s of stale) {
      const kept = s.kind === "community_video" ? f.ccCommunityVideoAt : f.ccMarketingAt;
      expect(kept?.getTime()).toBeGreaterThanOrEqual(Date.parse(s.at));
    }
    // A late redelivery of the stale yes changes nothing, nor does the next re-read.
    await deliverStale();
    f = await facts();
    expect([f.ccCommunityVideo, f.ccMarketing]).toEqual([false, false]);
    expect((await reconcileConsents(W.tenantId)).applied).toBe(0);
    // Not taggable in a clip (the Video answer is no).
    const t = await community.communityTaggable({ scopePath: W.u10.path }, as(W.headCoach));
    expect(t.athletes.find((x) => x.athleteId === child)).toMatchObject({ videoConsent: false });
  });
});
