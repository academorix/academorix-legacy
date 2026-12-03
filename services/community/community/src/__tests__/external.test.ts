import { randomUUID } from "node:crypto";

import { withTenant } from "@academorix/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { community, config, iam, notifications, people, safety, settings } from "~encore/clients";

import { code } from "../../../../care/safety/src/__tests__/test-world";
import { seedDslRota } from "../../../../care/safety/src/__tests__/dsl-rota-seed";
import type { AuthData } from "#lib/auth-data";
import { authAs, idem } from "#lib/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { ExternalPublicationRow, PostRow } from "../database/entities/entities";
import { reconcileExternal } from "../modules/external_publishing/services/external-records.service";
import {
  fakeExternal,
  resetExternalChannels,
} from "../modules/external_publishing/services/registry.service";
import {
  onAccountErased,
  onAthleteUpdated,
  onConsentChanged,
  reconcileConsents,
} from "../modules/data_lifecycle/actions/lifecycle.action";
import * as notify from "../modules/feed/services/notify.service";
import { getOrm } from "../database/orm";
import { enforceRateLimitsInTests } from "../modules/feed/services/rate.service";
import { resetReadinessCache } from "../modules/access/actions/readiness.action";
import { EXTERNAL_TOKEN_KEY } from "../modules/community/functions/settings-definitions.function";
import {
  communityPhoto,
  communityWorld,
  makeReady,
  post,
  setFacts,
  setSetting,
  type CommunityWorld,
} from "./test-world";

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

/** A send as the console makes it: the sender has confirmed the text names nobody untagged. */
const share = (
  who: AuthData,
  postId: string,
  channelIds: string[],
  mode?: string,
  over: { textConfirmed?: boolean; resend?: boolean } = {},
) =>
  community.publishPostExternal(
    {
      idempotencyKey: idem(),
      postId,
      channelIds,
      ...(mode ? { mode } : {}),
      textConfirmed: true,
      ...over,
    },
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

/** The platform flag `community.externalPublishing.available` (CD-22, off everywhere). */
const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };
const platformSwitch = (value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "global",
      key: "community.externalPublishing.available",
      value,
      reason: "external publishing test",
    },
    { authData: operator },
  );

afterAll(async () => {
  await platformSwitch(null);
});

