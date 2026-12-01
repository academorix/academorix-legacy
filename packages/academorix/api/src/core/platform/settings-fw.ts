import type { LayoutOverview } from "@academorix/domain";

import type { SettingKey } from "../generated/settings";

/*
 * The settings framework (spec 049): Effective Values per scope from `services/platform/settings`.
 * Values only — what to render is the build-time Form Metadata (`SETTINGS_FORM`,
 * `SETTINGS_PAGES` in `generated/settings.ts`, from `pnpm academorix gen settings`), never the server.
 *
 * A scope selector is `tenant` (the academy), `node:<scp_…>` (a branch, team, … of the active
 * academy), `user` (the caller) or `platform` (operators). The tenant itself is never a
 * parameter: it is the session's.
 */

export type SettingsScopeSelector = "tenant" | "user" | "platform" | `node:${string}`;

/** Where an Effective Value came from. */
export type SettingSource = "platform" | "plan" | "tenant" | "node" | "user" | "default";

export interface SettingLock {
  scope: SettingSource;
  ref: string | null;
}

export interface SecretSettingStatus {
  set: boolean;
  setAt: string | null;
  /** usr_… */
  setBy: string | null;
}

export interface EffectiveSettingEntry {
  key: SettingKey;
  /** null for a secret (see `secret`) and for a pii value the caller may not read. */
  value: unknown;
  source: SettingSource;
  sourceRef: string | null;
  /** Locked by an enforced value above the selected scope. */
  locked: SettingLock | null;
  /** A stricter-only value here was looser than its parent; the parent's applies. */
  clamped: boolean;
  planBlocked: boolean;
  planGate: string | null;
  /** The caller may change it at the selected scope (server's answer — never recompute). */
  editable: boolean;
  /** A value is stored at the selected scope ("Overridden"; reset offered). */
  overridden: boolean;
  /** The stored value locks every lower scope. */
  enforced: boolean;
  /** The parent chain's value ("Reset to inherited" shows it). */
  inherited: unknown;
  /** Send back as `expectedVersion`. */
  rowVersion: number;
  secret: SecretSettingStatus | null;
  redacted: boolean;
}

export interface EffectiveSettings {
  scope: SettingsScopeSelector;
  version: number;
  etag: string;
  entries: readonly EffectiveSettingEntry[];
}

export interface SettingsScopeOption {
  kind: "platform" | "tenant" | "node" | "user";
  selector: SettingsScopeSelector;
  /** scp_… for a node. */
  id: string | null;
  name: string | null;
  /** The node's scope level (branch, team, …) — label it with the academy's level words. */
  type: string | null;
  path: string | null;
  depth: number;
  canEdit: boolean;
}

export interface SettingHistoryEntry {
  /** Masked by sensitivity (a secret reads "set" / "cleared"). */
  before: unknown;
  after: unknown;
  version: number;
  actor: string;
  at: string;
  /** The operator's reason (platform scope only; absent on rows older than the rule). */
  reason?: string | null;
}

export interface SettingsFrameworkApi {
  /** `GET /settings/effective?scope=` — every key's Effective Value at a scope. */
  effectiveSettings(scope: SettingsScopeSelector): Promise<EffectiveSettings>;
  /** `PUT /settings/values` — write one key at one scope (idempotent, audited). */
  putSetting(input: {
    idempotencyKey: string;
    scope: SettingsScopeSelector;
    key: SettingKey;
    value: unknown;
    enforced?: boolean;
    expectedVersion?: number;
    /** Why — 10 to 500 characters, required for an operator write (platform scope). */
    reason?: string;
  }): Promise<EffectiveSettingEntry>;
  /**
   * `DELETE /settings/values` — reset to inherited (a secret: clear it). With a `reason` (an
   * operator write at the platform scope) it is `POST /settings/values/reset`: a reason never
   * travels in a query string.
   */
  resetSetting(input: {
    idempotencyKey: string;
    scope: SettingsScopeSelector;
    key: SettingKey;
    expectedVersion?: number;
    reason?: string;
  }): Promise<EffectiveSettingEntry>;
  /** `GET /settings/scopes` — the scope switcher's entries. */
  settingsScopes(): Promise<readonly SettingsScopeOption[]>;
  /** `GET /settings/history/:key` — a key's changes at a tenant / node scope. */
  settingHistory(input: {
    key: SettingKey;
    scope: SettingsScopeSelector;
  }): Promise<readonly SettingHistoryEntry[]>;
  /**
   * `GET /settings/overview/layout` — what the active academy changed from the standard console
   * (G5, ACA-1249): shared views per list, dashboards with an academy layout and their widgets,
   * each console role's starting rail. Ids and counts only. Needs `settings.tenant.edit`;
   * `failed_precondition` (`settings_layout_overview_off`) while `console.layoutOverview` is off.
   */
  layoutOverview(): Promise<LayoutOverview>;
}
