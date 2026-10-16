import { Topic } from "encore.dev/pubsub";

/**
 * `studio-sync-fanout` — the cross-instance hop for Live Board frames (spec 047, 4.2): Yjs
 * updates and awareness (cursor, selection, display name). Internal to studio-sync: its own
 * subscription writes each message into the shared-cache log every instance tails.
 *
 * @internal-queue — private to this service: no `version`, no other subscriber.
 */
export interface BoardFanoutV1 {
  room: string;
  seq: number;
  origin: string;
  payload: string;
}

export const boardFanout = new Topic<BoardFanoutV1>("studio-sync-fanout", {
  deliveryGuarantee: "at-least-once",
});
