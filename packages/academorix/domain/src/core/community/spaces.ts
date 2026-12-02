/*
 * Community spaces, pinned posts and poster posts (ACA-881, CTO ruling 26 Nov).
 *
 * A space is a scope node the member can already see (the academy, a branch or a team), never a
 * new entity with its own membership: who sees a post in a space is the feed's own grant rule
 * (`communityVisible`), so a space can never widen who sees a child's post.
 *
 * A moderator of a space may pin up to `COMMUNITY_PINS_PER_SPACE` published posts on that node,
 * for a while or until unpinned. A poster post is a staff post with a short headline, shown large.
 */

import { communityAudienceReaches, communityAudienceReachesFamily } from "./rules";

/** At most this many posts are pinned on one space at a time. */
export const COMMUNITY_PINS_PER_SPACE = 3;
/** A pin with an end date ends at most this many days from now. */
export const COMMUNITY_PIN_MAX_DAYS = 30;
/** A poster's headline, in characters. */
export const COMMUNITY_POSTER_TITLE_CHARS = 80;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whether a pin is in force now: pinned, and its end (if any) still ahead. */
export function communityPinActive(
  p: { pinnedAt: Date | null; pinnedUntil: Date | null },
  now: Date,
): boolean {
  return p.pinnedAt !== null && (p.pinnedUntil === null || p.pinnedUntil > now);
}

export interface CommunityPinInput {
  /** The caller holds `community.moderate` on the post's own node. */
  moderates: boolean;
  kind: string;
  state: string;
  isShare: boolean;
  /** Pins in force on the same node, this post left out. */
  pinnedHere: number;
  /** When the pin ends; null = until a moderator unpins it. */
  until: Date | null;
  now: Date;
}

/** Why a post can't be pinned, as a sentence; null when it can. */
export function communityPinRefusal(input: CommunityPinInput): string | null {
  if (!input.moderates) return "Only a moderator of this space can pin posts";
  if (input.kind !== "post") return "Only a post can be pinned";
  if (input.isShare) return "A shared post can't be pinned";
  if (input.state !== "published") return "Only a published post can be pinned";
  if (input.until !== null) {
    if (input.until <= input.now) return "Pick an end date in the future";
    if (input.until.getTime() - input.now.getTime() > COMMUNITY_PIN_MAX_DAYS * DAY_MS)
      return `A pin lasts at most ${COMMUNITY_PIN_MAX_DAYS} days`;
  }
  if (input.pinnedHere >= COMMUNITY_PINS_PER_SPACE)
    return `This space already has ${COMMUNITY_PINS_PER_SPACE} pinned posts. Unpin one first`;
  return null;
}

/**
 * A poster headline after trimming, or a refusal. Only staff who may post on the audience make a
 * poster; an empty headline is no poster.
 */
export function communityPosterTitle(
  raw: string | null | undefined,
  input: { staff: boolean; kind: string; isShare: boolean },
): { title: string | null } | { error: string } {
  const title = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!title) return { title: null };
  if (!input.staff) return { error: "Only staff can post a poster" };
  if (input.kind !== "post" || input.isShare)
    return { error: "A story or a shared post can't be a poster" };
  if (title.length > COMMUNITY_POSTER_TITLE_CHARS)
    return { error: `Keep the headline under ${COMMUNITY_POSTER_TITLE_CHARS} characters` };
  return { title };
}

export type CommunitySpaceKind = "academy" | "branch" | "team";

/** Every prefix of each path: the nodes at and above it. */
export function communityPathsAbove(paths: readonly string[]): string[] {
  const out = new Set<string>();
  for (const p of paths) {
    const parts = p.split(".");
    for (let i = 1; i <= parts.length; i++) out.add(parts.slice(0, i).join("."));
  }
  return [...out];
}

/**
 * The spaces a member may open: staff see the nodes at and under their staff grants and the
 * nodes above them; a family sees its own athletes' nodes and the nodes above. The same reach as
 * the feed (`communityVisible`), so a space never shows a post the feed would not.
 */
export function communitySpaceQuery(viewer: {
  staffPaths: readonly string[];
  familyPaths: readonly string[];
}): { at: string[]; under: string[] } {
  return {
    at: communityPathsAbove([...viewer.staffPaths, ...viewer.familyPaths]),
    under: [...new Set(viewer.staffPaths)],
  };
}

/**
 * Whether a member may open one space: the same reach as the feed's audience rule. Staff open the
 * nodes at, under and above their staff grants; a family the nodes of its own athletes and above.
 * A space outside it answers `not_found` (no existence leak).
 */
export function communitySpaceVisible(
  viewer: { staffPaths: readonly string[]; familyPaths: readonly string[] },
  path: string,
): boolean {
  return (
    communityAudienceReaches(path, viewer.staffPaths) ||
    communityAudienceReachesFamily(path, viewer.familyPaths)
  );
}

/** A scope path as tenancy writes it: labels of letters, digits and `_`, joined by dots. */
export const COMMUNITY_SPACE_PATH = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/;
