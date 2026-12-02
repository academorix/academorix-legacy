import type { CommunityPostView, CommunitySpace } from "@academorix/api";

/*
 * The plain logic behind a space's page, its pins and the blocked list (ACA-881), kept out of the
 * components so it is tested on its own. Nothing here decides a permission: every `can*` is the
 * server's answer and is only read.
 */

/** A space's page: the address carries the scope path only, never a name. */
export const spaceHref = (scopePath: string) =>
  `/communication/community/spaces/${encodeURIComponent(scopePath)}`;

/** How long a pin lasts: a short fixed list, never a free date (the server's limit is 30 days). */
export const PIN_LENGTHS = ["forever", "day", "days3", "week", "weeks2", "month"] as const;
export type PinLength = (typeof PIN_LENGTHS)[number];

const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS: Record<Exclude<PinLength, "forever">, number> = {
  day: 1,
  days3: 3,
  week: 7,
  weeks2: 14,
  month: 30,
};

/** When a pin of `length` ends, from `now`; null = until unpinned. */
export function pinEnd(length: PinLength, now: Date): string | null {
  if (length === "forever") return null;
  return new Date(now.getTime() + DAYS[length] * DAY_MS).toISOString();
}

/** A picker's answer as a pin length, or null for anything else. */
export const pinLengthOf = (id: string | null): PinLength | null =>
  PIN_LENGTHS.find((l) => l === id) ?? null;

/** The menu's pin entry for a post: pin, unpin, or none when the server says the caller may not. */
export function pinActionOf(
  post: Pick<CommunityPostView, "canPin" | "pinned">,
): "pin" | "unpin" | null {
  if (!post.canPin) return null;
  return post.pinned ? "unpin" : "pin";
}

/** Undoing an unpin pins again with the end it had, while that end is still ahead. */
export function repinUntil(
  post: Pick<CommunityPostView, "pinnedUntil">,
  now: Date,
): string | undefined {
  return post.pinnedUntil && new Date(post.pinnedUntil) > now ? post.pinnedUntil : undefined;
}

/** How deep a space sits under the top of the member's own list (by its listed parents). */
export function spaceDepth(
  space: Pick<CommunitySpace, "parentPath">,
  byPath: ReadonlyMap<string, Pick<CommunitySpace, "parentPath">>,
): number {
  let depth = 0;
  let up = space.parentPath;
  const seen = new Set<string>();
  while (up && !seen.has(up)) {
    seen.add(up);
    depth++;
    up = byPath.get(up)?.parentPath ?? null;
  }
  return depth;
}
