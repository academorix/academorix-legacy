// Academorix file contract:
// Purpose: Declares the internal studio-sync-fanout topic that carries Live Board frames between instances.
// Boundary: what board-fanout.event declares and nothing the rest of the studio_sync module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { Topic } from "encore.dev/pubsub";

/*
 * `studio-sync-fanout` — the cross-instance hop for Live Board frames (spec 047, 4.2): Yjs
 * updates and awareness (cursor, selection, display name). Internal to studio-sync: its own
 * subscription writes each message into the shared-cache log every instance tails.
 */
export interface BoardFanoutV1 {
  room: string;
  seq: number;
  origin: string;
  payload: string;
}

/** @internal-job — only this service publishes and subscribes; exempt from event versioning. */
export const boardFanout = new Topic<BoardFanoutV1>("studio-sync-fanout", {
  deliveryGuarantee: "at-least-once",
});
