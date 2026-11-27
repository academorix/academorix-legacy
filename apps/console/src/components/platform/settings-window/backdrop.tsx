import type { ReactNode } from "react";

/**
 * The page behind the settings window. It draws no box of its own (`display: contents`): the shell's
 * page frame around it is the one the page had before the window opened, so the page keeps its width,
 * centring and padding (ui.md 5e Overlays, owner test 27 Nov 2026). It is not interactive while the
 * window is open (the dialog traps focus; `inert` keeps pointer and assistive tech out).
 *
 * A small module of its own: the router draws it while the window's code loads, so the first open
 * shows the current page, never a route skeleton.
 */
export function SettingsBackdropFrame({ children }: { children: ReactNode }) {
  return (
    <div aria-hidden className="contents" data-testid="settings-backdrop" inert>
      {children}
    </div>
  );
}
