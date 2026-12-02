import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { community, config, people } from "~encore/clients";

import {
  careWorld,
  code,
  type CareWorld,
} from "../../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "#lib/auth-data";
import { authAs, idem } from "#lib/testing";
import { flagStoreUnreachableForTest } from "../../../../../../platform/config/src/modules/flags/services/store.service";
import { AthleteFactRow, LiveRow, PostRow } from "../../../database/entities/entities";
import { hub } from "../../realtime/listeners/fanout.listener";
import { communityOnForAcademy, gateKey, resetGateCache } from "../services/gate.service";
import {
  onAthleteUpdated,
  onConsentChanged,
  onFlagOverrideChanged,
  onGrantChanged,
} from "../../data_lifecycle/actions/lifecycle.action";
import { getOrm } from "../../../database/orm";
import {
  communityWorld,
  feedIds,
  post,
  setFacts,
  type CommunityWorld,
} from "../../../__tests__/test-world";
import { fakeVideo } from "../../live/services/registry.service";

/*
 * The release gate, at the service level (PR 874 review: finding 9, finding 10, release-gate
 * item 9). With the `community` module off for an academy, every exposed endpoint refuses with
 * `failed_precondition` before it reads or writes anything, and the subscriptions copy nothing
 * for an academy that never had it on.
 */

const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };

async function setCommunity(tenantId: string, value: boolean | null, keepCache = false) {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: "community",
      value,
      reason: "community gate test",
    },
    { authData: operator },
  );
  if (!keepCache) resetGateCache();
}

const as = (authData: AuthData) => ({ authData });

/**
 * Lets the gate read `community` once from the store for an academy no test asks about, as a
 * running instance has: the kill switch (clear) is the platform's, so it then holds for every
 * academy, while nothing is known for the academies under test (CTO ruling 30 Nov, 22d round 4
 * fix: an instance that never read it refuses while config is down).
 */
async function learnKillSwitch() {
  expect(await communityOnForAcademy(newPublicId("tenant"))).toBe(true);
}

