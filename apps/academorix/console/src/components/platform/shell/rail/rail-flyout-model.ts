/*
 * The folded rail's flyout (ui.md 4 and 5e, Where a menu opens), as pure functions: no React, no DOM.
 * Only a folded rail has a flyout, and it lives only while the rail stays folded on the same route.
 * Unfolding (the fold button, or a resize through the phone breakpoint), a new route or the section
 * leaving the rail closes it, so folding again never re-opens a flyout by itself (the owner's 27 Nov
 * report: "nothing on the page is clickable").
 */

export interface FlyoutState {
  /** The section whose flyout is open, or null. */
  readonly open: string | null;
  /** The fold the state was last drawn with. */
  readonly folded: boolean;
  /** The route the state was last drawn with. */
  readonly route: string;
}

/** Nothing open. */
export function flyoutStart(folded: boolean, route: string): FlyoutState {
  return { open: null, folded, route };
}

/** A press on a section: opens its flyout, or closes it when it is the open one. Open rails have none. */
export function pressFlyout(state: FlyoutState, id: string): FlyoutState {
  if (!state.folded) return closeFlyout(state);
  return { ...state, open: state.open === id ? null : id };
}

/** Escape, a press outside, focus leaving, a link followed. */
export function closeFlyout(state: FlyoutState): FlyoutState {
  return state.open === null ? state : { ...state, open: null };
}

/**
 * Called while the rail draws: a fold change either way, a new route or an open section the rail no
 * longer draws closes the flyout. The same state comes back when nothing changed.
 */
export function syncFlyout(
  state: FlyoutState,
  now: { folded: boolean; route: string; has: (id: string) => boolean },
): FlyoutState {
  const moved = state.folded !== now.folded || state.route !== now.route;
  const gone = state.open !== null && !now.has(state.open);
  if (!moved && !gone) return state;
  return { open: null, folded: now.folded, route: now.route };
}

/** The flyout to draw: a section only on a folded rail; an open rail draws none at all. */
export function shownFlyout(state: FlyoutState, folded: boolean): string | null {
  return folded && state.folded ? state.open : null;
}
