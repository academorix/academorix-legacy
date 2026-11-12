import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { fromPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { community, config, people } from "~encore/clients";

import { careWorld, code, type CareWorld } from "../../care/safety/test-world";
import type { AuthData } from "../../lib/auth-data";
import { authAs, idem } from "../../lib/testing";
import { AthleteFactRow, PostRow } from "./entities";
import { gateKey, resetGateCache } from "./gate";
import { onFlagOverrideChanged, onGrantChanged } from "./lifecycle";
import { getOrm } from "./orm";
import { communityWorld, post, setFacts, type CommunityWorld } from "./test-world";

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

/** Every exposed endpoint, called with a well-formed request. */
function everyEndpoint(
  W: CommunityWorld,
  postId: string,
): Record<string, (a: AuthData) => Promise<unknown>> {
  const k = () => idem();
  return {
    communityHome: (a) => community.communityHome(as(a)),
    communityFeed: (a) => community.communityFeed({}, as(a)),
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
  };
}

/**
 * The one exposed endpoint that answers while the module is off: what the academy still needs
 * before it can be switched on (two settings exist or not; no community content).
 */
const OPEN_WHILE_OFF = new Set(["communityReadiness"]);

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
  walk(__dirname);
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
    const stream = readFileSync(join(__dirname, "stream.ts"), "utf8");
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

  it("switching it off deletes the facts and keeps the posts; back on, the next request copies them again", async () => {
    const p = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.adam], body: "Kept" });
    expect(await factCount()).toBeGreaterThan(0);
    // The coach's "on" is cached (30 s); switching off must not let their next request copy
    // the facts straight back.
    await community.communityTaggable({ scopePath: W.u10.path }, as(W.headCoach));
    await setCommunity(W.tenantId, false, true);
    await vi.waitFor(async () => expect(await factCount()).toBe(0), { timeout: 8000 });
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
