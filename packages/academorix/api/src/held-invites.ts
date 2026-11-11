import type { Id } from "@academorix/domain";

/*
 * Held family invites (backlog V6): while an academy is not live every family invite is held;
 * Mark live sends them, and "Send invites now" sends them on request.
 *
 *   heldInviteCount  GET  /people/invites/held-count  (how many wait; the server says who may send)
 *   sendHeldInvites  POST /people/invites/send-held   (≤ 100 per call; repeat while `remaining` > 0)
 */

interface Idempotent {
  idempotencyKey: string;
}

export interface HeldInviteCount {
  /** Held invites for children the caller manages guardians of. */
  held: number;
  /** The caller may send them: the server's answer, never recomputed on the client. */
  canSend: boolean;
  /** The academy is live: new invites go out at once; false: they are held until Mark live. */
  live: boolean;
}

export interface HeldInvitesApi {
  heldInviteCount(): Promise<HeldInviteCount>;
  /** `athleteIds` narrows it to some children. */
  sendHeldInvites(
    input: Idempotent & { athleteIds?: readonly Id<"athlete">[] },
  ): Promise<{ sent: number; remaining: number }>;
}