describe("the platform switch (decision CD-22: a lawyer reads the consent wording first)", () => {
  afterAll(async () => {
    await platformSwitch(true); // the rest of this file tests the academy's own rules
  });

  it("with it off nothing is offered, the Buffer key can't be saved and a send is refused", async () => {
    await platformSwitch(null);
    await setSetting(W, "community.externalPublishing", true);
    const p = await post(W.headCoach, W.u10.path, { body: "Great session" });
    const home = await community.communityHome(as(W.owner));
    expect(home.externalPublishing).toBe(false);
    expect(await community.communityExternalStatus(as(W.owner))).toMatchObject({
      enabled: false,
      canPublish: false,
    });
    await expect(
      settings.putValue(
        { idempotencyKey: idem(), scope: "tenant", key: EXTERNAL_TOKEN_KEY, value: TOKEN },
        as(W.owner),
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    expect(await code(share(W.owner, p.id, [INSTAGRAM]))).toBe("failed_precondition");
    expect(fakeExternal.sent).toEqual([]);
    await setSetting(W, "community.externalPublishing", false);
  });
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
    const req = {
      idempotencyKey: idem(),
      postId: p.id,
      channelIds: [INSTAGRAM],
      textConfirmed: true,
    };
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

/*
 * The review of the sharing path (2026-11-12): what a send records, what happens to the record
 * afterwards, and that the people who can take a post down are always told.
 */

/** Owners and admins, as iam answers for `community.publish_external`. */
const holders = () =>
  vi.spyOn(iam, "permissionHolders").mockImplementation(async (req: { permission: string }) => ({
    holders:
      req.permission === "community.publish_external"
        ? [{ userId: W.owner.userID } as never, { userId: W.admin.userID } as never]
        : [],
  }));
/** The take-down notices handed over for these posts (another test's leftovers don't count). */
const takeDowns = (sent: { mock: { calls: unknown[][] } }, ...postIds: string[]) =>
  sent.mock.calls
    .flatMap(([n]) => n as notify.Notice[])
    .filter(
      (n) =>
        (n.kind === "external_consent_withdrawn" || n.kind === "external_take_down") &&
        postIds.includes(n.data.postId ?? ""),
    );
/** Adam says yes to everything (the tests below take answers away again). */
async function allYes() {
  await setFacts(W, W.adam, { photoConsent: true });
  for (const kind of ["photo", "video", "marketing"]) await consent(W.adam, kind, true);
}
const sharedPost = async (body: string, channel = INSTAGRAM) => {
  const p = await post(W.headCoach, W.u10.path, { body, taggedAthleteIds: [W.adam] });
  await share(W.owner, p.id, [channel]);
  return p;
};
const states = async (postId: string) =>
  (await rowsOf(postId)).map((r) => [r.state, r.withdrawnKind]);

describe("the text is part of the consent gate", () => {
  it("a child named in the text must be tagged; the refusal counts, never names", async () => {
    await allYes();
    const p = await post(W.headCoach, W.u10.path, {
      body: "Player of the week: adam HADDAD, U10, 4 goals",
    });
    const c = await check(W.owner, p.id);
    expect(c.reasons.map((r) => r.code)).toEqual(["named_untagged"]);
    expect(c.reasons[0]!.message).toMatch(/^The text names 1 athlete/);
    expect(c.reasons[0]!.message).not.toMatch(/adam|haddad|ath_/i);
    await expect(share(W.owner, p.id, [INSTAGRAM])).rejects.toThrow(/names 1 athlete/);
    expect(fakeExternal.sent).toEqual([]);
    // Tagged, the same text passes the consent check, and the record carries the athlete so a
    // later withdrawal finds it.
    const tagged = await post(W.headCoach, W.u10.path, {
      body: "Player of the week: adam HADDAD, U10, 4 goals",
      taggedAthleteIds: [W.adam],
    });
    expect(await codes(W.owner, tagged.id)).toEqual([]);
    await share(W.owner, tagged.id, [INSTAGRAM]);
    expect((await rowsOf(tagged.id))[0]!.taggedAthleteIds).toEqual([W.adam]);
    // Tagged but without the Marketing yes: refused on consent.
    await consent(W.adam, "marketing", false);
    const again = await post(W.headCoach, W.u10.path, {
      body: "Adam Haddad again",
      taggedAthleteIds: [W.adam],
    });
    expect(await codes(W.owner, again.id)).toEqual(["consent_missing"]);
    await consent(W.adam, "marketing", true);
  });

  it("every send needs the sender's confirmation that the text names nobody else; it is recorded", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "Well done to our keeper" });
    // The check before the dialog doesn't ask: the confirmation belongs to the send.
    expect(await codes(W.owner, p.id)).toEqual([]);
    await expect(
      share(W.owner, p.id, [INSTAGRAM], undefined, { textConfirmed: false }),
    ).rejects.toThrow(/Confirm that the text names no athlete/);
    await expect(
      community.publishPostExternal(
        { idempotencyKey: idem(), postId: p.id, channelIds: [INSTAGRAM] },
        as(W.owner),
      ),
    ).rejects.toThrow(/Confirm that the text names no athlete/);
    expect(fakeExternal.sent).toEqual([]);
    expect(await rowsOf(p.id)).toHaveLength(0);
    await share(W.owner, p.id, [INSTAGRAM]);
    expect((await rowsOf(p.id)).map((r) => r.textConfirmed)).toEqual([true]);
  });
});

describe("the academy's key is opened only for a send that may happen", () => {
  it("not for a caller without the permission, and not for a refused post", async () => {
    await allYes();
    const read = vi.spyOn(settings, "readSecret");
    const p = await post(W.headCoach, W.u10.path, { body: "Key" });
    for (const who of [W.guardian, W.teen, W.headCoach])
      expect(await code(share(who, p.id, [INSTAGRAM]))).toBe("permission_denied");
    await consent(W.adam, "marketing", false);
    const refused = await post(W.headCoach, W.u10.path, {
      body: "No consent",
      taggedAthleteIds: [W.adam],
    });
    expect(await code(share(W.owner, refused.id, [INSTAGRAM]))).toBe("failed_precondition");
    expect(read).not.toHaveBeenCalled();
    await share(W.owner, p.id, [INSTAGRAM]);
    expect(read).toHaveBeenCalledTimes(1);
    await consent(W.adam, "marketing", true);
  });

  it("while the community is read-only nothing is sent, and the check says why", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "Read-only" });
    await seedDslRota(W.tenantId, []);
    resetReadinessCache();
    try {
      expect((await codes(W.owner, p.id))[0]).toBe("read_only");
      expect(await code(share(W.owner, p.id, [INSTAGRAM]))).toBe("failed_precondition");
      expect(fakeExternal.sent).toEqual([]);
      expect(await rowsOf(p.id)).toHaveLength(0);
    } finally {
      await makeReady(W);
    }
  });
});

