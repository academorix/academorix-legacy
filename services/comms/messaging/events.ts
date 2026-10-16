import { Topic } from "encore.dev/pubsub";

<<<<<<< HEAD
/*
=======
/**
>>>>>>> run/integration
 * `messaging-fanout` — the cross-instance hop for messaging events. Internal to messaging:
 * only messaging publishes and subscribes. The subscription writes each message into the
 * shared-cache room log every instance tails (`lib/realtime/relay.ts`). Room = the tenant id.
 * Payload = ids only (thread, message), never a body, subject, name or attachment.
<<<<<<< HEAD
=======
 *
 * @internal-queue — private to this service: no `version`, no other subscriber.
>>>>>>> run/integration
 */

export interface MessagingFanoutV1 {
  room: string;
  seq: number;
  origin: string;
  payload: string;
}

export const messagingFanout = new Topic<MessagingFanoutV1>("messaging-fanout", {
  deliveryGuarantee: "at-least-once",
});