/** Every exposed endpoint, called with a well-formed request. */
function everyEndpoint(
  W: CommunityWorld,
  postId: string,
): Record<string, (a: AuthData) => Promise<unknown>> {
  const k = () => idem();
  return {
    communityHome: (a) => community.communityHome(as(a)),
    communityFeed: (a) => community.communityFeed({}, as(a)),
    communityAlbum: (a) => community.communityAlbum({ scopePath: W.u10.path }, as(a)),
    communitySpaces: (a) => community.communitySpaces(as(a)),
    communitySpace: (a) => community.communitySpace({ scopePath: W.u10.path }, as(a)),
    setPostPin: (a) => community.setPostPin({ idempotencyKey: k(), postId, on: true }, as(a)),
    communityPost: (a) => community.communityPost({ postId }, as(a)),
    communityStories: (a) => community.communityStories(as(a)),
    communityTaggable: (a) => community.communityTaggable({ scopePath: W.u10.path }, as(a)),
    createPost: (a) =>
      community.createPost({ idempotencyKey: k(), scopePath: W.u10.path, body: "Hello" }, as(a)),
    updatePost: (a) => community.updatePost({ idempotencyKey: k(), postId, body: "Edited" }, as(a)),
    deletePost: (a) => community.deletePost({ idempotencyKey: k(), postId }, as(a)),
    viewStory: (a) => community.viewStory({ postId }, as(a)),
    requestClipUpload: (a) => community.requestClipUpload({ idempotencyKey: k() }, as(a)),
    communityComments: (a) =>
      community.communityComments({ targetType: "post", targetId: postId }, as(a)),
    addComment: (a) =>
      community.addComment(
        { idempotencyKey: k(), targetType: "post", targetId: postId, body: "Nice" },
        as(a),
      ),
    deleteComment: (a) =>
      community.deleteComment({ idempotencyKey: k(), commentId: postId }, as(a)),
    setReaction: (a) =>
      community.setReaction(
        { idempotencyKey: k(), targetType: "post", targetId: postId, emoji: "👏" },
        as(a),
      ),
    communityFollows: (a) => community.communityFollows(as(a)),
    setFollow: (a) =>
      community.setFollow({ idempotencyKey: k(), scopePath: W.u10.path, on: true }, as(a)),
    communityBlocks: (a) => community.communityBlocks(as(a)),
    setBlock: (a) =>
      community.setBlock({ idempotencyKey: k(), userId: W.coach.userID, on: true }, as(a)),
    acceptRules: (a) => community.acceptRules({ idempotencyKey: k(), version: 1 }, as(a)),
    reportContent: (a) =>
      community.reportContent(
        { idempotencyKey: k(), targetType: "post", targetId: postId, reason: "other" },
        as(a),
      ),
    moderationQueue: (a) => community.moderationQueue(as(a)),
    decideModeration: (a) =>
      community.decideModeration(
        {
          idempotencyKey: k(),
          targetType: "post",
          targetId: postId,
          action: "remove",
          reason: "x",
        },
        as(a),
      ),
    communityOversight: (a) => community.communityOversight({}, as(a)),
    communityOversightPost: (a) => community.communityOversightPost({ postId }, as(a)),
    liveSessions: (a) => community.liveSessions(as(a)),
    liveSession: (a) => community.liveSession({ liveId: postId }, as(a)),
    livePreflight: (a) => community.livePreflight({ scopePath: W.u10.path }, as(a)),
    startLiveSession: (a) =>
      community.startLiveSession(
        { idempotencyKey: k(), scopePath: W.u10.path, title: "Match" },
        as(a),
      ),
    endLiveSession: (a) => community.endLiveSession({ idempotencyKey: k(), liveId: postId }, as(a)),
    communityExternalStatus: (a) => community.communityExternalStatus(as(a)),
    communityExternalCheck: (a) => community.communityExternalCheck({ postId }, as(a)),
    publishPostExternal: (a) =>
      community.publishPostExternal(
        { idempotencyKey: k(), postId, channelIds: ["chn_fake_instagram"] },
        as(a),
      ),
    communityExternalPublications: (a) => community.communityExternalPublications(as(a)),
    // L3 (ACA-1839): the quick reactions and the crest reaction answer behind the same gate.
    communityQuickReactions: (a) => community.communityQuickReactions(as(a)),
    updateCommunityQuickReactions: (a) =>
      community.updateCommunityQuickReactions(
        { idempotencyKey: k(), reactions: ["👍", "❤️", "😂"] },
        as(a),
      ),
    communityCrestReaction: (a) => community.communityCrestReaction(as(a)),
  };
}

/**
 * The one exposed endpoint that answers while the module is off: what the academy still needs
 * before it can be switched on (two settings exist or not; no community content).
 */
const OPEN_WHILE_OFF = new Set(["communityReadiness"]);

/** The service folder (encore.service.ts and src/), four levels above this __tests__ folder. */
const SERVICE_ROOT = join(__dirname, "../../../..");

/** Every source file of the service (the handlers can live in any of them). */
function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (e.name !== "migrations" && e.name !== "node_modules") walk(join(dir, e.name));
      } else if (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts"))
        out.push(join(dir, e.name));
    }
  };
  walk(SERVICE_ROOT);
  return out;
}

