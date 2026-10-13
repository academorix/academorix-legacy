/*
 * settings' wire types (the generated client mirrors these). Values only — never a UI
 * description: what to render comes from the build-time Form Metadata (rule R7).
 */

export interface LockWire {
  scope: string;
  ref: string | null;
}

export interface SecretStatusWire {
  set: boolean;
  setAt: string | null;
  setBy: string | null;
}

export interface EffectiveEntryWire {
  key: string;
  /** JSON value; null for a secret (see `secret`) or a pii value the caller may not read. */
  value: unknown;
  /** platform | plan | tenant | node | user | default */
  source: string;
  /** scp_… for a node, usr_… for a user, null otherwise. */
  sourceRef: string | null;
  /** The enforced scope above that locks this key, when there is one. */
  locked: LockWire | null;
  /** A stricter-only value here was less strict than its parent and the parent's applies. */
  clamped: boolean;
  /** The academy's plan lacks the key's gate: the default applies and writes are refused. */
  planBlocked: boolean;
  /** The plan the key needs, when gated. */
  planGate: string | null;
  /** The caller may write this key at the requested scope. */
  editable: boolean;
  /** A value is stored at the requested scope (the "Overridden" badge; reset offered). */
  overridden: boolean;
  /** The stored value at the requested scope is enforced (locks every lower scope). */
  enforced: boolean;
  /** The Effective Value of the parent chain ("Reset to inherited" shows it). */
  inherited: unknown;
  /** Version of the stored row at the requested scope (0 = none) — send as expectedVersion. */
  rowVersion: number;
  secret: SecretStatusWire | null;
  /** A pii value hidden from this caller. */
  redacted: boolean;
}

export interface EffectiveSetWire {
  /** The requested scope: platform | tenant | node:<scp_…> | user */
  scope: string;
  /** Max change sequence in the chain — changes iff some layer of the chain changed. */
  version: number;
  etag: string;
  entries: EffectiveEntryWire[];
}

export interface ScopeOptionWire {
  /** platform | tenant | node | user */
  kind: string;
  /** The selector to send (`tenant`, `node:<scp_…>`, `user`, `platform`). */
  selector: string;
  /** scp_… for a node. */
  id: string | null;
  /** The node's name; null for academy / me / platform (the client labels those). */
  name: string | null;
  /** The node's scope-level key (branch, team, …) — labelled by the tenancy level labels. */
  type: string | null;
  path: string | null;
  depth: number;
  /** The caller holds `settings.tenant.edit` here (or it is their own user scope). */
  canEdit: boolean;
}
