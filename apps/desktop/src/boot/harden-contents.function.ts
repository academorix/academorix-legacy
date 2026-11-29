// Academorix file contract:
// Purpose: the guards every page of the app gets: navigation through classify-link, no new windows, no <webview>.
// Boundary: decisions only, over a small port main.ts wires to each WebContents ('web-contents-created').
// Runtime: Electron main process.
// Governing contract: ADR 0251 (navigation and window-open handlers, will-attach-webview prevented); README "Hardening".

import { classifyLink, type LinkRules } from "../functions/classify-link.function.ts";

/** What main hands over for one WebContents (wired to will-navigate, will-frame-navigate, will-redirect). */
export interface ContentsPort {
  onNavigate(listener: (url: string, prevent: () => void) => void): void;
  onAttachWebview(listener: (prevent: () => void) => void): void;
  /** Main answers `{ action: "deny" }` after calling the handler, always. */
  setWindowOpenHandler(handler: (url: string) => void): void;
}

export interface ContentsGuardDeps {
  rules: LinkRules;
  /** The system browser (shell.openExternal). */
  openExternal(url: string): void;
  /** Show this console route in the main window (the `desktop:navigate` event). */
  route(path: string): void;
}

/** Acts on a link the page tried to follow; true when the window may load it itself. */
export function followLink(url: string, deps: ContentsGuardDeps): boolean {
  const link = classifyLink(url, deps.rules);
  switch (link.kind) {
    case "app":
      return true;
    case "route":
      deps.route(link.path);
      return false;
    case "external":
      deps.openExternal(url);
      return false;
    case "drop":
      return false;
  }
}

export function guardContents(port: ContentsPort, deps: ContentsGuardDeps): void {
  port.onNavigate((url, prevent) => {
    if (!followLink(url, deps)) prevent();
  });
  // A new window is never opened: an app page is not a link to follow, the rest is routed or opened outside.
  port.setWindowOpenHandler((url) => {
    const link = classifyLink(url, deps.rules);
    if (link.kind === "route") deps.route(link.path);
    else if (link.kind === "external") deps.openExternal(url);
  });
  port.onAttachWebview((prevent) => prevent());
}