/** The exposed endpoints declared anywhere in the service's source (`expose: true`). */
function declaredEndpoints(): { name: string; file: string }[] {
  const out: { name: string; file: string }[] = [];
  const re = /export const (\w+) = api(?:\.\w+)?(?:<[^>]*>)?\(\s*\{[^}]*expose:\s*true/g;
  for (const file of sourceFiles())
    for (const m of readFileSync(file, "utf8").matchAll(re)) out.push({ name: m[1]!, file });
  return out.sort((x, y) => x.name.localeCompare(y.name));
}

describe("community gate: the module flag", () => {
  let W: CommunityWorld;
  let postId: string;

  beforeAll(async () => {
    W = await communityWorld("cmgate");
    postId = (await post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.adam] })).id;
    await setCommunity(W.tenantId, false);
  });

  afterAll(async () => {
    await setCommunity(W.tenantId, null);
  });

  it("every exposed endpoint is in this test (a new one must be added here)", () => {
    const tested = Object.keys(everyEndpoint(W, postId));
    // The stream is checked below: it can't be called like a request.
    expect(
      declaredEndpoints()
        .map((e) => e.name)
        .filter((n) => n !== "stream" && !OPEN_WHILE_OFF.has(n)),
    ).toEqual([...tested].sort());
  });

  it("refuses every exposed endpoint with failed_precondition while off, for every role", async () => {
    const calls = everyEndpoint(W, postId);
    for (const who of [W.owner, W.headCoach, W.guardian, W.dsl, W.teen]) {
      for (const [name, call] of Object.entries(calls)) {
        const c = await code(call(who));
        expect({ name, c }).toEqual({ name, c: "failed_precondition" });
      }
    }
  });

  it("every exposed handler (the stream too) starts at the gate, before any other work", () => {
    const files = [...new Set(declaredEndpoints().map((e) => e.file))];
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const parts = src.split(/export const (\w+) = api/).slice(1);
      for (let i = 0; i < parts.length; i += 2) {
        const name = parts[i]!;
        const h = parts[i + 1]!;
        if (OPEN_WHILE_OFF.has(name)) continue;
        if (!/expose:\s*true/.test(h.slice(0, 200))) continue;
        // The first statement that does anything is the gated caller.
        const body = h.slice(h.indexOf("=>"));
        const first = body.search(/await |tenantCaller\(|caller\(/);
        expect(body.slice(first, first + 19)).toBe("await gatedCaller()");
      }
    }
    const stream = readFileSync(join(__dirname, "../../realtime/actions/stream.action.ts"), "utf8");
    expect(stream.indexOf("await gatedCaller()")).toBeLessThan(stream.indexOf("hub.open("));
  });

  it("nothing was written while off", async () => {
    const posts = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.count(PostRow, {}),
    );
    expect(posts).toBe(1);
  });

  it("a held post stays held: consent withdrawn while off still holds it", async () => {
    await setCommunity(W.tenantId, true);
    // Switching it off deleted the facts copy; the test world has no people record to copy
    // again, so the facts come back the way people's event would bring them.
    await setFacts(W, W.kid1, { photoConsent: true, firstName: "Kid1" });
    const tagged = (await post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.kid1] })).id;
    await setCommunity(W.tenantId, false);
    const r = await setFacts(W, W.kid1, { photoConsent: false, firstName: "Kid1" });
    expect(r.held).toBeGreaterThanOrEqual(1);
    const row = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(PostRow, { id: tagged as never }),
    );
    expect(row.state).toBe("held");
    await setFacts(W, W.kid1, { photoConsent: true, firstName: "Kid1" });
  });

  it("caches one answer per tenant and user", () => {
    expect(gateKey(W.tenantId, W.owner.userID)).not.toBe(gateKey(W.tenantId, W.guardian.userID));
    expect(gateKey(W.tenantId, "academy")).not.toBe(gateKey(W.tenantId, W.owner.userID));
  });
});

