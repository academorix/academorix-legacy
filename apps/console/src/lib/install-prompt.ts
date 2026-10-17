import { useSyncExternalStore } from "react";

/*
 * The browser's PWA install prompt (11.17). Chromium fires `beforeinstallprompt` once, early, when
 * the console is installable and not yet installed; we hold it and offer "Install app" in the
 * account menu. Installed, in Tauri, or on a browser without the event (Safari, Firefox), the
 * entry never shows — shortcut: no iOS "Add to Home Screen" hint; add one if families need it.
 */

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Call once at boot, before the event can fire. */
export function captureInstallPrompt(target: Pick<Window, "addEventListener"> = window): void {
  target.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // keep the browser's mini-infobar quiet; the menu entry offers it
    deferred = e as InstallPromptEvent;
    emit();
  });
  target.addEventListener("appinstalled", () => {
    deferred = null;
    emit();
  });
}

/** Show the browser's install dialog; the event is single-use, so it is dropped either way. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const e = deferred;
  if (!e) return "unavailable";
  deferred = null;
  emit();
  await e.prompt();
  return (await e.userChoice).outcome;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** True while the browser will let the console be installed. */
export function useCanInstall(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => deferred !== null,
    () => false,
  );
}
