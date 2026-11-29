import { Topic } from "encore.dev/pubsub";

export interface TrinketChangedV1 {
  version: 1;
  tenantId: string;
  trinketId: string;
}

export const trinketChanged = new Topic<TrinketChangedV1>("trinket-changed", {
  deliveryGuarantee: "at-least-once",
});