describe("community gate: the flag store is unreadable (S1, owner review 2026-11-15)", () => {
  let W: CommunityWorld;

  beforeAll(async () => {
    W = await communityWorld("cmgatestore");
    resetGateCache();
  });

  afterAll(async () => {
    flagStoreUnreachableForTest(false);
    await setCommunity(W.tenantId, null);
  });

  it("an academy switched off stays off when only catalogue defaults are known (last-known)", async () => {
    await setCommunity(W.tenantId, false);
    // The store answers OFF once (the owner's request): the gate remembers it for the academy.
    expect(await code(community.communityHome(as(W.owner)))).toBe("failed_precondition");
    flagStoreUnreachableForTest(true);
    try {
      // A member whose answer is not cached yet, and the academy's own work: still off.
      expect(await code(community.communityHome(as(W.guardian)))).toBe("failed_precondition");
      expect(await communityOnForAcademy(W.tenantId)).toBe(false);
    } finally {
      flagStoreUnreachableForTest(false);
      resetGateCache();
    }
  });

  it("a thrown config call after a stored OFF is off too (last-known)", async () => {
    await setCommunity(W.tenantId, false);
    expect(await code(community.communityHome(as(W.owner)))).toBe("failed_precondition");
    const spy = vi.spyOn(config, "moduleFlag").mockRejectedValue(new Error("config is down"));
    try {
      expect(await communityOnForAcademy(W.tenantId)).toBe(false);
      expect(await code(community.communityHome(as(W.guardian)))).toBe("failed_precondition");
    } finally {
      spy.mockRestore();
      resetGateCache();
    }
  });

  it("nothing known for the academy: refused (whenUnknown closed), not the catalogue default", async () => {
    // An academy of its own, whose override was never set. W's own was just written, and the real
    // `community` flag subscriber (Pub/Sub is delivered in tests) reads W's flag afresh from the
    // store a few hundred ms later; the gate rightly remembers that store answer for W (rule 3), so
    // W is no longer an academy nothing is known for, and it would answer that last-known ON.
    const U = await communityWorld("cmgateunknown");
    // The world's own requests read the store for U (the facts copy): forget it, as a cold one.
    resetGateCache();
    await learnKillSwitch();
    flagStoreUnreachableForTest(true);
    try {
      expect(await communityOnForAcademy(U.tenantId)).toBe(false);
      expect(await code(community.communityHome(as(U.owner)))).toBe("failed_precondition");
    } finally {
      flagStoreUnreachableForTest(false);
      resetGateCache();
    }
  });

  it("an instance that never read the kill switch refuses while config is down", async () => {
    await setCommunity(W.tenantId, null);
    const spy = vi.spyOn(config, "moduleFlag").mockRejectedValue(new Error("config is down"));
    try {
      expect(await communityOnForAcademy(W.tenantId)).toBe(false);
      expect(await code(community.communityHome(as(W.guardian)))).toBe("failed_precondition");
    } finally {
      spy.mockRestore();
      resetGateCache();
    }
  });

  it("an outage after a store answer ON follows that last-known ON (only unknown closes)", async () => {
    await setCommunity(W.tenantId, null);
    // The store answers on (the development default) for the academy's own work.
    expect(await communityOnForAcademy(W.tenantId)).toBe(true);
    flagStoreUnreachableForTest(true);
    try {
      expect(await communityOnForAcademy(W.tenantId)).toBe(true);
      expect(await code(community.communityHome(as(W.owner)))).not.toBe("failed_precondition");
    } finally {
      flagStoreUnreachableForTest(false);
      resetGateCache();
    }
  });

  it("one academy's remembered answer is never another academy's", async () => {
    const O = await communityWorld("cmgatestore2");
    await setCommunity(W.tenantId, false);
    expect(await code(community.communityHome(as(W.owner)))).toBe("failed_precondition");
    // O's own store answer (on), remembered for O alone.
    expect(await communityOnForAcademy(O.tenantId)).toBe(true);
    flagStoreUnreachableForTest(true);
    try {
      expect(await code(community.communityHome(as(W.guardian)))).toBe("failed_precondition");
      expect(await communityOnForAcademy(O.tenantId)).toBe(true);
      expect(await code(community.communityHome(as(O.owner)))).not.toBe("failed_precondition");
      // A third academy, nothing known for it: closed, never W's or O's answer.
      expect(await communityOnForAcademy(newPublicId("tenant"))).toBe(false);
    } finally {
      flagStoreUnreachableForTest(false);
      resetGateCache();
    }
  });

  it("a fresh read throws on catalogue defaults, so a switch-off never purges an academy that is still on (L3)", async () => {
    // An academy of its own, whose override was never set: the previous test switched W off, and the real
    // `community-switched-off` subscriber (Pub/Sub is delivered in tests) then purges W's facts a few hundred ms
    // later, legitimately (it read the flag as off), which can land anywhere in this test (train 11, shard 6: 4 facts
    // before, 0 after). Nothing is in flight for this one, so the only thing that can change its facts is the call
    // under test.
    const P = await communityWorld("cmgatepurge");
    const msg = {
      version: 1 as const,
      layer: "tenant" as const,
      subject: P.tenantId,
      key: "community",
      before: "true",
      after: "false",
      actorUserId: operator.userID,
      occurredAt: new Date().toISOString(),
    };
    const facts = async () =>
      withTenant(await getOrm(), { tenantID: P.tenantId }, (em) => em.count(AthleteFactRow, {}));
    flagStoreUnreachableForTest(true);
    try {
      resetGateCache();
      await expect(communityOnForAcademy(P.tenantId, { fresh: true })).rejects.toThrow();
      const before = await facts();
      // Facts to lose: with none the check below would pass whatever the handler did.
      expect(before).toBeGreaterThan(0);
      await expect(onFlagOverrideChanged(msg)).rejects.toThrow();
      expect(await facts()).toBe(before);
    } finally {
      flagStoreUnreachableForTest(false);
      resetGateCache();
    }
    // Readable again: the same message is an ordinary "still on" and removes nothing.
    expect((await onFlagOverrideChanged(msg)).purged).toBe(0);
    expect(await facts()).toBeGreaterThan(0);
  });

  it("with the store readable and no override, the module answers as its default", async () => {
    await setCommunity(W.tenantId, null);
    expect(await code(community.communityHome(as(W.owner)))).not.toBe("failed_precondition");
  });
});

