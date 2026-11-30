import { warn } from "encore.dev/log";

/*
 * Members' character avatars on read models other people see (apps/academorix/docs/src/internal/standards/ui.md, "Avatars"):
 * one call to identity's internal `memberAvatars` per response, never per row. A member without
 * a choice is absent and draws their default from the user id; when identity cannot answer the
 * list still loads and everyone draws their default. Preset ids only: no personal data.
 *
 * The caller passes `identity.memberAvatars` itself: Encore attributes a `~encore/clients` call
 * to the service whose file makes it, so a shared lib file can't make it.
 */

export interface MemberAvatar {
  style: string | null;
  head: string | null;
  skin: string | null;
  hair: string | null;
  expression: string | null;
  background: string | null;
  extras: string[];
}

export type MemberAvatarsCall = (req: {
  userIds: string[];
}) => Promise<{ avatars: { userId: string; avatar: MemberAvatar }[] }>;

/** user id → avatar for the members of `userIds` who chose one. No call for an empty list. */
export async function memberAvatarMap(
  userIds: readonly (string | null | undefined)[],
  ask: MemberAvatarsCall,
): Promise<Map<string, MemberAvatar>> {
  const ids = [...new Set(userIds.filter((id): id is string => typeof id === "string" && !!id))];
  if (ids.length === 0) return new Map();
  try {
    const { avatars } = await ask({ userIds: ids });
    return new Map(avatars.map((a) => [a.userId, a.avatar]));
  } catch (e) {
    warn("member avatars unavailable; drawing defaults", { error: String(e) });
    return new Map();
  }
}
