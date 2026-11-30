// Academorix file contract:
// Purpose: the main window's options, every webPreferences lock of the hardening baseline in one place.
// Boundary: pure; main.ts passes the result to `new BrowserWindow`. A window never loosens one of these.
// Runtime: Electron main process.
// Governing contract: ADR 0251 (isolation, sandbox, no Node in the renderer); apps/desktop/README.md ("Hardening").

import type { BrowserWindowConstructorOptions } from "electron";

export interface MainWindowInput {
  /** The compiled preload (dist/preload.cjs). */
  preload: string;
  /** DevTools only in a local build, never in staging or production. */
  devTools: boolean;
  /** The theme's ground before the page paints (no white flash). */
  backgroundColor: string;
  title: string;
}

export function mainWindowOptions(input: MainWindowInput): BrowserWindowConstructorOptions {
  return {
    title: input.title,
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: input.backgroundColor,
    webPreferences: {
      preload: input.preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      experimentalFeatures: false,
      spellcheck: false,
      navigateOnDragDrop: false,
      safeDialogs: true,
      // The first-run opening plays its sound without a click (ACA-2835); only the app's own pages ever load here.
      autoplayPolicy: "no-user-gesture-required",
      devTools: input.devTools,
    },
  };
}
