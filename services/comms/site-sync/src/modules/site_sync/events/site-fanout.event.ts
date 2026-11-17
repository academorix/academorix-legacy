// Academorix file contract:
// Purpose: Declares the internal site-sync-fanout topic and its message shape, the cross-instance hop for Yjs updates, awareness and snapshot results.
// Boundary: what site-fanout.event declares and nothing the rest of the site_sync module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { Topic } from "encore.dev/pubsub";

/*
 * `site-sync-fanout` — the cross-instance hop for the website's shared draft (plan
 * sites-builder §18): Yjs updates, awareness (display name, the selected section id) and snapshot
 * results. Internal to site-sync: its own subscription writes each message into the shared-cache
 * log every instance tails (`lib/realtime/relay.ts`).
 */
export interface SiteFanoutV1 {
  room: string;
  seq: number;
  origin: string;
  payload: string;
}

/** @internal-job — only this service publishes and subscribes; exempt from event versioning. */
export const siteFanout = new Topic<SiteFanoutV1>("site-sync-fanout", {
  deliveryGuarantee: "at-least-once",
});
