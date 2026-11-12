import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { fromPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { community, config } from "~encore/clients";

import { careWorld, code, type CareWorld } from "../../care/safety/test-world";
import type { AuthData } from "../../lib/auth-data";
import { authAs, idem } from "../../lib/testing";
import { AthleteFactRow, PostRow } from "./entities";
import { gateKey, resetGateCache } from "./gate";
import { onGrantChanged } from "./lifecycle";
import { getOrm } from "./orm";
import { communityWorld, post, setFacts, type CommunityWorld } from "./test-world";

/*
 * The release gate, at the service level (PR 874 review: finding 9, finding 10, release-gate
 * item 9). With the `community` module off for an academy, every exposed endpoint refuses with
 * `failed_precondition` before it reads or writes anything, and the subscriptions copy nothing
 * for an academy that never had it on.
 */

const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };

async function setCommunity(tenantId: string, value: boolean | null) {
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
  resetGateCache();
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
