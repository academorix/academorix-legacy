/*
 * Held family invites (held-invites.ts). `useHeldInviteCount` is the server's answer (how many
 * wait, `canSend`, `live`). "Send invites now" is `useSendHeldFamilyInvites` (history-import.tsx;
 * one call sends up to 100: call again while `remaining` is above zero).
 *
 * Generated (F15): the hook comes from `generated/hooks/invites.ts` (`pnpm gen:hooks`); this file
 * keeps the names screens import. The query key is `["invites", "held-count", {}]`: it still
 * starts with `heldInviteKeys.count`, so a refresh by that prefix reaches it.
 */

export { useHeldInviteCount } from "../generated/hooks/invites";

export const heldInviteKeys = { count: ["invites", "held-count"] as const };
