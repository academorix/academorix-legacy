import {
  COMMUNITY_STORY_EXPIRY_HOURS,
  createStoryDraftProblem,
  type CommunityStoriesClient,
  type CreateStoryDraftRequest,
  type CreateStoryDraftResponse,
} from "./community";

/*
 * A local stand-in for the community service's `createStoryDraft` (community.ts), for tests only.
 * It checks every request against the contract (a broken request throws, so a test fails loudly),
 * keeps one story per idempotency key, and records each call for assertions.
 */
export interface CommunityFake extends CommunityStoriesClient {
  calls: CreateStoryDraftRequest[];
  /** The tenant each call carried (from its AuthData, never the body). */
  tenants: (string | null)[];
  /** Make the next calls fail (community down). */
  failWith: Error | null;
  reset(): void;
}

export function communityFake(now: () => Date = () => new Date()): CommunityFake {
  const byKey = new Map<string, CreateStoryDraftResponse>();
  let n = 0;
  const fake: CommunityFake = {
    calls: [],
    tenants: [],
    failWith: null,
    reset() {
      fake.calls.length = 0;
      fake.tenants.length = 0;
      fake.failWith = null;
      byKey.clear();
    },
    async createStoryDraft(req, ctx) {
      fake.calls.push(structuredClone(req));
      fake.tenants.push(ctx.authData.tenantID);
      if (fake.failWith) throw fake.failWith;
      const problem = createStoryDraftProblem(req);
      if (problem) throw new Error(`community contract: ${problem}`);
      const seen = byKey.get(req.idempotencyKey);
      if (seen) return seen;
      const res: CreateStoryDraftResponse = {
        storyId: `cst_fake_${++n}`,
        status: "published",
        expiresAt: new Date(
          now().getTime() + COMMUNITY_STORY_EXPIRY_HOURS * 3_600_000,
        ).toISOString(),
      };
      byKey.set(req.idempotencyKey, res);
      return res;
    },
  };
  return fake;
}
