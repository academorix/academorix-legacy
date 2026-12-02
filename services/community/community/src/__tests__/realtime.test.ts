import { beforeAll, describe, expect, it, vi } from "vitest";
import { community, tenancy } from "~encore/clients";

import { GAP_MS } from "#lib/realtime/relay";
import { idem } from "#lib/testing";
import { staffPathsOf } from "../modules/access/services/context.service";
import { hub as realHub, relay as realRelay } from "../modules/realtime/listeners/fanout.listener";
import type { CommunityEvent, CommunityFrame } from "../modules/realtime/functions/hub.function";
import { setup, viewerOf } from "./realtime-testing";
import { communityWorld, post, type CommunityWorld } from "./test-world";

/*
 * Who hears a realtime notice. The hub tests drive `CommunityHub` with a fake relay (no cache, no
 * topic); the last suite opens connections on this instance's real hub and calls the endpoints,
 * so it covers the publish calls too. Frames carry ids only.
 */

const T1 = "ten_01JTENANTONE00000000000000";
const T2 = "ten_01JTENANTTWO00000000000000";
const U1 = "usr_01JUSER1000000000000000000";
const U2 = "usr_01JUSER2000000000000000000";
const U3 = "usr_01JUSER3000000000000000000";
const AUTHOR = "usr_01JAUTHOR00000000000000000";
const POST = "cpo_01JPOST00000000000000000000";
const TEAM = "a.b.u10";
const OTHER_TEAM = "a.b.u12";

const event = (over: Partial<CommunityEvent> = {}): CommunityEvent => ({
  kind: "comment",
  targetType: "post",
  targetId: POST,
  audiencePath: TEAM,
  authorUserId: AUTHOR,
  taggedAthleteIds: [],
  at: "2026-10-15T10:00:00.000Z",
  ...over,
});

describe("CommunityHub", () => {
  it("tells a member of the audience, not one outside it, nor another academy's member", async () => {
    const { hub, inbox, connect } = setup();
    await connect("staff", T1, U1, viewerOf(U1, { staffPaths: ["a.b"] }));
    await connect("family", T1, U2, viewerOf(U2, { familyPaths: [TEAM] }));
    await connect("outside", T1, U3, viewerOf(U3, { familyPaths: [OTHER_TEAM] }));
    await connect("other-academy", T2, U1, viewerOf(U1, { staffPaths: ["a.b"] }));

    await hub.publish(T1, event());

    expect(inbox.get("staff")).toHaveLength(1);
    expect(inbox.get("family")).toHaveLength(1);
    expect(inbox.get("outside")).toHaveLength(0);
    expect(inbox.get("other-academy")).toHaveLength(0);
  });

  it("frames carry ids only", async () => {
    const { hub, inbox, connect } = setup();
    await connect("a", T1, U1, viewerOf(U1, { staffPaths: ["a"] }));
    await hub.publish(T1, event({ kind: "reaction" }));
    expect(inbox.get("a")![0]).toEqual({
      t: "reaction",
      targetType: "post",
      targetId: POST,
      at: "2026-10-15T10:00:00.000Z",
    });
  });

  it("a guardian of a tagged athlete hears about a post outside their teams", async () => {
    const { hub, inbox, connect } = setup();
    await connect("tagged", T1, U1, viewerOf(U1, { childIds: ["ath_1"] }));
    await connect("other", T1, U2, viewerOf(U2, { childIds: ["ath_2"] }));
    await hub.publish(T1, event({ kind: "post", taggedAthleteIds: ["ath_1"] }));
    expect(inbox.get("tagged")).toHaveLength(1);
    expect(inbox.get("other")).toHaveLength(0);
  });

  it("a held post is announced to its author only; a blocked member's activity is not", async () => {
    const { hub, inbox, connect } = setup();
    await connect("author", T1, AUTHOR, viewerOf(AUTHOR, { staffPaths: ["a"] }));
    await connect("staff", T1, U1, viewerOf(U1, { staffPaths: ["a"] }));
    await connect(
      "blocker",
      T1,
      U2,
      viewerOf(U2, { staffPaths: ["a"], blockedUserIds: new Set([U3]) }),
    );

    await hub.publish(T1, event({ kind: "post", onlyUserIds: [AUTHOR] }));
    expect(inbox.get("author")).toHaveLength(1);
    expect(inbox.get("staff")).toHaveLength(0);

    await hub.publish(T1, event({ byUserId: U3 }));
    expect(inbox.get("blocker")).toHaveLength(0);
    expect(inbox.get("staff")).toHaveLength(1);
  });

  it("ignores a malformed event and one naming another tenant", async () => {
    const { hub, inbox, connect } = setup();
    await connect("a", T1, U1, viewerOf(U1, { staffPaths: ["a"] }));
    hub.deliver(T1, 1, { kind: "comment" });
    hub.deliver(T1, 2, { ...event(), tenantId: T2 });
    expect(inbox.get("a")).toHaveLength(0);
  });

  it("watches a tenant from the current head and stops when the last connection closes", async () => {
    const { relay, hub, connect } = setup();
    relay.heads.set(T1, 41);
    await connect("a", T1, U1);
    await connect("b", T1, U2);
    expect(relay.watching.get(T1)).toBe(42);
    expect(relay.rewound).toContainEqual([T1, 41]);
    hub.close("a");
    expect(relay.watching.has(T1)).toBe(true);
    hub.close("b");
    expect(relay.watching.has(T1)).toBe(false);
    expect(hub.size(T1)).toBe(0);
  });
});

