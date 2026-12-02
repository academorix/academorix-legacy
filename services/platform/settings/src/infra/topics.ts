import { Topic } from "encore.dev/pubsub";

/*
 * settings' events.
 *
 * `settings-changed` v1 — a Setting Value was written or reset. Consuming services drop their
 * cached Effective Sets for `tenantId` (null = a platform value: drop every tenant) and refetch
 * (`services/platform/service-kit/settings-client.ts`). The payload never carries a value — a secret's or any
 * other (spec 049, Requirement 5.4).
 */
export interface SettingsChangedV1 {
  version: 1;
  dedupeKey: string;
  /** ten_…; null for a platform-scope value. */
  tenantId: string | null;
  scope: "platform" | "tenant" | "node" | "user";
  /** scp_… for a node, usr_… for a user, null otherwise. */
  ref: string | null;
  key: string;
  /** settings_seq of the write — the new Effective Set version for every chain containing it. */
  seq: number;
  occurredAt: string;
}

export const settingsChanged = new Topic<SettingsChangedV1>("settings-changed", {
  deliveryGuarantee: "at-least-once",
});