describe("community gate: subscriptions for an academy that never had it on", () => {
  let C: CareWorld;

  beforeAll(async () => {
    C = await careWorld("cmgoff");
    await setCommunity(C.tenantId, false);
  });

  afterAll(async () => {
    await setCommunity(C.tenantId, null);
  });

  it("copies no athlete facts", async () => {
    const athleteId = C.u10.athletes[0]!;
    const r = await setFacts(C, athleteId, { photoConsent: false });
    expect(r.held).toBe(0);
    const facts = await withTenant(await getOrm(), { tenantID: C.tenantId }, (em) =>
      em.count(AthleteFactRow, {}),
    );
    expect(facts).toBe(0);
    const orm = await getOrm();
    const known = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: number }[]>(
        "SELECT count(*)::int AS n FROM known_tenants WHERE tenant_id = ?",
        [fromPublicId("tenant", C.tenantId)],
      );
    expect(known[0]?.n).toBe(0);
  });

  it("asks no flag for an academy that never used the community (F8)", async () => {
    const flag = vi.spyOn(config, "moduleFlag");
    try {
      await setFacts(C, C.u10.athletes[1]!, { photoConsent: false });
      const forC = flag.mock.calls.filter(
        ([, opts]) =>
          (opts as { authData?: AuthData } | undefined)?.authData?.tenantID === C.tenantId,
      );
      expect(forC).toHaveLength(0);
    } finally {
      flag.mockRestore();
    }
  });

  it("a leaver with nothing posted costs nothing", async () => {
    const r = await onGrantChanged({
      version: 1,
      dedupeKey: `grant.revoked:${idem()}`,
      tenantId: C.tenantId,
      kind: "revoked",
      grantId: "grt_test",
      userId: C.coach.userID,
      role: "coach",
      permission: null,
      scopePath: C.u10.path,
      occurredAt: new Date().toISOString(),
    });
    expect(r.held).toBe(0);
  });
});

/*
 * Gate item 1: switching the community off for an academy deletes its copy of athlete facts
 * (names, dates of birth, consents, team paths); posts and evidence stay, and the first request
 * after it is back on copies the facts again.
 */
