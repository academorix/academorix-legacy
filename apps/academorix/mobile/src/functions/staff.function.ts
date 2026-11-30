import type { ModuleKey } from "@academorix/api";
import {
  STAFF_PUSH_COPY,
  type Grant,
  type IncidentStatus,
  type Persona,
  type Role,
  type StaffNotificationKind,
} from "@academorix/domain";

import type { AcademorixMessageKey } from "../types/message.type";

/*
 * Mobile staff mode (spec 054 D2, D3). The `staff` persona has one tab set; which tabs show comes
 * from the Workspace Profiles held through `me.grants`. Presentation only: every action is still
 * decided by the server's own flags (D4), and `can` only hides entry points.
 */

export type WorkspaceProfile = "manager" | "desk" | "back_office";

const PROFILE_OF: Partial<Record<Role, WorkspaceProfile>> = {
  owner: "manager",
  admin: "manager",
  branch_manager: "manager",
  front_desk: "desk",
  finance: "back_office",
  medical: "back_office",
};

/** The Workspace Profiles a member holds in the active academy; several give the union of tabs. */
export function workspaceProfiles(me: {
  grants: readonly Pick<Grant, "role">[];
}): Set<WorkspaceProfile> {
  const out = new Set<WorkspaceProfile>();
  for (const g of me.grants) {
    const p = PROFILE_OF[g.role];
    if (p) out.add(p);
  }
  return out;
}

export type StaffTab = "today" | "desk" | "athletes" | "incidents" | "inbox" | "me";

/**
 * Which tabs show under `/staff` (the layout owns their order). Today, Inbox and Me show for every profile; Desk for
 * `desk`; Athletes for `manager` and `desk`, and for `back_office` only with
 * `medical.clearance.manage`; Incidents for `manager` (row 15.10, wave 1). A tab whose module is
 * off is dropped.
 */
export function staffTabs(
  profiles: ReadonlySet<WorkspaceProfile>,
  can: (permission: string) => boolean,
  moduleOn: (key: ModuleKey) => boolean,
): StaffTab[] {
  if (profiles.size === 0) return [];
  const manager = profiles.has("manager");
  const desk = profiles.has("desk");
  const tabs: StaffTab[] = ["today"];
  if (desk && moduleOn("frontDesk")) tabs.push("desk");
  if (
    (manager || desk || (profiles.has("back_office") && can("medical.clearance.manage"))) &&
    moduleOn("athletes")
  ) {
    tabs.push("athletes");
  }
  if (manager && moduleOn("incidents")) tabs.push("incidents");
  tabs.push("inbox", "me");
  return tabs;
}

/** Spec 054 Requirement 11.3: in the staff persona the biometric lock is on and can't be turned off. */
export const staffLockRequired = (persona: Persona | null | undefined): boolean =>
  persona === "staff";

/** Today's open incidents (D5): every report a guardian hasn't signed off (awaiting or disputed). */
export const openIncidentCount = (list: readonly { status: IncidentStatus }[]): number =>
  list.filter((i) => i.status !== "signed_off").length;

/** Spec 054 D6: the notification categories the staff Inbox "Alerts" shows. */
export const STAFF_ALERT_CATEGORIES = ["safeguarding", "staff", "account"] as const;

/** One newest-first list from the per-category pages, each notification once. */
export function mergeAlerts<T extends { id: string; createdAt: string }>(
  pages: readonly (readonly T[] | undefined)[],
): T[] {
  const byId = new Map<string, T>();
  for (const page of pages) for (const n of page ?? []) byId.set(n.id, n);
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Row 15.12: a staff kind's inbox text in the app's language. The server stores the kind-only
 * English copy (`STAFF_PUSH_COPY`); the app reads the same words from the catalogue
 * (`notifications.staff.<kind>.title|body`). Null for anything else (shown as the server wrote it).
 */
export function staffNotificationKeys(n: { category: string; kind: string }): {
  title: AcademorixMessageKey;
  body: AcademorixMessageKey;
} | null {
  if (n.category !== "staff" || !Object.prototype.hasOwnProperty.call(STAFF_PUSH_COPY, n.kind))
    return null;
  const kind = n.kind as StaffNotificationKind;
  return {
    title: `notifications.staff.${kind}.title`,
    body: `notifications.staff.${kind}.body`,
  };
}
