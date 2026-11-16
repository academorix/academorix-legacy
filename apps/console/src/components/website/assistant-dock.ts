import type { SiteLocale } from "@academorix/domain";
import { useSyncExternalStore } from "react";

/*
 * The Website editor's shared Assistant state. The Assistant's drafts and scheduled publishing
 * hooks live in `@academorix/api/react` (useSiteAssistantDrafts, useSiteSchedule, …).
 */

// --- the editor's shared Assistant state ----------------------------------------------------------
//
// The panel (a tab of the editor's aside), the section rows' "AI draft" marker and the notices sit
// in different parts of the editor; this small store is what they share. Ids and flags only.
// The aside is the editor's: it sets `open` (the Assistant tab is showing) and answers the
// requests below, which anything else may make (a notice's "Review it", the panel's own close).

export interface AssistantDockState {
  /** The Assistant tab of the aside is showing (docked, no scrim: ui.md "Overlays"). */
  open: boolean;
  /** Counters the editor watches: ask it to show or to leave the Assistant tab. */
  openRequests: number;
  closeRequests: number;
  /** The panel shows a translation draft into this language, or the chat when null. */
  translation: SiteLocale | null;
  /** The section the next ask is about ("@" in the ask field), or null for the selected one. */
  target: string | null;
  /** Sections still showing an unapproved AI draft (publish leaves them off the website). */
  aiSections: ReadonlySet<string>;
}

let dock: AssistantDockState = {
  open: false,
  openRequests: 0,
  closeRequests: 0,
  translation: null,
  target: null,
  aiSections: new Set(),
};
const listeners = new Set<() => void>();

export function setAssistantDock(next: Partial<AssistantDockState>): void {
  dock = { ...dock, ...next };
  for (const f of listeners) f();
}

/** Ask the editor to show the Assistant tab (it opens the aside if it is closed). */
export function requestAssistant(): void {
  setAssistantDock({ openRequests: dock.openRequests + 1 });
}

/** Ask the editor to leave the Assistant tab (back to the selection's details). */
export function leaveAssistant(): void {
  setAssistantDock({ closeRequests: dock.closeRequests + 1 });
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

export function useAssistantDock(): AssistantDockState {
  return useSyncExternalStore(
    subscribe,
    () => dock,
    () => dock,
  );
}
