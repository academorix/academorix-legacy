/*
 * The work-surface mode, as pure rules (UI standard W1 to W3): what the rail does on a work
 * surface, and which view is current. No React here.
 *
 *   folded  icons only (the default on entering a work surface)
 *   peek    open over the content without pushing (hover, or the rail button)
 *   pinned  open and pushing, remembered for work surfaces only
 *
 * Off a work surface the rail is the person's own state, which is never written while on one.
 */

export interface WorkView {
  id: string;
  label: string;
}

export interface RailInput {
  /** The page is a work surface (desktop). */
  active: boolean;
  /** The person's own rail state. */
  personal: boolean;
  /** The remembered pin for work surfaces. */
  pinned: boolean;
  /** Opened over the content for now. */
  peek: boolean;
}

export interface RailOutput {
  /** Pro's `sidebarOpen`. */
  open: boolean;
  /** Open but not pushing the content. */
  overlay: boolean;
}

export function railState({ active, personal, pinned, peek }: RailInput): RailOutput {
  if (!active) return { open: personal, overlay: false };
  if (pinned) return { open: true, overlay: false };
  if (peek) return { open: true, overlay: true };
  return { open: false, overlay: false };
}

/** The rail button on a work surface: folded -> peek -> pinned -> folded. */
export function pressRail(state: { pinned: boolean; peek: boolean }): {
  pinned: boolean;
  peek: boolean;
} {
  if (state.pinned) return { pinned: false, peek: false };
  if (state.peek) return { pinned: true, peek: false };
  return { pinned: false, peek: true };
}

/** The view to show as chosen: the asked one when it exists, else the first, else null. */
export function currentView(views: readonly WorkView[], view: string | undefined): string | null {
  if (views.length === 0) return null;
  return views.some((v) => v.id === view) ? (view as string) : views[0]!.id;
}

/** A stable key for a view list, so a re-render with the same views does not re-register. */
export function viewsKey(views: readonly WorkView[] | undefined): string {
  return (views ?? []).map((v) => `${v.id}\u0000${v.label}`).join("\u0001");
}

/** The remembered pin is stored as "1" or "0". */
export function parsePin(raw: string | null): boolean {
  return raw === "1";
}

/** A stable key for a declared breadcrumb, so the same parts do not re-register. */
export function crumbsKey(crumbs: readonly string[] | undefined): string {
  return (crumbs ?? []).join("\u0001");
}

/**
 * The declared breadcrumb (W2): the parts a work surface names itself with, or null to keep the
 * one the shell derives from the path. Empty parts are dropped; nothing left is null.
 */
export function declaredCrumbs(crumbs: readonly string[] | undefined): readonly string[] | null {
  const parts = (crumbs ?? []).map((c) => c.trim()).filter((c) => c.length > 0);
  return parts.length > 0 ? parts : null;
}

/**
 * The viewport width below which a work surface's panels rise as one bottom sheet (W10): a
 * tablet in portrait and a narrow window get the sheet, not a side drawer over the surface.
 */
export const WORK_SHEET_BELOW = 1000;
export const WORK_SHEET_QUERY = `(max-width: ${WORK_SHEET_BELOW - 1}px)`;

/** Where a work surface's settings panel goes. */
export type WorkPanelMode = "none" | "sheet" | "drawer" | "dock";

/**
 * The panel's place, from three media answers: a phone shows none (read-only), under 1000 px a
 * bottom sheet, up to the dock width a side drawer, from it docked beside the surface.
 */
export function workPanelMode({
  phone,
  sheet,
  dock,
}: {
  phone: boolean;
  sheet: boolean;
  dock: boolean;
}): WorkPanelMode {
  if (phone) return "none";
  if (sheet) return "sheet";
  return dock ? "dock" : "drawer";
}
