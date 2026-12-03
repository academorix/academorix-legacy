import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { communityKeys } from "../community";

/*
 * ACA-183: the community reads and the writes that carry a key and no audience are generated. The
 * reads keep the "community" root; the hooks that follow the stream pass their poll to the generated
 * read; the moderation queue and the DSL oversight are never kept once unused.
 */

const E = endpointSpecs.community;
const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

describe("generated community hooks", () => {
  it("every read keeps the community root, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    expect(reads.length).toBe(15);
    for (const s of reads) expect(endpointKey(s, {})[0]).toBe("community");
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });

  it("the keys the stream handlers invalidate are the generated read keys", () => {
    expect(communityKeys.post("pst_1")).toEqual(
      endpointKey(E.communityPostFor, { postId: "pst_1" }),
    );
    expect(communityKeys.comments("post", "pst_1")).toEqual(
      endpointKey(E.communityCommentsFor, { targetType: "post", targetId: "pst_1" }),
    );
    expect(communityKeys.stories()).toEqual(endpointKey(E.communityStoriesFor, {}));
    expect(communityKeys.live()).toEqual(endpointKey(E.liveSessionsFor, {}));
    // The list's key is not a prefix of a session's: a live frame refreshes both roots by hand.
    expect(endpointKey(E.liveSessionFor, { liveId: "liv_1" }).slice(0, 2)).toEqual([
      ...communityKeys.liveSessionRoot(),
    ]);
  });

  it("a write refreshes the community reads, the inbox and the audit log", () => {
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    // 12 + the post pin (community.setPostPin), stale since e2bfa14615 added it to the registry
    expect(writes.length).toBe(13);
    for (const w of writes)
      expect(invalidationKeys(w)).toEqual(
        expect.arrayContaining([["community"], ["notifications"], ["audit"]]),
      );
  });

  it("the moderation queue and the oversight are special category: never kept once unused", () => {
    for (const s of [E.moderationQueue, E.communityOversightFor, E.communityOversightPost])
      expect(s.specialCategory).toBe(true);
    expect(E.communityHome).not.toHaveProperty("specialCategory");
  });

  it("the stream-following reads take the caller's poll", () => {
    const gen = read("../../generated/hooks/community.ts");
    expect(gen.match(/extra: Pick<EndpointQueryOptions</g)?.length).toBe(3);
    expect(gen).toContain("...extra");
  });

  it("the hand file keeps the audience calls and the story view, each with a reason", () => {
    const src = read("../community.tsx");
    expect(src).toContain("Stays here, with its reason");
    for (const name of ["useCommunityFeed", "useCreatePost", "useSetFollow", "useViewStory"])
      expect(src).toContain(`export const ${name}`);
  });
});
