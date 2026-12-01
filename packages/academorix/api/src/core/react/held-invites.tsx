import { endpointKeys } from "../generated/query-keys";

/*
 * Held family invites (held-invites.ts). `useHeldInviteCount` is the server's answer (how many
 * wait, `canSend`, `live`). "Send invites now" is `useSendHeldFamilyInvites` (history-import.tsx;
 * one call sends up to 100: call again while `remaining` is above zero).
 *
 * Generated (ACA-183): the read comes from `generated/hooks/held-invites.ts` (`pnpm gen:hooks`;
 * resource "heldInvites" in services/endpoints.json, the "held-invites" domain of
 * hooks.config.json). It keeps the "invites" key root, so a family-invite write still refreshes it.
 * Nothing here is hand-written.
 */

export const heldInviteKeys = { count: endpointKeys.heldInvites.heldInviteCount() };

export { useHeldInviteCount } from "../generated/hooks/held-invites";
