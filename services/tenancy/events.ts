import { Topic } from "encore.dev/pubsub";

/*
 * `tenancy.scope-changed` v1. Services that denormalise `scope_path` (iam grants, and every
 * product table that belongs to a node) subscribe and rewrite paths on `moved`.
 */
export interface ScopeChangedV1 {
  version: 1;
  tenantId: string;
  scopeId: string;
  kind: "created" | "activated" | "renamed" | "moved" | "archived";
  type: string;
  path: string;
  /** Set on `moved`: every path under `oldPath` now sits under `path`. */
  oldPath: string | null;
  occurredAt: string;
}

export const scopeChanged = new Topic<ScopeChangedV1>("scope-changed", {
  deliveryGuarantee: "at-least-once",
});