describe("community gate: switched off, the athlete facts copy goes", () => {
  let W: CommunityWorld;
  const factCount = async () =>
    withTenant(await getOrm(), { tenantID: W.tenantId }, (em) => em.count(AthleteFactRow, {}));
  const synced = async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ synced: boolean }[]>(
        "SELECT facts_synced_at IS NOT NULL AS synced FROM known_tenants WHERE tenant_id = ?",
        [fromPublicId("tenant", W.tenantId)],
      );
    return rows[0]?.synced;
  };

  beforeAll(async () => {
    W = await communityWorld("cmswoff");
  });

  afterAll(async () => {
    await setCommunity(W.tenantId, null);
  });

  it("another key, layer or an 'on' value deletes nothing; nor does 'off' while the academy is still on", async () => {
    const base = {
      version: 1 as const,
      layer: "tenant" as const,
      subject: W.tenantId,
      key: "community",
      before: "true",
      after: "false",
      actorUserId: operator.userID,
      occurredAt: new Date().toISOString(),
    };
    const messages = [
      { ...base, key: "marketing" },
      { ...base, layer: "user" as const, subject: W.owner.userID },
      { ...base, after: "true" },
      // The academy's own answer is still on (nothing was switched): nothing goes.
      base,
    ];
    for (const m of messages) expect((await onFlagOverrideChanged(m)).purged).toBe(0);
    expect(await factCount()).toBeGreaterThan(0);
  });

  it("an academy switched back on while the purge is running keeps its facts (the flag is read again under the lock)", async () => {
    const R = await communityWorld("cmpurgerecheck");
    const count = async () =>
      withTenant(await getOrm(), { tenantID: R.tenantId }, (em) => em.count(AthleteFactRow, {}));
    expect(await count()).toBeGreaterThan(0);
    // Closing the academy's streams is the purge's last step before the delete: the operator switches back on there.
    const close = vi.spyOn(hub, "closeTenant").mockImplementation(async () => {
      await setCommunity(R.tenantId, null);
    });
    try {
      await setCommunity(R.tenantId, false);
      const msg = {
        version: 1 as const,
        layer: "tenant" as const,
        subject: R.tenantId,
        key: "community",
        before: "true",
        after: "false",
        actorUserId: operator.userID,
        occurredAt: new Date().toISOString(),
      };
      expect((await onFlagOverrideChanged(msg)).purged).toBe(0);
      // The real subscriber handles the same switch-off, through the same steps: let it finish too.
      await new Promise((r) => setTimeout(r, 1_500));
      expect(await count()).toBeGreaterThan(0);
    } finally {
      close.mockRestore();
      await setCommunity(R.tenantId, null);
    }
  });

  it("switching it off deletes the facts and keeps the posts; back on, the next request copies them again", async () => {
    const p = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.adam], body: "Kept" });
    expect(await factCount()).toBeGreaterThan(0);
    // The coach's "on" is cached (30 s); switching off must not let their next request copy
    // the facts straight back.
    await community.communityTaggable({ scopePath: W.u10.path }, as(W.headCoach));
    // F6: a stream running when the community is switched off is ended, not left recording.
    const running = await community.startLiveSession(
      {
        idempotencyKey: idem(),
        scopePath: W.u10.path,
        title: "Running at switch-off",
        cameraExcludesConfirmed: true,
      },
      as(W.headCoach),
    );
    await setCommunity(W.tenantId, false, true);
    await vi.waitFor(async () => expect(await factCount()).toBe(0), { timeout: 8000 });
    await vi.waitFor(
      async () => {
        const l = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
          em.findOneOrFail(LiveRow, { id: running.id as never }),
        );
        expect(l.state).toBe("ended");
        expect(l.endedAt).not.toBeNull();
        expect(fakeVideo.calls.some((c) => c.op === "endStream" && c.ref === l.streamRef)).toBe(
          true,
        );
      },
      { timeout: 8000 },
    );
    expect(await synced()).toBe(false);
    await expect(
      community.communityTaggable({ scopePath: W.u10.path }, as(W.headCoach)),
    ).rejects.toThrow(/isn't switched on/);
    expect(await factCount()).toBe(0);
    const kept = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOne(PostRow, { id: p.id as never }),
    );
    expect(kept?.state).toBe("published");
    expect(kept?.taggedAthleteIds).toEqual([W.adam]);
    // A redelivery deletes nothing more.
    expect(
      (
        await onFlagOverrideChanged({
          version: 1,
          layer: "tenant",
          subject: W.tenantId,
          key: "community",
          before: "true",
          after: "false",
          actorUserId: operator.userID,
          occurredAt: new Date().toISOString(),
        })
      ).purged,
    ).toBe(0);

    // Back on: people's athletes are copied by the first request (the test world's athletes
    // have no people record, so people's answer is given here).
    const read = vi.spyOn(people, "athleteFacts").mockResolvedValue({
      athletes: [
        {
          athleteId: W.adam,
          scopePath: W.branch.path,
          firstName: "Adam",
          lastName: "Haddad",
          dateOfBirth: `${new Date().getUTCFullYear() - 9}-01-15`,
          photoConsent: true,
          selfUserId: null,
          status: "active",
          updatedAt: new Date().toISOString(),
          factsSeq: 1,
          teamPaths: [W.u10.path],
          enrolments: [{ id: "enr_recopy", path: W.u10.path }],
        },
      ],
    });
    try {
      await setCommunity(W.tenantId, true);
      const t = await community.communityTaggable({ scopePath: W.u10.path }, as(W.headCoach));
      expect(read).toHaveBeenCalled();
      expect(t.athletes.map((x) => x.athleteId)).toContain(W.adam);
      expect(await factCount()).toBe(1);
      expect(await synced()).toBe(true);
    } finally {
      read.mockRestore();
    }
  });
});

