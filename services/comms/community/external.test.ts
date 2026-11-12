import { withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { community, iam, settings } from "~encore/clients";

import { code } from "../../care/safety/test-world";
import type { AuthData } from "../../lib/auth-data";
import { idem } from "../../lib/testing";
import { auditRecorded } from "../../platform/audit/events";
import { ExternalPublicationRow, PostRow } from "./entities";
import { fakeExternal, resetExternalChannels } from "./external/registry";
import { onAccountErased, onConsentChanged } from "./lifecycle";
import * as notify from "./notify";
import { getOrm } from "./orm";
import { enforceRateLimitsInTests } from "./rate";
import { EXTERNAL_TOKEN_KEY } from "./settings-definitions";
import { communityWorld, post, setFacts, setSetting, type CommunityWorld } from "./test-world";

/*
 * Sharing a post to the academy's own public social channels (decisions.md CD-22), end to end
 * on Postgres with the fake publisher: off by default, owners and admins only, the consent gate
 * (photo + an explicit Marketing yes), text only, every send recorded, and a consent withdrawal
 * marking what already went out. Buffer is never reached.
 */

let W: CommunityWorld;
let B: CommunityWorld;
const as = (authData: AuthData) => ({ authData });
const TOKEN = "buffer-token-for-tests";
const INSTAGRAM = "chn_fake_instagram";
const FACEBOOK = "chn_fake_facebook";

const share = (who: AuthData, postId: string, channelIds: string[], mode?: string) =>
  community.publishPostExternal(
    { idempotencyKey: idem(), postId, channelIds, ...(mode ? { mode } : {}) },
    as(who),
  );
const check = (who: AuthData, postId: string) =>
  community.communityExternalCheck({ postId }, as(who));
const codes = async (who: AuthData, postId: string) =>
  (await check(who, postId)).reasons.map((r) => r.code);

const consent = (athleteId: string, kind: string, granted: boolean) =>
  onConsentChanged({
    version: 1,
    dedupeKey: `consent:${athleteId}:${kind}:${Math.random()}`,
    tenantId: W.tenantId,
    athleteId,
    kind,
    granted,
    occurredAt: new Date().toISOString(),
  });

const rowsOf = async (postId: string) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.find(ExternalPublicationRow, { postId: postId as never }),
  );

beforeAll(async () => {
  W = await communityWorld("cmexta");
  B = await communityWorld("cmextb");
});

afterEach(() => {
  fakeExternal.reset();
  vi.restoreAllMocks();
});

describe("off by default", () => {
  it("nobody is offered it, and a send is refused, until the academy switches it on", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "Great session" });
    expect((await community.communityHome(as(W.owner))).externalPublishing).toBe(false);
    const s = await community.communityExternalStatus(as(W.owner));
    expect(s).toMatchObject({ enabled: false, canPublish: true, connected: false, channels: [] });
    expect(await codes(W.owner, p.id)).toEqual(["off"]);
    expect(await code(share(W.owner, p.id, [INSTAGRAM]))).toBe("failed_precondition");
    expect(fakeExternal.sent).toEqual([]);
  });

  it("switched on but not connected: still refused", async () => {
    await setSetting(W, "community.externalPublishing", true);
    const p = await post(W.headCoach, W.u10.path, { body: "Great session" });
    expect(await codes(W.owner, p.id)).toEqual(["not_connected"]);
    await expect(share(W.owner, p.id, [INSTAGRAM])).rejects.toThrow(/Connect/);
    expect(fakeExternal.sent).toEqual([]);
  });
});

describe("connecting Buffer", () => {
  it("the token is write-only: stored, never returned", async () => {
    const saved = await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: EXTERNAL_TOKEN_KEY, value: TOKEN },
      as(W.owner),
    );
    expect(JSON.stringify(saved)).not.toContain(TOKEN);
    resetExternalChannels();
    const s = await community.communityExternalStatus(as(W.owner));
    expect(s).toMatchObject({ enabled: true, canPublish: true, connected: true, problem: null });
    expect(s.connectedAt).toBeTruthy();
    expect(s.channels.map((c) => c.id)).toEqual([INSTAGRAM, FACEBOOK, "chn_fake_locked"]);
    expect(JSON.stringify(s)).not.toContain(TOKEN);
    expect((await community.communityHome(as(W.owner))).externalPublishing).toBe(true);
    expect((await community.communityHome(as(W.admin))).externalPublishing).toBe(true);
  });

  it("a coach, a guardian and the safeguarding lead are never offered it", async () => {
    for (const who of [W.headCoach, W.coach, W.guardian, W.dsl, W.teen])
      expect((await community.communityHome(as(who))).externalPublishing).toBe(false);
  });

  it("a provider failure is a fixed sentence, never the provider's words", async () => {
    resetExternalChannels();
    fakeExternal.failNext = "unauthorized";
    const s = await community.communityExternalStatus(as(W.owner));
    expect(s.channels).toEqual([]);
    expect(s.problem).toMatch(/access token/);
    resetExternalChannels();
  });
});

