import { beforeAll, describe, expect, it } from "vitest";
import { community, tenancy } from "~encore/clients";

import { code, dutyCoach } from "../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { acceptRules, communityWorld, post, type CommunityWorld } from "./test-world";

/*
 * Community spaces (ACA-881, CTO ruling 26 Nov): a space is a scope node the member can already
 * see, never an entity with its own membership. The list, the header, the space's feed and its
 * album answer only inside the caller's reach; a node outside it is `not_found`, and a space's
 * feed never returns a post the caller's feed would not.
 */

let W: CommunityWorld;
let A: CommunityWorld;
let u12Coach: AuthData;
const as = (authData: AuthData) => ({ authData });

const spaces = async (who: AuthData) =>
  (await community.communitySpaces(as(who))).spaces.map((s) => s.scopePath);
const spaceFeed = async (who: AuthData, scopePath: string) =>
  community.communityFeed({ scopePath }, as(who));
const feedIdsIn = async (who: AuthData, scopePath: string) =>
  (await spaceFeed(who, scopePath)).items.map((p) => p.id);

beforeAll(async () => {
  W = await communityWorld("cmspace");
  A = await communityWorld("cmspaceb");
  u12Coach = (await dutyCoach(W, "U12 Space Coach", W.u12)).auth;
  await acceptRules(u12Coach);
});

describe("the spaces a member may open", () => {
  it("an owner opens every node of the academy, in tree order", async () => {
    const list = await community.communitySpaces(as(W.owner));
    const paths = list.spaces.map((s) => s.scopePath);
    for (const p of [W.rootPath, W.branch.path, W.u10.path, W.u12.path]) expect(paths).toContain(p);
    expect([...paths].sort((x, y) => x.localeCompare(y))).toEqual(paths);
    const root = list.spaces.find((s) => s.scopePath === W.rootPath);
    expect(root).toMatchObject({ kind: "academy", parentPath: null, canPost: true });
    const u10 = list.spaces.find((s) => s.scopePath === W.u10.path);
    expect(u10).toMatchObject({ kind: "team", parentPath: W.branch.path });
  });

  it("a coach opens their team and the nodes above it, never another team", async () => {
    const paths = await spaces(W.headCoach);
    expect(paths).toEqual(expect.arrayContaining([W.rootPath, W.branch.path, W.u10.path]));
    expect(paths).not.toContain(W.u12.path);
    const mine = (await community.communitySpaces(as(W.headCoach))).spaces;
    expect(mine.find((s) => s.scopePath === W.u10.path)?.canPost).toBe(true);
    expect(mine.find((s) => s.scopePath === W.rootPath)?.canPost).toBe(false);
  });

  it("a guardian opens their child's team and the nodes above it, and posts nowhere by default", async () => {
    const list = (await community.communitySpaces(as(W.guardian))).spaces;
    const paths = list.map((s) => s.scopePath);
    expect(paths).toEqual(expect.arrayContaining([W.rootPath, W.u10.path]));
    expect(paths).not.toContain(W.u12.path);
    expect(list.every((s) => !s.canPost)).toBe(true);
  });

  it("says which spaces the member follows", async () => {
    await community.setFollow(
      { idempotencyKey: idem(), scopePath: W.u10.path, on: true },
      as(W.otherGuardian),
    );
    const list = (await community.communitySpaces(as(W.otherGuardian))).spaces;
    expect(list.find((s) => s.scopePath === W.u10.path)?.following).toBe(true);
    expect(list.find((s) => s.scopePath === W.rootPath)?.following).toBe(false);
  });
});