/*
 * Review 2026-11-12, L1 / F7: a 30-second cached "on" (cleared at switch-off on one instance
 * only) must not let an athlete event put a child's facts back after the purge. A new facts row
 * is made only when the academy's own answer, read afresh under the facts lock, is on.
 */
describe("community gate: a stale cached 'on' copies no facts", () => {
  let W: CommunityWorld;

  beforeAll(async () => {
    W = await communityWorld("cmstale");
  });

  it("an athlete event after the switch-off makes no facts row, whatever the cache says", async () => {
    // This instance holds the academy's "on" for 30 seconds ...
    expect(await communityOnForAcademy(W.tenantId)).toBe(true);
    // ... and the operator has switched it off (the purge has not reached this instance yet).
    const flag = vi
      .spyOn(config, "moduleFlag")
      .mockImplementation((async () => ({ on: false, source: "store" })) as never);
    const newcomer = newPublicId("athlete");
    try {
      await onAthleteUpdated({
        version: 1,
        dedupeKey: `athlete.updated:${newcomer}:stale-on`,
        tenantId: W.tenantId,
        athleteId: newcomer,
        scopePath: W.branch.path,
        firstName: "New",
        lastName: "Child",
        dateOfBirth: `${new Date().getUTCFullYear() - 8}-01-15`,
        gender: "female",
        photoConsent: true,
        selfUserId: null,
        status: "active",
        occurredAt: new Date().toISOString(),
      });
      expect(flag).toHaveBeenCalled();
    } finally {
      flag.mockRestore();
      resetGateCache();
    }
    const row = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOne(AthleteFactRow, { athleteId: newcomer as never }),
    );
    expect(row).toBeNull();
    // The facts already on file are untouched; the next request copies the academy again.
    expect(
      await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        em.count(AthleteFactRow, {}),
      ),
    ).toBeGreaterThan(0);
  });
});

/*
 * Review of b4a748550 (2026-11-12): with the facts copy deleted at switch-off, "no facts" must
 * never be read as "consent withdrawn", and a real withdrawal made while off must still delete
 * the child's team replays.
 */