describe("withdrawal through people's photo consent", () => {
  it("photo consent withdrawn at people marks a shared post and tells owners and admins", async () => {
    await allYes();
    const p = await sharedPost("People says no");
    holders();
    const sent = vi.spyOn(notify, "sendNotices");
    await setFacts(W, W.adam, { photoConsent: false });
    expect(await states(p.id)).toEqual([["consent_withdrawn", "photo"]]);
    expect(takeDowns(sent, p.id)).toHaveLength(1);
    expect(takeDowns(sent, p.id)[0]).toMatchObject({
      kind: "external_consent_withdrawn",
      recipientUserIds: [W.owner.userID, W.admin.userID],
      data: { postId: p.id },
    });
    expect((await rowsOf(p.id))[0]!.notifiedAt).toBeTruthy();
  });

  it("an older message delivered late changes nothing: the post stays sent and nobody is told", async () => {
    await allYes();
    const p = await sharedPost("Out of order");
    holders();
    const sent = vi.spyOn(notify, "sendNotices");
    const audit = vi.spyOn(auditRecorded, "publish");
    // Photo consent "no" from an hour ago, redelivered after the newer "yes" was applied.
    const r = await onAthleteUpdated({
      version: 1,
      dedupeKey: `athlete.updated:${W.adam}:stale`,
      tenantId: W.tenantId,
      athleteId: W.adam,
      scopePath: W.branch.path,
      firstName: "Adam",
      lastName: "Haddad",
      dateOfBirth: `${new Date().getUTCFullYear() - 9}-01-15`,
      gender: "male",
      photoConsent: false,
      selfUserId: null,
      status: "active",
      occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
    });
    expect(r.held).toBe(0);
    expect(await states(p.id)).toEqual([["sent", null]]);
    expect(takeDowns(sent, p.id)).toHaveLength(0);
    expect(
      audit.mock.calls.filter(([m]) => m.action === "community_post.external_consent_withdrawn"),
    ).toHaveLength(0);
  });

  it("an archived athlete has no consent: a post already out is marked for taking down", async () => {
    await allYes();
    const p = await sharedPost("Left the academy");
    holders();
    const sent = vi.spyOn(notify, "sendNotices");
    // The family leaves: people archives the athlete, photo consent still "yes" on the record.
    await setFacts(W, W.adam, { photoConsent: true, status: "archived" });
    expect(await states(p.id)).toEqual([["consent_withdrawn", "photo"]]);
    expect(takeDowns(sent, p.id)).toHaveLength(1);
    await setFacts(W, W.adam, { photoConsent: true, status: "active" });
  });

  it("a Video no reaches a shared post that had a clip", async () => {
    await allYes();
    const clip = (await community.requestClipUpload({ idempotencyKey: idem() }, as(W.headCoach)))
      .assetRef;
    const p = await post(W.headCoach, W.u10.path, {
      body: "Goal of the month",
      clipAssetRef: clip,
      taggedAthleteIds: [W.adam],
    });
    const r = await share(W.owner, p.id, [FACEBOOK]);
    expect(r.publications[0]).toMatchObject({ state: "sent", mediaOmitted: true });
    // Only the text left.
    expect(fakeExternal.sent).toEqual([
      { channelId: FACEBOOK, text: "Goal of the month", mode: "draft" },
    ]);
    holders();
    await consent(W.adam, "video", false);
    expect(await states(p.id)).toEqual([["consent_withdrawn", "video"]]);
    await consent(W.adam, "video", true);
  });

  it("the 15-minute re-read reaches a shared post of an athlete with no facts on file", async () => {
    // An athlete this service holds no facts for (deleted at switch-off, or never copied).
    const unknown = W.u10.athletes[3]!;
    const p = await post(W.headCoach, W.u10.path, { body: "No facts" });
    await share(W.owner, p.id, [INSTAGRAM]);
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      const row = await em.findOneOrFail(ExternalPublicationRow, { postId: p.id as never });
      row.taggedAthleteIds = [unknown];
      await em.flush();
    });
    holders();
    vi.spyOn(people, "athleteFacts").mockResolvedValue({ athletes: [] });
    vi.spyOn(safety, "mediaConsents").mockResolvedValue({
      decisions: [
        {
          athleteId: unknown,
          kind: "marketing",
          granted: false,
          at: new Date().toISOString(),
          decisionsThrough: new Date().toISOString(),
          resolvedAt: new Date().toISOString(),
        },
      ],
    } as never);
    await reconcileConsents(W.tenantId);
    expect(await states(p.id)).toEqual([["consent_withdrawn", "marketing"]]);
  });
});

