/*
 * Sharing a dashboard by role (R1-33). Pure TypeScript, tested by `dashboard-share-model.test.ts`.
 *
 * What a share is: the owner or an admin chooses the roles that get this dashboard's layout,
 * read-only (they cannot edit it; they may still keep their own layout). A share carries the
 * LAYOUT only, never a figure: every widget renders from the viewer's own reads, which the
 * server answers for the viewer, so a shared layout can never show a number the viewer may not
 * see (a widget they lack the permission for shows "your role cannot see this").
 *
 * There is no endpoint for it yet (the plan's StudioDialogs server gap), so the console shows the
 * action as not available and says why; nothing is faked. The store the server owes:
 */

/** The roles a dashboard can be shared with (the console role keys that have a home). */
export const SHARE_ROLES = [
  "owner",
  "admin",
  "branch_manager",
  "coach",
  "finance",
  "front_desk",
] as const;
export type ShareRole = (typeof SHARE_ROLES)[number];

export const isShareRole = (v: unknown): v is ShareRole =>
  typeof v === "string" && (SHARE_ROLES as readonly string[]).includes(v);

/** One dashboard's share: the roles it is shared with. Always read-only for them. */
export interface DashboardShare {
  dashboardId: string;
  roles: readonly ShareRole[];
  readOnly: true;
}

/**
 * What the server must provide (not built): owners and admins only (`settings.tenant.edit`);
 * `expectedVersion` guards a stale write. The server stores the layout and the role list and
 * answers each widget for the viewer; it never sends the sharer's figures.
 */
export interface DashboardShareStore {
  read(dashboardId: string): Promise<{ share: DashboardShare; version: number } | null>;
  write(
    dashboardId: string,
    roles: readonly ShareRole[],
    expectedVersion: number | undefined,
  ): Promise<{ version: number }>;
  /** Stop sharing. */
  clear(dashboardId: string, expectedVersion: number | undefined): Promise<void>;
}

/** Until the server has the store above the action is not available. */
export const DASHBOARD_SHARE_AVAILABLE = false as boolean;

/** Add or remove a role, keeping the standard order and no repeats. */
export function toggleShareRole(selected: readonly ShareRole[], role: ShareRole): ShareRole[] {
  const next = new Set(selected);
  if (next.has(role)) next.delete(role);
  else next.add(role);
  return SHARE_ROLES.filter((r) => next.has(r));
}

/** A stored or typed list cleaned to known roles in the standard order. */
export function normalizeShareRoles(value: unknown): ShareRole[] {
  const list = Array.isArray(value) ? value : [];
  return SHARE_ROLES.filter((r) => list.includes(r));
}