describe("community gate: while the facts copy is gone", () => {
  let W: CommunityWorld;
  const factCount = async () =>
    withTenant(await getOrm(), { tenantID: W.tenantId }, (em) => em.count(AthleteFactRow, {}));
  const postRow = async (id: string) =>
    withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(PostRow, { id: id as never }),
    );
  const peopleSays = () =>
    vi.spyOn(people, "athleteFacts").mockResolvedValue({
      athletes: [
        {
          athleteId: W.adam,
          scopePath: W.branch.path,
          firstName: "Adam",
          lastName: "Haddad",
          dateOfBirth: `${new Date().getUTCFullYear() - 9}-01-15`,
          photoConsent: true,
          selfUserId: null,
          status: "active",
          updatedAt: new Date().toISOString(),
          factsSeq: 1,
          teamPaths: [W.u10.path],
          enrolments: [{ id: "enr_recopy", path: W.u10.path }],
        },
      ],
    });

  beforeAll(async () => {
    W = await communityWorld("cmnofacts");
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await setCommunity(W.tenantId, null);
  });

  it("a member still let in after the purge sees no tagged post, and none is held for it", async () => {
    const tagged = await post(W.headCoach, W.u10.path, {
      taggedAthleteIds: [W.adam],
      body: "Tagged and published",
    });
    const plain = await post(W.headCoach, W.u10.path, { body: "Nobody tagged" });
    expect(await feedIds(W.guardian)).toContain(tagged.id);
    await setCommunity(W.tenantId, false, true);
    await vi.waitFor(async () => expect(await factCount()).toBe(0), { timeout: 8000 });
    // The academy is off, but this member is still answered "on": another instance's 30-second
    // cache, or a member's own override. The academy's own answer (no member) stays off.
    resetGateCache();
    // A member's answer is asked with the request's own caller (no options); the academy's own
    // answer with a synthetic one. Each is a store answer with the kill switch clear, as config's
    // moduleFlag gives it: the shared gate treats anything else as config being unreadable
    // (22d rounds 3 and 4) and, with nothing known after the reset, refuses the member too.
    const flag = vi.spyOn(config, "moduleFlag").mockImplementation(async (_req, opts) => ({
      on: opts === undefined,
      source: "store",
      killSwitch: "clear",
      academyOff: false,
    }));
    try {
      const seen = await feedIds(W.guardian);
      // Hidden for this request (no facts = no consent to show it) ...
      expect(seen).not.toContain(tagged.id);
      expect(seen).toContain(plain.id);
      // ... but nobody withdrew anything: it is not held and its media window has not started.
      expect(await postRow(tagged.id)).toMatchObject({
        state: "published",
        holdReason: null,
        mediaPurgeAt: null,
      });
      // Nothing was copied back for an academy that is off.
      expect(await factCount()).toBe(0);
    } finally {
      flag.mockRestore();
      resetGateCache();
    }
    // Back on: the facts are copied again and the post is there as before.
    const read = peopleSays();
    try {
      await setCommunity(W.tenantId, true);
      expect(await feedIds(W.guardian)).toContain(tagged.id);
      expect((await postRow(tagged.id)).state).toBe("published");
    } finally {
      read.mockRestore();
    }
  });

  it("consent withdrawn in the Consent Centre while switched off still deletes the team's replay", async () => {
    await setFacts(W, W.adam, { photoConsent: true });
    const live = await community.startLiveSession(
      {
        idempotencyKey: idem(),
        scopePath: W.u10.path,
        title: "Match",
        cameraExcludesConfirmed: true,
      },
      as(W.headCoach),
    );
    await community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.headCoach));
    expect(
      (await community.liveSession({ liveId: live.id }, as(W.guardian))).playback,
    ).not.toBeNull();
    const liveRow = async () =>
      withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        em.findOneOrFail(LiveRow, { id: live.id as never }),
      );
    const streamRef = (await liveRow()).streamRef;
    const tagged = await post(W.headCoach, W.u10.path, {
      taggedAthleteIds: [W.adam],
      body: "Tagged before the switch-off",
    });

    await setCommunity(W.tenantId, false);
    await vi.waitFor(async () => expect(await factCount()).toBe(0), { timeout: 8000 });
    expect((await liveRow()).replayPurgedAt).toBeNull();

    // The guardian says Photo "no". No facts are on file; people says which team the child is on.
    const read = peopleSays();
    try {
      await onConsentChanged({
        version: 1,
        dedupeKey: `consent:${W.adam}:photo:off`,
        tenantId: W.tenantId,
        athleteId: W.adam,
        kind: "photo",
        granted: false,
        occurredAt: new Date().toISOString(),
      });
      expect(read).toHaveBeenCalled();
      const gone = await liveRow();
      expect(gone.replayPurgedAt).not.toBeNull();
      expect(gone.replayAssetRef).toBeNull();
      expect(gone.replayUntil).toBeNull();
      expect(fakeVideo.calls.some((c) => c.op === "deleteStream" && c.ref === streamRef)).toBe(
        true,
      );
      // No facts copy was made for an academy that is off.
      expect(await factCount()).toBe(0);
      // L1: the child's published post is held too, as people's withdrawal does while off.
      expect(await postRow(tagged.id)).toMatchObject({
        state: "held",
        holdReason: "consent_withdrawn",
      });

      // Switched back on inside the replay window: the replay is not playable.
      await setCommunity(W.tenantId, true);
      const after = await community.liveSession({ liveId: live.id }, as(W.guardian));
      expect(after.playback).toBeNull();
    } finally {
      read.mockRestore();
    }
  });
});