/* Review 2026-11-12, F6: switching the community off for an academy ends its open streams. */
describe("CommunityHub.closeTenant", () => {
  it("ends every connection of that tenant, on this and on any other instance, and no other tenant's", async () => {
    const { hub, relay } = setup();
    const ended: string[] = [];
    const open = (id: string, tenantID: string) =>
      hub.open({
        id,
        viewer: { tenantID, userID: `usr_${id}`, view: viewerOf(`usr_${id}`) },
        send: () => undefined,
        end: () => ended.push(id),
      });
    await open("a1", "tenant-a");
    await open("a2", "tenant-a");
    await open("b1", "tenant-b");
    await hub.closeTenant("tenant-a");
    expect(ended.sort()).toEqual(["a1", "a2"]);
    expect(hub.size("tenant-a")).toBe(0);
    expect(hub.size("tenant-b")).toBe(1);

    // Another instance hears it through the relay only (`deliver`).
    await open("a3", "tenant-a");
    hub.deliver("tenant-a", 99, { control: "close", at: new Date().toISOString() });
    expect(ended).toContain("a3");
    expect(hub.size("tenant-a")).toBe(0);
    expect(relay.watching.has("tenant-a")).toBe(false);
    // A close for one tenant is never a frame for anyone.
    expect(hub.size("tenant-b")).toBe(1);
  });
});

describe("community realtime through the endpoints", () => {
  let W: CommunityWorld;
  let X: CommunityWorld;
  const inbox = new Map<string, CommunityFrame[]>();
  // The viewer snapshot the stream handler takes from `run` (staff grants, family teams),
  // built here from the world: `run` needs a request, which a test has none of.
  const listen = async (
    name: string,
    w: CommunityWorld,
    who: CommunityWorld["owner"],
    familyPaths: string[] = [],
  ) => {
    const view = viewerOf(who.userID, { staffPaths: staffPathsOf(who), familyPaths });
    inbox.set(name, []);
    await realHub.open({
      id: name,
      viewer: { tenantID: w.tenantId, userID: who.userID, view },
      send: (f) => inbox.get(name)!.push(f),
    });
  };

  // A notice reaches this instance's sockets as it is published, but the relay holds one back
  // behind an unfilled sequence gap (up to GAP_MS) and only the subscription's tail pass frees
  // it. A loaded full suite looked at the inbox first and read it empty (ACA-2906), so tail the
  // room as the subscription does and wait until the frames are in.
  const heard = (name: string, types: string[]) =>
    vi.waitFor(
      async () => {
        await realRelay.tick();
        expect(inbox.get(name)!.map((f) => f.t)).toEqual(types);
      },
      { timeout: GAP_MS + 2_000, interval: 100 },
    );

  beforeAll(async () => {
    W = await communityWorld("cmrt");
    X = await communityWorld("cmrtx");
    // An academy post on the U12 team: U10's coach and guardians are the same academy, not the audience.
    await listen("owner", W, W.owner);
    await listen("u10coach", W, W.coach);
    await listen("u10guardian", W, W.guardian, [W.u10.path]);
    await listen("other-academy-owner", X, X.owner);
  });

  it("a comment reaches the audience of the post, nobody else", async () => {
    const p = await post(W.owner, W.u12.path, { body: "U12 only" });
    for (const v of inbox.values()) v.length = 0;
    const c = await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, body: "Great" },
      { authData: W.owner },
    );
    expect(c.state).toBe("published");
    expect(inbox.get("owner")).toEqual([
      expect.objectContaining({ t: "comment", targetType: "post", targetId: p.id }),
    ]);
    expect(inbox.get("u10coach")).toEqual([]);
    expect(inbox.get("u10guardian")).toEqual([]);
    expect(inbox.get("other-academy-owner")).toEqual([]);
    // Ids only: nothing of the text, the name or the emoji is in a frame.
    expect(JSON.stringify(inbox.get("owner"))).not.toContain("Great");
  });

  it("a reaction, a new post and a team post reach those who can see them", async () => {
    const p = await post(W.owner, W.u10.path, { body: "U10 news" });
    expect(inbox.get("u10guardian")!.map((f) => f.t)).toContain("post");
    for (const v of inbox.values()) v.length = 0;
    await community.setReaction(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, emoji: "👏" },
      { authData: W.guardian },
    );
    await heard("u10coach", ["reaction"]);
    expect(inbox.get("other-academy-owner")).toEqual([]);
    for (const f of inbox.get("u10coach")!) expect(JSON.stringify(f)).not.toContain("👏");
  });

  it("the sport of a team shows on its posts and not on an academy post", async () => {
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
    const teamPost = await post(W.owner, W.u10.path, { body: "Football" });
    expect(teamPost.audience).toMatchObject({ kind: "team", sportKey: "football" });
    const academyPost = await post(W.owner, W.rootPath, { body: "Everyone" });
    expect(academyPost.audience.sportKey).toBeNull();
    const again = await community.communityPost({ postId: teamPost.id }, { authData: W.guardian });
    expect(again.audience.sportKey).toBe("football");
  });
});