describe("the take-down notice is never lost", () => {
  it("a failed hand-off fails the message; its redelivery, or the 15-minute job, sends it", async () => {
    await allYes();
    const p = await sharedPost("Notifications are down");
    holders();
    const emit = vi.spyOn(notifications, "emitIntents").mockRejectedValue(new Error("down"));
    const msg = {
      version: 1 as const,
      dedupeKey: `consent:${W.adam}:marketing:lost`,
      tenantId: W.tenantId,
      athleteId: W.adam,
      kind: "marketing",
      granted: false,
      occurredAt: new Date().toISOString(),
    };
    // The record is marked, the notice did not go: the handler fails so the topic redelivers.
    await expect(onConsentChanged(msg)).rejects.toThrow();
    expect(emit).toHaveBeenCalledTimes(2); // retried once
    let row = (await rowsOf(p.id))[0]!;
    expect([row.state, row.notifiedAt]).toEqual(["consent_withdrawn", null]);
    // The same message again (a true redelivery) while notifications is still down: still unsent.
    await expect(onConsentChanged(msg)).rejects.toThrow();
    expect((await rowsOf(p.id))[0]!.notifiedAt).toBeNull();

    // Notifications is back. The redelivery marks nothing new and sends what was left.
    emit.mockReset();
    emit.mockResolvedValue(undefined as never);
    await onConsentChanged(msg);
    const intents = emit.mock.calls
      .flatMap(([r]) => (r as { intents: { kind: string; data: { postId?: string } }[] }).intents)
      .filter((i) => i.data.postId === p.id);
    expect(intents.map((i) => i.kind)).toEqual([
      "external_consent_withdrawn",
      "external_consent_withdrawn",
    ]);
    row = (await rowsOf(p.id))[0]!;
    expect(row.notifiedAt).toBeTruthy();
    // Told once: a later run has nothing to send.
    emit.mockClear();
    expect((await reconcileExternal(W.tenantId)).notified).toBe(0);
    expect(emit).not.toHaveBeenCalled();
    await consent(W.adam, "marketing", true);
  });

  it("with the event never redelivered, the 15-minute job sends it", async () => {
    await allYes();
    const p = await sharedPost("Job sends it");
    holders();
    const emit = vi.spyOn(notifications, "emitIntents").mockRejectedValue(new Error("down"));
    await expect(consent(W.adam, "marketing", false)).rejects.toThrow();
    emit.mockReset();
    emit.mockResolvedValue(undefined as never);
    expect((await reconcileExternal(W.tenantId)).notified).toBeGreaterThanOrEqual(1);
    expect(emit).toHaveBeenCalledTimes(1);
    expect((await rowsOf(p.id))[0]!.notifiedAt).toBeTruthy();
    await consent(W.adam, "marketing", true);
  });

  it("with nobody to tell, the record stays unsent until there is someone", async () => {
    await allYes();
    const p = await sharedPost("Nobody to tell");
    const none = vi.spyOn(iam, "permissionHolders").mockResolvedValue({ holders: [] } as never);
    await consent(W.adam, "marketing", false);
    expect((await rowsOf(p.id))[0]).toMatchObject({ state: "consent_withdrawn", notifiedAt: null });
    none.mockRestore();
    holders();
    const sent = vi.spyOn(notify, "sendNotices");
    expect((await reconcileExternal(W.tenantId)).notified).toBeGreaterThanOrEqual(1);
    expect(takeDowns(sent, p.id)).toHaveLength(1);
    await consent(W.adam, "marketing", true);
  });
});

