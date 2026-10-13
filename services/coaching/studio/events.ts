import { Topic } from "encore.dev/pubsub";

/*
 * `studio.record-changed` v1 — one message per successful write to a versioned Studio record
 * (board, session plan, lineup). Presence forwards it to the record's Room as `record_changed`
 * so other Participants are offered "Reload" (spec 047, criterion 2.6).
 *
 * No content: the record's id, its new version and who wrote it (a display name — shown to
 * people already admitted to the Room). `dedupeKey` makes redelivery safe.
 */
export interface RecordChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  recordType: "board" | "plan" | "lineup";
  recordId: string;
  recordVersion: number;
  byUserId: string;
  byName: string;
  occurredAt: string;
}

export const recordChanged = new Topic<RecordChangedV1>("studio-record-changed", {
  deliveryGuarantee: "at-least-once",
});