describe("one space", () => {
  it("names the nodes above and directly under it, inside the caller's reach", async () => {
    const branch = await community.communitySpace({ scopePath: W.branch.path }, as(W.owner));
    expect(branch.space).toMatchObject({ scopePath: W.branch.path, kind: "branch" });
    expect(branch.ancestors.map((s) => s.scopePath)).toEqual([W.rootPath]);
    expect(branch.children.map((s) => s.scopePath)).toEqual(
      expect.arrayContaining([W.u10.path, W.u12.path]),
    );
    expect(branch).toMatchObject({ canModerate: true, pinLimit: 3, pinnedCount: 0 });

    const forParent = await community.communitySpace({ scopePath: W.branch.path }, as(W.guardian));
    expect(forParent.children.map((s) => s.scopePath)).toEqual([W.u10.path]);
    expect(forParent).toMatchObject({ canModerate: false, pinnedCount: null });
  });

  it("a space outside the caller's reach is not_found, like one that doesn't exist", async () => {
    expect(await code(community.communitySpace({ scopePath: W.u12.path }, as(W.headCoach)))).toBe(
      "not_found",
    );
    expect(await code(community.communitySpace({ scopePath: W.u12.path }, as(W.guardian)))).toBe(
      "not_found",
    );
    expect(
      await code(community.communitySpace({ scopePath: `${W.rootPath}.nowhere` }, as(W.owner))),
    ).toBe("not_found");
  });

  it("refuses a path that is not a scope path", async () => {
    for (const bad of [" ", "a..b", "a.%", "x'y"])
      expect(await code(community.communitySpace({ scopePath: bad }, as(W.owner)))).toBe(
        "invalid_argument",
      );
    expect(await code(community.communityFeed({ scopePath: "a.%" }, as(W.owner)))).toBe(
      "invalid_argument",
    );
  });
});

describe("a space's feed never leaves the caller's grants", () => {
  it("keeps the node and what is under it, and nothing beside it", async () => {
    const u10 = await post(W.headCoach, W.u10.path, { body: "U10 space" });
    const u12 = await post(u12Coach, W.u12.path, { body: "U12 space" });
    const academy = await post(W.owner, W.rootPath, { body: "Academy space" });

    expect(await feedIdsIn(W.owner, W.u10.path)).toContain(u10.id);
    expect(await feedIdsIn(W.owner, W.u10.path)).not.toContain(u12.id);
    expect(await feedIdsIn(W.owner, W.u10.path)).not.toContain(academy.id);
    const branch = await feedIdsIn(W.owner, W.branch.path);
    expect(branch).toEqual(expect.arrayContaining([u10.id, u12.id]));
    expect(branch).not.toContain(academy.id);
    expect(await feedIdsIn(W.owner, W.rootPath)).toEqual(
      expect.arrayContaining([u10.id, u12.id, academy.id]),
    );
  });

  it("a member asking for a space outside their reach gets none of its posts", async () => {
    const u12 = await post(u12Coach, W.u12.path, { body: "U12 only" });
    for (const who of [W.headCoach, W.coach, W.guardian, W.otherGuardian, W.teen]) {
      expect(await feedIdsIn(who, W.u12.path)).toEqual([]);
      expect(await feedIdsIn(who, W.branch.path)).not.toContain(u12.id);
      expect(await feedIdsIn(who, W.rootPath)).not.toContain(u12.id);
      expect((await spaceFeed(who, W.u12.path)).pinned).toEqual([]);
    }
  });

  it("another academy's space reads as nothing, and its header as not_found", async () => {
    const theirs = await post(A.owner, A.rootPath, { body: "Academy A" });
    expect(await feedIdsIn(W.owner, A.rootPath)).toEqual([]);
    expect(await code(community.communitySpace({ scopePath: A.rootPath }, as(W.owner)))).toBe(
      "not_found",
    );
    expect((await community.communityAlbum({ scopePath: A.rootPath }, as(W.owner))).photos).toEqual(
      [],
    );
    expect(await spaces(W.owner)).not.toContain(A.rootPath);
    expect(await feedIdsIn(A.owner, A.rootPath)).toContain(theirs.id);
  });

  it("tenancy names only the caller's own academy's nodes, whatever paths are asked for", async () => {
    const foreign = await tenancy.scopeNodes(
      { at: [A.rootPath, A.u10.path], under: [A.rootPath] },
      as(W.owner),
    );
    expect(foreign.nodes).toEqual([]);
    const own = await tenancy.scopeNodes({ at: [W.rootPath], under: [W.branch.path] }, as(W.owner));
    expect(own.nodes.map((n) => n.path)).toEqual(
      expect.arrayContaining([W.rootPath, W.branch.path, W.u10.path, W.u12.path]),
    );
    expect(own.nodes.every((n) => n.path === W.rootPath || n.path.startsWith(W.branch.path))).toBe(
      true,
    );
    const u10 = own.nodes.find((n) => n.path === W.u10.path);
    expect(u10).toMatchObject({ type: "team", root: false });
    expect(own.nodes.find((n) => n.path === W.rootPath)?.root).toBe(true);
    expect(await code(tenancy.scopeNodes({ at: ["a.%"], under: [] }, as(W.owner)))).toBe(
      "invalid_argument",
    );
  });
});