describe("a send that was never answered", () => {
  it("a timeout is recorded as unconfirmed, not failed: a withdrawal reaches it and a blind resend is refused", async () => {
    await allYes();
    const p = await post(W.headCoach, W.u10.path, {
      body: "Buffer took it, then silence",
      taggedAthleteIds: [W.adam],
    });
    await check(W.owner, p.id);
    await community.communityExternalStatus(as(W.owner)); // channels cached: the timeout hits the send
    fakeExternal.timeoutNext = true;
    await expect(share(W.owner, p.id, [INSTAGRAM], "queue")).rejects.toThrow(/did not confirm/);
    // The text reached the provider, and the record says it may have.
    expect(fakeExternal.sent).toHaveLength(1);
    expect(await states(p.id)).toEqual([["unconfirmed", null]]);
    expect((await check(W.owner, p.id)).publications[0]!.state).toBe("unconfirmed");
    // Sending again without having looked in Buffer would post it twice.
    expect(await code(share(W.owner, p.id, [INSTAGRAM], "queue"))).toBe("already_exists");
    expect(fakeExternal.sent).toHaveLength(1);
    // A withdrawal finds it.
    holders();
    const sent = vi.spyOn(notify, "sendNotices");
    await consent(W.adam, "marketing", false);
    expect(await states(p.id)).toEqual([["consent_withdrawn", "marketing"]]);
    expect(takeDowns(sent, p.id)).toHaveLength(1);
    await consent(W.adam, "marketing", true);
  });

  it("after checking Buffer the sender may send again; the unconfirmed record stays", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "Checked, not there" });
    await community.communityExternalStatus(as(W.owner));
    fakeExternal.timeoutNext = true;
    expect(await code(share(W.owner, p.id, [INSTAGRAM]))).toBe("unavailable");
    const again = await share(W.owner, p.id, [INSTAGRAM], undefined, { resend: true });
    expect(again.publications.map((x) => x.state)).toEqual(["sent"]);
    expect((await rowsOf(p.id)).map((r) => r.state).sort()).toEqual(["sent", "unconfirmed"]);
  });

  it("a definite refusal is failed: nothing left, and it can be sent again", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "Refused" });
    await community.communityExternalStatus(as(W.owner));
    fakeExternal.failNext = "unauthorized";
    expect(await code(share(W.owner, p.id, [INSTAGRAM]))).toBe("failed_precondition");
    expect(await states(p.id)).toEqual([["failed", null]]);
    expect(fakeExternal.sent).toEqual([]);
  });

  it("a record left in sending (a restart mid-send) becomes unconfirmed and stops blocking the channel", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    const p = await post(W.headCoach, W.u10.path, { body: "Restarted mid-send" });
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      em.create(ExternalPublicationRow, {
        id: randomUUID(),
        tenantId: W.tenantId as never,
        postId: p.id as never,
        provider: "fake",
        channelId: INSTAGRAM,
        channelName: "Academy on Instagram",
        channelService: "instagram",
        mode: "queue",
        externalRef: null,
        state: "sending",
        hadMedia: false,
        hadClip: false,
        taggedAthleteIds: [],
        publishedBy: W.owner.userID as never,
        publishedByName: "Owner",
        createdAt: new Date(Date.now() - 20 * 60_000),
        withdrawnAt: null,
        withdrawnKind: null,
        notifiedAt: null,
        textConfirmed: true,
      });
      await em.flush();
    });
    expect(await code(share(W.owner, p.id, [INSTAGRAM]))).toBe("already_exists");
    expect((await reconcileExternal(W.tenantId)).unconfirmed).toBe(1);
    expect(await states(p.id)).toEqual([["unconfirmed", null]]);
    const logged = audit.mock.calls
      .map(([m]) => m)
      .filter((m) => m.action === "community_post.external_unconfirmed");
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).not.toContain("Restarted");
    // A younger one is left alone, and a second run changes nothing.
    expect((await reconcileExternal(W.tenantId)).unconfirmed).toBe(0);
    // A deliberate resend is possible again.
    expect(await code(share(W.owner, p.id, [INSTAGRAM]))).toBe("already_exists");
    const again = await share(W.owner, p.id, [INSTAGRAM], undefined, { resend: true });
    expect(again.publications[0]!.state).toBe("sent");
  });
});

