import type { CommunityStoriesClient } from "#lib/contracts/community";

/*
 * The community stories client auto stories hand approved drafts to (services/platform/service-kit/contracts/
 * community.ts). The community service (spec 055) belongs to another session and does not exist yet,
 * so nothing is wired here: approving answers failed_precondition ("not available yet") and nothing
 * auto-posts. Tests install `community-fake.ts` with `wireCommunityStories`; when the community
 * service exists, wire its `createStoryDraft` here (through `~encore/clients`, AuthData on the call).
 */

let client: CommunityStoriesClient | null = null;

/** The wired client, or null while the community service doesn't exist. */
export const communityStories = (): CommunityStoriesClient | null => client;

/** Install a client (the community service when it exists; the fake in tests). */
export function wireCommunityStories(c: CommunityStoriesClient | null): void {
  client = c;
}

export const COMMUNITY_UNAVAILABLE =
  "Community stories aren't available yet: the draft stays in the queue until they are";
