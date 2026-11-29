// Academorix file contract:
// Purpose: the console's door to the Electron shell's preload (window.academorixDesktop): invoke a command, listen to an event.
// Boundary: desktop-only (build/desktop.ts DESKTOP_ONLY_SOURCES); callers guard with __DESKTOP__ so the web build drops it.
//           Names come from desktop-bridge.generated.ts (apps/desktop bridge:gen); main checks every call again.
// Runtime: the console inside the Electron desktop app.
// Governing contract: apps/desktop/README.md ("The bridge", "The auth seam").

import type { DesktopBridgeKey, DesktopEventName } from "./desktop-bridge.generated";

export interface ElectronShell {
  invoke(key: DesktopBridgeKey, input?: unknown): Promise<unknown>;
  /** Listens to `event`; the returned function stops listening. */
  on(event: DesktopEventName, listener: (payload: unknown) => void): () => void;
}

/** The preload's object when this page runs inside the Electron app, else undefined (a browser, Tauri). */
export function electronShell(): ElectronShell | undefined {
  const bridge: unknown = Reflect.get(globalThis, "academorixDesktop");
  if (typeof bridge !== "object" || bridge === null) return undefined;
  const invoke: unknown = Reflect.get(bridge, "invoke");
  const on: unknown = Reflect.get(bridge, "on");
  if (typeof invoke !== "function" || typeof on !== "function") return undefined;
  return {
    invoke: async (key, input) => {
      const answer: unknown = await Reflect.apply(invoke, bridge, [key, input]);
      return answer;
    },
    on: (event, listener) => {
      const off: unknown = Reflect.apply(on, bridge, [event, listener]);
      return () => {
        if (typeof off === "function") Reflect.apply(off, undefined, []);
      };
    },
  };
}

/** Inside the Electron app; never in the web build (`__DESKTOP__`, vite.config.ts). */
export const isElectronShell = (): boolean => __DESKTOP__ && electronShell() !== undefined;