describe("one send per post and channel", () => {
  it("two sends at the same moment: one goes out, the other is refused", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "Two tabs" });
    await community.communityExternalStatus(as(W.owner));
    const both = await Promise.allSettled([
      share(W.owner, p.id, [INSTAGRAM]),
      share(W.admin, p.id, [INSTAGRAM]),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const lost = both.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((lost.reason as { code?: string }).code).toBe("already_exists");
    expect(fakeExternal.sent).toHaveLength(1);
    expect((await rowsOf(p.id)).filter((r) => r.state === "sent")).toHaveLength(1);
  });
});

describe("a mark that lands during a send", () => {
  it("a withdrawal between two channels: the second gets nothing, and the first is marked", async () => {
    await allYes();
    const p = await post(W.headCoach, W.u10.path, {
      body: "Withdrawn mid-send",
      taggedAthleteIds: [W.adam],
    });
    await community.communityExternalStatus(as(W.owner));
    holders();
    // While the first channel's hand-over is in flight, the guardian says no.
    fakeExternal.beforePublish = async () => {
      await consent(W.adam, "marketing", false);
    };
    const r = await share(W.owner, p.id, [INSTAGRAM, FACEBOOK], "queue");
    // Only the first channel was handed the text.
    expect(fakeExternal.sent.map((x) => x.channelId)).toEqual([INSTAGRAM]);
    // Both records carry the withdrawal: it is the stronger fact, whatever the provider answered.
    expect(r.publications.map((x) => x.state)).toEqual(["consent_withdrawn", "consent_withdrawn"]);
    expect(await states(p.id)).toEqual([
      ["consent_withdrawn", "marketing"],
      ["consent_withdrawn", "marketing"],
    ]);
    await consent(W.adam, "marketing", true);
  });
});