describe("who may send", () => {
  it("only owners and admins: everyone else is refused", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "Great session" });
    for (const who of [W.headCoach, W.coach, W.guardian, W.dsl]) {
      expect(await code(share(who, p.id, [INSTAGRAM]))).toBe("permission_denied");
      expect(await code(check(who, p.id))).toBe("permission_denied");
      expect(await code(community.communityExternalPublications(as(who)))).toBe(
        "permission_denied",
      );
    }
    expect(fakeExternal.sent).toEqual([]);
  });

  it("another academy's owner can't see the post, the channels or what was sent", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "Ours" });
    await share(W.owner, p.id, [INSTAGRAM]);
    expect(await code(check(B.owner, p.id))).toBe("not_found");
    expect(await code(share(B.owner, p.id, [INSTAGRAM]))).toBe("not_found");
    expect((await community.communityExternalPublications(as(B.owner))).items).toEqual([]);
    expect((await community.communityExternalStatus(as(B.owner))).connected).toBe(false);
  });
});

describe("sending a post", () => {
  it("a staff member's text post goes out as a draft: the text and nothing else", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    const p = await post(W.headCoach, W.u10.path, { body: "Well played on Saturday" });
    expect(await check(W.owner, p.id)).toMatchObject({
      allowed: true,
      reasons: [],
      mediaOmitted: false,
      publications: [],
    });
    const r = await share(W.owner, p.id, [INSTAGRAM]);
    expect(r.publications).toHaveLength(1);
    expect(r.publications[0]).toMatchObject({
      postId: p.id,
      provider: "fake",
      channelId: INSTAGRAM,
      channelService: "instagram",
      mode: "draft",
      state: "sent",
      mediaOmitted: false,
      withdrawnAt: null,
    });
    expect(fakeExternal.sent).toEqual([
      { channelId: INSTAGRAM, text: "Well played on Saturday", mode: "draft" },
    ]);
    // Audit: ids, counts and enums only.
    const mine = audit.mock.calls
      .map(([m]) => m)
      .filter((m) => m.action === "community_post.shared_external");
    expect(mine).toHaveLength(1);
    expect(JSON.stringify(mine)).not.toContain("Well played");
    expect(JSON.stringify(mine)).not.toContain(TOKEN);
    expect(mine[0]!.target).toMatchObject({ type: "community_post", id: p.id, label: null });
    // Listed for the admin too; the same channel is refused a second time.
    const list = await community.communityExternalPublications(as(W.admin));
    expect(list.items.some((i) => i.postId === p.id && i.channelId === INSTAGRAM)).toBe(true);
    expect(JSON.stringify(list)).not.toContain("Well played");
    expect(await code(share(W.admin, p.id, [INSTAGRAM]))).toBe("already_exists");
    // Another channel, into its queue.
    const q = await share(W.admin, p.id, [FACEBOOK], "queue");
    expect(q.publications[0]).toMatchObject({ channelId: FACEBOOK, mode: "queue", state: "sent" });
    expect((await check(W.owner, p.id)).publications).toHaveLength(2);
  });

  it("a retry with the same key sends once", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "Once only" });
    const req = { idempotencyKey: idem(), postId: p.id, channelIds: [INSTAGRAM] };
    await community.publishPostExternal(req, as(W.owner));
    await community.publishPostExternal(req, as(W.owner));
    expect(fakeExternal.sent).toHaveLength(1);
    expect(await rowsOf(p.id)).toHaveLength(1);
  });

  it("a channel the account doesn't have, a locked one, or a bad request is refused", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "Channels" });
    expect(await code(share(W.owner, p.id, ["chn_someone_else"]))).toBe("not_found");
    expect(await code(share(W.owner, p.id, ["chn_fake_locked"]))).toBe("failed_precondition");
    expect(await code(share(W.owner, p.id, []))).toBe("invalid_argument");
    expect(await code(share(W.owner, p.id, [INSTAGRAM], "now"))).toBe("invalid_argument");
    expect(fakeExternal.sent).toEqual([]);
    expect(await rowsOf(p.id)).toHaveLength(0);
  });

  it("a provider failure is recorded as failed, says why, and can be tried again", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "Try twice" });
    await check(W.owner, p.id); // the channel list is cached: the failure hits the send
    await community.communityExternalStatus(as(W.owner));
    fakeExternal.failNext = "rate_limited";
    expect(await code(share(W.owner, p.id, [INSTAGRAM]))).toBe("resource_exhausted");
    expect((await rowsOf(p.id)).map((r) => r.state)).toEqual(["failed"]);
    const again = await share(W.owner, p.id, [INSTAGRAM]);
    expect(again.publications[0]!.state).toBe("sent");
  });

  it("stories, shares, held and removed posts and posts under review never go out", async () => {
    const clip = (await community.requestClipUpload({ idempotencyKey: idem() }, as(W.headCoach)))
      .assetRef;
    const story = await post(W.headCoach, W.u10.path, {
      kind: "story",
      body: "Today",
      clipAssetRef: clip,
      noAthletesConfirmed: true,
    });
    expect(await codes(W.owner, story.id)).toEqual(["story"]);
    const original = await post(W.headCoach, W.u10.path, { body: "Original" });
    const shared = await post(W.headCoach, W.u10.path, { body: "Look", sharedPostId: original.id });
    expect(await codes(W.owner, shared.id)).toEqual(["shared"]);
    // Under review: a guardian's report.
    const reported = await post(W.headCoach, W.u10.path, { body: "Reported" });
    await community.reportContent(
      {
        idempotencyKey: idem(),
        targetType: "post",
        targetId: reported.id,
        reason: "other",
        note: "x",
      },
      as(W.guardian),
    );
    expect(await codes(W.owner, reported.id)).toContain("under_review");
    // Removed.
    const gone = await post(W.owner, W.rootPath, { body: "Removed" });
    await community.deletePost({ idempotencyKey: idem(), postId: gone.id }, as(W.owner));
    expect(await code(share(W.owner, gone.id, [INSTAGRAM]))).not.toBe("ok");
    for (const id of [story.id, shared.id, reported.id])
      expect(await code(share(W.owner, id, [INSTAGRAM]))).toBe("failed_precondition");
    expect(fakeExternal.sent).toEqual([]);
  });

  it("a guardian's post never goes out", async () => {
    await setSetting(W, "community.posting.guardians", true);
    const p = await post(W.guardian, W.u10.path, { body: "From a parent" });
    expect(await codes(W.owner, p.id)).toEqual(["author_not_staff"]);
    expect(await code(share(W.owner, p.id, [INSTAGRAM]))).toBe("failed_precondition");
    await setSetting(W, "community.posting.guardians", false);
  });
});

