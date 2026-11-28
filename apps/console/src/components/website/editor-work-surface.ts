import type { WorkSurfaceOptions } from "@/components/platform/shell/work-surface";

import type { PreviewSurface } from "./website-model";

/*
 * The Website editor as a work surface in ConsoleShellV2 (the default frame). That frame reads
 * the work surface from its own registry (`useWorkSurface` in `platform/shell/work-surface`), not
 * from the old shell's layout slots, so the editor declares itself there too: the place said once
 * in the top bar ("Website › Home", W2) and the four views as one segmented control (W3). The old
 * shell keeps `useWorkSurface` + `useTopBarSlots` from `@/components/platform`; outside a V2
 * frame this registration does nothing.
 */

/** The editor's four views, in the order the top bar shows them. */
export const EDITOR_SURFACES = [
  "website",
  "app",
  "email",
  "invoice",
] as const satisfies readonly PreviewSurface[];

export interface EditorWorkSurfaceInput {
  /** A phone keeps the page picker in the toolbar and no views (the canvas is the screen). */
  phone: boolean;
  /** The first crumb: the editor's own name ("Website"). */
  title: string;
  /** The page being edited; empty for none. */
  pageName: string;
  /** The view on show. */
  surface: PreviewSurface;
  /** A view's label, in the person's language. */
  label: (surface: PreviewSurface) => string;
  /** The person chose another view in the top bar. */
  onSurface: (surface: PreviewSurface) => void;
}

/** What the editor registers with the V2 work surface: crumbs and views on desktop, nothing on a phone. */
export function editorWorkSurface({
  phone,
  title,
  pageName,
  surface,
  label,
  onSurface,
}: EditorWorkSurfaceInput): WorkSurfaceOptions {
  if (phone) return {};
  return {
    crumbs: [title, ...(pageName ? [pageName] : [])],
    views: EDITOR_SURFACES.map((id) => ({ id, label: label(id) })),
    view: surface,
    onView: (id) => {
      const next = EDITOR_SURFACES.find((s) => s === id);
      if (next) onSurface(next);
    },
  };
}