describe("a shared post removed or under child-safety review inside the academy", () => {
  const decide = (who: AuthData, targetId: string, action: string, reason = "") =>
    community.decideModeration(
      { idempotencyKey: idem(), targetType: "post", targetId, action, reason },
      as(who),
    );

  it("a child-safety report marks it for taking down and tells owners and admins", async () => {
    await allYes();
    const p = await sharedPost("Reported after it went out");
    holders();
    const sent = vi.spyOn(notify, "sendNotices");
    const audit = vi.spyOn(auditRecorded, "publish");
    await community.reportContent(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, reason: "child_safety" },
      as(W.otherGuardian),
    );
    expect(await states(p.id)).toEqual([["take_down", "review"]]);
    const told = takeDowns(sent, p.id);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({
      kind: "external_take_down",
      recipientUserIds: [W.owner.userID, W.admin.userID],
      data: { postId: p.id },
    });
    expect((await rowsOf(p.id))[0]!.notifiedAt).toBeTruthy();
    const logged = audit.mock.calls
      .map(([m]) => m)
      .find((m) => m.action === "community_content.reported")!;
    expect(logged.changes).toContainEqual(
      expect.objectContaining({ field: "externalTakeDown", after: 1 }),
    );
    expect(JSON.stringify(logged)).not.toMatch(/Reported after/);
    // The lead sees it in the list of what was shared.
    const list = await community.communityExternalPublications(as(W.owner));
    expect(list.items.find((i) => i.postId === p.id)!.state).toBe("take_down");
  });

  it("a child-without-a-photo-yes report marks a shared photo post for taking down (ACA-3280)", async () => {
    await allYes();
    const p = await post(W.headCoach, W.u10.path, {
      body: "Photo that went out",
      fileIds: [await communityPhoto(W.headCoach)],
      taggedAthleteIds: [W.adam],
    });
    await share(W.owner, p.id, [INSTAGRAM]);
    holders();
    const sent = vi.spyOn(notify, "sendNotices");
    const audit = vi.spyOn(auditRecorded, "publish");
    const r = await community.reportContent(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, reason: "no_photo_consent" },
      as(W.otherGuardian),
    );
    expect(r.held).toBe(true);
    expect(await states(p.id)).toEqual([["take_down", "review"]]);
    expect(takeDowns(sent, p.id)).toHaveLength(1);
    const logged = audit.mock.calls
      .map(([m]) => m)
      .find((m) => m.action === "community_content.reported")!;
    expect(logged.changes).toContainEqual(
      expect.objectContaining({ field: "externalTakeDown", after: 1 }),
    );
    // Not a safeguarding case: the office's queue only.
    expect(logged.changes).toContainEqual(
      expect.objectContaining({ field: "concernRef", after: null }),
    );
  });

  it("an ordinary report leaves it; an escalation marks it", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "Escalated later" });
    await share(W.owner, p.id, [INSTAGRAM]);
    holders();
    await community.reportContent(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, reason: "inappropriate" },
      as(W.otherGuardian),
    );
    expect(await states(p.id)).toEqual([["sent", null]]);
    await decide(W.admin, p.id, "escalate", "Needs the lead");
    expect(await states(p.id)).toEqual([["take_down", "review"]]);
  });

  it("a moderator's removal and the author's own delete mark it too", async () => {
    const removed = await post(W.headCoach, W.u10.path, { body: "Removed by a moderator" });
    await share(W.owner, removed.id, [INSTAGRAM]);
    const deleted = await post(W.headCoach, W.u10.path, { body: "Deleted by its author" });
    await share(W.owner, deleted.id, [FACEBOOK]);
    holders();
    const sent = vi.spyOn(notify, "sendNotices");
    await decide(W.admin, removed.id, "remove", "Against the rules");
    expect(await states(removed.id)).toEqual([["take_down", "removed"]]);
    await community.deletePost({ idempotencyKey: idem(), postId: deleted.id }, as(W.headCoach));
    expect(await states(deleted.id)).toEqual([["take_down", "removed"]]);
    expect(takeDowns(sent, removed.id, deleted.id).map((n) => [n.kind, n.data.postId])).toEqual([
      ["external_take_down", removed.id],
      ["external_take_down", deleted.id],
    ]);
    // A post that never left the academy tells nobody.
    sent.mockClear();
    const inside = await post(W.headCoach, W.u10.path, { body: "Never shared" });
    await community.deletePost({ idempotencyKey: idem(), postId: inside.id }, as(W.headCoach));
    expect(takeDowns(sent, inside.id, removed.id, deleted.id)).toHaveLength(0);
  });
});

describe("the record outlives the post", () => {
  it("the author's account is erased and the post deleted: a later withdrawal still finds the record", async () => {
    await allYes();
    const p = await post(W.coach, W.u10.path, {
      body: "By a coach who leaves",
      taggedAthleteIds: [W.adam],
    });
    await share(W.owner, p.id, [INSTAGRAM]);
    await onAccountErased({ version: 1, userId: W.coach.userID });
    const gone = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOne(PostRow, { id: p.id as never }),
    );
    expect(gone).toBeNull();
    // The text is still on the channel, so the record is still here, and still listed.
    expect(await states(p.id)).toEqual([["sent", null]]);
    const list = await community.communityExternalPublications(as(W.owner));
    expect(list.items.some((i) => i.postId === p.id)).toBe(true);
    holders();
    const sent = vi.spyOn(notify, "sendNotices");
    await consent(W.adam, "marketing", false);
    expect(await states(p.id)).toEqual([["consent_withdrawn", "marketing"]]);
    expect(takeDowns(sent, p.id)).toHaveLength(1);
    expect(takeDowns(sent, p.id)[0]).toMatchObject({ data: { postId: p.id } });
    await consent(W.adam, "marketing", true);
  });
});
