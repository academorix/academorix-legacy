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
