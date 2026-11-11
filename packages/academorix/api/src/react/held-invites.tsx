import { useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/*
 * Held family invites (held-invites.ts). `useHeldInviteCount` is the server's answer (how many
 * wait, `canSend`, `live`); `useSendHeldInvites` is "Send invites now" (one call sends up to 100:
 * call again while `remaining` is above zero).
 */

export const heldInviteKeys = { count: ["invites", "held-count"] as const };

export const useHeldInviteCount = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: heldInviteKeys.count,
    queryFn: () => api.heldInviteCount(),
    enabled,
  });
};
/** "Send invites now": refreshes the held count, the chase list and the athletes. */
export const useSendHeldInvites = () => usePageWrite("sendHeldInvites", ["invites", "athletes"]);