describe("the consent gate", () => {
  it("a tagged child needs an explicit Marketing yes; photo consent alone is not enough", async () => {
    const p = await post(W.headCoach, W.u10.path, {
      body: "Player of the week",
      taggedAthleteIds: [W.adam],
    });
    const c = await check(W.owner, p.id);
    expect(c.allowed).toBe(false);
    expect(c.reasons.map((r) => r.code)).toEqual(["consent_missing"]);
    // How many, never who.
    expect(c.reasons[0]!.message).toMatch(/^1 tagged athlete /);
    expect(c.reasons[0]!.message).not.toMatch(/Adam|Haddad|ath_/);
    await expect(share(W.owner, p.id, [INSTAGRAM])).rejects.toThrow(/1 tagged athlete/);
    expect(fakeExternal.sent).toEqual([]);

    await consent(W.adam, "marketing", true);
    expect(await codes(W.owner, p.id)).toEqual([]);
    // Two tagged: both must have said yes.
    const two = await post(W.headCoach, W.u10.path, {
      body: "Both of them",
      taggedAthleteIds: [W.adam, W.kid1],
    });
    expect((await check(W.owner, two.id)).reasons[0]!.message).toMatch(/^1 tagged athlete /);
    // A Marketing yes never stands in for photo consent.
    await setFacts(W, W.kid1, { photoConsent: false, firstName: "Kid1" });
    await consent(W.kid1, "marketing", true);
    // The post is held inside the academy at once, so it isn't there to share at all.
    expect(await code(check(W.owner, two.id))).toBe("not_found");
    expect(await code(share(W.owner, two.id, [INSTAGRAM]))).toBe("not_found");
    await setFacts(W, W.kid1, { photoConsent: true, firstName: "Kid1" });
    await consent(W.kid1, "marketing", false);
  });

  it("withdrawing Marketing marks what went out and tells owners and admins; the post stays inside", async () => {
    await consent(W.adam, "marketing", true);
    const p = await post(W.headCoach, W.u10.path, {
      body: "Captain today",
      taggedAthleteIds: [W.adam],
    });
    await share(W.owner, p.id, [INSTAGRAM]);
    vi.spyOn(iam, "permissionHolders").mockImplementation(async (req: { permission: string }) => ({
      holders:
        req.permission === "community.publish_external"
          ? [{ userId: W.owner.userID } as never, { userId: W.admin.userID } as never]
          : [],
    }));
    const sent = vi.spyOn(notify, "sendNotices");
    const audit = vi.spyOn(auditRecorded, "publish");

    await consent(W.adam, "marketing", false);

    const rows = await rowsOf(p.id);
    expect(rows.map((r) => [r.state, r.withdrawnKind])).toEqual([
      ["consent_withdrawn", "marketing"],
    ]);
    expect(rows[0]!.withdrawnAt).toBeTruthy();
    const told = sent.mock.calls
      .flatMap(([n]) => n)
      .filter((n) => n.kind === "external_consent_withdrawn");
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({
      recipientUserIds: [W.owner.userID, W.admin.userID],
      data: { postId: p.id },
    });
    const logged = audit.mock.calls
      .map(([m]) => m)
      .filter((m) => m.action === "community_post.external_consent_withdrawn");
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).not.toMatch(/Captain|Adam|Haddad/);
    // Marketing decides only what leaves: the post is still published inside the academy.
    const inside = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(PostRow, { id: p.id as never }),
    );
    expect(inside.state).toBe("published");
    // The console sees it marked; it can't be sent again while consent is missing.
    expect((await check(W.owner, p.id)).publications[0]!.state).toBe("consent_withdrawn");
    expect(await codes(W.owner, p.id)).toEqual(["consent_missing"]);
    // A redelivery marks nothing twice.
    sent.mockClear();
    await consent(W.adam, "marketing", false);
    expect(
      sent.mock.calls.flatMap(([n]) => n).filter((n) => n.kind === "external_consent_withdrawn"),
    ).toHaveLength(0);
  });

  it("withdrawing photo consent marks it too; a video withdrawal leaves a post with no clip", async () => {
    await consent(W.adam, "marketing", true);
    const p = await post(W.headCoach, W.u10.path, {
      body: "Top scorer",
      taggedAthleteIds: [W.adam],
    });
    await share(W.owner, p.id, [FACEBOOK]);
    await consent(W.adam, "video", false);
    expect((await rowsOf(p.id)).map((r) => r.state)).toEqual(["sent"]);
    await consent(W.adam, "photo", false);
    expect((await rowsOf(p.id)).map((r) => [r.state, r.withdrawnKind])).toEqual([
      ["consent_withdrawn", "photo"],
    ]);
    await consent(W.adam, "photo", true);
    await consent(W.adam, "video", true);
  });
});

describe("erasure and limits", () => {
  it("erasing the sender's account keeps the record and drops the name", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "Sent by the admin" });
    await share(W.admin, p.id, [INSTAGRAM]);
    await onAccountErased({ version: 1, userId: W.admin.userID });
    expect((await rowsOf(p.id)).map((r) => r.publishedByName)).toEqual(["Deleted user"]);
  });

  it("an eleventh send within the hour is refused", async () => {
    enforceRateLimitsInTests(true);
    try {
      const p = await post(W.headCoach, W.u10.path, { body: "Limits" });
      for (let i = 0; i < 10; i++)
        expect(await code(share(W.owner, p.id, ["chn_none"]))).toBe("not_found");
      expect(await code(share(W.owner, p.id, [INSTAGRAM]))).toBe("resource_exhausted");
    } finally {
      enforceRateLimitsInTests(false);
    }
  });
});
