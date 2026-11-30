// Academorix file contract:
// Purpose: which dashboard header actions stay as buttons and which go into the header's "•••" menu, in order.
// Boundary: pure functions only; who may share or reset is the caller's (server-backed) answer, never recomputed here.
// Runtime: node --test

/** A page a dashboard's header leads to (its own page, Reports & exports): a menu row that navigates. */
export interface DashboardLink {
  /** Stable id, unique within the dashboard (e.g. `reports`). */
  id: string;
  /** Translated words of the row ("Reports & exports"). */
  label: string;
  /** In-console path; navigation only, never a new tab. */
  to: string;
}

export type StudioMenuAction = "share" | "kiosk" | "reset";

export type StudioMenuItem =
  | { id: `link:${string}`; type: "link"; link: DashboardLink }
  | { id: StudioMenuAction; type: "action"; action: StudioMenuAction };

/**
 * The header's overflow menu (ui.md 5g.4: one set of buttons, the rest behind `•••`): the pages
 * the dashboard leads to first, then Share by role (only for those who may set the academy
 * default), Kiosk, and Reset to my role's layout (only when the person has a layout of their own).
 * The role picker, "Back to my home" and "Customise dashboard" stay as visible controls.
 */
export function studioMenuItems(o: {
  links: readonly DashboardLink[];
  canShare: boolean;
  canReset: boolean;
}): StudioMenuItem[] {
  const items: StudioMenuItem[] = o.links.map((link) => ({
    id: `link:${link.id}` as const,
    type: "link" as const,
    link,
  }));
  if (o.canShare) items.push({ id: "share", type: "action", action: "share" });
  items.push({ id: "kiosk", type: "action", action: "kiosk" });
  if (o.canReset) items.push({ id: "reset", type: "action", action: "reset" });
  return items;
}

/** The menu row a pressed key stands for (menus hand back the key as a string). */
export function studioMenuItem(
  items: readonly StudioMenuItem[],
  key: string,
): StudioMenuItem | undefined {
  return items.find((i) => i.id === key);
}
