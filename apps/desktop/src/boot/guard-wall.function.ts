// Academorix file contract:
// Purpose: the guards of the venue wall's page (ACA-1236): only the console's web host loads, no new window, no
//          <webview>, any page but the wall and the sign-in sends it home, and the closing chord closes it.
// Boundary: decisions only, over a small port main.ts wires to the wall's WebContents (its session is the wall's own
//           partition, so the console window's guard, harden-contents, never runs on it, and this one never on that).
// Runtime: Electron main process.
// Governing contract: README "The venue wall"; ADR 0251 (navigation and window-open handlers, will-attach-webview).

import {
  isWallExitKey,
  wallNavigation,
  wallSettled,
  type WallKey,
} from "../functions/venue-wall.function.ts";

/** What main hands over for the wall's WebContents. */
export interface WallContentsPort {
  /** Wired to will-navigate, will-frame-navigate and will-redirect. */
  onNavigate(listener: (url: string, prevent: () => void) => void): void;
  onAttachWebview(listener: (prevent: () => void) => void): void;
  /** Main answers `{ action: "deny" }` after calling the handler, always. */
  setWindowOpenHandler(handler: (url: string) => void): void;
  /** Wired to did-navigate and to did-navigate-in-page of the main frame: the page the wall reached. */
  onSettled(listener: (url: string) => void): void;
  /** Wired to before-input-event. */
  onKey(listener: (input: WallKey, prevent: () => void) => void): void;
}

export interface WallGuardDeps {
  /** The console's web origin the wall shows (`wallOrigin`). */
  origin: string;
  /** `process.platform`, for the closing chord. */
  platform: string;
  /** Loads the wall's own page again. */
  home(): void;
  /** Closes the wall window. */
  close(): void;
}

export function guardWall(port: WallContentsPort, deps: WallGuardDeps): void {
  port.onNavigate((url, prevent) => {
    if (wallNavigation(url, deps.origin) === "drop") prevent();
  });
  // A new window is never opened, and nothing leaves for the system browser from an unattended screen.
  port.setWindowOpenHandler(() => undefined);
  port.onAttachWebview((prevent) => prevent());
  port.onSettled((url) => {
    if (!wallSettled(url, deps.origin)) deps.home();
  });
  port.onKey((input, prevent) => {
    if (!isWallExitKey(input, deps.platform)) return;
    prevent();
    deps.close();
  });
}
