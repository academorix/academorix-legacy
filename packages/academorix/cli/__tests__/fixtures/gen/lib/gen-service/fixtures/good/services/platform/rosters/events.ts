import { Topic } from "encore.dev/pubsub";

export const rosterNoted = new Topic<{ id: string }>("roster-noted", {
  deliveryGuarantee: "at-least-once",
});
